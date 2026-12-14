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
