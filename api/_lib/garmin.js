// Garmin Personal API sync — server side only (Vercel functions). Never imported by the browser.
//
// Sources for the API surface (read 10 Dec 2026):
//   https://developer.garmin.com/gc-developer-program/personal/personal-api/  (key → token exchange)
//   https://developer.garmin.com/gc-developer-program/personal/personal-faq/  (24 h tokens, no refresh token)
//   https://github.com/garmin/connect-personal-api-python (Apache-2.0)       (base URL, endpoint paths, headers)
// Garmin does not document the response FIELDS. The mapping below reads the Garmin Connect field names with
// fallbacks, keeps every response unchanged in `raw`, and records which field names each endpoint returned in
// sync_runs.details (names only, no values) so the mapping can be checked against the first real sync.

import { unzipFit, analyseFit } from './fit.js';

export const GARMIN_BASE = 'https://personal.connectapi.garmin.com';
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';
const REFRESH_WINDOW_MS = 60 * 60 * 1000; // renew the 24 h token when less than an hour is left (as Garmin's client does)

export class GarminError extends Error {
  constructor(message, status = 0, where = '') {
    super(message);
    this.status = status;
    this.where = where;
  }
}

/** First non-null value among the given keys (dotted paths allowed). */
export function pick(obj, ...keys) {
  for (const k of keys) {
    const v = k.split('.').reduce((o, p) => (o == null ? undefined : o[p]), obj);
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return null;
}
const num = (v) => (v && typeof v === 'object' && 'value' in v ? num(v.value) : v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const isoDay = (d) => d.toISOString().slice(0, 10);
export const addDaysIso = (iso, n) => isoDay(new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400000));

/** JWT expiry (ms) from its payload, without verifying it — only used to know when to renew. */
export function jwtExpiry(token) {
  try {
    const p = JSON.parse(Buffer.from(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return typeof p.exp === 'number' ? p.exp * 1000 : null;
  } catch {
    return null;
  }
}

/** Exchanges the Personal API key for a bearer token. The response body is the raw token. */
export async function exchangeKey(apiKey, fetchImpl = fetch) {
  const r = await fetchImpl(GARMIN_BASE + TOKEN_PATH, { method: 'POST', headers: { Accept: '*/*', Authorization: `ApiKey ${apiKey}` } });
  const text = (await r.text()).trim();
  if (!r.ok) throw new GarminError(r.status === 401 || r.status === 403 ? 'key_rejected' : `token_http_${r.status}`, r.status, 'token');
  if (!text || text.split('.').length !== 3) throw new GarminError('token_unexpected', r.status, 'token');
  const exp = jwtExpiry(text) ?? Date.now() + 24 * 3600 * 1000;
  return { token: text, expiresAt: new Date(exp).toISOString() };
}

export function tokenStillGood(secret, now = Date.now()) {
  return !!(secret?.access_token && secret.expires_at && Date.parse(secret.expires_at) - now > REFRESH_WINDOW_MS);
}

/** Binary download (activity FIT files). */
export function downloader(token, fetchImpl = fetch) {
  return async function download(path) {
    const r = await fetchImpl(GARMIN_BASE + path, { headers: { Accept: '*/*', Authorization: `Bearer ${token}` } });
    // Garmin answered 406 to Accept: application/octet-stream (live, 2026-12-10), so accept anything.
    if (!r.ok) throw new GarminError(`http_${r.status}`, r.status, path.split('/').slice(0, 3).join('/'));
    return Buffer.from(await r.arrayBuffer());
  };
}

export function client(token, fetchImpl = fetch) {
  return async function get(path, params = {}) {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)])).toString();
    const r = await fetchImpl(GARMIN_BASE + path + (qs ? `?${qs}` : ''), { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } });
    const text = await r.text();
    if (!r.ok) throw new GarminError(`http_${r.status}`, r.status, path.split('/').slice(0, 3).join('/'));
    if (!text.trim()) return null;
    try {
      return JSON.parse(text);
    } catch {
      throw new GarminError('not_json', r.status, path);
    }
  };
}

/** Field names present (no values), for the sync log. */
export function shapeOf(v, depth = 0) {
  if (v === null || v === undefined) return 'null';
  if (Array.isArray(v)) {
    if (!v.length) return [];
    // Describe the fullest element: the first day in a range is often empty (watch not worn yet).
    const filled = (o) => (o && typeof o === 'object' ? Object.values(o).filter((x) => x !== null && x !== undefined).length : 0);
    return [shapeOf(v.reduce((best, x) => (filled(x) > filled(best) ? x : best), v[0]), depth)];
  }
  if (typeof v === 'object') {
    if (depth >= 2) return Object.keys(v).sort();
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k] && typeof v[k] === 'object' ? shapeOf(v[k], depth + 1) : v[k] === null ? 'null' : typeof v[k]]));
  }
  return typeof v;
}

const asList = (v, ...keys) => {
  if (Array.isArray(v)) return v;
  for (const k of keys) if (Array.isArray(v?.[k])) return v[k];
  return v && typeof v === 'object' ? [v] : [];
};

// "2026-12-10 07:00:00" (GMT) → ISO; numbers are epoch ms or s.
function toIso(gmt, epoch) {
  if (typeof gmt === 'string' && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(gmt)) {
    const s = gmt.replace(' ', 'T');
    return new Date(/Z|[+-]\d{2}:?\d{2}$/.test(s) ? s : s + 'Z').toISOString();
  }
  const n = num(epoch);
  if (n != null) return new Date(n > 1e12 ? n : n * 1000).toISOString();
  return null;
}

/** One Garmin activity → an `activities` row (without athlete_id / id). Unknown → null; raw kept whole. */
export function mapActivity(a, syncedAt) {
  const id = pick(a, 'activityId', 'summaryId', 'activityUUID');
  const startIso = toIso(pick(a, 'startTimeGMT'), pick(a, 'beginTimestamp', 'startTimeInSeconds'));
  const local = pick(a, 'startTimeLocal');
  let localDate = typeof local === 'string' ? local.slice(0, 10) : null;
  if (!localDate && startIso) {
    const off = num(pick(a, 'startTimeOffsetInSeconds')) || 0;
    localDate = new Date(Date.parse(startIso) + off * 1000).toISOString().slice(0, 10);
  }
  const speed = num(pick(a, 'averageSpeed', 'averageSpeedInMetersPerSecond'));
  const distance = num(pick(a, 'distance', 'distanceInMeters'));
  const duration = num(pick(a, 'duration', 'durationInSeconds', 'elapsedDuration'));
  const sport = String(pick(a, 'activityType.typeKey', 'activityType') || 'other').toLowerCase();
  const ok = id != null && startIso && localDate;
  return {
    source: 'garmin',
    external_id: id != null ? String(id) : '',
    sport,
    name: String(pick(a, 'activityName') || ''),
    start_time: startIso || syncedAt,
    local_date: localDate || syncedAt.slice(0, 10),
    duration_sec: duration,
    moving_sec: num(pick(a, 'movingDuration', 'movingDurationInSeconds')),
    distance_m: distance,
    avg_hr: num(pick(a, 'averageHR', 'averageHeartRateInBeatsPerMinute')),
    max_hr: num(pick(a, 'maxHR', 'maxHeartRateInBeatsPerMinute')),
    avg_pace_sec_km: speed ? Math.round(1000 / speed) : distance && duration ? Math.round((duration / distance) * 1000) : null,
    avg_cadence: num(pick(a, 'averageRunningCadenceInStepsPerMinute', 'averageRunCadence')),
    elevation_gain_m: num(pick(a, 'elevationGain', 'totalElevationGainInMeters')),
    calories: num(pick(a, 'calories', 'activeKilocalories')),
    training_load: num(pick(a, 'activityTrainingLoad')),
    aerobic_te: num(pick(a, 'aerobicTrainingEffect')),
    anaerobic_te: num(pick(a, 'anaerobicTrainingEffect')),
    vo2max: num(pick(a, 'vO2MaxValue')),
    recovery_hr: null, // not in the summary; comes from the FIT file (fetchDetails)
    laps: [],
    detail_status: /run/.test(sport) ? 'pending' : 'none',
    raw: a,
    sync_status: ok ? 'synced' : 'error',
    synced_at: syncedAt,
  };
}

/** Daily metrics from the wellness endpoints → `daily_metrics` rows. Every row keeps its source object in raw. */
export function mapDailies({ dailies, steps, sleep, hrv }, syncedAt) {
  const rows = [];
  const add = (date, metric, value, raw, measuredAt = null, valueText = '') => {
    if (!date || (value == null && !valueText)) return;
    rows.push({ date: String(date).slice(0, 10), metric, value, value_text: valueText, source: 'garmin', measured_at: measuredAt, synced_at: syncedAt, sync_status: 'synced', external_id: '', raw });
  };
  // Personal API (seen live 2026-12-10): { data: [{ calendarDate, heartRate: { restingValue }, movement: { steps },
  // stress: { avgLevel }, bodyBattery: { latestValue, maxValue }, intensityMinutes: { moderate, vigorous } }] }.
  // The flat Garmin Connect names stay as fallbacks.
  for (const d of asList(dailies, 'data', 'dailySummaries', 'summaries')) {
    const date = pick(d, 'calendarDate', 'summaryDate');
    add(date, 'resting_hr', num(pick(d, 'heartRate.restingValue', 'restingHeartRate', 'restingHeartRateInBeatsPerMinute')), d);
    add(date, 'steps', num(pick(d, 'movement.steps', 'totalSteps', 'steps')), d);
    add(date, 'stress_avg', num(pick(d, 'stress.avgLevel', 'averageStressLevel')), d);
    add(date, 'body_battery', num(pick(d, 'bodyBattery.latestValue', 'bodyBattery.maxValue', 'bodyBatteryMostRecentValue', 'bodyBatteryHighestValue')), d);
    const im = num(pick(d, 'intensityMinutes.moderate', 'moderateIntensityMinutes')), iv = num(pick(d, 'intensityMinutes.vigorous', 'vigorousIntensityMinutes'));
    if (im != null || iv != null) add(date, 'intensity_minutes', (im || 0) + 2 * (iv || 0), d);
  }
  const haveSteps = new Set(rows.filter((r) => r.metric === 'steps').map((r) => r.date));
  for (const s of asList(steps, 'values')) {
    const date = pick(s, 'calendarDate', 'date');
    if (!haveSteps.has(String(date).slice(0, 10))) add(date, 'steps', num(pick(s, 'totalSteps', 'steps', 'value')), s);
  }
  for (const s of asList(sleep, 'dailySleepDTOs', 'sleepSummaries')) {
    const d = s.dailySleepDTO || s;
    const date = pick(d, 'calendarDate', 'sleepNeed.calendarDate');
    add(date, 'sleep_sec', num(pick(d, 'sleepTimeSeconds', 'durationInSeconds')), s, toIso(null, pick(d, 'sleepEndTimestampGMT')));
    add(date, 'sleep_score', num(pick(d, 'sleepScores.overall.value', 'overallSleepScore.value', 'sleepScore')), s);
  }
  for (const h0 of asList(hrv, 'hrvSummaries')) {
    const h = h0?.hrvSummary || h0;
    const date = pick(h, 'calendarDate');
    add(date, 'hrv_ms', num(pick(h, 'lastNightAvg', 'lastNight')), h);
    const status = pick(h, 'status');
    if (status) add(date, 'hrv_status', null, h, null, String(status));
  }
  // One row per (date, metric): the last one wins.
  return [...new Map(rows.map((r) => [`${r.date}|${r.metric}`, r])).values()];
}

/** Weigh-ins (body-composition scale or manual entry in Garmin Connect) → `measurements` rows. */
export function mapWeights(w, syncedAt) {
  const out = [];
  for (const d of asList(w, 'dailyWeightSummaries', 'dateWeightList')) {
    const list = d.allWeightMetrics || (d.latestWeight ? [d.latestWeight] : [d]);
    for (const m of list) {
      let kg = num(pick(m, 'weight'));
      if (kg == null) continue;
      if (kg > 1000) kg = Math.round(kg / 10) / 100; // Garmin Connect reports grams
      const date = String(pick(m, 'calendarDate', 'summaryDate') || pick(d, 'summaryDate', 'calendarDate') || '').slice(0, 10);
      if (!date) continue;
      const id = pick(m, 'samplePk', 'timestampGMT', 'date');
      out.push({ date, kind: 'weight', value: kg, unit: 'kg', source: 'garmin', notes: '', measured_at: toIso(null, pick(m, 'timestampGMT', 'date')),
        synced_at: syncedAt, sync_status: 'synced', external_id: id != null ? `garmin:${id}` : `garmin:${date}:${kg}` });
    }
  }
  return out;
}

/**
 * Pulls everything for one window. Each endpoint is independent: one failing does not stop the rest.
 * Returns { activities, metrics, weights, shapes, errors }.
 */
export async function pull(get, { from, to }, syncedAt) {
  const shapes = {}, errors = [];
  const call = async (name, path, params, { quiet = false } = {}) => {
    try {
      const v = await get(path, params);
      shapes[name] = shapeOf(v);
      return v;
    } catch (e) {
      if (quiet) shapes[name] = `failed ${e.status || 0}`;
      else errors.push({ endpoint: name, status: e.status || 0, error: e.message });
      return null;
    }
  };
  const acts = [];
  for (let start = 0; start < 1000; start += 100) {
    const page = await call(start ? `activities@${start}` : 'activities', '/activitylist-service/activities/search/activities', { start, limit: 100, startDate: from, endDate: to });
    const list = asList(page, 'activityList', 'activities');
    acts.push(...list);
    if (list.length < 100) break;
  }
  // Steps come inside the daily summaries; the separate steps endpoint answered 400 on the Personal API.
  const steps = null;
  const [dailies, sleep, weight] = [
    await call('dailies', '/usersummary-service/v2/dailysummaries', { startDate: from, endDate: to }),
    await call('sleep', '/sleep-service/sleep/dailySleepSummariesByDate', { startDate: from, endDate: to }),
    await call('weight', `/weight-service/weight/range/${from}/${to}`, { includeAll: true }),
  ];
  let hrv = await call('hrv', `/hrv-service/hrv/daily/${from}/${to}`);
  const hrvFailed = errors.some((e) => e.endpoint === 'hrv');
  if (!hrvFailed && !asList(hrv, 'hrvSummaries').some((h) => h && Object.keys(h).length)) {
    // The range call came back empty live. Unverified fallback: the per-night endpoint, last 3 nights.
    const nights = [];
    for (let i = 0; i < 3; i++) {
      const day = addDaysIso(to, -i);
      if (day < from) break;
      const v = await call(`hrv@${day}`, `/hrv-service/hrv/${day}`, undefined, { quiet: true });
      if (v) nights.push(v);
    }
    if (nights.length) hrv = nights;
  }
  return {
    activities: acts.map((a) => mapActivity(a, syncedAt)),
    metrics: mapDailies({ dailies, steps, sleep, hrv }, syncedAt),
    weights: mapWeights(weight, syncedAt),
    shapes,
    errors,
  };
}

// ---------- Supabase (service role, server only) ----------

export function db(url, serviceKey, fetchImpl = fetch) {
  // New-style secret keys (sb_secret_…) go in the apikey header only; legacy service_role JWTs also as Bearer.
  const isJwt = serviceKey.split('.').length === 3;
  const h = { apikey: serviceKey, ...(isJwt ? { Authorization: `Bearer ${serviceKey}` } : {}), 'Content-Type': 'application/json' };
  const req = async (method, path, body, extra = {}) => {
    const r = await fetchImpl(`${url}/rest/v1/${path}`, { method, headers: { ...h, ...extra }, body: body == null ? undefined : JSON.stringify(body) });
    const text = await r.text();
    if (!r.ok) throw new Error(`db ${method} ${path.split('?')[0]}: ${r.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };
  return {
    select: (table, query) => req('GET', `${table}?${query}`),
    insert: (table, rows, prefer = 'return=minimal') => req('POST', table, rows, { Prefer: prefer }),
    upsert: (table, rows, onConflict) => req('POST', `${table}?on_conflict=${onConflict}`, rows, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
    update: (table, query, patch) => req('PATCH', `${table}?${query}`, patch, { Prefer: 'return=minimal' }),
    remove: (table, query) => req('DELETE', `${table}?${query}`, null, { Prefer: 'return=minimal' }),
    /** The user behind a browser session token (null when it is not valid). */
    async user(accessToken) {
      const r = await fetchImpl(`${url}/auth/v1/user`, { headers: { apikey: serviceKey, Authorization: `Bearer ${accessToken}` } });
      return r.ok ? r.json() : null;
    },
  };
}

const inList = (ids) => `(${ids.map((x) => `"${String(x).replace(/"/g, '')}"`).join(',')})`;

/** Writes pulled data for one athlete. Existing Garmin activities are updated in place; nothing manual is touched. */
export async function store(d, athleteId, pulled) {
  const counts = { activities_new: 0, activities_updated: 0, metrics: 0, weights_new: 0 };
  const acts = pulled.activities.filter((a) => a.external_id);
  if (acts.length) {
    const existing = await d.select('activities', `select=id,external_id&athlete_id=eq.${athleteId}&source=eq.garmin&external_id=in.${inList(acts.map((a) => a.external_id))}`);
    const byExt = new Map(existing.map((e) => [e.external_id, e.id]));
    const fresh = acts.filter((a) => !byExt.has(a.external_id)).map((a) => ({ ...a, athlete_id: athleteId, match_status: 'unmatched' }));
    if (fresh.length) {
      try {
        await d.insert('activities', fresh);
      } catch (e) {
        // Database without migration 0006 yet: store the summaries, the FIT step waits for the column.
        if (!/detail_status/.test(e.message)) throw e;
        await d.insert('activities', fresh.map(({ detail_status, ...rest }) => rest));
      }
    }
    for (const a of acts.filter((x) => byExt.has(x.external_id))) {
      // Keep the athlete's match decision; refresh the measured values and raw data.
      const { laps, recovery_hr, detail_status, ...measured } = a; // FIT-derived fields are filled by fetchDetails
      await d.update('activities', `id=eq.${byExt.get(a.external_id)}`, { ...measured, updated_at: a.synced_at });
    }
    counts.activities_new = fresh.length;
    counts.activities_updated = acts.length - fresh.length;
  }
  if (pulled.metrics.length) {
    await d.upsert('daily_metrics', pulled.metrics.map((m) => ({ ...m, athlete_id: athleteId })), 'athlete_id,date,metric,source');
    counts.metrics = pulled.metrics.length;
  }
  if (pulled.weights.length) {
    const have = await d.select('measurements', `select=external_id&athlete_id=eq.${athleteId}&source=eq.garmin&external_id=in.${inList(pulled.weights.map((w) => w.external_id))}`);
    const seen = new Set(have.map((h) => h.external_id));
    const fresh = pulled.weights.filter((w) => !seen.has(w.external_id)).map((w) => ({ ...w, athlete_id: athleteId }));
    if (fresh.length) await d.insert('measurements', fresh);
    counts.weights_new = fresh.length;
  }
  return counts;
}

/**
 * Laps, per-interval recovery and the heart-rate series from each run's FIT file. At most `limit` files per
 * sync (the function has a time budget); the rest stay 'pending' for the next run. A file that cannot be
 * read is marked 'failed' with the reason and not retried.
 */
export async function fetchDetails(d, athleteId, download, { limit = 6 } = {}) {
  const q = (status, extra = '') =>
    d.select('activities', `select=id,external_id&athlete_id=eq.${athleteId}&source=eq.garmin&detail_status=eq.${status}${extra}&order=start_time.desc&limit=${limit}`);
  // Files that failed for a reason on our side (the 406 from a wrong Accept header) are tried again.
  const todo = [...(await q('pending')), ...(await q('failed', '&detail_error=eq.http_406'))].slice(0, limit);
  const out = { done: 0, failed: 0, errors: [] };
  for (const a of todo) {
    try {
      const fit = unzipFit(await download(`/download-service/files/activity/${a.external_id}`));
      const r = analyseFit(fit);
      await d.update('activities', `id=eq.${a.id}`, { laps: r.laps, recovery_hr: r.recovery_hr, series: r.series, detail_status: 'done', detail_error: '' });
      out.done++;
    } catch (e) {
      const msg = String(e.message || e).slice(0, 120);
      // 401 = token problem, not the file: leave it pending.
      if (e.status !== 401) await d.update('activities', `id=eq.${a.id}`, { detail_status: 'failed', detail_error: msg });
      out.failed++;
      out.errors.push({ id: String(a.external_id), error: msg });
    }
  }
  return out;
}

/**
 * Full sync for one athlete: token (cached in integration_secrets), pull, store, log in sync_runs,
 * update integrations. Never throws for Garmin errors — they are recorded on the integration.
 */
export async function syncAthlete(d, athleteId, { fetchImpl = fetch, now = new Date(), backfillDays = 30 } = {}) {
  const startedAt = now.toISOString();
  const [integ] = await d.select('integrations', `select=*&athlete_id=eq.${athleteId}&provider=eq.garmin`);
  if (!integ) return { ok: false, error: 'not_connected' };
  const [secret] = await d.select('integration_secrets', `select=*&integration_id=eq.${integ.id}`);
  if (!secret?.api_key) return { ok: false, error: 'not_connected' };

  const finish = async (status, patch, details, counts = {}) => {
    await d.insert('sync_runs', [{ athlete_id: athleteId, provider: 'garmin', started_at: startedAt, finished_at: new Date().toISOString(), status, counts, details }]);
    await d.update('integrations', `id=eq.${integ.id}`, { ...patch, updated_at: new Date().toISOString() });
  };

  let token = secret.access_token;
  if (!tokenStillGood(secret, now.getTime())) {
    try {
      const t = await exchangeKey(secret.api_key, fetchImpl);
      token = t.token;
      await d.update('integration_secrets', `integration_id=eq.${integ.id}`, { access_token: t.token, expires_at: t.expiresAt, updated_at: new Date().toISOString() });
    } catch (e) {
      const msg = e.message === 'key_rejected' ? 'key_rejected' : e.message;
      await finish('error', { status: 'error', last_error: msg }, { errors: [{ endpoint: 'token', status: e.status || 0, error: msg }] });
      return { ok: false, error: msg };
    }
  }

  const to = isoDay(now);
  // Incremental after the first sync — unless no daily metric has ever been stored (e.g. the first live sync
  // ran before the daily-summary mapping matched Garmin's format), then backfill again.
  const anyMetric = integ.last_sync_at ? (await d.select('daily_metrics', `select=id&athlete_id=eq.${athleteId}&source=eq.garmin&limit=1`)).length > 0 : false;
  const from = integ.last_sync_at && anyMetric ? addDaysIso(integ.last_sync_at.slice(0, 10), -2) : addDaysIso(to, -backfillDays);
  const pulled = await pull(client(token, fetchImpl), { from, to }, startedAt);
  if (pulled.errors.some((e) => e.status === 401)) {
    // Token revoked mid-way (key deleted): drop the cached token so the next run re-exchanges the key.
    await d.update('integration_secrets', `integration_id=eq.${integ.id}`, { access_token: null, expires_at: null });
  }
  let counts;
  try {
    counts = await store(d, athleteId, pulled);
  } catch (e) {
    await finish('error', { status: 'error', last_error: 'store_failed' }, { window: { from, to }, shapes: pulled.shapes, errors: [...pulled.errors, { endpoint: 'store', error: String(e.message).slice(0, 300) }] });
    return { ok: false, error: 'store_failed' };
  }
  // FIT files for runs: never fails the sync — problems are recorded per activity and in details.fit.
  let fit = { done: 0, failed: 0, errors: [] };
  try {
    fit = await fetchDetails(d, athleteId, downloader(token, fetchImpl));
  } catch (e) {
    fit.errors.push({ error: String(e.message).slice(0, 200) });
  }
  counts = { ...counts, laps_files: fit.done, laps_failed: fit.failed };
  const allFailed = pulled.errors.length >= 5; // activities, dailies, sleep, weight, hrv
  const status = allFailed ? 'error' : pulled.errors.length ? 'partial' : 'ok';
  await finish(status, {
    status: allFailed ? 'error' : 'connected',
    last_error: pulled.errors.length ? pulled.errors.map((e) => `${e.endpoint}:${e.status || e.error}`).join(', ').slice(0, 300) : '',
    ...(allFailed ? {} : { last_sync_at: startedAt }),
  }, { window: { from, to }, shapes: pulled.shapes, errors: pulled.errors, fit: fit.errors, unmapped_activities: pulled.activities.filter((a) => a.sync_status === 'error').length }, counts);
  return { ok: !allFailed, status, window: { from, to }, counts, errors: pulled.errors };
}
