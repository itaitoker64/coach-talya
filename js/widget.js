// Home-screen widget (Android app only). The Android wrapper exposes window.CoachTalyaWidget; in a browser it does not
// exist and nothing happens. Today hands over what it already shows — the widget never reads the database itself and
// never shows a number the app did not. Text is prepared here, in the athlete's language.
import { t } from './i18n.js';
import { itemStatus } from './program.js';

const n0 = (x) => Math.round(Number(x) || 0).toLocaleString('en-US');
const pct = (a, b) => (b > 0 ? Math.max(0, Math.min(100, Math.round(((Number(a) || 0) / b) * 100))) : 0);

/** The summary for the widget, or null when there is nothing to send. Pure: tested in tests/unit.mjs. */
export function widgetSummary({ date, lang, todays, eaten, targets, ml, waterTarget }) {
  const workouts = (todays || []).map((i) => {
    const name = i.template ? (i.template.kind === 'recovery' ? t('recoveryDay') : i.template.name) : i.session?.workout_name || '';
    const st = itemStatus(i);
    return st === 'planned' ? name : `${name} · ${t('sessionStatus')[st]}`;
  });
  const kcalT = Number(targets?.calories) || 0, protT = Number(targets?.protein) || 0, waterT = Number(waterTarget) || 0;
  const line = (val, target, unit) => `${n0(val)}${target ? ` / ${n0(target)}` : ''} ${unit}`;
  return {
    v: 1, date, lang, dir: lang === 'he' ? 'rtl' : 'ltr',
    title: t('todayWorkout'),
    workout: workouts.length ? workouts.join('\n') : t('noWorkoutToday'),
    kcalLabel: t('calories'), kcal: line(eaten?.calories, kcalT, t('kcal')), kcalPct: pct(eaten?.calories, kcalT),
    proteinLabel: t('protein'), protein: line(eaten?.protein, protT, t('g')), proteinPct: pct(eaten?.protein, protT),
    waterLabel: t('water'), water: `${((Number(ml) || 0) / 1000).toFixed(1)}${waterT ? ` / ${(waterT / 1000).toFixed(1)}` : ''} ${t('liters')}`, waterPct: pct(ml, waterT),
    stale: t('widgetStale'),
    // Labels for the quick widget's buttons, in the app's language.
    quickMeal: t('quickMeal'), quickScan: t('quickScan'), ml: t('ml'),
  };
}

/** Sends the summary to the Android widget, if this page runs inside the Android app. Never throws. */
export function pushWidget(input) {
  try {
    const bridge = typeof window !== 'undefined' && window.CoachTalyaWidget;
    if (!bridge || typeof bridge.update !== 'function') return false;
    bridge.update(JSON.stringify(widgetSummary(input)));
    return true;
  } catch { return false; }
}
