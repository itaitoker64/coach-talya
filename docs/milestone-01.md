# Milestone 01 — Home & Training
Date: 2026-12-11 | Status: approved design, partial implementation, not release-ready.
Code baseline: 3cb83d46ffd64b5c2f61dc4935aee68f1f896153 (PR #5). Snapshot branch is a preservation point, not a release or deployment.
## Master specification
Training authority: [training-approved-spec.md](training-approved-spec.md).
Program authority: [program-hybrid-12wk.json](../data/program-hybrid-12wk.json), version 2026-12-11.2. Exact feedback and opt-in copy: [training-approved.js](../js/training-approved.js). Integration review and release blockers: [integrated-pilot-review.md](integrated-pilot-review.md).
Home: English left-aligned date and greeting by hour, first name only; daily quote rotation with no repeat within a 30-day cycle once the full approved list is recovered; compact MY JOURNEY strip 12 weeks / three phases, elapsed time not adherence, opens Progress. Today's workout first; wearable steps with coach-editable goal (default 10,000), resting HR and Body Battery, actual sync time and dated stale readings; never pass old steps off as today's. Nutrition macros and water with +250/+500 ml; quick actions meal, weight, weekly schedule; no weekly strip or redundant water shortcut. Existing coach feedback/check-in/habits retained as an implementation decision pending review. Only two quote entries in current source; original full 30-item approved list not recovered, no invented replacements or unverified attribution.
## Design tokens and screen library
Provisional brand MOVEMENT.; athletic, modern, clean, not yoga-themed. English workout names and Hebrew explanations; clear hierarchy, restrained icons, concise cards, readable four-column set logging. Forest #206B58; sage recovery #DDE6D7; warmup #986F35; recovery interval #315D7A; cooldown #686183; share butter #F0E6AC, icon #E3D68E, text/button #3E432C. Background #F3F2EE and white cards are reference mockup colors. Font family, full type scale and final logo not formally approved.
Screen flow: Home -> weekly Training (5 segments) -> workout overview -> prep / exercise detail or guided running -> cooldown -> green completion -> route when available -> share -> optional reflection. Recovery -> three optional choices -> mobility/timer/rest -> check-in. Profile -> Connected Devices / Workout Reminder; first-run consent explainer -> local time / optional recovery -> system permission. Analysis link opens separate performance analysis. See exact text and layouts in training-approved-spec.md. Historical visual mockups are not production screenshots; do not reintroduce abandoned exercise illustration/demo buttons.
## Decision log
- No visible RIR, old RPE/pain post-workout form or overall performance score. Keep prescribed internal RIR.
- No Aerobic Stability half comparison; retain main-section pace/HR and comparable aerobic progression.
- No invented reps for bench ramps; interval weeks 5–12 pending approval. No invented wearable metrics or route.
- Recovery is optional and excluded from adherence.
- Sharing local photo composition; 9:16 PNG, selectable metrics, optional trimmed route, no Guided Running title; no private notes/HR.
- Reminders opt-in only, no ads/marketing, one per day, no reminder after completed workout, optional recovery off by default, user-selected time and disable.
- Existing accounts and integrations preserved. No automated destructive reseed. Keep original development branches intact.
## Acceptance checklist / development backlog
Status definitions: Designed = described; Approved = coach accepted; Implemented = code exists; Verified = passes real acceptance tests. Static syntax/content checks are not Verified product features.
- [ ] Home: dates/greeting, quote cycle, journey strip, daily workout, real Garmin metrics, editable step goal, nutrition/water, three quick actions; recover remaining quotes.
- [ ] Weekly: five workout segments, no duplicates, preview doesn't start session, recovery excluded in all reports.
- [ ] Strength: exact methods/doses, ramps, reps/load actual vs suggested, A1/A2 rounds, per-side timers, rest, pause/reopen, autosave, partial completion, feedback.
- [ ] Guided run: accurate stage transitions, speech, pause/reopen/lock, permission denied and GPS loss, no fake metrics, approved weeks only.
- [ ] Run data: Garmin post-sync matching/dedup, real route/map, source labels, measured intervals/60s HR drop, main-only aerobic chart, comparable progress.
- [ ] Recovery: all three choices, exact Tue/Fri flows, optional check-in, no adherence penalty.
- [ ] Story: camera/gallery, actual transparent PNG, 1080x1920, white/dark and positioning, route trim, no sensitive data, history sharing.
- [ ] Reminders: actual onboarding permission, secured subscription/scheduler, local zone/DST, max one/day, completed suppression, deep link, opt-out; never advertise delivery before tested.
- [ ] Before pilot: explicit safe active-program reconciliation; test iOS/Android/desktop, offline/reopen, RLS, real sync, regression across Home/Training. Keep draft until verified.
## Snapshot and backup
Use the commit SHA as an immutable reference. Branch snapshot is a convenience and must not be advanced. Repository visibility was public at last inspection; owner should switch to private after confirming access/deployment implications. Never commit credentials or personal athlete data. External archive must be reviewed for secrets before distribution. No claim of a complete audited offline backup without actual archive retrieval.
