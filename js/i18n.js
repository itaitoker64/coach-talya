import { settings, saveSettings } from './state.js';

const en = {
  appName: 'Coach Talya',
  authTagline: 'Training, nutrition and progress — your program, in one place.',
  navToday: 'Today', navTraining: 'Training', navNutrition: 'Nutrition', navProgress: 'Progress', navProfile: 'Profile',
  weekdays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],

  // common
  save: 'Save', saving: 'Saving…', saved: 'Saved', cancel: 'Cancel', delete: 'Delete', edit: 'Edit', add: 'Add', undo: 'Undo',
  confirmDelete: 'Delete this?', notes: 'Notes', search: 'Search', details: 'Details', next: 'Next',
  kg: 'kg', g: 'g', cm: 'cm', liters: 'L',
  calories: 'Calories', kcal: 'kcal', protein: 'Protein', carbs: 'Carbs', fat: 'Fat',
  proteinShort: 'P', carbsShort: 'C', fatShort: 'F',
  left: (n) => `${n} to go`,
  aboveTarget: (n) => `${n} above target`,
  status: { approved: 'Approved', provisional: 'Provisional', missing: 'Awaiting coach' },
  statusLabel: 'Status',
  aiEstimate: 'AI estimate',

  // today
  greeting: (name) => (name ? `Hi, ${name}` : 'Today'),
  weekN: (w, n) => `Week ${w} of ${n}`,
  weekShort: (w) => `Week ${w}`,
  programStartsOn: (d) => `Program starts ${d}`,
  programFinished: 'Program completed',
  todayWorkout: "Today's training",
  noWorkoutToday: 'Nothing scheduled today.',
  nutrition: 'Nutrition',
  quickActions: 'Quick actions',
  logMeal: 'Log meal', viewWeek: "This week's schedule", recordWeight: 'Record weight', addWater: 'Add water',
  weighedToday: (w) => `Weighed today: ${w} kg`,
  weightKg: 'Weight (kg)',
  startWorkout: 'Start', continueWorkout: 'Continue', move: 'Move', moveTo: 'Move to', moved: 'Moved', skip: 'Skip',
  movedFrom: (d) => `moved from ${d}`,
  sessionStatus: { planned: 'Planned', in_progress: 'In progress', completed: 'Done', skipped: 'Skipped' },
  kind: { strength: 'Strength', hybrid: 'Hybrid', run_intervals: 'Intervals run', run_easy: 'Easy run', recovery: 'Recovery' },

  // training
  prevWeek: 'Previous week', nextWeek: 'Next week',
  restOrFree: 'Rest',
  phases: 'Phases', weeksRange: (a, b) => `weeks ${a}–${b}`, coachNotes: 'Coach notes', focusLines: 'Focus (one per line)',
  weeklyWorkouts: 'Weekly workouts', unscheduled: 'Not scheduled', exerciseLibrary: 'Exercise library',
  nameEn: 'Name (English)', nameHe: 'Name (Hebrew)', days: 'Days',
  runPlan: 'Run plan', warmupMin: 'Warm-up (min)', cooldownMin: 'Cooldown (min)', intervals: 'Intervals', workSec: 'Work (sec)',
  recoverySec: 'Recovery (sec)', targetPace: 'Target pace', mainMin: 'Continuous run (min)', targetMainMin: 'Build toward (min)',
  targetsProvisionalNote: 'Provisional coaching targets, not fixed physiological requirements.',
  blockKinds: { prep: 'Movement preparation', warmup: 'Warm-up', main: 'Main training', cooldown: 'Cooldown / mobility' },
  blockEmpty: 'No exercises yet.', addExercise: 'Add exercise', addBlock: 'Add block',
  setsLabel: 'Sets', repsLabel: 'Reps', restSec: 'Rest (s)', tempo: 'Tempo', method: 'Method', supersetGroup: 'Superset',
  methods: {
    straight: 'Straight sets', superset: 'Superset', pyramid: 'Ascending pyramid', top_backoff: 'Top set + back-off',
    explosive: 'Explosive', time_interval: 'Time intervals', distance_interval: 'Distance intervals', mobility: 'Mobility',
  },
  newExercise: 'New exercise', equipment: 'Equipment', primaryMuscles: 'Primary muscles (comma separated)',
  secondaryMuscles: 'Secondary muscles', movementPattern: 'Movement pattern', plane: 'Plane of motion', objective: 'Training objective',
  mediaUrl: 'Demo image or video URL', alternatives: 'Alternatives (exercise names, comma separated)',
  countsForVolume: 'Counts toward hypertrophy volume',

  // session
  workoutNotes: 'Workout notes', sessionRpe: 'Session RPE (1–10)', completeWorkout: 'Complete workout', workoutSaved: 'Workout saved',
  completedAt: (time) => `Completed at ${time}`, reopen: 'Reopen',
  recoveryPending: 'The recovery session content will come from the coach. Mark it done when you have done your recovery work.',
  prescriptionPending: 'Prescription coming from the coach — log what you do.',
  blockPending: 'Content coming from the coach.',
  lastTime: 'Last time', repsShort: 'reps', rest: 'Rest', warmupToggle: 'Tap to mark as warm-up set', addSet: 'Add set',
  swapExercise: 'Swap exercise', chooseExercise: 'Choose exercise', swappedFrom: (n) => `instead of ${n}`, planned: 'planned', demo: 'Demo',
  warmupN: (m) => `${m} min warm-up`, recoveryN: (s) => `${s} recovery`, easyRunN: (m) => `${m} min easy`, cooldownN: (m) => `${m} min cooldown`,
  totalTime: 'Total', progressTo: (m) => `building toward ${m} min`,
  segKinds: { warmup: 'Warm-up', work: 'Interval', recovery: 'Recovery', main: 'Easy run', cooldown: 'Cooldown' },
  start: 'Start', pause: 'Pause', resume: 'Resume', nextSeg: 'Next', reset: 'Reset', runDone: 'Done — great work',
  timerHint: 'Beeps and vibrates at every change. Keep the screen on.',
  runLog: 'Run log', pace: 'Pace', distanceM: 'm', avgHr: 'Avg HR', durationMin: 'Duration (min)', distanceKm: 'Distance (km)',
  avgPace: 'Avg pace', sourceManual: 'Entered manually. Garmin import comes later.', intervalConsistency: 'Interval pace',
  spread: 'Fastest to slowest',

  // nutrition
  dailyTargets: 'Daily targets', undoLastWater: 'Undo last water',
  targetLabels: { calories: 'kcal', protein: 'Protein g', carbs: 'Carbs g', fat: 'Fat g', water_ml: 'Water ml' },
  slots: { breakfast: 'Breakfast', lunch: 'Lunch', preworkout: 'Pre-workout', dinner: 'Dinner', snack: 'Snacks' },
  slot: 'Meal', nothingLogged: 'Nothing logged.',
  takePhoto: 'Take or choose a photo', hintLabel: 'Anything the photo does not show? (optional)',
  hintPlaceholder: 'e.g. cooked in a spoon of olive oil', analyze: 'Analyze', analyzing: 'Analyzing…', manual: 'Enter manually',
  mealName: 'Meal name', food: 'Food', addRow: 'Add item', total: 'Total',
  aiEstimateNote: 'AI estimate — check the amounts and edit anything before saving.',

  // progress
  adherence: 'Training adherence', workoutsDone: 'workouts', bodyWeight: 'Body weight', weekAvg: (w) => `week avg ${w}`,
  needTwoPoints: 'The chart appears from the second entry.',
  weightNote: 'Weekly averages smooth out day-to-day water changes; single weigh-ins are not a trend.',
  waist: 'Waist', waistCm: 'Waist (cm)', strength: 'Strength', bestE1rm: 'Best estimated 1RM (kg)', bestReps: 'Best set (reps)',
  strengthEmpty: 'Log working sets to see progression.',
  e1rmNote: 'Estimated 1RM from sets of up to 12 reps (Epley). Warm-up sets are not counted.',
  run3k: '3 km run', run3kNote: 'Enter a 3 km time (mm:ss).',
  progressPhotos: 'Progress photos', checkinHint: 'Same place, same light, fitted clothes. Front and side.',
  front: 'Front', side: 'Side', analyzePhotos: 'Analyze photos', needBothPhotos: 'Add a front and a side photo.',
  aiBodyNote: 'AI visual estimate, usually within ±3–5 points. Use it for the trend, not the exact number.',
  bodyFat: 'Body fat', range: 'range', muscularity: 'Muscle', confidence: 'Confidence',
  conf: { high: 'high', medium: 'medium', low: 'low' }, leanMass: 'Lean mass', changes: 'Changes since last time', compare: 'Before / after',

  // profile
  athleteProfile: 'Athlete profile', displayName: 'Name', sex: 'Sex', male: 'Male', female: 'Female', birthDate: 'Date of birth',
  heightCm: 'Height (cm)', language: 'Language', program: 'Program', programStart: 'Program start date',
  programStartHint: 'Week 1 starts on this date. The weekly schedule starts on Sunday.',
  aiPasscode: 'AI passcode', aiPasscodeHint: 'Only needed if APP_PASSCODE is set on the server.',
  yourData: 'Your data', exportHint: 'Download everything you have logged as a file.', exportData: 'Export data',
  account: 'Account', signOut: 'Sign out', newPassword: 'New password',
  localMode: 'Local mode: data is stored in this browser only (no account).',
  welcomeTitle: "Let's set up your program",
  welcomeText: 'A few details, then the 12-week program loads with your weekly schedule.',
  startProgram: 'Start the program',

  // auth
  email: 'Email', password: 'Password', signIn: 'Sign in', createAccount: 'Create account',
  noAccount: 'New here? Create an account', haveAccount: 'Already have an account? Sign in',
  forgotPassword: 'Forgot password?', checkEmail: 'Check your email for the link.', enterEmailFirst: 'Enter your email first.',

  // errors
  errUnusableMeal: "Couldn't see food in this photo. Try again from above, in good light.",
  errUnusableBody: "Couldn't see the body clearly. Front and side, good light, fitted clothes.",
  errPasscode: 'The AI passcode is missing or wrong. Set it in Profile.',
  errNetwork: 'No connection. Check the internet and try again.',
  errServer: 'The AI service failed',
};

const he = {
  appName: 'קואץ׳ טליה',
  authTagline: 'אימון, תזונה והתקדמות — התוכנית שלך, במקום אחד.',
  navToday: 'היום', navTraining: 'אימון', navNutrition: 'תזונה', navProgress: 'התקדמות', navProfile: 'פרופיל',
  weekdays: ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'],

  save: 'שמירה', saving: 'שומר…', saved: 'נשמר', cancel: 'ביטול', delete: 'מחיקה', edit: 'עריכה', add: 'הוספה', undo: 'ביטול',
  confirmDelete: 'למחוק?', notes: 'הערות', search: 'חיפוש', details: 'פירוט', next: 'הבא',
  kg: 'ק״ג', g: 'ג׳', cm: 'ס״מ', liters: 'ליטר',
  calories: 'קלוריות', kcal: 'קק״ל', protein: 'חלבון', carbs: 'פחמימות', fat: 'שומן',
  proteinShort: 'ח', carbsShort: 'פ', fatShort: 'ש',
  left: (n) => `עוד ${n}`,
  aboveTarget: (n) => `${n} מעל היעד`,
  status: { approved: 'מאושר', provisional: 'זמני', missing: 'ממתין למאמנת' },
  statusLabel: 'סטטוס',
  aiEstimate: 'הערכת AI',

  greeting: (name) => (name ? `היי, ${name}` : 'היום'),
  weekN: (w, n) => `שבוע ${w} מתוך ${n}`,
  weekShort: (w) => `שבוע ${w}`,
  programStartsOn: (d) => `התוכנית מתחילה ב-${d}`,
  programFinished: 'התוכנית הושלמה',
  todayWorkout: 'האימון של היום',
  noWorkoutToday: 'אין אימון מתוכנן היום.',
  nutrition: 'תזונה',
  quickActions: 'פעולות מהירות',
  logMeal: 'רישום ארוחה', viewWeek: 'לוח השבוע', recordWeight: 'רישום משקל', addWater: 'הוספת מים',
  weighedToday: (w) => `נשקלת היום: ${w} ק״ג`,
  weightKg: 'משקל (ק״ג)',
  startWorkout: 'התחלה', continueWorkout: 'המשך', move: 'הזזה', moveTo: 'להזיז ל־', moved: 'הוזז', skip: 'דילוג',
  movedFrom: (d) => `הוזז מ-${d}`,
  sessionStatus: { planned: 'מתוכנן', in_progress: 'בביצוע', completed: 'בוצע', skipped: 'דולג' },
  kind: { strength: 'כוח', hybrid: 'היברידי', run_intervals: 'ריצת אינטרוולים', run_easy: 'ריצה קלה', recovery: 'התאוששות' },

  prevWeek: 'השבוע הקודם', nextWeek: 'השבוע הבא',
  restOrFree: 'מנוחה',
  phases: 'שלבים', weeksRange: (a, b) => `שבועות ${a}–${b}`, coachNotes: 'הערות המאמנת', focusLines: 'דגשים (שורה לכל דגש)',
  weeklyWorkouts: 'האימונים השבועיים', unscheduled: 'לא משובץ', exerciseLibrary: 'ספריית תרגילים',
  nameEn: 'שם (אנגלית)', nameHe: 'שם (עברית)', days: 'ימים',
  runPlan: 'תוכנית הריצה', warmupMin: 'חימום (דק׳)', cooldownMin: 'שחרור (דק׳)', intervals: 'אינטרוולים', workSec: 'מאמץ (שנ׳)',
  recoverySec: 'התאוששות (שנ׳)', targetPace: 'קצב יעד', mainMin: 'ריצה רציפה (דק׳)', targetMainMin: 'יעד הדרגתי (דק׳)',
  targetsProvisionalNote: 'יעדי אימון זמניים, לא דרישה פיזיולוגית קבועה.',
  blockKinds: { prep: 'הכנה לתנועה', warmup: 'חימום', main: 'אימון עיקרי', cooldown: 'שחרור / מוביליטי' },
  blockEmpty: 'עדיין אין תרגילים.', addExercise: 'הוספת תרגיל', addBlock: 'הוספת בלוק',
  setsLabel: 'סטים', repsLabel: 'חזרות', restSec: 'מנוחה (שנ׳)', tempo: 'טמפו', method: 'שיטה', supersetGroup: 'סופרסט',
  methods: {
    straight: 'סטים רגילים', superset: 'סופרסט', pyramid: 'פירמידה עולה', top_backoff: 'סט עליון + באק-אוף',
    explosive: 'מתפרץ', time_interval: 'אינטרוולי זמן', distance_interval: 'אינטרוולי מרחק', mobility: 'מוביליטי',
  },
  newExercise: 'תרגיל חדש', equipment: 'ציוד', primaryMuscles: 'שרירים עיקריים (מופרדים בפסיק)',
  secondaryMuscles: 'שרירים משניים', movementPattern: 'דפוס תנועה', plane: 'מישור תנועה', objective: 'מטרת התרגיל',
  mediaUrl: 'קישור לתמונה או וידאו הדגמה', alternatives: 'חלופות (שמות תרגילים, מופרדים בפסיק)',
  countsForVolume: 'נספר בנפח ההיפרטרופיה',

  workoutNotes: 'הערות לאימון', sessionRpe: 'RPE לאימון (1–10)', completeWorkout: 'סיום האימון', workoutSaved: 'האימון נשמר',
  completedAt: (time) => `הושלם ב-${time}`, reopen: 'פתיחה מחדש',
  recoveryPending: 'התוכן של אימון ההתאוששות יגיע מהמאמנת. סמנו כבוצע אחרי שעשיתם את ההתאוששות.',
  prescriptionPending: 'המרשם יגיע מהמאמנת — רשמו את מה שעשיתם.',
  blockPending: 'התוכן יגיע מהמאמנת.',
  lastTime: 'בפעם הקודמת', repsShort: 'חזרות', rest: 'מנוחה', warmupToggle: 'הקישו כדי לסמן סט חימום', addSet: 'הוספת סט',
  swapExercise: 'החלפת תרגיל', chooseExercise: 'בחירת תרגיל', swappedFrom: (n) => `במקום ${n}`, planned: 'מתוכנן', demo: 'הדגמה',
  warmupN: (m) => `${m} דק׳ חימום`, recoveryN: (s) => `${s} התאוששות`, easyRunN: (m) => `${m} דק׳ קלות`, cooldownN: (m) => `${m} דק׳ שחרור`,
  totalTime: 'סה״כ', progressTo: (m) => `בדרך ל-${m} דק׳`,
  segKinds: { warmup: 'חימום', work: 'אינטרוול', recovery: 'התאוששות', main: 'ריצה קלה', cooldown: 'שחרור' },
  start: 'התחלה', pause: 'השהיה', resume: 'המשך', nextSeg: 'הבא', reset: 'איפוס', runDone: 'סיימת — עבודה מצוינת',
  timerHint: 'צפצוף ורטט בכל מעבר. השאירו את המסך דולק.',
  runLog: 'יומן הריצה', pace: 'קצב', distanceM: 'מ׳', avgHr: 'דופק ממוצע', durationMin: 'משך (דק׳)', distanceKm: 'מרחק (ק״מ)',
  avgPace: 'קצב ממוצע', sourceManual: 'הוזן ידנית. ייבוא מ-Garmin יגיע בהמשך.', intervalConsistency: 'קצב האינטרוולים',
  spread: 'מהמהיר לאיטי',

  dailyTargets: 'יעדים יומיים', undoLastWater: 'ביטול המים האחרונים',
  targetLabels: { calories: 'קק״ל', protein: 'חלבון ג׳', carbs: 'פחמימות ג׳', fat: 'שומן ג׳', water_ml: 'מים מ״ל' },
  slots: { breakfast: 'בוקר', lunch: 'צהריים', preworkout: 'לפני אימון', dinner: 'ערב', snack: 'נשנושים' },
  slot: 'ארוחה', nothingLogged: 'לא נרשם כלום.',
  takePhoto: 'צלמו או בחרו תמונה', hintLabel: 'משהו שלא רואים בתמונה? (לא חובה)',
  hintPlaceholder: 'למשל: מטוגן בכף שמן זית', analyze: 'ניתוח', analyzing: 'מנתח…', manual: 'הזנה ידנית',
  mealName: 'שם הארוחה', food: 'מזון', addRow: 'הוספת פריט', total: 'סה״כ',
  aiEstimateNote: 'הערכת AI — בדקו את הכמויות ותקנו לפני השמירה.',

  adherence: 'עמידה בתוכנית', workoutsDone: 'אימונים', bodyWeight: 'משקל גוף', weekAvg: (w) => `ממוצע שבועי ${w}`,
  needTwoPoints: 'הגרף יופיע מהרישום השני.',
  weightNote: 'ממוצע שבועי מחליק שינויי מים יומיים; שקילה בודדת היא לא מגמה.',
  waist: 'היקף מותניים', waistCm: 'מותניים (ס״מ)', strength: 'כוח', bestE1rm: 'שיא 1RM משוער (ק״ג)', bestReps: 'הסט הטוב (חזרות)',
  strengthEmpty: 'רשמו סטי עבודה כדי לראות התקדמות.',
  e1rmNote: '1RM משוער מסטים של עד 12 חזרות (נוסחת Epley). סטי חימום לא נספרים.',
  run3k: 'ריצת 3 ק״מ', run3kNote: 'הזינו זמן ל-3 ק״מ (דק:שנ).',
  progressPhotos: 'תמונות התקדמות', checkinHint: 'אותו מקום, אותה תאורה, בגדים צמודים. מקדימה ומהצד.',
  front: 'מקדימה', side: 'מהצד', analyzePhotos: 'ניתוח התמונות', needBothPhotos: 'הוסיפו תמונה מקדימה ותמונה מהצד.',
  aiBodyNote: 'הערכה ויזואלית של AI, בדרך כלל בטווח ±3–5 נקודות. כדאי להסתכל על המגמה ולא על המספר המדויק.',
  bodyFat: 'אחוז שומן', range: 'טווח', muscularity: 'שריריות', confidence: 'ודאות',
  conf: { high: 'גבוהה', medium: 'בינונית', low: 'נמוכה' }, leanMass: 'מסה רזה', changes: 'שינויים מהפעם הקודמת', compare: 'לפני / אחרי',

  athleteProfile: 'פרופיל ספורטאי', displayName: 'שם', sex: 'מין', male: 'זכר', female: 'נקבה', birthDate: 'תאריך לידה',
  heightCm: 'גובה (ס״מ)', language: 'שפה', program: 'תוכנית', programStart: 'תאריך תחילת התוכנית',
  programStartHint: 'שבוע 1 מתחיל בתאריך הזה. הלו״ז השבועי מתחיל ביום ראשון.',
  aiPasscode: 'קוד גישה ל-AI', aiPasscodeHint: 'נדרש רק אם הוגדר APP_PASSCODE בשרת.',
  yourData: 'הנתונים שלך', exportHint: 'הורדת כל מה שרשמת כקובץ.', exportData: 'ייצוא נתונים',
  account: 'חשבון', signOut: 'התנתקות', newPassword: 'סיסמה חדשה',
  localMode: 'מצב מקומי: הנתונים נשמרים רק בדפדפן הזה (בלי חשבון).',
  welcomeTitle: 'בואו נגדיר את התוכנית',
  welcomeText: 'כמה פרטים, ואז תוכנית 12 השבועות נטענת עם הלו״ז השבועי שלך.',
  startProgram: 'התחלת התוכנית',

  email: 'אימייל', password: 'סיסמה', signIn: 'כניסה', createAccount: 'יצירת חשבון',
  noAccount: 'חדש כאן? יצירת חשבון', haveAccount: 'כבר יש חשבון? כניסה',
  forgotPassword: 'שכחת סיסמה?', checkEmail: 'בדקו את האימייל — שלחנו קישור.', enterEmailFirst: 'הזינו קודם אימייל.',

  errUnusableMeal: 'לא זיהיתי אוכל בתמונה. נסו שוב מלמעלה ובתאורה טובה.',
  errUnusableBody: 'לא הצלחתי לראות את הגוף בבירור. מקדימה ומהצד, תאורה טובה, בגדים צמודים.',
  errPasscode: 'קוד הגישה ל-AI חסר או שגוי. אפשר להגדיר אותו בפרופיל.',
  errNetwork: 'אין חיבור. בדקו את האינטרנט ונסו שוב.',
  errServer: 'שירות ה-AI נכשל',
};

const dicts = { en, he };

export function t(key, ...args) {
  const v = dicts[settings.lang]?.[key] ?? en[key] ?? key;
  return typeof v === 'function' ? v(...args) : v;
}

/** For tests: every key present in both languages. */
export const missingKeys = () => [
  ...Object.keys(en).filter((k) => !(k in he)).map((k) => 'he:' + k),
  ...Object.keys(he).filter((k) => !(k in en)).map((k) => 'en:' + k),
];

export function applyLang() {
  document.documentElement.lang = settings.lang;
  document.documentElement.dir = settings.lang === 'he' ? 'rtl' : 'ltr';
  document.title = t('appName');
}

export function setLang(lang) {
  saveSettings({ lang });
  applyLang();
}

export function fmtDate(iso, opts = { weekday: 'long', day: 'numeric', month: 'long' }) {
  return new Date(iso + 'T12:00:00').toLocaleDateString(settings.lang === 'he' ? 'he-IL' : 'en-GB', opts);
}
