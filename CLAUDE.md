# Coach Talya — notes for Claude

Plain HTML/CSS/JS, ES modules, no build step. Static files + `api/ai.js` on Vercel; data in Supabase.
Built from the "HYBRID PERFORMANCE APP" spec in four phases; Phase 1 (athlete side) is what exists.

- **Spec rules that bind every change:** no program content hard-coded in screens (it comes from the tables, seeded
  from `data/program-hybrid-12wk.json`); keep `approved` / `provisional` / `missing` status visible; never invent
  prescriptions or nutrition values; AI estimates are labelled and editable; no red or guilt indicators for food;
  warm-up sets don't count toward volume; no HR zones from age formulas; planned and actual stay separate
  (`original_date` vs `scheduled_date`); wearable data separate from manual (`measurements.source`); no demo users.
- **Data** goes through `js/data.js` only (`list/get/save/remove`, photos). Two backends: Supabase when
  `js/config.js` has a key, IndexedDB ("local mode") otherwise — the tests use local mode, so both must keep working.
- **Schema** changes: new migration file in `supabase/migrations/`, idempotent, with RLS via `public.can_access()`.
  The user pastes it into the SQL Editor. Test it on a local Postgres with the auth stub before handing it over.
- Every user-facing string goes in `js/i18n.js` in **both** `en` and `he`. Hebrew is RTL: logical CSS properties,
  and wrap numbers that mix with text in `<bdi dir="ltr">` (`ltr()` in `ui.js`).
- When adding a file the app loads, add it to `SHELL` in `sw.js` and bump `CACHE`.
- Verify with `node tests/e2e.cjs` and `node --check` on changed JS. Look at the screenshots in both languages
  before claiming a UI change works. Real Gemini and real Supabase have not been exercised from this environment —
  say so rather than claiming them verified.
