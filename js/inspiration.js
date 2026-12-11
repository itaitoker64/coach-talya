// Shared inspiration registry (master spec §6): weekly contexts keyed by name, in approved order, chosen by the
// athlete's own program week — (week − 1) % length — so every weekly context changes on the same boundary.
// No program or a week outside the program → null (nothing invented). Home's daily quotes and the Training
// completion lines keep their own approved cadence and are not part of this registry.

export const WEEKLY = {
  nutrition_focus: [
    ['Better awareness. Better choices. Lasting habits.', 'מודעות טובה יותר, בחירות טובות יותר, הרגלים שנשארים.'],
    ["Today's awareness is tomorrow's independence.", 'המודעות של היום היא העצמאות של מחר.'],
    ['Track to understand, not to restrict.', 'תעד כדי להבין, לא כדי להגביל.'],
  ],
  plan_ahead: [
    ['Plan with intention. Live with flexibility.', 'תכנן מתוך מחשבה, התנהל מתוך גמישות.'],
    ["Today's preparation is tomorrow's freedom.", 'ההכנה של היום היא החופש של מחר.'],
    ['Make healthy choices easier, not harder.', 'הפוך את הבחירות הבריאות לפשוטות יותר.'],
    ['Consistency begins before the moment of choice.', 'התמדה מתחילה עוד לפני רגע הבחירה.'],
    ['Build an environment that supports your goals.', 'צור לעצמך סביבה שתומכת במטרות שלך.'],
    ['Small preparations. Sustainable habits.', 'צעדים קטנים של הכנה, הרגלים שנשארים לאורך זמן.'],
  ],
};

/** The line [en, he] of a weekly context for a program week, or null. */
export function weeklyLine(context, week) {
  const list = WEEKLY[context];
  const w = Number(week);
  if (!list || !Number.isInteger(w) || w < 1) return null;
  return list[(w - 1) % list.length];
}

/** The program week of a local date, only inside the program (1…weeks); otherwise null. */
export function programWeek(program, iso) {
  if (!program?.start_date || !iso) return null;
  const days = Math.round((new Date(iso + 'T12:00:00') - new Date(program.start_date + 'T12:00:00')) / 86400000);
  const w = Math.floor(days / 7) + 1; // same rule as weekOf() in program.js (kept here so this module has no app imports)
  return w >= 1 && w <= (program.weeks || 12) ? w : null;
}
