# Stage 06 — Recovery Day, Share Your Movement, Workout Reminder (profile)

Baseline: Stage 05 as approved (`ceb7373`, branch `review/stage-05-aerobic`). Branch: `review/stage-06-recovery-share`.
Spec: master handoff "Share Your Movement", "Recovery Day — בחירה חופשית", "משוב אירובי והתאוששות", "Workout Reminder —
הסכמה ופרטיות", delivery-order item 6, and `docs/training-approved-spec.md` (recovery, reminders).
Home, the training week, strength, intervals and aerobic screens were not changed, except the shared story image
(all of them share it) and the recovery-day branch of the guided screen.

Not split further: push delivery is out of reach without a server (see "Not built"), so what is left of item 6 fits
one stage.

## What was wrong on the approved baseline, and what changed

| # | Baseline | Now |
|---|---|---|
| 1 | Story image in Hebrew: the canvas took the page's right-to-left direction, so the title, metrics and "MOVEMENT." were drawn leftwards from x = 85 and mostly cut off | The canvas draws left-to-right in both languages; tested by counting the title's pixels |
| 2 | Share controls only in English ("Photo / Solid / Transparent", "Export PNG", "Share"); route options only in Hebrew | Both follow the interface language; the image itself keeps the approved English copy |
| 3 | Recovery overview intro only in Hebrew | Hebrew or English |
| 4 | Choices "Active Recovery · 20–40 min / Mobility Flow · 10–15 min / Full Rest" without the approved lines | "20–40 min · easy activity", "10–15 min · controlled movement", "No workout required", each with its approved explanation; "Recovery Check-in · Optional" |
| 5 | Flow title chosen in code by weekday | From the program file (block name): Tue "Restore — Lower Body Mobility", Fri "Recharge — Full Body Mobility Flow" |
| 6 | "10/side" drawn as "side/10" in Hebrew | Each line takes its own direction |
| 7 | Recovery summary showed running numbers (Distance —, Avg. Pace —, and "Duration 0:00" for Full Rest) under "Well done" | "Recovery Day · Rest. Restore. Recharge.", the chosen recovery, and the duration except for Full Rest |
| 8 | Reminder card: Hebrew only; no consent step (time picker shown at once); saved "requested" but never asked the browser; "Maybe later" and "off" were one button | Consent first (approved copy and buttons), then "Make it your routine." with 07:00 and recovery days off by default; the browser permission is asked only on "Turn on reminders", once, never after "Maybe later" or a refusal; on / off / time / recovery days editable in Profile; saved on this device with the time zone |

## Not built (blocked, and said so on screen)
- **Sending reminders.** Nothing sends a notification: no push server, no VAPID keys, no scheduler, no subscription
  table, nothing tested on a phone. The card says "no notification will arrive for now". Per the spec, the
  "at most one per day / not after completion / tap opens the day's workout / per-type message" rules belong to that
  sender; the approved messages are in `js/training-approved.js` (`reminderMessages`) unused until then.
- **Consent "after profile setup".** The approved order is consent right after the profile is set up. Putting it there
  changes the approved Home/onboarding, so for now it is in Profile only. Needs the owner's decision.
- **Active Recovery from the watch.** A swim/kayak/walk that the Garmin sync matches to the recovery day shows its
  duration on the summary, but no live data and no new matching were added.

## Approved text restored (12 Dec 2026, validation)
The Recovery Day screen shows the approved paragraph verbatim ("ההתאוששות חלק מהתהליך, לא חובה נוספת. פעילות קלה: …"),
in Hebrew in both languages (no approved English). Removed my wording: the intro sentence (Hebrew and English), the
lines under the three choices, the flow line and the Active Recovery stage line (now the approved "20–40 min · easy
activity"). `tests/recovery-share.cjs` checks the paragraph and that the removed sentences are gone.

## Wording that is mine (needs approval)
The English reminder copy, all control labels in Hebrew ("צורת המסלול",
"הסתרת תחילת המסלול וסופו", "שמירת PNG", …), and the reminder status/permission sentences in both languages.

## Tests
`node tests/recovery-share.cjs` — recovery (Tue/Fri flows, the three choices, mobility, active 25 min, Full Rest,
check-in saved, no share card), the story image (1080×1920 PNG, left-to-right in Hebrew, transparent corner,
metric choice, run and strength metrics, no HR or notes), the reminder (consent, defaults, one permission request,
no second prompt, persistence, off), English and Hebrew, iPad.
