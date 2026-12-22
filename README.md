# Coach

Max's training overview. Static page (GitHub Pages), no data and no keys in this repo.

- The intervals.icu API key is typed into the page once and kept only in that browser (localStorage).
- The page reads wellness, activities and FTP live from intervals.icu.
- `plan.js` holds the plan (weeks, gym, nutrition, recovery rules). Edit it on GitHub (pencil icon) to change the plan.
- `app.js` holds the logic: planned session per day, the easy-swap rules, charts.
- Wellness data is written 4x/day by the private `health-sync` repo.

- Optional: a Claude API key (meal ingredients) and a Spotify Client ID (ride playlists) are typed into Settings and also stay in that browser.
- Ride Music asks open services without a key: MusicBrainz (artist names) for genres, ListenBrainz (artist ids) for similar artists.
- Song tempo comes from ReccoBeats (song ids only are sent).

- Font: Geist (SIL Open Font License, see fonts/LICENSE-Geist.txt), self-hosted in fonts/.

## Releasing a change
iPhones cache the files hard. On every change, bump the version in three places to the same value:
`version.json`, `BUILD` at the top of `app.js`, and every `?v=` in `index.html`.
Open pages check `version.json` and reload themselves when it changes.
