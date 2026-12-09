// Shared state across screens.
import * as data from './data.js';
import { loadBundle } from './program.js';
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

/** The nutrition targets in force on a date (latest effective_from on or before it). */
export async function targetsOn(date) {
  const rows = await data.list('nutrition_targets', { athlete_id: data.userId(), effective_from: { lte: date } }, '-effective_from');
  if (rows.length) return rows.sort((a, b) => (a.effective_from === b.effective_from ? (a.created_at < b.created_at ? 1 : -1) : 0))[0];
  return null;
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
