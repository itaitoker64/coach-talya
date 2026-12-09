// Watch data on the Progress screen: connection status, activity import (until Garmin syncs on its
// own), automatic matching to planned workouts, and the weekly coaching report.
import * as data from '../data.js';
import { ctx, targetsOn } from '../ctx.js';
import { itemsByDate, ensureSession, setStatus, runSegments, startOfWeek } from '../program.js';
import { isoDate, addDays } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { esc, icon, toast, fmt, mmss, ltr } from '../ui.js';
import { parseTcx, matchActivities, weeklyReport } from '../wearables.js';

const plannedSec = (tpl) => (tpl?.run_plan ? runSegments(tpl.run_plan).reduce((a, s) => a + s.sec, 0) : null);

/**
 * Saves an imported activity and links it to the planned workout it matches (same or next day,
 * same kind of sport). A matched workout that was not yet done is marked completed.
 */
export async function importActivity(row) {
  const uid = data.userId();
  const dup = row.external_id ? (await data.list('activities', { athlete_id: uid, source: row.source, external_id: row.external_id }))[0] : null;
  let saved = await data.save('activities', { ...(dup || {}), ...row, raw: null, file_path: null, matched_session_id: dup?.matched_session_id || null, match_status: dup?.match_status || 'unmatched', match_score: null });
  if (saved.matched_session_id || !ctx.bundle) return { activity: saved, match: null };
  const byDate = await itemsByDate(ctx.bundle, addDays(row.local_date, -1), addDays(row.local_date, 1));
  const items = [...byDate.values()].flat()
    .filter((i) => i.session?.status !== 'completed' || !i.session)
    .map((i) => ({ ...i, plannedSec: plannedSec(i.template) }));
  const [match] = matchActivities([saved], items);
  if (!match) {
    saved = await data.save('activities', { ...saved, match_status: 'unplanned' });
    return { activity: saved, match: null };
  }
  const s = await ensureSession(match.item);
  saved = await data.save('activities', { ...saved, matched_session_id: s.id, match_status: 'auto', match_score: match.score });
  if (s.status !== 'completed') await setStatus({ ...match.item, session: s }, 'completed');
  return { activity: saved, match };
}

export async function renderWatchCard(box) {
  const uid = data.userId();
  const today = isoDate();
  const [integrations, activities] = await Promise.all([
    data.list('integrations', { athlete_id: uid }),
    data.list('activities', { athlete_id: uid, local_date: { gte: addDays(today, -28) } }, '-start_time'),
  ]);
  const garmin = integrations.find((i) => i.provider === 'garmin');
  const sessions = new Map((await data.list('workout_sessions', { athlete_id: uid, scheduled_date: { gte: addDays(today, -30) } })).map((s) => [s.id, s]));

  box.innerHTML = `
    <h2>${icon('watch')} ${esc(t('watchData'))}</h2>
    <p class="small"><span class="status-pill ${garmin?.status === 'connected' ? 'completed' : 'planned'}">${esc(t('garminStatus')[garmin?.status || 'not_connected'])}</span>
      ${garmin?.last_sync_at ? ` · ${esc(t('lastSync', new Date(garmin.last_sync_at).toLocaleString()))}` : ''}</p>
    <p class="small muted">${esc(t('garminPlanned'))}</p>
    <label class="btn secondary file-btn">${icon('upload')} ${esc(t('importTcx'))}<input type="file" id="tcx-any" accept=".tcx,application/vnd.garmin.tcx+xml,application/xml,text/xml" hidden></label>
    ${activities.length ? `<ul class="activity-list">${activities.slice(0, 10).map((a) => {
      const s = a.matched_session_id && sessions.get(a.matched_session_id);
      return `<li><span class="grow"><b>${esc(t('sports')[a.sport] || a.sport)}</b> · ${esc(fmtDate(a.local_date, { weekday: 'short', day: 'numeric', month: 'short' }))}
          <small class="muted">${ltr(`${a.duration_sec ? mmss(a.duration_sec) : ''}${a.distance_m ? ` · ${fmt(a.distance_m / 1000, 2)} km` : ''}`)}</small></span>
        <span class="small">${s ? `${icon('check')} ${esc(s.workout_name || '')}` : `<span class="muted">${esc(t('matchStatus')[a.match_status] || '')}</span>`}</span>
        <span class="source-chip">${esc(t('sources')[a.source] || a.source)}</span></li>`;
    }).join('')}</ul>` : `<p class="muted small">${esc(t('noActivities'))}</p>`}`;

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
}
