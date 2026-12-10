// Coaching content from data/*.json (maintained in the shared repository — see data/README.md).
// Guides, ingredients and supplement protocols are read straight from the files. Recipes are copied
// into the athlete's own library so they can be edited, favourited and logged; see syncRecipes().
import * as data from './data.js';
import { ctx } from './ctx.js';
import { settings } from './state.js';

const cache = new Map();
async function load(file) {
  if (!cache.has(file)) {
    cache.set(file, fetch(`/data/${file}`, { cache: 'no-cache' }).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${file}`);
      return r.json();
    }).catch((e) => {
      cache.delete(file);
      throw e;
    }));
  }
  return cache.get(file);
}

export const loadGuides = () => load('nutrition-guides.json');
export const loadSupplementContent = () => load('supplements.json');
export const loadAssessments = () => load('assessments.json');
export const loadChallenges = () => load('challenges.json');
export const loadCheckin = () => load('checkin.json');
export const loadAnalytics = () => load('analytics.json');

/** Ingredient reference as a Map by key, plus the aisle names. */
export async function loadIngredients() {
  const doc = await load('ingredients.json');
  return { db: new Map(doc.ingredients.map((i) => [i.key, i])), aisles: doc.aisles };
}

/** Reference-photo attributions from recipes.json, as a Map from image URL to { author, source, license, label }. */
export async function loadImageCredits() {
  const doc = await load('recipes.json');
  return new Map(doc.recipes.filter((r) => r.image && r.image_credit).map((r) => [r.image, r.image_credit]));
}

/** Bilingual text from content: { en, he } or a plain string. */
export const tx = (v) => (v == null ? '' : typeof v === 'string' ? v : v[settings.lang] || v.en || '');

/** Picks the Hebrew field when present: lx(recipe, 'name') → name_he or name. */
export const lx = (row, field) => (settings.lang === 'he' && row?.[`${field}_he`]?.length ? row[`${field}_he`] : row?.[field] ?? '');

const RECIPE_FIELDS = ['category', 'name', 'name_he', 'description', 'description_he', 'status', 'nutrition_status', 'image',
  'servings', 'prep_min', 'cook_min', 'meal_prep', 'fridge_days', 'freezer_ok', 'freezer_months', 'storage', 'storage_he',
  'freezing', 'freezing_he', 'ingredients', 'steps', 'steps_he', 'per_serving', 'tags', 'notes'];

const fromContent = (r, version) => {
  const row = { template_key: r.key, content_version: version, edited: false };
  for (const f of RECIPE_FIELDS) row[f] = r[f] ?? (Array.isArray(r[f]) ? [] : null);
  row.ingredients ||= [];
  row.steps ||= [];
  row.steps_he ||= [];
  row.per_serving ||= {};
  row.tags ||= [];
  for (const f of ['name_he', 'description', 'description_he', 'image', 'storage', 'storage_he', 'freezing', 'freezing_he', 'notes']) row[f] ||= '';
  return row;
};

/**
 * Brings the athlete's recipe library up to the content file's version: adds new recipes, updates the
 * ones the athlete has not edited, leaves edited ones alone, deletes nothing. Runs only when the
 * file's version differs from the one last synced (kept in the profile settings).
 */
export async function syncRecipes() {
  const doc = await load('recipes.json');
  const synced = ctx.profile?.settings?.content?.recipes;
  if (synced === doc.version) return false;
  const uid = data.userId();
  const mine = await data.list('recipes', { athlete_id: uid });
  const byKey = new Map(mine.filter((r) => r.template_key).map((r) => [r.template_key, r]));
  const rows = [];
  for (const r of doc.recipes) {
    const cur = byKey.get(r.key);
    if (!cur) rows.push({ ...fromContent(r, doc.version), favorite: false, archived: false });
    else if (!cur.edited) rows.push({ ...cur, ...fromContent(r, doc.version) });
  }
  await data.save('recipes', rows);
  const st = ctx.profile.settings || {};
  ctx.profile = await data.save('profiles', { ...ctx.profile, settings: { ...st, content: { ...(st.content || {}), recipes: doc.version } } });
  return true;
}

/** Saves one key of the profile's settings (checklists, bottle sizes, favourites…). */
export async function saveProfileSetting(key, value) {
  const st = ctx.profile.settings || {};
  ctx.profile = await data.save('profiles', { ...ctx.profile, settings: { ...st, [key]: value } });
}
