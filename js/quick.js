// Actions from the home-screen "quick" widget (Android and iPhone): a tap opens the app at #quick-<action>.
// The hash is replaced before anything is saved, so a reload, a redraw or the app coming back never repeats it.
import * as data from './data.js';
import { isoDate } from './state.js';
import { t } from './i18n.js';
import { toast } from './ui.js';

export const QUICK = /^quick-(water-(?:250|500)|meal|scan)$/;

/** Where an action lands, and what it saves (water only). Pure: tested in tests/unit.mjs. */
export function quickPlan(action) {
  if (action.startsWith('water-')) return { hash: '#today', water: +action.slice(6) };
  return { hash: action === 'scan' ? '#nutrition?add=1&way=scan' : '#nutrition?add=1', water: 0 };
}

export async function runQuick(action, { allowed }) {
  const plan = quickPlan(action);
  history.replaceState(null, '', allowed ? plan.hash : '#today');
  if (!allowed || !plan.water) return;
  await data.save('hydration_logs', { date: isoDate(), ml: plan.water });
  toast(t('widgetWaterAdded', plan.water));
}

/**
 * A photo the Android app already took with its own camera (home-screen Scan: a page cannot open the camera without a
 * tap). Taken once — the app forgets it after handing it over. Null in a browser or when there is none.
 */
export function takeNativePhoto() {
  try {
    const b64 = window.CoachTalyaNative?.takePhoto?.();
    if (!b64) return null;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], 'scan.jpg', { type: 'image/jpeg' });
  } catch { return null; }
}
