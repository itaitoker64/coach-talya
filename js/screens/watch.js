// Watch data on the Progress screen: connection status, activity import (until Garmin syncs on its
// own), automatic matching to planned workouts, and the weekly coaching report.
import * as data from '../data.js';
import { ctx, targetsOn } from '../ctx.js';
import { itemsByDate, ensureSession, setStatus, runSegments, startOfWeek } from '../program.js';
import { isoDate, addDays } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { esc, icon, toast, fmt, mmss, ltr } from '../ui.js';
import { parseTcx, matchActivities, weeklyReport } from '../wearables.js';

const plannedSec = (item) => {
  const plan = item.plan || item.template?.run_plan;
  return plan ? runSegments(plan).reduce((a, s) => a + s.sec, 0) : null;
};

/**
 * Saves an imported activity and links it to the planned workout it matches (same or next day,
 * same kind of sport). A matched workout that was not yet done is marked completed.
 */
export async function importActivity(row) {
  const uid = data.userId();
  const dup = row.external_id ? (await data.list('activities', { athlete_id: uid, source: row.source, external_id: row.external_id }))[0] : null;
  const saved = await data.save('activities', { ...(dup || {}), ...row, raw: null, file_path: null, matched_session_id: dup?.matched_session_id || null, match_status: dup?.match_status || 'unmatched', match_score: null });
  return linkToPlan(saved);
}

/** Links a stored activity to the planned workout it matches; a matched workout not yet done is marked completed. */
export async function linkToPlan(saved) {
  if (saved.matched_session_id || !ctx.bundle) return { activity: saved, match: null };
  const byDate = await itemsByDate(ctx.bundle, addDays(saved.local_date, -1), addDays(saved.local_date, 1));
  // A workout already marked done by hand (sets logged) still takes its watch recording, as long as no other
  // activity is linked to it.
  const all = [...byDate.values()].flat();
  const sessionIds = all.map((i) => i.session?.id).filter(Boolean);
  const taken = new Set(sessionIds.length
    ? (await data.list('activities', { athlete_id: data.userId(), matched_session_id: { in: sessionIds } })).map((a) => a.matched_session_id)
    : []);
  const items = all
    .filter((i) => !(i.session && taken.has(i.session.id)))
    .map((i) => ({ ...i, plannedSec: plannedSec(i) }));
  const [match] = matchActivities([saved], items);
  if (!match) {
    return { activity: await data.save('activities', { ...saved, match_status: 'unplanned' }), match: null };
  }
  const s = await ensureSession(match.item);
  saved = await data.save('activities', { ...saved, matched_session_id: s.id, match_status: 'auto', match_score: match.score });
  if (s.status !== 'completed') await setStatus({ ...match.item, session: s }, 'completed');
  return { activity: saved, match };
}

// ---------- Garmin (server sync: api/garmin.js) ----------

/** Calls our server with the user's session. Returns the JSON body; throws with .code on failure. */
async function garminApi(action, extra = {}) {
  const token = await data.accessToken();
  if (!token) throw Object.assign(new Error('sign_in_required'), { code: 'sign_in_required' });
  const r = await fetch('/api/garmin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action, ...extra }),
  });
  let body = {};
  try { body = await r.json(); } catch { /* not JSON */ }
  data.invalidate(); // the server may have written activities, metrics or the integration
  if (!r.ok) throw Object.assign(new Error(body.error || `http_${r.status}`), { code: body.error || `http_${r.status}` });
  return body;
}

const RELINK_KEY = 'coach-talya.relink-v1';

/** Links newly synced Garmin activities (last 14 days) to the plan. */
export async function linkSyncedActivities() {
  if (!ctx.bundle) return 0;
  const since = addDays(isoDate(), -14);
  // Once: activities marked unplanned before hand-completed workouts could take a recording get another look.
  const recheck = !localStorage.getItem(RELINK_KEY);
  const fresh = await data.list('activities', { athlete_id: data.userId(), source: 'garmin', match_status: { in: recheck ? ['unmatched', 'unplanned'] : ['unmatched'] }, local_date: { gte: since } }, 'start_time');
  if (recheck) localStorage.setItem(RELINK_KEY, '1');
  let n = 0;
  for (const a of fresh) if ((await linkToPlan(a)).match) n++;
  return n;
}

let syncing = null;
/** Runs after login: if Garmin is connected and the last sync is over an hour old, sync quietly, then link to the plan. */
export async function backgroundGarminSync({ force = false } = {}) {
  if (data.mode !== 'supabase' || data.viewingAthlete() || syncing) return syncing;
  syncing = (async () => {
    try {
      const [g] = await data.list('integrations', { athlete_id: data.userId(), provider: 'garmin' });
      if (!g || !['connected', 'error'].includes(g.status)) return null;
      if (!force && g.last_sync_at && Date.now() - Date.parse(g.last_sync_at) < 3600e3) {
        await linkSyncedActivities();
        return null;
      }
      const r = await garminApi('sync');
      const linked = await linkSyncedActivities();
      return { ...r, linked };
    } catch (e) {
      console.warn('garmin sync', e.code || e.message);
      return { error: e.code || e.message };
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}

export function garminHtml(g, lastRun, mode = data.mode) {
  if (mode !== 'supabase') return `<p class="small muted">${esc(t('garminNeedsAccount'))}</p>`;
  const connected = g && ['connected', 'error'].includes(g.status);
  const keyForm = `<form id="garmin-connect" class="stack">
      <ol class="small steps">
        <li>${t('garminStep1')}</li>
        <li>${esc(t('garminStep2'))}</li>
        <li>${esc(t('garminStep3'))}</li>
      </ol>
      <input name="key" type="password" autocomplete="off" required minlength="10" placeholder="${esc(t('garminKeyPlaceholder'))}" dir="ltr">
      <button class="btn primary" type="submit">${esc(t('garminConnect'))}</button>
      <p class="small muted">${esc(t('garminKeyPrivacy'))}</p>
    </form>`;
  if (!connected) return keyForm;
  const c = lastRun?.counts || {};
  const err = g.last_error ? (t('garminErrors')[g.last_error] || t('garminPartial')) : '';
  return `
    <p class="small">${g.settings?.key_hint ? `${esc(t('garminKey'))} ${ltr(esc(g.settings.key_hint))}` : ''}</p>
    ${lastRun ? `<p class="small muted" id="garmin-last-run">${esc(t('garminLastRun', c.activities_new ?? 0, c.metrics ?? 0, c.weights_new ?? 0))}</p>` : ''}
    ${err ? `<p class="small notice">${esc(err)}</p>` : ''}
    ${g.last_error === 'key_rejected' ? keyForm : ''}
    <div class="row-actions">
      <button class="btn secondary" id="garmin-sync">${icon('watch')} ${esc(t('garminSyncNow'))}</button>
      <button class="btn secondary" id="garmin-disconnect">${esc(t('garminDisconnect'))}</button>
    </div>`;
}

export async function renderWatchCard(box) {
  const uid = data.userId();
  const today = isoDate();
  const [integrations, activities, runs] = await Promise.all([
    data.list('integrations', { athlete_id: uid }),
    data.list('activities', { athlete_id: uid, local_date: { gte: addDays(today, -28) } }, '-start_time'),
    data.mode === 'supabase' ? data.list('sync_runs', { athlete_id: uid }, '-started_at') : [],
  ]);
  const garmin = integrations.find((i) => i.provider === 'garmin');
  const sessions = new Map((await data.list('workout_sessions', { athlete_id: uid, scheduled_date: { gte: addDays(today, -30) } })).map((s) => [s.id, s]));

  box.innerHTML = `
    <h2>${icon('watch')} ${esc(t('watchData'))}</h2>
    <p class="small"><span class="status-pill ${garmin?.status === 'connected' ? 'completed' : 'planned'}">${esc(t('garminStatus')[garmin?.status || 'not_connected'])}</span>
      ${garmin?.last_sync_at ? ` · ${esc(t('lastSync', new Date(garmin.last_sync_at).toLocaleString()))}` : ''}</p>
    <div id="garmin-box">${data.viewingAthlete() ? `<p class="small muted">${esc(t('watchCoachNote'))}</p>` : garminHtml(garmin, runs[0])}</div>
    <p class="small muted">${esc(t('tcxStillWorks'))}</p>
    <label class="btn secondary file-btn">${icon('upload')} ${esc(t('importTcx'))}<input type="file" id="tcx-any" accept=".tcx,application/vnd.garmin.tcx+xml,application/xml,text/xml" hidden></label>
    ${activities.length ? `<ul class="activity-list">${activities.slice(0, 10).map((a) => {
      const s = a.matched_session_id && sessions.get(a.matched_session_id);
      return `<li><span class="grow"><b>${esc(t('sports')[a.sport] || a.sport)}</b> · ${esc(fmtDate(a.local_date, { weekday: 'short', day: 'numeric', month: 'short' }))}
          <small class="muted">${ltr(`${a.duration_sec ? mmss(a.duration_sec) : ''}${a.distance_m ? ` · ${fmt(a.distance_m / 1000, 2)} km` : ''}`)}</small></span>
        <span class="small">${s ? `${icon('check')} ${esc(s.workout_name || '')}` : `<span class="muted">${esc(t('matchStatus')[a.match_status] || '')}</span>`}</span>
        <span class="source-chip">${esc(t('sources')[a.source] || a.source)}</span></li>`;
    }).join('')}</ul>` : `<p class="muted small">${esc(t('noActivities'))}</p>`}`;

  const busy = (btn, on) => { if (btn) { btn.disabled = on; btn.classList.toggle('loading', on); } };
  box.querySelector('#garmin-connect')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    busy(btn, true);
    try {
      const r = await garminApi('connect', { key: e.target.key.value.trim() });
      e.target.key.value = '';
      await linkSyncedActivities();
      toast(r.sync?.ok ? t('garminConnected') : t('garminConnectedSyncIssue'));
    } catch (err) {
      toast(t('garminErrors')[err.code] || t('garminFailed'), true);
    }
    busy(btn, false);
    ctx.rerender();
  });
  box.querySelector('#garmin-sync')?.addEventListener('click', async (e) => {
    busy(e.currentTarget, true);
    const r = await backgroundGarminSync({ force: true });
    toast(r?.error ? (t('garminErrors')[r.error] || t('garminFailed')) : r?.skipped ? t('garminRecent') : t('garminSynced', r?.linked || 0), !!r?.error);
    ctx.rerender();
  });
  box.querySelector('#garmin-disconnect')?.addEventListener('click', async () => {
    if (!confirm(t('garminConfirmDisconnect'))) return;
    try {
      await garminApi('disconnect');
      toast(t('garminDisconnected'));
    } catch (err) {
      toast(t('garminFailed'), true);
    }
    ctx.rerender();
  });

  box.querySelector('#tcx-any').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    let row;
    try {
      row = parseTcx(await file.text());
    } catch {
      return void toast(t('tcxUnreadable'), true);
    }
    const { match } = await importActivity(row);
    toast(match ? t('matchedTo', match.item.template?.name || '') : t('importedUnplanned'));
    ctx.rerender();
  });
}

/** This week's coaching report, from what was recorded — empty fields say "no data". */
export async function renderWeeklyReport(box, week = null) {
  const b = ctx.bundle;
  if (!b) return void (box.hidden = true);
  const uid = data.userId();
  const now = isoDate();
  const weekStart = week || startOfWeek(now);
  const today = addDays(weekStart, 6) < now ? addDays(weekStart, 6) : now;
  const weekEnd = addDays(weekStart, 6);
  const range = { gte: weekStart, lte: weekEnd };
  const byDate = await itemsByDate(b, weekStart, weekEnd);
  const items = [...byDate.values()].flat();
  const sessionIds = items.map((i) => i.session?.id).filter(Boolean);
  const [activities, metrics, setLogs, meals, water, supplementLogs, wellness, targets] = await Promise.all([
    data.list('activities', { athlete_id: uid, local_date: range }),
    data.list('daily_metrics', { athlete_id: uid, date: range }),
    sessionIds.length ? data.list('set_logs', { session_id: { in: sessionIds } }) : [],
    data.list('meal_logs', { athlete_id: uid, date: range }),
    data.list('hydration_logs', { athlete_id: uid, date: range }),
    data.list('supplement_logs', { athlete_id: uid, date: range }),
    data.list('wellness_logs', { athlete_id: uid, date: range }),
    targetsOn(today),
  ]);
  const r = weeklyReport({ weekStart, today, items, activities, metrics, setLogs, exercisesById: b.exerciseById, meals, targets, water, supplementLogs, wellness });
  const v = (x, unit = '') => (x == null ? `<span class="muted">${esc(t('noData'))}</span>` : ltr(`${x}${unit}`));
  const row = (label, val) => `<div class="report-row"><span>${esc(label)}</span><b>${val}</b></div>`;
  box.innerHTML = `
    <h2>${esc(t('weeklyReport'))}</h2>
    <p class="small muted">${esc(t('weekOf', fmtDate(weekStart, { day: 'numeric', month: 'short' })))}</p>
    <h3 class="sub">${esc(t('navTraining'))}</h3>
    ${row(t('workoutsDone'), ltr(`${r.training.completed}/${r.training.planned_due}`))}
    ${row(t('sessionRpe'), v(r.training.session_rpe_avg))}
    ${row(t('strengthSets'), v(r.strength.working_sets))}
    ${row(t('volumeKg'), v(r.strength.volume_kg))}
    ${row(t('runKm'), v(r.running.km))}
    <h3 class="sub">${esc(t('recoveryWatch'))}</h3>
    ${row(t('restingHr'), v(r.recovery.resting_hr))}
    ${row('HRV', v(r.recovery.hrv_ms, ' ms'))}
    ${row(t('sleepH'), v(r.recovery.sleep_h))}
    ${row(t('steps'), v(r.recovery.steps))}
    <h3 class="sub">${esc(t('navNutrition'))}</h3>
    ${row(t('daysLogged'), ltr(String(r.nutrition.days_logged)))}
    ${row(t('avgCalories'), v(r.nutrition.avg_calories))}
    ${row(t('avgProtein'), v(r.nutrition.avg_protein, ' g'))}
    ${row(t('avgWater'), v(r.hydration.avg_ml, ' ml'))}
    ${r.subjective.pain_reports.length ? `<p class="small">${esc(t('painReported'))}: ${r.subjective.pain_reports.map((p) => esc(`${fmtDate(p.date, { weekday: 'short' })} ${p.pain}/10 ${p.area}`)).join(', ')}</p>` : ''}
    <p class="small muted">${esc(t('reportNote'))}</p>`;
  return r;
}
