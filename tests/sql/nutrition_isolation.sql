-- Stage 11: who can read and write the tables added in Stages 07–09 (saved_foods 0008, recipes.variant_of 0009,
-- shopping_lists + shopping_list_items.list_id 0010). Local Postgres only — NOT for the live database.
-- Fresh database:  psql -d <db> -f tests/sql/auth_stub.sql && psql -d <db> -f supabase/setup_all.sql
--                  && psql -d <db> -f tests/sql/nutrition_isolation.sql
-- Athlete A with coach C, stranger X, and nobody signed in (anon), the way the API calls the database.
-- Ends with the number of failed checks (0 = pass).
\set ON_ERROR_STOP 1
\o /dev/null
create temp table results (n serial, label text, got text, expected text);
create or replace function pg_temp.as_user(u uuid, stmt text) returns text language plpgsql as $$
declare n int;
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true);
  execute 'set local role authenticated';
  begin
    execute stmt;
    get diagnostics n = row_count;
    execute 'reset role';
    return 'ok ' || n;
  exception when others then
    execute 'reset role';
    return 'error';
  end;
end $$;
create or replace function pg_temp.as_anon(stmt text) returns text language plpgsql as $$
declare n int;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
  begin
    execute stmt;
    get diagnostics n = row_count;
    execute 'reset role';
    return 'ok ' || n;
  exception when others then
    execute 'reset role';
    return 'error';
  end;
end $$;
create or replace function pg_temp.chk(label text, got text, expected text) returns void language sql as $$
  insert into results (label, got, expected) values (label, got, expected) $$;

insert into auth.users (id, email) values
 ('aaaaaaaa-0000-0000-0000-0000000000a1', 'a@x'), ('cccccccc-0000-0000-0000-0000000000c1', 'c@x'),
 ('99999999-0000-0000-0000-000000000091', 'x@x');
insert into coach_athletes values ('cccccccc-0000-0000-0000-0000000000c1', 'aaaaaaaa-0000-0000-0000-0000000000a1');

\set A '''aaaaaaaa-0000-0000-0000-0000000000a1'''
\set C '''cccccccc-0000-0000-0000-0000000000c1'''
\set X '''99999999-0000-0000-0000-000000000091'''

-- saved_foods (0008)
select pg_temp.chk('A saves a product', pg_temp.as_user(:A, $q$insert into saved_foods (id, athlete_id, name, basis, calories) values ('f0000000-0000-0000-0000-0000000000a1','aaaaaaaa-0000-0000-0000-0000000000a1','Skyr','100g',60) on conflict (id) do update set calories = excluded.calories$q$), 'ok 1');
select pg_temp.chk('A reads own products', pg_temp.as_user(:A, 'select * from saved_foods'), 'ok 1');
select pg_temp.chk('coach reads A products', pg_temp.as_user(:C, 'select * from saved_foods'), 'ok 1');
select pg_temp.chk('stranger reads 0 products', pg_temp.as_user(:X, 'select * from saved_foods'), 'ok 0');
select pg_temp.chk('stranger writes a product as A', pg_temp.as_user(:X, $q$insert into saved_foods (athlete_id, name, basis) values ('aaaaaaaa-0000-0000-0000-0000000000a1','Fake','100g')$q$), 'error');
select pg_temp.chk('stranger overwrites A product by id', pg_temp.as_user(:X, $q$insert into saved_foods (id, athlete_id, name, basis) values ('f0000000-0000-0000-0000-0000000000a1','99999999-0000-0000-0000-000000000091','Mine','100g') on conflict (id) do update set name = excluded.name$q$), 'error');
select pg_temp.chk('stranger deletes A products', pg_temp.as_user(:X, 'delete from saved_foods'), 'ok 0');
select pg_temp.chk('anon reads products', pg_temp.as_anon('select * from saved_foods'), 'error');

-- recipes and recipe versions (0009)
insert into recipes (id, athlete_id, template_key, name) values ('b0000000-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'oats', 'Oats');
select pg_temp.chk('A saves a version (variant_of)', pg_temp.as_user(:A, $q$insert into recipes (id, athlete_id, name, variant_of) values ('b1000000-0000-0000-0000-0000000000a1','aaaaaaaa-0000-0000-0000-0000000000a1','Oats (mine)','b0000000-0000-0000-0000-0000000000a1')$q$), 'ok 1');
select pg_temp.chk('coach reads A versions', pg_temp.as_user(:C, 'select * from recipes where variant_of is not null'), 'ok 1');
select pg_temp.chk('stranger reads 0 recipes', pg_temp.as_user(:X, 'select * from recipes'), 'ok 0');
select pg_temp.chk('stranger saves a version as A', pg_temp.as_user(:X, $q$insert into recipes (athlete_id, name, variant_of) values ('aaaaaaaa-0000-0000-0000-0000000000a1','x','b0000000-0000-0000-0000-0000000000a1')$q$), 'error');
select pg_temp.chk('stranger edits A original', pg_temp.as_user(:X, $q$update recipes set name = 'x'$q$), 'ok 0');
select pg_temp.chk('original still unchanged', (select name from recipes where id = 'b0000000-0000-0000-0000-0000000000a1'), 'Oats');
select pg_temp.chk('anon reads recipes', pg_temp.as_anon('select * from recipes'), 'error');

-- shopping lists (0010)
select pg_temp.chk('A creates a list', pg_temp.as_user(:A, $q$insert into shopping_lists (id, athlete_id, title, source) values ('d0000000-0000-0000-0000-0000000000a1','aaaaaaaa-0000-0000-0000-0000000000a1','Week 1','recipes')$q$), 'ok 1');
select pg_temp.chk('A adds an item to it', pg_temp.as_user(:A, $q$insert into shopping_list_items (id, athlete_id, name, list_id, checked) values ('d1000000-0000-0000-0000-0000000000a1','aaaaaaaa-0000-0000-0000-0000000000a1','Rice','d0000000-0000-0000-0000-0000000000a1', false)$q$), 'ok 1');
select pg_temp.chk('coach reads A list', pg_temp.as_user(:C, 'select * from shopping_lists'), 'ok 1');
select pg_temp.chk('coach ticks A item', pg_temp.as_user(:C, $q$update shopping_list_items set checked = true$q$), 'ok 1');
select pg_temp.chk('stranger reads 0 lists', pg_temp.as_user(:X, 'select * from shopping_lists'), 'ok 0');
select pg_temp.chk('stranger reads 0 items', pg_temp.as_user(:X, 'select * from shopping_list_items'), 'ok 0');
select pg_temp.chk('stranger creates a list as A', pg_temp.as_user(:X, $q$insert into shopping_lists (athlete_id, title) values ('aaaaaaaa-0000-0000-0000-0000000000a1','x')$q$), 'error');
select pg_temp.chk('stranger writes an item as A', pg_temp.as_user(:X, $q$insert into shopping_list_items (athlete_id, name, list_id) values ('aaaaaaaa-0000-0000-0000-0000000000a1','x','d0000000-0000-0000-0000-0000000000a1')$q$), 'error');
select pg_temp.chk('stranger renames A list', pg_temp.as_user(:X, $q$update shopping_lists set title = 'x'$q$), 'ok 0');
select pg_temp.chk('stranger deletes A lists', pg_temp.as_user(:X, 'delete from shopping_lists'), 'ok 0');
select pg_temp.chk('A sees 1 list and 1 item after the stranger', (select count(*)::text || ' ' || (select count(*) from shopping_list_items where list_id = 'd0000000-0000-0000-0000-0000000000a1') from shopping_lists), '1 1');
-- an item the stranger hangs on A's list id (they would have to know the id) stays the stranger's and invisible to A
select pg_temp.chk('stranger own item pointing at A list id', pg_temp.as_user(:X, $q$insert into shopping_list_items (id, athlete_id, name, list_id) values ('d2000000-0000-0000-0000-000000000091','99999999-0000-0000-0000-000000000091','x','d0000000-0000-0000-0000-0000000000a1')$q$), 'ok 1');
select pg_temp.chk('A does not see that item', pg_temp.as_user(:A, $q$select * from shopping_list_items where id = 'd2000000-0000-0000-0000-000000000091'$q$), 'ok 0');
select pg_temp.chk('A deleting the list removes its items', pg_temp.as_user(:A, $q$delete from shopping_lists where id = 'd0000000-0000-0000-0000-0000000000a1'$q$), 'ok 1');
select pg_temp.chk('no items left on the deleted list', (select count(*)::text from shopping_list_items where list_id = 'd0000000-0000-0000-0000-0000000000a1'), '0');
select pg_temp.chk('anon reads lists', pg_temp.as_anon('select * from shopping_lists'), 'error');
select pg_temp.chk('anon reads items', pg_temp.as_anon('select * from shopping_list_items'), 'error');
\o

select n, case when got = expected then 'PASS' else 'FAIL' end as r, label, got, expected from results order by n;
select count(*) filter (where got <> expected) as fails, count(*) as checks from results;
