/* Max's training plan, Dec 2026 – Mar 2027.
   Everything the page decides comes from this file and the rules in app.js.
   To change the plan, edit the values here (GitHub → coach → plan.js → pencil icon). */
window.PLAN = {
  start: "2026-12-11",
  end: "2027-03-14",
  planFtp: 201, // FTP the week-1 watts were written for
  useIntervalsFtpFrom: "2026-12-18", // from this day on, watts use the FTP set in intervals.icu

  phases: [
    { from: "2026-12-11", to: "2026-12-20", name: "Re-entry", note: "Easy riding to wake the legs up. Ramp Test Thu 17 Dec sets your real FTP." },
    { from: "2026-12-21", to: "2027-01-17", name: "Block 1 · Aerobic base and sweet spot", note: "Easy week 11–17 Jan, retest Sat 16 Jan." },
    { from: "2027-01-18", to: "2027-02-14", name: "Block 2 · Threshold and VO2max", note: "Easy week 8–14 Feb, retest Sat 13 Feb." },
    { from: "2027-02-15", to: "2027-03-14", name: "Block 3 · Longer efforts", note: "Easy week 8–14 Mar, final test Sat 13 Mar." }
  ],

  // Week 1, day by day (watts here were written for FTP 201 before the test).
  week1: {
    "2026-12-11": { kind: "ride", hard: false, mins: 40, title: "Ride 40 min easy", lines: ["120–135 W, cadence 85–95.", "Travel day: keep it truly easy, just get the legs turning."] },
    "2026-12-12": { kind: "ride", hard: false, mins: 90, title: "Ride 90 min Zone 2", lines: ["125–145 W.", "In the last 15 min: 4×30 s fast spin (110+ rpm, same watts), 1 min easy between."] },
    "2026-12-13": { kind: "gym", gym: "C", sets: 2, hard: false, title: "Gym C · Upper strength + core (2 sets)", lines: ["2 sets per exercise. Stop each set 2–3 reps before failure.", "Shaking off the vacation, not chasing PRs."] },
    "2026-12-14": { kind: "gym", gym: "A", sets: 3, hard: false, title: "Gym A · Push (3 sets)", lines: ["Start weights from the Gym tab."] },
    "2026-12-15": { kind: "ride", hard: true, mins: 75, title: "Ride 75 min with 3×5 min", lines: ["15 min warm-up.", "3×5 min at 175–180 W, 3 min easy between.", "Zone 2 to finish."] },
    "2026-12-16": { kind: "gym", gym: "B", sets: 3, hard: false, title: "No ride · Gym B · Pull (evening)", lines: ["Eat a carb-rich dinner for tomorrow's test."] },
    "2026-12-17": { kind: "test", hard: true, mins: 30, title: "Zwift Ramp Test", lines: ["In Zwift: Training → Workouts → FTP Tests → Ramp Test.", "Go until you can't hold the target. Zwift sets your new FTP.", "Ride fresh, fan on, normal meal 2–3 h before, wear the HR strap.", "Afterwards: put the new FTP into intervals.icu (Settings → Ride → FTP)."] },
    "2026-12-18": { kind: "rest", hard: false, title: "Rest", lines: ["Optional 15 min mobility."] },
    "2026-12-19": { kind: "ride", hard: true, mins: 180, title: "Long ride 3 h Zone 2", lines: ["Zone 2 = 56–75% of your new FTP: {z2}.", "Eat 60–80 g carbs per hour from the 30-min mark."] },
    "2026-12-20": { kind: "gym", gym: "C", sets: 3, hard: false, title: "Gym C · Upper strength + core (3 sets)", lines: ["Full 3 sets."] }
  },

  // From 21 Dec: one row per week (Monday it starts). tue/thu = [reps, minutes, % FTP].
  weeks: [
    { mon: "2026-12-21", tue: [3, 12, 90], thu: [5, 3, 110], satH: 3 },
    { mon: "2026-12-28", tue: [3, 15, 90], thu: [6, 3, 110], satH: 3.5 },
    { mon: "2027-01-04", tue: [2, 25, 90], thu: [6, 3, 112], satH: 3.75 },
    { mon: "2027-01-11", easy: true, tue: [2, 10, 88], thu: [4, 2, 110], satTest: "Retest", sunRideH: 2 },
    { mon: "2027-01-18", tue: [3, 12, 95], thu: [5, 4, 108], satH: 3.5, satExtra: "include 2×15 min sweet spot (88–94%)" },
    { mon: "2027-01-25", tue: [3, 15, 95], thu: [5, 4, 110], satH: 4 },
    { mon: "2027-02-01", tue: [2, 20, 95], thu: [4, 5, 108], satH: 4, satExtra: "include 3×15 min tempo (76–87%)" },
    { mon: "2027-02-08", easy: true, tue: [2, 10, 90], thu: [4, 2, 110], satTest: "Retest", sunRideH: 2 },
    { mon: "2027-02-15", tue: [2, 20, 97], thuText: "30/30s: 3 sets of 8×30 s @ 130% ({w130}), 30 s easy between, 5 min easy between sets", satH: 4 },
    { mon: "2027-02-22", tue: [3, 15, 98], thu: [5, 4, 112], satH: 4.25, satExtra: "include 3×20 min tempo (76–87%)" },
    { mon: "2027-03-01", tue: [2, 20, 100], thu: [5, 5, 108], satH: 4.5 },
    { mon: "2027-03-08", easy: true, tue: [2, 10, 90], thu: [4, 2, 110], satTest: "Final test" }
  ],

  gym: {
    A: { name: "Gym A · Push", day: "Monday", items: [
      ["Incline chest press (machine)", "6–10", 77.5],
      ["Military press (barbell)", "6–10", 52.5],
      ["Chest press (machine)", "8–12", 75],
      ["Cable lateral raise (one arm)", "10–15", 6],
      ["Overhead cable triceps extension", "8–12", 27],
      ["Cable triceps pushdown", "10–15", 12.5, 2]
    ] },
    B: { name: "Gym B · Pull", day: "Wednesday", items: [
      ["Lat pulldown", "6–10", 89],
      ["Seated cable row", "8–12", 68],
      ["Face pull", "10–15", 37.5],
      ["Rear delt fly (dumbbells)", "12–15", 8, 2],
      ["EZ-bar curl", "6–10", 40],
      ["Incline hammer curl", "8–12", 18, 2]
    ] },
    C: { name: "Gym C · Upper strength + core", day: "Sunday", items: [
      ["Bench press (barbell)", "4–6", 80],
      ["Weighted pull-up", "5–8", "+10"],
      ["Machine back row", "8–10", 87],
      ["Smith-machine shoulder press", "8–10", 55],
      ["Chest fly (machine)", "10–15", 90, 2],
      ["Cable lateral raise", "12–15", 6, 2],
      ["Hanging leg raise", "10–15", "BW"],
      ["Side plank", "40 s per side", "BW", 2]
    ] }
  },

  nutrition: {
    rest: { label: "Rest or gym-only day", kcal: "2,700–2,900", protein: 160, carbs: "250–320", fat: "70–80" },
    ride: { label: "Interval or Zone 2 ride day", kcal: "3,300–3,600", protein: 160, carbs: "450–520", fat: "70–80" },
    long: { label: "Long ride day (2.5 h+)", kcal: "4,300–5,000", protein: 160, carbs: "700–850", fat: "80–90" }
  },

  // Recovery rules (from the plan). Normal RHR is taken from your own data.
  rules: {
    rhrAbove: 5,          // bpm above your normal resting HR (signal on its own)
    rhrWatch: 3,          // bpm above normal: signal when HRV is also low
    hrvDropPct: 15,       // HRV this % (or more) under your normal, and outside your usual range
    sleepMinH: 6.5,       // last night under this
    twoNightsMinH: 7,     // or two nights in a row under this
    feelMax: 4,           // feel 4/10 or lower
    readinessMin: 45,     // own readiness score under this (extra signal)
    fallbackRhr: 49
  }
};
