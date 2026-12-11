# Stage 02 — Training: weekly schedule (review branch, not merged)

Baseline: `9e4493e` (talya/integrated-pilot = talya/milestone-01-home-training, frozen), the Home Talya approved, plus
`c944d9a` from production (new-day redraw fix). Branch: `review/stage-02-training-week`. Spec: master handoff
"Training — לוח שבועי" and `docs/training-approved-spec.md` ("Weekly and strength", first sentences).

## Changed (weekly schedule only)
- Week rows are compact links: English workout name (also in Hebrew), short type in the interface language, icon,
  chevron. Recovery days read "Recovery Day". A planned row carries no status pill; done / in progress / skipped do.
- Five-segment progress in Forest / Recovery Sage tokens; recovery days never counted.
- Duplicate session records for one workout on one day (two devices, double start) show and count once — the most
  advanced (done > in progress > skipped > planned, then latest). Done in `itemsByDate()`, so every report agrees.
  Nothing is deleted.
- Adherence (`weeklyAdherence()`, Progress / check-in) no longer counts recovery days: with the approved file they have
  content, so they were being counted as missed workouts.
- Title from i18n; no hard-coded colours.

## Not changed
Home (`today.js` byte-identical; screenshots pixel-identical), the workout screens (Stage 03–05), Nutrition, Profile,
data, permissions, migrations.

## Tests
`tests/training-week.cjs` (new). Existing suites updated where the approved baseline changed the screens they drove
(Home markup, old RPE prompt removed, strength logger / run timer replaced — state set up through the data functions,
marked as setup). Known regression from the baseline, reported not passed: a recorded run opens the guided screen, so
the lap chart / HR line / HR drop of a watch-recorded run is not reachable (Stage 04/05).
