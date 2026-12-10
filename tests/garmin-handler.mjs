// api/garmin.js request handling: who may call it and what it refuses. Network is faked; no Garmin or Supabase.
// Run: node tests/garmin-handler.mjs
import assert from 'node:assert/strict';

const calls = [];
let garminTokenStatus = 401;
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(url);
  calls.push(u.pathname);
  const reply = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
  if (u.pathname === '/auth/v1/user') return opts.headers.Authorization === 'Bearer good-session' ? reply(200, { id: 'user-1' }) : reply(401, {});
  if (u.pathname.endsWith('/personal-api-key/token')) return reply(garminTokenStatus, 'no');
  if (u.pathname.startsWith('/rest/v1/integrations')) return reply(200, []);
  return reply(404, {});
};
const run = async (req) => {
  const { default: handler } = await import('../api/garmin.js');
  const res = { code: 0, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ headers: {}, ...req }, res);
  return res;
};

delete process.env.SUPABASE_SERVICE_ROLE_KEY;
assert.equal((await run({ method: 'POST', body: {} })).body.error, 'server_not_configured', 'no service key → refuses');
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-test';
process.env.CRON_SECRET = 'cron-test';

let r = await run({ method: 'POST', body: { action: 'sync' } });
assert.equal(r.code, 401, 'no session → 401');
r = await run({ method: 'POST', headers: { authorization: 'Bearer forged' }, body: { action: 'sync' } });
assert.equal(r.code, 401, 'invalid session → 401');
r = await run({ method: 'GET', headers: { authorization: 'Bearer wrong' } });
assert.equal(r.code, 401, 'cron without the secret → 401');
r = await run({ method: 'GET', headers: { authorization: 'Bearer cron-test' } });
assert.deepEqual([r.code, r.body.athletes], [200, 0], 'cron with the secret runs');
r = await run({ method: 'POST', headers: { authorization: 'Bearer good-session' }, body: { action: 'connect', key: 'short' } });
assert.equal(r.body.error, 'key_missing');
const before = calls.length;
r = await run({ method: 'POST', headers: { authorization: 'Bearer good-session' }, body: { action: 'connect', key: 'REJECTED-KEY-0123456789' } });
assert.deepEqual([r.code, r.body.error], [400, 'key_rejected'], 'a key Garmin rejects is not stored');
assert.ok(!calls.slice(before).some((p) => p.startsWith('/rest/v1/integration')), 'nothing written for a rejected key');
r = await run({ method: 'POST', headers: { authorization: 'Bearer good-session' }, body: { action: 'sync' } });
assert.equal(r.body.error, 'not_connected');
r = await run({ method: 'PUT', headers: { authorization: 'Bearer good-session' }, body: {} });
assert.equal(r.code, 405);
console.log('garmin handler tests passed');
