// Data access. One small table API, two backends:
//   supabase — production: login, per-user rows protected by Row Level Security, private photo storage
//   local    — used when js/config.js has no Supabase key (tests, offline development): IndexedDB in the browser
// Both store the same tables and row shapes (see supabase/migrations/0001_init.sql).
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { settings } from './state.js';

export const TABLES = [
  'profiles', 'exercises', 'programs', 'program_phases', 'workout_templates', 'workout_blocks',
  'exercise_prescriptions', 'workout_sessions', 'set_logs', 'nutrition_targets', 'meal_logs',
  'hydration_logs', 'measurements', 'progress_photos',
  // Phase 2 (supabase/migrations/0002_nutrition_wearables.sql)
  'recipes', 'meal_prep_batches', 'shopping_list_items', 'supplements', 'supplement_logs',
  'integrations', 'activities', 'daily_metrics', 'wellness_logs', 'weekly_reports',
  // Phase 3 (supabase/migrations/0003_performance_analytics.sql)
  'assessments', 'challenges', 'habit_logs', 'weekly_checkins',
  // Phase 4 (0005_garmin_sync.sql) — written by the server only
  'sync_runs',
];

// Columns that only some tables have (an unknown column makes the database reject the row).
const HAS_UPDATED_AT = new Set(['profiles', 'exercises', 'programs', 'workout_sessions', 'set_logs', 'recipes', 'meal_prep_batches',
  'shopping_list_items', 'supplements', 'integrations', 'activities', 'assessments', 'challenges', 'weekly_checkins']);
const NO_CREATED_AT = new Set(['program_phases', 'workout_templates', 'workout_blocks', 'exercise_prescriptions']);

export const mode = SUPABASE_URL && SUPABASE_ANON_KEY ? 'supabase' : 'local';
const LOCAL_USER = '00000000-0000-4000-8000-000000000001';

let sb = null;
let uid = null;

export const userId = () => uid;
export const newId = () => crypto.randomUUID();

// ---------- auth ----------

export async function init() {
  if (mode === 'local') {
    uid = LOCAL_USER;
    const p = await get('profiles', uid);
    if (!p) await save('profiles', { id: uid, display_name: '', role: 'athlete', lang: settings.lang, settings: {} });
    return { id: uid, email: '' };
  }
  await loadScript('/js/vendor/supabase.js');
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  const { data } = await sb.auth.getSession();
  uid = data.session?.user?.id || null;
  return data.session?.user || null;
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load ' + src));
    document.head.appendChild(s);
  });
}

export function onAuthChange(fn) {
  if (sb) sb.auth.onAuthStateChange((event, session) => fn(event, session?.user || null));
}

/** The signed-in user's access token, for our own server functions (api/garmin). Null in local mode. */
export async function accessToken() {
  if (mode === 'local' || !sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.access_token || null;
}

export async function signIn(email, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  uid = data.user.id;
  return data.user;
}

export async function signUp(email, password, displayName) {
  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: { data: { display_name: displayName }, emailRedirectTo: location.origin + '/' },
  });
  if (error) throw error;
  if (data.session) uid = data.user.id;
  return { user: data.user, needsConfirmation: !data.session };
}

export async function resetPassword(email) {
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/#profile' });
  if (error) throw error;
}

export async function updatePassword(password) {
  const { error } = await sb.auth.updateUser({ password });
  if (error) throw error;
}

export async function signOut() {
  if (sb) await sb.auth.signOut();
  uid = null;
}

// ---------- local backend (IndexedDB) ----------

let idb;
function openLocal() {
  if (!idb) {
    idb = new Promise((resolve, reject) => {
      const req = indexedDB.open('coach-talya-local', 4); // bump when TABLES grows
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const t of TABLES) if (!db.objectStoreNames.contains(t)) db.createObjectStore(t, { keyPath: 'id' });
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return idb;
}

async function idbRun(store, mode_, fn) {
  const db = await openLocal();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode_);
    const r = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(r?.result);
    tx.onerror = () => reject(tx.error);
  });
}

// filters: { col: value } (equals), { col: { gte, lte, in } }
function matches(row, filters) {
  for (const [k, cond] of Object.entries(filters)) {
    const v = row[k];
    if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
      if ('gte' in cond && !(v >= cond.gte)) return false;
      if ('lte' in cond && !(v <= cond.lte)) return false;
      if ('in' in cond && !cond.in.includes(v)) return false;
    } else if (v !== cond) return false;
  }
  return true;
}

// ---------- table API ----------

/** Rows of `table` matching filters, ordered by `order` (column name, prefix '-' for descending). */
// Columns fetched for list(): everything except `raw` (the untouched Garmin response, kept for the coach and for
// re-mapping, never shown) on the wearable tables, where it is most of the payload. save() upserts only the
// columns it is given, so a row read without `raw` and saved back keeps its `raw`.
const LIST_COLUMNS = {
  activities: 'id,athlete_id,source,external_id,sport,name,start_time,local_date,duration_sec,moving_sec,distance_m,avg_hr,max_hr,' +
    'avg_pace_sec_km,avg_cadence,elevation_gain_m,calories,training_load,aerobic_te,anaerobic_te,vo2max,recovery_hr,laps,file_path,' +
    'sync_status,synced_at,matched_session_id,match_status,match_score,series,detail_status,detail_error,created_at,updated_at',
  daily_metrics: 'id,athlete_id,date,metric,value,value_text,source,measured_at,synced_at,sync_status,external_id,created_at',
};

// Reads are cached for a short while and dropped for a table whenever this app writes to it, so moving between
// tabs, or a redraw after logging water, does not fetch every table again. invalidate() drops everything
// (after the server wrote, e.g. a Garmin sync).
const CACHE_MS = 60_000;
const cache = new Map(); // key → { at, promise }
export function invalidate(table = null) {
  for (const k of [...cache.keys()]) if (!table || k.startsWith(table + '|')) cache.delete(k);
}
const copy = (rows) => rows.map((r) => ({ ...r }));

export async function list(table, filters = {}, order = null) {
  const key = `${table}|${uid}|${JSON.stringify(filters)}|${order || ''}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return copy(await hit.promise);
  const promise = fetchList(table, filters, order);
  cache.set(key, { at: Date.now(), promise });
  try {
    return copy(await promise);
  } catch (e) {
    cache.delete(key);
    throw e;
  }
}

async function fetchList(table, filters, order) {
  let rows;
  if (mode === 'local') {
    rows = ((await idbRun(table, 'readonly', (s) => s.getAll())) || []).filter((r) => matches(r, filters));
  } else {
    let q = sb.from(table).select(LIST_COLUMNS[table] || '*');
    for (const [k, cond] of Object.entries(filters)) {
      if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
        if ('gte' in cond) q = q.gte(k, cond.gte);
        if ('lte' in cond) q = q.lte(k, cond.lte);
        if ('in' in cond) q = q.in(k, cond.in);
      } else if (cond === null) q = q.is(k, null);
      else q = q.eq(k, cond);
    }
    const { data, error } = await q.limit(10000);
    if (error) throw error;
    rows = data;
  }
  if (order) {
    const desc = order.startsWith('-');
    const col = desc ? order.slice(1) : order;
    rows.sort((a, b) => (a[col] === b[col] ? 0 : (a[col] ?? '') < (b[col] ?? '') ? -1 : 1) * (desc ? -1 : 1));
  }
  return rows;
}

export async function get(table, id) {
  if (mode === 'local') return (await idbRun(table, 'readonly', (s) => s.get(id))) || null;
  const { data, error } = await sb.from(table).select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

/** Inserts or replaces whole rows (ids are made on the client). Fills athlete_id. Returns the rows. */
export async function save(table, rowOrRows) {
  const rows = (Array.isArray(rowOrRows) ? rowOrRows : [rowOrRows]).map((r) => {
    const row = { ...r };
    if (!row.id) row.id = newId();
    if (table !== 'profiles' && !row.athlete_id) row.athlete_id = uid;
    const now = new Date().toISOString();
    if (HAS_UPDATED_AT.has(table)) row.updated_at = now;
    if (!NO_CREATED_AT.has(table) && !row.created_at) row.created_at = now;
    return row;
  });
  if (!rows.length) return [];
  invalidate(table);
  if (mode === 'local') {
    await idbRun(table, 'readwrite', (s) => {
      for (const r of rows) s.put(r);
    });
  } else {
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await sb.from(table).upsert(rows.slice(i, i + 500));
      if (error) throw error;
    }
  }
  return Array.isArray(rowOrRows) ? rows : rows[0];
}

export async function remove(table, id) {
  invalidate(table);
  if (mode === 'local') return idbRun(table, 'readwrite', (s) => s.delete(id));
  const { error } = await sb.from(table).delete().eq('id', id);
  if (error) throw error;
}

// ---------- photos ----------
// Paths are "<athlete_id>/<folder>/<name>.jpg" so storage rules can check the owner.

export const photoPath = (folder, name) => `${uid}/${folder}/${name}.jpg`;

export async function uploadPhoto(path, blob) {
  if (mode === 'local') return idbRun('files', 'readwrite', (s) => s.put(blob, path));
  const { error } = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', upsert: true });
  if (error) throw error;
}

export async function downloadPhoto(path) {
  if (mode === 'local') return (await idbRun('files', 'readonly', (s) => s.get(path))) || null;
  const { data, error } = await sb.storage.from('photos').download(path);
  if (error) return null;
  return data;
}

export async function deletePhotos(paths) {
  if (!paths.length) return;
  if (mode === 'local') {
    await idbRun('files', 'readwrite', (s) => paths.forEach((p) => s.delete(p)));
    return;
  }
  await sb.storage.from('photos').remove(paths);
}
