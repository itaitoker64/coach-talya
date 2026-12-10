// Shared state across screens.
import * as data from './data.js';
import { loadBundle, TEMPLATE_URL } from './program.js';
import { settings } from './state.js';
import { t } from './i18n.js';

export const ctx = {
  bundle: null,   // active program with phases, workouts, blocks, prescriptions, exercises
  profile: null,
  rerender: () => {},
};

export async function refreshBundle() {
  ctx.bundle = await loadBundle();
  return ctx.bundle;
}

/** Name in the current language when a Hebrew name exists. */
export const nameOf = (row) => (settings.lang === 'he' && row?.name_he ? row.name_he : row?.name || '');

/** The nutrition targets in force on a date (latest effective_from on or before it).
 *  Falls back to the earliest row when every row starts later (program start date in the future), and seeds the
 *  program's provisional targets once when the account has none at all (e.g. program set up before targets existed). */
let seeding = null;
export async function targetsOn(date) {
  const all = await data.list('nutrition_targets', { athlete_id: data.userId() });
  const byDate = (a, b) => (a.effective_from === b.effective_from ? (a.created_at < b.created_at ? 1 : -1) : a.effective_from < b.effective_from ? 1 : -1);
  const inForce = all.filter((r) => r.effective_from <= date).sort(byDate);
  if (inForce.length) return inForce[0];
  if (all.length) return all.sort(byDate).at(-1);
  if (!ctx.bundle?.program) return null;
  seeding ||= (async () => {
    try {
      const tpl = await (await fetch(TEMPLATE_URL)).json();
      const n = tpl.nutrition;
      if (!n) return null;
      return await data.save('nutrition_targets', {
        effective_from: ctx.bundle.program.start_date < date ? ctx.bundle.program.start_date : date,
        calories: n.calories, protein: n.protein, carbs: n.carbs, fat: n.fat,
        water_ml: n.water_ml, status: n.status || 'provisional', notes: n.notes || '',
      });
    } catch { return null; } finally { seeding = null; }
  })();
  return seeding;
}

export const sumMacros = (list) =>
  list.reduce(
    (a, m) => ({
      calories: a.calories + (+m.calories || 0),
      protein: a.protein + (+m.protein || 0),
      carbs: a.carbs + (+m.carbs || 0),
      fat: a.fat + (+m.fat || 0),
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0 },
  );

// Block subtitle: the coach's own name for a block, hidden when it only repeats the kind label.
// English template names are not shown in Hebrew unless the coach wrote Hebrew.
export function blockSubtitle(bl) {
  const name = (bl.name || '').trim();
  if (!name || name === t('blockKinds')[bl.kind]) return '';
  if (settings.lang === 'he' && !/[\u0590-\u05FF]/.test(name)) return '';
  return name;
}
