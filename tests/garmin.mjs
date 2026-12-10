// Garmin sync (api/_lib/garmin.js) against a FAKE Garmin and a fake database. Garmin does not document its response
// fields; the fixtures below use the Garmin Connect field names the mapping expects. The first real sync is the real
// test — sync_runs.details records the field names Garmin actually returned.
// Run: node tests/garmin.mjs
import assert from 'node:assert/strict';
import * as G from '../api/_lib/garmin.js';
import { sampleFit, zip } from './fit.mjs';

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (exp) => `${b64({ alg: 'none' })}.${b64({ exp })}.sig`;
const NOW = new Date('2026-12-10T08:00:00Z');

const ACTIVITY = {
  activityId: 98765, activityName: 'Morning Run', activityType: { typeKey: 'running' },
  startTimeLocal: '2026-12-10 07:00:00', startTimeGMT: '2026-12-10 05:00:00',
  duration: 1500.4, movingDuration: 1490, distance: 4800, averageHR: 142, maxHR: 168, averageSpeed: 3.2,
  averageRunningCadenceInStepsPerMinute: 172, elevationGain: 21, calories: 330, aerobicTrainingEffect: 2.8, vO2MaxValue: 51,
};

function fakeGarmin({ tokenStatus = 200, fail = {}, activities = [ACTIVITY] } = {}) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    const u = new URL(url);
    calls.push({ path: u.pathname, query: Object.fromEntries(u.searchParams), headers: opts.headers || {}, method: opts.method || 'GET' });
    const reply = (status, body) => ({
      ok: status < 300, status,
      text: async () => (typeof body === 'string' ? body : Buffer.isBuffer(body) ? body.toString('latin1') : JSON.stringify(body)),
      arrayBuffer: async () => { const b = Buffer.isBuffer(body) ? body : Buffer.from(String(body)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); },
    });
    if (u.pathname.endsWith('/personal-api-key/token')) return tokenStatus === 200 ? reply(200, jwt(NOW.getTime() / 1000 + 86400) + '\n') : reply(tokenStatus, 'no');
    for (const [k, s] of Object.entries(fail)) if (u.pathname.includes(k)) return reply(s, { error: 'x' });
    // Live Garmin answered 406 to Accept: application/octet-stream.
    if (u.pathname.startsWith('/download-service/') && !/\*\/\*/.test(opts?.headers?.Accept || '')) return reply(406, '');
    if (u.pathname.startsWith('/download-service/files/activity/')) return reply(200, zip(`${u.pathname.split('/').pop()}_ACTIVITY.fit`, sampleFit()));
    if (u.pathname.includes('/activitylist-service/')) return reply(200, Number(u.searchParams.get('start')) ? [] : activities);
    // Shape as the Personal API returned it live on 2026-12-10 (values invented).
    if (u.pathname.includes('/v2/dailysummaries')) return reply(200, { data: [
      { calendarDate: '2026-12-08', movement: { steps: 9000 }, heartRate: { restingValue: null } },
      { calendarDate: '2026-12-09', heartRate: { restingValue: 48, minValue: 45, maxValue: 160 }, movement: { steps: 11234, floorsAscended: 4 },
        stress: { avgLevel: 27 }, bodyBattery: { latestValue: 61, maxValue: 88 }, intensityMinutes: { moderate: 20, vigorous: 15, goal: 150 } },
    ] });
    if (u.pathname.includes('/dailySleepSummariesByDate')) return reply(200, [{ dailySleepDTO: { calendarDate: '2026-12-10', sleepTimeSeconds: 26400, sleepScores: { overall: { value: 81 } } } }]);
    if (u.pathname.includes('/hrv-service/hrv/daily/')) return reply(200, { hrvSummaries: [{ calendarDate: '2026-12-10', lastNightAvg: 62, status: 'BALANCED' }] });
    if (u.pathname.includes('/weight-service/')) return reply(200, { dailyWeightSummaries: [{ summaryDate: '2026-12-10', allWeightMetrics: [{ samplePk: 555, calendarDate: '2026-12-10', weight: 80400, timestampGMT: 1796882400000 }] }] });
    return reply(404, {});
  };
  return { fetchImpl, calls };
}

/** In-memory stand-in for the PostgREST calls store()/syncAthlete() make. */
function fakeDb(seed = {}) {
  const t = { integrations: [], integration_secrets: [], activities: [], daily_metrics: [], measurements: [], sync_runs: [], ...structuredClone(seed) };
  const parse = (q) => {
    const f = [];
    for (const part of q.split('&')) {
      const [k, v] = part.split('=');
      if (['select', 'order', 'limit', 'on_conflict'].includes(k) || v == null) continue;
      if (v.startsWith('eq.')) f.push((r) => String(r[k]) === v.slice(3));
      else if (v.startsWith('in.(')) {
        const set = new Set(v.slice(4, -1).split(',').map((x) => x.replace(/^"|"$/g, '')));
        f.push((r) => set.has(String(r[k])));
      }
    }
    return (r) => f.every((fn) => fn(r));
  };
  let n = 0;
  return {
    t,
    select: async (table, q) => t[table].filter(parse(q)).map((r) => ({ ...r })),
    insert: async (table, rows) => {
      const out = rows.map((r) => ({ id: r.id || `id${++n}`, ...r }));
      t[table].push(...out);
      return out;
    },
    upsert: async (table, rows, onConflict) => {
      const keys = onConflict.split(',');
      for (const r of rows) {
        const i = t[table].findIndex((x) => keys.every((k) => x[k] === r[k]));
        if (i >= 0) t[table][i] = { ...t[table][i], ...r };
        else t[table].push({ id: `id${++n}`, ...r });
      }
    },
    update: async (table, q, patch) => { t[table].filter(parse(q)).forEach((r) => Object.assign(r, patch)); },
    remove: async (table, q) => { t[table] = t[table].filter((r) => !parse(q)(r)); },
  };
}

const A = 'athlete-a';
const seeded = () => fakeDb({
  integrations: [{ id: 'int1', athlete_id: A, provider: 'garmin', status: 'connected', last_sync_at: null }],
  integration_secrets: [{ integration_id: 'int1', athlete_id: A, api_key: 'PERSONAL-KEY-123456', access_token: null, expires_at: null }],
});

test('key → token: ApiKey header, raw JWT body, expiry from the token', async () => {
  const g = fakeGarmin();
  const tok = await G.exchangeKey('PERSONAL-KEY-123456', g.fetchImpl);
  assert.equal(g.calls[0].method, 'POST');
  assert.equal(g.calls[0].headers.Authorization, 'ApiKey PERSONAL-KEY-123456');
  assert.equal(tok.token.split('.').length, 3, 'trailing newline stripped');
  assert.equal(tok.expiresAt, new Date(NOW.getTime() + 86400000).toISOString());
  await assert.rejects(G.exchangeKey('bad', fakeGarmin({ tokenStatus: 401 }).fetchImpl), /key_rejected/);
});

test('cached token reused only with more than an hour left', () => {
  assert.equal(G.tokenStillGood({ access_token: 'x', expires_at: new Date(NOW.getTime() + 2 * 3600e3).toISOString() }, NOW.getTime()), true);
  assert.equal(G.tokenStillGood({ access_token: 'x', expires_at: new Date(NOW.getTime() + 30 * 60e3).toISOString() }, NOW.getTime()), false);
  assert.equal(G.tokenStillGood({}, NOW.getTime()), false);
});

test('activity mapping: Garmin Connect names, local date, pace, raw kept, nothing invented', () => {
  const a = G.mapActivity(ACTIVITY, NOW.toISOString());
  assert.equal(a.source, 'garmin');
  assert.equal(a.external_id, '98765');
  assert.equal(a.sport, 'running');
  assert.equal(a.start_time, '2026-12-10T05:00:00.000Z');
  assert.equal(a.local_date, '2026-12-10');
  assert.equal(a.distance_m, 4800);
  assert.equal(a.avg_hr, 142);
  assert.equal(a.avg_pace_sec_km, 313, '1000 / 3.2 m/s');
  assert.equal(a.recovery_hr, null, 'not in the summary — not estimated');
  assert.deepEqual(a.raw, ACTIVITY);
  assert.equal(a.sync_status, 'synced');
  assert.equal(a.synced_at, NOW.toISOString());
  const h = G.mapActivity({ summaryId: 'x1', activityType: 'RUNNING', startTimeInSeconds: 1796878800, startTimeOffsetInSeconds: 7200, durationInSeconds: 1800, distanceInMeters: 5000, averageHeartRateInBeatsPerMinute: 150 }, NOW.toISOString());
  assert.equal(h.local_date, '2026-12-10');
  assert.equal(h.avg_pace_sec_km, 360);
  assert.equal(G.mapActivity({ activityName: 'no id' }, NOW.toISOString()).sync_status, 'error', 'unusable rows are flagged, not dropped silently');
});

test('daily metrics: one row per day and metric, source + timestamps + raw on each', () => {
  const g = fakeGarmin();
  return (async () => {
    const pulled = await G.pull(G.client('tok', g.fetchImpl), { from: '2026-12-08', to: '2026-12-10' }, NOW.toISOString());
    const m = Object.fromEntries(pulled.metrics.map((r) => [`${r.date}|${r.metric}`, r]));
    assert.equal(m['2026-12-09|resting_hr'].value, 48);
    assert.equal(m['2026-12-09|steps'].value, 11234);
    assert.equal(m['2026-12-08|steps'].value, 9000);
    assert.equal(m['2026-12-08|resting_hr'], undefined, 'a null reading makes no row');
    assert.equal(m['2026-12-09|stress_avg'].value, 27);
    assert.equal(m['2026-12-09|body_battery'].value, 61);
    assert.ok(!g.calls.some((c) => c.path.includes('/stats/steps/')), 'no call to the steps endpoint (400 live)');
    assert.equal(m['2026-12-09|intensity_minutes'].value, 50, 'moderate + 2 × vigorous');
    assert.equal(m['2026-12-10|sleep_sec'].value, 26400);
    assert.equal(m['2026-12-10|sleep_score'].value, 81);
    assert.equal(m['2026-12-10|hrv_ms'].value, 62);
    assert.equal(m['2026-12-10|hrv_status'].value_text, 'BALANCED');
    for (const r of pulled.metrics) {
      assert.equal(r.source, 'garmin');
      assert.equal(r.sync_status, 'synced');
      assert.equal(r.synced_at, NOW.toISOString());
      assert.ok(r.raw, 'raw kept');
    }
    assert.equal(pulled.weights[0].value, 80.4, 'grams → kg');
    assert.equal(pulled.weights[0].external_id, 'garmin:555');
    assert.ok(pulled.shapes.activities[0].averageHR === 'number', 'field names recorded');
    assert.ok(!JSON.stringify(pulled.shapes).includes('142'), 'no values in the shapes log');
    assert.ok(g.calls.filter((c) => c.path !== '/personalapitoken-service/personal-api/personal-api-key/token').every((c) => c.headers.Authorization === 'Bearer tok'));
    assert.deepEqual(g.calls[0].query, { start: '0', limit: '100', startDate: '2026-12-08', endDate: '2026-12-10' });
  })();
});

test('full sync: 30-day backfill, rows stored, token cached, log written, integration updated', async () => {
  const d = seeded();
  const g = fakeGarmin();
  const r = await G.syncAthlete(d, A, { fetchImpl: g.fetchImpl, now: NOW });
  assert.equal(r.ok, true);
  assert.deepEqual(r.window, { from: '2026-11-10', to: '2026-12-10' });
  assert.equal(d.t.activities.length, 1);
  assert.equal(d.t.activities[0].athlete_id, A);
  assert.equal(d.t.activities[0].match_status, 'unmatched', 'the app matches it to the plan');
  assert.ok(d.t.daily_metrics.length >= 7);
  assert.equal(d.t.measurements.length, 1);
  assert.equal(d.t.measurements[0].source, 'garmin');
  assert.ok(d.t.integration_secrets[0].access_token, 'token cached server-side');
  assert.equal(d.t.integrations[0].status, 'connected');
  assert.equal(d.t.integrations[0].last_sync_at, NOW.toISOString());
  assert.equal(d.t.sync_runs.length, 1);
  assert.equal(d.t.sync_runs[0].status, 'ok');
  assert.equal(d.t.sync_runs[0].counts.activities_new, 1);
});

test('second sync: no duplicates, the athlete\'s match decision kept, window from last sync − 2 days', async () => {
  const d = seeded();
  await G.syncAthlete(d, A, { fetchImpl: fakeGarmin().fetchImpl, now: NOW });
  Object.assign(d.t.activities[0], { matched_session_id: 's1', match_status: 'confirmed' });
  const g = fakeGarmin({ activities: [{ ...ACTIVITY, averageHR: 141 }] });
  const later = new Date('2026-12-10T20:00:00Z');
  const r = await G.syncAthlete(d, A, { fetchImpl: g.fetchImpl, now: later });
  assert.deepEqual(r.window, { from: '2026-12-08', to: '2026-12-10' });
  assert.equal(d.t.activities.length, 1);
  assert.equal(d.t.activities[0].avg_hr, 141, 'values refreshed');
  assert.equal(d.t.activities[0].match_status, 'confirmed');
  assert.equal(d.t.activities[0].matched_session_id, 's1');
  assert.equal(d.t.measurements.length, 1, 'same weigh-in not stored twice');
  assert.equal(g.calls.filter((c) => c.path.endsWith('/token')).length, 0, 'cached token reused');
});

test('one endpoint failing: the rest is stored, run marked partial, error recorded', async () => {
  const d = seeded();
  const r = await G.syncAthlete(d, A, { fetchImpl: fakeGarmin({ fail: { '/hrv-service/': 500 } }).fetchImpl, now: NOW });
  assert.equal(r.status, 'partial');
  assert.equal(d.t.activities.length, 1);
  assert.equal(d.t.integrations[0].status, 'connected');
  assert.match(d.t.integrations[0].last_error, /hrv:500/);
  assert.deepEqual(d.t.sync_runs[0].details.errors, [{ endpoint: 'hrv', status: 500, error: 'http_500' }]);
});

test('expired or deleted key: integration in error, nothing synced, last_sync_at unchanged', async () => {
  const d = seeded();
  const r = await G.syncAthlete(d, A, { fetchImpl: fakeGarmin({ tokenStatus: 401 }).fetchImpl, now: NOW });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'key_rejected');
  assert.equal(d.t.integrations[0].status, 'error');
  assert.equal(d.t.integrations[0].last_error, 'key_rejected');
  assert.equal(d.t.integrations[0].last_sync_at, null);
  assert.equal(d.t.activities.length, 0);
  assert.equal(d.t.sync_runs[0].status, 'error');
});

test('token revoked mid-sync (401 from data calls): cached token dropped for the next run', async () => {
  const d = seeded();
  const fail = { '/activitylist-service/': 401, '/usersummary-service/': 401, '/sleep-service/': 401, '/hrv-service/': 401, '/weight-service/': 401 };
  const r = await G.syncAthlete(d, A, { fetchImpl: fakeGarmin({ fail }).fetchImpl, now: NOW });
  assert.equal(r.ok, false);
  assert.equal(d.t.integration_secrets[0].access_token, null);
  assert.equal(d.t.integrations[0].status, 'error');
});

test('not connected: nothing called', async () => {
  const g = fakeGarmin();
  const r = await G.syncAthlete(fakeDb(), A, { fetchImpl: g.fetchImpl, now: NOW });
  assert.equal(r.error, 'not_connected');
  assert.equal(g.calls.length, 0);
});

test('synced before but no daily metric ever stored: backfill the full window again', async () => {
  const d = seeded();
  d.t.integrations[0].last_sync_at = '2026-12-10T08:00:00.000Z';
  const r = await G.syncAthlete(d, A, { fetchImpl: fakeGarmin().fetchImpl, now: NOW });
  assert.deepEqual(r.window, { from: '2026-11-10', to: '2026-12-10' });
  assert.ok(d.t.daily_metrics.length > 0);
});

test('runs: FIT file read once — laps, per-rep recovery, series; a later sync keeps them', async () => {
  const d = seeded();
  const g = fakeGarmin();
  const r = await G.syncAthlete(d, A, { fetchImpl: g.fetchImpl, now: NOW });
  const a = d.t.activities[0];
  assert.equal(a.detail_status, 'done');
  assert.equal(a.laps.length, 8);
  assert.equal(a.recovery_hr, 30);
  assert.ok(a.series.length > 50);
  assert.equal(r.counts.laps_files, 1);
  assert.ok(g.calls.some((c) => c.path === '/download-service/files/activity/98765' && c.headers.Authorization));
  const g2 = fakeGarmin({ activities: [{ ...ACTIVITY, averageHR: 141 }] });
  await G.syncAthlete(d, A, { fetchImpl: g2.fetchImpl, now: new Date('2026-12-10T20:00:00Z') });
  assert.equal(d.t.activities[0].laps.length, 8, 'summary refresh does not wipe the laps');
  assert.equal(d.t.activities[0].recovery_hr, 30);
  assert.ok(!g2.calls.some((c) => c.path.startsWith('/download-service/')), 'file not downloaded again');
});

test('runs: unreadable file → failed with the reason, sync still ok; non-runs never downloaded', async () => {
  const d = seeded();
  const strength = { ...ACTIVITY, activityId: 111, activityType: { typeKey: 'strength_training' } };
  const g = fakeGarmin({ activities: [ACTIVITY, strength], fail: { '/download-service/': 404 } });
  const r = await G.syncAthlete(d, A, { fetchImpl: g.fetchImpl, now: NOW });
  assert.equal(r.ok, true);
  const run = d.t.activities.find((x) => x.external_id === '98765');
  assert.equal(run.detail_status, 'failed');
  assert.match(run.detail_error, /404/);
  assert.equal(d.t.activities.find((x) => x.external_id === '111').detail_status, 'none');
  assert.equal(g.calls.filter((c) => c.path.startsWith('/download-service/')).length, 1);
  assert.equal(d.t.sync_runs[0].details.fit.length, 1);
});

test('runs: a file that failed with 406 (old Accept header) is fetched again', async () => {
  const d = seeded();
  const g0 = fakeGarmin({ activities: [ACTIVITY], fail: { '/download-service/': 406 } });
  await G.syncAthlete(d, A, { fetchImpl: g0.fetchImpl, now: NOW });
  assert.equal(d.t.activities[0].detail_status, 'failed');
  assert.equal(d.t.activities[0].detail_error, 'http_406');
  const g = fakeGarmin({ activities: [ACTIVITY] });
  await G.syncAthlete(d, A, { fetchImpl: g.fetchImpl, now: new Date('2026-12-10T20:00:00Z') });
  assert.equal(d.t.activities[0].detail_status, 'done');
  assert.equal(d.t.activities[0].laps.length, 8);
});

for (const [name, fn] of tests) {
  try {
    await fn();
    passed++;
  } catch (e) {
    console.error(`✗ ${name}\n`, e);
    process.exit(1);
  }
}
console.log(`${passed} garmin tests passed`);
