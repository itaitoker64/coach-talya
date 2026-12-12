import * as data from '../data.js';
import * as ai from '../ai.js';
import { ctx, nameOf } from '../ctx.js';
import { isoDate, addDays, settings } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, icon, toast, num, fmt, lineChart, barChart, photoPicker, bindPicker, blobToB64, blobUrl, busy, ltr, fingerprint, fingerprintDiff, statusChip } from '../ui.js';
import { loadTemplate } from '../program.js';

const SAME_PHOTO_DIFF = 3; // mean grey difference below which front and side are the same picture
import { saveWeight } from './today.js';
import { aiErrorText } from './nutrition.js';
import { renderSupplements } from './supplements.js';
import { loadSupplementContent, loadAnalytics, tx, lx } from '../content.js';
import * as A from '../analytics.js';
import { supplementAdherence } from '../nutrition-logic.js';
import { progressNav, rangeOf, rangeNav, programItems, trendLine, ms, shortDate } from './analytics.js';
import { REAL_PHOTOS_OK } from '../config.js';


/** Athlete-first roadmap. Time elapsed is kept apart from completed workouts; no invented performance data.
 *  Phase goals come from the program file (`phases[].goals`), each with the coach's status. */
export async function renderJourney(params) {
  const b = ctx.bundle;
  const today = isoDate();
  const tpl = await loadTemplate().catch(() => null);
  const start = b.program.start_date, total = b.program.weeks;
  const elapsed = Math.round((ms(today) - ms(start)) / 86400000);
  const week = Math.max(1, Math.min(total, Math.floor(elapsed / 7) + 1));
  const pct = Math.round((100 * Math.max(0, Math.min(total * 7, elapsed))) / (total * 7));
  const phases = b.phases || [];
  const current = elapsed < 0 || elapsed >= total * 7 ? -1 : phases.findIndex((p) => week >= p.week_start && week <= p.week_end);
  const requested = params.get('phase');
  const selected = /^\d+$/.test(requested || '') && +requested < phases.length ? +requested : Math.max(0, current);
  const phase = phases[selected];
  const heroPhase = phases[current] || (elapsed < 0 ? phases[0] : phases[phases.length - 1]);
  // Goals are read from the program file the athlete's program was made from, by phase position.
  const fileGoals = tpl && tpl.key === b.program.template_key ? tpl.phases?.[selected]?.goals || [] : [];
  const end = addDays(start, total * 7 - 1);
  const items = elapsed < 0 ? [] : await programItems(start, today < end ? today : end);
  const due = items.filter((i) => !i.missing && i.kind !== 'recovery' && (i.date < today || i.status === 'completed'));
  const done = due.filter((i) => i.status === 'completed').length;
  const status = elapsed < 0 ? t('journeyUpcoming', fmtDate(start, { day: 'numeric', month: 'long' }))
    : elapsed >= total * 7 ? t('journeyEnded') : t('weekN', week, total);
  const who = ctx.coach ? t('journeyOf', ctx.profile?.display_name || '') : t('journeyTitle');
  main().innerHTML = `
    ${progressNav('progress')}
    <header class="page-head"><p class="eyebrow">${esc(t('journeyEyebrow'))}</p><h1>${esc(who)}</h1></header>
    <section class="card journey-hero" id="journey-hero">
      <p class="small">${esc(status)}</p>
      <h2>${esc(nameOf(heroPhase))}</h2>
      <div class="journey-weeks" role="img" aria-label="${esc(t('journeyWeeks'))}: ${Math.max(0, Math.min(total, Math.floor(elapsed / 7)))}/${total}">${Array.from({ length: total }, (_, i) =>
        `<span class="${elapsed >= (i + 1) * 7 ? 'done' : elapsed >= i * 7 ? 'now' : ''}"></span>`).join('')}</div>
      <p class="small">${esc(t('journeyElapsed', pct))}</p>
      <p class="small">${due.length ? `${ltr(`${done}/${due.length}`)} ${esc(t('journeyDone'))}` : esc(t('journeyNoneDue'))}</p>
    </section>
    <section class="card" id="journey-roadmap"><h2>${esc(t('journeyRoadmap'))}</h2>
      ${phases.map((ph, i) => `<a class="list-row ${i === selected ? 'on' : ''}" href="#progress?phase=${i}" ${i === selected ? 'aria-current="true"' : ''}>
        <span class="phase-num">${ltr(String(i + 1).padStart(2, '0'))}</span>
        <span class="grow"><b>${esc(nameOf(ph))}</b><small class="muted">${esc(t('weeksRange', ph.week_start, ph.week_end))}</small></span>
        ${i === current ? `<span class="status-pill">${esc(t('journeyCurrent'))}</span>` : ''}</a>`).join('')}
    </section>
    ${phase ? `<section class="card" id="journey-phase"><p class="eyebrow">${esc(t('journeyPhase', selected + 1))}</p><h2>${esc(nameOf(phase))}</h2>
      ${fileGoals.length ? fileGoals.map((g) => `<div class="report-row journey-goal"><span class="grow"><b>${esc(lx(g, 'name'))}</b>
          <small class="muted">${esc(lx(g, 'text'))}</small></span>${statusChip(g.status)}</div>`).join('')
        : `<p class="small pending">${esc(t('journeyGoalsPending'))}</p>`}
      ${fileGoals.some((g) => g.status !== 'approved') ? `<p class="small muted">${esc(t('journeyGoalsProvisional'))}</p>` : ''}
      <p class="small muted">${esc(t('journeyCheckpoint', phase.week_end))}</p>
      <a class="btn secondary block" href="#challenges">${esc(t('progTabs').challenges)}</a>
    </section>` : ''}
    <section class="card" id="journey-links"><h2>${esc(t('journeyMyProgress'))}</h2>
      ${['progress-details', 'progress-training', 'progress-running', 'mobility', 'checkin'].map((r) =>
        `<a class="list-row" href="#${r}"><b class="grow">${esc(t('progTabs')[r])}</b>${icon(document.dir === 'rtl' ? 'chevronL' : 'chevronR')}</a>`).join('')}
    </section>`;
}

export async function renderProgress(params) {
  const uid = data.userId();
  const b = ctx.bundle;
  const today = isoDate();
  const { key, range } = rangeOf(params);
  const [measurements, photos, supplements, suppContent, suppLogs, setLogs, sessions, activities, checkins, metrics, meals, cfg] = await Promise.all([
    data.list('measurements', { athlete_id: uid }, 'date'),
    data.list('progress_photos', { athlete_id: uid }, 'date'),
    data.list('supplements', { athlete_id: uid }),
    // Coaching files: if one cannot load (offline before the app cache is ready), the rest of the screen still works.
    loadSupplementContent().catch(() => ({ supplements: [] })),
    data.list('supplement_logs', { athlete_id: uid, date: { gte: A.addDays(today, -27) } }),
    data.list('set_logs', { athlete_id: uid, done: true }),
    data.list('workout_sessions', { athlete_id: uid }),
    data.list('activities', { athlete_id: uid }),
    data.list('weekly_checkins', { athlete_id: uid }, 'week_start'),
    data.list('daily_metrics', { athlete_id: uid, date: { gte: A.addDays(today, -27) } }),
    data.list('meal_logs', { athlete_id: uid, date: { gte: A.addDays(today, -27) } }),
    loadAnalytics().catch(() => null),
  ]);
  // No analytics settings → no trend line (nothing estimated without the coach's thresholds).
  const tcfg = cfg?.trend ? { minPoints: cfg.trend.min_points, minDays: cfg.trend.min_days } : null;
  // Supplement start dates are event markers on the weight and strength charts (spec §20).
  const started = supplements.filter((x) => x.start_date && x.coach_confirmed_at && x.medical_cleared_at);
  const markers = started.map((x) => ({ x: ms(x.start_date), label: settings.lang === 'he' && x.name_he ? x.name_he.split(' ')[0] : x.name.split(' ')[0] }));
  const markerNotes = started.map((x) => suppContent.supplements.find((c) => c.key === x.template_key)?.weight_note).filter(Boolean);
  photos.sort((a, b) => (a.date === b.date ? (a.created_at < b.created_at ? -1 : 1) : a.date < b.date ? -1 : 1));
  const allWeights = measurements.filter((m) => m.kind === 'weight');
  const weights = allWeights.filter((m) => A.inRange(m.date, range));
  const waists = measurements.filter((m) => m.kind === 'waist');
  const weeklyAvg = A.weeklyAverages(weights).map((w) => ({ date: w.week, avg: w.avg, n: w.n }));

  // Adherence over the selected range (today's planned counts only once done).
  const items = b?.program?.start_date ? await programItems(range.from, range.to > today ? today : range.to) : [];
  const weeks = A.weeklyAdherence(items, today);
  const adherence = b && b.program.start_date <= today
    ? { planned: weeks.reduce((a, w) => a + w.planned, 0), done: weeks.reduce((a, w) => a + w.done, 0) } : null;

  // Phase comparison (all program data).
  const exById = new Map((b?.exercises || []).map((e) => [e.id, e]));
  const sessionDate = new Map(sessions.map((s) => [s.id, s.scheduled_date]));
  const allItems = b?.program?.start_date ? await programItems(b.program.start_date, today) : [];
  const phases = b?.phases || [];
  const cmp = phases.length ? A.phaseComparison({
    adherence: A.weeklyAdherence(allItems, today).map((w) => ({ date: w.week, value: w.pct })),
    sets: A.weeklyVolume(setLogs, sessionDate, exById).map((w) => ({ date: w.week, value: w.sets })),
    km: A.weeklyRunning(A.runSeries(activities, sessions)).map((w) => ({ date: w.week, value: w.km })),
    weight: allWeights.map((w) => ({ date: w.date, value: w.value })),
    energy: checkins.filter((c) => c.answers?.energy != null).map((c) => ({ date: c.week_start, value: c.answers.energy })),
  }, b.program.start_date, phases) : [];
  const curPhase = A.phaseIndex(today, b?.program?.start_date, phases);

  // Recovery & lifestyle: what the athlete said (check-ins) and what the watch measured, kept apart.
  const recentCheckins = checkins.filter((c) => c.submitted_at).slice(-4);
  const watchAvg = (metric, div = 1, whole = false) => {
    const v = metrics.filter((m) => m.metric === metric).map((m) => Number(m.value) / div);
    if (!v.length) return null;
    const a = v.reduce((s_, x) => s_ + x, 0) / v.length;
    return whole ? Math.round(a).toLocaleString() : fmt(a);
  };
  const watchRows = [['restingHr', watchAvg('resting_hr')], ['HRV', watchAvg('hrv_ms')], ['sleepH', watchAvg('sleep_sec', 3600)], ['steps', watchAvg('steps', 1, true)]];
  const mealDays = new Set(meals.map((m) => m.date)).size;

  main().innerHTML = `
    ${progressNav('progress-details')}
    <header class="page-head"><h1>${esc(t('navProgress'))}</h1></header>
    ${rangeNav('progress-details', key)}

    ${adherence ? `<section class="card stat-cards">
      <div><small class="muted">${esc(t('adherence'))}</small><b>${adherence.planned ? Math.round((adherence.done / adherence.planned) * 100) : 0}%</b>
        <span class="small muted">${ltr(`${adherence.done}/${adherence.planned}`)} ${esc(t('workoutsDone'))}</span></div>
      <div><small class="muted">${esc(t('bodyWeight'))}</small><b>${allWeights.length ? `${fmt(allWeights[allWeights.length - 1].value)}` : '–'}</b>
        <span class="small muted">${weeklyAvg.length ? esc(t('weekAvg', fmt(weeklyAvg[weeklyAvg.length - 1].avg))) : ''}</span></div>
    </section>` : ''}

    <section class="card">
      <h2>${esc(t('bodyWeight'))}</h2>
      <form class="inline-form" id="w-form">
        <input type="date" name="d" value="${today}" max="${today}">
        <input type="number" name="v" inputmode="decimal" step="0.1" min="30" max="300" placeholder="${esc(t('weightKg'))}" required>
        <button class="btn primary" type="submit">${esc(t('save'))}</button>
      </form>
      ${(weights.length >= 2 && lineChart([
        { points: weights.map((w) => ({ x: ms(w.date), y: num(w.value) })), cls: 'muted-line' },
        { points: weeklyAvg.map((w) => ({ x: ms(addDays(w.date, 3)), y: w.avg })), cls: 'accent' },
      ], { fmtX: (x) => shortDate(isoDate(new Date(x))), markers })) || `<p class="muted small">${esc(t('needTwoPoints'))}</p>`}
      ${weights.length && tcfg ? trendLine(weeklyAvg.map((w) => ({ date: addDays(w.date, 3), value: w.avg })), tcfg, ' kg') : ''}
      ${markerNotes.map((n) => `<p class="small notice">${esc(tx(n))}</p>`).join('')}
      ${weeklyAvg.length ? `<p class="small muted">${esc(t('weightNote'))}</p>
        <div class="week-avgs">${weeklyAvg.slice(-6).reverse().map((w) => `<div><span class="muted small">${esc(shortDate(w.date))}</span><b>${fmt(w.avg)}</b><span class="muted small">n=${w.n}</span></div>`).join('')}</div>` : ''}
    </section>

    <section class="card">
      <h2>${esc(t('waist'))}</h2>
      <form class="inline-form" id="waist-form">
        <input type="number" name="v" inputmode="decimal" step="0.5" min="40" max="200" placeholder="${esc(t('waistCm'))}" required>
        <button class="btn primary" type="submit">${esc(t('save'))}</button>
      </form>
      ${waists.length >= 2 ? lineChart([{ points: waists.map((w) => ({ x: ms(w.date), y: num(w.value) })), cls: 'accent' }], { fmtX: (x) => shortDate(isoDate(new Date(x))), height: 110 }) : ''}
      ${waists.length ? `<div class="mini-list">${waists.slice(-5).reverse().map((w) => `<span>${esc(shortDate(w.date))}: <b>${fmt(w.value)}</b> ${esc(t('cm'))}</span>`).join('')}</div>` : ''}
    </section>

    <section class="card" id="recovery-card">
      <h2>${esc(t('recoveryLifestyle'))}</h2>
      <h3 class="sub">${esc(t('fromCheckins'))}</h3>
      ${recentCheckins.length ? `<div class="table-wrap"><table class="items"><thead><tr><th></th>${recentCheckins.map((c) => `<th>${esc(shortDate(c.week_start))}</th>`).join('')}</tr></thead>
        <tbody>${['energy', 'sleep', 'recovery', 'stress'].map((k) => `<tr><th>${esc(t('lifestyle')[k])}</th>${recentCheckins.map((c) => `<td>${c.answers?.[k] ?? '–'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
        <p class="small muted">${esc(t('scaleNote'))}</p>` : `<p class="muted small">${esc(t('noCheckinsYet'))} <a href="#checkin">${esc(t('weeklyCheckin'))}</a></p>`}
      <h3 class="sub">${esc(t('fromWatch'))}</h3>
      ${watchRows.some(([, v]) => v != null) ? watchRows.map(([k, v]) => `<div class="report-row"><span>${esc(k === 'HRV' ? 'HRV' : t(k))}</span><b>${v == null ? `<span class="muted">${esc(t('noData'))}</span>` : ltr(v)}</b></div>`).join('')
        : `<p class="muted small">${esc(t('watchMetricsLater'))}</p>`}
      ${watchCharts(metrics, today)}
      <h3 class="sub">${esc(t('nutritionConsistency'))}</h3>
      <p class="small">${ltr(`${mealDays}/28`)} ${esc(t('daysWithMeals'))}</p>
    </section>

    ${cmp.length ? `<section class="card" id="phase-compare">
      <h2>${esc(t('phaseComparison'))}</h2>
      <div class="table-wrap"><table class="items phases"><thead><tr><th></th>${cmp.map((p, i) => `<th class="${i === curPhase ? 'on' : ''}">${esc(nameOf(phases[i]))}</th>`).join('')}</tr></thead>
        <tbody>${[['adherence', '%'], ['sets', ''], ['km', ''], ['weight', ''], ['energy', '']].map(([k, u]) =>
          `<tr><th>${esc(t('phaseRows')[k])}</th>${cmp.map((p, i) => `<td class="${i === curPhase ? 'on' : ''}">${p[k] == null ? '<span class="muted">–</span>' : ltr(`${fmt(p[k])}${u}`)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="small muted">${esc(t('phaseCompareNote'))}</p>
    </section>` : ''}

    <section class="card" id="supplements"></section>

    ${started.length ? `<section class="card" id="supp-adherence">
      <h2>${esc(t('supplements'))}</h2>
      ${started.map((s) => {
        const logs = suppLogs.filter((l) => l.supplement_id === s.id && l.taken);
        const from = s.start_date > A.addDays(today, -27) ? s.start_date : A.addDays(today, -27);
        const a = supplementAdherence(logs, from, s.stopped_on && s.stopped_on < today ? s.stopped_on : today);
        return `<div class="report-row"><span><b>${esc(settings.lang === 'he' && s.name_he ? s.name_he : s.name)}</b> · ${esc(t('startedOn', shortDate(s.start_date)))}</span>
          <b>${a.pct == null ? '–' : ltr(`${a.taken}/${a.days}`)}</b></div>`;
      }).join('')}
      <p class="small muted">${esc(t('suppAdherenceNote'))}</p>
    </section>` : ''}

    <section class="card">
      <h2>${esc(t('progressPhotos'))}</h2>
      ${REAL_PHOTOS_OK ? `<p class="small muted" id="photo-privacy">${esc(t('photoPrivacy'))}</p>` : `<p class="notice" id="test-photos-only">${esc(t('testPhotosOnly'))}</p>`}
      <p class="muted small">${esc(t('checkinHint'))}</p>
      <div class="photo-pair">${photoPicker('front-file', t('front'))}${photoPicker('side-file', t('side'))}</div>
      <button class="btn primary block" id="photo-analyze">${esc(t('analyzePhotos'))}</button>
      <div id="photo-result"></div>
      ${photos.length >= 2 ? `<div id="compare"></div>` : ''}
      ${[...photos].reverse().map((p) => `<details class="scan" data-id="${p.id}">
          <summary><span>${esc(fmtDate(p.date, { day: 'numeric', month: 'short', year: 'numeric' }))}</span>
            ${p.analysis ? `<b>${fmt(p.analysis.bf)}%</b> <span class="ai-chip">${esc(t('aiEstimate'))}</span>` : ''}${p.weight ? `<span class="muted">${fmt(p.weight)} ${esc(t('kg'))}</span>` : ''}</summary>
          <div class="photo-pair"><img data-photo="${esc(p.front_path)}" alt=""><img data-photo="${esc(p.side_path)}" alt=""></div>
          ${p.analysis ? scanHtml(p.analysis, p.weight) : ''}
          <button class="btn small danger del-photo">${esc(t('delete'))}</button>
        </details>`).join('')}
    </section>`;

  // photos load lazily
  const loadImg = async (img) => {
    if (img.src) return;
    const blob = await data.downloadPhoto(img.dataset.photo);
    if (blob && img.isConnected) img.src = blobUrl(blob);
  };
  main().querySelectorAll('details.scan').forEach((d) => d.addEventListener('toggle', () => d.open && d.querySelectorAll('img[data-photo]').forEach(loadImg)));
  if (photos.length >= 2) renderCompare(photos, 0, photos.length - 1, loadImg);

  // Without the supplement file (offline before the app cache is ready) the card stays hidden; nothing is created.
  renderSupplements(document.getElementById('supplements')).catch(() => { document.getElementById('supplements').hidden = true; });
  document.getElementById('w-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await saveWeight(e.target.d.value || today, num(e.target.v.value));
    toast(t('saved'));
    ctx.rerender();
  });
  document.getElementById('waist-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await data.save('measurements', { date: today, kind: 'waist', value: num(e.target.v.value), unit: 'cm', source: 'manual', notes: '' });
    toast(t('saved'));
    ctx.rerender();
  });
  main().querySelectorAll('.del-photo').forEach((btn) =>
    btn.addEventListener('click', async () => {
      if (!confirm(t('confirmDelete'))) return;
      const p = photos.find((x) => x.id === btn.closest('.scan').dataset.id);
      await data.remove('progress_photos', p.id);
      await data.deletePhotos([p.front_path, p.side_path]);
      ctx.rerender();
    }),
  );

  let front = null, side = null;
  bindPicker('front-file', (x) => (front = x), 1024);
  bindPicker('side-file', (x) => (side = x), 1024);
  const btn = document.getElementById('photo-analyze');
  btn.addEventListener('click', () => {
    if (!front || !side) return toast(t('needBothPhotos'), true);
    busy(btn, t('analyzing'), async () => {
      // The same picture twice is caught here, before anything is sent.
      try {
        if (fingerprintDiff(await fingerprint(front), await fingerprint(side)) < SAME_PHOTO_DIFF) return toast(t('bodyProblem').same_view, true);
      } catch { /* cannot read the image here: the AI check below still runs */ }
      const weight = weights.length && weights[weights.length - 1].date >= addDays(today, -3) ? num(weights[weights.length - 1].value) : null;
      const prev = [...photos].reverse().find((p) => p.analysis);
      try {
        let previous = null;
        if (prev) {
          const [pf, ps] = await Promise.all([data.downloadPhoto(prev.front_path), data.downloadPhoto(prev.side_path)]);
          if (pf && ps) previous = { date: prev.date, bf: prev.analysis.bf, weight: prev.weight, frontB64: await blobToB64(pf), sideB64: await blobToB64(ps) };
        }
        const p = ctx.profile || {};
        const age = p.birth_date ? Math.floor((Date.now() - new Date(p.birth_date)) / 31557600000) : null;
        const est = await ai.analyzeBody({
          frontB64: await blobToB64(front), sideB64: await blobToB64(side), previous,
          profile: { sex: p.sex, age, height: p.height_cm }, weight, lang: settings.lang,
        });
        const box = document.getElementById('photo-result');
        box.innerHTML = `${scanHtml(est, weight)}
          <div class="row-actions"><button class="btn primary" id="scan-save">${esc(t('save'))}</button>
          <button class="btn secondary" id="scan-cancel">${esc(t('cancel'))}</button></div>`;
        document.getElementById('scan-cancel').addEventListener('click', () => (box.innerHTML = ''));
        const saveBtn = document.getElementById('scan-save');
        saveBtn.addEventListener('click', () =>
          busy(saveBtn, t('saving'), async () => {
            const id = data.newId();
            const fp = data.photoPath('progress', id + '-front');
            const sp = data.photoPath('progress', id + '-side');
            await data.uploadPhoto(fp, front);
            await data.uploadPhoto(sp, side);
            await data.save('progress_photos', { id, date: today, front_path: fp, side_path: sp, weight, analysis: est });
            toast(t('saved'));
            ctx.rerender();
          }),
        );
      } catch (e) {
        toast(e?.code === 'unusable' && t('bodyProblem')[e.detail] ? t('bodyProblem')[e.detail] : aiErrorText(e, 'errUnusableBody'), true);
      }
    });
  });
}

function scanHtml(s, weight) {
  const lean = weight ? Math.round(weight * (1 - s.bf / 100) * 10) / 10 : null;
  return `<div class="scan-result">
      <p class="notice small">${esc(t('aiBodyNote'))}</p>
      <div class="big-stat"><span class="value">${fmt(s.bf)}%</span><span class="label">${esc(t('bodyFat'))}
        <small class="muted">${esc(t('range'))} ${ltr(`${fmt(s.low)}–${fmt(s.high)}%`)}</small></span></div>
      <div class="stat-row">
        <div><small class="muted">${esc(t('muscularity'))}</small><b>${s.muscularity}/5</b></div>
        <div><small class="muted">${esc(t('confidence'))}</small><b>${esc(t('conf')[s.confidence] || s.confidence)}</b></div>
        ${lean ? `<div><small class="muted">${esc(t('leanMass'))}</small><b>${fmt(lean)} ${esc(t('kg'))}</b></div>` : ''}
      </div>
      <p>${esc(s.summary)}</p>
      ${s.regions?.length ? `<ul class="regions">${s.regions.map((r) => `<li><b>${esc(r.area)}</b> ${esc(r.note)}</li>`).join('')}</ul>` : ''}
      ${s.comparison ? `<div class="comparison"><b>${esc(t('changes'))}</b><p>${esc(s.comparison)}</p></div>` : ''}
    </div>`;
}

function renderCompare(photos, a, b, loadImg) {
  const box = document.getElementById('compare');
  const opts = (sel) => photos.map((p, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(fmtDate(p.date, { day: 'numeric', month: 'short', year: 'numeric' }))}</option>`).join('');
  const A = photos[a], B = photos[b];
  const delta = (x, y, unit) => {
    if (x == null || y == null) return '';
    const v = Math.round((y - x) * 10) / 10;
    return `<span class="delta" dir="ltr">${v > 0 ? '+' : ''}${v}${unit}</span>`;
  };
  box.innerHTML = `<h3 class="sub">${esc(t('compare'))}</h3>
    <div class="compare-pick"><select id="cmp-a">${opts(a)}</select><select id="cmp-b">${opts(b)}</select></div>
    <div class="compare-deltas">${A.analysis && B.analysis ? `${esc(t('bodyFat'))} ${delta(A.analysis.bf, B.analysis.bf, '%')}` : ''}
      ${A.weight && B.weight ? ` · ${esc(t('kg'))} ${delta(A.weight, B.weight, '')}` : ''}</div>
    <div class="compare-grid">${[A, B].map((p) => `<div><img data-photo="${esc(p.front_path)}" alt=""><img data-photo="${esc(p.side_path)}" alt="">
      <div class="small center">${esc(shortDate(p.date))}${p.analysis ? ` · <b>${fmt(p.analysis.bf)}%</b>` : ''}</div></div>`).join('')}</div>`;
  box.querySelectorAll('img[data-photo]').forEach(loadImg);
  const re = () => renderCompare(photos, +document.getElementById('cmp-a').value, +document.getElementById('cmp-b').value, loadImg);
  document.getElementById('cmp-a').addEventListener('change', re);
  document.getElementById('cmp-b').addEventListener('change', re);
}

/** Resting HR line (28 days) and steps per day (14 days), straight from the watch rows. */
function watchCharts(metrics, today) {
  const series = (metric) => metrics.filter((m) => m.metric === metric && m.value != null).sort((a, b) => (a.date < b.date ? -1 : 1));
  const rhr = series('resting_hr');
  const steps = series('steps').filter((m) => m.date >= addDays(today, -13));
  const fx = (x) => shortDate(isoDate(new Date(x)));
  return `${rhr.length >= 2 ? `<h3 class="sub">${esc(t('restingHrTrend'))} · ${esc(t('last28Days'))}</h3>
      ${lineChart([{ points: rhr.map((m) => ({ x: ms(m.date), y: Number(m.value) })), cls: 'fat' }], { fmtX: fx, height: 120 })}` : ''}
    ${steps.length >= 2 ? `<h3 class="sub">${esc(t('stepsPerDay'))} · ${esc(t('last14Days'))}</h3>
      ${barChart(steps.map((m) => ({ label: String(+m.date.slice(8)), value: Number(m.value), cls: 'protein' })), { height: 120, fmtV: (v) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(Math.round(v))) })}` : ''}`;
}
