// Phase 3 — mobility & movement-control assessments (spec §21). Tests come from data/assessments.json;
// protocols and units are the coach's. A result keeps its unit; results in different units are never
// compared. Left/right asymmetry is shown, not judged.
import * as data from '../data.js';
import { ctx } from '../ctx.js';
import { isoDate } from '../state.js';
import { t } from '../i18n.js';
import { main, esc, toast, numOrNull, fmt, lineChart, ltr, statusChip } from '../ui.js';
import * as A from '../analytics.js';
import { loadAssessments, tx, lx } from '../content.js';
import { progressNav, ms, shortDate, fmtX } from './analytics.js';

export async function renderMobility(params) {
  const uid = data.userId();
  const today = isoDate();
  const [doc, rows] = await Promise.all([loadAssessments(), data.list('assessments', { athlete_id: uid }, 'date')]);
  const open = params.get('t');
  const unitName = (u) => tx(doc.units.find((x) => x.key === u)?.name) || u;
  const unitShort = (u) => doc.units.find((x) => x.key === u)?.short ?? '';

  main().innerHTML = `
    ${progressNav('mobility')}
    <header class="page-head"><h1>${esc(t('mobilityAssessments'))}</h1>
      <p class="muted small">${esc(tx(doc.note))}</p></header>
    <p class="small"><b>${esc(t('checkpointWeeks'))}:</b> ${doc.checkpoints?.weeks?.length
      ? ltr(doc.checkpoints.weeks.join(', ')) : `<span class="pending">${esc(t('comingFromCoach'))}</span>`}</p>
    ${doc.tests.map((x) => {
      const hist = A.assessmentHistory(rows, x.key);
      const units = [...hist.keys()];
      const last = units.flatMap((u) => hist.get(u).map((h) => ({ ...h, unit: u }))).sort((a, b) => (a.date < b.date ? -1 : 1)).pop();
      return `<details class="card test" data-key="${x.key}" ${open === x.key ? 'open' : ''}>
        <summary class="row-head"><span><b>${esc(lx(x, 'name'))}</b> ${statusChip(x.status)}</span>
          <span class="small muted">${last ? `${esc(shortDate(last.date))} · ${esc(resultText(last, unitShort(last.unit)))}` : esc(t('noResultsYet'))}</span></summary>
        ${x.protocol ? `<p class="small">${esc(tx(x.protocol))}</p>` : `<p class="pending small">${esc(t('protocolComing'))}</p>`}
        <form class="assess-form stack">
          <div class="grid2">
            <label class="field"><span>${esc(t('date'))}</span><input type="date" name="date" value="${today}" max="${today}"></label>
            <label class="field"><span>${esc(t('unit'))}</span><select name="unit">${doc.units.map((u) =>
              `<option value="${u.key}" ${u.key === (x.unit || last?.unit || 'deg') ? 'selected' : ''}>${esc(tx(u.name))}</option>`).join('')}</select></label>
          </div>
          ${x.sides ? `<div class="grid2">
            <label class="field"><span>${esc(t('leftSide'))}</span><input name="left" type="number" inputmode="decimal" step="0.5"></label>
            <label class="field"><span>${esc(t('rightSide'))}</span><input name="right" type="number" inputmode="decimal" step="0.5"></label></div>`
          : `<label class="field"><span>${esc(t('result'))}</span><input name="value" type="number" inputmode="decimal" step="0.5"></label>`}
          <div class="grid2">
            <label class="field"><span>${esc(t('measuredBy'))}</span><select name="by">
              <option value="athlete">${esc(t('measuredByAthlete'))}</option><option value="coach">${esc(t('measuredByCoach'))}</option></select></label>
            <label class="check-row"><input type="checkbox" name="pain"> ${esc(t('painDuringTest'))}</label>
          </div>
          <label class="field"><span>${esc(t('notes'))}</span><input name="notes"></label>
          <button class="btn primary" type="submit">${esc(t('saveResult'))}</button>
        </form>
        ${units.map((u) => {
          const list = hist.get(u);
          const series = x.sides
            ? [{ points: list.filter((h) => h.left != null).map((h) => ({ x: ms(h.date), y: h.left })), cls: 'accent' },
               { points: list.filter((h) => h.right != null).map((h) => ({ x: ms(h.date), y: h.right })), cls: 'protein' }]
            : [{ points: list.filter((h) => h.value != null).map((h) => ({ x: ms(h.date), y: h.value })), cls: 'accent' }];
          return `<div class="assess-history" data-unit="${u}">
            <h3 class="sub">${esc(t('historyIn', unitName(u)))}</h3>
            ${list.length >= 2 ? (lineChart(series, { fmtX, height: 120 }) || '') : ''}
            ${x.sides && list.length >= 2 ? `<p class="small legend"><span class="key accent"></span>${esc(t('leftSide'))} <span class="key protein"></span>${esc(t('rightSide'))}</p>` : ''}
            <div class="table-wrap"><table class="items" dir="ltr"><thead><tr><th>${esc(t('date'))}</th>${x.sides
              ? `<th>${esc(t('leftShort'))}</th><th>${esc(t('rightShort'))}</th><th>${esc(t('asymmetry'))}</th>` : `<th>${esc(t('result'))}</th>`}<th></th></tr></thead>
              <tbody>${[...list].reverse().map((h) => `<tr data-id="${h.id}"><td>${esc(shortDate(h.date))}</td>${x.sides
                ? `<td>${h.left ?? '–'}</td><td>${h.right ?? '–'}</td><td>${h.asymmetry ?? '–'}</td>` : `<td>${h.value ?? '–'}</td>`}
                <td>${h.pain ? `<span class="tag warn">${esc(t('painShort'))}</span>` : ''}${h.measured_by === 'coach' ? ` <span class="tag">${esc(t('coachShort'))}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>
            ${list.length === 1 ? `<p class="small muted">${esc(t('singleResultNote'))}</p>` : ''}
          </div>`;
        }).join('')}
        ${units.length > 1 ? `<p class="small muted">${esc(t('unitsNotCompared'))}</p>` : ''}
      </details>`;
    }).join('')}`;

  main().querySelectorAll('details.test').forEach((el) => {
    const x = doc.tests.find((y) => y.key === el.dataset.key);
    el.querySelector('.assess-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const left = x.sides ? numOrNull(f.left.value) : null, right = x.sides ? numOrNull(f.right.value) : null;
      const value = x.sides ? null : numOrNull(f.value.value);
      if (left == null && right == null && value == null) return toast(t('enterAResult'), true);
      await data.save('assessments', {
        date: f.date.value || today, test_key: x.key, name: x.name, unit: f.unit.value,
        left_value: left, right_value: right, value, pain: f.pain.checked, measured_by: f.by.value, source: 'manual', notes: f.notes.value.trim(),
      });
      toast(t('saved'));
      const target = `#mobility?t=${x.key}`;
      if (location.hash === target) ctx.rerender();
      else location.hash = target;
    });
  });
}

function resultText(h, u) {
  if (h.left != null || h.right != null) return `${t('leftShort')} ${h.left ?? '–'}${u} · ${t('rightShort')} ${h.right ?? '–'}${u}`;
  return h.value != null ? `${fmt(h.value)}${u}` : '–';
}
