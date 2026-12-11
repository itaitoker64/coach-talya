# Stage 05 — Guided aerobic run (Aerobic Endurance)

Baseline: Stage 04 as approved (`510c998`, branch `review/stage-04-intervals`). Branch: `review/stage-05-aerobic`.
Spec: master handoff "Guided Running — אירובי ונתונים" and "סיכום, ניתוח ושיתוף / אירובי", plus `docs/training-approved-spec.md`.
Only the aerobic run was in scope. The interval screens (Stage 04) and recovery days (Stage 06) were not changed.

## What was wrong on the approved baseline, and what changed

| # | Baseline | Now |
|---|---|---|
| 1 | Overview hero: "40:00 Estimated", no main duration or intensity | "40:00" and "Main 25 min · Conversational · RPE 3–4" (week 12: RPE 2–3), from the week's plan |
| 2 | Sections "01 — Warm-up / 02 — Main / 03 — Cooldown" with full lists | Same layout as the approved intervals: "Warm-up · 7 min", "Main · 25 min" with the approved instruction, "Cooldown · 8 min", steps behind "Step by step" |
| 3 | Pace "6:30–7:15" not isolated: can be drawn reversed in Hebrew | Isolated left-to-right; tested by where "6:30" and "7:15" are drawn |
| 4 | Voice: no cue for the end of the main run or of the workout | "Main run done. Cooldown." and "Workout complete. Well done." (talk test every 5 min, halfway and last minute were already right) |
| 5 | A watch-recorded aerobic run opened the overview with Start | It opens the summary; the session is not changed |
| 6 | Summary goals: only "Planned run time" | Main run actual / planned (app timer), average pace and HR, max HR, elevation gain (only if measured), Waiting for Garmin, source |
| 7 | Manual distance: pace computed over the whole workout including warm-up and cooldown | The field is "Main run distance"; pace = timed main part ÷ distance |
| 8 | No Workout Insight; Performance Analysis only the lap chart | Insight: facts only. Analysis: pace and heart rate on one timeline (main part shaded when known), earlier runs of the same workout (whole-run values, "for reference only") |

## Where pace and heart rate come from (no invented values)
1. Watch/file activity **and** the main part timed in the app: the activity's samples inside the main part's clock window.
   Used only when the samples cover at least half of the main part.
2. Watch/file activity without a timed main part: whole-run values, labelled "(whole run)" with a note.
3. Phone GPS: distance of the fixes recorded during the main part ÷ its time. No heart rate.
4. Manual distance: timed main part ÷ distance. No heart rate.
5. Nothing: "—", and the insight says so.
No Aerobic Stability and no first-half/second-half comparison anywhere. Faster is never called better.

## Not verified
- Real device: locked screen, background audio/GPS, wake lock. Real speech (tests record what would be said).
- Real phone GPS (tests feed a steady synthetic track) and real Garmin samples on this screen (tests seed them).
- Whether the watch's clock and the phone's clock agree closely enough for the main-part window: the window uses
  the phone's clock and the activity's start time; seconds of drift do not matter at the "half the main part" threshold.

## Tests
`node tests/aerobic-flow.cjs` (91 checks: English and Hebrew, weeks 1, 2, 10 and 12, a full run on the clock, reopen,
voice, summary with no measurement, manual distance, watch run timed in the app, watch-only run, comparison, phone GPS,
iPad width). `BASE=<preview> SHARE=<share link>` runs it against a preview in local mode.
