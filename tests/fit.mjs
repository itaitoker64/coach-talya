// FIT reader tests: a synthetic interval run (built here byte by byte), zipped like Garmin's download.
// Run: node tests/fit.mjs
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { unzipFit, decodeFit, analyseFit } from '../api/_lib/fit.js';

const FIT_EPOCH = 631065600;
const T0 = Math.floor(Date.parse('2026-12-07T05:00:00Z') / 1000) - FIT_EPOCH; // FIT seconds

/** Builds a FIT file: session start, laps and 1-s records; every other record uses a compressed timestamp. */
export function buildFit({ laps, hrAt }) {
  const parts = [];
  const u8 = (n) => Buffer.from([n]);
  const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
  const def = (local, global, fields) => {
    parts.push(u8(0x40 | local), u8(0), u8(0), u16(global), u8(fields.length));
    for (const [num, size, base] of fields) parts.push(u8(num), u8(size), u8(base));
  };
  def(0, 18, [[2, 4, 0x86]]);
  parts.push(u8(0), u32(T0));
  def(1, 19, [[2, 4, 0x86], [7, 4, 0x86], [8, 4, 0x86], [9, 4, 0x86], [15, 1, 0x02], [16, 1, 0x02], [23, 1, 0x00]]);
  let t = 0;
  for (const l of laps) {
    parts.push(u8(1), u32(T0 + t), u32(l.sec * 1000), u32(l.sec * 1000), u32(Math.round(l.m * 100)), u8(l.hr), u8(l.hr + 8), u8(l.intensity));
    t += l.sec;
  }
  def(2, 20, [[253, 4, 0x86], [3, 1, 0x02], [73, 4, 0x86]]);
  // Compressed-timestamp records reuse local type 2's definition minus nothing — the timestamp field is then
  // overwritten by the header offset only when absent, so use a second definition without field 253.
  def(3, 20, [[3, 1, 0x02], [73, 4, 0x86]]);
  for (let s = 0; s <= t; s++) {
    const ts = T0 + s;
    const speed = 4000; // mm/s
    if (s % 2 === 0) parts.push(u8(2), u32(ts), u8(hrAt(s)), u32(speed));
    else parts.push(u8(0x80 | (3 << 5) | (ts & 0x1f)), u8(hrAt(s)), u32(speed));
  }
  const data = Buffer.concat(parts);
  const header = Buffer.concat([u8(14), u8(0x20), u16(2134), u32(data.length), Buffer.from('.FIT'), u16(0)]);
  return Buffer.concat([header, data, u16(0)]);
}

export function zip(name, content) {
  const comp = deflateRawSync(content);
  const n = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(content.length, 22); local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
  central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(content.length, 24); central.writeUInt16LE(n.length, 28);
  central.writeUInt32LE(0, 42);
  const cdOffset = 30 + n.length + comp.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(46 + n.length, 12); eocd.writeUInt32LE(cdOffset, 16);
  return Buffer.concat([local, n, comp, central, n, eocd]);
}

// Warm-up 300 s, 3 × (90 s work / 90 s rest), cool-down 120 s. HR: 130 easy, climbs to 170 in work,
// falls 0.5 bpm/s in rest → 30 bpm drop in the 60 s after each rep.
export const SAMPLE_LAPS = [
  { sec: 300, m: 1000, hr: 130, intensity: 2 },
  { sec: 90, m: 375, hr: 165, intensity: 0 }, { sec: 90, m: 150, hr: 140, intensity: 1 },
  { sec: 90, m: 375, hr: 166, intensity: 0 }, { sec: 90, m: 150, hr: 141, intensity: 1 },
  { sec: 90, m: 380, hr: 167, intensity: 5 }, { sec: 90, m: 150, hr: 142, intensity: 1 },
  { sec: 120, m: 400, hr: 125, intensity: 3 },
];
export function sampleHr(s) {
  if (s < 300) return 130;
  const k = s - 300;
  if (k >= 540) return 125;
  const phase = k % 180;
  return phase < 90 ? Math.min(170, 140 + phase) : Math.max(120, 170 - (phase - 90) * 0.5);
}
export const sampleFit = () => buildFit({ laps: SAMPLE_LAPS, hrAt: (s) => Math.round(sampleHr(s)) });

if (import.meta.url === `file://${process.argv[1]}`) {
  let passed = 0;
  const test = (name, fn) => {
    try { fn(); passed++; } catch (e) { console.error(`✗ ${name}\n`, e); process.exit(1); }
  };

  test('zip with one deflated .fit → the FIT bytes; a bare FIT passes through', () => {
    const fit = sampleFit();
    assert.deepEqual(unzipFit(zip('123_ACTIVITY.fit', fit)), fit);
    assert.equal(unzipFit(fit), fit);
    assert.throws(() => unzipFit(Buffer.from('not a file at all')), /not_zip_or_fit/);
  });

  test('decode: session, 8 laps, a record every second (normal and compressed timestamps)', () => {
    const d = decodeFit(sampleFit());
    assert.equal(d.sessions.length, 1);
    assert.equal(d.laps.length, 8);
    assert.equal(d.records.length, 961);
    assert.deepEqual(d.records.slice(0, 4).map((r) => r[253] - T0), [0, 1, 2, 3], 'compressed timestamps continue the sequence');
  });

  test('laps: watch intensity kept (interval → active), pace and offsets', () => {
    const { laps } = analyseFit(sampleFit());
    assert.deepEqual(laps.map((l) => l.intensity), ['warmup', 'active', 'rest', 'active', 'rest', 'active', 'rest', 'cooldown']);
    assert.equal(laps[1].start_offset_sec, 300);
    assert.equal(laps[1].duration_sec, 90);
    assert.equal(laps[1].distance_m, 375);
    assert.equal(laps[1].avg_pace_sec_km, 240);
    assert.equal(laps[1].avg_hr, 165);
    assert.equal(laps[0].hr_drop_60, null, 'only work laps get a recovery figure');
  });

  test('recovery: 30 bpm drop 60 s after each rep; activity value = after the last rep', () => {
    const r = analyseFit(sampleFit());
    assert.deepEqual(r.laps.filter((l) => l.intensity === 'active').map((l) => l.hr_drop_60), [30, 30, 30]);
    assert.equal(r.recovery_hr, 30);
  });

  test('series: one sample about every 10 s with HR and pace', () => {
    const { series } = analyseFit(sampleFit());
    assert.ok(series.length >= 95 && series.length <= 97, `got ${series.length}`);
    assert.deepEqual(series[0], [0, 130, 250]);
    assert.ok(series.every(([t], i) => i === 0 || t - series[i - 1][0] >= 10));
  });

  test('no samples after the last rep → recovery is null, not a guess', () => {
    const laps = SAMPLE_LAPS.slice(0, 2);
    const fit = buildFit({ laps, hrAt: () => 150 });
    const r = analyseFit(fit);
    assert.equal(r.recovery_hr, null);
  });

  console.log(`${passed} fit tests passed`);
}
