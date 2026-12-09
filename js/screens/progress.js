import * as data from '../data.js';
import * as ai from '../ai.js';
import { ctx, nameOf } from '../ctx.js';
import { itemsByDate, e1rm, itemStatus } from '../program.js';
import { isoDate, addDays, settings } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, icon, toast, num, fmt, lineChart, photoPicker, bindPicker, blobToB64, blobUrl, busy, mmss, parseMmss, ltr } from '../ui.js';
import { saveWeight } from './today.js';
import { aiErrorText } from './nutrition.js';
import { renderWatchCard, renderWeeklyReport } from './watch.js';
import { loadSupplementContent, tx } from '../content.js';
import { REAL_PHOTOS_OK } from '../config.js';

const ms = (iso) => new Date(iso + 'T12:00:00').getTime();
const shortDate = (iso) => fmtDate(iso, { day: 'numeric', month: 'short' });
const KEY_LIFTS = ['Barbell Bench Press', 'Conventional Deadlift', 'Pull Ups'];

export async function renderProgress(params) {
  const uid = data.userId();
  const b = ctx.bundle;
  const today = isoDate();
  const [measurements, photos, setLogs, sessions, supplements, suppContent] = await Promise.all([
    data.list('measurements', { athlete_id: uid }, 'date'),
    data.list('progress_photos', { athlete_id: uid }, 'date'),
    data.list('set_logs', { athlete_id: uid, done: true }),
    data.list('workout_sessions', { athlete_id: uid }),
    data.list('supplements', { athlete_id: uid }),
    loadSupplementContent(),
  ]);
  // Supplement start dates are event markers on the weight and strength charts (spec §20).
  const started = supplements.filter((x) => x.start_date && x.coach_confirmed_at && x.medical_cleared_at);
  const markers = started.map((x) => ({ x: ms(x.start_date), label: settings.lang === 'he' && x.name_he ? x.name_he.split(' ')[0] : x.name.split(' ')[0] }));
  const markerNotes = started.map((x) => suppContent.supplements.find((c) => c.key === x.template_key)?.weight_note).filter(Boolean);
  photos.sort((a, b) => (a.date === b.date ? (a.created_at < b.created_at ? -1 : 1) : a.date < b.date ? -1 : 1));
  const weights = measurements.filter((m) => m.kind === 'weight');
  const waists = measurements.filter((m) => m.kind === 'waist');
  const runs3k = measurements.filter((m) => m.kind === 'run_3k_sec');

  // Weekly average weight (Sunday-based weeks).
  const weekly = new Map();
  for (const w of weights) {
    const d = new Date(w.date + 'T12:00:00');
    const sun = addDays(w.date, -d.getDay());
    const e = weekly.get(sun) || { sum: 0, n: 0 };
    e.sum += num(w.value);
    e.n++;
    weekly.set(sun, e);
  }
  const weeklyAvg = [...weekly.entries()].sort().map(([d, e]) => ({ date: d, avg: e.sum / e.n, n: e.n }));

  // Adherence: program start → today (today's planned counts only once done).
  let adherence = null;
  if (b && b.program.start_date <= today) {
    const items = await itemsByDate(b, b.program.start_date, today);
    let planned = 0, done = 0;
    for (const [d, list] of items) {
      for (const i of list) {
        if (i.template?.kind === 'recovery' && i.template.status === 'missing') continue;
        const st = itemStatus(i);
        if (d === today && st !== 'completed') continue;
        planned++;
        if (st === 'completed') done++;
      }
    }
    adherence = { planned, done };
  }

  // Strength: best e1RM per session for the chosen exercise.
  const exercises = b?.exercises || [];
  const keyIds = KEY_LIFTS.map((n) => exercises.find((e) => e.name === n)?.id).filter(Boolean);
  const loggedIds = [...new Set(setLogs.map((l) => l.exercise_id).filter(Boolean))];
  const chosen = params.get('ex') || keyIds.find((id) => loggedIds.includes(id)) || keyIds[0] || loggedIds[0];
  const sessionDate = new Map(sessions.map((s) => [s.id, s.scheduled_date]));
  const chosenEx = exercises.find((e) => e.id === chosen);
  const isBodyweight = chosenEx && /pull ?ups?|מתח/i.test(chosenEx.name);
  const bySession = new Map();
  for (const l of setLogs) {
    if (l.exercise_id !== chosen || l.is_warmup || !sessionDate.has(l.session_id)) continue;
    const v = isBodyweight ? num(l.reps) : e1rm(num(l.weight), num(l.reps));
    if (v == null) continue;
    const d = sessionDate.get(l.session_id);
    if (!bySession.has(d) || v > bySession.get(d).v) bySession.set(d, { v, w: num(l.weight), r: num(l.reps) });
  }
  const strengthPts = [...bySession.entries()].sort().map(([d, x]) => ({ x: ms(d), y: x.v, d, ...x }));
  const pr = strengthPts.reduce((a, p) => (!a || p.v > a.v ? p : a), null);

  main().innerHTML = `
    <header class="page-head"><h1>${esc(t('navProgress'))}</h1></header>

    ${adherence ? `<section class="card stat-cards">
      <div><small class="muted">${esc(t('adherence'))}</small><b>${adherence.planned ? Math.round((adherence.done / adherence.planned) * 100) : 0}%</b>
        <span class="small muted">${ltr(`${adherence.done}/${adherence.planned}`)} ${esc(t('workoutsDone'))}</span></div>
      <div><small class="muted">${esc(t('bodyWeight'))}</small><b>${weights.length ? `${fmt(weights[weights.length - 1].value)}` : '–'}</b>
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
      ${waists.length ? `<div class="mini-list">${waists.slice(-5).reverse().map((w) => `<span>${esc(shortDate(w.date))}: <b>${fmt(w.value)}</b> ${esc(t('cm'))}</span>`).join('')}</div>` : ''}
    </section>

    <section class="card">
      <h2>${esc(t('strength'))}</h2>
      <select id="ex-pick">${[...new Set([...keyIds, ...loggedIds])].map((id) => {
        const e = exercises.find((x) => x.id === id);
        return e ? `<option value="${id}" ${id === chosen ? 'selected' : ''}>${esc(nameOf(e))}</option>` : '';
      }).join('')}</select>
      ${pr ? `<div class="big-stat"><span class="value">${isBodyweight ? pr.v : fmt(pr.v)}</span>
        <span class="label">${esc(isBodyweight ? t('bestReps') : t('bestE1rm'))}<small class="muted">${esc(shortDate(pr.d))} · ${ltr(`${fmt(pr.w)}×${pr.r}`)}</small></span></div>` : ''}
      ${lineChart([{ points: strengthPts, cls: 'accent' }], { fmtX: (x) => shortDate(isoDate(new Date(x))), markers }) ||
        `<p class="muted small">${esc(t('strengthEmpty'))}</p>`}
      ${!isBodyweight && pr ? `<p class="muted small">${esc(t('e1rmNote'))}</p>` : ''}
    </section>

    <section class="card" id="weekly-report"></section>
    <section class="card" id="watch-card"></section>

    <section class="card">
      <h2>${esc(t('run3k'))}</h2>
      <form class="inline-form" id="run-form">
        <input name="v" placeholder="15:00" required pattern="\\d{1,2}:[0-5]\\d" dir="ltr">
        <button class="btn primary" type="submit">${esc(t('save'))}</button>
      </form>
      ${runs3k.length ? `<div class="mini-list">${runs3k.slice(-6).reverse().map((r) => `<span>${esc(shortDate(r.date))}: <b dir="ltr">${mmss(r.value)}</b></span>`).join('')}</div>` : ''}
      <p class="muted small">${esc(t('run3kNote'))}</p>
    </section>

    <section class="card">
      <h2>${esc(t('progressPhotos'))}</h2>
      ${REAL_PHOTOS_OK ? '' : `<p class="notice" id="test-photos-only">${esc(t('testPhotosOnly'))}</p>`}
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
  renderWatchCard(document.getElementById('watch-card'));
  renderWeeklyReport(document.getElementById('weekly-report'));

  document.getElementById('ex-pick')?.addEventListener('change', (e) => (location.hash = '#progress?ex=' + e.target.value));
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
  document.getElementById('run-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const sec = parseMmss(e.target.v.value);
    if (sec == null) return;
    await data.save('measurements', { date: today, kind: 'run_3k_sec', value: sec, unit: 's', source: 'manual', notes: '' });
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
        toast(aiErrorText(e, 'errUnusableBody'), true);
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
