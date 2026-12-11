# Stage 10 — Fuel & Learn (spec §7–8)

Built on Stage 09 (`8864edb`), branch `review/stage-10-fuel-learn`. Preview only; nothing merged to production.

## What it does
- **Hub** (`#guides`): three areas — Fuel Strategy, Nutrition Knowledge, Practical Tools. No opening quote (not
  approved yet). The Nutrition subnav stays Today / Recipes / Meal Planning / Fuel & Learn, with no second row.
- **Fuel Strategy** (`#fuel`, `#fuel?w=<type>`): opens on today's scheduled workout from the athlete's program
  (template kind → strength / speed / aerobic / hybrid / recovery), showing the workout name, program phase and week.
  The other four types can be browsed; browsing never creates or changes a session. One page per type: green header,
  yellow Fuel Focus, white Make it practical (with the quick fuel ideas), The Science Behind It collapsed with its
  references, and the shared Timing Your Fuel table. No supplements anywhere in this area (checked by
  `tests/content.mjs`). If there is no workout today (or no program), it says so and shows a type to browse.
- **Nutrition Knowledge** (`#learn`, `#learn?g=<key>`): the eight approved topics. Only 01 Energy Balance and 02 Protein
  open (approved). 03 Carbohydrates shows "Written · awaiting approval" and cannot be opened, even by link; 04–08 show
  "In preparation". Guides: NUTRITION SCIENCE · 0N header, subtitle, read time, The Science with a local SVG diagram
  (labelled schematic), the sections as written, sage Why It Matters, checklist, butter-yellow TAKE THIS WITH YOU,
  Scientific References.
- **Practical Tools** (`#practical`): links to the existing Fuel selector, Fuel adjustment, Portion calculator, Sweat
  rate and the three field guides — unchanged (their redesign is not approved). Old links (`#tools?t=…`,
  `#guides?g=…`) still work.

## Content
`data/fuel-learn.json` is the registry: the approved Hebrew text copied exactly, English headlines and titles, and the
references with a reviewed date. The Hebrew bodies are shown as written in both interface languages (right-to-left);
nothing was machine-translated. A topic opens only when its status is `approved`.

## References (checked 2026-12-11 against PubMed / PMC)
All ten links in the spec resolve to the paper described: title, first author, journal and year match. Notes:
- Hall et al. 2011 — the actual title is "Quantification of the effect of energy imbalance on bodyweight" (the spec
  described it as "dynamic energy balance"; link correct).
- The glycemic-index meta-analysis is Burdon et al., Sports Medicine 2017.
- Morton et al. 2018 is about protein *supplementation* and training; kept because it is the approved reference for
  the Protein guide, but the guide itself promotes no supplement.
- Which reference sits under which training type is my mapping (resistance-training papers under Strength/Hybrid,
  endurance papers under Aerobic, position stands under Speed/Recovery); the spec lists them together.
- Carbohydrates (03) references were not looked up: the guide is not published.

## Not done
- English versions of the Hebrew bodies (none approved).
- Workout duration: the program file has none, so only name, phase and week are shown.
- Practical Tools redesign and guides 03–08 (not approved / not written).
