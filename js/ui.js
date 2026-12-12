// Small shared UI helpers: escaping, icons, toasts, images, charts.
import { t } from './i18n.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const main = () => document.getElementById('main');

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const num = (x) => (Number.isFinite(parseFloat(x)) ? parseFloat(x) : 0);
export const numOrNull = (x) => (x === '' || x == null || !Number.isFinite(parseFloat(x)) ? null : parseFloat(x));
export const fmt = (x, d = 1) => {
  const m = 10 ** d;
  return (Math.round(num(x) * m) / m).toString();
};
export const ltr = (s) => `<bdi dir="ltr">${s}</bdi>`;

export function mmss(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** "4:35" → 275 seconds; null when not a time. */
export function parseMmss(str) {
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(String(str || '').trim());
  return m ? +m[1] * 60 + +m[2] : null;
}

// ---------- object URLs for photos, released on every screen change ----------

let liveUrls = [];
export function blobUrl(blob) {
  const u = URL.createObjectURL(blob);
  liveUrls.push(u);
  return u;
}
export function releaseUrls() {
  liveUrls.forEach((u) => URL.revokeObjectURL(u));
  liveUrls = [];
}

// ---------- feedback ----------

let toastTimer;
export function toast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast show' + (isError ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = 'toast'), isError ? 5000 : 2000);
}

export async function busy(btn, label, fn) {
  const old = btn.innerHTML;
  btn.disabled = true;
  btn.textContent = label;
  btn.classList.add('loading');
  try {
    return await fn();
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
    btn.classList.remove('loading');
  }
}

export function errorText(e) {
  return String(e?.message || e?.error_description || e || 'Error').slice(0, 200);
}

// ---------- images ----------

/** Shrinks a photo to at most `edge` px on the long side, as JPEG. */
export async function downscale(file, edge = 1024, quality = 0.82) {
  let src;
  try {
    src = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    src = new Image();
    src.src = URL.createObjectURL(file);
    await src.decode();
  }
  const scale = Math.min(1, edge / Math.max(src.width, src.height));
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * scale);
  c.height = Math.round(src.height * scale);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', quality));
}

/** 16×16 grey thumbnail of a photo, for telling whether two photos are the same picture. */
export async function fingerprint(blob) {
  const src = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, 0, 0, 16, 16);
  const px = g.getImageData(0, 0, 16, 16).data;
  const out = new Array(256);
  for (let i = 0; i < 256; i++) out[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  return out;
}

/** Mean difference (0–255) between two fingerprints. Re-saved copies of one photo stay under ~3. */
export const fingerprintDiff = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;

export const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
export const blobToB64 = async (blob) => (await blobToDataUrl(blob)).split(',')[1];

export function photoPicker(id, label, opts = '') {
  return `<label class="photo-pick" for="${id}">
      <input type="file" id="${id}" accept="image/*" ${opts} hidden>
      <img alt="" hidden>
      <span class="photo-pick-label">${icon('camera')}<span>${esc(label)}</span></span>
    </label>`;
}

/** Wires a photoPicker: shows the chosen photo and hands the downscaled blob to onPick. */
export function bindPicker(id, onPick, edge) {
  const input = document.getElementById(id);
  const label = input.closest('.photo-pick');
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    const blob = await downscale(file, edge);
    const im = label.querySelector('img');
    im.src = blobUrl(blob);
    im.hidden = false;
    label.classList.add('has-photo');
    onPick(blob);
  });
}

// ---------- pieces ----------

const ICONS = {
  today: '<path d="M8 2v3M16 2v3M3 9h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/><path d="m9 15 2 2 4-4"/>',
  training: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11"/>',
  nutrition: '<path d="M7 2v9a2 2 0 0 1-4 0V2M5 11v11M17 2c-2 0-3 3-3 6s1 4 3 4v10"/>',
  progress: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>',
  profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  coach: '<rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 2h6v4H9zM9 12l2 2 4-4M9 18h6"/>',
  camera: '<path d="M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="4"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  sync: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M3 21v-5h5"/>',
  cloudOff: '<path d="m2 2 20 20M5.8 8.6A6 6 0 0 0 7 20h10m3.4-2.2A4.5 4.5 0 0 0 17.5 10h-1.3A7 7 0 0 0 9.3 5.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="M7 4v16l13-8z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  skip: '<path d="M5 4l10 8-10 8zM19 5v14"/>',
  water: '<path d="M12 2.5s-6 7-6 11.5a6 6 0 0 0 12 0C18 9.5 12 2.5 12 2.5z"/>',
  scale: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 9a5 5 0 0 1 8 0l-3 3"/>',
  run: '<circle cx="14" cy="4" r="2"/><path d="m7 21 3-6 3 2v5M6 12l3-4 4 1 3 4 3 1"/>',
  move: '<path d="M8 3 4 7l4 4M4 7h16M16 21l4-4-4-4M20 17H4"/>',
  chevronL: '<path d="m15 18-6-6 6-6"/>',
  chevronR: '<path d="m9 18 6-6-6-6"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  swap: '<path d="M16 3l4 4-4 4M20 7H8M8 21l-4-4 4-4M4 17h12"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.6 12.4a1 1 0 0 0 1 .8h9.7a1 1 0 0 0 1-.8L21 7H6"/>',
  book: '<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5zM4 21.5A2.5 2.5 0 0 0 6.5 24H20"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  pill: '<rect x="3" y="8" width="18" height="8" rx="4"/><path d="M12 8v8"/>',
  watch: '<rect x="6" y="6" width="12" height="12" rx="3"/><path d="M9 6V2h6v4M9 18v4h6v-4M12 10v2l1.5 1"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  'chevron-left': '<path d="M15 18l-6-6 6-6"/>',
  'chevron-right': '<path d="M9 18l6-6-6-6"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  leaf: '<path d="M5 21c0-9 5-15 15-16-1 10-7 15-15 16zM5 21l7-7"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  minus: '<path d="M5 12h14"/>',
};
export const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

export const statusChip = (status) =>
  status && status !== 'approved' ? `<span class="status-chip ${esc(status)}">${esc(t('status')[status] || status)}</span>` : '';

export function confirmDialog(msg) {
  return Promise.resolve(window.confirm(msg));
}

/** Progress ring (decorative: the numbers are always printed next to it). pct 0–100. */
export function ring(pct, cls = '', size = 120, stroke = 12) {
  const r = (size - stroke) / 2;
  const len = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, pct || 0));
  return `<svg class="ring ${cls}" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
      <circle class="ring-track" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}"/>
      ${p > 0 ? `<circle class="ring-fill" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" stroke-dasharray="${((len * p) / 100).toFixed(1)} ${len.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>` : ''}
    </svg>`;
}

/** Macro progress — never red: food is information, not failure. Calories as a ring, macros as bars; consumed / target only. */
export function macroBars(eaten, targets) {
  const rows = [
    ['protein', t('protein'), t('g')],
    ['carbs', t('carbs'), t('g')],
    ['fat', t('fat'), t('g')],
  ];
  const val = (k) => {
    const e = Math.round(num(eaten[k]));
    const tg = Math.round(num(targets?.[k]));
    const pct = tg ? Math.min(100, (e / tg) * 100) : 0;
    return { e, tg, pct };
  };
  const c = val('calories');
  return `<div class="macros">
      <div class="macro calories">
        <div class="ring-box">${ring(c.pct, 'calories', 132, 13)}
          <div class="ring-center"><span class="small muted">${esc(t('calories'))}</span><b>${ltr(`${c.e}${c.tg ? ` / ${c.tg}` : ''}`)} <small>${esc(t('kcal'))}</small></b></div>
        </div>
      </div>
      <div class="macro-list">${rows
    .map(([k, label, unit]) => {
      const m = val(k);
      return `<div class="macro ${k}">
          <div class="macro-top"><span>${esc(label)}</span><b>${ltr(`${m.e}${m.tg ? ` / ${m.tg}` : ''}`)} <small>${esc(unit)}</small></b></div>
          ${m.tg ? `<div class="bar"><i style="width:${m.pct}%"></i></div>` : ''}
        </div>`;
    })
    .join('')}</div>
    </div>`;
}

/** One horizontal water bar: consumed / target. */
export function waterBar(ml, target) {
  return `<div class="water-bar" aria-hidden="true"><i style="width:${target ? Math.max(0, Math.min(100, (ml / target) * 100)) : 0}%"></i></div>`;
}

/**
 * Simple line chart. series: [{ points: [{x: Date-ms, y}], cls }]. Optional band: [{x, lo, hi}].
 */
export function lineChart(series, { band = null, unit = '', height = 160, fmtX, fmtY, markers = [] } = {}) {
  const pts = series.flatMap((s) => s.points);
  if (pts.length < 2) return '';
  const W = 340, H = height, PL = 34, PR = 10, PT = 10, PB = 22;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y).concat(band ? band.flatMap((b) => [b.lo, b.hi]) : []);
  let x0 = Math.min(...xs), x1 = Math.max(...xs);
  if (x0 === x1) { x0 -= 1; x1 += 1; }
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  const pad = Math.max(0.5, (y1 - y0) * 0.15);
  y0 = Math.floor(y0 - pad); y1 = Math.ceil(y1 + pad);
  const X = (x) => PL + ((x - x0) / (x1 - x0)) * (W - PL - PR);
  const Y = (y) => PT + (1 - (y - y0) / (y1 - y0)) * (H - PT - PB);
  const fx = fmtX || ((x) => new Date(x).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }));
  const bandSvg = band && band.length > 1
    ? `<polygon class="band" points="${band.map((b) => `${X(b.x)},${Y(b.hi)}`).join(' ')} ${[...band].reverse().map((b) => `${X(b.x)},${Y(b.lo)}`).join(' ')}"/>`
    : '';
  const base = H - PB;
  const lines = series.map((s) => {
    const p = [...s.points].sort((a, b) => a.x - b.x);
    const area = series.length === 1 && !band
      ? `<polygon class="area ${s.cls || ''}" points="${X(p[0].x)},${base} ${p.map((q) => `${X(q.x)},${Y(q.y)}`).join(' ')} ${X(p[p.length - 1].x)},${base}"/>`
      : '';
    return `${area}<polyline class="line ${s.cls || ''}" points="${p.map((q) => `${X(q.x)},${Y(q.y)}`).join(' ')}"/>` +
      (s.dots === false ? '' : p.map((q) => `<circle class="dot ${s.cls || ''}" cx="${X(q.x)}" cy="${Y(q.y)}" r="3.5"/>`).join(''));
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">
      <line class="grid" x1="${PL}" y1="${Y(y1)}" x2="${W - PR}" y2="${Y(y1)}"/>
      <line class="grid" x1="${PL}" y1="${Y((y0 + y1) / 2)}" x2="${W - PR}" y2="${Y((y0 + y1) / 2)}"/>
      <line class="axis" x1="${PL}" y1="${H - PB}" x2="${W - PR}" y2="${H - PB}"/>
      <text class="tick" x="2" y="${Y(y1) + 4}">${esc(fmtY ? fmtY(y1) : fmt(y1))}${unit}</text>
      <text class="tick" x="2" y="${Y(y0) + 4}">${esc(fmtY ? fmtY(y0) : fmt(y0))}${unit}</text>
      ${bandSvg}${lines}
      ${markers.filter((m) => m.x >= x0 && m.x <= x1).map((m) => `<line class="marker" x1="${X(m.x)}" y1="${PT}" x2="${X(m.x)}" y2="${H - PB}"/>
        <text class="marker-label" x="${X(m.x) + 3}" y="${PT + 9}">${esc(m.label)}</text>`).join('')}
      <text class="tick" x="${PL}" y="${H - 6}">${esc(fx(x0))}</text>
      <text class="tick" x="${W - PR}" y="${H - 6}" text-anchor="end">${esc(fx(x1))}</text>
    </svg>`;
}

/**
 * Vertical bar chart. bars: [{ label, value, max?, cls }] — `max` draws a faint outline bar behind
 * (e.g. planned vs done). Values are printed above each bar; null values draw nothing.
 */
export function barChart(bars, { height = 140, fmtV = (v) => fmt(v) } = {}) {
  if (!bars.length) return '';
  const W = 340, H = height, PT = 16, PB = 20, PX = 6;
  const top = Math.max(1, ...bars.map((b) => Math.max(b.value ?? 0, b.max ?? 0)));
  const slot = (W - 2 * PX) / bars.length;
  const bw = Math.min(28, slot * 0.6);
  const Y = (v) => PT + (1 - v / top) * (H - PT - PB);
  return `<svg class="chart bars" viewBox="0 0 ${W} ${H}" role="img">
    <line class="axis" x1="${PX}" y1="${H - PB}" x2="${W - PX}" y2="${H - PB}"/>
    ${bars.map((b, i) => {
      const cx = PX + slot * i + slot / 2;
      const out = b.max != null ? `<rect class="col-max" x="${cx - bw / 2}" y="${Y(b.max)}" width="${bw}" height="${H - PB - Y(b.max)}" rx="6"/>` : '';
      const bar = b.value != null ? `<rect class="col ${b.cls || ''}" x="${cx - bw / 2}" y="${Y(b.value)}" width="${bw}" height="${Math.max(0, H - PB - Y(b.value))}" rx="6"/>
        <text class="val" x="${cx}" y="${Y(Math.max(b.value, b.max ?? 0)) - 4}" text-anchor="middle">${esc(fmtV(b.value))}</text>` : '';
      return `${out}${bar}<text class="tick" x="${cx}" y="${H - 6}" text-anchor="middle">${esc(b.label)}</text>`;
    }).join('')}
  </svg>`;
}

/**
 * One run on a time axis: a block per lap (height = speed, colour = the watch's lap intensity) and the
 * heart-rate line from the watch's samples. Rep numbers above work laps, the HR drop above the rest after.
 */
export function runChart(activity) {
  const laps = (activity.laps || []).filter((l) => l.start_offset_sec != null && l.duration_sec);
  const series = (activity.series || []).filter((p) => p[1] != null);
  if (!laps.length && series.length < 2) return '';
  const W = 340, H = 180, PL = 6, PR = 30, PT = 22, PB = 22;
  const end = Math.max(...laps.map((l) => l.start_offset_sec + l.duration_sec), ...series.map((p) => p[0]), 1);
  const X = (s) => PL + (s / end) * (W - PL - PR);
  const speeds = laps.map((l) => (l.distance_m ? l.distance_m / l.duration_sec : 0));
  const top = Math.max(...speeds, 0.1);
  const base = H - PB;
  // Without rest laps (auto-lap every km, no structured workout) the laps are splits, not reps.
  const structured = laps.some((l) => l.intensity === 'rest' || l.intensity === 'recovery');
  const kind = (l) => (!structured ? 'split' : l.intensity === 'active' ? 'work' : l.intensity === 'rest' || l.intensity === 'recovery' ? 'rest' : 'easy');
  let rep = 0;
  const blocks = laps.map((l, i) => {
    const h = Math.max(4, (speeds[i] / top) * (base - PT - 30));
    const x = X(l.start_offset_sec), w = Math.max(1.5, X(l.start_offset_sec + l.duration_sec) - x - 1);
    const k = kind(l);
    if (k === 'work' || k === 'split') rep++;
    const prev = laps[i - 1];
    const label = k === 'work' || k === 'split' ? `<text class="lap-n" x="${x + w / 2}" y="${base - h - 4}" text-anchor="middle">${rep}</text>`
      : k === 'rest' && prev?.hr_drop_60 != null ? `<text class="lap-drop" x="${x + w / 2}" y="${base - h - 4}" text-anchor="middle">−${prev.hr_drop_60}</text>` : '';
    return `<rect class="lap ${k}" x="${x}" y="${base - h}" width="${w}" height="${h}" rx="3"/>${label}`;
  }).join('');
  let hr = '';
  if (series.length >= 2) {
    const hrs = series.map((p) => p[1]);
    const lo = Math.min(...hrs) - 5, hi = Math.max(...hrs) + 5;
    const Y = (v) => PT + (1 - (v - lo) / (hi - lo)) * (base - PT);
    hr = `<polyline class="hr-line" points="${series.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ')}"/>
      <text class="tick hr-tick" x="${W - 2}" y="${Y(hi - 5) + 4}" text-anchor="end">${hi - 5}</text>
      <text class="tick hr-tick" x="${W - 2}" y="${Y(lo + 5) + 4}" text-anchor="end">${lo + 5}</text>`;
  }
  const min = (s) => `${Math.round(s / 60)}′`;
  return `<figure class="run-chart">
      <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('runChart'))}">
        <line class="axis" x1="${PL}" y1="${base}" x2="${W - PR}" y2="${base}"/>
        ${blocks}${hr}
        <text class="tick" x="${PL}" y="${H - 6}">0′</text>
        <text class="tick" x="${W - PR}" y="${H - 6}" text-anchor="end">${min(end)}</text>
      </svg>
      <figcaption class="legend">
        ${structured ? `<span><i class="key work"></i>${esc(t('lapWork'))}</span><span><i class="key rest"></i>${esc(t('lapRest'))}</span>
        <span><i class="key easy"></i>${esc(t('lapEasy'))}</span>` : `<span><i class="key split"></i>${esc(t('lapSplit'))}</span>`}<span><i class="key hr"></i>${esc(t('hrLine'))}</span>
      </figcaption>
    </figure>`;
}

/** Tiny bar sparkline (decorative; the number is printed beside it). The last bar is highlighted. */
export function sparkBars(values, cls = '', { min = null, max = null } = {}) {
  // null / missing = no bar; a real 0 = a faint tick, so "nothing logged" and "zero" look different.
  const v = values.map((x) => (Number.isFinite(x) ? x : null));
  if (!v.some((x) => x > 0)) return '';
  const W = 84, H = 30, gap = 2;
  const pos = v.filter((x) => x > 0);
  const top = max ?? Math.max(...pos);
  const low = Math.min(...pos);
  // Values like resting HR vary little: show the variation, not the zero. A flat series (or a single week)
  // is drawn from zero, so it is not reduced to a 3 px stub.
  const lo = min ?? (top === low ? 0 : Math.max(0, low - (top - low)));
  const bw = (W - gap * (v.length - 1)) / v.length;
  return `<svg class="spark ${cls}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">${v
    .map((x, i) => {
      if (x == null) return '';
      const zero = x <= 0;
      const h = zero ? 2 : Math.max(3, ((x - lo) / (top - lo || 1)) * H);
      return `<rect class="${[i === v.length - 1 ? 'now' : '', zero ? 'zero' : ''].join(' ').trim()}" x="${(i * (bw + gap)).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="${zero ? 1 : 2}"/>`;
    })
    .join('')}</svg>`;
}

/** Wake lock during timers, where supported. */
let wakeLock = null;
export async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen');
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* not available */ }
}

/** Short beep + vibration for timer transitions. */
let audioCtx;
export function cue(strong = false) {
  navigator.vibrate?.(strong ? [300, 120, 300] : 200);
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.frequency.value = strong ? 880 : 660;
    g.gain.value = 0.15;
    o.connect(g).connect(audioCtx.destination);
    o.start();
    o.stop(audioCtx.currentTime + (strong ? 0.35 : 0.18));
  } catch { /* no audio */ }
}
