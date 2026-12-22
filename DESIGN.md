---
name: Training OS · Coach
description: Cinema look. Warm near-black base with glow, vignette and grain; olive glass cards; teal #85CED1 + stone #F0EEE9 accents.
colors:
  page: "#0A0806"
  card: "linear-gradient(180deg, rgba(96, 94, 76, .42), rgba(50, 50, 39, .5))"
  solid: "#1E1C17"
  card-2: "rgba(255, 255, 255, .06)"
  line: "rgba(255, 255, 255, .08)"
  ink: "#F4F1EC"
  ink-2: "rgba(236, 230, 220, .78)"
  ink-3: "rgba(236, 230, 220, .58)"
  on-light: "#12100D"
  accent: "#85CED1"
  accent-2: "#BFE0DF"
  stone: "#F0EEE9"
  blend: "linear-gradient(100deg, #85CED1, #BFE0DF 45%, #F0EEE9)"
  accent-soft: "rgba(133, 206, 209, .18)"
  ramp-1: "#24484A"
  ramp-2: "#3C7A7E"
  ramp-3: "#5FA9AD"
  ramp-4: "#85CED1"
  ramp-5: "#C9E6E4"
  good: "#34C759"
  warn: "#FF7B7B"
  red: "#FF453A"
typography:
  figure: { fontSize: "72px", fontWeight: 600, lineHeight: 1 }
  figure-sm: { fontSize: "56px", fontWeight: 600, lineHeight: 1 }
  display: { fontSize: "40px", fontWeight: 600, lineHeight: 1.06 }
  headline: { fontSize: "32px", fontWeight: 700, lineHeight: 1.15 }
  title: { fontSize: "24px", fontWeight: 600, lineHeight: 1.2 }
  subtitle: { fontSize: "20px", fontWeight: 600, lineHeight: 1.2 }
  body-lg: { fontSize: "16px", fontWeight: 600, lineHeight: 1.45 }
  body: { fontSize: "14px", fontWeight: 400, lineHeight: 1.45 }
  label: { fontSize: "12px", fontWeight: 500, lineHeight: 1.45 }
rounded: { hairline: "2px", xs: "4px", sm: "8px", md: "12px", lg: "16px", xl: "20px", card: "28px", pill: "999px" }
spacing: { 1: "4px", 2: "8px", 3: "12px", 4: "16px", 5: "20px", 6: "24px", 7: "28px", 8: "32px", 10: "40px", 14: "56px" }
---

# Design System: Training OS · Coach

Source of the values: `style.css`, checked against the rendered app on 16 December 2026.

## Overview

A training dashboard Max opens in the morning and between sets. Dark grey foil behind dark glass cards, violet for
what is interactive or measured, green only for done, orange only for attention. Numbers lead, labels stay quiet.

## Colors

| Token | Value | Role |
|---|---|---|
| `--page` | #141416 | Page behind the photo |
| photo overlay | rgba(20,20,22,.55) | Darkens the foil so text placed directly on it stays readable |
| `--card` | rgba(28,28,32,.82) | Glass cards |
| `--solid` | #1F1F23 | Sheets, inputs, sidebar |
| `--card-2` | white 6% | Tiles inside cards, quiet buttons |
| `--line`, `--track` | white 8%, 10% | Dividers, bar tracks |
| `--ink`, `--ink-2`, `--ink-3` | #F5F5F7, #C4C4CC, #A8A8B2 | Main text, supporting text, labels |
| `--u` | #7B61FF | Chart lines, bars, score scales, focus outline. Never text, never behind white text |
| `--u-fill` | #6A4FF0 | Filled buttons and selected states with white text |
| `--u2` | #A594FF | Violet text, links, icons |
| `--us` + `--ut` | violet 20% + #C9BDFF | Soft selected state and its text |
| `--r1` to `--r5` | #2E2759 to #B4A6FF | Intensity ramp, brighter means harder |
| `--good` | #34C759 | Done |
| `--warn` | #FF9F5A | Needs attention. Text on it is `--on-light` |
| `--red`, `--lime` | #FF453A, #D8FF4F | Notification dot, brand dot |
| `--on-light` | #17151F | Text on white, green or orange fills |

The night routine is a separate indigo theme: #0F0D24 ground, #1C1940 surfaces, #ECEAF7 text, #A6A2C4 labels, #B9AFFF figures.

## Typography

System font (SF Pro on Apple devices). Display sizes use tight tracking (-0.02em to -0.045em). Nine sizes, no others:

| Level | Size | Weight | Line height | Used for |
|---|---|---|---|---|
| Figure | 72 | 600 | 1 | One hero number |
| Figure small | 56 | 600 | 1 | Hero number on phones |
| Display | 40 | 600 | 1 to 1.06 | Key values, timers |
| Headline | 32 | 700 | 1.15 | Routine titles, secondary values |
| Title | 24 | 600 | 1.1 to 1.2 | Session title, sheets |
| Subtitle | 20 | 600 | 1.2 | Section values |
| Body large | 16 | 600 | 1.45 | Card titles, inputs |
| Body | 14 | 400 to 600 | 1.45 | Text, buttons |
| Label | 12 | 500 to 600 | 1.45 | Labels, chips, axes. Smallest size allowed |

SVG artwork (skyline) uses viewBox units and is outside this scale.

## Layout

4px base: 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 56. Twelve columns with 20px gaps, six below 1180px, two below 640px with
16px gaps. Sidebar from 1024px (272px wide), tab bar below it. Page edges: 40px desktop, 16px phone.

## Elevation & Depth

- Card: 1px white 7% ring + `0 12px 32px -18px` black 60%
- Card hover: 1px white 12% ring + `0 22px 44px -20px` black 70%
- Knobs: `0 1px 4px` black 40%
- Primary action: soft violet shadow
- Behind sheets: black 60% scrim. No white shadows, no white scrims.

## Shapes

4 bars and swatches, 8 keys, 12 small controls, 16 tiles and inputs, 20 fold headers, 28 cards and sheets, pill for buttons and chips.

## Components

Button (primary, quiet, ghost, danger, white on the hero), icon button, ⋯ menu, serif side drawer, quick-add plus, toast stack, swipe row, checkbox toggle, favourite heart, source avatars, card stack, segmented control, chip, badge, tag, card, today hero,
analysis row, score row, insight card, stat tile, gauge, zone bar, fold header, week row with drag grip, ride row, table, field, date field,
toggle, sheet, command palette, toast, tooltip, share card, timer card, rest timer pill, sidebar, tab bar, routine screen,
breathing orb, food log, line chart, skyline.

**Score row.** Every score on Übersicht is told in this order: label, verdict in words, one plain sentence, then the number
("49 von 100") and a scale with its limits. The low zone is orange, all others violet. A tap explains what the number is.

**Insight card.** One per area (Erholung, Rad, Gym), at most two findings each: a short heading and one or two sentences.

Touch targets are at least 44px for icon buttons on phones. Buttons scale to .97 when pressed. Focus: 2px `--u` outline, 2px offset.

## Motion

All motion lives in `motion.js` (`window.FX`) plus the "motion and polish pass" block at the end of `style.css`.
Every helper falls back to the plain end state when "Reduce motion" is on, so nothing waits for an animation.

| Use | Duration | Curve |
|---|---|---|
| Press down / release | 120ms / 340ms | `--ease` down, `--spring-out` back up (small overshoot) |
| Text state swap (Save, Saving…, Saved) | 320ms | old text leaves up and blurs, new text rises in |
| Number pop-in (scores, week totals) | 550ms, 38ms per character | `--spring-out`, only when the value is new |
| Odometer (timers, countdowns) | 600ms per digit | slight overshoot |
| Tab change | 380ms, 60ms stagger per section | page drops in from 16px above |
| Tab bar indicator | 460ms | stretches across both tabs, then settles |
| Sheet in / out | 400ms / 280ms | `--ease-drawer` in, accelerate out. Phone: page behind scales to .93. Mac: drawer from the right |
| Bell (phone) | 450ms | drawer from the top, page pushed down |
| ⋯ menu | 400ms | grows out of its button (clip-path), items stagger 30ms |
| Phone menu | 500ms | serif side drawer, links stagger 40ms |
| Quick-add plus | 550ms | gooey blobs (SVG filter #goo), staggered 40ms |
| Toasts | 500ms | stack: newest in front, older ones peek behind; hover spreads them |
| Morning / night screens | 700ms | diagonal wipe in / dark circle from the tapped button |
| Confetti | about 2s | morning routine fully done, today's training just done |

`--ease` cubic-bezier(.23,1,.32,1), `--ease-move` cubic-bezier(.77,0,.175,1), `--ease-drawer` cubic-bezier(.32,.72,0,1),
`--spring-out` cubic-bezier(.34,1.56,.64,1). Hover and pointer tilt only with a real pointer; on the phone cards lean toward the finger.

**The 20 principles, where they show up.** Squash and stretch: checkbox fill, tab indicator. Anticipation: like button and tab
icons dip before they grow. Staging: the page steps back behind sheets and drawers. Pose to pose: every effect is a start and an
end state in CSS. Follow through: spring release, odometer overshoot. Slow in, slow out: the four curves above. Arcs: confetti,
source avatars fan out on an arc. Secondary action: icon bounce on tab change, check drawn after the toast appears. Snappy timing:
UI feedback under 400ms. Exaggerated feedback: error shake, confetti. Solid 3D: tilt with glare, card stack. Fitts and bigger hit
areas: 44-48px targets, the plus at the thumb. Hick and Miller: menus of 3 to 5 items. Doherty: skeletons until data, instant press
feedback. Postel: food text parsed loosely, empty input shakes instead of failing. Jakob: iOS patterns (sheets, swipe to delete,
tab bar). Frequency of use: the three most used actions sit on the plus.

## Cinema look (v 2026.12.20-3)
- Background: `.bgimg` is four soft radial glows (amber top, teal top, brown middle, brown bottom) on `--page`, a vignette (`::before`) and film grain (`::after`). No photos.
- Cards are olive glass: `--card` gradient + `backdrop-filter: blur(26px) saturate(1.15)`, top highlight `inset 0 1px 0 rgba(255,255,255,.2)`.
- Accent is teal `--u` with stone; `--blend` for big lead numbers and lit pills. Primary buttons stay the light pill.
- Performance widgets (cinema.js): Performance DNA and Heart Rate at the end of the Overview, Activity and Form Wave on Health. The galaxies, Ghost Mode and Training Soundwave were removed on 21 Dec. All numbers are computed in cinema.js from intervals.icu activities and Bevel sets.
- Morning: sunrise.js sky stays dark (warm black, stone/teal glass sun, black hills, system font). The board tiles are dark glass.
- Widgets explain themselves with a small looping picture (bed, window, toothbrush, breathing circle, stretch, tea steam, heartbeat, bowl, moon). No sub line under a widget title, no tag labels under bars.

## Frame rate and type (v 2026.12.21-1)
- Target: 120 Hz where the device allows it, never below 60. Motion is time-based, so it follows the screen. iPhone Safari and home-screen apps cap page animations near 60 fps unless the Safari feature flag "Prefer Page Rendering Updates near 60fps" is off; scrolling is not capped.
- No `backdrop-filter` on cards or tiles that scroll. Glass is a gradient fill. Blur stays only on the fixed bars.
- Endless loops animate only `transform` and `opacity`, and every moving part is its own element or its own `<svg>` (`miniArt`, `animPic`). A transform on a child inside an `<svg>` costs a layout per frame.
- The only canvas is the sunrise. No `shadowBlur`, sprites are drawn once.
- Loops nobody can see rest: off screen, behind the sunrise, or while a full-screen flow covers the page (`body.mo-lock`).
- The other tabs are drawn beforehand while the screen is still (`warmTabs`), so the first tap on a tab isn't held up. Slow starters such as the audio engine are made before the gesture, not in it.
- Type roles (iOS scale): Large Title 34/700, card title = Headline 17/600, eyebrow = Caption 12/600 uppercase tracked, meta = Footnote 13 secondary, big numbers SF Pro Display 700 tabular.
- Names: card and widget titles in Title Case ("Heart Rate", "Weekly Endurance", "Make the Bed"). Buttons in Title Case. Meta and sentences in sentence case.

## Tabs, meals, music (v 2026.12.21-2)
- Order everywhere: Overview, Planner, Cycling, Gym, Health. The `data-tab` keys stay home, plan, rad, gym, insights.
- Ready meals (food.js): a typical recipe per meal, scaled to the amount; with a Claude key stored in the browser Claude estimates the ingredients instead. "What's inside" opens the list, - and + correct the grams.
- Ride Music (music.js): pick a genre; songs are your most played ones of it (4 weeks, then 6 months) plus songs by similar artists (ListenBrainz; genre and country from MusicBrainz; no keys) and own playlists with "Radio" in the name (copied Spotify radios; Spotify gives apps no radio), never the liked songs. The beat fits the cadence of each step at 1, 2 or 1.5 beats per turn. New Mix avoids the last mix; × removes a song for good. "Play Now" starts songs for the effort of the moment.

## Do's and Don'ts

- **Do** use `--u-fill` behind white text and `--u2` for violet text.
- **Do** keep 4.5:1 contrast for all text.
- **Don't** add sizes between the nine levels.
- **Don't** use spacing outside the 4px base.
- **Do** write every label and sentence in English (since 16 Dec).
- **Do** put a new chart behind a fold unless it changes what Max does this week. Charts show the last three months.
- **Don't** show a number without saying what it means.
- **Don't** place text on the photo without the overlay.
- **Don't** use emoji as icons. Use the line icons in `ICON` (app.js) or `IC` (os.js).
- **Don't** add glow blobs, spinning gradient orbs, shimmer text or fully violet fills. Primary buttons are the light pill (`--ink` on `--on-light`).
- **Don't** credit an AI model for analysis. The coach is rule-based and says so.
- **Don't** put a description line under a widget or a label under every tag. Use a looping picture or the number itself.
- **Don't** add cheer copy ("Let's go", "Have a good day!", exclamation marks) or a sentence that repeats the headline above it.

## What the review changed

| Before | After | Why |
|---|---|---|
| About 35 font sizes, including 11, 11.5, 12, 12.5, 13, 13.5, 14 and 14.5 | 9 sizes | Half-pixel steps do not read as levels; smallest is now 12 |
| Gaps and padding of 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 18, 22, 26 | 4px base | Off the 4px base |
| 15+ corner radii | 8 steps | One scale |
| White on violet #7B61FF, 4.20:1 | White on #6A4FF0, 5.26:1 | Under 4.5:1 |
| Violet text #7B61FF on cards, 3.1 to 4.1:1 | #A594FF | Under 4.5:1 |
| Labels #93939C, 3.6:1 on the bright part of the photo | #A8A8B2, denser card, darker photo | Under 4.5:1 |
| White on near-white (avatar, log filters), 1.09:1 | #17151F | Unreadable |
| White on orange, 2.03:1 | #17151F | Under 4.5:1 |
| High-contrast mode used dark text on dark cards, 1.3:1 | Light text | Made text harder to read |
| White scrims and white shadows | Black | Left over from the light theme |
| Heart-rate zone 7 nearly black on a dark track | Brighter means harder | Hardest zone was invisible |
| Three rings with bare numbers | Score rows with a verdict and a scale | The numbers meant nothing without an explanation |
| Week score counted gym minutes against a ride-only plan | Endurance minutes only | 47 % looked further along than it was |
| Eleven sections, most of them charts | Seven sections, details behind a fold | The app felt complicated |

## iOS navigation pass (v 2026.12.18-3)
Each of the 10 navigation patterns, done the Apple way:

| Pattern | What it is now |
|---|---|
| 1 Morphing navigation | iOS 26 liquid-glass tab bar; drag along it and a glass lens follows your finger, let go to open that tab |
| 2 Top morphing navigation | Large 34 pt title with date; it shrinks into a centred 17 pt title in the bar as you scroll, stretches on overscroll |
| 3 Layered drawer | Card sheets: page behind shrinks into a rounded card, a second sheet stacks on top (`.under`), drag the grabber down to dismiss |
| 4 Right side drawer | From 700 px (iPad, Mac) every sheet is a floating glass panel from the right |
| 5 Bottom morphing navigation | Scrolling down minimises the tab bar to a glass circle with the active tab; tap it to expand |
| 6 Serif side drawer | Glass material, New York serif sections, iOS grouped list with coloured icon squares; drag it closed or swipe in from the left edge |
| 7 Diagonal full screen | Morning screen enters and leaves on a soft diagonal mask (night keeps the circle) |
| 8 Minimal top morph | Bar is clear at the top, turns to material with a 0.5 px hairline as you scroll; bell + ⋯ share one glass capsule |
| 9 Page drop navigation | New tab drops in, then its cards follow one by one on a spring |
| 10 Push-down drawer | Bell = Notification Center: big clock, notification cards (kept in `coach.notes`), Clear, page pushed down |

Rules: glass falls back to solid with prefers-reduced-transparency; transforms off with prefers-reduced-motion. Class hooks set by motion.js: `lprep`/`layered`/`pushed`/`sheet-drag` on body, `--lt`/`--ltz`/`--drag` vars, `scrub` + `button.hover` on the tab bar, `nav-compact`.

## 60 fps rules (v 2026.12.18-4)
- Animate only `transform` and `opacity`. No transitions on `filter`, `clip-path`, `box-shadow`, `border-radius` or mask on big surfaces; the scrim does the dimming.
- No live `backdrop-filter` on a surface that slides over a moving page (phone sheets, drawer, Notification Center are near-opaque). Glass stays on the small, still bars.
- Scroll and drag write CSS variables on the element that uses them (`#bar`, `#lt`, `#app`), never on `body`, and only when the value changes.
- Tabs are drawn once per data change (`renderGen` in app.js); switching back to a tab doesn't redraw it.
- Endless animations (pulse, orb, aurora) are transform/opacity only.
- Check with the Playwright perf scenario: 4× CPU slowdown, rAF frame times per animation.

## Plan calendar and gym routine (v 2026.12.19-4)

- **No full purple fills.** Max (19 Dec): nothing gets a completely purple background. Filled buttons and selected states use the neutral `--u-fill` (#5E5E68); violet stays for icons, lines and small text.
- **Kind colours** mark what a day is: bike `#A594FF`, gym `#FFB547`, run `#FF7BAC`, test `#D8FF4F`, rest `#8E8E98`. Planned = dashed ring in the kind colour, done = green icon only.
- **Plan = calendar.** Day strip (swipe, tap, hold and drag to swap within a week), month sheet behind the calendar button, one day in detail below: header, numbers, one widget per activity, plan and body folded, "More" for the full ride.
- **Gym routine** follows Max's screenshot: exercise card with picture tile, name, equipment · sets, then Set · kg · Reps · Rest. Start turns it into logging (inputs + done circle that starts the rest timer); Finish saves `coach.gymLog.<date>` and raises the weight when every set hit the top of the range.
