# Coach Talya — notes for Claude

Plain HTML/CSS/JS, ES modules, no build step, no dependencies. Deployed on Vercel as static files + `api/ai.js`.

- The app **follows the user's plan**; AI only reads plans and photos. Don't add AI plan adaptation unless asked.
- Every user-facing string goes in `js/i18n.js` in **both** `en` and `he`. Hebrew is RTL: use logical CSS
  properties (`inset-inline`, `padding-inline-start`), and wrap numbers that mix with text (`810 / 2000`, `-1.5%`)
  in `dir="ltr"`.
- Data lives only in IndexedDB on the phone (`js/db.js`). If a stored shape changes, keep old records readable and
  keep `exportBackup`/`importBackup` in step.
- When adding a file the app loads, add it to `SHELL` in `sw.js` and bump `CACHE`.
- Verify with `node tests/e2e.cjs` (AI stubbed) and `node --check` on changed JS. Look at the screenshots in
  `tests/shots/` in both languages before claiming a UI change works. The real Gemini replies have not been seen
  from this environment — say so rather than claiming the AI output is verified.
