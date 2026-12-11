# Stage 04 — Guided intervals (Speed & Anaerobic)

Baseline: Stage 03 as approved (`a88171d`, branch `review/stage-03-strength`). Branch: `review/stage-04-intervals`.
Spec: master handoff "Guided Running — אינטרוולים" and "סיכום, ניתוח ושיתוף", plus `docs/training-approved-spec.md`.
Only the interval workout was in scope. Aerobic runs (Stage 05) and recovery days (Stage 06) were not reworked.

## What was wrong on the approved baseline, and what changed

| # | Baseline behaviour | Now |
|---|---|---|
| 1 | Weeks 5–12 (not approved) still showed the 43:15 estimate and the week-1 intervals | Hero says the week's plan is not approved, no estimate, no intervals, no Start |
| 2 | Reloading or reopening the app mid-run lost the run: back to the overview, session left "in progress", Start began again from zero | The run's clock state is kept on the device (`localStorage`, key `movement-guided:<user>:<session>`) and restored on reopen; it is cleared when the workout ends |
| 3 | The English interface showed Hebrew labels (estimate, Pause, Next, Mute, End, section titles, GPS text, summary) | Every label follows the interface language (`L(he, en)`) |
| 4 | In Hebrew the pace "4:30–4:45 /km" was drawn reversed ("4:45–4:30") | Pace is isolated left-to-right; tested by measuring where "4:30" and "4:45" are drawn |
| 5 | Overview lacked the hero line, section durations and the compact main | "6 intervals · 90 sec", "Warm-up · 15 min / Joint mobility · Easy jog · Drills", "Main 6 × 90s · 4:30–4:45/km, Recover 2:15", "Cooldown · 8 min"; each section keeps its step list behind "Step by step" |
| 6 | "UP NEXT" had no length; the skip button read "Next" | "UP NEXT · Recover 2:15"; Skip / דילוג (Done / בוצע on manual stages) |
| 7 | Voice: no halfway or final-interval cue; Hebrew speech also in the English interface | Cues: warm-up start, every stage start, interval n of N and its length, halfway (interval 4 of 6), final interval, recovery, cooldown, 10 s before a change (only on stages longer than 10 s); spoken in the interface language |
| 8 | A run recorded by the watch opened the guided overview with Start; its lap chart, HR line and per-rep HR drop were unreachable (the KNOWN-REGRESSION in `tests/e2e-analytics.cjs`) | A matched interval activity opens the summary. The session itself is not changed |
| 9 | Summary: goals only "segments done"; no Workout Insight; analysis only the lap chart | Goals: intervals completed, within target pace, work time actual/planned, average work pace, avg/max HR, 60-s HR drop (only if measured), "Waiting for Garmin" when the watch is linked and has not synced. Workout Insight: facts only. Performance Analysis: pace per interval against the target band, fast–slow gap, lap/HR chart, per-interval table with HR drop, comparison with earlier sessions of the same workout |
| 10 | Summary hero tiles: white text on white tiles | Same translucent tiles as the strength summary |

## Rules kept
- Only measured values: pace in range, work pace, HR and HR drop come from a watch/file activity only. Without one they show "—" and the insight says "No measured pace for this run."
- No score, no RPE or pain prompts on the summary.
- Reflection: the three approved interval questions, in their approved Hebrew wording in both interface languages (no English wording has been approved).
- A target-pace rep counts only if its pace is inside the range (4:28 is outside 4:30–4:45).

## Side effects outside intervals (reported, not reworked)
- The guided screen is shared, so its labels are now in English on the English interface for aerobic runs and recovery days too. Their behaviour is unchanged.
- Speech follows the interface language for every guided workout.

## Not verified
- Real device: locked screen, background audio/GPS, wake lock. The browser cannot guarantee them (the screen says so).
- Real speech output: tests replace the speech engine and record what would be said.
- Real phone GPS: tests replace location (refused case). A run with real positions was not walked.
- Real Garmin data for this screen: the watch analysis is tested with seeded laps.

## Tests
`node tests/intervals-flow.cjs` (141 checks: English and Hebrew, weeks 1–5, full run with the clock, reopen, mute, summary,
watch analysis, GPS refused, iPad width). `BASE=<preview> SHARE=<share link>` runs it against a preview in local mode.
