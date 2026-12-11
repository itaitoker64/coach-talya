// Guides: military base & field nutrition (§18) with the hand-portion guide, the emergency food
// checklist, and pre-/post-workout recommendations. Content from data/nutrition-guides.json.
import { ctx } from '../ctx.js';
import { t } from '../i18n.js';
import { main, esc, statusChip } from '../ui.js';
import { loadGuides, tx, saveProfileSetting } from '../content.js';
import { subNav } from './nutrition.js';
import { renderFuelLearn } from './fuel-learn.js';

const GUIDES = ['base', 'emergency', 'prepost'];

// Simple line drawings for the hand-portion guide.
const HANDS = {
  palm: '<rect x="14" y="10" width="36" height="44" rx="12"/><path d="M50 30c6-2 9 2 8 6l-8 6"/>',
  cupped: '<path d="M8 26c4 18 16 26 24 26s20-8 24-26"/><path d="M8 26h48"/><circle cx="24" cy="20" r="4"/><circle cx="36" cy="18" r="4"/><circle cx="30" cy="22" r="3"/>',
  fist: '<rect x="12" y="14" width="40" height="36" rx="14"/><path d="M20 22h24M20 30h24M20 38h24"/>',
  thumb: '<rect x="24" y="8" width="16" height="44" rx="8"/><path d="M26 18h12"/>',
};
const handSvg = (k) => `<svg viewBox="0 0 64 64" class="hand" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${HANDS[k]}</svg>`;

const coming = () => `<p class="pending">${esc(t('comingFromCoach'))}</p>`;

export async function renderGuides(params) {
  if (!params.get('g')) return renderFuelLearn(); // Stage 10: #guides is the Fuel & Learn hub; the field guides stay at #guides?g=…
  const g = await loadGuides();
  const which = GUIDES.includes(params.get('g')) ? params.get('g') : 'base';
  main().innerHTML = `
    ${subNav('guides')}
    <header class="page-head"><h1>${esc(t('guides'))}</h1></header>
    <div class="chips scroll-x">${GUIDES.map((k) => `<a class="chip ${k === which ? 'on' : ''}" href="#guides?g=${k}">${esc(t('guideNames')[k])}</a>`).join('')}</div>
    <div id="guide"></div>`;
  const box = document.getElementById('guide');

  if (which === 'base') {
    const hp = g.hand_portions;
    box.innerHTML = `
      <section class="card">
        <h2>${esc(t('handPortions'))} ${statusChip(hp.portions_status)}</h2>
        <div class="hands">${hp.items.map((h) => `<div class="hand-card">${handSvg(h.key)}
          <b>${esc(tx(h.food))}</b><span class="small muted">${esc(tx(h.hand))}</span>
          <span class="small">${h.per_meal == null ? esc(t('perMealPending')) : esc(t('perMealN', h.per_meal))}</span></div>`).join('')}</div>
      </section>
      <section class="card">
        <h2>${esc(t('guideNames').base)} ${statusChip(g.base_field_guide.status)}</h2>
        ${g.base_field_guide.sections.map((s) => `<details class="guide-section"><summary>${esc(tx(s.title))}</summary>
          ${s.body ? `<p>${esc(tx(s.body))}</p>` : coming()}</details>`).join('')}
      </section>`;
  }

  if (which === 'emergency') {
    const ec = g.emergency_checklist;
    const state = { ...(ctx.profile?.settings?.emergency_checklist || {}) };
    const draw = () => {
      const have = ec.items.filter((i) => state[i.key]).length;
      box.innerHTML = `
        <section class="card">
          <h2>${esc(t('guideNames').emergency)} ${statusChip(ec.status)}</h2>
          <p class="small muted">${esc(t('emergencyIntro'))}</p>
          <p><b>${esc(t('packedN', have, ec.items.length))}</b></p>
          <div class="checklist">${ec.items.map((i) => `<label class="check-row big"><input type="checkbox" data-key="${i.key}" ${state[i.key] ? 'checked' : ''}> ${esc(tx(i.name))}</label>`).join('')}</div>
          <button class="btn secondary" id="ec-reset">${esc(t('resetChecklist'))}</button>
        </section>`;
      box.querySelectorAll('[data-key]').forEach((c) => c.addEventListener('change', async () => {
        state[c.dataset.key] = c.checked;
        await saveProfileSetting('emergency_checklist', state);
        draw();
      }));
      box.querySelector('#ec-reset').addEventListener('click', async () => {
        for (const k of Object.keys(state)) delete state[k];
        await saveProfileSetting('emergency_checklist', {});
        draw();
      });
    };
    draw();
  }

  if (which === 'prepost') {
    const pp = g.pre_post;
    const part = (list) => (list.length ? list.map((x) => `<h3 class="sub">${esc(tx(x.title))}</h3><p>${esc(tx(x.body))}</p>`).join('') : coming());
    box.innerHTML = `
      <section class="card"><h2>${esc(t('preWorkout'))} ${statusChip(pp.status)}</h2>${part(pp.pre)}
        <a class="btn small secondary" href="#tools?t=fuel">${esc(t('openFuelSelector'))}</a></section>
      <section class="card"><h2>${esc(t('postWorkout'))} ${statusChip(pp.status)}</h2>${part(pp.post)}</section>`;
  }
}
