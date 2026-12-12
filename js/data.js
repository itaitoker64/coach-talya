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
  // Stage 07 (0008_saved_foods.sql)
  'saved_foods',
  // Stage 09 (0010_shopping_lists.sql)
  'shopping_lists',
];

// Columns that only some tables have (an unknown column makes the database reject the row).
const HAS_UPDATED_AT = new Set(['profiles', 'exercises', 'programs', 'workout_sessions', 'set_logs', 'recipes', 'meal_prep_batches',
  'shopping_list_items', 'supplements', 'integrations', 'activities', 'assessments', 'challenges', 'weekly_checkins', 'saved_foods', 'shopping_lists']);
const NO_CREATED_AT = new Set(['program_phases', 'workout_templates', 'workout_blocks', 'exercise_prescriptions']);

export const mode = SUPABASE_URL && SUPABASE_ANON_KEY ? 'supabase' : 'local';
const LOCAL_USER = '00000000-0000-4000-8000-000000000001';

let sb = null;
let uid = null;    // the signed-in account
let acting = null; // a coach viewing one of her athletes: whose rows are read and written

/** Whose data the screens show and write: the athlete, or for a coach the athlete she has open. */
export const userId = () => acting || uid;
/** The signed-in account itself (a coach's own profile). */
export const selfId = () => uid;
export const viewingAthlete = () => !!acting;
/** A coach opens an athlete's data (RLS lets a linked coach read and write it). null = own data. */
export function setActing(athleteId) {
  acting = athleteId && athleteId !== uid ? athleteId : null;
  invalidate();
}

/** Athletes linked to the signed-in coach (Supabase only). */
export async function coachAthletes() {
  if (mode !== 'supabase' || !uid) return [];
  const { data, error } = await sb.from('coach_athletes').select('athlete_id').eq('coach_id', uid);
  if (error) throw error;
  return (data || []).map((r) => r.athlete_id);
}
/** Coaches linked to the signed-in athlete (Supabase mode; none in local mode). */
export async function myCoaches() {
  if (mode !== 'supabase' || !uid) return [];
  const { data, error } = await sb.from('coach_athletes').select('coach_id').eq('athlete_id', uid);
  if (error) throw error;
  return (data || []).map((r) => r.coach_id);
}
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
  let user = data.session?.user || null;
  // Opened without a connection after the access token expired: the token cannot be refreshed now, but the
  // stored session still says who is signed in, which is all the offline copy needs. It refreshes once online.
  if (!user && offline()) user = storedUser();
  uid = user?.id || null;
  if (uid) flushOutbox();
  return user;
}

function storedUser() {
  try {
    const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
    const v = key && JSON.parse(localStorage.getItem(key));
    return v?.user?.id ? v.user : null;
  } catch {
    return null;
  }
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
  if (sb) {
    await flushOutbox();
    await sb.auth.signOut();
    // The offline copy belongs to this account: nothing of it stays on the device.
    invalidate();
    const db = await idb?.catch(() => null);
    db?.close();
    idb = null;
    await new Promise((r) => { const req = indexedDB.deleteDatabase('coach-talya-mirror'); req.onsuccess = req.onerror = req.onblocked = r; });
    forgetKnownQueries();
  }
  uid = null;
  acting = null;
}

// ---------- local backend (IndexedDB) ----------

// Local mode keeps everything here. In Supabase mode a separate database ('coach-talya-mirror') holds a copy of
// what was last read plus the outbox of writes made without a connection (see "offline" below).
let idb;
function openLocal() {
  if (!idb) {
    idb = new Promise((resolve, reject) => {
      const req = indexedDB.open(mode === 'local' ? 'coach-talya-local' : 'coach-talya-mirror', 7); // bump when TABLES grows
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const t of TABLES) if (!db.objectStoreNames.contains(t)) db.createObjectStore(t, { keyPath: 'id' });
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
        if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true });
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

// ---------- offline (Supabase mode) ----------
// Reads that reach the server are copied into the mirror; without a connection, reads come from the mirror.
// Writes without a connection go to the mirror and to the outbox, and are sent in order when the connection is
// back. Ids are made here, and every write is an upsert or a delete by id, so sending one twice is harmless.

const NET_ERR = /failed to fetch|networkerror|load failed|network request failed|fetch failed/i;
const isNetErr = (e) => !!e && NET_ERR.test(String(e.message || e));
const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

const queueListeners = new Set();
/** fn({ pending, failed }) whenever the outbox changes. */
export function onQueueChange(fn) {
  queueListeners.add(fn);
  return () => queueListeners.delete(fn);
}
export async function queueState() {
  if (mode === 'local') return { pending: 0, failed: 0 };
  const all = (await idbRun('outbox', 'readonly', (st) => st.getAll())) || [];
  return { pending: all.filter((x) => !x.failed).length, failed: all.filter((x) => x.failed).length };
}
async function notifyQueue() {
  const st = await queueState();
  queueListeners.forEach((fn) => fn(st));
}

async function mirrorPut(table, rows) {
  if (rows.length) await idbRun(table, 'readwrite', (st) => rows.forEach((r) => st.put(r))).catch(() => {});
}

async function enqueue(entry) {
  if (entry.table) lastWrite.set(entry.table, Date.now());
  if (entry.op === 'save') await mirrorPut(entry.table, entry.rows);
  if (entry.op === 'remove') await idbRun(entry.table, 'readwrite', (st) => st.delete(entry.id));
  await idbRun('outbox', 'readwrite', (st) => st.add({ ...entry, at: new Date().toISOString() }));
  notifyQueue();
}

async function sendRemote(entry) {
  if (entry.op === 'save') {
    for (let i = 0; i < entry.rows.length; i += 500) {
      const { error } = await sb.from(entry.table).upsert(entry.rows.slice(i, i + 500));
      if (error) throw error;
    }
  } else if (entry.op === 'remove') {
    const { error } = await sb.from(entry.table).delete().eq('id', entry.id);
    if (error) throw error;
  } else if (entry.op === 'upload') {
    const blob = await idbRun('files', 'readonly', (st) => st.get(entry.path));
    if (!blob) return; // deleted again before it could be sent
    const { error } = await sb.storage.from('photos').upload(entry.path, blob, { contentType: 'image/jpeg', upsert: true });
    if (error) throw error;
    await idbRun('files', 'readwrite', (st) => st.delete(entry.path));
  } else if (entry.op === 'deletePhotos') {
    const { error } = await sb.storage.from('photos').remove(entry.paths);
    if (error) throw error;
  }
}

let flushing = null;
/** Sends queued writes in order. Stops at the first network failure; a write the server refuses is kept, marked failed. */
export function flushOutbox() {
  if (mode === 'local' || !sb || offline()) return Promise.resolve(0);
  flushing ||= (async () => {
    let sent = 0;
    const touched = new Set();
    try {
      const all = (await idbRun('outbox', 'readonly', (st) => st.getAll())) || [];
      for (const entry of all.filter((x) => !x.failed)) {
        try {
          await sendRemote(entry);
        } catch (e) {
          if (isNetErr(e)) break;
          await idbRun('outbox', 'readwrite', (st) => st.put({ ...entry, failed: true, error: String(e.message || e).slice(0, 300) }));
          continue;
        }
        await idbRun('outbox', 'readwrite', (st) => st.delete(entry.seq));
        touched.add(entry.table || '*');
        sent++;
      }
    } finally {
      flushing = null;
      if (touched.has('*')) invalidate();
      else touched.forEach((tb) => invalidate(tb));
      notifyQueue();
      // more may have been queued while this round was sending
      if (sent && await hasPending()) setTimeout(() => flushOutbox(), 0);
    }
    return sent;
  })();
  return flushing;
}

/** Drops writes the server refused (after the athlete has seen them). */
export async function discardFailed() {
  const all = (await idbRun('outbox', 'readonly', (st) => st.getAll())) || [];
  const failed = all.filter((x) => x.failed);
  await idbRun('outbox', 'readwrite', (st) => failed.forEach((x) => st.delete(x.seq)));
  // The refused rows never reached the server: take them off the phone's copy too (the next read brings back
  // the server's version of any row that already existed there).
  for (const x of failed) {
    if (x.op !== 'save' || !x.table) continue;
    await idbRun(x.table, 'readwrite', (st) => x.rows.forEach((r) => st.delete(r.id))).catch(() => {});
    invalidate(x.table);
  }
  notifyQueue();
}

if (typeof window !== 'undefined') window.addEventListener('online', () => flushOutbox());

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
// Queries the server has answered on this phone (even with nothing), so an empty answer can also be shown at once.
const KNOWN_KEY = 'coach-talya.known-queries';
let knownQueries = null;
function known() {
  if (!knownQueries) { try { knownQueries = new Set(JSON.parse(localStorage.getItem(KNOWN_KEY) || '[]')); } catch { knownQueries = new Set(); } }
  return knownQueries;
}
function rememberQuery(key) {
  const k = known();
  if (k.has(key)) return;
  k.add(key);
  const list = [...k].slice(-600);
  knownQueries = new Set(list);
  try { localStorage.setItem(KNOWN_KEY, JSON.stringify(list)); } catch { /* full */ }
}
export function forgetKnownQueries() {
  knownQueries = new Set();
  try { localStorage.removeItem(KNOWN_KEY); } catch { /* ignore */ }
}

export async function list(table, filters = {}, order = null) {
  const key = `${table}|${userId()}|${JSON.stringify(filters)}|${order || ''}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return copy(await hit.promise);
  if (mode === 'supabase' && !offline() && !(await hasPending(table))) {
    const mirrored = await mirrorList(table, filters).catch(() => []);
    if (mirrored.length || known().has(key)) {
      const shown = sortRows(mirrored, order);
      cache.set(key, { at: Date.now(), promise: Promise.resolve(shown) });
      const asked = Date.now();
      serverList(table, filters).then(async (rows) => {
        if (wroteSince(table, asked) || await hasPending(table)) return; // a write is on its way: the mirror is newer
        const cur = cache.get(key);
        if (cur) cache.set(key, { at: Date.now(), promise: Promise.resolve(sortRows(rows, order)) });
        if (signature(rows) !== signature(shown)) markStale(table);
      }).catch(() => {});
      return copy(shown);
    }
  }
  const promise = fetchList(table, filters, order);
  cache.set(key, { at: Date.now(), promise });
  if (mode === 'supabase') promise.then(() => { if (!offline()) rememberQuery(key); }, () => {});
  try {
    return copy(await promise);
  } catch (e) {
    cache.delete(key);
    throw e;
  }
}

async function mirrorList(table, filters) {
  return ((await idbRun(table, 'readonly', (st) => st.getAll())) || []).filter((r) => matches(r, filters));
}

// While writes to a table are waiting, reads of that table come from the mirror (which already has them), so the
// screen shows what was logged. Other tables are read from the server as usual.
async function hasPending(table = null) {
  if (mode === 'local') return false;
  const all = (await idbRun('outbox', 'readonly', (st) => st.getAll())) || [];
  return all.some((x) => !x.failed && (!table || x.table === table || !x.table));
}

// ---------- open from the phone, refresh from the server ----------
// A screen opens with what the phone already has (the mirror of earlier reads) and the server is asked at the same
// time. When the server's answer differs, onStale() listeners hear which tables changed, so the app can redraw.
// Mirror rows the server no longer has (deleted elsewhere) are dropped from the mirror for that query.
const staleListeners = new Set();
export function onStale(fn) {
  staleListeners.add(fn);
  return () => staleListeners.delete(fn);
}
let staleTables = new Set();
let staleTimer = null;
function markStale(table) {
  staleTables.add(table);
  clearTimeout(staleTimer);
  staleTimer = setTimeout(() => {
    const tables = staleTables;
    staleTables = new Set();
    staleListeners.forEach((fn) => { try { fn(tables); } catch (e) { console.error(e); } });
  }, 250);
}
// When each table was last written on this phone: a server answer that left before a write must not overwrite it.
const lastWrite = new Map();
const wroteSince = (table, t) => (lastWrite.get(table) || 0) >= t;
const stamp = (v) => (v == null ? '' : String(Date.parse(v) || v));
const signature = (rows) => rows.map((r) => `${r.id}:${stamp(r.updated_at)}`).sort().join('|');
async function mirrorReplace(table, filters, rows) {
  if (mode === 'local') return;
  const keep = new Set(rows.map((r) => r.id));
  await idbRun(table, 'readwrite', (st) => {
    const req = st.getAll();
    req.onsuccess = () => {
      for (const r of req.result || []) if (!keep.has(r.id) && matches(r, filters)) st.delete(r.id);
      for (const r of rows) st.put(r);
    };
  }).catch(() => {});
}

async function fetchList(table, filters, order) {
  let rows;
  if (mode === 'local') {
    rows = ((await idbRun(table, 'readonly', (s) => s.getAll())) || []).filter((r) => matches(r, filters));
  } else if (offline() || await hasPending(table)) {
    rows = await mirrorList(table, filters);
  } else {
    rows = await serverList(table, filters);
  }
  return sortRows(rows, order);
}

function sortRows(rows, order) {
  if (order) {
    const desc = order.startsWith('-');
    const col = desc ? order.slice(1) : order;
    rows.sort((a, b) => (a[col] === b[col] ? 0 : (a[col] ?? '') < (b[col] ?? '') ? -1 : 1) * (desc ? -1 : 1));
  }
  return rows;
}

async function serverList(table, filters) {
  let rows;
  const asked = Date.now();
  {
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
    if (error && isNetErr(error)) rows = await mirrorList(table, filters);
    else if (error) throw error;
    else {
      rows = data;
      if (!wroteSince(table, asked) && !(await hasPending(table))) mirrorReplace(table, filters, rows);
    }
  }
  return rows;
}

export async function get(table, id) {
  if (mode === 'local') return (await idbRun(table, 'readonly', (s) => s.get(id))) || null;
  if (offline() || await hasPending(table)) return (await idbRun(table, 'readonly', (st) => st.get(id))) || null;
  const local = await idbRun(table, 'readonly', (st) => st.get(id)).catch(() => null);
  const remote = sb.from(table).select('*').eq('id', id).maybeSingle().then(({ data, error }) => {
    if (error) throw error;
    if (data) mirrorPut(table, [data]);
    if (local && data && stamp(data.updated_at) !== stamp(local.updated_at)) markStale(table);
    return data;
  });
  if (local) { remote.catch(() => {}); return local; }
  const { data, error } = await remote.then((d) => ({ data: d }), (e) => ({ error: e }));
  if (error && isNetErr(error)) return (await idbRun(table, 'readonly', (st) => st.get(id))) || null;
  if (error) throw error;
  if (data) mirrorPut(table, [data]);
  return data;
}

/** Inserts or replaces whole rows (ids are made on the client). Fills athlete_id. Returns the rows. */
export async function save(table, rowOrRows) {
  const rows = (Array.isArray(rowOrRows) ? rowOrRows : [rowOrRows]).map((r) => {
    const row = { ...r };
    if (!row.id) row.id = newId();
    if (table !== 'profiles' && !row.athlete_id) row.athlete_id = userId();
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
    // The screen updates at once: the row goes to the phone's copy and the outbox, and is sent in the background in
    // order. A write the server refuses stays in the outbox marked failed and shows in the top bar.
    await enqueue({ op: 'save', table, rows });
    flushOutbox();
  }
  return Array.isArray(rowOrRows) ? rows : rows[0];
}

export async function remove(table, id) {
  invalidate(table);
  if (mode === 'local') return idbRun(table, 'readwrite', (s) => s.delete(id));
  await enqueue({ op: 'remove', table, id });
  flushOutbox();
}

// ---------- photos ----------
// Paths are "<athlete_id>/<folder>/<name>.jpg" so storage rules can check the owner.

export const photoPath = (folder, name) => `${userId()}/${folder}/${name}.jpg`;

export async function uploadPhoto(path, blob) {
  if (mode === 'local') return idbRun('files', 'readwrite', (s) => s.put(blob, path));
  if (offline() || await hasPending()) {
    await idbRun('files', 'readwrite', (st) => st.put(blob, path));
    await enqueue({ op: 'upload', path });
    return void flushOutbox();
  }
  const { error } = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', upsert: true });
  if (error && isNetErr(error)) {
    await idbRun('files', 'readwrite', (st) => st.put(blob, path));
    return enqueue({ op: 'upload', path });
  }
  if (error) throw error;
}

export async function downloadPhoto(path) {
  if (mode === 'local') return (await idbRun('files', 'readonly', (s) => s.get(path))) || null;
  const kept = await idbRun('files', 'readonly', (st) => st.get(path)).catch(() => null); // not yet uploaded
  if (kept) return kept;
  if (offline()) return null;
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
  await idbRun('files', 'readwrite', (st) => paths.forEach((p) => st.delete(p))).catch(() => {});
  if (offline() || await hasPending()) {
    await enqueue({ op: 'deletePhotos', paths });
    return void flushOutbox();
  }
  const { error } = await sb.storage.from('photos').remove(paths);
  if (error && isNetErr(error)) await enqueue({ op: 'deletePhotos', paths });
}
