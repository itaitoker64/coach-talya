# Stage 03 — Strength workout (overview → preparation → exercises → cooldown → completion → reflection)

Baseline: Stage 02 as approved (`f0b8f1e`, branch `review/stage-02-training-week`, left untouched as the checkpoint).
Review branch: `review/stage-03-strength`. Vercel Preview only; nothing merged to production.

## What already matched the approved spec (kept as is)
Read-only overview until Start; green header without date/week; 60 min / exercises / main sets (Upper 9/23, Lower 7/18,
Hybrid 6/16); preparation and cooldown outside the counts; grouped main list; separate exercise screen with
previous/next/back; English title + Hebrew name; English method and dosage; exact Hebrew method copy; Set/kg/reps/done
only, no visible RIR; warm-up rows (bench 3 with reps open + add a row, squat 10/5, deadlift 2, other lower exercises one
light set); top set + back-off with 85–90% of the actual top load; supersets as A1/A2 rounds with rest after the pair;
per-side note on unilateral exercises; rest timer with pause/reset and a cue; autosave; last week's loads offered with
reps left to enter; 60-minute countdown that survives reload, pauses and shows the overrun; finish with partial sets;
"Well done, Itai." with an approved line; real counts (no false 100%); share before reflection; reflection as 3 × 3
categorical answers with its version and an optional note; no RPE/pain prompt; finish without reflection.

## Deviations fixed
1. Header tiles (estimate, exercises, sets; completion duration/exercises/sets) were white text on a light tile —
   unreadable. Now a translucent tile on the green header (`.st-hero`, strength screens only).
2. Preparation/cooldown rows with a timer squeezed the exercise name to one word per line, and the per-side timers
   overlapped the text (both languages). The timers now sit under the name.
3. In Hebrew, English dosage ("6/side", "3/direction/arm") and the back-off hint ("10–15%") were reordered by the
   text direction. Both are isolated now.
4. The preparation timer for Joint Mobility was labelled "Stretch"; it now reads "Timer" / "טיימר".
5. Outside this screen but found by its tests: switching language right after the welcome form saved an older copy
   of the profile, erasing the name and height (so the completion said "Well done." with no name). The language
   switch now saves the athlete's latest profile (`js/screens/profile.js`). This bug is also in production today.

## Not changed — for Talya
- In the English interface the method instructions are English renderings that are not in the approved copy.
- Fixed-number rep targets (squat 10/8/6, KB swing 10) are pre-filled in the reps box; ranges are not. The athlete
  still confirms each set.
- Reopening the app mid-workout returns to the workout overview (timer kept), not to the exercise that was open.
- Exercise names follow the program file (e.g. "Pull Ups", "Cable Pullover"), not the spec table's wording.

## Tests
`tests/strength-flow.cjs` (new): the whole flow in English and Hebrew, iPad width, Lower/Hybrid specifics, prefill.
On the Stage 02 code it fails 8 checks (the defects above); on this branch all pass.
