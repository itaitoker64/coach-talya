-- Coach Talya — Stage 08: the athlete's own version of a recipe. Run after 0001–0008. Safe to re-run.
--
-- "Save My Version" keeps the original recipe untouched and saves a separate row that points at it.
-- The version has no template_key, so content updates from data/recipes.json never touch it.
-- If the original is ever deleted the version stays, with variant_of set to null.

alter table public.recipes add column if not exists variant_of uuid references public.recipes (id) on delete set null;
create index if not exists recipes_variant_of on public.recipes (variant_of);
