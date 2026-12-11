# Integrated pilot — 2026-12-11

## Integration decisions
- Based on talya/training-workout-approved (15 commits ahead of the original base).
- Integrated the Home branch's today.js with the Training branch's exclusion of obsolete RPE prompts; integrated the coach step-goal fields and save logic into the Training profile screen without losing Connected Devices or reminder preferences.
- The athlete-interface-cleanup and nutrition-content-review branches are already ancestors of the default branch (compare reports zero unique commits). Do not roll back to them.
- The older clear-set-instructions branch is superseded by the coach's newer four-column strength design. Do not reintroduce the old visible RIR guidance. Reconciled set guidance, actual vs suggested review values, supersets, and save-before-navigation.
- The approved training specification and template are byte-for-byte unchanged from the Training branch. Original branches remain intact.

## Verified
17 static syntax/content assertions: 6 JavaScript files parse after removing ES module declarations; prescription exercise references resolve; strength sets 23/18/16; 12 questions with 36 choices; exact aerobic consistency question; no-marketing opt-in copy; home journey with old prompt exclusion; coach step goal with reminder preferences; unchanged spec and program blobs. These are not browser or integration tests.

## Remaining release blockers
- Reconcile the existing athlete program with the new approved template explicitly; preserve athlete accounts and Garmin connection; never silently reset.
- Finish guided run pause/reopen persistence, elapsed timer and locked-screen testing, GPS/permission lifecycle, route ingestion and actual geographic map, Garmin source provenance and activity deduplication.
- Complete measured run goals and per-interval/longitudinal analysis; no fabricated metrics or unapproved weeks 5–12 interval plan. No aerobic half-vs-half stability analysis.
- Confirm all strength/recovery actions and autosave with real test data; verify story export, transparency and route privacy.
- Actual opt-in onboarding and permission flow, push subscriptions, backend scheduler, VAPID secrets, timezone/DST, no duplicate or completed-day reminders, click through to workout. Preferences currently local only; no push delivery.
- Review home daily quotes: 2 starter entries only; remaining approved list requires verification, no substitutions without coach approval.
- Run full app tests on iOS/Android and with offline/sync flows, verify database access policies. No device or production testing performed in this integration.
- Keep this PR draft until all release gates pass. Do not deploy or merge to production automatically.

Authoritative training requirements: docs/training-approved-spec.md; exact approved questions: js/training-approved.js.
