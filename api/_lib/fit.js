// Garmin activity file → laps, heart-rate samples and recovery HR. Server only (Node).
//
// The Personal API's download-service returns the original FIT file, usually inside a zip. This reads
// only what the app uses: session start, laps (message 19) and records (message 20). Laps keep the
// watch's own intensity, mapped to the names the TCX import already uses ('active', 'rest', 'warmup',
// 'cooldown', 'recovery'), so js/wearables.js treats both sources the same way.

import { inflateRawSync } from 'node:zlib';

const FIT_EPOCH = 631065600; // 1989-12-31T00:00:00Z in Unix seconds
const INTENSITY = { 0: 'active', 1: 'rest', 2: 'warmup', 3: 'cooldown', 4: 'recovery', 5: 'active', 6: 'other' };

/** A zip holding one .fit file, or a bare FIT file → the FIT bytes. */
export function unzipFit(buf) {
  if (buf.length >= 12 && buf.toString('ascii', 8, 12) === '.FIT') return buf;
  if (buf.readUInt32LE(0) !== 0x04034b50) throw new Error('not_zip_or_fit');
  // End of central directory: scan back from the end (comment ≤ 64 KB).
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('zip_no_directory');
  const entries = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < entries; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (!/\.fit$/i.test(name)) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    if (method === 0) return data;
    if (method === 8) return inflateRawSync(data);
    throw new Error(`zip_method_${method}`);
  }
  throw new Error('zip_no_fit');
}

/** Minimal FIT decoder: returns { sessions, laps, records } with the raw field numbers as keys. */
export function decodeFit(fit) {
  const headerSize = fit[0];
  if (fit.toString('ascii', 8, 12) !== '.FIT') throw new Error('not_fit');
  const end = Math.min(fit.length, headerSize + fit.readUInt32LE(4));
  const defs = new Map();
  const out = { sessions: [], laps: [], records: [] };
  let pos = headerSize;
  let lastTs = null;
  const want = { 18: out.sessions, 19: out.laps, 20: out.records };
  while (pos < end) {
    const h = fit[pos++];
    if (h & 0x80) {
      // Compressed timestamp header: data message with a 5-bit time offset.
      const def = defs.get((h >> 5) & 0x03);
      if (!def) throw new Error('fit_undefined_local');
      const offset = h & 0x1f;
      let ts = null;
      if (lastTs != null) {
        ts = (lastTs & ~0x1f) + offset;
        if (offset < (lastTs & 0x1f)) ts += 0x20;
        lastTs = ts;
      }
      const msg = readData(fit, pos, def);
      pos += def.size;
      if (ts != null && msg[253] == null) msg[253] = ts;
      want[def.global]?.push(msg);
      continue;
    }
    const local = h & 0x0f;
    if (h & 0x40) {
      const arch = fit[pos + 1];
      const big = arch === 1;
      const global = big ? fit.readUInt16BE(pos + 2) : fit.readUInt16LE(pos + 2);
      const count = fit[pos + 4];
      pos += 5;
      const fields = [];
      let size = 0;
      for (let i = 0; i < count; i++) {
        fields.push({ num: fit[pos], size: fit[pos + 1], base: fit[pos + 2], at: size });
        size += fit[pos + 1];
        pos += 3;
      }
      if (h & 0x20) {
        const dev = fit[pos++];
        for (let i = 0; i < dev; i++) { size += fit[pos + 1]; pos += 3; }
      }
      defs.set(local, { global, big, fields, size });
    } else {
      const def = defs.get(local);
      if (!def) throw new Error('fit_undefined_local');
      const msg = readData(fit, pos, def);
      pos += def.size;
      if (msg[253] != null) lastTs = msg[253];
      want[def.global]?.push(msg);
    }
  }
  return out;
}

function readData(buf, pos, def) {
  const msg = {};
  for (const f of def.fields) {
    const at = pos + f.at;
    const baseSize = { 0x84: 2, 0x83: 2, 0x8b: 2, 0x86: 4, 0x85: 4, 0x8c: 4 }[f.base] || 1;
    if (f.size !== baseSize || ![1, 2, 4].includes(f.size)) continue; // arrays and strings: not needed
    const signed = f.base === 0x01 || f.base === 0x83 || f.base === 0x85;
    let v;
    if (f.size === 1) v = signed ? buf.readInt8(at) : buf[at];
    else if (f.size === 2) v = signed ? (def.big ? buf.readInt16BE(at) : buf.readInt16LE(at)) : def.big ? buf.readUInt16BE(at) : buf.readUInt16LE(at);
    else v = signed ? (def.big ? buf.readInt32BE(at) : buf.readInt32LE(at)) : def.big ? buf.readUInt32BE(at) : buf.readUInt32LE(at);
    const zType = f.base === 0x0a || f.base === 0x8b || f.base === 0x8c;
    const invalid = zType ? v === 0 : signed ? v === [0, 0x7f, 0x7fff, 0, 0x7fffffff][f.size] : v === [0, 0xff, 0xffff, 0, 0xffffffff][f.size];
    if (!invalid) msg[f.num] = v;
  }
  return msg;
}

const unix = (ts) => (ts == null ? null : (ts + FIT_EPOCH) * 1000);

/**
 * FIT → { laps, recovery_hr, series }.
 * laps: [{ index, start_offset_sec, duration_sec, distance_m, avg_hr, max_hr, avg_pace_sec_km, intensity, hr_drop_60 }]
 * recovery_hr: HR drop in the 60 s after the last work lap — same definition as the TCX import.
 * hr_drop_60: the same drop after each work lap, when the file has samples there.
 * series: [[offset_sec, hr, pace_sec_km|null]] every ~10 s, for the heart-rate chart.
 */
export function analyseFit(fit) {
  const { sessions, laps: rawLaps, records } = decodeFit(fit);
  const t0 = unix(sessions[0]?.[2] ?? rawLaps[0]?.[2] ?? records[0]?.[253]);
  const points = records
    .filter((r) => r[253] != null)
    .map((r) => ({ time: unix(r[253]), hr: r[3] ?? null, speed: (r[73] ?? r[6]) != null ? (r[73] ?? r[6]) / 1000 : null }));
  const laps = rawLaps.map((l, i) => {
    const duration = l[8] != null ? l[8] / 1000 : l[7] != null ? l[7] / 1000 : null;
    const distance = l[9] != null ? l[9] / 100 : null;
    const start = unix(l[2]);
    return {
      index: i + 1,
      start_offset_sec: t0 != null && start != null ? Math.round((start - t0) / 1000) : null,
      elapsed_sec: l[7] != null ? l[7] / 1000 : duration,
      duration_sec: duration != null ? Math.round(duration) : null,
      distance_m: distance != null ? Math.round(distance) : null,
      avg_hr: l[15] ?? null,
      max_hr: l[16] ?? null,
      avg_pace_sec_km: distance && duration ? Math.round((duration / distance) * 1000) : null,
      intensity: INTENSITY[l[23]] ?? null,
      hr_drop_60: null,
    };
  });

  const hrPoints = points.filter((p) => p.hr != null);
  const near = (t) => {
    let best = null;
    for (const q of hrPoints) if (!best || Math.abs(q.time - t) < Math.abs(best.time - t)) best = q;
    return best && Math.abs(best.time - t) <= 5000 ? best : null;
  };
  const dropAfter = (lap) => {
    if (t0 == null || lap.start_offset_sec == null || lap.elapsed_sec == null) return null;
    const endT = t0 + (lap.start_offset_sec + lap.elapsed_sec) * 1000;
    const a = near(endT), b = near(endT + 60000);
    return a && b ? a.hr - b.hr : null;
  };
  const restFlagged = laps.some((l) => l.intensity === 'rest' || l.intensity === 'recovery');
  for (const l of laps) if (restFlagged && l.intensity === 'active') l.hr_drop_60 = dropAfter(l);
  const lastWork = [...laps].reverse().find((l) => l.intensity === 'active');
  const recovery = lastWork ? dropAfter(lastWork) : null;

  const series = [];
  let next = -Infinity;
  for (const p of points) {
    if (t0 == null || p.time < next) continue;
    next = p.time + 10000;
    series.push([Math.round((p.time - t0) / 1000), p.hr, p.speed ? Math.round(1000 / p.speed) : null]);
  }
  for (const l of laps) delete l.elapsed_sec;
  return { laps, recovery_hr: recovery, series };
}
