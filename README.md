# Coach

Max's training overview. Static page (GitHub Pages), no data and no keys in this repo.

- The intervals.icu API key is typed into the page once and kept only in that browser (localStorage).
- The page reads wellness, activities and FTP live from intervals.icu.
- `plan.js` holds the plan (weeks, gym, nutrition, recovery rules). Edit it on GitHub (pencil icon) to change the plan.
- `app.js` holds the logic: planned session per day, the easy-swap rules, charts.
- Wellness data is written 4x/day by the private `health-sync` repo.

- Font: Geist (SIL Open Font License, see fonts/LICENSE-Geist.txt), self-hosted in fonts/.
