// Small settings kept in localStorage: language, profile, AI passcode.
const KEY = 'coach-talya.settings';

const defaults = () => ({
  lang: (navigator.language || '').toLowerCase().startsWith('he') ? 'he' : 'en',
  passcode: '',
  profile: { sex: '', age: 0, height: 0 },
});

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    const d = defaults();
    return { ...d, ...saved, profile: { ...d.profile, ...(saved.profile || {}) } };
  } catch {
    return defaults();
  }
}

export const settings = load();

export function saveSettings(patch) {
  Object.assign(settings, patch);
  localStorage.setItem(KEY, JSON.stringify(settings));
}

/** Local calendar date as YYYY-MM-DD. */
export function isoDate(d = new Date()) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}

export const weekdayOf = (iso) => new Date(iso + 'T12:00:00').getDay();

export function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return isoDate(d);
}
