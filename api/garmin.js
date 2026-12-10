// Garmin Personal API: connect, sync, disconnect. Called by the app (with the user's Supabase session)
// and once a day by Vercel Cron. All Garmin and database credentials stay here, on the server.
//
// Environment variables (Vercel → Project → Settings → Environment Variables, type Secret):
//   SUPABASE_SERVICE_ROLE_KEY  required — Supabase → Project Settings → API Keys → secret / service_role.
//                              Server only: it bypasses row-level security. Never put it in the app.
//   CRON_SECRET                required for the daily sync — any long random string; Vercel Cron sends it.
//   SUPABASE_URL               optional — defaults to the project in js/config.js.
//
// POST /api/garmin  { action: 'connect', key }   Authorization: Bearer <Supabase access token>
// POST /api/garmin  { action: 'sync' }
// POST /api/garmin  { action: 'disconnect' }
// GET  /api/garmin?cron=1                          Authorization: Bearer <CRON_SECRET>  (Vercel Cron)

import { SUPABASE_URL as APP_SUPABASE_URL } from '../js/config.js';
import { db, exchangeKey, syncAthlete } from './_lib/garmin.js';

const MIN_SYNC_GAP_MS = 5 * 60 * 1000; // a user-triggered sync at most every 5 minutes

export default async function handler(req, res) {
  const url = process.env.SUPABASE_URL || APP_SUPABASE_URL;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !service) return void res.status(500).json({ error: 'server_not_configured' });
  const d = db(url, service);

  // ---- daily cron: every connected athlete
  if (req.method === 'GET') {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.authorization !== `Bearer ${secret}`) return void res.status(401).json({ error: 'unauthorized' });
    const list = await d.select('integrations', 'select=athlete_id&provider=eq.garmin&status=in.(connected,error)');
    const results = [];
    for (const i of list) {
      try {
        const r = await syncAthlete(d, i.athlete_id);
        results.push({ ok: r.ok, status: r.status || r.error });
      } catch (e) {
        results.push({ ok: false, status: 'exception' });
      }
    }
    return void res.status(200).json({ athletes: list.length, results });
  }

  if (req.method !== 'POST') return void res.status(405).json({ error: 'method' });
  const auth = req.headers.authorization || '';
  const user = auth.startsWith('Bearer ') ? await d.user(auth.slice(7)) : null;
  if (!user?.id) return void res.status(401).json({ error: 'sign_in_required' });
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const athleteId = user.id;

  try {
    if (body.action === 'connect') {
      const key = String(body.key || '').trim();
      if (key.length < 10 || key.length > 4000) return void res.status(400).json({ error: 'key_missing' });
      // Check the key with Garmin before storing it.
      let tok;
      try {
        tok = await exchangeKey(key);
      } catch (e) {
        return void res.status(400).json({ error: e.message === 'key_rejected' ? 'key_rejected' : 'garmin_unreachable' });
      }
      const now = new Date().toISOString();
      const [existing] = await d.select('integrations', `select=id&athlete_id=eq.${athleteId}&provider=eq.garmin`);
      let integrationId = existing?.id;
      const patch = { status: 'connected', last_error: '', settings: { key_hint: `…${key.slice(-4)}`, connected_at: now }, updated_at: now };
      if (integrationId) await d.update('integrations', `id=eq.${integrationId}`, patch);
      else {
        const [row] = await d.insert('integrations', [{ athlete_id: athleteId, provider: 'garmin', ...patch }], 'return=representation');
        integrationId = row.id;
      }
      await d.upsert('integration_secrets', [{ integration_id: integrationId, athlete_id: athleteId, api_key: key, access_token: tok.token, expires_at: tok.expiresAt, updated_at: now }], 'integration_id');
      const result = await syncAthlete(d, athleteId);
      return void res.status(200).json({ connected: true, sync: result });
    }

    if (body.action === 'sync') {
      const [integ] = await d.select('integrations', `select=status,updated_at,last_sync_at&athlete_id=eq.${athleteId}&provider=eq.garmin`);
      if (!integ || integ.status === 'revoked' || integ.status === 'not_connected') return void res.status(400).json({ error: 'not_connected' });
      const [last] = await d.select('sync_runs', `select=started_at&athlete_id=eq.${athleteId}&order=started_at.desc&limit=1`);
      if (last && Date.now() - Date.parse(last.started_at) < MIN_SYNC_GAP_MS) return void res.status(200).json({ skipped: 'recent' });
      return void res.status(200).json({ sync: await syncAthlete(d, athleteId) });
    }

    if (body.action === 'disconnect') {
      const [integ] = await d.select('integrations', `select=id&athlete_id=eq.${athleteId}&provider=eq.garmin`);
      if (integ) {
        await d.remove('integration_secrets', `integration_id=eq.${integ.id}`);
        await d.update('integrations', `id=eq.${integ.id}`, { status: 'revoked', last_error: '', settings: {}, updated_at: new Date().toISOString() });
      }
      // Synced data stays: it is the athlete's history. Deleting it is a separate, explicit action.
      return void res.status(200).json({ disconnected: true });
    }

    return void res.status(400).json({ error: 'unknown_action' });
  } catch (e) {
    console.error('garmin', body.action, e?.message);
    return void res.status(500).json({ error: 'server_error' });
  }
}
