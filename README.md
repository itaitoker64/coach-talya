# Coach Talya

A simple web app (installable to the phone's home screen) that follows **your** workout and nutrition plan,
with AI for meal photos and progress photos. English and Hebrew.

## What it does

- **Plan** — paste your workout plan and nutrition plan (any format, or screenshots). AI turns them into
  structured data; you check it and save. Tap the weekdays for each workout; with none chosen, workouts rotate in order.
  Daily calorie/macro targets are editable.
- **Today** — today's workout with a row per set: tap ✓ and the planned (or last time's) weight and reps fill in;
  a rest timer starts. Today's meals from the plan: *ate as planned*, or *photo*. Calories and macros against the targets.
- **Meals** — photo of a meal → AI lists the foods with grams, calories, protein, carbs and fat. Edit anything, see the
  difference from the planned meal, save. Manual entry works without a photo.
- **Progress** — front and side photos + weight → AI body-fat estimate with a range, muscle level and notes; from the
  second check-in it also compares with the previous photos. Body-fat trend chart and a before/after view of any two dates.
- **History** — workouts, meals and check-ins by day.
- **Settings** — language, profile (sex, age, height), backup export/import, erase.

The app follows the plan as written. AI is used only to read the plans and the photos.

## Privacy

All data — plans, logs and photos — is stored on the phone (IndexedDB). Photos leave the phone only for the moment
they are sent for analysis. There is no account and no server database, so **export a backup** from Settings now and then.

## Deploy (Vercel)

1. Vercel → Add New → Project → import `itaitoker64/coach-talya`. Framework preset: **Other**. No build command.
2. Project → Settings → Environment Variables:
   - `GEMINI_API_KEY` — required (Google AI Studio key).
   - `APP_PASSCODE` — recommended. Anyone who finds the URL could otherwise use your Gemini key. If set, enter the
     same passcode once in the app under Settings → AI passcode.
   - `GEMINI_MODEL` — optional, defaults to `gemini-2.5-flash`.
3. Redeploy after adding variables. On the phone open the URL → Share / menu → **Add to Home Screen**.

## Structure

| Path | What |
|---|---|
| `index.html`, `styles.css` | Shell and styles (dark, RTL-aware) |
| `js/app.js` | Screens and routing |
| `js/ai.js` | The four AI tasks: workout plan, nutrition plan, meal photo, progress photos |
| `js/db.js` | IndexedDB storage |
| `js/i18n.js` | English and Hebrew text |
| `api/ai.js` | Vercel function that holds the Gemini key |
| `sw.js` | Offline support |

## Test

```bash
node tests/e2e.cjs
```

Runs the whole flow in a phone-sized Chromium with the AI stubbed: plan import, logging sets, meals, meal photo,
two progress check-ins, history, backup round-trip, Hebrew layout. Needs Playwright with Chromium.
