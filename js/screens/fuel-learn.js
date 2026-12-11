// Stage 10 — Fuel & Learn (master spec §7–8). Three areas: Fuel Strategy (today's scheduled workout picked
// automatically, other training types browsable), Nutrition Knowledge (only approved guides open; the rest are listed
// as not yet available) and Practical Tools (the existing tools and guides, unchanged). Content: data/fuel-learn.json.
// The approved bodies are Hebrew; they are shown as written in both interface languages, never machine-translated.
import { ctx } from '../ctx.js';
import { isoDate } from '../state.js';
import { t } from '../i18n.js';
import { main, esc, icon } from '../ui.js';
import { weekOf, phaseOf, itemsByDate } from '../program.js';
import { lx } from '../content.js';
import { subNav } from './nutrition.js';

let cache = null;
export const loadFuelLearn = async () => (cache ||= await (await fetch('/data/fuel-learn.json')).json());

const fl = () => t('fl');
const back = (href) => `<a class="icon-btn rc-back" href="${href}" aria-label="${esc(fl().back)}">${icon(document.dir === 'rtl' ? 'chevronR' : 'chevronL')}</a>`;
const he = (s) => `<span lang="he" dir="rtl">${esc(s)}</span>`;
const heP = (s, cls = '') => `<p lang="he" dir="rtl" class="${cls}">${esc(s)}</p>`;
const heList = (list) => `<ul class="fl-list" lang="he" dir="rtl">${list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
const en = (s, tag = 'span', cls = '') => `<${tag} lang="en" dir="ltr" class="${cls}">${esc(s)}</${tag}>`;

/** Program workout → Fuel Strategy training type. Unknown kinds give null (nothing is guessed). */
export const TYPE_OF_KIND = { strength: 'strength', run_intervals: 'speed', run_easy: 'aerobic', hybrid: 'hybrid', recovery: 'recovery' };

function refList(c, keys) {
  const refs = keys.map((k) => c.references[k]).filter(Boolean);
  if (!refs.length) return '';
  return `<h3 class="sub">${esc(fl().references)}</h3>
    <ol class="fl-refs" dir="ltr" lang="en">${refs.map((r) => `<li>${esc(r.authors)} ${esc(r.title)} <i>${esc(r.journal)}</i> ${r.year}.
      <a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(new URL(r.url).hostname)}</a></li>`).join('')}</ol>
    <p class="small muted">${esc(fl().refsNote(c.reviewed))}</p>`;
}

// ---------- hub ----------

export async function renderFuelLearn() {
  const c = await loadFuelLearn();
  const today = await todaysType();
  const f = fl();
  const ready = c.knowledge.topics.filter((x) => x.status === 'approved').length;
  main().innerHTML = `
    ${subNav('guides')}
    <header class="page-head"><h1>Fuel &amp; Learn</h1></header>
    <a class="card fl-area" id="area-fuel" href="#fuel">
      <span class="title-icon">${icon('bolt')}</span>
      <div class="grow"><h2>${esc(f.fuelStrategy)}</h2>
        <p class="small muted">${today.type ? esc(f.todayIs(typeName(c, today.type))) : esc(f.browseTypes)}</p></div>
      ${icon(document.dir === 'rtl' ? 'chevronL' : 'chevronR')}</a>
    <a class="card fl-area" id="area-learn" href="#learn">
      <span class="title-icon">${icon('book')}</span>
      <div class="grow"><h2>${esc(f.knowledge)}</h2><p class="small muted">${esc(f.guidesReady(ready))}</p></div>
      ${icon(document.dir === 'rtl' ? 'chevronL' : 'chevronR')}</a>
    <a class="card fl-area" id="area-tools" href="#practical">
      <span class="title-icon">${icon('nutrition')}</span>
      <div class="grow"><h2>${esc(f.tools)}</h2><p class="small muted">${esc(f.toolsSub)}</p></div>
      ${icon(document.dir === 'rtl' ? 'chevronL' : 'chevronR')}</a>`;
}

const typeName = (c, key) => {
  const ty = c.fuel_strategy.types.find((x) => x.key === key);
  return ty ? lx(ty, 'name') : key;
};

/** Today's scheduled workout (the first non-skipped item), its training type and the program phase. */
async function todaysType() {
  const b = ctx.bundle;
  if (!b?.program) return { type: null };
  const day = isoDate();
  const items = ((await itemsByDate(b, day, day)).get(day) || []).filter((i) => i.session?.status !== 'skipped' && i.template);
  const item = items.find((i) => TYPE_OF_KIND[i.template.kind]) || null;
  const week = weekOf(b.program, day);
  const phase = week >= 1 && week <= b.program.weeks ? phaseOf(b.phases || [], week) : null;
  return { type: item ? TYPE_OF_KIND[item.template.kind] : null, item, week, phase };
}

// ---------- Fuel Strategy ----------

export async function renderFuel(params) {
  const c = await loadFuelLearn();
  const fs = c.fuel_strategy;
  const today = await todaysType();
  const f = fl();
  const asked = params.get('w');
  const key = fs.types.some((x) => x.key === asked) ? asked : today.type || fs.types[0].key;
  const ty = fs.types.find((x) => x.key === key);
  const isToday = key === today.type;
  const workoutLine = isToday && today.item
    ? [lx(today.item.template, 'name'), today.phase ? `${lx(today.phase, 'name')}` : '', today.week ? f.weekN(today.week) : ''].filter(Boolean).join(' · ')
    : '';
  main().innerHTML = `
    ${subNav('guides')}
    ${back('#guides')}
    <header class="page-head"><h1>${esc(f.fuelStrategy)}</h1></header>
    <div class="chips scroll-x" role="tablist">${fs.types.map((x) => `<a class="chip ${x.key === key ? 'on' : ''}" href="#fuel?w=${x.key}" role="tab" aria-selected="${x.key === key}">${esc(lx(x, 'name'))}${x.key === today.type ? ` · ${esc(f.today)}` : ''}</a>`).join('')}</div>
    ${today.type ? '' : `<p class="small muted" id="no-workout">${esc(today.item === undefined ? f.noProgram : f.noWorkoutToday)}</p>`}
    <section class="card fl-head" id="fl-head">
      <span class="eyebrow">${esc(isToday ? f.todaysWorkout : f.trainingType)}</span>
      <h2>${en(ty.name)}</h2>
      <p class="fl-he-name">${he(ty.name_he)}</p>
      ${workoutLine ? `<p class="small" id="fl-workout">${esc(workoutLine)}</p>` : ''}
    </section>
    <section class="card fl-focus" id="fl-focus">
      <span class="eyebrow">${esc(f.fuelFocus)}</span>
      <h2>${en(ty.headline)}</h2>
      ${heP(ty.focus_he)}
    </section>
    <section class="card" id="fl-practical">
      <h2>${esc(f.makePractical)}</h2>
      ${heList(ty.practical_he)}
      ${ty.ideas_he ? `<p class="fl-ideas"><b dir="ltr">${esc(ty.ideas_label)}</b> ${he(ty.ideas_he)}</p>` : ''}
    </section>
    <details class="card fl-science" id="fl-science">
      <summary>${esc(f.science)}</summary>
      ${ty.science_he.map((p) => heP(p)).join('')}
      ${ty.science_note_he ? heP(ty.science_note_he, 'small muted') : ''}
      ${refList(c, ty.refs)}
    </details>
    <section class="card" id="fl-timing">
      <h2>${en(fs.timing.title)}</h2>
      <table class="fl-table" lang="he" dir="rtl"><thead><tr>${fs.timing.head_he.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
        <tbody>${fs.timing.rows_he.map((r) => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('')}</tbody></table>
      ${heP(fs.timing.note_he, 'small muted')}
      <p class="fl-closing">${en(fs.timing.closing, 'b')}<br>${he(fs.timing.closing_he)}</p>
    </section>
    <p class="small muted">${esc(f.notAdvice)}</p>`;
}

// ---------- Nutrition Knowledge ----------

const READY = (topic) => topic.status === 'approved';

export async function renderLearn(params) {
  const c = await loadFuelLearn();
  const f = fl();
  const key = params.get('g');
  const topic = c.knowledge.topics.find((x) => x.key === key);
  if (topic && READY(topic) && c.knowledge.guides[key]) return renderGuide(c, topic, c.knowledge.guides[key]);
  main().innerHTML = `
    ${subNav('guides')}
    ${back('#guides')}
    <header class="page-head"><h1>${esc(f.knowledge)}</h1></header>
    <div class="fl-topics">${c.knowledge.topics.map((x) => READY(x) && c.knowledge.guides[x.key]
      ? `<a class="card fl-topic" href="#learn?g=${x.key}" data-topic="${x.key}"><span class="eyebrow" dir="ltr">${x.no}</span><b dir="ltr">${esc(x.title)}</b>
          <span class="small muted" dir="ltr">${esc(c.knowledge.guides[x.key].subtitle)}</span><span class="small">${esc(f.readMin(c.knowledge.guides[x.key].read_min))}</span></a>`
      : `<div class="card fl-topic off" data-topic="${x.key}" aria-disabled="true"><span class="eyebrow" dir="ltr">${x.no}</span><b dir="ltr">${esc(x.title)}</b>
          <span class="small muted">${esc(x.status === 'pending_approval' ? f.awaitingApproval : f.inPreparation)}</span></div>`).join('')}</div>`;
}

const DIAGRAMS = {
  balance: () => `<figure class="fl-fig"><svg viewBox="0 0 240 120" role="img" aria-label="Energy Balance">
      <path d="M120 20v80M70 100h100" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="M40 40h160" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
      <path d="M40 40l-22 34h44zM200 40l-22 34h44z" fill="var(--sage)" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
      <circle cx="120" cy="20" r="6" fill="currentColor"/></svg>
    <div class="fl-scale-labels"><span><b dir="ltr">Energy In</b>${he('מזון ושתייה')}</span><span><b dir="ltr">Energy Out</b>${he('הוצאה אנרגטית')}</span></div>
    <figcaption dir="ltr">Energy Balance</figcaption></figure>`,
  amino: () => `<figure class="fl-fig"><svg viewBox="0 0 260 70" role="img" aria-label="Protein → amino acids (schematic)">
      ${[0, 1, 2, 3, 4].map((i) => `<circle cx="${18 + i * 22}" cy="35" r="9" fill="var(--sage)" stroke="currentColor" stroke-width="2"/>`).join('')}
      <path d="M27 35h4M49 35h4M71 35h4M93 35h4" stroke="currentColor" stroke-width="2"/>
      <path d="M128 35h22m-6-6 6 6-6 6" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>
      ${[0, 1, 2, 3, 4].map((i) => `<circle cx="${170 + i * 20}" cy="${i % 2 ? 24 : 46}" r="8" fill="var(--sage)" stroke="currentColor" stroke-width="2"/>`).join('')}</svg>
    <figcaption dir="ltr">Protein → Amino Acids · schematic</figcaption></figure>`,
};

/** Paired intake/output bars — schematic only (relative lengths, no measured values). */
const stateBars = (s) => `<div class="fl-bars" aria-hidden="true"><div><span dir="ltr">In</span><i style="inline-size:${s.in * 30}%"></i></div>
  <div><span dir="ltr">Out</span><i class="out" style="inline-size:${s.out * 30}%"></i></div></div>`;

function renderGuide(c, topic, g) {
  const f = fl();
  const parts = [];
  parts.push(`<section class="card"><h2>${esc(f.theScience)}</h2>${g.science_he.map((p) => heP(p)).join('')}${DIAGRAMS[g.diagram]?.() || ''}
    ${g.science2_he ? heP(g.science2_he) : ''}
    ${g.eaa_title ? `<h3 class="sub" dir="ltr">${esc(g.eaa_title)}</h3>${heP(g.eaa_he)}` : ''}</section>`);
  if (g.where) parts.push(`<section class="card"><h2 dir="ltr">${esc(g.where_title)}</h2>
    <dl class="fl-defs">${g.where.map(([k, v]) => `<div><dt dir="ltr">${esc(k)}</dt><dd>${he(v)}</dd></div>`).join('')}</dl></section>`);
  if (g.states) parts.push(`<section class="card"><h2 dir="ltr">${esc(g.states_title)}</h2>
    ${g.states.map((s) => `<div class="fl-state" data-state="${s.key}"><b dir="ltr">${esc(s.name)}</b> — ${he(s.name_he)}${stateBars(s)}${heP(s.text_he, 'small')}</div>`).join('')}
    <p class="small muted">${esc(f.schematic)}</p></section>`);
  if (g.processes) parts.push(`<section class="card"><h2 dir="ltr">${esc(g.muscle_title)}</h2>${heP(g.muscle_intro_he)}
    <div class="fl-proc">${g.processes.map((p) => `<div class="fl-${p.key}"><b dir="ltr">${esc(p.abbr)}</b><span dir="ltr" class="small">${esc(p.name)}</span>${he(p.name_he)}</div>`).join('')}</div>
    ${heP(g.muscle_he)}</section>`);
  if (g.sources) parts.push(`<section class="card"><h2 dir="ltr">${esc(g.sources_title)}</h2>
    ${g.sources.map((s) => `<p><b dir="ltr">${esc(s.name)}</b> — ${he(s.text_he)}</p>`).join('')}${heP(g.sources_note_he, 'small muted')}</section>`);
  parts.push(`<section class="card fl-why"><h2>${esc(f.whyMatters)}</h2>${heP(g.why_he)}</section>`);
  parts.push(`<section class="card"><h2>${esc(f.makePractical)}</h2><ul class="fl-check" lang="he" dir="rtl">${g.practical_he.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>`);
  parts.push(`<section class="card fl-take"><span class="eyebrow" dir="ltr">TAKE THIS WITH YOU</span><p>${en(g.take, 'b')}</p>${heP(g.take_he)}</section>`);
  parts.push(`<section class="card">${refList(c, g.refs)}</section>`);
  main().innerHTML = `
    ${subNav('guides')}
    ${back('#learn')}
    <header class="page-head fl-guide-head"><span class="eyebrow" dir="ltr">NUTRITION SCIENCE · ${topic.no}</span>
      <h1 dir="ltr">${esc(topic.title)}</h1><p class="muted" dir="ltr">${esc(g.subtitle)}</p><p class="small">${esc(f.readMin(g.read_min))}</p></header>
    ${parts.join('')}
    <p class="small muted">${esc(f.notAdvice)}</p>`;
}

// ---------- Practical Tools (existing tools and guides, unchanged) ----------

export async function renderPractical() {
  const f = fl();
  const links = [
    ['#tools?t=fuel', t('toolNames').fuel], ['#tools?t=adjust', t('toolNames').adjust], ['#tools?t=portion', t('toolNames').portion],
    ['#tools?t=sweat', t('toolNames').sweat], ['#guides?g=base', t('guideNames').base], ['#guides?g=emergency', t('guideNames').emergency],
    ['#guides?g=prepost', t('guideNames').prepost],
  ];
  main().innerHTML = `
    ${subNav('guides')}
    ${back('#guides')}
    <header class="page-head"><h1>${esc(f.tools)}</h1></header>
    <p class="small muted">${esc(f.toolsNote)}</p>
    <section class="card"><div class="fl-links">${links.map(([h, l]) => `<a class="row-link" href="${h}">${esc(l)}<span aria-hidden="true">›</span></a>`).join('')}</div></section>`;
}
