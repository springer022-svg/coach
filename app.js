/* Coach page: reads intervals.icu live with the API key stored on this device,
   applies the plan and the recovery rules from plan.js. No server, no tracking. */
(function () {
  "use strict";
  const P = window.PLAN;
  // Must match version.json and the ?v= on the files in index.html. Bump all three on every change.
  const BUILD = "2026.12.20-2";
  const API = "https://intervals.icu/api/v1/athlete/0";
  const LS = {
    key: "coach.key", ftp: "coach.ftp", gym: "coach.gym",
    check: (d) => "coach.checkin." + d, cache: "coach.cache", swap: (d) => "coach.swap." + d,
    log: (d) => "coach.log." + d
  };
  const $ = (id) => document.getElementById(id);
  const DAY = 86400000;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

  // ------------------------------------------------------------ helpers
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      if (k === "class") e.className = attrs[k];
      else if (k === "text") e.textContent = attrs[k];
      else e.setAttribute(k, attrs[k]);
    }
    for (const c of kids) if (c != null) e.append(c);
    return e;
  }
  const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); return n; };
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d, 12); };
  const addDays = (s, n) => ymd(new Date(parse(s).getTime() + n * DAY));
  const mondayOf = (s) => { const d = parse(s); const wd = (d.getDay() + 6) % 7; return addDays(s, -wd); };
  const fmtDate = (s, opt) => parse(s).toLocaleDateString("en-GB", opt || { weekday: "short", day: "numeric", month: "short" });
  const hm = (mins) => { mins = Math.round(mins); const h = Math.floor(mins / 60), m = mins % 60; return h ? (m ? `${h} h ${pad(m)}` : `${h} h`) : `${m} min`; };
  const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); if (!s.length) return null; const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const mean = (a) => { const s = a.filter((x) => x != null); return s.length ? s.reduce((x, y) => x + y, 0) / s.length : null; };
  const round = (x, d) => x == null ? null : Math.round(x * Math.pow(10, d || 0)) / Math.pow(10, d || 0);
  // Mornings finished before coach.state existed (older versions): take the newest finished check-in as the last morning.
  (function seedDayState() {
    try {
      const st = JSON.parse(localStorage.getItem("coach.state") || "{}");
      if (st.lastMorning) return;
      let best = null;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k.indexOf("coach.checkin.") !== 0) continue;
        const d = k.slice(14), c = JSON.parse(localStorage.getItem(k) || "null");
        if (!c || !c.morning || !c.morning.done || !/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
        if (!best || d > best.d) best = { d, at: c.morning.at || c.at || new Date(d + "T08:00:00").getTime() };
      }
      if (best) { st.lastMorning = best; localStorage.setItem("coach.state", JSON.stringify(st)); }
    } catch (e) { /* ignore */ }
  })();
  // Your day ends when you tap "Schlafen gehen" (good-night routine), not at midnight: until then "today" stays the day of your last morning.
  const today = () => {
    const r = ymd(new Date());
    try {
      const st = JSON.parse(localStorage.getItem("coach.state") || "{}"), m = st.lastMorning, n = st.lastNight;
      if (m && m.d < r && (!n || n.at < m.at) && Date.now() - m.at < 22 * 3600e3) return m.d;
    } catch (e) { /* ignore */ }
    return r;
  };

  // ------------------------------------------------------------ state
  const S = { wellness: {}, activities: [], events: [], avail: [], hrZ2: 159, ftpIntervals: null, weekOffset: 0, range: 90, loaded: false };

  function ftp() {
    const o = parseInt(localStorage.getItem(LS.ftp) || "", 10);
    if (o > 0) return o;
    if (today() < P.useIntervalsFtpFrom) return P.planFtp; // week 1 watts were written for this FTP
    return S.ftpIntervals || P.planFtp;
  }
  const W = (pct) => Math.round(ftp() * pct / 100);
  const z2 = () => `${W(56)}–${W(75)} W`;

  // ------------------------------------------------------------ plan engine
  // Weeks lost to time off push the rest of the plan back (see "Time off and limits").
  function shifted(d) {
    if (d < P.weeks[0].mon) return d;
    const off = missedBefore(mondayOf(d));
    const x = addDays(d, -7 * off);
    return x < P.weeks[0].mon ? P.weeks[0].mon : x;
  }
  function phaseOf(d) {
    const x = shifted(d);
    return P.phases.find((p) => x >= p.from && x <= p.to) || null;
  }
  function weekRow(d) {
    const mon = mondayOf(shifted(d));
    return P.weeks.find((w) => w.mon === mon) || null;
  }
  function fill(s) {
    return s.replace("{z2}", z2()).replace("{w130}", W(130) + " W");
  }

  function intervalRide(kind, spec, mins, easy) {
    const [reps, len, pct] = spec;
    const rec = kind === "vo2" ? `${len} min easy between` : "5 min easy between";
    return [
      "15 min warm-up, including 3×1 min building to the target.",
      `${reps}×${len} min @ ${pct}% FTP = ${W(pct)} W, ${rec}.`,
      `Rest of the ride in Zone 2 (${z2()}), 10 min easy cool-down.`,
      easy ? "Easy week: keep it controlled." : null
    ].filter(Boolean);
  }

  function testSession(label) {
    return { kind: "test", hard: true, mins: 30, title: `${label}: Zwift Ramp Test`, lines: [
      "In Zwift: Training → Workouts → FTP Tests → Ramp Test.",
      "Ride fresh, fan on, normal meal 2–3 h before, HR strap on.",
      "Afterwards: put the new FTP into intervals.icu (Settings → Ride → FTP). This page then updates all watts."
    ] };
  }

  function gymSession(g, sets, extra) {
    const G = P.gym[g];
    return { kind: "gym", gym: g, sets, hard: false, title: `${G.name} (${sets} sets)`, lines: [
      `${sets} working sets per exercise, see the Gym tab for weights.`, extra
    ].filter(Boolean) };
  }

  /** The session the plan itself generates for a date. */
  function generated(d) {
    if (d < P.start) return { kind: "free", hard: false, title: "Before the plan", lines: ["Plan starts Fri 11 Dec. Optional easy spin or rest."] };
    if (P.week1[d]) { const s = JSON.parse(JSON.stringify(P.week1[d])); s.lines = s.lines.map(fill); return s; }
    const wd = (parse(d).getDay() + 6) % 7; // 0 = Monday
    let w = weekRow(d);
    let after = false;
    if (!w) { w = P.weeks[P.weeks.length - 2]; after = true; } // after the plan: keep block-3 rhythm
    const sets = w.easy ? 2 : 3;
    const note = after ? "The 12-week plan is finished: this repeats the last build week until a new block is set." : null;
    let s;
    switch (wd) {
      case 0: s = gymSession("A", sets); break;
      case 1: s = { kind: "ride", hard: true, mins: 90, title: `Ride 90 min · ${w.tue[0]}×${w.tue[1]} min @ ${w.tue[2]}%`, lines: intervalRide("ss", w.tue, 90, w.easy) }; break;
      case 2: s = { kind: "ride+gym", gym: "B", sets, hard: false, mins: 90, title: `Ride 90 min Zone 2 + Gym B · Pull (${sets} sets)`, lines: [
        `Ride: 90 min Zone 2 (${z2()}) with 4×30 s fast spin (110+ rpm).`, "Evening: Gym B · Pull, weights in the Gym tab."] }; break;
      case 3:
        if (w.thuText) s = { kind: "ride", hard: true, mins: 75, title: "Ride 75 min · 30/30s", lines: ["15 min warm-up.", fill(w.thuText) + ".", `Rest in Zone 2 (${z2()}), 10 min cool-down.`] };
        else s = { kind: "ride", hard: true, mins: 75, title: `Ride 75 min · ${w.thu[0]}×${w.thu[1]} min @ ${w.thu[2]}%`, lines: intervalRide("vo2", w.thu, 75, w.easy) };
        break;
      case 4: s = { kind: "rest", hard: false, title: "Rest", lines: ["Full rest day. Optional 15 min mobility."] }; break;
      case 5:
        if (w.satTest && !after) s = testSession(w.satTest);
        else s = { kind: "ride", hard: true, mins: w.satH * 60, title: `Long ride ${hm(w.satH * 60)} Zone 2`, lines: [
          `Zone 2: ${z2()}${w.satExtra ? ", " + w.satExtra : ""}.`,
          "Eat 70–90 g carbs per hour from the 30-min mark; 500–750 ml fluid per hour indoors.",
          w.satH >= 3.5 ? "Indoors: split it into 2 Zwift routes or join a group ride. Outdoors is great if the weather allows." : null
        ].filter(Boolean) };
        break;
      case 6:
        s = gymSession("C", sets, w.sunRideH && !after ? `Plus ${w.sunRideH} h Zone 2 ride (${z2()}).` : "Optional 60 min recovery spin.");
        if (w.sunRideH && !after) { s.kind = "ride+gym"; s.mins = w.sunRideH * 60; }
        break;
    }
    if (note) s.lines.push(note);
    if (w.easy && !after) s.easyWeek = true;
    return s;
  }

  // ------------------------------------------------------------ time off and the intervals.icu calendar
  const MODES = {
    nobike: "No bike · gym and runs OK",
    gymonly: "Gym only",
    none: "No training"
  };
  const RANK = { nobike: 1, gymonly: 2, none: 3 };

  /** Time off entries: HOLIDAY / SICK / INJURED entries in the intervals.icu calendar. */
  function buildAvail() {
    S.avail = (S.events || []).filter((e) => ["HOLIDAY", "SICK", "INJURED"].includes(e.category)).map((e) => {
      const from = (e.start_date_local || "").slice(0, 10);
      let to = (e.end_date_local || e.start_date_local || "").slice(0, 10);
      if (e.end_date_local && to > from) to = addDays(to, -1); // intervals.icu end date is exclusive
      const m = /coach:(nobike|gymonly|none)/.exec(e.description || "");
      let mode = m ? m[1] : e.category !== "HOLIDAY" ? "none"
        : e.training_availability === "UNAVAILABLE" ? "none" : e.training_availability === "NORMAL" ? null : "nobike";
      return { id: e.id, from, to, mode, name: e.name || e.category, category: e.category };
    }).filter((a) => a.mode && a.from).sort((a, b) => a.from.localeCompare(b.from));
  }
  function availOn(d) {
    let best = null;
    for (const a of S.avail) if (d >= a.from && d <= a.to && (!best || RANK[a.mode] > RANK[best.mode])) best = a;
    return best;
  }
  /** A plan week counts as missed when 3 or more of its 4 ride days (Tue, Wed, Thu, Sat) are off the bike. */
  function missedWeek(mon) {
    let n = 0; for (const i of [1, 2, 3, 5]) if (availOn(addDays(mon, i))) n++;
    return n >= 3;
  }
  function missedBefore(mon) {
    let n = 0; for (let m = P.weeks[0].mon; m < mon; m = addDays(m, 7)) if (missedWeek(m)) n++;
    return n;
  }

  function stepPcts(steps, out) {
    for (const st of steps || []) {
      const pw = st.power;
      if (pw && pw.units === "%ftp") { if (pw.value != null) out.add(pw.value); if (pw.start != null) out.add(pw.start); if (pw.end != null) out.add(pw.end); }
      if (st.steps) stepPcts(st.steps, out);
    }
    return out;
  }
  /** Planned workouts in the intervals.icu calendar replace the generated session for that day. */
  function fromCalendar(d) {
    // workouts, plus a NOTE that names an FTP / ramp test (the test is often written as a note)
    const isTestNote = (e) => e.category === "NOTE" && /ramp|ftp[ -]?test/i.test(e.name || "");
    const evs = (S.events || []).filter((e) => (e.category === "WORKOUT" || isTestNote(e)) && (e.start_date_local || "").slice(0, 10) === d)
      .map((e) => isTestNote(e) ? Object.assign({}, e, { type: e.type || "VirtualRide", moving_time: e.moving_time || 30 * 60 }) : e);
    if (!evs.length) return null;
    let ride = false, run = false, gym = null, test = false, hard = false, mins = 0, sets = 3;
    const lines = [];
    for (const e of evs) {
      const type = e.type || "", name = e.name || type;
      if (/Ride/.test(type)) {
        ride = true; mins += e.moving_time ? e.moving_time / 60 : 60;
        if (/ramp|ftp test/i.test(name)) test = true;
        if (/sweet|threshold|vo2|interval|ramp|test|\d\s*[x×]\s*\d/i.test(name)) hard = true;
        if (e.moving_time && e.moving_time >= 150 * 60) hard = true; // long ride: checked like a key session
      } else if (/Run|Walk|Hike/.test(type)) { run = true; mins += e.moving_time ? e.moving_time / 60 : 40; }
      else if (/Weight/.test(type)) { const g = /Gym\s*([ABC])/i.exec(name); gym = g ? g[1].toUpperCase() : gym || "A"; if (/2 sets/i.test(name + (e.description || ""))) sets = 2; }
      lines.push((evs.length > 1 ? name + ": " : "") + (e.description ? "" : name));
      if (e.description) for (const l of e.description.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 12)) lines.push(l);
      const pcts = [...stepPcts(e.workout_doc && e.workout_doc.steps, new Set())].filter((x) => x >= 76).sort((a, b) => a - b);
      if (pcts.length) lines.push("Watts at FTP " + ftp() + ": " + pcts.map((x) => `${x}% = ${W(x)} W`).join(", ") + ".");
    }
    const title = evs.map((e) => e.name || e.type).join(" + ");
    const kind = test ? "test" : ride && gym ? "ride+gym" : ride ? "ride" : run ? "run" : gym ? "gym" : "other";
    if (gym) lines.push("Gym weights: see the Gym tab.");
    return { kind, hard, mins: Math.round(mins), gym, sets, title, lines: lines.filter(Boolean), fromCalendar: true,
      evs: evs.map((e) => ({ type: e.type || "", name: e.name || "", description: e.description || "", load: e.icu_training_load || null })) };
  }
  const base = (d) => fromCalendar(d) || generated(d);
  const hasBike = (s) => s.kind === "ride" || s.kind === "ride+gym" || s.kind === "test";

  /** Replaces what the time off doesn't allow. */
  function applyAvail(d, s, a) {
    const tag = `${MODES[a.mode]} (${fmtDate(a.from, { day: "numeric", month: "short" })} – ${fmtDate(a.to, { day: "numeric", month: "short" })})`;
    const hr = `Keep heart rate under ${S.hrZ2} bpm (easy).`;
    if (a.mode === "none") return { kind: "rest", hard: false, title: "Time off: no training", lines: ["Enjoy the break. The plan picks up again afterwards and moves later weeks back if needed."], adjusted: tag };
    if (!hasBike(s) && !(a.mode === "gymonly" && s.kind === "run")) return s; // allowed as planned
    const cardio = (mins, extra) => a.mode === "gymonly"
      ? { kind: "run", hard: false, mins, title: `${mins} min easy cardio in the gym`, lines: [`Rower, elliptical, gym bike or incline treadmill walk, ${mins} min in Zone 2.`, hr, extra].filter(Boolean) }
      : null;
    // Is this the first run of the break? Then keep it short.
    let first = true;
    for (let x = a.from; x < d; x = addDays(x, 1)) { const b = base(x); if (hasBike(b) || b.kind === "run") { first = false; break; } }
    const run = (mins, title, extra) => {
      if (first) mins = Math.min(mins, 30);
      return { kind: "run", hard: false, mins, title: first ? "Easy run 30 min" : title, lines: [
        first ? "First run in a while: keep it to 30 min, easy, flat route." : null, hr, extra,
        "If you have a gym bike, rower or elliptical: 45–60 min Zone 2 on it instead."].filter(Boolean) };
    };
    let r;
    if (s.kind === "ride+gym") {
      const g = gymSession(s.gym || "B", s.sets || 3, a.mode === "nobike" ? "Optional: 30 min easy run." : "Optional: 30 min easy cardio on a machine.");
      r = g;
    } else if (s.kind === "test") {
      r = cardio(30, "The FTP test moves to after the break.") || run(30, "Easy run 30 min", "The FTP test moves to after the break.");
    } else if (s.mins >= 150) {
      r = cardio(60, "Or a long walk / hike outdoors.") || run(45, "Long easy day: run 45 min or hike 90 min", "Or hike / brisk walk for 90 min.");
    } else if (s.hard) {
      const wd = (parse(d).getDay() + 6) % 7;
      r = cardio(45) || (wd === 1 ? run(40, "Easy run 40 min + 6×20 s strides", "At the end: 6×20 s relaxed fast strides, walk back between.") : run(45, "Easy run 45 min"));
    } else {
      r = cardio(40) || run(35, "Easy run 35 min");
    }
    r.adjusted = tag;
    return r;
  }

  /** First hard bike session after 7+ days off the bike: two thirds of the intervals. */
  function reentry(d, s) {
    if (!s.hard || s.kind === "test" || !(s.kind === "ride" || s.kind === "ride+gym")) return s;
    for (let i = 1; i <= 6; i++) {
      const x = addDays(d, -i);
      if (!availOn(x)) { if (base(x).hard && hasBike(base(x))) return s; continue; }
      let n = 0; for (let y = x; availOn(y) && n < 60; y = addDays(y, -1)) n++;
      if (n < 7) return s;
      return Object.assign({}, s, { title: "Re-entry: " + s.title, lines: [`First hard ride after ${n} days off the bike: do only two thirds of the intervals (e.g. 2 instead of 3) and stop if the watts feel wrong.`].concat(s.lines), adjusted: "Back after time off" });
    }
    return s;
  }

  /** The planned session for a date from the plan and calendar, before your own changes. */
  function plannedRaw(d) {
    let s = base(d);
    const a = availOn(d);
    if (a) s = applyAvail(d, s, a); else s = reentry(d, s);
    return s;
  }
  /** The planned session for a date, including a change you made yourself ("Change day"). */
  function planned(d) { return applySwap(d, plannedRaw(d)); }

  // ------------------------------------------------------------ your own day changes
  const SWAPS = [
    ["rest", "Rest day", () => ({ kind: "rest", hard: false, title: "Rest day", lines: ["Full rest day. Optional 15 min mobility."] })],
    ["indoor60", "Indoor: 60 min Zone 2", () => ({ kind: "ride", hard: false, mins: 60, title: "Indoor 60 min Zone 2", lines: [`Zone 2 only: ${z2()}. Cadence 85–95 rpm.`, "No intervals."] })],
    ["indoor90", "Indoor: 90 min Zone 2", () => ({ kind: "ride", hard: false, mins: 90, title: "Indoor 90 min Zone 2", lines: [`Zone 2 only: ${z2()}. Cadence 85–95 rpm.`, "Optional: 4×30 s fast spin (110+ rpm)."] })],
    ["gymA", "Gym A · Push", () => gymSession("A", 3)],
    ["gymB", "Gym B · Pull", () => gymSession("B", 3)],
    ["gymC", "Gym C · Upper body + core", () => gymSession("C", 3)],
    ["run", "Easy run 40 min", () => ({ kind: "run", hard: false, mins: 40, title: "Easy run 40 min", lines: [`Keep heart rate under ${S.hrZ2} bpm (easy).`, "Flat route."] })]
  ];
  // A session you build yourself: type, duration, intensity, gym day, note. Stored in the swap code as "c:{json}".
  const INT = {
    rec: { name: "Recovery", lo: 45, hi: 55 }, z2: { name: "Zone 2", lo: 56, hi: 75 }, tempo: { name: "Tempo", lo: 76, hi: 87 },
    ss: { name: "Sweet spot", lo: 88, hi: 94 }, thr: { name: "Threshold", lo: 95, hi: 105 }, vo2: { name: "VO2max", lo: 106, hi: 120 }
  };
  const RUN_INT = { rec: "Very easy", z2: "Easy", tempo: "Tempo", thr: "Intervals", vo2: "Intervals" };
  const clampN = (x, a, b) => Math.max(a, Math.min(b, x));
  const customCode = (c) => "c:" + JSON.stringify(c);
  const customOf = (code) => { if (!code || code.indexOf("c:") !== 0) return null; try { return JSON.parse(code.slice(2)); } catch (e) { return null; } };
  function customSession(c) {
    const m = clampN(Math.round(c.m || 60), 10, 600), i = INT[c.i] ? c.i : "z2", I = INT[i], note = (c.n || "").trim();
    let s;
    if (c.t === "rest") s = { kind: "rest", hard: false, title: "Rest day", lines: ["Full rest day. Optional 15 min mobility."] };
    else if (c.t === "gym") { s = gymSession(P.gym[c.g] ? c.g : "A", c.sets === 2 ? 2 : 3); }
    else if (c.t === "other") s = { kind: "other", hard: false, mins: m, title: (note || "Other training") + " · " + hm(m), lines: [] };
    else if (c.t === "run") {
      const hard = i === "thr" || i === "vo2";
      s = { kind: "run", hard, mins: m, title: `Run ${hm(m)} · ${RUN_INT[i] || "Easy"}`, lines: i === "tempo"
        ? ["15 min easy, then 2×10 min comfortably hard (you can still say short sentences), 10 min easy."]
        : hard ? [`15 min easy, then ${clampN(Math.floor((m - 25) / 5), 3, 8)}×3 min hard with 2 min jog between, 10 min easy.`]
        : [`Keep heart rate under ${S.hrZ2} bpm (easy).`, "Flat route."] };
    } else {
      const out = c.t === "out", watts = `${W(I.lo)}–${W(I.hi)} W`;
      const block = { tempo: [20, 5, Math.round((m - 25) / 25), 1, 4], ss: [12, 5, Math.floor((m - 25) / 17), 1, 5], thr: [8, 4, Math.floor((m - 25) / 12), 1, 5], vo2: [4, 4, Math.floor((m - 30) / 8), 2, 6] }[i];
      const lines = [];
      if (!block) lines.push(i === "rec" ? `Whole ride very easy: ${watts}, light gear, high cadence.` : `Zone 2 only: ${z2()}. Cadence 85–95 rpm.`);
      else {
        const [len, gap, n, lo, hi] = block, reps = clampN(n, lo, hi);
        lines.push("15 min warm-up, including 3×1 min building to the target.", `${reps}×${len} min ${I.name.toLowerCase()} @ ${I.lo}–${I.hi}% FTP = ${watts}, ${gap} min easy between.`, `Rest of the ride in Zone 2 (${z2()}), 10 min easy cool-down.`);
        if (out) lines.push("Outdoors: do the efforts on a flat road or a steady climb without junctions.");
      }
      if (m >= 90) lines.push("Eat 60–90 g carbs per hour from the 30-min mark.");
      s = { kind: "ride", hard: !!block && i !== "tempo" || m >= 150, mins: m, title: `${out ? "Outdoor" : "Indoor"} ${hm(m)} · ${I.name}`, lines };
    }
    if (note && c.t !== "other") s.lines.push("Note: " + note);
    s.custom = true;
    return s;
  }
  function swapOf(d) { try { return JSON.parse(localStorage.getItem(LS.swap(d)) || "null"); } catch (e) { return null; } }
  function swapSession(d, code) {
    if (code.startsWith("day:")) return plannedRaw(code.slice(4));
    const c = customOf(code); if (c) return customSession(c);
    const o = SWAPS.find((x) => x[0] === code); return o ? o[2]() : null;
  }
  function applySwap(d, s) {
    const o = swapOf(d); if (!o) return s;
    const n = swapSession(d, o.to); if (!n) return s;
    const r = JSON.parse(JSON.stringify(n));
    r.adjusted = o.easedBy ? `Made easy because ${fmtDate(o.easedBy, { weekday: "long" })} is now hard (planned: ${s.title})`
      : o.log ? `Moved here because you skipped it on ${fmtDate(o.auto, { weekday: "long" })} (planned: ${s.title})`
      : o.to.startsWith("day:") ? `Swapped by you with ${fmtDate(o.to.slice(4))} (planned: ${s.title})` : `Changed by you (planned: ${s.title})`;
    r.swapped = true; r.origTitle = s.title; r.fromCalendar = false;
    return r;
  }
  function setSwap(d, code) {
    const prev = swapOf(d);
    if (prev && prev.moved) { const m = swapOf(prev.moved); if (m && m.auto === d) localStorage.removeItem(LS.swap(prev.moved)); }
    if (prev && prev.eased) { const m = swapOf(prev.eased); if (m && m.easedBy === d) setSwap(prev.eased, null); }
    if (prev && prev.auto) { const o = swapOf(prev.auto); if (o && o.moved === d) localStorage.setItem(LS.swap(prev.auto), JSON.stringify(Object.assign({}, o, { moved: undefined }))); localStorage.removeItem(LS.swap(d)); if (!code) return; }
    else if (prev && prev.to.startsWith("day:")) localStorage.removeItem(LS.swap(prev.to.slice(4)));
    if (!code) { localStorage.removeItem(LS.swap(d)); return; }
    localStorage.setItem(LS.swap(d), JSON.stringify({ to: code, at: Date.now() }));
    if (code.startsWith("day:")) { const o = code.slice(4), po = swapOf(o); if (po && po.to.startsWith("day:") && po.to.slice(4) !== d) localStorage.removeItem(LS.swap(po.to.slice(4))); localStorage.setItem(LS.swap(o), JSON.stringify({ to: "day:" + d, at: Date.now() })); }
  }

  // ------------------------------------------------------------ recovery rules
  function baselineRhr(d) {
    const vals = [];
    for (let i = 1; i <= 28; i++) { const w = S.wellness[addDays(d, -i)]; if (w && w.restingHR) vals.push(w.restingHR); }
    return vals.length >= 5 ? median(vals) : P.rules.fallbackRhr;
  }
  // Own sleep score from the sync lives in the custom field CoachSleep; sleepScore holds Google's score if logged.
  const num = (v) => (v == null || v === "" || !isFinite(Number(v))) ? null : Number(v);
  const sleepScoreOf = (w) => w ? (num(w.CoachSleep) != null ? num(w.CoachSleep) : num(w.sleepScore)) : null;
  function sleepH(d) { const w = S.wellness[d]; return w && w.sleepSecs ? w.sleepSecs / 3600 : null; }
  function checkin(d) { try { return JSON.parse(localStorage.getItem(LS.check(d)) || "null"); } catch (e) { return null; } }

  /** Returns {level: 'go'|'easy'|'rest'|'stop', reasons:[], info:[]} */
  function assess(d) {
    const R = P.rules, w = S.wellness[d] || {}, c = checkin(d) || {};
    const reasons = [], info = [];
    if (c.sick === "below") return { level: "stop", reasons: ["Fever, chest symptoms or sick below the neck: no training until you have been symptom-free for 24 hours."], info };
    const base = baselineRhr(d);
    let signals = 0;
    // HRV: below your usual range and clearly under your normal
    const hn = hrvNorm(d), hrv = num(w.hrv);
    const hrvLow = hn && hrv != null && hrv < hn.lo && hrv <= hn.med * (1 - R.hrvDropPct / 100);
    const rhrUp = w.restingHR != null ? w.restingHR - base : null;
    if (w.restingHR != null) {
      if (rhrUp >= R.rhrAbove) { reasons.push(`Resting HR ${w.restingHR}, that is ${round(rhrUp)} above normal (${round(base)}).`); signals++; }
      else if (rhrUp >= R.rhrWatch && hrvLow) { reasons.push(`Resting HR ${w.restingHR}, that is ${round(rhrUp)} above normal (${round(base)}), plus a low HRV.`); signals++; }
      else if (rhrUp >= 2) info.push(`Resting HR ${w.restingHR}, that is ${round(rhrUp)} above normal (${round(base)}). Check again tomorrow: it counts as a signal from +${R.rhrAbove}, or from +${R.rhrWatch} with a low HRV.`);
    } else info.push("No resting HR for today yet.");
    // HRV and readiness count as one signal together (readiness is half HRV)
    let rec = false;
    if (hrvLow) { reasons.push(`HRV ${Math.round(hrv)} ms, that is ${Math.round((1 - hrv / hn.med) * 100)} % below your normal of ${Math.round(hn.med)} ms.`); rec = true; }
    if (w.readiness != null && w.readiness < R.readinessMin) { reasons.push(`Readiness ${Math.round(w.readiness)} is low (under ${R.readinessMin}).`); rec = true; }
    if (rec) signals++;
    const sl = sleepH(d), sl1 = sleepH(addDays(d, -1));
    if (sl != null) {
      if (sl < R.sleepMinH) { reasons.push(`Only ${hm(sl * 60)} of sleep (under ${R.sleepMinH} h).`); signals++; }
      else if (sl < R.twoNightsMinH && sl1 != null && sl1 < R.twoNightsMinH) { reasons.push(`Two short nights in a row (${hm(sl1 * 60)} and ${hm(sl * 60)}).`); signals++; }
    } else info.push("No sleep data for last night yet.");
    if (c.sleepFeel != null && c.sleepFeel <= 2 && !reasons.some((x) => /sleep|short nights/i.test(x))) { reasons.push(`You rated your sleep ${c.sleepFeel}/5.`); signals++; }
    if (c.feel != null && c.feel <= R.feelMax) { reasons.push(`You feel ${c.feel}/10.`); signals++; }
    if (c.sore) { reasons.push("Heavy legs on the stairs."); signals++; }
    if (c.sick === "above") return { level: "rest", reasons: ["A cold, but only above the neck."].concat(reasons), info, signals: signals + 1 };
    if (signals >= 2) return { level: "rest", reasons, info, signals };
    if (signals === 1) return { level: "easy", reasons, info, signals };
    return { level: "go", reasons, info, signals };
  }

  /** Applies the swap rules to the planned session. */
  function decide(d) {
    const plan = planned(d);
    const a = assess(d);
    let s = plan, changed = false;
    if (a.level === "stop") {
      s = { kind: "rest", hard: false, title: "No training today", lines: ["Rest until you have been symptom-free for 24 hours.", "Don't make up missed sessions, just carry on with the plan."] }; changed = true;
    } else if (a.level === "rest" && plan.kind !== "rest") {
      s = { kind: "rest", hard: false, title: "Rest day", lines: ["Two warning signals or sick: rest today.", "Don't make up missed sessions, just carry on with the plan."] }; changed = true;
    } else if (a.level === "easy" && plan.hard) {
      const sleepOnly = a.reasons.length === 1 && /sleep|short nights/i.test(a.reasons[0]);
      if (plan.kind === "ride" && plan.mins >= 150) {
        s = { kind: "ride", hard: false, mins: 90, title: "Swapped to easy: 90 min Zone 2", lines: [`Zone 2 only: ${z2()}. No surges.`, "Do the long ride on another day this week when you feel good."] };
      } else {
        s = { kind: "ride", hard: false, mins: 60, title: "Swapped to easy: 45–60 min Zone 2", lines: [`Zone 2 only: ${z2()}. No intervals.`,
          plan.kind === "test" ? "Move the FTP test to the next day you feel good." :
          sleepOnly ? "Alternative after a short night: the planned session with a third fewer intervals." : "If you feel worse, rest instead."] };
      }
      changed = true;
    }
    const c = checkin(d) || {};
    let kept = false;
    const sug = s;
    if (changed && c.choice === "keep" && a.level !== "stop") { s = plan; changed = false; kept = true; }
    return { plan, s, a, changed, kept, sug, suggested: changed || kept };
  }

  // ------------------------------------------------------------ API
  async function api(path, opts) {
    const key = localStorage.getItem(LS.key);
    // activity endpoints live at /api/v1/activity/{id}, not under the athlete
    const res = await fetch((path.indexOf("/activity/") === 0 ? "https://intervals.icu/api/v1" : API) + path, Object.assign({}, opts, {
      headers: Object.assign({ Authorization: "Basic " + btoa("API_KEY:" + key), Accept: "application/json" }, (opts && opts.headers) || {})
    }));
    if (res.status === 401 || res.status === 403) { const e = new Error("auth"); e.auth = true; throw e; }
    if (!res.ok) throw new Error("intervals.icu answered " + res.status);
    const t = await res.text();
    return t ? JSON.parse(t) : null;
  }

  async function load(quiet) {
    const t = today();
    if (!quiet) status("Loading data from intervals.icu…");
    const oldest = addDays(t, -370);
    try {
      const [well, acts, ath, evs, pc] = await Promise.all([
        api(`/wellness?oldest=${oldest}&newest=${t}`),
        api(`/activities?oldest=${addDays(t, -400)}&newest=${t}`),
        api(""),
        api(`/events?oldest=${addDays(t, -90)}&newest=${addDays(t, 200)}`),
        api(`/power-curves?type=Ride&curves=1y,84d`).catch(() => null)
      ]);
      S.athlete = ath ? { sportSettings: ath.sportSettings, icu_weight: ath.icu_weight, icu_resting_hr: ath.icu_resting_hr } : null;
      S.curves = {};
      for (const c of (pc && pc.list) || []) S.curves[c.id] = { secs: c.secs, watts: c.watts || c.values, activity_id: c.activity_id, powerModels: c.powerModels };
      S.events = evs || [];
      buildAvail();
      S.wellness = {};
      for (const w of well || []) S.wellness[w.id] = cleanWellness(w);
      S.activities = (acts || []).sort((a, b) => (b.start_date_local || "").localeCompare(a.start_date_local || ""));
      const ride = ((ath && ath.sportSettings) || []).find((s) => (s.types || []).includes("Ride"));
      S.ftpIntervals = ride && ride.ftp ? ride.ftp : null;
      fillStravaStubs();
      autoSkip();
      const runS = ((ath && ath.sportSettings) || []).find((x) => (x.types || []).includes("Run"));
      if (runS && runS.hr_zones && runS.hr_zones[1]) S.hrZ2 = runS.hr_zones[1];
      S.loaded = true;
      try { localStorage.setItem(LS.cache, JSON.stringify({ at: Date.now(), wellness: S.wellness, activities: S.activities.map(slimAct), ftp: S.ftpIntervals, events: S.events, hrZ2: S.hrZ2, athlete: S.athlete, curves: S.curves })); } catch (e) { /* storage full: fine */ }
      status("");
    } catch (e) {
      if (e.auth) { localStorage.removeItem(LS.key); showLogin("intervals.icu did not accept the key. Please paste it again."); return false; }
      const c = readCache();
      status(c ? `Offline or intervals.icu not reachable. Data as of ${new Date(c.at).toLocaleString("en-GB")}.` : "intervals.icu is not reachable. Check your connection and reload the data.");
    }
    return true;
  }
  // only the fields the page uses go into the offline copy
  const KEEP = ["id", "start_date_local", "type", "name", "description", "moving_time", "elapsed_time", "distance", "trainer", "average_heartrate", "max_heartrate", "total_elevation_gain", "calories", "average_cadence", "icu_weighted_avg_watts", "icu_average_watts", "icu_training_load", "icu_intensity", "icu_rolling_ftp", "icu_ftp", "average_speed", "gear", "device_name", "kg_lifted", "icu_efficiency_factor", "external_id", "source", "icu_zone_times", "icu_hr_zone_times", "decoupling", "icu_variability_index", "icu_rpe"];
  // intervals.icu hides activities it got from Strava (only id + date come through). Zwift rides arrive directly,
  // so a Strava activity is almost always a Bevel gym session: on a gym day it counts as that session.
  function fillStravaStubs() {
    for (const a of S.activities) {
      if (a.type || String(a.source || "").toUpperCase() !== "STRAVA") continue;
      const d = (a.start_date_local || "").slice(0, 10), k = d ? planned(d).kind : "";
      a.type = k === "gym" || k === "ride+gym" ? "WeightTraining" : "Workout";
      a.name = a.type === "WeightTraining" ? "Gym session" : "Strava session";
      a.fromStrava = true;
    }
  }
  function slimAct(a) { const o = {}; for (const k of KEEP) if (a[k] != null) o[k] = k === "description" ? String(a[k]).slice(0, 4000) : a[k]; return o; }
  // intervals.icu can hold "NaN" for a cleared value: treat anything that isn't a real number as empty.
  function cleanWellness(w) {
    const out = {};
    for (const k in w) {
      let v = w[k];
      if (typeof v === "string" && k !== "id" && k !== "comments" && k !== "updated" && /^\s*(NaN|-?Infinity|null)?\s*$/i.test(v)) v = null;
      if (typeof v === "number" && !isFinite(v)) v = null;
      out[k] = v;
    }
    return out;
  }
  function readCache() {
    try {
      const c = JSON.parse(localStorage.getItem(LS.cache) || "null");
      if (c) { S.wellness = {}; for (const k in (c.wellness || {})) S.wellness[k] = cleanWellness(c.wellness[k]); S.activities = c.activities || []; S.ftpIntervals = c.ftp || null; S.events = c.events || []; S.hrZ2 = c.hrZ2 || 159; S.athlete = c.athlete || null; S.curves = c.curves || {}; buildAvail(); S.loaded = true; }
      return c;
    } catch (e) { return null; }
  }
  function status(t) { $("status").textContent = t; }

  // ------------------------------------------------------------ render: today
  const BADGE = { go: ["As planned", "good"], easy: ["Swapped to easy", "warn"], rest: ["Rest day", "bad"], stop: ["No training", "bad"] };

  function renderToday() {
    const d = today();
    const ph = phaseOf(d);
    const w = weekRow(d);
    const off = d >= P.weeks[0].mon ? missedBefore(mondayOf(d)) : 0;
    const av = availOn(d);
    $("phase").textContent = av ? "Time off" : ph ? ph.name + (w && w.easy ? " · easy week" : "") : "";
    $("today-date").textContent = "Today";
    renderRings(d);
    renderMonitor(d);

    const r = decide(d);
    let [label, cls] = BADGE[r.a.level];
    if (r.a.level === "easy" && !r.changed) label = r.plan.kind === "rest" ? "Rest day" : "OK: today is easy anyway";
    if (r.kept) { label = "Plan kept (your choice)"; cls = "warn"; }
    else if ((r.a.level === "go") && r.plan.kind === "rest") label = "Rest day";
    else if (r.a.level === "go" && r.plan.hard && r.a.info.length) label = "Go (no recovery data yet)";
    const b = $("verdict-badge"); b.textContent = label; b.className = "badge " + cls;
    window.FX.words($("session-title"), r.s.title, "today-title");
    // compact chips on the card, full text in the sheet
    const chips = clear($("session-chips"));
    const chip = (t, c) => chips.append(el("span", { class: "chip" + (c ? " " + c : ""), text: t }));
    if (r.s.mins) chip(hm(r.s.mins), "c-time");
    const wm = (r.s.lines.join(" ").match(/(\d{2,3})(?:–(\d{2,3}))? W/) || []);
    if (wm[0] && hasBike(r.s)) chip(wm[0], "c-watt");
    if (r.s.kind === "gym" || r.s.kind === "ride+gym") chip("Gym", "c-gym");
    if (r.s.adjusted) chip("Adjusted", "c-adj");
    // done or still open: the activity of the day counts when it matches the planned kind
    const ds = doneState(d, r.s), hero = $("verdict");
    hero.classList.toggle("isdone", ds.state === "ok");
    hero.classList.toggle("isrest", ds.state === "rest");
    const st = $("today-status");
    window.FX.swapText(st, ds.state === "ok" ? "Done" : ds.state === "skip" ? "Skipped" : ds.state === "part" ? "Partly done" : ds.state === "rest" ? "Rest day" : "Open");
    st.className = "th-st " + ds.state;
    // the day's training just got done: a small celebration, once
    if (ds.state === "ok" && lastToday.d === d && lastToday.state && lastToday.state !== "ok") window.FX.confettiFrom(hero);
    lastToday.d = d; lastToday.state = ds.state;
    clear($("today-ic")).append(icon(kindIcon(r.s)));
    const dn = clear($("today-done"));
    const shown = dayActs(d);
    dn.classList.toggle("hidden", !shown.length);
    for (const a of shown.slice(0, 3)) {
      const mins = (a.moving_time || a.elapsed_time || 0) / 60;
      const bits = [hm(mins)]; if (a.distance) bits.push(de(round(a.distance / 1000, 1)) + " km"); if (a.icu_training_load) bits.push(a.icu_training_load + " load");
      const row = el("button", { type: "button", class: "th-done" }, el("span", { class: "ck", text: "✓" }), el("span", null, el("b", { text: a.name || a.type }), document.createTextNode(" · " + bits.join(" · "))));
      row.addEventListener("click", (e) => { e.stopPropagation(); openAct(a); });
      dn.append(row);
    }
    // before the session: change it; once done (or skipped): edit what you actually did
    const after = ds.state === "ok" || ds.state === "skip" || ds.state === "part";
    const tc = $("today-change"); tc.dataset.log = after ? "1" : "";
    if (tc.textContent !== (after ? "Edit what you did" : "Change training")) window.FX.swapText(tc, after ? "Edit what you did" : "Change training");
    const lg = loggedSession(d);
    if (lg) dn.classList.remove("hidden"), dn.prepend(el("div", { class: "th-done" }, el("span", { class: "ck", text: "✓" }), el("span", null, el("b", { text: lg.title }), document.createTextNode(" · logged by you"))));
    const mini = $("swap-mini");
    if (r.a.reasons.length) { mini.classList.remove("hidden"); mini.textContent = (r.changed ? "Changed: " : "Heads-up: ") + r.a.signals + (r.a.signals > 1 ? " recovery signals" : " recovery signal"); }
    else mini.classList.add("hidden");
    renderSessionSheet(d, r, ds);

    renderTiles(d);
    renderCheckin(d);
    renderRoutineCard();
    renderMinis(d, r.s);
    renderLastAct();
  }

  // ------------------------------------------------------------ session sheet ("Details"): numbers, icons and small widgets
  const ZCOL = (p) => p <= 55 ? "z1" : p <= 75 ? "z2" : p <= 90 ? "z3" : p <= 105 ? "z4" : "z5";
  const ZNAME = { z1: "Recovery", z2: "Zone 2", z3: "Tempo / sweet spot", z4: "Threshold", z5: "VO2max" };
  /** intervals.icu workout text ("Warmup / - 15m ramp 50-62% / 3x / - 12m 90%") -> blocks; anything else -> notes. */
  function parseWorkout(text) {
    const blocks = [], notes = [];
    let label = "", reps = 1, cur = null;
    const dur = (t) => { const m = /^(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+)s)?$/.exec(t); return m && (m[1] || m[2] || m[3]) ? (+(m[1] || 0)) * 60 + (+(m[2] || 0)) + (+(m[3] || 0)) / 60 : null; };
    for (const raw of String(text || "").split("\n")) {
      const l = raw.trim();
      if (!l) { cur = null; reps = 1; continue; }
      const rep = /^(\d+)\s*[x×]$/i.exec(l);
      if (rep) { reps = +rep[1]; cur = null; continue; }
      const st = /^-\s*(\S+)\s+(ramp\s+)?(\d+)(?:\s*-\s*(\d+))?\s*%/i.exec(l);
      if (st && dur(st[1]) != null) {
        if (!cur) { cur = { label: label || (reps > 1 ? "Intervals" : ""), reps, steps: [] }; blocks.push(cur); label = ""; }
        cur.steps.push({ min: dur(st[1]), lo: +st[3], hi: st[4] ? +st[4] : +st[3], ramp: !!st[2] });
        continue;
      }
      if (/^[A-Za-zÄÖÜäöü][\w\s/-]{0,24}$/.test(l) && !/[.,:]/.test(l)) { label = l; cur = null; continue; }
      notes.push(l);
    }
    if (label) notes.unshift(label);
    return { blocks, notes };
  }
  /** "Bench press 4-6 @ 80 kg, weighted pull-up 5-8 @ +10 kg" -> exercise rows */
  function parseLifts(text) {
    const rows = [], other = [];
    for (const part of String(text || "").split(/[,;\n]|\.\s+/).map((x) => x.trim().replace(/\.$/, "")).filter(Boolean)) {
      const m = /^(.+?)\s+((?:\d+\s*x\s*)?\d+(?:\s*-\s*\d+)?)\s*@\s*(\+?\d+(?:[.,]\d+)?\s*kg)$/i.exec(part);
      if (m) rows.push({ name: m[1].replace(/^[a-z]/, (c) => c.toUpperCase()), reps: m[2].replace(/\s+/g, "").replace("-", "–"), kg: m[3].replace(/\s+/g, " ") });
      else if (!/^(full )?\d+ sets( each)?$/i.test(part) && !/@/.test(part)) other.push(part.replace(/^[a-z]/, (c) => c.toUpperCase()));
    }
    rows.other = other;
    return rows;
  }
  const W2 = (lo, hi) => lo === hi ? W(lo) + " W" : `${W(lo)}–${W(hi)} W`;
  function ssCard(title, ...kids) { return el("div", { class: "ss-card" }, title ? el("p", { class: "ss-h", text: title }) : null, ...kids.filter(Boolean)); }
  function ssRow(ic, main, side, cls) { return el("div", { class: "ss-row" + (cls ? " " + cls : "") }, el("span", { class: "ss-ri" }, icon(ic)), el("span", { class: "ss-rt", text: main }), side ? el("span", { class: "ss-rv", text: side }) : null); }
  function ssStat(ic, v, unit, k, cls) { return el("div", { class: "ss-st" + (cls ? " " + cls : "") }, el("span", { class: "ss-si" }, icon(ic)), el("b", null, el("span", { text: v }), unit ? el("small", { text: " " + unit }) : null), el("span", { class: "ss-sk", text: k })); }

  function renderSessionSheet(d, r, ds) {
    const s = r.s;
    clear($("ss-ic")).append(icon(kindIcon(s)));
    $("ss-title").textContent = s.title;
    const st = ds.state === "ok" ? "Done" : ds.state === "skip" ? "Rest day" : ds.state === "part" ? "Partly done" : s.kind === "rest" ? "Rest day" : "Planned";
    $("ss-sub").textContent = fmtDate(d, { weekday: "long" }) + " · " + st;
    sessionBody(d, r, clear($("ss-body")), true);
  }
  /** The session as tiles and rows; used in the Details sheet and in an opened Plan row. */
  function sessionBody(d, r, body, recovery) {
    const s = r.s;

    // structure: from the calendar workout when there is one, else from the plan text
    const text = (s.evs || []).map((e) => e.description).join("\n");
    const wk = parseWorkout(text);
    const lifts = parseLifts(text);
    let notes = s.evs ? (lifts.length ? lifts.other : wk.notes) : s.lines.slice();
    if (s.evs) for (const e of s.evs) if (!e.description && s.evs.length > 1) notes.unshift(e.name);
    notes = notes.filter((n) => !/^watts at ftp|^gym weights: see/i.test(n));

    // the numbers
    const stats = el("div", { class: "ss-stats" });
    if (s.mins) stats.append(ssStat("clock", hm(s.mins), "", "Duration"));
    const allSteps = wk.blocks.flatMap((b) => b.steps);
    const main = allSteps.length ? allSteps.reduce((a, b) => (b.min * (b.hi + b.lo) > a.min * (a.hi + a.lo) ? b : a)) : null;
    const wm = (s.lines.join(" ").match(/(\d{2,3})(?:–(\d{2,3}))? W/) || []);
    if (main && hasBike(s)) stats.append(ssStat("bike", W2(main.lo, main.hi).replace(" W", ""), "W", ZNAME[ZCOL(main.hi)]));
    else if (wm[0] && hasBike(s)) stats.append(ssStat("bike", wm[0].replace(" W", ""), "W", "Target"));
    const load = (s.evs || []).reduce((a, e) => a + (e.load || 0), 0);
    if (load) stats.append(ssStat("flame", String(load), "", "Load"));
    if (s.gym) stats.append(ssStat("gym", String(s.sets || 3), "sets", "Gym " + s.gym));
    if (lifts.length) stats.append(ssStat("info", String(lifts.length), "", "Exercises"));
    if (stats.children.length) body.append(stats);

    // the workout as a bar + one row per block
    if (wk.blocks.length && hasBike(s)) {
      const tot = wk.blocks.reduce((a, b) => a + b.reps * b.steps.reduce((x, y) => x + y.min, 0), 0) || 1;
      const bar = el("div", { class: "ss-bar", "aria-hidden": "true" });
      for (const b of wk.blocks) for (let i = 0; i < b.reps; i++) for (const x of b.steps) {
        const seg = el("i", { class: ZCOL(x.hi) });
        seg.style.flexGrow = String(x.min / tot * 100); seg.style.height = Math.max(22, Math.min(100, (x.ramp ? x.lo : x.hi) / 1.2)) + "%";
        bar.append(seg);
      }
      const rows = wk.blocks.map((b) => {
        const steps = b.steps.map((x) => `${hm(x.min)} · ${W2(x.lo, x.hi)}`).join("  /  ");
        const r0 = el("div", { class: "ss-row" }, el("span", { class: "ss-dot " + ZCOL(Math.max(...b.steps.map((x) => x.hi))) }),
          el("span", { class: "ss-rt", text: (b.reps > 1 ? b.reps + " × " : "") + (b.label || "Block").replace(/^warmup$/i, "Warm-up").replace(/^cooldown$/i, "Cool-down") }),
          el("span", { class: "ss-rv", text: steps }));
        return r0;
      });
      body.append(ssCard("Workout", bar, ...rows));
    }
    if (lifts.length) body.append(ssCard("Exercises", ...lifts.map((x) => el("div", { class: "ss-row" }, el("span", { class: "ss-ri" }, icon("gym")), el("span", { class: "ss-rt", text: x.name }), el("span", { class: "ss-rv", text: x.reps + " · " + x.kg })))));

    // fuel: pull carbs and fluid out of the text
    const fuel = [], rest = [];
    for (const n of notes) {
      const c = /(\d+\s*[–-]\s*\d+|\d+)\s*g carbs(?: per hour| ?\/ ?h)?/i.exec(n), f = /(\d+\s*[–-]\s*\d+|\d+)\s*ml(?: fluid)?(?: per hour| ?\/ ?h)?/i.exec(n);
      if (c) fuel.push(ssRow("fork", "Carbs" + (/30-min|30 min/.test(n) ? " from 30 min" : ""), c[1].replace("-", "–") + " g/h"));
      if (f) fuel.push(ssRow("drop", "Fluid" + (/electrolyte/i.test(n) ? " + electrolytes" : ""), f[1].replace("-", "–") + " ml/h"));
      if (!c && !f) rest.push(n);
    }
    if (fuel.length) body.append(ssCard("Fuel", ...fuel));
    if (s.adjusted) rest.unshift(s.adjusted);
    if (r.plan.hard && !r.changed && r.plan.mins < 150 && r.plan.kind !== "test") rest.push("Can't hold the watts in the first 2 intervals? Ride Zone 2 instead.");
    if (rest.length) body.append(ssCard("Notes", ...rest.map((n) => ssRow(/zone 2 =|watts|ftp/i.test(n) ? "bike" : /gym|sets|reps/i.test(n) ? "gym" : "info", n.replace(/\.$/, "")))));

    // recovery numbers instead of sentences
    if (!recovery) return;
    const w = S.wellness[d] || {}, base = baselineRhr(d), hn = hrvNorm(d), sl = sleepH(d);
    const rhr = w.restingHR != null ? Math.round(w.restingHR) : null, up = rhr != null && base ? Math.round(rhr - base) : null;
    body.append(ssCard("Recovery today", el("div", { class: "ss-stats four" },
      ssStat("heart", rhr != null ? String(rhr) : "–", rhr != null ? "bpm" : "", up != null ? (up > 0 ? "+" : "") + up + " vs normal" : "Resting HR", up != null && up >= P.rules.rhrWatch ? "warn" : ""),
      ssStat("wave", num(w.hrv) != null ? String(Math.round(w.hrv)) : "–", num(w.hrv) != null ? "ms" : "", hn && num(w.hrv) != null ? "normal " + Math.round(hn.med) : "HRV"),
      ssStat("moon", sl != null ? hm(sl * 60) : "–", "", "Sleep", sl != null && sl < P.rules.sleepMinH ? "warn" : ""),
      ssStat("test", w.readiness != null ? String(Math.round(w.readiness)) : "–", "", "Readiness", w.readiness != null && w.readiness < P.rules.readinessMin ? "warn" : ""))));

    // why it changed: one row per signal
    if (r.a.reasons.length) {
      const k = el("div", { class: "ss-card warn" }, el("p", { class: "ss-h", text: r.changed ? "Why it changed" : "Heads-up" }), ...r.a.reasons.map((x) => ssRow("alert", x.replace(/\.$/, ""))));
      if (r.changed) k.append(ssRow("info", "Planned", r.plan.title, "muted"));
      body.append(k);
    }
  }

  const lastToday = { d: null, state: null };
  /** Is today's training done? Rides count for ride days, gym sessions for gym days, both for ride+gym. */
  function doneState(d, s) {
    const acts = actsOn(d), L = logOf(d);
    if (L && L.s === "skip") return { state: "skip", acts, log: L };
    if (L) return { state: "ok", acts, log: L };
    if (s.kind === "rest" || s.kind === "free") return { state: acts.length || gymLogOf(d) ? "ok" : "rest", acts };
    const need = [];
    if (hasBike(s)) need.push(isRideAct);
    if (s.kind === "gym" || s.kind === "ride+gym") need.push(isGymAct);
    if (s.kind === "run") need.push((a) => /Run|Walk/.test(a.type || ""));
    if (!need.length) need.push(() => true);
    const gl = gymLogOf(d);
    const hit = need.filter((f) => acts.some(f) || (f === isGymAct && gl)).length;
    return { state: hit === need.length ? "ok" : hit || acts.length ? "part" : "open", acts };
  }

  function tile(label, value, unit, sub, tone) {
    return el("div", { class: "tile" + (tone ? " " + tone : "") },
      el("div", { class: "tile-label", text: label }),
      el("div", { class: "tile-value" }, el("span", { text: value == null ? "–" : String(value) }), unit ? el("small", { text: " " + unit }) : null),
      sub ? el("div", { class: "tile-sub", text: sub }) : null);
  }
  function lastWith(d, field) {
    for (let i = 0; i < 4; i++) { const w = S.wellness[addDays(d, -i)]; if (w && w[field] != null) return { v: w[field], d: addDays(d, -i), w }; }
    return null;
  }

  function renderTiles(d) {
    const box = clear($("tiles"));
    const f = lastWith(d, "ctl");
    if (f) {
      const form = f.w.ctl - f.w.atl;
      box.append(tile("Fitness", Math.round(f.w.ctl), "", `fatigue ${Math.round(f.w.atl)}`, "v-blue"));
      box.append(tile("Form", (form > 0 ? "+" : "") + Math.round(form), "", form < -30 ? "very tired" : form < -10 ? "productive" : form <= 5 ? "neutral" : "fresh", form < -30 ? "v-bad" : form < -10 ? "v-good" : form <= 5 ? "" : "v-blue"));
    }
    box.append(tile("FTP", ftp(), "W", localStorage.getItem(LS.ftp) ? "set on this page" : today() < P.useIntervalsFtpFrom ? "plan value" : "intervals.icu", "v-white"));
    const kg = (lastWith(d, "weight") || {}).v;
    box.append(tile("W/kg", round(ftp() / (kg || 79), 2), "", kg ? `at ${kg} kg` : "at 79 kg", "v-blue"));
  }

  // ------------------------------------------------------------ rings and health monitor
  const NS0 = "http://www.w3.org/2000/svg";
  function sv(tag, attrs) { const e = document.createElementNS(NS0, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; }
  /** Endurance only: the plan has no minutes for the gym, so gym time would make the week look further along than it is. */
  function weekCardio(d) {
    const mon = mondayOf(d); let plan = 0, done = 0, due = 0;
    for (let i = 0; i < 7; i++) {
      const x = addDays(mon, i), s = planned(x);
      if (s.mins) { plan += s.mins; if (x < d) due += s.mins; }
      for (const a of actsOn(x)) if (!/Weight|Strength|Yoga|Workout/i.test(a.type || "")) done += (a.moving_time || a.elapsed_time || 0) / 60;
      if (!actsOn(x).length) done += loggedMins(x, s);
    }
    return { plan, done, due };
  }
  /** One line of the daily check: what it is, what it means in words, and where the number sits between low and good. */
  function scoreRow(o) {
    const row = el("button", { type: "button", class: "dc" + (o.tone ? " " + o.tone : "") });
    row.append(el("span", { class: "dc-k", text: o.label }), el("span", { class: "dc-v" }, window.FX.pop(el("b"), o.value, "score:" + o.label), o.unit ? el("small", { text: " " + o.unit }) : ""),
      el("strong", { class: "dc-w", text: o.word }), o.meaning ? el("span", { class: "dc-m", text: o.meaning }) : "");
    if (o.zones) {
      const bar = el("span", { class: "dc-scale", "aria-hidden": "true" });
      o.zones.forEach(([from, to, name], i) => {
        const z = el("span", { class: "dc-z" + (o.at != null && i === o.at ? " on" : "") }, el("i"), el("small", { text: name })); z.style.flexGrow = String(to - from); bar.append(z);
      });
      if (o.pos != null) { const dot = el("i", { class: "dc-dot" }); dot.style.left = Math.max(1, Math.min(99, o.pos)) + "%"; bar.append(dot); }
      row.append(bar);
    } else if (o.fill != null) {
      const bar = el("span", { class: "dc-bar", "aria-hidden": "true" }), f = el("i"); f.style.width = Math.min(100, o.fill) + "%"; bar.append(f);
      if (o.mark > 0 && o.mark < 100) { const mk = el("i", { class: "dc-mark" }); mk.style.left = o.mark + "%"; bar.append(mk); }
      row.append(bar);
    }
    row.addEventListener("click", () => openInfo(o.info));
    return row;
  }
  function renderRings(d) {
    const box = clear($("rings")), w = S.wellness[d] || {}, lo = P.rules.readinessMin;
    const rd = num(w.readiness), ss = sleepScoreOf(w), wk = weekCardio(d);
    const zone = (v, a1, b1) => v < a1 ? 0 : v < b1 ? 1 : 2;
    const none = { value: "–", word: "No data yet", meaning: "Comes with the next sync." };
    const warn = assess(d).reasons.length > 0, zr = rd == null ? null : zone(rd, lo, 70), zs = ss == null ? null : zone(ss, 60, 70);
    box.append(scoreRow(Object.assign({ label: "Readiness", info: "readiness" }, rd == null ? none : {
      value: String(Math.round(rd)), unit: "of 100", at: zr, pos: rd, tone: zr === 0 ? "low" : "", zones: [[0, lo, "under " + lo], [lo, 70, "normal"], [70, 100, "70+"]],
      word: ["Take it easy today", "Normally recovered", "Well recovered"][zr],
      meaning: zr > 0 && warn ? "One value is off. Keep it easy." : ["Easy only today.", "Train as planned.", "Hard session is fine."][zr] })));
    box.append(scoreRow(Object.assign({ label: "Sleep last night", info: "sleepscore" }, ss == null ? none : {
      value: String(Math.round(ss)), unit: "of 100", at: zs, pos: ss, tone: zs === 0 ? "low" : "", zones: [[0, 60, "under 60"], [60, 70, "okay"], [70, 100, "70+"]],
      word: ["Poor night", "Slept okay", "Slept well"][zs],
      meaning: ["Go to bed earlier tonight.", "", ""][zs] })));
    const left = wk.plan - wk.done, behind = wk.done < wk.due * 0.85, full = wk.plan > 0 && left <= 0;
    box.append(scoreRow(Object.assign({ label: "Endurance this week", info: "week" }, !wk.plan ? { value: hm(wk.done), word: "Nothing planned", meaning: "No endurance training planned this week." } : {
      value: hm(wk.done), unit: "of " + hm(wk.plan), fill: 100 * wk.done / wk.plan, mark: 100 * wk.due / wk.plan, tone: full ? "done" : behind ? "low" : "",
      word: full ? "Week done" : behind ? "A bit behind plan" : "On plan",
      meaning: full ? "Everything planned is done." : `${hm(left)} left until Sunday.` })));
  }

  const ICON = {
    sun: '<svg viewBox="0 0 24 24"><path d="M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    scale: '<svg viewBox="0 0 24 24"><path d="M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8.5 9a5 5 0 0 1 7 0M12 9.5 13 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    breath: '<svg viewBox="0 0 24 24"><path d="M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    stretch: '<svg viewBox="0 0 24 24"><path d="M12 4.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM5 10l7 1.5L19 10M12 11.5V15l-4 5M12 15l4 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    tooth: '<svg viewBox="0 0 24 24"><path d="M7 4c-2 0-3 1.6-3 3.6 0 3 1.6 4.4 2 7.4.3 2.6.8 5 2 5s1.5-2.8 2-5c.3-1.3 1.7-1.3 2 0 .5 2.2.8 5 2 5s1.7-2.4 2-5c.4-3 2-4.4 2-7.4C20 5.6 19 4 17 4c-2 0-3 1-5 1S9 4 7 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    note: '<svg viewBox="0 0 24 24"><path d="M7 3.5h10A1.5 1.5 0 0 1 18.5 5v14a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5zM9 8h6M9 12h6M9 16h3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    bag: '<svg viewBox="0 0 24 24"><path d="M5 8h14v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19zM9 8V6a3 3 0 0 1 6 0v2M5 13h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    bulb: '<svg viewBox="0 0 24 24"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    phone: '<svg viewBox="0 0 24 24"><path d="M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3zM11 18h2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    phoneoff: '<svg viewBox="0 0 24 24"><path d="M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3zM4 4l16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    glass: '<svg viewBox="0 0 24 24"><path d="M7 3h10l-1 7a4 4 0 0 1-8 0zM12 14v7M8.5 21h7M7.4 7h9.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    cup: '<svg viewBox="0 0 24 24"><path d="M5 8h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5v2M11 3.5v2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    candy: '<svg viewBox="0 0 24 24"><path d="M8.5 8.5a5 5 0 1 1 7 7 5 5 0 0 1-7-7zM8.5 8.5 4 7l1-3 3.5 4.5M15.5 15.5 20 17l-1 3-3.5-4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    smile: '<svg viewBox="0 0 24 24"><path d="M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zM8.5 14a4.5 4.5 0 0 0 7 0M9 9.5v.5M15 9.5v.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    frown: '<svg viewBox="0 0 24 24"><path d="M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zM8.5 16a4.5 4.5 0 0 1 7 0M9 9.5v.5M15 9.5v.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    leg: '<svg viewBox="0 0 24 24"><path d="M10 3v8l-1.5 7.5c-.2 1 .5 2 1.5 2h6.5M14 3v8.5l1 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    shoe: '<svg viewBox="0 0 24 24"><path d="M3 15V8h4l2 2 4 1 5 1.5c1.7.5 3 1.8 3 3.5V17H4a1 1 0 0 1-1-1zM3 17v1h18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    leaf: '<svg viewBox="0 0 24 24"><path d="M5 19C5 10 10 5 20 4c-1 10-6 15-15 15zM5 19l8-8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    bed: '<svg viewBox="0 0 24 24"><path d="M3 7v12M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6M7 12.5a1.5 1.5 0 1 0 0-.01" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    ok: '<svg viewBox="0 0 24 24"><path d="M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zM8 12.3l2.8 2.7L16 9.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    chart: '<svg viewBox="0 0 24 24"><path d="M4 20h16M7 16v-4M12 16V7M17 16v-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill="currentColor"/></svg>',
    wave: '<svg viewBox="0 0 24 24"><path d="M2 12h4l2-5 4 10 2-5h8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    moon: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="currentColor"/></svg>',
    lungs: '<svg viewBox="0 0 24 24"><path d="M12 4v8M12 12c-1 0-2 1-3 1M12 12c1 0 2 1 3 1M8 7c-3 1-4 6-4 10 0 2 2 3 4 2l1-1V9c0-1-.5-2-1-2zM16 7c3 1 4 6 4 10 0 2-2 3-4 2l-1-1V9c0-1 .5-2 1-2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    drop: '<svg viewBox="0 0 24 24"><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" fill="currentColor"/></svg>',
    temp: '<svg viewBox="0 0 24 24"><path d="M10 4a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0z" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
    bike: '<svg viewBox="0 0 24 24"><circle cx="6" cy="16" r="3.6" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="18" cy="16" r="3.6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6 16l4-7h5l3 7M10 9l3 7h-1M13 6h3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    gym: '<svg viewBox="0 0 24 24"><path d="M7 7v10M17 7v10M4 9.5v5M20 9.5v5M7 12h10" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
    run: '<svg viewBox="0 0 24 24"><circle cx="14" cy="4.5" r="2" fill="currentColor"/><path d="M8 20l3-5 3 2v4M6 11l3-3h4l2 3 3 1M11 8l1 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    rest: '<svg viewBox="0 0 24 24"><path d="M5 8h5l-5 6h5M13 5h4l-4 5h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    test: '<svg viewBox="0 0 24 24"><path d="M13 3L5 14h6l-1 7 8-11h-6z" fill="currentColor"/></svg>',
    clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    flame: '<svg viewBox="0 0 24 24"><path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 .2 1.5 1 2.5 2 3 .5-3-.5-5.5.5-8z" fill="currentColor"/></svg>',
    fork: '<svg viewBox="0 0 24 24"><path d="M7 3v7a2 2 0 0 0 2 2v9M11 3v7a2 2 0 0 1-2 2M9 3v6M16.5 21V3c-2 1-3 3.5-3 7 0 1.5 1 2.5 3 2.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 11v6M12 7.5v.01" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
    alert: '<svg viewBox="0 0 24 24"><path d="M12 4l9 16H3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 10v4.5M12 17.2v.01" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
    merge: '<svg viewBox="0 0 24 24"><path d="M6 4v4a4 4 0 0 0 4 4h4a4 4 0 0 1 4 4v4M18 4v4a4 4 0 0 1-4 4M6 20v-4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    split: '<svg viewBox="0 0 24 24"><path d="M12 20v-7M12 13L6 6M12 13l6-7M6 6v4M6 6h4M18 6v4M18 6h-4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    screen: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 20h8M12 16v4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    mtn: '<svg viewBox="0 0 24 24"><path d="M3 19l6-9 4 5 3-4 5 8z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    trend: '<svg viewBox="0 0 24 24"><path d="M3 17l6-6 4 4 8-8M15 7h6v6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    road: '<svg viewBox="0 0 24 24"><path d="M8 3L5 21M16 3l3 18M12 5v2M12 11v2M12 17v2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    trophy: '<svg viewBox="0 0 24 24"><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    zones: '<svg viewBox="0 0 24 24"><path d="M5 20v-6M10 20V10M15 20V6M20 20V3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    cal: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.5 10h17M8 3v4M16 3v4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    target: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    chev: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    up: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    down: '<svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };
  function icon(name) { const t = document.createElement("template"); t.innerHTML = ICON[name]; return t.content.firstChild; } // constant markup only

  /** Value vs your own normal range (median of the last 28 days ± spread). */
  function normalRange(d, field, f) {
    const vals = [];
    for (let i = 1; i <= 28; i++) { const w = S.wellness[addDays(d, -i)]; const v = w ? num(f ? f(w) : w[field]) : null; if (v != null) vals.push(v); }
    if (vals.length < 5) return null;
    vals.sort((a, b) => a - b);
    const q = (p) => vals[Math.min(vals.length - 1, Math.max(0, Math.round(p * (vals.length - 1))))];
    let lo = q(0.15), hi = q(0.85);
    if (hi - lo < 1e-6) { lo -= 1; hi += 1; }
    return { lo, hi, min: vals[0], max: vals[vals.length - 1] };
  }
  function monitorCard(o) {
    const card = el("div", { class: "mon" + (o.v == null ? " empty" : "") });
    card.append(el("div", { class: "mon-k" }, icon(o.icon), document.createTextNode(o.label)));
    if (o.v == null) return ""; // nothing measured: no empty tile
    card.append(el("div", { class: "mon-v" }, document.createTextNode(o.shown), o.unit ? el("small", { text: o.unit }) : null));
    let st = "ok", txt = "Normal", sym = "✓";
    if (o.r) {
      if (o.v > o.r.hi) { st = "hi"; txt = o.hiText || "Higher"; sym = "↑"; }
      else if (o.v < o.r.lo) { st = "lo"; txt = o.loText || "Lower"; sym = "↓"; }
      if (o.goodHigh && st === "hi") { st = "ok"; sym = "✓"; }
      if (o.goodLow && st === "lo") { st = "ok"; sym = "✓"; }
    } else { st = "na"; txt = "Building baseline"; sym = ""; }
    card.classList.add("st-" + st);
    card.append(el("div", { class: "mon-s " + st }, sym ? el("i", { text: sym }) : null, document.createTextNode(txt)));
    const g = el("div", { class: "gauge" + (st === "hi" || st === "lo" ? " off" : "") });
    if (o.r) {
      const span0 = Math.min(o.r.min, o.v), span1 = Math.max(o.r.max, o.v);
      const pad = (span1 - span0) * 0.15 || 1, lo = span0 - pad, hi = span1 + pad;
      const y = (v) => (100 * (1 - (v - lo) / (hi - lo))).toFixed(1) + "%";
      const band = el("div", { class: "g-band" }); band.style.top = y(o.r.hi); band.style.bottom = (100 - parseFloat(y(o.r.lo))).toFixed(1) + "%";
      const dot = el("div", { class: "g-dot" }); dot.style.top = y(o.v);
      g.append(band, dot);
    }
    card.append(g);
    return card;
  }
  function renderMonitor(d) {
    const box = clear($("monitor"));
    const w = S.wellness[d] || {};
    const sl = sleepH(d);
    const rhr = num(w.restingHR), hrv = num(w.hrv), rr = num(w.respiration), sp = num(w.spO2), tmp = num(w.SkinTempDev);
    box.append(monitorCard({ label: "Resting HR", icon: "heart", v: rhr, shown: rhr == null ? "" : String(Math.round(rhr)), unit: " bpm", r: normalRange(d, "restingHR"), goodLow: true }));
    box.append(monitorCard({ label: "HRV", icon: "wave", v: hrv, shown: hrv == null ? "" : String(Math.round(hrv)), unit: " ms", r: normalRange(d, "hrv"), goodHigh: true }));
    box.append(monitorCard({ label: "Sleep", icon: "moon", v: sl, shown: sl == null ? "" : hm(sl * 60), unit: "", r: { lo: 7.5, hi: 9.5, min: 5, max: 9.5 }, loText: "Short", hiText: "Long" }));
    box.append(monitorCard({ label: "Breathing", icon: "lungs", v: rr, shown: rr == null ? "" : String(rr), unit: " /min", r: normalRange(d, "respiration") }));
    box.append(monitorCard({ label: "Oxygen", icon: "drop", v: sp, shown: sp == null ? "" : String(sp), unit: " %", r: normalRange(d, "spO2"), goodHigh: true }));
    box.append(monitorCard({ label: "Skin temp", icon: "temp", v: tmp, shown: tmp == null ? "" : (tmp > 0 ? "+" : "") + String(tmp), unit: " °C", r: normalRange(d, "SkinTempDev") }));
  }

  function renderCheckin(d) {
    const c = checkin(d) || { sick: "no" };
    const feel = clear($("feel"));
    for (let i = 1; i <= 10; i++) {
      const bt = el("button", { type: "button", class: c.feel === i ? "on" : "", text: String(i) });
      bt.addEventListener("click", () => saveCheckin(d, { feel: c.feel === i ? null : i }));
      feel.append(bt);
    }
    $("sore").className = "toggle" + (c.sore ? " on" : "");
    for (const bt of $("sick").querySelectorAll("button")) bt.className = bt.dataset.v === (c.sick || "no") ? "on" : "";
    const mc = clear($("mini-checkin"));
    mc.append(el("div", { class: "mini-k", text: "Check-in" }));
    if (c.at) mc.append(el("div", { class: "mini-v " + (c.feel != null && c.feel <= P.rules.feelMax ? "v-warn" : "v-good"), text: c.feel != null ? c.feel + "/10" : "✓" }),
      el("div", { class: "mini-s", text: [c.sore ? "Heavy legs" : null, c.sick && c.sick !== "no" ? "sick" : null].filter(Boolean).join(" · ") || "Feeling logged" }));
    else mc.append(el("div", { class: "mini-v v-blue", text: "Tap" }), el("div", { class: "mini-s", text: "How do you feel?" }));
    $("checkin-saved").textContent = c.at ? "Saved " + new Date(c.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) + ". Today's plan already takes it into account." : "Your answers change today's plan right away.";
  }

  let pushTimer = null;
  function saveCheckin(d, patch) {
    const c = Object.assign({ sick: "no" }, checkin(d) || {}, patch, { at: Date.now() });
    localStorage.setItem(LS.check(d), JSON.stringify(c));
    renderToday();
    // Also note it in intervals.icu (wellness comment) so it is kept with your data.
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      const parts = [];
      if (c.feel != null) parts.push(`feel ${c.feel}/10`);
      if (c.sore) parts.push("Beine schwer");
      if (c.sick && c.sick !== "no") parts.push(c.sick === "above" ? "sick above neck" : "fever/chest");
      api(`/wellness/${d}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ comments: "Check-in: " + (parts.join(", ") || "ok") }) })
        .catch(() => { $("checkin-saved").textContent += " (Saved on this device only; intervals.icu was not reachable.)"; });
    }, 1200);
  }

  // ------------------------------------------------------------ food log: describe what you ate, the page counts it
  const foodKey = (d) => "coach.food." + d;
  function foodOf(d) { try { return JSON.parse(localStorage.getItem(foodKey(d)) || "[]"); } catch (e) { return []; } }
  function foodTotals(d) {
    const t = { kcal: 0, p: 0, c: 0, f: 0 };
    for (const e of foodOf(d)) for (const i of e.items) { t.kcal += i.kcal; t.p += i.p; t.c += i.c; t.f += i.f; }
    return t;
  }
  const mid = (v) => { const n = String(v).replace(/,/g, "").split(/[–-]/).map(Number).filter((x) => x > 0); return n.length ? Math.round(n.reduce((a, b) => a + b, 0) / n.length) : 0; };
  let foodPush = null;
  function pushFood(d) {
    clearTimeout(foodPush);
    foodPush = setTimeout(() => {
      const t = foodTotals(d);
      api(`/wellness/${d}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kcalConsumed: t.kcal, carbohydrates: t.c, protein: t.p, fatTotal: t.f }) }).catch(() => { /* kept on this device */ });
    }, 1500);
  }
  function renderFuel(s, box) {
    const d = today(), n = fuelFor(s), t = foodTotals(d), list = foodOf(d);
    const tg = { kcal: mid(n.kcal), p: mid(n.protein), c: mid(n.carbs), f: mid(n.fat) };
    const tot = el("div", { class: "food-tot" });
    for (const [k, l, u] of [["kcal", "Calories", ""], ["p", "Protein", " g"], ["c", "Carbs", " g"], ["f", "Fat", " g"]]) {
      const fr = tg[k] ? Math.min(1, t[k] / tg[k]) : 0;
      const bar = el("div", { class: "fbar" }, el("i")); bar.firstChild.style.width = Math.round(fr * 100) + "%"; bar.firstChild.style.background = window.RG(fr);
      tot.append(el("div", null, el("span", { text: l }), el("b", { text: t[k] + u }), bar, el("small", { text: "Target " + tg[k] + u })));
    }
    box.append(el("p", { class: "muted small first", text: "Target today: " + n.label }), tot);
    const ta = el("textarea", { class: "food-in", placeholder: "What did you eat?", "aria-label": "What did you eat?", rows: "2" });
    const miss = el("p", { class: "food-miss hidden" });
    const add = el("button", { type: "button", class: "primary", text: "Log it" });
    add.addEventListener("click", () => {
      if (!ta.value.trim()) { window.FX.shake(ta); ta.focus(); return; }
      const r = window.FOOD.parse(ta.value);
      if (r.items.length) {
        const all = foodOf(d); all.push({ at: Date.now(), text: ta.value.trim(), items: r.items });
        localStorage.setItem(foodKey(d), JSON.stringify(all)); pushFood(d);
      }
      const logged = r.items.length && !r.miss.length ? ta.value : null;
      if (r.miss.length) { ta.value = r.miss.join(", "); }
      clear(box); renderFuel(s, box);
      if (r.miss.length) { const m = box.querySelector(".food-miss"); m.textContent = "Not recognised: " + r.miss.join(", ") + ". Write it with an amount, e.g. \"150 g rice\", or as a known food."; m.classList.remove("hidden"); const nt = box.querySelector(".food-in"); nt.value = r.miss.join(", "); window.FX.shake(nt); }
      else { const nl = box.querySelector(".food-list li:last-child"); if (nl) nl.classList.add("fresh"); if (logged) window.FX.dissolve(box.querySelector(".food-in"), logged); }
      renderMinis(d, todaySession || planned(d));
    });
    box.append(ta);
    if (!list.length) box.append(el("p", { class: "food-ex", text: "For example: 2 eggs, 80 g oats, 1 banana, 300 ml milk" }));
    box.append(miss, add);
    if (list.length) {
      const ul = el("ul", { class: "food-list" });
      list.forEach((e, i) => {
        const k = e.items.reduce((a, x) => a + x.kcal, 0), pr = e.items.reduce((a, x) => a + x.p, 0);
        const del = el("button", { type: "button", class: "food-del", text: "×", "aria-label": "Delete entry" });
        const li = el("li", { class: "sw" },
          el("button", { type: "button", class: "sw-act", tabindex: "-1", "aria-hidden": "true", text: "Delete" }),
          el("div", { class: "sw-row" }, el("div", null, document.createTextNode(e.text), el("small", { text: e.items.map((x) => x.food + " " + x.g + " g").join(" · ") })), el("span", { class: "fk", text: k + " kcal · " + pr + " g P" }), del));
        let gone = false;
        const drop = () => {
          if (gone) return; gone = true;
          window.FX.collapse(li).then(() => { const all = foodOf(d); all.splice(i, 1); localStorage.setItem(foodKey(d), JSON.stringify(all)); pushFood(d); clear(box); renderFuel(s, box); renderMinis(d, todaySession || planned(d)); });
        };
        del.addEventListener("click", drop);
        window.FX.swipe(li, drop);
        ul.append(li);
      });
      box.append(el("h3", { class: "gh", text: "Eaten today" }), ul, el("p", { class: "sw-hint", text: "Swipe an entry to the left to delete it." }));
    }
    const ul = el("ul", { class: "lines" });
    const rideDay = s.kind === "ride" || s.kind === "ride+gym" || s.kind === "test";
    if (rideDay && s.mins) {
      const m = s.mins;
      ul.append(el("li", { text: m < 75 ? "On the bike: water + electrolytes; carbs help on interval days." : m <= 120 ? "On the bike: 30–60 g carbs per hour." : "On the bike: 70–90 g carbs per hour (drink, gels, bananas, rice cakes)." }));
      ul.append(el("li", { text: "Within 2 h after: 40 g protein plus a good portion of carbs." }));
    }
    ul.append(el("li", { text: "Split protein into 4 servings of 35–45 g. Creatine 3–5 g, any time." }));
    box.append(el("h3", { class: "gh", text: "Tips" }), ul);
  }
  function macro(l, v, u) { return el("div", { class: "macro-i" }, el("div", { class: "tile-label", text: l }), el("div", { class: "macro-v", text: v + " " + u })); }

  function renderSleep(d, box) {
    const w = S.wellness[d];
    if (!w || !w.sleepSecs) { box.append(el("p", { class: "muted", text: "No sleep for last night yet. Syncs run at 06:30, 09:30, 13:00 and 22:00." })); return; }
    const total = (w.DeepSleep || 0) + (w.REMSleep || 0) + (w.LightSleep || 0) + (w.AwakeMin || 0);
    if (total) {
      const bar = el("div", { class: "stack" });
      for (const [k, name, cls] of [["DeepSleep", "Deep", "s-deep"], ["REMSleep", "REM", "s-rem"], ["LightSleep", "Light", "s-light"], ["AwakeMin", "Awake", "s-awake"]]) {
        if (!w[k]) continue;
        const seg = el("div", { class: "seg-bar " + cls, title: `${name} ${hm(w[k])}` });
        seg.style.flexGrow = String(w[k]);
        bar.append(seg);
      }
      box.append(bar);
      const leg = el("div", { class: "legend" });
      for (const [k, name, cls] of [["DeepSleep", "Deep", "s-deep"], ["REMSleep", "REM", "s-rem"], ["LightSleep", "Light", "s-light"], ["AwakeMin", "Awake", "s-awake"]])
        if (w[k] != null) leg.append(el("span", {}, el("i", { class: cls }), document.createTextNode(`${name} ${hm(w[k])}`)));
      box.append(leg);
    }
    const dl = el("dl", { class: "kv" });
    const add = (k, v) => { if (v != null && v !== "") dl.append(el("dt", { text: k }), el("dd", { text: String(v) })); };
    add("Asleep", hm(w.sleepSecs / 60));
    add("Efficiency", w.SleepEff != null ? w.SleepEff + " %" : null);
    add("Sleeping HR", w.avgSleepingHR != null ? Math.round(w.avgSleepingHR) + " bpm" : null);
    add("SpO2", w.spO2 != null ? w.spO2 + " %" : null);
    add("Breathing", w.respiration != null ? w.respiration + " /min" : null);
    add("Skin temp", w.SkinTempDev != null ? (w.SkinTempDev > 0 ? "+" : "") + w.SkinTempDev + " °C vs normal" : null);
    add("Steps yesterday", (S.wellness[addDays(d, -1)] || {}).steps);
    box.append(dl);
  }

  // ------------------------------------------------------------ today: small cards that open sheets
  let todaySession = null;
  function renderMinis(d, s) {
    todaySession = s;
    const w = S.wellness[d];
    const ms = clear($("mini-sleep"));
    ms.append(el("div", { class: "mini-k", text: "Last night" }));
    if (w && w.sleepSecs) {
      const h = w.sleepSecs / 3600;
      ms.append(window.FX.pop(el("div", { class: "mini-v " + (h < P.rules.sleepMinH ? "v-bad" : h < 7.5 ? "v-warn" : "v-good") }), hm(w.sleepSecs / 60), "mini:sleep"));
      const bar = sleepBar(w); if (bar) ms.append(bar); else ms.append(el("div", { class: "mini-s", text: "asleep" }));
    } else ms.append(el("div", { class: "mini-v", text: "–" }), el("div", { class: "mini-s", text: "not synced yet" }));
    const mf = clear($("mini-fuel"));
    const n = fuelFor(s), t = foodTotals(d), any = foodOf(d).length;
    mf.append(el("div", { class: "mini-k", text: any ? "Food today" : "Food today · tap to log" }));
    const row = el("div", { class: "mini-fuel-bar" });
    for (const [k, l, u, tgv] of [["kcal", "kcal", "", n.kcal], ["p", "Protein", " g", n.protein], ["c", "Carbs", " g", n.carbs], ["f", "Fat", " g", n.fat]]) {
      const tg = mid(tgv), fr = tg ? Math.min(1, t[k] / tg) : 0;
      const bar = el("div", { class: "fbar" }, el("i")); bar.firstChild.style.width = Math.round(fr * 100) + "%"; bar.firstChild.style.background = window.RG(fr);
      row.append(el("div", null, el("b", { text: any ? String(t[k]) : "0" }), bar, el("span", { text: l }), el("span", { text: "of " + tg + u })));
    }
    mf.append(row);
  }
  function macroBig(l, v, c) { return el("div", { class: "mb" }, el("b", { class: c, text: String(v) }), el("span", { text: l })); }
  function fuelFor(s) {
    const longDay = (s.kind === "ride" || s.kind === "ride+gym") && s.mins >= 150;
    const rideDay = s.kind === "ride" || s.kind === "ride+gym" || s.kind === "test";
    return P.nutrition[longDay ? "long" : rideDay ? "ride" : "rest"];
  }
  function sleepBar(w) {
    const parts = [["DeepSleep", "s-deep"], ["REMSleep", "s-rem"], ["LightSleep", "s-light"], ["AwakeMin", "s-awake"]].filter(([k]) => w[k]);
    if (!parts.length) return null;
    const bar = el("div", { class: "stack" });
    for (const [k, cls] of parts) { const seg = el("div", { class: "seg-bar " + cls }); seg.style.flexGrow = String(w[k]); bar.append(seg); }
    return bar;
  }
  function openDetail(title, fill) { $("detail-title").textContent = title; fill(clear($("detail-body"))); openSheet("detail"); }
  function openSleep() { openDetail("Last night", (b) => renderSleep(today(), b)); }
  function openFuel() { openDetail("Food today", (b) => renderFuel(todaySession || planned(today()), b)); }
  function openGuide() { renderGuide(); openSheet("guide"); }

  // ------------------------------------------------------------ activities: last one on Today, toast for new ones
  const isRideAct = (a) => /Ride/.test(a.type || "");
  const de = (v) => String(v);
  const isGymAct = (a) => /Weight|Strength|Workout/.test(a.type || "");
  function actLine(a) {
    const bits = [hm((a.moving_time || a.elapsed_time || 0) / 60)];
    if (isRideAct(a) && a.distance) bits.push(de(round(a.distance / 1000, 1)) + " km");
    if (a.icu_weighted_avg_watts) bits.push(a.icu_weighted_avg_watts + " W");
    if (isGymAct(a) && a.average_heartrate) bits.push(Math.round(a.average_heartrate) + " bpm");
    return bits.join(" · ");
  }
  function actIcon(a) { return icon(isRideAct(a) ? "bike" : isGymAct(a) ? "gym" : /Run|Walk/.test(a.type || "") ? "run" : "wave"); }
  function renderLastAct() {
    const b = $("last-act"), a = S.activities[0];
    if (!a) { b.classList.add("hidden"); return; }
    b.classList.remove("hidden");
    const d = (a.start_date_local || "").slice(0, 10);
    const when = d === today() ? "Today" : d === addDays(today(), -1) ? "Yesterday" : fmtDate(d);
    clear(b).append(el("span", { class: "la-i" + (isRideAct(a) ? " ride" : "") }, actIcon(a)),
      el("span", { class: "la-t" }, el("span", { class: "mini-k", text: "Last session · " + when }), el("b", { text: a.name || a.type }), el("span", { class: "mini-s", text: actLine(a) })),
      Number.isFinite(Number(a.icu_training_load)) && a.icu_training_load !== null ? el("span", { class: "la-load" }, el("b", { text: String(a.icu_training_load) }), el("span", { text: "Load" })) : "");
    b.onclick = () => openActivity(a.id);
  }
  const SEEN = "coach.seenActs";
  function announceNew(first) {
    const ids = S.activities.map((a) => String(a.id));
    let seen; try { seen = JSON.parse(localStorage.getItem(SEEN) || "null"); } catch (e) { seen = null; }
    localStorage.setItem(SEEN, JSON.stringify(ids.slice(0, 40)));
    if (!seen) return; // first run on this device: nothing to announce
    const fresh = S.activities.filter((a) => !seen.includes(String(a.id)) && (a.start_date_local || "") >= addDays(today(), -2));
    if (!fresh.length) return;
    const a = fresh[0];
    showToast(`${isRideAct(a) ? "New ride" : isGymAct(a) ? "New gym session" : "New activity"} synced: ${a.name || a.type} · ${actLine(a)}`, a.id);
  }
  /** messages stack at the top (phone) or bottom right (Mac); kind: ok (drawn check), warn, act (new activity), info */
  function showToast(text, id, kind) {
    window.FX.toast(text, { kind: kind || (id ? "act" : "info"), id: id || null, onClick: id ? () => openActivity(id) : null });
  }
  function openActivity(id) {
    const a = S.activities.find((x) => String(x.id) === String(id));
    if (!a) return;
    if (isRideAct(a)) openRide(a); else openOtherAct(a);
  }

  // ------------------------------------------------------------ bike tab: widgets (next ride, week, FTP, fitness, long ride, test, rides, more)
  const isIndoor = (a) => !!(a.trainer || /Virtual/.test(a.type || ""));
  /** a ring as SVG; p 0..1. The fill runs once when the tab is drawn (CSS, off with reduced motion). */
  function ringSvg(p, size, sw, cls) {
    const r = (size - sw) / 2, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, p || 0));
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", `0 0 ${size} ${size}`); s.setAttribute("class", "bw-ring " + (cls || "")); s.setAttribute("aria-hidden", "true");
    const mk = (k) => { const n = document.createElementNS("http://www.w3.org/2000/svg", "circle"); n.setAttribute("cx", size / 2); n.setAttribute("cy", size / 2); n.setAttribute("r", r); n.setAttribute("class", k); n.setAttribute("stroke-width", sw); return n; };
    const tr = mk("tr"), fg = mk("fg");
    fg.setAttribute("stroke-dasharray", `${(c * f).toFixed(1)} ${c.toFixed(1)}`); fg.style.setProperty("--c", c.toFixed(1));
    s.append(tr, fg); return s;
  }
  function sparkSvg(vals) {
    const v = vals.filter((x) => x != null); if (v.length < 2) return null;
    const lo = Math.min(...v), hi = Math.max(...v), w = 160, h = 36, pad = 4;
    const pts = v.map((x, i) => [i / (v.length - 1) * (w - 2 * pad) + pad, h - pad - (hi === lo ? 0.5 : (x - lo) / (hi - lo)) * (h - 2 * pad)]);
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", `0 0 ${w} ${h}`); s.setAttribute("preserveAspectRatio", "none"); s.setAttribute("class", "bw-spark"); s.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join(""));
    const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle"); const L = pts[pts.length - 1];
    dot.setAttribute("cx", L[0]); dot.setAttribute("cy", L[1]); dot.setAttribute("r", 3.5);
    s.append(path, dot); return s;
  }
  const bwHead = (ic, label, side) => el("div", { class: "bw-h" }, el("span", { class: "bw-k" }, icon(ic), el("span", { text: label })), side || null);
  const bwNum = (v, unit, cls) => el("div", { class: "bw-n" + (cls ? " " + cls : "") }, el("span", { text: v }), unit ? el("small", { text: unit }) : null);
  const bwChip = (v, cls) => el("span", { class: "bw-chip" + (cls ? " " + cls : "") }, icon(cls === "dn" ? "down" : "up"), el("span", { text: v }));
  const shortDay = (d) => d === today() ? "Today" : d === addDays(today(), 1) ? "Tomorrow" : Math.abs(parse(d) - parse(today())) < 6.5 * DAY ? fmtDate(d, { weekday: "short", day: "numeric" }) : fmtDate(d, { day: "numeric", month: "short" });

  /** the next ride: today if today's ride isn't done yet, else the next day with a ride in the plan */
  function nextRide() {
    const t = today();
    for (let i = 0; i < 21; i++) {
      const d = addDays(t, i), r = i ? null : decide(d), s = r ? r.s : planned(d);
      if (!s || !hasBike(s)) continue;
      if (!i) { const ds = doneState(d, s); if (ds.state === "ok" || ds.state === "skip") continue; }
      return { d, s, r: r || { s, plan: s, a: { reasons: [], signals: 0, level: "go", info: [] }, changed: false } };
    }
    return null;
  }
  function workoutBar(s) {
    const wk = parseWorkout((s.evs || []).map((e) => e.description).join("\n"));
    if (!wk.blocks.length) return { bar: null, main: null };
    const tot = wk.blocks.reduce((a, b) => a + b.reps * b.steps.reduce((x, y) => x + y.min, 0), 0) || 1;
    const bar = el("div", { class: "ss-bar bw-bar", "aria-hidden": "true" });
    for (const b of wk.blocks) for (let i = 0; i < b.reps; i++) for (const x of b.steps) {
      const seg = el("i", { class: ZCOL(x.hi) });
      seg.style.flexGrow = String(x.min / tot * 100); seg.style.height = Math.max(22, Math.min(100, (x.ramp ? x.lo : x.hi) / 1.2)) + "%";
      bar.append(seg);
    }
    const all = wk.blocks.flatMap((b) => b.steps);
    const main = all.reduce((a, b) => (b.min * (b.hi + b.lo) > a.min * (a.hi + a.lo) ? b : a));
    return { bar, main, tot };
  }
  function renderNextRide() {
    const box = clear($("bw-next")), n = nextRide();
    if (!n) { box.append(bwHead("bike", "Next ride"), el("div", { class: "bw-title", text: "No ride planned" }), el("div", { class: "bw-sub", text: "next 3 weeks" })); box.dataset.d = ""; return; }
    const { d, s } = n, wb = workoutBar(s);
    const load = (s.evs || []).reduce((a, e) => a + (e.load || 0), 0);
    const wm = (s.lines || []).join(" ").match(/(\d{2,3})(?:–(\d{2,3}))? W/);
    const target = wb.main ? W2(wb.main.lo, wb.main.hi).replace(" W", "") : wm ? wm[0].replace(" W", "") : null;
    box.dataset.d = d;
    box.setAttribute("aria-label", `Next ride ${shortDay(d)}: ${s.title}. Open details`);
    box.append(bwHead(kindIcon(s), "Next ride · " + shortDay(d), el("span", { class: "bw-chev" }, icon("chev"))));
    box.append(el("div", { class: "bw-row" },
      el("div", { class: "bw-grow" }, el("div", { class: "bw-title", text: s.title }), el("div", { class: "bw-sub", text: [s.mins ? hm(s.mins) : null, load ? "Load " + load : null].filter(Boolean).join(" · ") })),
      target ? el("div", { class: "bw-right" }, bwNum(target, "W", "md"), el("div", { class: "bw-sub", text: wb.main ? ZNAME[ZCOL(wb.main.hi)] : "target" })) : null));
    if (wb.bar) box.append(wb.bar, el("div", { class: "bw-axis" }, el("span", { text: "0" }), el("span", { text: hm(wb.tot / 2) }), el("span", { text: hm(wb.tot) })));
  }
  function weekPlanH() {
    const mon = mondayOf(today()); let m = 0;
    for (let i = 0; i < 7; i++) { const s = planned(addDays(mon, i)); if (s && hasBike(s) && s.mins) m += s.mins; }
    return m / 60;
  }
  function renderSmall(rides) {
    const t = today(), mon = mondayOf(t);
    const sum = (arr, f) => arr.reduce((x, a) => x + (f(a) || 0), 0);
    const wkH = sum(rides.filter((a) => (a.start_date_local || "").slice(0, 10) >= mon), (a) => a.moving_time) / 3600;
    const goal = weekPlanH();
    const week = el("div", { class: "card bw bw-s" }, bwHead("clock", "Week"),
      el("div", { class: "bw-row bw-ringrow" },
        el("div", { class: "bw-ringbox" }, ringSvg(goal ? wkH / goal : 0, 76, 9), el("b", { text: goal ? Math.round(100 * wkH / goal) + "%" : "–" })),
        el("div", null, bwNum(hmShort(wkH * 60), "", "md"), el("div", { class: "bw-sub", text: goal ? "of " + hmShort(goal * 60) + " h" : "no plan" }))));
    const f = ftp(), kg = (lastWith(t, "weight") || {}).v || 79, gain = f - P.planFtp;
    const ftpW = el("div", { class: "card bw bw-s" }, bwHead("test", "FTP"), bwNum(String(f), "W", "lg"),
      el("div", { class: "bw-row bw-tight" }, el("span", { class: "bw-sub", text: de(round(f / kg, 2)) + " W/kg" }), gain ? bwChip(String(Math.abs(gain)), gain < 0 ? "dn" : "") : null));
    // fitness = intervals.icu CTL; arrow vs 4 weeks ago; line = last 6 weeks
    const ctl = []; for (let i = 41; i >= 0; i--) { const w = S.wellness[addDays(t, -i)]; ctl.push(w && w.ctl != null ? w.ctl : null); }
    const now = ctl.filter((x) => x != null).pop(), was = ctl[13];
    const fit = el("div", { class: "card bw bw-s" }, bwHead("trend", "Fitness"),
      el("div", { class: "bw-row bw-tight" }, bwNum(now != null ? String(Math.round(now)) : "–", "", "md"), now != null && was != null && Math.round(now - was) ? bwChip(String(Math.abs(Math.round(now - was))), now < was ? "dn" : "") : null),
      sparkSvg(ctl) || el("div", { class: "bw-sub", text: "no data yet" }));
    const r28 = rides.filter((a) => (a.start_date_local || "").slice(0, 10) >= addDays(t, -27));
    const longest = r28.length ? Math.max(...r28.map((a) => a.moving_time || 0)) / 60 : 0, GOAL = 240;
    let nl = null; for (let i = 0; i < 21 && !nl; i++) { const d = addDays(t, i), s = planned(d); if (s && hasBike(s) && s.mins >= 150) nl = { d, s }; }
    const prog = el("div", { class: "bw-prog" }, el("i")); prog.firstChild.style.transform = `scaleX(${Math.min(1, longest / GOAL).toFixed(3)})`;
    const long = el("div", { class: "card bw bw-s" }, bwHead("road", "Long ride"), bwNum(longest ? hmShort(longest) : "–", "/ " + GOAL / 60 + " h", "md"), prog,
      el("div", { class: "bw-sub", text: nl ? "next: " + shortDay(nl.d) + " · " + hmShort(nl.s.mins) + " h" : "last 4 weeks" }));
    clear($("bw-small")).append(week, ftpW, fit, long);
  }
  const hmShort = (mins) => { mins = Math.round(mins); return Math.floor(mins / 60) + ":" + pad(mins % 60); };
  function rideRow(a) {
    const d = (a.start_date_local || "").slice(0, 10);
    const row = el("button", { type: "button", class: "bw-li" },
      el("span", { class: "bw-ic" }, icon(isIndoor(a) ? "screen" : "mtn")),
      el("span", { class: "bw-grow" }, el("b", null, el("span", { text: a.name || a.type }), favs().includes(String(a.id)) ? el("i", { class: "rr-fav", "aria-label": "Favourite" }) : null),
        el("span", { class: "bw-sub", text: shortDay(d) + " · " + hm((a.moving_time || 0) / 60) })),
      el("span", { class: "bw-v" }, el("b", { text: a.icu_weighted_avg_watts ? a.icu_weighted_avg_watts + " W" : a.icu_training_load != null ? "Load " + a.icu_training_load : "–" }), el("span", { class: "bw-sub", text: a.distance ? de(round(a.distance / 1000, 0)) + " km" : "" })),
      el("span", { class: "bw-chev" }, icon("chev")));
    row.addEventListener("click", () => openRide(a));
    return row;
  }
  function renderCycling() {
    const rides = S.activities.filter(isRideAct);
    renderNextRide();
    renderSmall(rides);
    $("bw-rides-k").replaceChildren(icon("bike"), el("span", { text: "Rides" }));
    const box = clear($("bw-ride-list"));
    if (!rides.length) box.append(el("p", { class: "bw-sub", text: "No rides in the last 4 months." }));
    for (const a of rides.slice(0, 3)) box.append(rideRow(a));
    const all = clear($("ride-all")); for (const a of rides.slice(0, 30)) all.append(rideRow(a));
    renderSplit(rides);
    renderMore();
    renderZones();
    renderBikeKm(rides);
    const tab = $("tab-cycling"); tab.classList.remove("bw-go"); void tab.offsetWidth; tab.classList.add("bw-go");
  }
  /** trainer vs outside: all-time totals from Strava (health-sync writes BikeKmIn/Out etc.), else the last 12 months on intervals.icu */
  function renderSplit(rides) {
    const t = today(); let src = null;
    for (let i = 0; i < 30 && !src; i++) { const w = S.wellness[addDays(t, -i)]; if (w && (w.BikeKmIn != null || w.BikeKmOut != null)) src = { in: { km: w.BikeKmIn || 0, h: w.BikeHoursIn || 0, n: w.BikeRidesIn || 0 }, out: { km: w.BikeKmOut || 0, h: w.BikeHoursOut || 0, n: w.BikeRidesOut || 0 }, k: "All time · Strava" }; }
    if (!src) {
      const from = addDays(t, -364), tot = (f) => rides.filter((a) => (a.start_date_local || "").slice(0, 10) >= from && f(a)).reduce((o, a) => ({ km: o.km + (a.distance || 0) / 1000, h: o.h + (a.moving_time || 0) / 3600, n: o.n + 1 }), { km: 0, h: 0, n: 0 });
      src = { in: tot(isIndoor), out: tot((a) => !isIndoor(a)), k: "Last 12 months" };
    }
    const all = src.in.h + src.out.h || 1, pIn = src.in.h / all;
    const side = (ic, label, x, cls) => el("div", { class: "bw-half " + cls }, el("span", { class: "bw-k" }, icon(ic), el("span", { text: label })),
      el("div", { class: "bw-n md" }, el("span", { text: Math.round(x.km).toLocaleString("en-GB") }), el("small", { text: "km" })),
      el("div", { class: "bw-sub", text: Math.round(x.h).toLocaleString("en-GB") + " h · " + x.n + " rides" }));
    const bar = el("div", { class: "bw-split-bar", "aria-hidden": "true" }, el("i", { class: "in" }), el("i", { class: "out" }));
    bar.children[0].style.flexGrow = String(Math.max(0.02, pIn)); bar.children[1].style.flexGrow = String(Math.max(0.02, 1 - pIn));
    clear($("bw-split")).append(bwHead("bike", "Trainer · Outside", el("span", { class: "bw-sub", text: src.k })),
      el("div", { class: "bw-row bw-halves" }, side("screen", "Trainer", src.in, "in"), side("mtn", "Outside", src.out, "out")), bar,
      el("div", { class: "bw-axis" }, el("span", { text: Math.round(pIn * 100) + "% of your time" }), el("span", { text: Math.round((1 - pIn) * 100) + "%" })));
  }
  // the rest: one row each, opens a sheet. Values are filled by os.js (year, records, volume) and renderBikeKm (bike).
  const MORE = [["year", "cal", "Last 12 months"], ["rec", "trophy", "Records"], ["vol", "zones", "Weekly volume"], ["zones", "bike", "Zones"], ["bike", "bike", "Bike"]];
  function renderMore() {
    const box = $("bw-more"); if (box.children.length) { box.querySelector('[data-p="zones"] .bw-mv').textContent = "Z2 " + z2(); return; }
    for (const [k, ic, t] of MORE) {
      const b = el("button", { type: "button", class: "bw-li", "data-p": k }, el("span", { class: "bw-ic" }, icon(ic)), el("span", { class: "bw-grow" }, el("b", { text: t })),
        el("span", { class: "bw-mv", id: "bw-mv-" + k, text: k === "zones" ? "Z2 " + z2() : "" }), k === "bike" ? null : el("span", { class: "bw-chev" }, icon("chev")));
      if (k !== "bike") b.addEventListener("click", () => openBikeSheet(k, t));
      else b.disabled = true;
      box.append(b);
    }
  }
  function openBikeSheet(k, title) {
    $("bs-title").textContent = title;
    for (const p of $("bike-sheet").querySelectorAll(".bs-p")) p.classList.toggle("hidden", p.dataset.p !== k);
    openSheet("bike-sheet");
    $("bike-sheet").scrollTop = 0;
    // charts measure their box, so draw them once the sheet is visible
    requestAnimationFrame(() => { if (window.OS && window.OS.drawBike) window.OS.drawBike(k); });
  }
  function openNextRide() {
    const d = $("bw-next").dataset.d; if (!d) return;
    const r = d === today() ? decide(d) : { s: planned(d), plan: planned(d), a: { reasons: [], signals: 0, level: "go", info: [] }, changed: false };
    renderSessionSheet(d, r, doneState(d, r.s));
    openSheet("session-sheet");
  }
  function openTodaySheet() { const d = today(), r = decide(d); renderSessionSheet(d, r, doneState(d, r.s)); openSheet("session-sheet"); }

  // total distance on the bike: intervals.icu gear if there is a bike, else all rides on intervals.icu
  let bikeKmBusy = false;
  function stravaBike() {
    const t = today();
    for (let i = 0; i < 30; i++) { const w = S.wellness[addDays(t, -i)]; if (w && w.BikeKm != null) return { km: w.BikeKm, h: w.BikeHours, n: w.BikeRides }; }
    return null;
  }
  function showBikeKm(c) {
    const v = $("bw-mv-bike"); if (!v) return;
    const sv = stravaBike();
    const km = c ? c.km : sv ? sv.km : null;
    v.textContent = km != null ? Math.round(km).toLocaleString("en-GB") + " km" : "–";
    const name = $("bw-more").querySelector('[data-p="bike"] .bw-grow b'); if (name) name.textContent = c && c.src === "gear" && c.name ? c.name : "Bike";
  }
  async function renderBikeKm(rides) {
    let c = null;
    try { c = JSON.parse(localStorage.getItem("coach.bikeKm") || "null"); } catch (e) { c = null; }
    const newest = (rides[0] && rides[0].id) || "";
    showBikeKm(c);
    if (bikeKmBusy || (c && c.newest === newest && Date.now() - c.at < 6 * 3600e3)) return;
    bikeKmBusy = true;
    try {
      let out = null;
      try {
        const gear = await api("/gear");
        const bikes = (gear || []).filter((g) => g && /bike/i.test(g.type || "") && !g.retired && g.distance > 0).sort((x, y) => y.distance - x.distance);
        if (bikes.length) out = { km: bikes[0].distance / 1000, src: "gear", name: bikes[0].name || "" };
      } catch (e) { /* no gear list: fall back to the rides */ }
      if (!out) {
        const all = await api(`/activities?oldest=2024-01-01&newest=${today()}`);
        const rs = (all || []).filter(isRideAct);
        const since = rs.map((a) => (a.start_date_local || "").slice(0, 10)).filter(Boolean).sort()[0] || "";
        out = { km: rs.reduce((x, a) => x + (a.distance || 0), 0) / 1000, src: "rides", since };
      }
      out.at = Date.now(); out.newest = newest;
      localStorage.setItem("coach.bikeKm", JSON.stringify(out));
      showBikeKm(out);
    } catch (e) { /* offline: keep the last figure */ }
    bikeKmBusy = false;
  }

  // ------------------------------------------------------------ ride detail (streams from intervals.icu)
  const rideCache = {};
  async function fetchRide(id) {
    if (rideCache[id]) return rideCache[id];
    const [act, streams, curve] = await Promise.all([
      api(`/activity/${id}?intervals=true`),
      api(`/activity/${id}/streams.json?types=time,watts,heartrate,cadence,velocity_smooth,altitude,latlng`).catch(() => []),
      api(`/activity/${id}/power-curve.json`).catch(() => null)
    ]);
    const st = {}; for (const x of streams || []) st[x.type] = x;
    return (rideCache[id] = { act, st, curve });
  }
  function bucket(time, vals, n) {
    // average into n buckets so the charts stay fast on the phone
    if (!vals || !vals.length) return null;
    const len = vals.length, size = Math.max(1, Math.ceil(len / n)), out = [];
    for (let i = 0; i < len; i += size) {
      let s = 0, c = 0; for (let j = i; j < Math.min(len, i + size); j++) if (vals[j] != null) { s += vals[j]; c++; }
      out.push({ d: "", t: time ? time[Math.min(len - 1, i)] : i, v: c ? s / c : null });
    }
    return out;
  }
  const mmss = (sec) => { sec = Math.round(sec); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s2 = sec % 60; return h ? `${h}:${pad(m)}:${pad(s2)}` : `${m}:${pad(s2)}`; };
  function stat(label, value, unit, cls) {
    if (value == null || value === "") return null; return el("div", { class: "stat" }, el("span", { class: "st-k", text: label }), el("span", { class: "st-v " + (cls || "") }, document.createTextNode(value == null ? "–" : String(value)), unit && value != null ? el("small", { text: " " + unit }) : null)); }
  // favourite rides (kept on this device): a heart in the ride sheet, a small heart in the list
  const FAV = "coach.favRides";
  let rideFav = null;
  const favs = () => { try { return JSON.parse(localStorage.getItem(FAV) || "[]"); } catch (e) { return []; } };
  function showFav() { const on = favs().includes(rideFav); $("ride-like").classList.toggle("on", on); $("ride-like").setAttribute("aria-pressed", String(on)); }
  $("ride-like").addEventListener("click", () => {
    if (!rideFav) return;
    const f = favs(), i = f.indexOf(rideFav), on = i < 0;
    if (on) f.unshift(rideFav); else f.splice(i, 1);
    localStorage.setItem(FAV, JSON.stringify(f.slice(0, 200)));
    showFav();
    const b = $("ride-like"); b.classList.remove("pop"); void b.offsetWidth; if (on) { b.classList.add("pop"); window.FX.burst(b); }
    if (visible("tab-cycling")) renderCycling();
  });
  async function openRide(a) {
    $("ride-title").textContent = a.name || "Ride";
    const d = (a.start_date_local || "").slice(0, 10);
    $("ride-sub").textContent = fmtDate(d, { weekday: "long", day: "numeric", month: "long" }) + " · " + (a.start_date_local || "").slice(11, 16) + (a.trainer || /Virtual/.test(a.type) ? " · indoor" : " · outdoor");
    const body = clear($("ride-body"));
    body.append(el("p", { class: "muted shimmer", text: "Loading ride…" }));
    rideFav = String(a.id); showFav();
    openSheet("ride");
    let R;
    try { R = await fetchRide(a.id); } catch (e) { clear(body).append(el("p", { class: "error", text: "The ride could not be loaded from intervals.icu. Check your connection and try again." })); return; }
    const A = R.act || a, st = R.st;
    clear(body);
    const f = A.icu_ftp || ftp();
    const grid = el("div", { class: "stats" });
    grid.append(
      stat("Time", hm((A.moving_time || 0) / 60), "", "v-white"),
      stat("Distance", A.distance ? round(A.distance / 1000, 1) : null, "km", "v-white"),
      stat("Load", A.icu_training_load, "", "v-blue"),
      stat("Avg power", A.icu_average_watts, "W", "v-blue"),
      stat("Norm. power", A.icu_weighted_avg_watts, "W", "v-blue"),
      stat("Intensity", A.icu_intensity != null ? Math.round(A.icu_intensity) : null, "%", A.icu_intensity > 90 ? "v-warn" : "v-blue"),
      stat("Avg HR", A.average_heartrate != null ? Math.round(A.average_heartrate) : null, "bpm", "v-hr"),
      stat("Max HR", A.max_heartrate, "bpm", "v-hr"),
      stat("Cadence", A.average_cadence != null ? Math.round(A.average_cadence) : null, "rpm", "v-white"),
      stat("Calories", A.calories, "kcal", "v-warn"),
      stat("Elevation", A.total_elevation_gain != null ? Math.round(A.total_elevation_gain) : null, "m", "v-white"),
      stat("Carbs", A.carbs_used, "g", "v-warn"));
    body.append(grid);
    const tags = el("div", { class: "chips" });
    if (A.decoupling != null) tags.append(el("span", { class: "chip " + (A.decoupling > 5 ? "c-adj" : "c-good"), text: `HR drift ${round(A.decoupling, 1)} %` }));
    if (A.icu_efficiency_factor != null) tags.append(el("span", { class: "chip", text: `Efficiency ${round(A.icu_efficiency_factor, 2)}` }));
    if (A.icu_variability_index != null) tags.append(el("span", { class: "chip", text: `Variability ${round(A.icu_variability_index, 2)}` }));
    if (tags.childNodes.length) body.append(tags);

    const time = st.time ? st.time.data : null;
    const xl = (p) => mmss(p.t || 0), xt = (p) => mmss(p.t || 0);
    const chart = (title, id, pts, cls, opt) => {
      if (!pts || !pts.some((p) => p.v != null)) return;
      body.append(el("div", { class: "card chart-card flat" }, el("h3", { class: "ch-t", text: title }), el("div", { class: "chart", id })));
      lineChart(id, [{ name: title, cls, pts }], Object.assign({ xl, xt, h: 130 }, opt));
    };
    const N = 240;
    chart("Power", "rc-pow", bucket(time, st.watts && st.watts.data, N), "c1", { min: 0, area: true, fmt: (v) => Math.round(v) + " W", refs: [{ v: f, label: "FTP " + f }] });
    chart("Heart rate", "rc-hr", bucket(time, st.heartrate && st.heartrate.data, N), "c-hr", { fmt: (v) => Math.round(v) + " bpm", refs: S.hrZ2 ? [{ v: S.hrZ2, label: "Z2 top" }] : [] });
    chart("Cadence", "rc-cad", bucket(time, st.cadence && st.cadence.data, N), "c-cad", { min: 0, fmt: (v) => Math.round(v) + " rpm" });
    chart("Speed", "rc-spd", bucket(time, st.velocity_smooth && st.velocity_smooth.data.map((v) => v == null ? null : v * 3.6), N), "c-spd", { min: 0, fmt: (v) => round(v, 1) + " km/h" });
    if (!(A.trainer || /Virtual/.test(A.type || ""))) chart("Elevation", "rc-alt", bucket(time, st.altitude && st.altitude.data, N), "c-alt", { area: true, fmt: (v) => Math.round(v) + " m" });

    // zones
    const pz = (A.icu_zone_times || []).filter((z) => /^Z\d$/.test(z.id));
    const pzl = ["Recovery", "Zone 2", "Tempo", "Threshold", "VO2max", "Anaerobic", "Sprint"];
    if (pz.some((z) => z.secs)) body.append(zoneBars("Time in power zones", pz.map((z, i) => ({ k: pzl[i] || z.id, s: z.secs })), "pz"));
    const hz = A.icu_hr_zone_times || [];
    if (hz.some((x) => x)) body.append(zoneBars("Time in HR zones", hz.map((x, i) => ({ k: "Z" + (i + 1), s: x })), "hz"));

    // best efforts in this ride
    const c = R.curve;
    if (c && c.secs && c.watts) {
      const best = (sec) => { const i = c.secs.indexOf(sec); return i >= 0 ? c.watts[i] : null; };
      const row = el("div", { class: "stats bests" });
      for (const [lab, sec] of [["5 s", 5], ["1 min", 60], ["5 min", 300], ["20 min", 1200], ["60 min", 3600]]) { const v = best(sec); if (v) row.append(stat(lab, v, "W", sec >= 1200 ? "v-blue" : sec >= 300 ? "v-good" : "v-warn")); }
      if (row.childNodes.length) body.append(el("h3", { class: "gh", text: "Best power in this ride" }), row);
    }

    // intervals / laps
    const ivs = (A.icu_intervals || []).filter((iv) => iv.moving_time >= 20);
    if (ivs.length > 1) {
      const t = el("table", { class: "tbl" });
      t.append(el("thead", {}, el("tr", {}, ...["", "Time", "Watts", "% FTP", "HR", "rpm"].map((h, i) => el("th", { class: i > 1 ? "num" : "", text: h })))));
      const tb = el("tbody");
      ivs.forEach((iv, k) => tb.append(el("tr", { class: iv.type === "WORK" ? "work" : "" },
        el("td", { text: iv.type === "WORK" ? "Work" : iv.type === "RECOVERY" ? "Easy" : String(k + 1) }), el("td", { text: mmss(iv.moving_time) }),
        el("td", { class: "num", text: iv.average_watts != null ? String(iv.average_watts) : "–" }), el("td", { class: "num", text: iv.average_watts && f ? Math.round(100 * iv.average_watts / f) + "%" : "–" }),
        el("td", { class: "num", text: iv.average_heartrate != null ? String(Math.round(iv.average_heartrate)) : "–" }), el("td", { class: "num", text: iv.average_cadence != null ? String(Math.round(iv.average_cadence)) : "–" }))));
      t.append(tb); body.append(el("h3", { class: "gh", text: "Intervals" }), t);
    }

    // route outline for outdoor rides (drawn from GPS points, no map service needed)
    const ll = st.latlng;
    if (ll && ll.data && ll.data.length > 10 && !(A.trainer || /Virtual/.test(A.type || ""))) {
      const lat = ll.data, lng = ll.data2 || null;
      const pts = [];
      for (let i = 0; i < lat.length; i += Math.max(1, Math.floor(lat.length / 600))) {
        const la = Array.isArray(lat[i]) ? lat[i][0] : lat[i], lo = Array.isArray(lat[i]) ? lat[i][1] : lng ? lng[i] : null;
        if (la != null && lo != null) pts.push([lo * Math.cos(la * Math.PI / 180), la]);
      }
      if (pts.length > 10) {
        const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), sc = 280 / Math.max(x1 - x0, y1 - y0, 1e-9);
        const W = (x1 - x0) * sc + 20, H = (y1 - y0) * sc + 20;
        const dstr = pts.map((p, i) => (i ? "L" : "M") + ((p[0] - x0) * sc + 10).toFixed(1) + "," + ((y1 - p[1]) * sc + 10).toFixed(1)).join("");
        const sv2 = svg("svg", { viewBox: `0 0 ${W.toFixed(0)} ${H.toFixed(0)}`, class: "route", role: "img", "aria-label": "Route outline" });
        sv2.append(svg("path", { d: dstr, class: "route-ln" }));
        body.append(el("h3", { class: "gh", text: "Strecke" }), sv2);
      }
    }
    if (A.description && !/^\s*$/.test(A.description)) body.append(el("h3", { class: "gh", text: "Notes" }), el("p", { class: "small pre", text: A.description }));
  }
  function zoneBars(title, rows, cls) {
    const tot = rows.reduce((x, r) => x + (r.s || 0), 0) || 1;
    const box = el("div", { class: "zones-bars " + cls });
    box.append(el("h3", { class: "gh", text: title }));
    rows.forEach((r, i) => {
      const pct = 100 * (r.s || 0) / tot;
      const bar = el("span", { class: "zb-bar z" + (i + 1) }); bar.style.width = Math.max(pct, r.s ? 1.5 : 0).toFixed(1) + "%";
      box.append(el("div", { class: "zb" }, el("span", { class: "zb-k", text: r.k }), el("span", { class: "zb-track" }, bar), el("span", { class: "zb-v", text: r.s ? `${hm(r.s / 60)} · ${Math.round(pct)}%` : "–" })));
    });
    return box;
  }
  function openOtherAct(a) {
    openDetail(a.name || a.type, (b) => {
      const d = (a.start_date_local || "").slice(0, 10);
      b.append(el("p", { class: "muted small", text: fmtDate(d, { weekday: "long", day: "numeric", month: "long" }) + " · " + (a.start_date_local || "").slice(11, 16) }));
      b.append(el("div", { class: "stats" },
        stat("Time", hm((a.moving_time || a.elapsed_time || 0) / 60), "", "v-white"),
        stat("Avg HR", a.average_heartrate != null ? Math.round(a.average_heartrate) : null, "bpm", "v-hr"),
        stat("Max HR", a.max_heartrate, "bpm", "v-hr"),
        stat("Load", a.icu_training_load, "", "v-blue"),
        stat("Calories", a.calories, "kcal", "v-warn")));
      const sets = parseBevel(a.description || "");
      if (sets.length) {
        for (const ex of sets) {
          const vol = ex.sets.reduce((x, s2) => x + (s2.kg || 0) * (s2.reps || 0), 0);
          b.append(el("div", { class: "ex" }, el("div", { class: "ex-h" }, el("b", { text: ex.name }), vol ? el("span", { class: "v-blue", text: Math.round(vol) + " kg" }) : null),
            el("div", { class: "chips" }, ...ex.sets.map((s2) => el("span", { class: "chip", text: s2.kg != null ? `${String(s2.kg)} kg × ${s2.reps}` : s2.raw })))));
        }
      } else if (a.description) b.append(el("p", { class: "small pre", text: a.description }));
    });
  }
  // Bevel writes "Exercise · equipment" then "• Set 1 — 90 kg × 9" lines.
  function parseBevel(txt) {
    const out = []; let cur = null;
    for (const line0 of txt.split(/\n/)) {
      const line = line0.trim(); if (!line || /^Getrackt|^Tracked/i.test(line)) continue;
      const m = line.match(/^[•\-]\s*(?:Set|Satz)\s*\d+\s*[—–-]\s*(.+)$/i);
      if (m) {
        if (!cur) continue;
        const w = m[1].match(/([\d.,]+)\s*kg\s*[×x]\s*(\d+)/i), r = m[1].match(/^(\d+)\s*(?:reps|Wdh)/i);
        cur.sets.push(w ? { kg: parseFloat(w[1].replace(",", ".")), reps: +w[2] } : r ? { kg: null, reps: +r[1], raw: m[1] } : { raw: m[1] });
      } else { cur = { name: line.split(" · ")[0], eq: line.split(" · ")[1] || "", sets: [] }; out.push(cur); }
    }
    return out.filter((e) => e.sets.length);
  }
  // ------------------------------------------------------------ 3D heroes (loaded only when Cycling or Gym is opened)
  let sceneMod = null, athlete3d = null, athleteKey = "";
  function scenes() {
    if (!sceneMod) sceneMod = import("./scene3d.js?v=" + BUILD).catch(() => null);
    return sceneMod;
  }
  // ------------------------------------------------------------ gym: routine cards (Set · KG · Reps · Rest), live tracking, progress
  const gymWeights = () => { try { return JSON.parse(localStorage.getItem(LS.gym) || "{}"); } catch (e) { return {}; } };
  const jget = (k, def) => { try { return JSON.parse(localStorage.getItem(k) || "null") || def; } catch (e) { return def; } };
  const GLK = (d) => "coach.gymLog." + d, GLIVE = "coach.gymLive";
  function gymLogOf(d) { return jget(GLK(d), null); }
  const gymLive = () => jget(GLIVE, null);
  const saveLive = (L) => localStorage.setItem(GLIVE, JSON.stringify(L));
  const fmtKg = (v) => !v ? "–" : v >= 1000 ? round(v / 1000, 1) + " t" : Math.round(v) + " kg";
  function gymTotals(gl) { let sets = 0, vol = 0; for (const e of gl.ex) for (const s2 of e.sets) { sets++; vol += (s2.kg || 0) * (s2.reps || 0); } return { sets, vol }; }
  const EQUIP = [[/smith/i, "Smith machine"], [/machine|maschine|chest fly/i, "Machine"], [/barbell|langhantel|bench press|bankdr|military/i, "Barbell"], [/ez-?bar|sz-?stange/i, "EZ bar"], [/dumbbell|kurzhantel|hammer/i, "Dumbbells"], [/cable|kabel|face pull|pulldown|latzug|pushdown|seated .*row/i, "Cable"], [/pull-?up|klimmz|leg raise|plank|körpergewicht/i, "Bodyweight"]];
  const equipOf = (n) => (EQUIP.find(([rx]) => rx.test(n)) || [0, "Free weight"])[1];
  // the same exercise in the plan (English) and in Bevel (often German)
  const EXK = [["latpull", /lat ?pull|latzug/i], ["cablerow", /seated cable row|kabelrudern|rudern.*(sitz|kabel)|cable row/i], ["machinerow", /machine.*row|rudermaschine|maschinen.*rudern|row machine/i], ["facepull", /face ?pull/i],
    ["reardelt", /rear delt|reverse (fly|butterfly)|butterfly reverse/i], ["ezcurl", /(ez|sz).*curl|curl.*(ez|sz)/i], ["hammer", /hammer/i], ["bench", /bench press|bankdr/i], ["pullup", /pull-?up|klimmz/i],
    ["smithpress", /smith.*(shoulder|schulter)/i], ["military", /military|overhead press|schulterdr/i], ["inclinepress", /incline.*(chest )?press|schrägbank/i], ["chestpress", /chest press|brustpresse/i], ["fly", /fly|butterfly/i],
    ["lateral", /lateral|seitheb/i], ["ohtri", /overhead.*tri|über ?kopf.*tri|french/i], ["pushdown", /pushdown|trizepsdr|tricep.*press/i], ["legraise", /leg raise|beinheb/i], ["plank", /plank|unterarmst|stütz/i]];
  const exKey = (n) => { const m = EXK.find(([, rx]) => rx.test(n)); return m ? m[0] : String(n).toLowerCase().replace(/[^a-z]/g, ""); };
  const e1rm = (kg, reps) => typeof kg === "number" && kg > 0 && reps > 0 && reps <= 15 ? kg * (1 + reps / 30) : null;
  /** every gym session we know: tracked here, plus Bevel sessions from Strava/intervals; newest first, one per day (tracked here wins) */
  function gymHistory() {
    const byDay = {};
    for (const x of gymSessions()) if (x.ex.length) byDay[x.d] = { d: x.d, src: "bevel", a: x.a, ex: x.ex.map((e) => ({ n: e.name, sets: e.sets.filter((s2) => s2.reps) })) };
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf("coach.gymLog.") === 0) { const gl = gymLogOf(k.slice(13)); if (gl && gl.ex) byDay[k.slice(13)] = Object.assign({ d: k.slice(13), src: "here" }, gl); } }
    return Object.values(byDay).sort((a, b) => (a.d < b.d ? 1 : -1));
  }
  let HIST = null, histGen = -1;
  const hist = () => { if (histGen !== renderGen || !HIST) { HIST = gymHistory(); histGen = renderGen; } return HIST; };
  function lastFor(name, before) { const k = exKey(name); for (const h of hist()) { if (before && h.d >= before) continue; const e = h.ex.find((x) => exKey(x.n) === k); if (e && e.sets.length) return { d: h.d, sets: e.sets }; } return null; }
  function bestFor(name) {
    const k = exKey(name); let best = null; const pts = [];
    for (const h of hist().slice().reverse()) { const e = h.ex.find((x) => exKey(x.n) === k); if (!e) continue; let top = null; for (const s2 of e.sets) { const v = e1rm(s2.kg, s2.reps); if (v && (!top || v > top.v)) top = { v, kg: s2.kg, reps: s2.reps }; } if (top) { pts.push({ d: h.d, v: top.v }); if (!best || top.v > best.v) best = Object.assign({ d: h.d }, top); } }
    return { best, pts };
  }
  const repRange = (reps) => { const r = String(reps).match(/\d+/g) || []; return { lo: +r[0] || 0, hi: +(r[1] || r[0]) || 0 }; };
  const restCfg = () => jget("coach.gymRest", {}), setsCfg = () => jget("coach.gymSets", {});
  function exPlan(g, it, sessionSets) {
    const [name, reps, start, n] = it, k = g + ":" + name, saved = gymWeights();
    const sc = setsCfg()[k];
    const ns = sc != null ? sc : Math.min(n || 3, sessionSets || 3);
    const rr = repRange(reps), rest = restCfg()[k] || (rr.hi && rr.hi <= 6 ? 180 : rr.hi <= 10 ? 120 : 90);
    const kg = saved[k] != null ? saved[k] : start;
    return { k, name, reps, rr, n: ns, rest, kg, kgTxt: typeof kg === "number" ? kg + " kg" : String(kg) };
  }
  // progression: all sets at the top of the range last time -> a bit more weight now
  const stepFor = (name, kg) => /dumbbell|hammer|lateral|fly \(dumb|rear delt/i.test(name) || kg < 20 ? 1 : 2.5;
  function nextUp(name, rr, last) {
    if (!last || !rr.hi || last.sets.length < 2) return null;
    const kg = last.sets[0].kg;
    if (typeof kg !== "number" || !last.sets.every((s2) => s2.kg === kg && s2.reps >= rr.hi)) return null;
    return kg + stepFor(name, kg);
  }
  let gxProg = null, gxEdit = false;
  function gymFocus() {
    for (let i = 0; i < 8; i++) {
      const d = addDays(today(), i), s = i === 0 ? decide(d).s : planned(d);
      if (s.gym && P.gym[s.gym]) return { d, i, s, G: P.gym[s.gym] };
    }
    return null;
  }
  const MUSCLE_RX = [
    ["chest", /chest|bench|brust|fly|flys|pec|bankdr/i],
    ["shoulders", /shoulder|military|lateral|seitheb|schulter|overhead press|face pull|rear delt|delt|frontheb/i],
    ["triceps", /tricep|trizep|pushdown|dip|french/i],
    ["biceps", /curl|bizep|bicep/i],
    ["back", /row|rudern|pulldown|latzug|pull-?up|klimmz|\blat\b|back|rücken|pullover/i],
    ["forearms", /hammer|forearm|unterarm|wrist/i],
    ["core", /core|plank|crunch|\babs?\b|bauch|leg raise|beinheb|russian|pallof|hollow/i]
  ];
  const MUSCLE_NAME = { chest: "Chest", shoulders: "Shoulders", triceps: "Triceps", biceps: "Biceps", back: "Back", forearms: "Forearms", core: "Core" };
  function musclesOf(name) { return MUSCLE_RX.filter(([, rx]) => rx.test(name)).map(([k]) => k); }
  const andList = (a) => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " & " + a[a.length - 1];
  async function ensureAthlete(targets) {
    if (!$("gx-3d-f").open) return;
    const kg = (lastWith(today(), "weight") || {}).v || 78;
    const key = kg + "|" + targets.join(",");
    if (athlete3d && athleteKey === key) return;
    if (athlete3d && athleteKey.split("|")[0] === String(kg)) { athlete3d.setTargets(targets); athleteKey = key; return; }
    const M = await scenes(); if (!M) { $("athlete3d").classList.add("hidden"); return; }
    try { if (athlete3d) athlete3d.dispose(); athlete3d = M.mountAthlete($("athlete3d"), { weight: kg, height: 1.84, targets }); athleteKey = key; }
    catch (e) { $("athlete3d").classList.add("hidden"); }
  }
  function curProg() { const L = gymLive(); if (L) return L.g; if (gxProg && P.gym[gxProg]) return gxProg; const f = gymFocus(); return f ? f.s.gym : "A"; }
  function renderGym() {
    const L = gymLive(), g = curProg(), G = P.gym[g], f = gymFocus();
    const isNext = f && f.s.gym === g, sessSets = L ? L.ss : isNext ? f.s.sets : 3;
    const items = orderedItems(g).map((it) => exPlan(g, it, sessSets));
    const targets = [...new Set(items.flatMap((x) => musclesOf(x.name)))];
    const nSets = items.reduce((a, x) => a + (L && L.ex[x.name] ? L.ex[x.name].length : x.n), 0);
    // header: icon, type, muscles, counts, when, program switch
    const head = clear($("gx-head"));
    const when = L ? "In progress" : !isNext ? G.day : f.i === 0 ? "Today" : f.i === 1 ? "Tomorrow" : fmtDate(f.d, { weekday: "long" });
    head.append(el("span", { class: "gx-ic" + (L ? " live" : "") }, icon("gym")),
      el("p", { class: "gx-k", text: G.name }),
      el("h3", { class: "gx-t", text: andList(targets.map((t) => MUSCLE_NAME[t])) || G.name }),
      el("p", { class: "gx-s" }, el("span", { text: `${items.length} exercises · ${nSets} sets` }), el("span", { class: "gx-when" + (isNext && f.i === 0 || L ? " now" : ""), text: when })));
    const seg = el("div", { class: "gx-seg", role: "tablist", "aria-label": "Program" });
    for (const k of ["A", "B", "C"]) {
      const b = el("button", { type: "button", role: "tab", class: k === g ? "on" : "", "aria-selected": k === g ? "true" : "false" }, el("b", { text: k }), el("span", { text: P.gym[k].name.split(" · ")[1].replace("Upper strength + core", "Upper") }));
      if (L && k !== g) b.disabled = true;
      b.addEventListener("click", () => { if (gymLive()) return; gxProg = k; renderGym(); });
      seg.append(b);
    }
    head.append(seg);
    // live bar
    $("gx-live").classList.toggle("hidden", !L);
    $("gx-rh-t").textContent = L ? "Log your sets" : "Routine";
    const eb = $("gx-edit"); eb.classList.toggle("hidden", !!L); eb.classList.toggle("on", gxEdit); eb.querySelector("span").textContent = gxEdit ? "Done" : "Edit";
    $("gx-actions").classList.toggle("hidden", !!L || gxEdit);
    // exercise cards
    const list = clear($("gx-list"));
    items.forEach((x) => list.append(exCard(g, x, L)));
    if (gxEdit && gymOrders()[g]) { const rb = el("button", { type: "button", class: "wk-reset", text: "Original order" }); rb.addEventListener("click", () => { const o = gymOrders(); delete o[g]; localStorage.setItem(OK, JSON.stringify(o)); renderGym(); }); list.append(rb); }
    renderGymWeek(); renderGymProgress(g, items); renderGymRecent();
    $("gx-3d-sum").textContent = targets.map((t) => MUSCLE_NAME[t]).slice(0, 3).join(", ");
    ensureAthlete(targets);
    renderTimer(); renderRest();
  }
  /** one exercise like a card: picture, name, equipment · sets, then Set · KG · Reps · Rest */
  function exCard(g, x, L) {
    const last = lastFor(x.name, L ? L.d : null), up = nextUp(x.name, x.rr, last);
    const live = L && L.ex[x.name];
    const card = el("div", { class: "gx-ex" + (live && live.length && live.every((s2) => s2.done) ? " isok" : ""), "data-n": x.name });
    const mus = musclesOf(x.name)[0] || "core";
    const sub = `${equipOf(x.name)} · ${live ? live.length : x.n} sets`;
    const h = el("div", { class: "gx-exh" },
      gxEdit ? el("button", { type: "button", class: "gx-grip", "aria-label": "Drag to reorder " + x.name, text: "≡" }) : null,
      el("span", { class: "gx-th m-" + mus, "aria-hidden": "true" }, el("i", { text: (MUSCLE_NAME[mus] || "").slice(0, 2) }), icon("gym")),
      el("span", { class: "gx-nm" }, el("b", { text: x.name }), el("small", { text: sub })),
      up && !gxEdit ? el("span", { class: "gx-up", title: "Last time every set hit the top of the range" }, el("b", { text: "↑ " + up + " kg" })) : null);
    card.append(h);
    const grid = el("div", { class: "gx-grid" + (L ? " live" : "") });
    grid.append(el("span", { class: "gx-gh", text: "Set" }), el("span", { class: "gx-gh", text: "kg" }), el("span", { class: "gx-gh", text: "Reps" }), el("span", { class: "gx-gh", text: L ? "Done" : "Rest" }));
    const n = live ? live.length : x.n;
    for (let i = 0; i < n; i++) {
      const ls = last && (last.sets[i] || last.sets[last.sets.length - 1]);
      const kg0 = up || (typeof x.kg === "number" ? x.kg : ls && ls.kg != null ? ls.kg : x.kg);
      if (L) {
        const s2 = live[i];
        const kgI = el("input", { class: "gx-in", type: "text", inputmode: "decimal", value: s2.kg != null ? String(s2.kg) : "", placeholder: String(kg0), "aria-label": `${x.name} set ${i + 1} kg` });
        const rI = el("input", { class: "gx-in", type: "text", inputmode: "numeric", value: s2.reps != null ? String(s2.reps) : "", placeholder: ls && ls.reps ? String(ls.reps) : x.reps, "aria-label": `${x.name} set ${i + 1} reps` });
        const upd = () => { const Lx = gymLive(); if (!Lx) return; const t = Lx.ex[x.name][i]; const kv = kgI.value.trim().replace(",", "."), rv = rI.value.trim(); t.kg = kv === "" ? null : isNaN(+kv) ? kv : +kv; t.reps = rv === "" ? null : parseInt(rv, 10) || null; saveLive(Lx); };
        kgI.addEventListener("change", upd); rI.addEventListener("change", upd);
        const ck = el("button", { type: "button", class: "gx-ck" + (s2.done ? " on" : ""), "aria-pressed": s2.done ? "true" : "false", "aria-label": `Set ${i + 1} done` }, icon("check"));
        ck.addEventListener("click", () => {
          const Lx = gymLive(); if (!Lx) return; const t = Lx.ex[x.name][i];
          upd(); t.done = !t.done;
          if (t.done) { if (t.kg == null) t.kg = typeof kg0 === "number" ? kg0 : kg0; if (t.reps == null) t.reps = ls && ls.reps ? ls.reps : x.rr.hi || x.rr.lo; startRest(x.rest); }
          saveLive(Lx); renderGym();
        });
        grid.append(el("span", { class: "gx-set" + (s2.done ? " on" : ""), text: String(i + 1) }), kgI, rI, ck);
      } else {
        let kgCell = el("span", { class: "gx-v" }, el("span", { text: String(kg0) }));
        if (gxEdit && i === 0) { const kgB = el("button", { type: "button", class: "gx-v ed" }, el("span", { text: String(x.kg) })); kgB.addEventListener("click", () => editWeight(kgB, x.k, x.kg)); kgCell = kgB; }
        const repsT = ls && ls.reps && !up ? ls.reps : x.reps;
        const restB = el(gxEdit ? "button" : "span", gxEdit ? { type: "button", class: "gx-v" } : { class: "gx-v" }, el("span", { text: mmss(x.rest) }));
        if (gxEdit) restB.addEventListener("click", () => { const R = [60, 90, 120, 150, 180, 240]; const c = restCfg(); c[x.k] = R[(R.indexOf(x.rest) + 1) % R.length]; localStorage.setItem("coach.gymRest", JSON.stringify(c)); renderGym(); });
        const rt = String(repsT).replace(/\s*per side/i, ""), timed = /\d\s*s\b/.test(rt);
        grid.append(el("span", { class: "gx-set", text: String(i + 1) }), kgCell, el("span", { class: "gx-v" }, el("span", { text: rt }), el("small", { text: timed ? "" : " reps" })), restB);
      }
    }
    card.append(grid);
    // below: last time and best, or add/remove sets
    const foot = el("div", { class: "gx-foot" });
    if (gxEdit) {
      const minus = el("button", { type: "button", class: "gx-pm", "aria-label": "One set less", text: "−" }), plus = el("button", { type: "button", class: "gx-pm", "aria-label": "One set more", text: "+" });
      const set = (v) => { const c = setsCfg(); c[x.k] = Math.max(1, Math.min(6, v)); localStorage.setItem("coach.gymSets", JSON.stringify(c)); renderGym(); };
      minus.addEventListener("click", () => set(x.n - 1)); plus.addEventListener("click", () => set(x.n + 1));
      foot.append(el("span", { class: "gx-fk", text: "Sets" }), minus, el("b", { text: String(x.n) }), plus, el("span", { class: "gx-fk r", text: "Tap kg or rest to change" }));
    } else {
      const bf = bestFor(x.name);
      if (last) foot.append(el("span", { class: "gx-fk" }, el("small", { text: "Last " + fmtDate(last.d, { day: "numeric", month: "short" }) + " " }), document.createTextNode(last.sets.map((s2) => (s2.kg != null ? s2.kg : "BW") + "×" + s2.reps).join("  "))));
      else foot.append(el("span", { class: "gx-fk" }, el("small", { text: "Target " }), document.createTextNode(x.reps + " reps · stop 2–3 before failure")));
      if (bf.best) foot.append(el("span", { class: "gx-fk r" }, el("small", { text: "Best " }), document.createTextNode(Math.round(bf.best.v) + " kg")));
      if (L) { const add = el("button", { type: "button", class: "gx-add", text: "+ Set" }); add.addEventListener("click", () => { const Lx = gymLive(); const arr = Lx.ex[x.name]; arr.push({ kg: (arr[arr.length - 1] || {}).kg ?? null, reps: null, done: false }); saveLive(Lx); renderGym(); }); foot.append(add); }
    }
    card.append(foot);
    return card;
  }
  function editWeight(btn, k, cur) {
    const inp = el("input", { type: "text", inputmode: "decimal", class: "gx-in", value: String(cur) });
    btn.replaceWith(inp); inp.focus(); inp.select();
    const done = () => {
      const raw = inp.value.trim().replace(",", ".");
      const s = gymWeights();
      if (raw === "") delete s[k]; else s[k] = isNaN(Number(raw)) ? raw : Number(raw);
      localStorage.setItem(LS.gym, JSON.stringify(s)); renderGym();
    };
    inp.addEventListener("blur", done); inp.addEventListener("keydown", (e) => { if (e.key === "Enter") inp.blur(); });
  }
  // exercise order per program, changed by dragging the handle in edit mode (kept on this device)
  const OK = "coach.gymOrder";
  const gymOrders = () => jget(OK, {});
  function orderedItems(g) {
    const items = P.gym[g].items, ord = gymOrders()[g];
    if (!ord) return items;
    const pos = (n) => { const i = ord.indexOf(n); return i < 0 ? 999 : i; };
    return items.slice().sort((x, y) => pos(x[0]) - pos(y[0]));
  }
  (function dragEx() {
    const list = $("gx-list");
    list.addEventListener("pointerdown", (e) => {
      const h = e.target.closest(".gx-grip"); if (!h) return;
      e.preventDefault();
      const card = h.closest(".gx-ex"); card.classList.add("dragging");
      const g = curProg();
      const move = (ev) => {
        const cards = [...list.querySelectorAll(".gx-ex")].filter((r) => r !== card);
        let before = null;
        for (const r of cards) { const b = r.getBoundingClientRect(); if (ev.clientY < b.top + b.height / 2) { before = r; break; } }
        if (before !== card.nextSibling) list.insertBefore(card, before || list.querySelector(".wk-reset"));
      };
      const up = () => {
        window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
        card.classList.remove("dragging");
        const o = gymOrders(); o[g] = [...list.querySelectorAll(".gx-ex")].map((r) => r.dataset.n);
        if (o[g].join("|") === P.gym[g].items.map((i) => i[0]).join("|")) delete o[g];
        localStorage.setItem(OK, JSON.stringify(o)); renderGym();
      };
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
    });
  })();
  // start / finish a session
  function startGym() {
    const g = curProg(), f = gymFocus(), ss = f && f.s.gym === g && f.i === 0 ? f.s.sets : 3;
    const ex = {};
    for (const it of orderedItems(g)) { const x = exPlan(g, it, ss); ex[x.name] = Array.from({ length: x.n }, () => ({ kg: null, reps: null, done: false })); }
    saveLive({ g, d: today(), ss, at: Date.now(), ex });
    localStorage.setItem(TK, JSON.stringify({ acc: 0, start: Date.now() }));
    gxEdit = false;
    try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch (e) { /* ignore */ }
    renderGym();
    window.scrollTo({ top: Math.max(0, $("gx-live").getBoundingClientRect().top + window.scrollY - 80), behavior: calm.matches ? "auto" : "smooth" });
  }
  function finishGym() {
    const L = gymLive(); if (!L) return;
    const b = $("gx-finish");
    const anyDone = Object.values(L.ex).some((a) => a.some((s2) => s2.done));
    if (!b.classList.contains("arm")) { b.classList.add("arm"); window.FX.swapText(b, anyDone ? "Save?" : "Discard?"); setTimeout(() => { b.classList.remove("arm"); window.FX.swapText(b, "Finish"); }, 2600); return; }
    b.classList.remove("arm"); window.FX.swapText(b, "Finish");
    const t = timerState(), secs = Math.round((t.acc + (t.start ? Date.now() - t.start : 0)) / 1000);
    localStorage.removeItem(GLIVE); localStorage.removeItem(TK); const r = restState(); r.end = null; saveRest(r);
    if (!anyDone) { showToast("Session discarded.", null, "info"); renderAll(); return; }
    const out = { g: L.g, at: L.at, secs, ex: [] }, ups = [];
    const saved = gymWeights();
    for (const it of orderedItems(L.g)) {
      const name = it[0], sets = (L.ex[name] || []).filter((s2) => s2.done).map((s2) => ({ kg: s2.kg, reps: s2.reps }));
      if (!sets.length) continue;
      out.ex.push({ n: name, sets });
      const rr = repRange(it[1]), kg = sets[0].kg;
      if (typeof kg === "number") {
        const k = L.g + ":" + name;
        const hit = sets.length >= 2 && sets.every((s2) => s2.kg === kg && s2.reps >= rr.hi);
        saved[k] = hit ? kg + stepFor(name, kg) : kg;
        if (hit) ups.push(name + " " + saved[k] + " kg");
      }
    }
    localStorage.setItem(LS.gym, JSON.stringify(saved));
    const prev = gymLogOf(L.d);
    if (prev && prev.ex) { for (const e of prev.ex) if (!out.ex.find((x) => x.n === e.n)) out.ex.push(e); out.secs += prev.secs || 0; }
    localStorage.setItem(GLK(L.d), JSON.stringify(out));
    const tt = gymTotals(out);
    showToast(`Gym saved · ${tt.sets} sets · ${fmtKg(tt.vol)}` + (ups.length ? ` · next time: ${ups.slice(0, 2).join(", ")}` : ""), null, "ok");
    window.FX.confetti && window.FX.confetti();
    renderAll();
  }
  /** this week: sessions, sets, volume, hard sets per muscle (target 10–20) */
  function renderGymWeek() {
    const box = clear($("gx-week")), mon = mondayOf(today());
    const wk = hist().filter((h) => h.d >= mon && h.d <= addDays(mon, 6));
    let nPlan = 0; for (let i = 0; i < 7; i++) { const d = addDays(mon, i); if ((d === today() ? decide(d).s : planned(d)).gym) nPlan++; }
    let sets = 0, vol = 0; const per = {};
    for (const h of wk) for (const e of h.ex) for (const s2 of e.sets) { sets++; vol += (s2.kg || 0) * (s2.reps || 0); for (const m of musclesOf(e.n)) per[m] = (per[m] || 0) + 1; }
    const stub = S.activities.filter((a) => isGymAct(a) && (a.start_date_local || "") >= mon && !wk.find((h) => h.d === (a.start_date_local || "").slice(0, 10))).length;
    box.append(el("div", { class: "card-h" }, el("h3", { text: "This week" })),
      el("div", { class: "ss-stats four gx-ws" },
        ssStat("gym", (wk.length + stub) + "/" + nPlan, "", "Sessions"),
        ssStat("check", String(sets), "", "Sets"),
        ssStat("flame", fmtKg(vol), "", "Volume"),
        ssStat("clock", hm(wk.reduce((a, h) => a + (h.secs || (h.a ? (h.a.moving_time || h.a.elapsed_time || 0) : 0)), 0) / 60), "", "Time")));
    const bars = el("div", { class: "gx-mb" });
    for (const m of ["chest", "back", "shoulders", "biceps", "triceps", "core"]) {
      const v = per[m] || 0, pct = Math.min(100, v / 20 * 100);
      const fill = el("i", { class: v >= 10 ? "ok" : "" }); fill.style.transform = `scaleX(${(pct / 100).toFixed(3)})`;
      bars.append(el("div", { class: "gx-mr" }, el("span", { text: MUSCLE_NAME[m] }), el("span", { class: "gx-mt" }, fill, el("u")), el("b", { text: String(v) })));
    }
    box.append(el("p", { class: "ss-h", text: "Sets per muscle · aim 10–20" }), bars);
  }
  /** progress: best estimated 1-rep max per exercise of this program, with a small trend line */
  function renderGymProgress(g, items) {
    const box = clear($("gx-prog")); let n = 0;
    for (const x of items) {
      const bf = bestFor(x.name), last = lastFor(x.name);
      const row = el("div", { class: "gx-pr" }, el("span", { class: "gx-pn" }, el("b", { text: x.name }), el("small", { text: last ? "Last " + last.sets.map((s2) => (s2.kg != null ? s2.kg : "BW") + "×" + s2.reps).join(" ") : "No sets yet" })));
      if (bf.pts.length > 1) {
        const pts = bf.pts.slice(-10), lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v)), sp = hi - lo || 1;
        const sv0 = svg("svg", { viewBox: "0 0 60 24", class: "gx-spark", "aria-hidden": "true" });
        sv0.append(svg("polyline", { points: pts.map((p, i) => (i * 60 / (pts.length - 1)).toFixed(1) + "," + (21 - (p.v - lo) / sp * 18).toFixed(1)).join(" ") }));
        row.append(sv0);
      }
      row.append(el("span", { class: "gx-pv" }, el("b", { text: bf.best ? Math.round(bf.best.v) + "" : "–" }), el("small", { text: bf.best ? "kg 1RM" : "" })));
      if (bf.best) n++;
      box.append(row);
    }
    $("gx-prog-sum").textContent = n ? n + " exercises tracked" : "";
  }
  function renderGymRecent() {
    const box = $("gym-recent"); if (!box) return;
    clear(box);
    const list = hist().slice(0, 6);
    const stubs = S.activities.filter((a) => isGymAct(a) && !list.find((h) => h.d === (a.start_date_local || "").slice(0, 10))).slice(0, 3);
    if (!list.length && !stubs.length) { box.append(el("p", { class: "muted small", text: "No gym sessions yet. Tap Start to track one." })); return; }
    const items = list.map((h) => ({ d: h.d, h })).concat(stubs.map((a) => ({ d: (a.start_date_local || "").slice(0, 10), a }))).sort((x, y) => (x.d < y.d ? 1 : -1)).slice(0, 6);
    for (const it of items) {
      const d = it.d, t = it.h ? gymTotals(it.h) : null, a = it.a || (it.h && it.h.a);
      const row = el("button", { type: "button", class: "ride-row gym-row" },
        el("span", { class: "rr-d" }, el("b", { text: String(parse(d).getDate()) }), el("span", { text: parse(d).toLocaleDateString("en-GB", { month: "short" }) })),
        el("span", { class: "rr-t" }, el("b", { text: it.h && it.h.g && P.gym[it.h.g] ? P.gym[it.h.g].name : a ? a.name || "Gym" : "Gym" }), el("span", { class: "mini-s", text: [it.h && it.h.secs ? hm(it.h.secs / 60) : a ? hm((a.moving_time || a.elapsed_time || 0) / 60) : null, t ? it.h.ex.length + " exercises · " + t.sets + " sets" : "no sets"].filter(Boolean).join(" · ") })),
        el("span", { class: "rr-n" }, el("b", { class: "v-white", text: t ? fmtKg(t.vol) : "–" }), el("span", { text: "Volume" })));
      row.addEventListener("click", () => { selDay = d; switchTab("plan"); renderWeek(); });
      box.append(row);
    }
  }
  /** Set · kg · Reps table like the routine card, read only */
  function exTable(name, sets, eq) {
    const mus = musclesOf(name)[0] || "core", vol = sets.reduce((y, s2) => y + (s2.kg || 0) * (s2.reps || 0), 0);
    const card = el("div", { class: "gx-ex ro" },
      el("div", { class: "gx-exh" }, el("span", { class: "gx-th m-" + mus, "aria-hidden": "true" }, el("i", { text: (MUSCLE_NAME[mus] || "").slice(0, 2) }), icon("gym")), el("span", { class: "gx-nm" }, el("b", { text: name }), el("small", { text: `${eq ? equipOf(eq) : equipOf(name)} · ${sets.length} sets` + (vol ? " · " + fmtKg(vol) : "") }))));
    const grid = el("div", { class: "gx-grid three" }, el("span", { class: "gx-gh", text: "Set" }), el("span", { class: "gx-gh", text: "kg" }), el("span", { class: "gx-gh", text: "Reps" }));
    sets.forEach((s2, i) => grid.append(el("span", { class: "gx-set", text: String(i + 1) }), el("span", { class: "gx-v" }, el("span", { text: s2.kg != null ? String(s2.kg) : s2.raw || "–" })), el("span", { class: "gx-v" }, el("span", { text: s2.reps != null ? String(s2.reps) : "–" }), el("small", { text: " reps" }))));
    card.append(grid);
    return card;
  }
  function gymSessions() {
    return S.activities.filter(isGymAct).map((a) => {
      const ex = parseBevel(a.description || "");
      return { a, d: (a.start_date_local || "").slice(0, 10), ex, vol: ex.reduce((x, e) => x + e.sets.reduce((y, s2) => y + (s2.kg || 0) * (s2.reps || 0), 0), 0) };
    });
  }

  // session timer (kept on this device, survives closing the app)
  const TK = "coach.gymTimer";
  const timerState = () => jget(TK, { acc: 0, start: null });
  let timerTick = null;
  function renderTimer() {
    const t = timerState(), ms = t.acc + (t.start ? Date.now() - t.start : 0), sec = Math.floor(ms / 1000);
    window.FX.odo($("gx-time"), sec >= 3600 ? `${Math.floor(sec / 3600)}:${pad(Math.floor(sec / 60) % 60)}:${pad(sec % 60)}` : `${pad(Math.floor(sec / 60))}:${pad(sec % 60)}`);
    clearInterval(timerTick);
    if (t.start && gymLive()) timerTick = setInterval(() => { if (visible("tab-gym")) renderTimer(); }, 1000);
  }
  // rest timer between sets (end time kept on this device, so it survives switching apps)
  const RK = "coach.rest";
  const restState = () => jget(RK, { len: 90, end: null });
  const saveRest = (r) => localStorage.setItem(RK, JSON.stringify(r));
  let restTick = null, restCardVisible = true, audioCtx = null;
  function beep() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.28, 0.56].forEach((d) => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain(), t = audioCtx.currentTime + d;
        o.frequency.value = 880; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
        o.connect(g).connect(audioCtx.destination); o.start(t); o.stop(t + 0.25);
      });
    } catch (e) { /* no sound: the bar still flashes */ }
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  }
  function startRest(sec) { const r = restState(); r.len = sec; r.end = Date.now() + sec * 1000; saveRest(r); renderRest(); }
  function renderRest() {
    const r = restState(), left = r.end ? Math.max(0, Math.ceil((r.end - Date.now()) / 1000)) : r.len;
    const running = !!r.end && left > 0;
    if (r.end && left <= 0) { const late = Date.now() - r.end; r.end = null; saveRest(r); if (late < 60000) { flashRest(); beep(); } }
    window.FX.odo($("gx-rest-t"), running ? mmss(left) : "–");
    $("rest-bar").style.transform = `scaleX(${running ? (left / r.len).toFixed(3) : 0})`;
    $("gx-rest").classList.toggle("running", running);
    const pill = $("rest-pill");
    pill.textContent = running ? "Rest " + mmss(left) : "";
    pill.classList.toggle("hidden", !running || !visible("tab-gym") || restCardVisible);
    clearInterval(restTick);
    if (running) restTick = setInterval(renderRest, 250);
  }
  function flashRest() {
    const c = $("gx-live"); c.classList.remove("flash"); void c.offsetWidth; c.classList.add("flash");
    showToast("Rest over", null, "info");
  }
  function restToggle() { const r = restState(); if (r.end && r.end > Date.now()) { r.end = null; saveRest(r); renderRest(); } else startRest(r.len || 90); }
  function restPlus() { const r = restState(); if (r.end && r.end > Date.now()) { r.end += 15000; r.len += 15; } else { r.len = Math.min(600, (r.len || 90) + 15); r.end = Date.now() + r.len * 1000; } saveRest(r); renderRest(); }

  // ------------------------------------------------------------ render: week
  const isRide = (a) => /Ride/.test(a.type || "");
  // ------------------------------------------------------------ several sessions per day
  // coach.extra.<date> = [{ id, t: gym|ride|out|run|other, m, rpe, g, n, link, icu }]: sessions you add yourself.
  // link = a recorded activity (Zwift, Strava, Bevel…) that belongs to this entry; icu = the manual activity this page made in intervals.icu.
  LS.extra = (d) => "coach.extra." + d;
  LS.split = (d) => "coach.split." + d;
  let exCache = null;
  function extrasOf(d) { try { return JSON.parse(localStorage.getItem(LS.extra(d)) || "[]") || []; } catch (e) { return []; } }
  function setExtras(d, arr) { exCache = null; if (arr && arr.length) localStorage.setItem(LS.extra(d), JSON.stringify(arr)); else localStorage.removeItem(LS.extra(d)); }
  /** which recorded activity was linked to which day (and how hard it felt) */
  function linkMap() {
    if (exCache) return exCache;
    const to = {}, rpe = {}, entry = {};
    for (let k = 0; k < localStorage.length; k++) {
      const key = localStorage.key(k); if (!key || key.indexOf("coach.extra.") !== 0) continue;
      const d = key.slice(12);
      for (const e of extrasOf(d)) if (e.link) { to[String(e.link)] = d; if (e.rpe) rpe[String(e.link)] = e.rpe; entry[String(e.link)] = { d, id: e.id }; }
    }
    return (exCache = { to, rpe, entry });
  }
  const EX_TYPE = { gym: "WeightTraining", ride: "VirtualRide", out: "Ride", run: "Run", other: "Workout" };
  const EX_NAME = (e) => e.t === "gym" ? (P.gym[e.g] ? P.gym[e.g].name : "Gym session") : e.t === "ride" ? "Indoor ride" : e.t === "out" ? "Outdoor ride" : e.t === "run" ? "Run" : (e.n || "Other training");
  /** an entry you added, shaped like an activity so the day, the week and "done" treat it the same */
  function manualAct(d, e) {
    return { id: "m:" + d + ":" + e.id, manual: true, entry: e, day: d, type: EX_TYPE[e.t] || "Workout", name: EX_NAME(e), moving_time: (e.m || 0) * 60, start_date_local: d + "T" + (e.time || "12:00") + ":00", icu_rpe: e.rpe || null, description: e.t !== "other" ? e.n || "" : "" };
  }
  /** made by this page in intervals.icu (not a real recording) */
  const coachMade = (a) => /^coach-/.test(a.external_id || "") || /Added in Coach/.test(a.description || "");
  const sameKind = (e, a) => e.t === "gym" ? isGymAct(a) : e.t === "run" ? /Run|Walk/.test(a.type || "") : e.t === "other" ? !isRideAct(a) && !isGymAct(a) : isRideAct(a);
  function actsOn(d) {
    const L = linkMap(), out = [];
    for (const a of S.activities) {
      const to = L.to[String(a.id)];
      if (to ? to === d : (a.start_date_local || "").slice(0, 10) === d) { if (L.rpe[String(a.id)] && !a.icu_rpe) a.coachRpe = L.rpe[String(a.id)]; out.push(a); }
    }
    // an added session only counts while nothing real of the same kind was recorded that day
    const ex = extrasOf(d), has = (id) => S.activities.some((a) => String(a.id) === String(id));
    const claimed = new Set(ex.filter((e) => e.link && String(e.link) !== String(e.icu || "")).map((e) => String(e.link)));
    for (const e of ex) {
      const own = e.icu && String(e.link) === String(e.icu);
      if (e.link && !own) { if (!has(e.link)) out.push(manualAct(d, e)); continue; }
      const cover = out.find((a) => !a.manual && !coachMade(a) && !claimed.has(String(a.id)) && sameKind(e, a));
      if (cover) {
        claimed.add(String(cover.id));
        if (e.rpe && !cover.icu_rpe) cover.coachRpe = e.rpe;
        if (own) { const k = out.findIndex((a) => String(a.id) === String(e.icu)); if (k >= 0) out.splice(k, 1); }
        replaceLater(d, e, cover);
        continue;
      }
      if (!own || !has(e.icu)) out.push(manualAct(d, e));
    }
    return out;
  }
  /** a real recording arrived: link it to your entry, carry over how hard it was, remove the stand-in this page put in intervals.icu */
  const replacing = new Set();
  function replaceLater(d, e, a) {
    const key = d + e.id; if (replacing.has(key)) return; replacing.add(key);
    setTimeout(() => {
      const arr = extrasOf(d), x = arr.find((y) => y.id === e.id); if (!x) return;
      const stand = x.icu; x.link = a.id; delete x.icu; setExtras(d, arr);
      if (x.rpe && !a.icu_rpe) api(`/activity/${a.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ icu_rpe: x.rpe }) }).catch(() => {});
      if (stand) { api(`/activity/${stand}`, { method: "DELETE" }).catch(() => {}); S.activities = S.activities.filter((y) => String(y.id) !== String(stand)); }
      showToast(`${EX_NAME(x)} on ${fmtDate(d, { weekday: "short", day: "numeric" })} was recorded after all (${SRC(a)}). Using that one.`, a.id, "ok");
      renderAll();
    }, 0);
  }
  /** rides of one day (Zwift challenges, a coffee stop, a dropped file) count as ONE ride unless you split them */
  const realRide = (a) => isRideAct(a) && !a.manual;
  function dayActs(d) {
    const acts = actsOn(d), rides = acts.filter(realRide);
    if (rides.length < 2 || localStorage.getItem(LS.split(d)) === "1") return acts;
    const c = combineRides(rides), out = [];
    let put = false;
    for (const a of acts) { if (!realRide(a)) out.push(a); else if (!put) { out.push(c); put = true; } }
    return out;
  }
  function combineRides(parts) {
    parts = parts.slice().sort((a, b) => (a.start_date_local || "").localeCompare(b.start_date_local || ""));
    const T = (a) => a.moving_time || a.elapsed_time || 0, tt = parts.reduce((x, a) => x + T(a), 0) || 1;
    const sum = (k) => { let s = 0, any = false; for (const a of parts) if (num(a[k]) != null) { s += +a[k]; any = true; } return any ? s : null; };
    const avg = (k) => { let s = 0, t = 0; for (const a of parts) if (num(a[k]) != null) { s += a[k] * T(a); t += T(a); } return t ? s / t : null; };
    let s4 = 0, t4 = 0; for (const a of parts) if (a.icu_weighted_avg_watts) { s4 += Math.pow(a.icu_weighted_avg_watts, 4) * T(a); t4 += T(a); }
    const np = t4 ? Math.round(Math.pow(s4 / t4, 0.25)) : null, f = (parts.find((a) => a.icu_ftp) || {}).icu_ftp || ftp();
    const zones = {}; for (const a of parts) for (const z of a.icu_zone_times || []) if (z && z.id) zones[z.id] = (zones[z.id] || 0) + (z.secs || 0);
    const hz = []; for (const a of parts) (a.icu_hr_zone_times || []).forEach((x, k) => { hz[k] = (hz[k] || 0) + (x || 0); });
    const last = parts[parts.length - 1], end = new Date((last.start_date_local || "").replace("Z", "")).getTime() + (last.elapsed_time || T(last)) * 1000;
    const dist = sum("distance"), load = sum("icu_training_load"), r = (v) => v == null ? null : Math.round(v);
    const names = [...new Set(parts.map((a) => (a.name || "").replace(/^Zwift\s*-\s*/i, "").trim()).filter(Boolean))];
    return {
      id: "c:" + parts.map((a) => a.id).join(","), combined: true, parts, type: parts.every((a) => /Virtual/.test(a.type || "")) ? "VirtualRide" : "Ride",
      trainer: parts.every((a) => a.trainer || /Virtual/.test(a.type || "")), name: "Combined ride", sub: names.slice(0, 3).join(" + "),
      start_date_local: parts[0].start_date_local, end: isFinite(end) ? new Date(end).toTimeString().slice(0, 5) : "",
      moving_time: sum("moving_time") || tt, elapsed_time: sum("elapsed_time"), distance: dist, icu_training_load: load != null ? Math.round(load) : null,
      icu_average_watts: r(avg("icu_average_watts")), icu_weighted_avg_watts: np, icu_intensity: np && f ? np / f * 100 : null,
      average_heartrate: avg("average_heartrate"), max_heartrate: Math.max(0, ...parts.map((a) => a.max_heartrate || 0)) || null, average_cadence: avg("average_cadence"),
      calories: sum("calories"), total_elevation_gain: sum("total_elevation_gain"), average_speed: dist ? dist / tt : null, icu_ftp: f,
      icu_zone_times: Object.keys(zones).sort().map((id) => ({ id, secs: zones[id] })), icu_hr_zone_times: hz,
      device_name: [...new Set(parts.map((a) => a.device_name).filter(Boolean))].join(", "), coachRpe: Math.max(0, ...parts.map((a) => a.icu_rpe || a.coachRpe || 0)) || null
    };
  }
  const SRC = (a) => { const s = String(a.source || "").toUpperCase(), dv = a.device_name || ""; return /zwift/i.test(dv + " " + (a.name || "")) ? "Zwift" : s === "STRAVA" || a.fromStrava ? "Strava" : /GARMIN/.test(s) ? "Garmin" : /WAHOO/.test(s) || /wahoo/i.test(dv) ? "Wahoo" : /bevel/i.test(a.description || "") ? "Bevel" : s === "MANUAL" ? "Manual" : s === "OAUTH_CLIENT" ? "App" : s ? s.charAt(0) + s.slice(1).toLowerCase() : "intervals.icu"; };
  const RPE_W = (r) => r <= 3 ? "Easy" : r <= 5 ? "Moderate" : r <= 7 ? "Hard" : r <= 9 ? "Very hard" : "Max";
  function openAct(a) {
    if (a.manual) return openAdd(a.day, a.entry);
    if (a.combined) { selDay = (a.start_date_local || "").slice(0, 10); switchTab("week"); renderAll(); return; }
    openActivity(a.id);
  }

  /** Add a session to a day afterwards: what (icons), how long, how hard; optionally link a recorded activity */
  function openAdd(d, cur, after) {
    const box = clear($("swap-body"));
    $("swap-title").textContent = (cur ? "Edit session · " : "Add a session · ") + fmtDate(d, { weekday: "long", day: "numeric", month: "short" });
    const e = Object.assign({ t: "gym", m: 60, rpe: 0, g: planned(d).gym || "A", n: "" }, cur || {});
    const L = linkMap();
    const lab = (t) => el("p", { class: "ce-l", text: t });
    // same kind first (a gym entry wants the Bevel session), then the same day
    const kindHit = (a) => (e.t === "gym" ? isGymAct(a) : e.t === "run" ? /Run|Walk/.test(a.type || "") : e.t === "other" ? !isRideAct(a) && !isGymAct(a) : isRideAct(a)) * 2 + ((a.start_date_local || "").slice(0, 10) === d);
    // what
    const types = el("div", { class: "ax-types", role: "radiogroup", "aria-label": "Type" });
    for (const [v, ic, t] of [["gym", "gym", "Gym"], ["ride", "bike", "Indoor"], ["out", "bike", "Outdoor"], ["run", "run", "Run"], ["other", "wave", "Other"]]) {
      const b = el("button", { type: "button", role: "radio", class: "ax-t " + (v === "gym" ? "k-gym" : v === "run" ? "k-run" : v === "other" ? "k-run" : "k-bike") + (e.t === v ? " on" : ""), "aria-checked": e.t === v ? "true" : "false", "data-v": v }, el("span", { class: "ax-ti" }, icon(ic)), el("span", { text: t }));
      b.addEventListener("click", () => { e.t = v; for (const x of types.children) { const on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-checked", on ? "true" : "false"); } sync(); });
      types.append(b);
    }
    // gym day
    const gymRow = el("div", { class: "ce-chips ce-3" });
    for (const [v, t] of [["A", "A · Push"], ["B", "B · Pull"], ["C", "C · Upper + core"]]) {
      const b = el("button", { type: "button", class: e.g === v ? "on" : "", text: t });
      b.addEventListener("click", () => { e.g = v; for (const x of gymRow.children) x.classList.toggle("on", x === b); });
      gymRow.append(b);
    }
    const gymW = el("div", null, lab("Gym day"), gymRow);
    // how long
    const minV = el("b", { class: "ce-min", text: hm(e.m) });
    const quick = el("div", { class: "ce-chips ce-q" });
    const setM = (m) => { e.m = clampN(m, 5, 600); minV.textContent = hm(e.m); for (const x of quick.children) x.classList.toggle("on", +x.dataset.m === e.m); };
    const minus = el("button", { type: "button", class: "ce-step", text: "−", "aria-label": "5 minutes less" }), plus = el("button", { type: "button", class: "ce-step", text: "+", "aria-label": "5 minutes more" });
    minus.addEventListener("click", () => setM(e.m - 5)); plus.addEventListener("click", () => setM(e.m + 5));
    for (const m of [30, 45, 60, 90, 120, 180]) { const b = el("button", { type: "button", class: e.m === m ? "on" : "", text: hm(m), "data-m": String(m) }); b.addEventListener("click", () => setM(m)); quick.append(b); }
    const durW = el("div", null, lab("Minutes"), el("div", { class: "ce-dur" }, minus, minV, plus), quick);
    // how hard (session RPE 1–10)
    const rpeV = el("span", { class: "ax-rv", text: e.rpe ? e.rpe + " · " + RPE_W(e.rpe) : "optional" });
    const rpeRow = el("div", { class: "ax-rpe", role: "radiogroup", "aria-label": "How hard, 1 to 10" });
    for (let k = 1; k <= 10; k++) {
      const b = el("button", { type: "button", role: "radio", class: "r" + Math.ceil(k / 2) + (e.rpe === k ? " on" : ""), text: String(k), "aria-checked": e.rpe === k ? "true" : "false", "aria-label": k + " " + RPE_W(k) });
      b.addEventListener("click", () => { e.rpe = e.rpe === k ? 0 : k; for (const x of rpeRow.children) { const on = +x.textContent === e.rpe; x.classList.toggle("on", on); x.setAttribute("aria-checked", on ? "true" : "false"); } rpeV.textContent = e.rpe ? e.rpe + " · " + RPE_W(e.rpe) : "optional"; });
      rpeRow.append(b);
    }
    const rpeW = el("div", null, el("p", { class: "ce-l ax-lh" }, document.createTextNode("How hard"), rpeV), rpeRow);
    // link a recorded activity (Zwift, Strava/Bevel, Garmin… everything intervals.icu has) from around this day
    const cands = S.activities.filter((a) => { const ad = (a.start_date_local || "").slice(0, 10), to = L.to[String(a.id)]; return ad >= addDays(d, -3) && ad <= addDays(d, 1) && (!to || String(a.id) === String(e.link)) && String(a.id) !== String(e.icu || "") && !coachMade(a); })
      .sort((a, b) => kindHit(b) - kindHit(a) || (b.start_date_local || "").localeCompare(a.start_date_local || "")).slice(0, 12);
    const linkW = el("div", { class: "ax-links" });
    const drawLinks = () => {
      clear(linkW);
      for (const a of cands) {
        const on = String(a.id) === String(e.link || ""), ad = (a.start_date_local || "").slice(0, 10);
        const b = el("button", { type: "button", class: "ax-lk " + KCLS[actIc(a)] + (on ? " on" : ""), "aria-pressed": on ? "true" : "false" },
          el("span", { class: "cw-i" }, icon(actIc(a))),
          el("span", { class: "cw-t" }, el("b", { text: a.name || a.type || "Activity" }), el("small", { text: [ad === d ? "Same day" : fmtDate(ad, { weekday: "short", day: "numeric" }), (a.start_date_local || "").slice(11, 16), hm((a.moving_time || a.elapsed_time || 0) / 60), SRC(a)].join(" · ") })),
          el("span", { class: "ax-ck" }, on ? icon("check") : null));
        b.addEventListener("click", () => {
          e.link = on ? null : a.id;
          if (e.link) { setM(Math.round((a.moving_time || a.elapsed_time || 0) / 60) || e.m); e.t = isGymAct(a) ? "gym" : isRideAct(a) ? (a.trainer || /Virtual/.test(a.type || "") ? "ride" : "out") : /Run|Walk/.test(a.type || "") ? "run" : "other"; for (const x of types.children) { const o = x.dataset.v === e.t; x.classList.toggle("on", o); x.setAttribute("aria-checked", o ? "true" : "false"); } }
          drawLinks(); sync();
        });
        linkW.append(b);
      }
    };
    drawLinks();
    const recNote = el("p", { class: "cw-note ax-rec" });
    const linkBox = el("div", null, lab("Link a recorded activity"), recNote, cands.length ? linkW : el("p", { class: "cw-note", text: "Nothing recorded around this day yet. Zwift, Strava (Bevel) and Garmin show up here once they reach intervals.icu." }));
    // note + save to intervals
    const note = el("input", { type: "text", class: "ce-note", maxlength: "80", placeholder: "Note (optional), e.g. Zwift challenge, leg day", value: e.n || "" });
    note.addEventListener("input", () => { e.n = note.value; });
    const icuOn = cur ? !!cur.icu : localStorage.getItem("coach.extraIcu") !== "0";
    const tog = el("button", { type: "button", class: "ax-tog" + (icuOn ? " on" : ""), role: "switch", "aria-checked": icuOn ? "true" : "false" }, el("span", { class: "ax-tt" }, el("b", { text: "Also add to intervals.icu" }), el("small", { text: "Counts for fitness and load there" })), el("i", { class: "ax-sw", "aria-hidden": "true" }));
    tog.addEventListener("click", () => { const on = !tog.classList.contains("on"); tog.classList.toggle("on", on); tog.setAttribute("aria-checked", on ? "true" : "false"); localStorage.setItem("coach.extraIcu", on ? "1" : "0"); });
    const ok = el("button", { type: "button", class: "primary", text: cur ? "Save" : "Add session" });
    box.append(lab("What"), types, gymW, durW, rpeW, linkBox, lab("Note"), note, tog, ok);
    function sync() {
      gymW.classList.toggle("hidden", e.t !== "gym");
      const rec = !cur && !e.link && S.activities.filter((a) => (L.to[String(a.id)] || (a.start_date_local || "").slice(0, 10)) === d && !coachMade(a) && sameKind(e, a));
      recNote.textContent = rec && rec.length ? `Already recorded today: ${rec.map((a) => (a.name || a.type) + " (" + SRC(a) + ")").join(", ")}. Link it below instead of adding it again.` : "";
      recNote.classList.toggle("hidden", !recNote.textContent);
      const linked = !!e.link && String(e.link) !== String(e.icu || "");
      tog.classList.toggle("hidden", linked);
      durW.classList.toggle("dim", linked);
    }
    sync();
    ok.addEventListener("click", async () => {
      ok.disabled = true;
      const arr = extrasOf(d), rec = { id: cur ? cur.id : Date.now().toString(36), t: e.t, m: e.m, at: Date.now() };
      if (e.rpe) rec.rpe = e.rpe; if (e.t === "gym") rec.g = e.g; if ((e.n || "").trim()) rec.n = e.n.trim();
      const linked = e.link && String(e.link) !== String(e.icu || "");
      if (linked) rec.link = e.link;
      // the entry this page wrote to intervals.icu earlier: update it, or remove it when a real recording replaces it
      if (cur && cur.icu) {
        if (linked) api(`/activity/${cur.icu}`, { method: "DELETE" }).catch(() => {});
        else { rec.icu = cur.icu; rec.link = cur.icu; api(`/activity/${cur.icu}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(icuBody(d, rec)) }).catch(() => {}); }
      }
      const i = arr.findIndex((x) => x.id === rec.id); if (i >= 0) arr[i] = rec; else arr.push(rec);
      setExtras(d, arr);
      if (linked && rec.rpe) api(`/activity/${rec.link}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ icu_rpe: rec.rpe }) }).catch(() => {});
      let msg = cur ? "Session saved." : "Session added.";
      if (!linked && !rec.icu && tog.classList.contains("on")) {
        try {
          const r = await api("/activities/manual", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign(icuBody(d, rec), { external_id: "coach-" + d + "-" + rec.id })) });
          const id = r && (r.id || (Array.isArray(r) && r[0] && r[0].id));
          if (id) { rec.icu = id; rec.link = id; setExtras(d, arr); msg += " Also in intervals.icu."; }
        } catch (err) { msg += " Kept here, intervals.icu didn't answer."; }
      }
      closeSwap(); showToast(msg, null, "ok");
      if (after) after(); renderAll();
      if (rec.icu) setTimeout(() => quietRefresh(0), 1500);
    });
    if (cur) box.append(moBtn("Remove this session", "sheet-btn", () => {
      setExtras(d, extrasOf(d).filter((x) => x.id !== cur.id));
      if (cur.icu) api(`/activity/${cur.icu}`, { method: "DELETE" }).then(() => quietRefresh(0)).catch(() => {});
      if (cur.icu) S.activities = S.activities.filter((a) => String(a.id) !== String(cur.icu));
      closeSwap(); showToast("Session removed.", null, "ok"); if (after) after(); renderAll();
    }));
    window.FX.show($("swap-scrim")); window.FX.show($("swap-sheet"));
  }
  function icuBody(d, rec) {
    const b = { start_date_local: d + "T" + (rec.time || (d === today() ? new Date(Date.now() - rec.m * 60000).toTimeString().slice(0, 5) : "18:00")) + ":00", type: EX_TYPE[rec.t] || "Workout", name: EX_NAME(rec), moving_time: rec.m * 60, elapsed_time: rec.m * 60, description: [rec.n, "Added in Coach"].filter(Boolean).join("\n") };
    if (b.start_date_local.slice(0, 10) !== d) b.start_date_local = d + "T00:05:00";
    if (rec.rpe) b.icu_rpe = rec.rpe;
    return b;
  }

  let selDay = null;
  function kindIcon(s) {
    return s.kind === "test" ? "test" : s.kind === "rest" || s.kind === "free" ? "rest" : s.kind === "gym" ? "gym" : s.kind === "run" ? "run" : hasBike(s) ? "bike" : "gym";
  }
  function pillText(s) {
    return s.kind === "test" ? "test" : s.hard && s.mins >= 150 ? "long" : s.hard ? "key ride" : s.kind === "rest" ? "rest" : s.kind === "gym" ? "gym" : s.kind === "run" ? "run / cardio" : s.kind === "free" ? "free" : "easy";
  }
  // ------------------------------------------------------------ plan: calendar = a strip of days (swipe), one day in detail, a month sheet
  const movable = (d) => d >= today() && !actsOn(d).length && !logOf(d) && !gymLogOf(d);
  const KCLS = { bike: "k-bike", gym: "k-gym", run: "k-run", test: "k-test", rest: "k-rest", moon: "k-rest", wave: "k-run" };
  const KLABEL = (s) => s.kind === "test" ? "Test" : s.kind === "rest" || s.kind === "free" ? "Rest day" : s.kind === "gym" ? "Strength training" : s.kind === "run" ? "Run / cardio" : s.kind === "ride+gym" ? "Ride + gym" : s.hard && s.mins >= 150 ? "Long ride" : s.hard ? "Key ride" : "Easy ride";
  const actIc = (a) => isRideAct(a) ? "bike" : isGymAct(a) ? "gym" : /Run|Walk/.test(a.type || "") ? "run" : "wave";
  function dayInfo(d) {
    const isT = d === today(), s = isT ? decide(d).s : planned(d), acts = actsOn(d), L = logOf(d), lg = loggedSession(d), gl = gymLogOf(d);
    const ds = doneState(d, s), shown = lg || s;
    const skip = L && L.s === "skip" && !acts.length;
    const ic = acts.length ? actIc(acts.find(isRideAct) || acts[0]) : gl ? "gym" : skip ? "moon" : kindIcon(shown);
    const shownActs = dayActs(d), n = shownActs.length + (gl && !acts.some(isGymAct) ? 1 : 0);
    return { d, isT, s, shown, acts, shownActs, L, lg, gl, ds, ic, n, skip, done: ds.state === "ok" || ds.state === "part" || n > 0 };
  }
  function calRange() {
    const t = today(), first = S.activities.reduce((m, a) => { const d = (a.start_date_local || "").slice(0, 10); return d && d < m ? d : m; }, addDays(t, -63));
    const end = P.end > addDays(t, 27) ? P.end : addDays(t, 27);
    return { from: mondayOf(first < addDays(t, -126) ? addDays(t, -126) : first), to: addDays(mondayOf(end), 6) };
  }
  const WL = ["M", "T", "W", "T", "F", "S", "S"];
  function calPill(i) {
    const d = i.d, dt = parse(d), wd = (dt.getDay() + 6) % 7;
    const st = i.done ? "isok" : i.skip ? "skip" : i.s.kind === "rest" || i.s.kind === "free" ? "rest" : "plan";
    const p = el("button", { type: "button", role: "option", class: ["cp", KCLS[i.ic] || "k-bike", st, i.isT ? "today" : "", d === selDay ? "sel" : "", d < today() ? "past" : "", wd === 0 ? "mon" : ""].filter(Boolean).join(" "), "data-d": d, "aria-selected": d === selDay ? "true" : "false", "aria-label": fmtDate(d, { weekday: "long", day: "numeric", month: "long" }) + ": " + (i.lg ? i.lg.title : i.skip ? "Rest day" : i.s.title) + (i.done ? ", done" : "") });
    if (movable(d)) p.dataset.mv = "1";
    p.append(el("span", { class: "cp-w", text: WL[wd] }), el("span", { class: "cp-n", text: String(dt.getDate()) }), el("span", { class: "cp-i" }, icon(i.ic)));
    if (i.n > 1) p.append(el("span", { class: "cp-b", text: String(i.n) }));
    if (dt.getDate() === 1) p.append(el("span", { class: "cp-m", text: dt.toLocaleDateString("en-GB", { month: "short" }) }));
    return p;
  }
  let stripSig = "";
  function renderWeek() {
    const t = today();
    if (!selDay) selDay = t;
    const R = calRange();
    if (selDay < R.from) selDay = R.from; if (selDay > R.to) selDay = R.to;
    const strip = $("cal-strip"), keep = strip.scrollLeft, sig = R.from + R.to;
    clear(strip);
    for (let d = R.from; d <= R.to; d = addDays(d, 1)) strip.append(calPill(dayInfo(d)));
    strip.scrollLeft = keep;
    centerSel(stripSig !== sig);
    stripSig = sig;
    renderCalHead();
    renderWeekSum();
    renderDay(0);
    renderAvail();
    renderRecent();
  }
  function centerSel(instant) {
    const strip = $("cal-strip"), p = strip.querySelector(`.cp[data-d="${selDay}"]`); if (!p) return;
    const left = p.offsetLeft - strip.clientWidth / 2 + p.offsetWidth / 2;
    if (instant || calm.matches) strip.scrollLeft = left; else strip.scrollTo({ left, behavior: "smooth" });
  }
  function renderCalHead() {
    const mon = mondayOf(selDay), w = weekRow(mon), ph = phaseOf(selDay);
    window.FX.swapText($("cal-month"), parse(selDay).toLocaleDateString("en-GB", { month: "long", year: "numeric" }));
    $("cal-week").textContent = `${fmtDate(mon, { day: "numeric", month: "short" })} – ${fmtDate(addDays(mon, 6), { day: "numeric", month: "short" })}` + (w && w.easy ? " · easy week" : ph ? " · " + ph.name.split(" · ")[0] : "");
    $("cal-today").classList.toggle("off", selDay === today());
  }
  function renderWeekSum() {
    const mon = mondayOf(selDay), days = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
    let plannedMin = 0, doneMin = 0, load = 0, gymN = 0, gymP = 0, changed = 0, canMove = 0;
    for (const d of days) {
      const i = dayInfo(d);
      if (i.s.mins) plannedMin += i.s.mins;
      for (const a of i.acts) { if (!isGymAct(a)) doneMin += (a.moving_time || a.elapsed_time || 0) / 60; load += a.icu_training_load || 0; }
      if (!i.acts.length) doneMin += loggedMins(d, i.s);
      if (i.s.gym) gymP++;
      if (i.acts.some(isGymAct) || i.gl || (i.L && i.L.s !== "skip" && (i.lg || i.s).kind === "gym")) gymN++;
      if (swapOf(d) && d >= today()) changed++;
      if (movable(d)) canMove++;
    }
    clear($("week-sum")).append(
      el("span", {}, window.FX.pop(el("b"), hm(doneMin), "wk-done" + mon), document.createTextNode("of " + hm(plannedMin) + " ridden")),
      el("span", {}, window.FX.pop(el("b"), gymN + "/" + gymP, "wk-gym" + mon), document.createTextNode("gym")),
      el("span", {}, window.FX.pop(el("b"), String(Math.round(load)), "wk-load" + mon), document.createTextNode("load")));
    const hint = clear($("wk-hint"));
    if (canMove > 1 && !localStorage.getItem("coach.dragHint")) hint.append(document.createTextNode("Hold a day and drag it onto another day to swap them."));
    if (changed) { const r = el("button", { type: "button", class: "wk-reset", text: "Week as planned" }); r.addEventListener("click", () => { for (const d of days) if (d >= today()) localStorage.removeItem(LS.swap(d)); showToast("Week back to the plan.", null, "ok"); renderAll(); }); hint.append(r); }
  }
  function selectDay(d, scroll) {
    if (!d || d === selDay) { if (scroll) centerSel(false); return; }
    const dir = d > selDay ? 1 : -1, prevMon = mondayOf(selDay);
    selDay = d;
    for (const p of $("cal-strip").querySelectorAll(".cp.sel")) { p.classList.remove("sel"); p.setAttribute("aria-selected", "false"); }
    const p = $("cal-strip").querySelector(`.cp[data-d="${d}"]`);
    if (p) { p.classList.add("sel"); p.setAttribute("aria-selected", "true"); }
    centerSel(false);
    renderCalHead();
    if (mondayOf(d) !== prevMon) renderWeekSum();
    renderDay(dir);
  }

  /** one day in detail: header like a session card, then widgets; less shown first, everything one tap away */
  function renderDay(dir) {
    const box = $("cal-day"), d = selDay, i = dayInfo(d), s = i.s;
    const r = i.isT ? decide(d) : { s, plan: s, a: { reasons: [] }, changed: false };
    clear(box);
    box.classList.remove("in-l", "in-r"); if (dir && !calm.matches) { void box.offsetWidth; box.classList.add(dir > 0 ? "in-r" : "in-l"); }
    const main = i.lg || (i.skip ? null : s);
    const kc = KCLS[i.ic] || "k-bike";
    const label = i.skip ? "Rest day" : i.acts.length && !(main && main.kind !== "rest") ? (isRideAct(i.acts[0]) ? "Ride" : isGymAct(i.acts[0]) ? "Strength training" : "Activity") : main ? KLABEL(main) : "Rest day";
    const title = i.skip ? "Time to recharge" : main && main.kind !== "rest" && main.kind !== "free" ? main.title : i.acts.length ? (i.acts[0].name || "Session") : "Time to recharge";
    const stTxt = i.ds.state === "ok" || (i.n && main && main.kind === "rest") ? "Done" : i.ds.state === "part" ? "Partly done" : i.skip ? (i.L.auto ? "Nothing recorded" : "Skipped") : d < today() && main && main.kind !== "rest" ? "Open" : d === today() ? "Today" : "Planned";
    const head = el("div", { class: "cd-head " + kc + (i.done ? " isok" : "") },
      el("span", { class: "cd-ic" }, icon(i.ic)),
      el("p", { class: "cd-k", text: label }),
      el("h3", { class: "cd-t", text: title }),
      el("p", { class: "cd-s" }, document.createTextNode(fmtDate(d, { weekday: "long", day: "numeric", month: "long" })), el("span", { class: "cd-st" + (i.done ? " ok" : ""), text: stTxt })));
    box.append(head);

    // the numbers of the day: what you did, else what is planned
    const stats = el("div", { class: "ss-stats cd-stats" });
    const SA = i.shownActs, rides = SA.filter(isRideAct), gyms = SA.filter(isGymAct);
    const sum = (arr, f) => arr.reduce((x, a) => x + (f(a) || 0), 0);
    if (SA.length) {
      const mins = sum(SA, (a) => (a.moving_time || a.elapsed_time || 0) / 60), km = sum(rides, (a) => a.distance) / 1000, ld = sum(SA, (a) => a.icu_training_load);
      stats.append(ssStat("clock", hm(mins), "", "Time"));
      if (SA.length > 1) stats.append(ssStat(rides.length && gyms.length ? "gym" : "check", String(SA.length), "", "Sessions"));
      if (km) stats.append(ssStat("bike", String(round(km, 1)), "km", "Distance"));
      const np = rides.slice().sort((a, b) => (b.moving_time || 0) - (a.moving_time || 0))[0];
      if (np && np.icu_weighted_avg_watts && SA.length < 2) stats.append(ssStat("test", String(np.icu_weighted_avg_watts), "W", "Norm. power"));
      if (ld) stats.append(ssStat("flame", String(Math.round(ld)), "", "Load"));
      if (!rides.length && gyms[0] && gyms[0].average_heartrate) stats.append(ssStat("heart", String(Math.round(gyms[0].average_heartrate)), "bpm", "Avg HR"));
    } else if (i.gl) {
      const t = gymTotals(i.gl);
      stats.append(ssStat("clock", hm((i.gl.secs || 0) / 60), "", "Time"), ssStat("gym", String(t.sets), "sets", "Done"), ssStat("flame", fmtKg(t.vol), "", "Volume"));
    }
    if (stats.children.length) box.append(stats);

    // what you did: one widget per activity, the full ride one tap away
    const nReal = i.acts.filter(realRide).length;
    if (nReal > 1 && localStorage.getItem(LS.split(d)) === "1") box.append(mergeBtn(d, nReal, false));
    for (const a of SA.slice().sort((a, b) => (a.start_date_local || "").localeCompare(b.start_date_local || ""))) box.append(withEdit(a.manual ? manualWidget(a) : isRideAct(a) ? rideWidget(a) : isGymAct(a) ? gymActWidget(a) : otherWidget(a), a));
    if (i.gl && !gyms.some((a) => parseBevel(a.description || "").length)) box.append(gymLogWidget(i.gl, d));
    if (i.lg && !i.acts.length) box.append(el("div", { class: "ss-card" }, ssRow("check", "You logged", i.lg.title), i.lg.mins ? ssRow("clock", "Time", hm(i.lg.mins), "muted") : null));
    if (i.skip) box.append(el("div", { class: "ss-card" }, ssRow("moon", i.L.auto ? "Nothing recorded" : "Rest day instead"), ssRow("info", "Planned", s.title, "muted"), i.L.moved ? ssRow("bike", "Moved to", wday(i.L.moved), "muted") : null));

    // the plan: open when nothing is done yet
    if (!i.skip && s.kind !== "rest" && s.kind !== "free") {
      const pb = el("div", { class: "cd-fb" });
      sessionBody(d, r, pb, false);
      if (s.gym && P.gym[s.gym]) pb.append(routinePreview(s.gym, s.sets, d));
      box.append(fold(i.done ? "Plan" : "Session", i.done ? s.title : (s.mins ? hm(s.mins) : s.gym ? (s.sets || 3) + " sets" : ""), pb, !i.done, "cal"));
    } else if (!i.acts.length && !i.gl && !i.skip) {
      box.append(el("div", { class: "ss-card" }, ssRow("moon", "No training planned"), ...(s.lines || []).slice(0, 2).map((x) => ssRow("info", x.replace(/\.$/, ""), null, "muted"))));
    }

    // body and food on days that have them
    if (d <= today()) { const b = bodyWidget(d); if (b) box.append(b); }

    // move: tap another free day this week
    if (movable(d) && s.kind !== "rest" && s.kind !== "free") {
      const mon = mondayOf(d), opts = Array.from({ length: 7 }, (_, k) => addDays(mon, k)).filter((x) => x !== d && movable(x));
      if (opts.length) {
        const row = el("div", { class: "cd-move" }, el("span", { class: "cd-mk", text: "Move to" }));
        for (const x of opts) {
          const ix = dayInfo(x);
          const b = el("button", { type: "button", class: "cd-mb " + (KCLS[ix.ic] || ""), "aria-label": "Swap with " + fmtDate(x, { weekday: "long" }) }, el("b", { text: WL[(parse(x).getDay() + 6) % 7] }), el("span", { class: "cd-mi" }, icon(ix.ic)));
          b.addEventListener("click", () => { exchange(d, x); localStorage.setItem("coach.dragHint", "1"); showToast(`Swapped: ${fmtDate(d, { weekday: "long" })} and ${fmtDate(x, { weekday: "long" })}.`, null, "ok"); renderAll(); });
          row.append(b);
        }
        box.append(row);
      }
    }
    const btns = el("div", { class: "wk-btns" });
    if (d >= today() && i.ds.state !== "ok" && i.ds.state !== "skip") btns.append(moBtn("Change training", "sheet-btn", () => openSwap(d)));
    if (d <= today()) btns.append(moBtn(i.L ? "Edit what you did" : d === today() ? "Log what you did" : "What did you do?", "sheet-btn ghost", () => openLog(d)));
    if (btns.children.length) box.append(btns);
    if (d <= today()) { const ad = el("button", { type: "button", class: "ax-add" }, el("span", { class: "ax-pi" }, icon("plus")), el("span", { text: SA.length ? "Add another session" : "Add a session" })); ad.addEventListener("click", () => openAdd(d)); box.append(ad); }
  }
  /** collapsible widget; remembers open/closed per kind on this device */
  function fold(title, sum, body, open, key) {
    const k = "coach.fold." + key, saved = key === "cal" ? null : localStorage.getItem(k);
    const f = el("details", { class: "cd-f" });
    f.open = saved == null ? open : saved === "1";
    f.append(el("summary", {}, el("span", { class: "cd-ft", text: title }), sum ? el("span", { class: "cd-fs", text: sum }) : null, el("i", { class: "chev", "aria-hidden": "true" })), body);
    f.addEventListener("toggle", () => { if (key !== "cal") localStorage.setItem(k, f.open ? "1" : "0"); });
    return f;
  }
  function chipRow(items) { const r = el("div", { class: "cd-chips" }); for (const [k, v] of items) if (v != null && v !== "") r.append(el("span", { class: "cd-chip" }, el("b", { text: String(v) }), el("span", { text: k }))); return r.children.length ? r : null; }
  function miniZones(z, names) {
    const tot = z.reduce((a, b) => a + (b || 0), 0); if (!tot) return null;
    const bar = el("div", { class: "cd-zb", role: "img", "aria-label": "Time in zones: " + z.map((x, k) => (names[k] || "Z" + (k + 1)) + " " + Math.round(100 * (x || 0) / tot) + "%").join(", ") });
    z.forEach((x, k) => { if (!x) return; const seg = el("i", { class: "z" + (k + 1) }); seg.style.flexGrow = String(x / tot * 100); bar.append(seg); });
    const lg = el("div", { class: "cd-zl" });
    z.forEach((x, k) => { if (x && x / tot >= 0.08) lg.append(el("span", { class: "z" + (k + 1) }, el("i"), document.createTextNode((names[k] || "Z" + (k + 1)) + " " + Math.round(100 * x / tot) + "%"))); });
    return el("div", {}, bar, lg);
  }
  function rideWidget(a) {
    const indoor = a.trainer || /Virtual/.test(a.type || "");
    const w = el("div", { class: "cw-a" });
    const from = (a.start_date_local || "").slice(11, 16);
    w.append(el("div", { class: "cw-h" }, el("span", { class: "cw-i k-bike" }, icon("bike")), el("span", { class: "cw-t" }, el("b", { text: a.name || "Ride" }), el("small", { text: a.combined ? [from + (a.end ? "–" + a.end : ""), indoor ? "Indoor" : "Outdoor"].join(" · ") : [from, indoor ? "Indoor" : "Outdoor", a.device_name].filter(Boolean).join(" · ") })), a.combined ? el("span", { class: "cw-n" }, el("span", { text: a.parts.length + " parts" })) : null));
    const g = el("div", { class: "ss-stats four" },
      ssStat("clock", hm((a.moving_time || 0) / 60), "", "Time"),
      ssStat("test", a.icu_average_watts != null ? String(Math.round(a.icu_average_watts)) : "–", a.icu_average_watts != null ? "W" : "", "Avg power"),
      ssStat("heart", a.average_heartrate != null ? String(Math.round(a.average_heartrate)) : "–", a.average_heartrate != null ? "bpm" : "", "Avg HR"),
      ssStat("flame", a.icu_training_load != null ? String(a.icu_training_load) : "–", "", "Load"));
    w.append(g);
    const pz = (a.icu_zone_times || []).filter((z) => /^Z\d$/.test(z.id)).map((z) => z.secs);
    const zb = pz.length ? miniZones(pz, ["Z1", "Z2", "Z3", "Z4", "Z5", "Z6", "Z7"]) : null;
    const more = el("div", {});
    const ch = chipRow([["IF", a.icu_intensity != null ? Math.round(a.icu_intensity) + "%" : null], ["NP", a.icu_weighted_avg_watts ? a.icu_weighted_avg_watts + " W" : null], ["rpm", a.average_cadence != null ? Math.round(a.average_cadence) : null], ["max HR", a.max_heartrate], ["kcal", a.calories], ["m up", !indoor && a.total_elevation_gain ? Math.round(a.total_elevation_gain) : null], ["km/h", a.average_speed ? round(a.average_speed * 3.6, 1) : null], ["EF", a.icu_efficiency_factor != null ? round(a.icu_efficiency_factor, 2) : null], ["HR drift", a.decoupling != null ? round(a.decoupling, 1) + "%" : null], ["RPE", a.icu_rpe || a.coachRpe || null], ["W/kg", a.icu_weighted_avg_watts ? round(a.icu_weighted_avg_watts / (((lastWith((a.start_date_local || "").slice(0, 10), "weight") || {}).v) || 79), 2) : null]]);
    if (zb) more.append(el("p", { class: "ss-h", text: "Power zones" }), zb);
    const hz = a.icu_hr_zone_times || [];
    if (hz.some((x) => x)) { const h = miniZones(hz, ["Z1", "Z2", "Z3", "Z4", "Z5", "Z6", "Z7"]); if (h) more.append(el("p", { class: "ss-h", text: "Heart rate zones" }), h); }
    if (ch) more.append(ch);
    if (a.combined) {
      w.append(partsList(a));
      w.append(fold("More", a.distance ? round(a.distance / 1000, 1) + " km" : "", more, false, "ride"));
      const sp = el("button", { type: "button", class: "ax-merge" }, el("span", { class: "ax-pi" }, icon("split")), el("span", { text: "Show as " + a.parts.length + " rides" }));
      sp.addEventListener("click", () => { localStorage.setItem(LS.split((a.start_date_local || "").slice(0, 10)), "1"); renderAll(); });
      w.append(sp);
      return w;
    }
    const open = el("button", { type: "button", class: "cw-more" }, el("span", { text: "Charts, intervals and best power" }), el("i", { class: "chev r", "aria-hidden": "true" }));
    open.addEventListener("click", () => openRide(a));
    more.append(open);
    w.append(fold("More", a.distance ? round(a.distance / 1000, 1) + " km" : "", more, false, "ride"));
    return w;
  }
  function gymActWidget(a) {
    const ex = parseBevel(a.description || "");
    const w = el("div", { class: "cw-a" });
    const vol = ex.reduce((x, e) => x + e.sets.reduce((y, s2) => y + (s2.kg || 0) * (s2.reps || 0), 0), 0), sets = ex.reduce((x, e) => x + e.sets.length, 0);
    w.append(el("div", { class: "cw-h" }, el("span", { class: "cw-i k-gym" }, icon("gym")), el("span", { class: "cw-t" }, el("b", { text: a.name || "Gym session" }), el("small", { text: [(a.start_date_local || "").slice(11, 16), ex.length ? ex.length + " exercises · " + sets + " sets" : null, a.fromStrava ? "Strava" : null].filter(Boolean).join(" · ") }))));
    w.append(el("div", { class: "ss-stats four" },
      ssStat("clock", hm((a.moving_time || a.elapsed_time || 0) / 60), "", "Time"),
      ssStat("flame", vol ? fmtKg(vol) : "–", "", "Volume"),
      ssStat("heart", a.average_heartrate != null ? String(Math.round(a.average_heartrate)) : "–", a.average_heartrate != null ? "bpm" : "", "Avg HR"),
      ssStat("drop", a.calories != null ? String(a.calories) : "–", a.calories != null ? "kcal" : "", "Energy")));
    if (ex.length) { const b = el("div", {}); for (const e of ex) b.append(exTable(e.name, e.sets, e.eq + " " + e.name)); w.append(fold("Exercises", ex.length + " · " + sets + " sets", b, true, "gymex")); }
    else if (a.fromStrava) w.append(el("p", { class: "cw-note", text: "Sets come through when intervals.icu gets the full session from Strava." }));
    return w;
  }
  function gymLogWidget(gl, d) {
    const t = gymTotals(gl), w = el("div", { class: "cw-a" });
    w.append(el("div", { class: "cw-h" }, el("span", { class: "cw-i k-gym" }, icon("gym")), el("span", { class: "cw-t" }, el("b", { text: P.gym[gl.g] ? P.gym[gl.g].name : "Gym session" }), el("small", { text: [new Date(gl.at || parse(d)).toTimeString().slice(0, 5), gl.ex.length + " exercises · " + t.sets + " sets", "tracked here"].join(" · ") }))));
    const b = el("div", {}); for (const e of gl.ex) b.append(exTable(e.n, e.sets));
    w.append(fold("Exercises", fmtKg(t.vol), b, true, "gymex"));
    return w;
  }
  function otherWidget(a) {
    const w = el("div", { class: "cw-a" });
    w.append(el("div", { class: "cw-h" }, el("span", { class: "cw-i k-run" }, icon(actIc(a))), el("span", { class: "cw-t" }, el("b", { text: a.name || a.type || "Activity" }), el("small", { text: (a.start_date_local || "").slice(11, 16) }))));
    w.append(el("div", { class: "ss-stats four" },
      ssStat("clock", hm((a.moving_time || a.elapsed_time || 0) / 60), "", "Time"),
      ssStat("run", a.distance ? String(round(a.distance / 1000, 1)) : "–", a.distance ? "km" : "", "Distance"),
      ssStat("heart", a.average_heartrate != null ? String(Math.round(a.average_heartrate)) : "–", a.average_heartrate != null ? "bpm" : "", "Avg HR"),
      ssStat("flame", a.icu_training_load != null ? String(a.icu_training_load) : "–", "", "Load")));
    return w;
  }
  /** the parts of a combined ride, each one tap from its charts */
  function partsList(a) {
    const box = el("div", { class: "cw-parts" });
    a.parts.forEach((p, k) => {
      const b = el("button", { type: "button", class: "cw-part" },
        el("span", { class: "cw-pn", text: String(k + 1) }),
        el("span", { class: "cw-t" }, el("b", { text: (p.name || "Ride").replace(/^Zwift\s*-\s*/i, "") }), el("small", { text: [(p.start_date_local || "").slice(11, 16), SRC(p)].join(" · ") })),
        el("span", { class: "cw-pv" }, el("b", { text: hm((p.moving_time || 0) / 60) }), el("small", { text: p.icu_average_watts ? Math.round(p.icu_average_watts) + " W" : p.distance ? round(p.distance / 1000, 1) + " km" : "" })),
        el("i", { class: "chev r", "aria-hidden": "true" }));
      b.addEventListener("click", () => openRide(p));
      box.append(b);
    });
    return fold("Parts", a.parts.length + " rides · " + hm((a.moving_time || 0) / 60), box, true, "parts");
  }
  function mergeBtn(d, n) {
    const b = el("button", { type: "button", class: "ax-merge" }, el("span", { class: "ax-pi" }, icon("merge")), el("span", { text: "Combine " + n + " rides into one" }));
    b.addEventListener("click", () => { localStorage.removeItem(LS.split(d)); showToast(n + " rides combined.", null, "ok"); renderAll(); });
    return b;
  }
  /** a session you added yourself */
  function manualWidget(a) {
    const e = a.entry, ic = actIc(a), w = el("div", { class: "cw-a" });
    w.append(el("div", { class: "cw-h" }, el("span", { class: "cw-i " + KCLS[ic] }, icon(ic)), el("span", { class: "cw-t" }, el("b", { text: a.name }), el("small", { text: [e.icu ? "Added by you · in intervals.icu" : "Added by you", e.n && e.t !== "other" ? e.n : null].filter(Boolean).join(" · ") }))));
    w.append(el("div", { class: "ss-stats three" },
      ssStat("clock", hm(e.m || 0), "", "Time"),
      ssStat("flame", e.rpe ? String(e.rpe) : "–", e.rpe ? "/10" : "", e.rpe ? RPE_W(e.rpe) : "How hard"),
      e.t === "gym" ? ssStat("gym", P.gym[e.g] ? e.g : "–", "", "Gym day") : ssStat("wave", e.t === "out" ? "Outdoor" : e.t === "ride" ? "Indoor" : e.t === "run" ? "Run" : "Other", "", "Type")));
    // a recording of the same kind arrived later: offer to link it
    const L = linkMap(), same = actsOn(a.day).filter((x) => !x.manual && !L.to[String(x.id)] && (e.t === "gym" ? isGymAct(x) : e.t === "run" ? /Run|Walk/.test(x.type || "") : e.t === "other" ? !isRideAct(x) && !isGymAct(x) : isRideAct(x)));
    if (same.length && !e.link) w.append(el("p", { class: "cw-note", text: same.length === 1 ? "A recorded " + (e.t === "gym" ? "gym session" : "activity") + " arrived for this day. Tap Edit to link it." : same.length + " recorded activities arrived for this day. Tap Edit to link one." }));
    return w;
  }
  /** an Edit chip on sessions you added or linked */
  function withEdit(w, a) {
    const ent = a.manual ? { d: a.day, e: a.entry } : (() => { const x = linkMap().entry[String(a.id)]; return x ? { d: x.d, e: extrasOf(x.d).find((y) => y.id === x.id) } : null; })();
    if (!ent || !ent.e) return w;
    const b = el("button", { type: "button", class: "cw-edit", "aria-label": "Edit this session" }, el("span", { text: "Edit" }));
    b.addEventListener("click", () => openAdd(ent.d, ent.e));
    const h = w.querySelector(".cw-h"); if (h) h.append(b);
    return w;
  }
  function bodyWidget(d) {
    const w = S.wellness[d] || {}, sl = sleepH(d), base = baselineRhr(d), hn = hrvNorm(d), ft = foodTotals(d);
    const rhr = w.restingHR != null ? Math.round(w.restingHR) : null, up = rhr != null && base ? Math.round(rhr - base) : null;
    if (rhr == null && num(w.hrv) == null && sl == null && w.readiness == null && !ft.kcal) return null;
    const b = el("div", {});
    b.append(el("div", { class: "ss-stats four" },
      ssStat("moon", sl != null ? hm(sl * 60) : "–", "", "Sleep", sl != null && sl < P.rules.sleepMinH ? "warn" : ""),
      ssStat("wave", num(w.hrv) != null ? String(Math.round(w.hrv)) : "–", num(w.hrv) != null ? "ms" : "", hn && num(w.hrv) != null ? "HRV · " + Math.round(hn.med) : "HRV"),
      ssStat("heart", rhr != null ? String(rhr) : "–", rhr != null ? "bpm" : "", up != null ? "RHR " + (up > 0 ? "+" : "") + up : "Resting HR", up != null && up >= P.rules.rhrWatch ? "warn" : ""),
      ssStat("test", w.readiness != null ? String(Math.round(w.readiness)) : "–", "", "Readiness", w.readiness != null && w.readiness < P.rules.readinessMin ? "warn" : "")));
    const ch = chipRow([["kg", w.weight != null ? round(w.weight, 1) : null], ["kcal eaten", ft.kcal ? Math.round(ft.kcal) : null], ["g protein", ft.p ? Math.round(ft.p) : null], ["g carbs", ft.c ? Math.round(ft.c) : null], ["steps", w.steps ? w.steps.toLocaleString("en-GB") : null]]);
    if (ch) b.append(ch);
    return fold("Body", sl != null ? hm(sl * 60) + " sleep" : "", b, false, "body");
  }
  function routinePreview(g, sets, d) {
    const G = P.gym[g], box = el("div", { class: "ss-card" }, el("p", { class: "ss-h", text: G.name }));
    for (const it of orderedItems(g)) {
      const pl = exPlan(g, it, sets);
      box.append(el("div", { class: "ss-row" }, el("span", { class: "ss-ri k-gym-t" }, icon("gym")), el("span", { class: "ss-rt", text: it[0] }), el("span", { class: "ss-rv", text: `${pl.n} × ${it[1]} · ${pl.kgTxt}` })));
    }
    const go = el("button", { type: "button", class: "cw-more" }, el("span", { text: d === today() ? "Open in Gym and start" : "Open in Gym" }), el("i", { class: "chev r", "aria-hidden": "true" }));
    go.addEventListener("click", () => { gxProg = g; switchTab("gym"); });
    box.append(go);
    return box;
  }
  /** swap whatever two days currently show (works with earlier changes too) */
  function exchange(a, b) {
    const code = (d) => { const o = swapOf(d); return o ? o.to : "day:" + d; };
    const ca = code(a), cb = code(b);
    const put = (d, c) => { if (c === "day:" + d) localStorage.removeItem(LS.swap(d)); else localStorage.setItem(LS.swap(d), JSON.stringify({ to: c, at: Date.now() })); };
    put(a, cb); put(b, ca);
  }
  (function calStrip() {
    const strip = $("cal-strip");
    let dr = null, lp = null, start = null;
    strip.addEventListener("click", (e) => { if (dr && dr.moved) return; const p = e.target.closest(".cp"); if (p) selectDay(p.dataset.d, true); });
    // hold a free day, then drag it onto another free day of the same week to swap them
    strip.addEventListener("pointerdown", (e) => {
      const p = e.target.closest(".cp[data-mv]"); if (!p || e.button > 0) return;
      start = { x: e.clientX, y: e.clientY, p, id: e.pointerId };
      clearTimeout(lp);
      lp = setTimeout(() => {
        dr = { p, x0: start.x, over: null, moved: false, week: mondayOf(p.dataset.d) };
        p.classList.add("dragging"); strip.classList.add("dragmode");
        if (navigator.vibrate) navigator.vibrate(12);
        try { p.setPointerCapture(start.id); } catch (x) { /* fine */ }
      }, 380);
    });
    strip.addEventListener("pointermove", (e) => {
      if (!dr) { if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) { clearTimeout(lp); start = null; } return; }
      e.preventDefault(); dr.moved = true;
      dr.p.style.transform = `translate(${e.clientX - dr.x0}px, -6px) scale(1.06)`;
      let over = null;
      for (const r of strip.querySelectorAll(".cp[data-mv]")) {
        if (r === dr.p || mondayOf(r.dataset.d) !== dr.week) continue;
        const b = r.getBoundingClientRect();
        if (e.clientX >= b.left && e.clientX <= b.right) over = r;
      }
      if (over !== dr.over) { if (dr.over) dr.over.classList.remove("drop"); if (over) over.classList.add("drop"); dr.over = over; }
    });
    strip.addEventListener("touchmove", (e) => { if (dr) e.preventDefault(); }, { passive: false });
    const end = () => {
      clearTimeout(lp); start = null;
      if (!dr) return;
      const { p, over } = dr; const was = dr;
      p.classList.remove("dragging"); p.style.transform = ""; strip.classList.remove("dragmode");
      setTimeout(() => { if (dr === was) dr = null; }, 0);
      if (!over) return;
      over.classList.remove("drop");
      const a = p.dataset.d, b = over.dataset.d;
      exchange(a, b); localStorage.setItem("coach.dragHint", "1");
      showToast(`Swapped: ${fmtDate(a, { weekday: "long" })} and ${fmtDate(b, { weekday: "long" })}.`, null, "ok");
      renderAll();
      for (const d of [a, b]) { const r = strip.querySelector(`.cp[data-d="${d}"]`); if (r) r.classList.add("landed"); }
    };
    strip.addEventListener("pointerup", end); strip.addEventListener("pointercancel", end);
    strip.addEventListener("contextmenu", (e) => { if (e.target.closest(".cp")) e.preventDefault(); });
    // swipe the day card to go to the next or previous day
    const card = $("cal-day");
    let sw = null;
    card.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse" || e.target.closest("button, summary, input, a")) return; sw = { x: e.clientX, y: e.clientY }; });
    card.addEventListener("pointerup", (e) => {
      if (!sw) return; const dx = e.clientX - sw.x, dy = e.clientY - sw.y; sw = null;
      if (Math.abs(dx) > 60 && Math.abs(dy) < 45) { const n = addDays(selDay, dx < 0 ? 1 : -1), R = calRange(); if (n >= R.from && n <= R.to) selectDay(n, true); }
    });
    card.addEventListener("pointercancel", () => { sw = null; });
    $("cal-today").addEventListener("click", () => selectDay(today(), true));
    $("cal-month-btn").addEventListener("click", openMonth);
    $("ms-prev").addEventListener("click", () => { msMonth = shiftMonth(msMonth, -1); renderMonth(); });
    $("ms-next").addEventListener("click", () => { msMonth = shiftMonth(msMonth, 1); renderMonth(); });
  })();
  // month sheet: every day with its icon, month totals on top, tap a day to open it
  let msMonth = null;
  const shiftMonth = (m, n) => { const [y, mo] = m.split("-").map(Number); const dt = new Date(y, mo - 1 + n, 1, 12); return dt.getFullYear() + "-" + pad(dt.getMonth() + 1); };
  function openMonth() { msMonth = selDay.slice(0, 7); renderMonth(); openSheet("month-sheet"); }
  function renderMonth() {
    const R = calRange(), first = msMonth + "-01";
    $("ms-prev").disabled = shiftMonth(msMonth, -1) + "-31" < R.from;
    $("ms-next").disabled = shiftMonth(msMonth, 1) + "-01" > R.to;
    $("ms-title").textContent = parse(first).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    const grid = clear($("ms-grid"));
    let rideH = 0, km = 0, rides = 0, gyms = 0, load = 0;
    const start = mondayOf(first);
    for (let k = 0; k < 42; k++) {
      const d = addDays(start, k);
      if (k % 7 === 0 && d.slice(0, 7) > msMonth) break;
      const inM = d.slice(0, 7) === msMonth;
      if (!inM || d < R.from || d > R.to) { grid.append(el("span", { class: "ms-c out", text: inM ? String(parse(d).getDate()) : "" })); continue; }
      const i = dayInfo(d);
      for (const a of i.acts) { if (isRideAct(a)) { rides++; rideH += (a.moving_time || 0) / 3600; km += (a.distance || 0) / 1000; } if (isGymAct(a)) gyms++; load += a.icu_training_load || 0; }
      if (i.gl && !i.acts.some(isGymAct)) gyms++;
      const st = i.done ? "isok" : i.skip ? "skip" : i.s.kind === "rest" || i.s.kind === "free" ? "rest" : "plan";
      const c = el("button", { type: "button", class: ["ms-c", KCLS[i.ic] || "", st, i.isT ? "today" : "", d === selDay ? "sel" : ""].filter(Boolean).join(" "), "aria-label": fmtDate(d, { weekday: "long", day: "numeric", month: "long" }) + ": " + (i.skip ? "Rest day" : i.s.title) }, el("span", { class: "ms-n", text: String(parse(d).getDate()) }), st === "rest" ? el("span", { class: "ms-i" }) : el("span", { class: "ms-i" }, icon(i.ic)));
      c.addEventListener("click", () => { closeSheets(); if (currentTab !== "plan" && !wide()) switchTab("plan"); selectDay(d, true); });
      grid.append(c);
    }
    clear($("ms-sum")).append(
      el("span", {}, el("b", { text: rideH ? hm(rideH * 60) : "–" }), document.createTextNode(rides + (rides === 1 ? " ride" : " rides"))),
      el("span", {}, el("b", { text: km ? Math.round(km).toLocaleString("en-GB") : "–" }), document.createTextNode("km")),
      el("span", {}, el("b", { text: String(gyms) }), document.createTextNode("gym")),
      el("span", {}, el("b", { text: String(Math.round(load)) }), document.createTextNode("load")));
  }

  // ------------------------------------------------------------ time off: list, add, remove
  let avMode = "nobike";
  function renderAvail() {
    const box = clear($("avail-list"));
    const upcoming = S.avail.filter((a) => a.to >= addDays(today(), -14));
    if (!upcoming.length) box.append(el("p", { class: "muted small", text: "Nothing planned." }));
    for (const a of upcoming) {
      const row = el("div", { class: "av-row" },
        el("div", {}, el("strong", { text: `${fmtDate(a.from)} – ${fmtDate(a.to)}` }), el("div", { class: "small", text: MODES[a.mode] + (a.name && !/^Coach:/.test(a.name) ? ` · ${a.name}` : "") })));
      const del = el("button", { type: "button", class: "av-del", text: "Remove" });
      del.addEventListener("click", async () => {
        if (!del.classList.contains("arm")) { del.classList.add("arm"); window.FX.swapText(del, "Tap again to remove"); return; }
        del.disabled = true; window.FX.swapText(del, "Removing…");
        try { await api(`/events/${a.id}`, { method: "DELETE" }); await window.FX.collapse(row); await load(); renderAll(); showToast("Time off removed.", null, "ok"); }
        catch (e) { del.disabled = false; window.FX.swapText(del, "Remove"); $("av-err").textContent = "Removing failed: intervals.icu is not reachable."; window.FX.shake(row); }
      });
      row.append(del); box.append(row);
    }
    if (!$("av-from").value) { $("av-from").value = today(); $("av-to").value = addDays(today(), 6); }
    for (const b of $("av-mode").querySelectorAll("button")) b.classList.toggle("on", b.dataset.v === avMode);
  }
  async function saveAvail() {
    const from = $("av-from").value, to = $("av-to").value, err = $("av-err");
    err.textContent = "";
    if (!from || !to) { err.textContent = "Please pick both days."; window.FX.shake($(!from ? "av-from" : "av-to")); return; }
    if (to < from) { err.textContent = "The last day is before the first."; window.FX.shake($("av-to")); return; }
    const body = {
      category: "HOLIDAY",
      start_date_local: from + "T00:00:00",
      end_date_local: addDays(to, 1) + "T00:00:00",
      name: "Coach: " + MODES[avMode],
      description: "coach:" + avMode + "\nAdded on the Coach page. The page swaps sessions on these days and moves later weeks back if a week is lost.",
      training_availability: avMode === "none" ? "UNAVAILABLE" : "LIMITED"
    };
    const bt = $("av-save"); bt.disabled = true; window.FX.swapText(bt, "Saving…");
    let saved = false;
    try {
      await api("/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      $("av-from").value = "";
      await load(); renderAll(); saved = true;
    } catch (e) { err.textContent = "Saving failed: intervals.icu is not reachable. Try again."; window.FX.shake(bt); }
    bt.disabled = false; window.FX.swapText(bt, saved ? "Saved" : "Save");
    if (saved) { showToast(`Time off saved: ${fmtDate(from)} – ${fmtDate(to)}.`, null, "ok"); setTimeout(() => window.FX.swapText(bt, "Save"), 1800); }
  }

  function renderRecent() {
    const box = clear($("recent"));
    const list = S.activities.slice(0, 12);
    if (!list.length) { box.append(el("p", { class: "muted", text: "No sessions in the last 60 days." })); return; }
    const t = el("table", { class: "tbl" });
    t.append(el("thead", {}, el("tr", {}, el("th", { text: "Date" }), el("th", { text: "Session" }), el("th", { class: "num", text: "Time" }), el("th", { class: "num", text: "Load" }))));
    const tb = el("tbody");
    for (const a of list) {
      tb.append(el("tr", {},
        el("td", { text: fmtDate((a.start_date_local || "").slice(0, 10), { day: "numeric", month: "short" }) }),
        el("td", { text: (a.name || a.type || "") + (a.icu_weighted_avg_watts ? ` · ${a.icu_weighted_avg_watts} W` : "") }),
        el("td", { class: "num", text: hm((a.moving_time || a.elapsed_time || 0) / 60) }),
        el("td", { class: "num", text: a.icu_training_load != null ? String(a.icu_training_load) : "–" })));
    }
    t.append(tb); box.append(t);
  }

  // ------------------------------------------------------------ render: trends (SVG charts)
  const NS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs) { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; }

  function series(field, f) {
    const out = []; const t = today();
    for (let i = S.range - 1; i >= 0; i--) {
      const d = addDays(t, -i); const w = S.wellness[d];
      let v = w ? (f ? f(w) : w[field]) : null;
      if (v === undefined || (typeof v === "number" && isNaN(v))) v = null;
      out.push({ d, v });
    }
    return out;
  }

  function lineChart(id, lines, opt) {
    opt = opt || {};
    const host = clear($(id));
    const all = lines.flatMap((l) => l.pts.filter((p) => p.v != null).map((p) => p.v));
    if (!all.length) { host.append(el("p", { class: "muted small", text: "No data in this period yet." })); return; }
    const Wd = Math.max(260, host.clientWidth || 320), H = opt.h || 150, m = { l: 34, r: lines.length > 1 ? 58 : 12, t: 10, b: 22 };
    let lo = Math.min(...all, opt.min != null ? opt.min : Infinity), hi = Math.max(...all, opt.max != null ? opt.max : -Infinity);
    if (opt.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    if (hi === lo) { hi += 1; lo -= 1; }
    const padv = (hi - lo) * 0.08; lo -= padv; hi += padv;
    const n = lines[0].pts.length;
    const x = (i) => m.l + (Wd - m.l - m.r) * (n === 1 ? 0.5 : i / (n - 1));
    const y = (v) => m.t + (H - m.t - m.b) * (1 - (v - lo) / (hi - lo));
    const s = svg("svg", { viewBox: `0 0 ${Wd} ${H}`, width: Wd, height: H, class: "svg", role: "img" });
    // grid + y ticks
    const ticks = niceTicks(lo, hi, 4);
    for (const tv of ticks) {
      s.append(svg("line", { x1: m.l, x2: Wd - m.r, y1: y(tv), y2: y(tv), class: tv === 0 && opt.zero ? "axis0" : "grid" }));
      const tx = svg("text", { x: m.l - 6, y: y(tv) + 3, class: "tick", "text-anchor": "end" }); tx.textContent = String(round(tv, 1)); s.append(tx);
    }
    // bands
    for (const b of opt.bands || []) {
      const y1 = y(Math.min(hi, b.to)), y2 = y(Math.max(lo, b.from));
      if (y2 > y1) s.insertBefore(svg("rect", { x: m.l, y: y1, width: Wd - m.l - m.r, height: y2 - y1, class: "band " + b.cls }), s.firstChild);
    }
    // x labels: first, middle, last
    for (const i of [0, Math.floor((n - 1) / 2), n - 1]) {
      const tx = svg("text", { x: x(i), y: H - 6, class: "tick", "text-anchor": i === 0 ? "start" : i === n - 1 ? "end" : "middle" });
      tx.textContent = opt.xl ? opt.xl(lines[0].pts[i], i) : fmtDate(lines[0].pts[i].d, { day: "numeric", month: "short" }); s.append(tx);
    }
    // highlighted time window (e.g. last 7 days)
    if (opt.xband) {
      const xb = opt.xband, x1 = x(Math.max(0, xb.from)), x2 = x(Math.min(n - 1, xb.to));
      s.insertBefore(svg("rect", { x: Math.min(x1, x2) - 3, y: m.t, width: Math.abs(x2 - x1) + 6, height: H - m.t - m.b, rx: 6, class: "xband" }), s.firstChild);
      if (xb.label) { const tx = svg("text", { x: Math.min(x1, x2) - 6, y: m.t + 10, class: "hl-lbl", "text-anchor": "end" }); tx.textContent = xb.label; s.append(tx); }
    }
    // reference lines (your normal, thresholds)
    const refLabels = [];
    for (const r of opt.refs || []) {
      if (r.v < lo || r.v > hi) continue;
      s.append(svg("line", { x1: m.l, x2: Wd - m.r, y1: y(r.v), y2: y(r.v), class: "ref" }));
      if (r.label) { const tx = svg("text", { x: m.l + 4, y: y(r.v) - 4, class: "ref-lbl" }); tx.textContent = r.label; refLabels.push(tx); }
    }
    // lines
    lines.forEach((L) => {
      let dstr = "", pen = false;
      L.pts.forEach((p, i) => { if (p.v == null) { pen = false; return; } dstr += (pen ? "L" : "M") + x(i).toFixed(1) + "," + y(p.v).toFixed(1); pen = true; });
      if (opt.area && dstr) {
        let fi = -1, la = -1; L.pts.forEach((p, i) => { if (p.v != null) { if (fi < 0) fi = i; la = i; } });
        const yb = y(Math.max(lo, Math.min(hi, 0)));
        s.append(svg("path", { d: dstr.replace(/^M/, "M" + x(fi).toFixed(1) + "," + yb.toFixed(1) + "L") + "L" + x(la).toFixed(1) + "," + yb.toFixed(1) + "Z", class: "area " + L.cls }));
      }
      const pth = svg("path", { d: dstr, class: "ln " + L.cls + (opt.hl ? " base" : "") });
      if (opt.rg) {
        // 0–100 scores: the line itself runs from red (low) to green (high)
        const gid = "rg-" + id, defs = svg("defs", {}), g = svg("linearGradient", { id: gid, gradientUnits: "userSpaceOnUse", x1: 0, x2: 0, y1: y(lo), y2: y(hi) });
        for (let k = 0; k <= 10; k++) { const v = lo + (hi - lo) * k / 10; g.append(svg("stop", { offset: k / 10, "stop-color": window.RG(Math.max(0, Math.min(1, v / 100))) })); }
        defs.append(g); s.append(defs); pth.style.stroke = `url(#${gid})`; pth.style.strokeWidth = "2.4";
      }
      s.append(pth);
      if (opt.hl) {
        // highlighted stretches in luminous blue on top of the muted line
        let hd = "";
        const dots = [];
        L.pts.forEach((p, i) => {
          if (p.v == null || !opt.hl(p, i)) return;
          const prev = L.pts[i - 1], next = L.pts[i + 1];
          const half = (q, j) => q && q.v != null ? [(x(i) + x(j)) / 2, (y(p.v) + y(q.v)) / 2] : null;
          const a = half(prev, i - 1), b = half(next, i + 1);
          hd += "M" + (a ? a[0].toFixed(1) + "," + a[1].toFixed(1) + "L" : "") + x(i).toFixed(1) + "," + y(p.v).toFixed(1) + (b ? "L" + b[0].toFixed(1) + "," + b[1].toFixed(1) : "");
          dots.push(svg("circle", { cx: x(i), cy: y(p.v), r: 3.5, class: "hl-dot" }));
        });
        if (hd) s.append(svg("path", { d: hd, class: "ln hl" }));
        dots.forEach((c) => s.append(c));
      }
      // isolated points get a dot
      L.pts.forEach((p, i) => {
        const prev = L.pts[i - 1], next = L.pts[i + 1];
        if (p.v != null && (!prev || prev.v == null) && (!next || next.v == null)) s.append(svg("circle", { cx: x(i), cy: y(p.v), r: 3, class: "dot " + L.cls }));
      });
      if (lines.length > 1) {
        let li = -1; for (let i = L.pts.length - 1; i >= 0; i--) if (L.pts[i].v != null) { li = i; break; }
        if (li >= 0) { const tx = svg("text", { x: x(li) + 6, y: y(L.pts[li].v) + 3, class: "lbl" }); tx.textContent = L.name; s.append(tx); }
      }
    });
    s.append(...refLabels);
    // hover layer
    const cross = svg("line", { y1: m.t, y2: H - m.b, class: "cross hidden" }); s.append(cross);
    const marks = lines.map((L) => { const c = svg("circle", { r: 4, class: "hov " + L.cls + " hidden" }); s.append(c); return c; });
    const hit = svg("rect", { x: m.l, y: 0, width: Wd - m.l - m.r, height: H, class: "hit" }); s.append(hit);
    const tip = $("tip");
    function move(ev) {
      const r = s.getBoundingClientRect();
      const px = (ev.clientX - r.left) * (Wd / r.width);
      const i = Math.max(0, Math.min(n - 1, Math.round((px - m.l) / ((Wd - m.l - m.r) / Math.max(1, n - 1)))));
      cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.classList.remove("hidden");
      clear(tip).append(el("div", { class: "tip-d", text: opt.xt ? opt.xt(lines[0].pts[i], i) : fmtDate(lines[0].pts[i].d) }));
      lines.forEach((L, k) => {
        const v = L.pts[i].v;
        if (v == null) marks[k].classList.add("hidden"); else { marks[k].setAttribute("cx", x(i)); marks[k].setAttribute("cy", y(v)); marks[k].classList.remove("hidden"); }
        tip.append(el("div", {}, el("i", { class: "sw " + (opt.hl ? (v != null && opt.hl(L.pts[i], i) ? "hl" : "base") : L.cls) }), document.createTextNode(`${L.name}: ${v == null ? "–" : (opt.fmt ? opt.fmt(v) : round(v, 1))}`)));
      });
      tip.classList.remove("hidden");
      const tw = tip.offsetWidth, vw = document.documentElement.clientWidth;
      let lx = ev.clientX + 12; if (lx + tw > vw - 8) lx = ev.clientX - tw - 12;
      tip.style.left = Math.max(8, lx) + "px"; tip.style.top = (ev.clientY + window.scrollY - 60) + "px";
    }
    function leave() { cross.classList.add("hidden"); marks.forEach((c) => c.classList.add("hidden")); tip.classList.add("hidden"); }
    hit.addEventListener("pointermove", move); hit.addEventListener("pointerdown", move); hit.addEventListener("pointerleave", leave);
    host.append(s);
    if (lines.length > 1 || opt.hlLabel) {
      const leg = el("div", { class: "legend" });
      if (lines.length > 1) for (const L of lines) leg.append(el("span", {}, el("i", { class: "sw " + L.cls }), document.createTextNode(L.name)));
      else leg.append(el("span", {}, el("i", { class: "sw base" }), document.createTextNode(lines[0].name)));
      if (opt.hlLabel) leg.append(el("span", {}, el("i", { class: "sw hl" }), document.createTextNode(opt.hlLabel)));
      host.append(leg);
    }
  }
  function niceTicks(lo, hi, count) {
    const span = hi - lo, step0 = span / count, mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => span / k <= count) || mag * 10;
    const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(round(v, 6));
    return out;
  }

  // ------------------------------------------------------------ trends: what matters now
  // Each chart gets a rule-based insight: tag (recover / watch / push / ok), a short text,
  // which points to highlight in luminous blue, and the numbers for the info sheet.
  const TAGS = {
    recover: { label: "Recover", prio: 3 },
    watch: { label: "Watch", prio: 2 },
    push: { label: "Room for more", prio: 2 },
    ok: { label: "In range", prio: 1 },
    none: { label: "No data", prio: 0 }
  };
  const wv = (d, f) => { const w = S.wellness[d]; if (!w) return null; const v = typeof f === "function" ? f(w) : num(w[f]); return v == null || isNaN(v) ? null : v; };
  function latest(f) { for (let i = 0; i <= 2; i++) { const d = addDays(today(), -i); const v = wv(d, f); if (v != null) return { d, v }; } return null; }
  function windowVals(d, f, from, to) { const out = []; for (let i = from; i <= to; i++) { const v = wv(addDays(d, -i), f); if (v != null) out.push(v); } return out; }
  const formOf = (w) => w.ctl != null && w.atl != null ? w.ctl - w.atl : null;
  const sleepHOf = (w) => w.sleepSecs ? w.sleepSecs / 3600 : null;
  function hrvNorm(d) {
    const v = windowVals(d, "hrv", 1, 28); if (v.length < 7) return null;
    const med = median(v), mu = mean(v), sd = Math.sqrt(mean(v.map((x) => (x - mu) * (x - mu))));
    const band = Math.max(sd, med * 0.05);
    return { med, lo: med - band, hi: med + band };
  }
  const sgn = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(Math.round(v));
  function streakBack(pts, test) { let k = 0; for (let i = pts.length - 1; i >= 0; i--) { if (pts[i].v == null) { if (k === 0) continue; break; } if (test(pts[i].v, pts[i].d)) k++; else break; } return k; }

  function insights() {
    const R = P.rules, out = {};
    // Fitness ramp
    {
      const L = latest("ctl");
      if (!L) out.fitness = { tag: "none", text: "No fitness data yet." };
      else {
        const prev = wv(addDays(L.d, -7), "ctl"), ramp = prev != null ? L.v - prev : null;
        const brk = availOn(today());
        let tag = "ok", text;
        if (ramp == null) text = `Fitness ${Math.round(L.v)}. Not enough data yet for a weekly change.`;
        else if (ramp > 8) { tag = "recover"; text = `Fitness ${sgn(ramp)} in 7 days. That is faster than your body can keep up with: keep the easy days this week truly easy.`; }
        else if (ramp >= 3) text = `Fitness ${sgn(ramp)} in 7 days, a good build. Keep following the plan.`;
        else if (brk) text = `Fitness ${sgn(ramp)} in 7 days during your time off. That is normal and comes back quickly.`;
        else if (ramp >= 1) { tag = "push"; text = `Fitness ${sgn(ramp)} in 7 days, a gentle rise. The easiest way to get more is longer Zone 2 rides.`; }
        else { tag = "push"; text = `Fitness ${sgn(ramp)} in 7 days, barely moving. Consistency helps: ride the planned sessions, especially the long one.`; }
        out.fitness = { tag, text, xband: true, ramp, numbers: `Fitness now ${Math.round(L.v)}${ramp != null ? `, change ${sgn(ramp)} per week` : ""}. +3 to +7 per week is good.` };
      }
    }
    // Form
    {
      const L = latest(formOf);
      if (!L) out.form = { tag: "none", text: "No form data yet." };
      else {
        const f = L.v, zone = (v) => v < -30 ? 0 : v < -10 ? 1 : v <= 5 ? 2 : 3, z = zone(f);
        const pts = series(null, formOf), k = streakBack(pts, (v) => zone(v) === z);
        let tag, text;
        if (z === 0) { tag = "recover"; text = `Form ${sgn(f)}: very tired. Take 1 to 2 easy or rest days before going hard again.`; }
        else if (z === 1) { tag = "ok"; text = `Form ${sgn(f)}: in the building zone${k > 1 ? `, for ${k} days` : ""}. This is where fitness is made.`; }
        else if (z === 2) { tag = "push"; text = `Form ${sgn(f)}: balanced. You can ride the planned hard sessions in full.`; }
        else if (k >= 7 && !availOn(today())) { tag = "push"; text = `Fresh for ${k} days (form ${sgn(f)}). Fitness is slowly fading: time for new load.`; }
        else { tag = "push"; text = `Form ${sgn(f)}: fresh. A good day for a hard session or a test.`; }
        const firstStreak = pts.length - k;
        out.form = { tag, text, hl: (p, i) => p.v < -30 || i >= firstStreak, hlLabel: z === 0 ? "Very tired" : "Current phase",
          numbers: `Form today ${sgn(f)}. Building: −10 to −30. Fresh: above +5.` };
      }
    }
    // Readiness
    {
      const L = latest("readiness");
      if (!L) out.readiness = { tag: "none", text: "No readiness value yet." };
      else {
        const r = L.v, a7 = mean(windowVals(L.d, "readiness", 0, 6)), a28 = mean(windowVals(L.d, "readiness", 7, 34));
        let tag = "ok", text = `Readiness ${Math.round(r)}: in your normal range.`;
        if (r < R.readinessMin) { tag = "recover"; text = `Readiness ${Math.round(r)} is under ${R.readinessMin}. Hard sessions become Zone 2 today.`; }
        else if (a28 != null && a7 < a28 - 5) { tag = "watch"; text = `Your 7-day average ${Math.round(a7)} is below your usual ${Math.round(a28)}. Watch your sleep and keep easy days easy.`; }
        else if (r >= 70) { tag = "push"; text = `Readiness ${Math.round(r)}: well recovered. If something hard is planned today, ride it in full.`; }
        out.readiness = { tag, text, hl: (p) => p.v < R.readinessMin, hlLabel: `Under ${R.readinessMin}`, refs: [{ v: R.readinessMin, label: String(R.readinessMin) }],
          numbers: `Today ${Math.round(r)}, 7-day average ${a7 != null ? Math.round(a7) : "–"}${a28 != null ? `, before that ${Math.round(a28)}` : ""}.` };
      }
    }
    // HRV
    {
      const L = latest("hrv"), N = L && hrvNorm(L.d);
      if (!L) out.hrv = { tag: "none", text: "No HRV yet." };
      else if (!N) out.hrv = { tag: "ok", text: `HRV ${Math.round(L.v)} ms. Your normal needs a week of data.` };
      else {
        const isLow = (v, d) => { const n = hrvNorm(d); return n && v < n.lo; };
        const k = streakBack(series("hrv"), isLow);
        let tag = "ok", text = `HRV ${Math.round(L.v)} ms: in your normal range of ${Math.round(N.lo)} to ${Math.round(N.hi)} ms.`;
        if (k >= 3) { tag = "recover"; text = `HRV below your normal for ${k} days. Recovery comes first: ride easy and go to bed early until it rises again.`; }
        else if (L.v < N.lo && L.v <= N.med * (1 - R.hrvDropPct / 100)) { tag = "recover"; text = `HRV ${Math.round(L.v)} ms, that is ${Math.round((1 - L.v / N.med) * 100)} % below your normal of ${Math.round(N.med)} ms. That is a warning signal: hard sessions become Zone 2 today.`; }
        else if (L.v < N.lo) { tag = "watch"; text = `HRV ${Math.round(L.v)} ms is below your normal range (${Math.round(N.lo)} to ${Math.round(N.hi)}). One low day is fine, check again tomorrow.`; }
        else if (L.v > N.hi) { tag = "push"; text = `HRV ${Math.round(L.v)} ms is above your normal range: your body is well recovered.`; }
        out.hrv = { tag, text, hl: (p) => isLow(p.v, p.d), hlLabel: "Below your normal", refs: [{ v: N.med, label: "normal" }],
          numbers: `Latest ${Math.round(L.v)} ms. Normal right now is ${Math.round(N.lo)} to ${Math.round(N.hi)} ms (middle ${Math.round(N.med)}).` };
      }
    }
    // Resting HR
    {
      const L = latest("restingHR");
      if (!L) out.rhr = { tag: "none", text: "No resting HR yet." };
      else {
        const base = baselineRhr(L.d), diff = L.v - base;
        let tag = "ok", text = `Resting HR ${Math.round(L.v)}: normal for you (${Math.round(base)}).`;
        if (diff >= R.rhrAbove) { tag = "recover"; text = `Resting HR ${Math.round(L.v)}, that is ${Math.round(diff)} above normal (${Math.round(base)}). Fatigue, stress or a cold: take it slow.`; }
        else if (diff >= R.rhrWatch) { tag = "watch"; text = `Resting HR ${Math.round(L.v)}, that is ${Math.round(diff)} above normal. With a low HRV this is a warning signal, otherwise check again tomorrow.`; }
        else if (diff >= 2) { tag = "watch"; text = `Resting HR ${Math.round(L.v)}, that is ${Math.round(diff)} above normal (${Math.round(base)}). On its own that is a normal swing, keep an eye on it.`; }
        else if (diff <= -2) text = `Resting HR ${Math.round(L.v)}, lower than normal (${Math.round(base)}). Well recovered.`;
        out.rhr = { tag, text, hl: (p) => p.v >= baselineRhr(p.d) + R.rhrAbove, hlLabel: `${R.rhrAbove}+ above normal`, refs: [{ v: base, label: "normal" }],
          numbers: `Latest ${Math.round(L.v)}. Normal (middle of the last 28 days): ${Math.round(base)}. Warning signal from ${Math.round(base + R.rhrAbove)}.` };
      }
    }
    // Sleep
    {
      const L = latest(sleepHOf);
      if (!L) out.sleep = { tag: "none", text: "No sleep data yet." };
      else {
        const week = windowVals(L.d, sleepHOf, 0, 6), avg = mean(week), debt = week.reduce((t, h) => t + Math.max(0, 8 - h), 0);
        const prev = wv(addDays(L.d, -1), sleepHOf);
        let tag = "ok", text = `Average ${hm(avg * 60)} this week. Your sleep is fine.`;
        if (L.v < R.sleepMinH) { tag = "recover"; text = `Only ${hm(L.v * 60)} last night. That is a warning signal: go to bed before midnight tonight.`; }
        else if (L.v < R.twoNightsMinH && prev != null && prev < R.twoNightsMinH) { tag = "recover"; text = `Two short nights in a row. Your recovery suffers: an early night now does more than any session.`; }
        else if (debt >= 3) { tag = "watch"; text = `You are ${hm(debt * 60)} short of 8 h a night this week. A few nights going to bed 30 min earlier make up part of it.`; }
        else if (avg < 7.5) { tag = "watch"; text = `Average ${hm(avg * 60)}. 30 min more per night is your easiest improvement.`; }
        out.sleep = { tag, text, hl: (p) => p.v < 7, hlLabel: "Under 7 h", refs: [{ v: 7, label: "7 h" }],
          numbers: `Last night ${hm(L.v * 60)}. 7-night average ${hm(avg * 60)}, ${hm(debt * 60)} short of 8 h per night.` };
      }
    }
    // Sleep score
    {
      const L = latest(sleepScoreOf);
      if (!L) out.sleepscore = { tag: "none", text: "No sleep score yet." };
      else {
        const a7 = mean(windowVals(L.d, sleepScoreOf, 0, 6)), h = wv(L.d, sleepHOf);
        let tag = "ok", text = `Sleep score ${Math.round(L.v)}, 7-day average ${Math.round(a7)}.`;
        if (L.v < 60) { tag = "watch"; text = h != null && h >= 7 ? `Sleep score ${Math.round(L.v)} although you slept ${hm(h * 60)}: the quality was low. Usually late food, screens or a warm room.` : `Sleep score ${Math.round(L.v)}: short or restless night. Go to bed earlier tonight.`; }
        else if (a7 < 65) { tag = "watch"; text = `7-day average ${Math.round(a7)}. Sleep is the weak spot of your recovery right now.`; }
        out.sleepscore = { tag, text, hl: (p) => p.v < 60, hlLabel: "Under 60", refs: [{ v: 60, label: "60" }],
          numbers: `Last night ${Math.round(L.v)}, 7-day average ${Math.round(a7)}. Goal: 70 or more.` };
      }
    }
    return out;
  }

  const CHART_NAMES = { fitness: "Fitness", form: "Form", readiness: "Readiness", hrv: "HRV", rhr: "Resting HR", sleep: "Sleep", sleepscore: "Sleep score" };
  function tagPill(tag) { return el("span", { class: "tag t-" + tag, text: TAGS[tag].label }); }
  /** the two things about your body that matter most today */
  function bodyInsights() {
    const I = lastInsights = insights();
    const keys = Object.keys(I).filter((k) => I[k].tag !== "ok" && I[k].tag !== "none")
      .sort((x, y) => TAGS[I[y].tag].prio - TAGS[I[x].tag].prio || (I[y].tag === "watch") - (I[x].tag === "watch")).slice(0, 2);
    if (!keys.length) return [{ t: "Everything in normal range", s: "Train to plan and keep the long rides long." }];
    return keys.map((k) => ({ t: CHART_NAMES[k] + ": " + TAGS[I[k].tag].label, s: I[k].text, warn: I[k].tag === "recover", go: k === "fitness" || k === "form" ? "s-form" : "s-recovery" }));
  }
  /** Gym: where you got stronger, what gets too little, or how regularly you went */
  function gymInsights() {
    const t = today(), ss = gymSessions(), recent = ss.filter((x) => x.d >= addDays(t, -27)), before = ss.filter((x) => x.d < addDays(t, -27) && x.d >= addDays(t, -69)), out = [];
    const top = (l) => { const m = {}; for (const x of l) for (const e of x.ex) for (const s of e.sets) if (s.kg && s.kg > (m[e.name] || 0)) m[e.name] = s.kg; return m; };
    const now = top(recent), was = top(before), kg = (v) => String(v) + " kg";
    const up = Object.keys(now).filter((n) => was[n] && now[n] > was[n]).sort((x, y) => now[y] / was[y] - now[x] / was[x])[0];
    if (up) out.push({ t: `${up}: ${kg(was[up])} to ${kg(now[up])}`, s: "Your heaviest set of the last 4 weeks, compared with the 6 weeks before." });
    const cnt = {}; for (const k in MUSCLE_NAME) cnt[k] = 0;
    for (const x of recent) for (const e of x.ex) for (const m of musclesOf(e.name)) cnt[m] += e.sets.length;
    const keys = Object.keys(cnt).sort((x, y) => cnt[x] - cnt[y]), lo = keys[0], hi = keys[keys.length - 1];
    if (cnt[hi] >= 12 && cnt[lo] < cnt[hi] / 3) out.push({ t: `Undertrained: ${MUSCLE_NAME[lo]}`, s: `${cnt[lo]} sets in 4 weeks, versus ${cnt[hi]} for ${MUSCLE_NAME[hi]}.` });
    if (ss.length) out.push({ t: `${recent.length} gym sessions in 4 weeks`, s: "Your plan has 3 per week, so 12.", warn: recent.length < 6 });
    return out.slice(0, 2);
  }
  function renderFocusLine(key, ins) {
    const box = clear($("fx-" + key));
    box.append(tagPill(ins.tag), el("span", { text: ins.text }));
  }

  let lastInsights = {};
  function renderTrends() {
    if (!visible("tab-trends")) return;
    const I = lastInsights = insights();
    for (const k in I) if ($("fx-" + k)) renderFocusLine(k, I[k]);
    const hlOpt = (ins) => ins && ins.hl ? { hl: ins.hl, hlLabel: ins.hlLabel, refs: ins.refs } : { refs: ins && ins.refs };
    lineChart("ch-hrv", [{ name: "HRV", cls: "c1", pts: series("hrv") }], Object.assign({ fmt: (v) => Math.round(v) + " ms" }, hlOpt(I.hrv)));
    lineChart("ch-sleep", [{ name: "Sleep", cls: "c1", pts: series(null, sleepHOf) }],
      Object.assign({ min: 5, max: 9, fmt: (v) => hm(v * 60), bands: [{ from: 7.5, to: 9, cls: "b-good" }] }, hlOpt(I.sleep)));
  }

  // ------------------------------------------------------------ info sheet (tap the i on a chart)
  const INFO = {
    gym: { t: "How to progress", what: "Stop every set 1 to 2 reps before failure. When you hit the top of the rep range in all sets, add weight next time: +2.5 kg on presses, rows and pulldowns, +1 to 1.25 kg on isolation exercises.",
      read: "Rest: 2 to 3 min on the first two exercises, 60 to 90 s on the others. Tap a weight in the program to change it; it is saved on this device. Recent sessions come from Bevel via intervals.icu. Tap one to see every set.",
      good: "Easy weeks: 2 sets per exercise. Legs are trained on the bike; the gym is upper body and core only." },
    fitness: { t: "Fitness and fatigue", what: "Fitness (CTL) is your average training load per day over about 6 weeks. Fatigue (ATL) is the same over about 7 days. intervals.icu calculates both from the load of each session.",
      read: "Fitness rises slowly when you train regularly and falls slowly when you stop. Fatigue jumps after hard days and drops quickly with rest. The last 7 days are marked; the number shows how much fitness has changed.",
      good: "+3 to +7 per week builds fitness safely. Above +8 per week the risk of overreaching or getting sick goes up. A line rising over months raises your FTP." },
    form: { t: "Form", what: "Fitness minus fatigue. It shows how fresh or tired you are compared with what you are used to.",
      read: "Negative means you trained more than usual lately, and that is exactly what you adapt to. Positive means you are rested. The phase you are in now is coloured, plus days of heavy fatigue.",
      good: "−10 to −30 is the building zone. Below −30 you are very tired: ease off. About 0 to +10 is fresh and ideal for the ramp test and key sessions. Easy weeks bring you back towards 0." },
    readiness: { t: "Readiness", what: "Your own daily score from 0 to 100: how recovered is your body today? It is 50 % HRV, 25 % resting HR and 25 % sleep, each compared with your last 6 weeks.",
      read: "70+ means well recovered, 45 to 70 is normal. Under 45 counts as a warning signal and can turn a hard day into Zone 2.",
      good: "Stable or rising week to week. One low day is normal. Several in a row mean: look at sleep, stress or training load." },
    hrv: { t: "HRV", what: "Heart rate variability: the tiny timing differences between your heartbeats, measured at night by your Fitbit. Higher means your nervous system is relaxed and recovered.",
      read: "Only compare it with yourself, never with others. The dashed line is your normal (middle of the last 28 days). Marked days are clearly below it, more than your usual swing.",
      good: "Stay in your normal range or rise slowly over months. Three or more low days in a row mean recovery comes first. Alcohol, late food, illness, stress and very hard sessions push it down." },
    rhr: { t: "Resting HR", what: "Your lowest heart rate during sleep, measured by your Fitbit.",
      read: "The dashed line is your normal (middle of the last 28 days). Marked days are 5 or more beats above it, a typical sign of fatigue, stress, heat or a starting cold. Sessions get swapped on those days too.",
      good: "At or slightly below your normal. A resting HR that slowly drops over months shows better endurance." },
    sleep: { t: "Sleep", what: "The time you actually slept (not time in bed), from your Fitbit.",
      read: "The shaded band from 7.5 to 9 hours is your goal. Marked nights are shorter than 7 hours. Under 6.5 hours, or two nights in a row under 7, counts as a warning signal.",
      good: "About 8 hours on average. Sleep is where training turns into fitness and muscle, so it is your cheapest performance gain. Since you go to bed after midnight, an earlier bedtime is the biggest lever." },
    sleepscore: { t: "Sleep score", what: "Your sleep score from 0 to 100: how good was last night? Duration counts 50 points, deep and REM sleep 25, little awake time 15 and sleeping heart rate 10.",
      read: "70+ was a good night, 60 to 70 is okay, under 60 was poor. The trend says more than a single night.",
      good: "70 or more on most nights. If the score is low despite enough hours, it is usually quality: late food, screens, a warm room or a hard late session." },
    week: { t: "Endurance this week", what: "How much endurance training (bike and running) you have done since Monday, compared with what the plan has for the whole week. Gym does not count here because the plan has no minutes for it.",
      read: "The bar is the whole week. The tick shows how much was planned up to yesterday. If the bar reaches the tick or beyond, you are on plan.",
      good: "Be close to the weekly goal on Sunday. Don't make up missed sessions, just carry on with the plan." }
  };
  function openInfo(key) {
    const X = INFO[key]; if (!X) return;
    $("info-title").textContent = X.t;
    const body = clear($("info-body"));
    const ins = lastInsights[key];
    if (ins && ins.tag !== "none") body.append(el("div", { class: "focus info-now" }, tagPill(ins.tag), el("span", { text: ins.text })));
    for (const [h, txt] of [["What it is", X.what], ["How to read it", X.read], ["What is good for you", X.good]]) body.append(el("h3", { text: h }), el("p", { text: txt }));
    if (ins && ins.numbers) body.append(el("h3", { text: "Your numbers" }), el("p", { text: ins.numbers }));
    openSheet("info");
  }

  // ------------------------------------------------------------ render: guide
  function table(head, rows) {
    const t = el("table", { class: "tbl" });
    t.append(el("thead", {}, el("tr", {}, ...head.map((h) => el("th", { text: h })))));
    const tb = el("tbody"); for (const r of rows) tb.append(el("tr", {}, ...r.map((c) => el("td", { text: String(c) })))); t.append(tb); return t;
  }
  function renderZones() {
    $("ftp-note").textContent = `Watts from FTP ${ftp()} W. After each test change the FTP in intervals.icu, the page follows.`;
    clear($("zones")).append(table(["Zone", "% FTP", "Watts", "Feel"], [
      ["Recovery", "< 55 %", `< ${W(55)} W`, "barely pedalling"],
      ["Zone 2", "56–75 %", `${W(56)}–${W(75)} W`, "full sentences"],
      ["Tempo", "76–87 %", `${W(76)}–${W(87)} W`, "short sentences"],
      ["Sweet Spot", "88–94 %", `${W(88)}–${W(94)} W`, "hard, 20+ min"],
      ["Threshold", "95–105 %", `${W(95)}–${W(105)} W`, "a few words only"],
      ["VO2max", "106–120 %", `${W(106)}–${W(120)} W`, "very hard, 3–5 min"]
    ]));
  }
  function renderGuide() {
    const R = P.rules;
    const rb = clear($("rules"));
    rb.append(el("p", { class: "small", text: "The app checks this every morning before a hard day (Tue, Thu, Sat, tests) and swaps the session for you." }));
    rb.append(table(["Signal", "When", "What happens"], [
      ["Resting HR", `${R.rhrAbove}+ above your normal (middle of the last 28 days), or ${R.rhrWatch}+ with a low HRV`, "Instead of hard: 45–60 min Zone 2"],
      ["HRV", `${R.hrvDropPct} %+ below your normal and below your usual range (counts together with readiness)`, "Instead of hard: Zone 2"],
      ["Sleep", `Under ${R.sleepMinH} h, or two nights under ${R.twoNightsMinH} h`, "Zone 2, or a third fewer intervals"],
      ["Readiness", `Score under ${R.readinessMin}`, "Instead of hard: Zone 2"],
      ["How you feel", `${R.feelMax}/10 or less, or heavy legs on the stairs`, "Zone 2 or rest"],
      ["Two signals, or a cold above the neck", "–", "Rest day"],
      ["Fever, chest, sick below the neck", "–", "No training until 24 h symptom-free"]
    ]));
    rb.append(el("p", { class: "small", text: "During the session: if you can't hold the target watts in the first two intervals, stop the intervals and ride the rest in Zone 2. Don't make up missed sessions." }));
    rb.append(el("p", { class: "small", text: "Time off (under Plan, or as a holiday, sick or injured entry in intervals.icu): rides become easy runs or gym cardio with heart rate in Zone 2, strength training stays. If a week loses 3 of 4 bike days, the plan and its tests move back a week. The first hard ride after 7 or more days off the bike has a third fewer intervals. Workouts in your intervals.icu calendar replace the session on that day." }));
    const rm = clear($("roadmap"));
    const ul = el("ul", { class: "lines" });
    for (const p of P.phases) ul.append(el("li", { text: `${fmtDate(p.from, { day: "numeric", month: "short" })} – ${fmtDate(p.to, { day: "numeric", month: "short" })}: ${p.name}. ${p.note}` }));
    rm.append(ul, el("p", { class: "small", text: "Goals by 14 March: FTP 220–230 W, a strong ride over 4.5 h, +2.5 kg on the main lifts at the same reps, body weight 78–80 kg." }));
    clear($("std-week")).append(table(["Day", "Session"], [
      ["Mon", "Gym A · Push (evening), 60 min"], ["Tue", "Sweet Spot or threshold, 90 min"], ["Wed", "Zone 2, 90 min, and Gym B · Pull"],
      ["Thu", "VO2max, 75 min"], ["Fri", "Rest (15 min mobility if you like)"], ["Sat", "Long ride in Zone 2, 3–4.5 h"], ["Sun", "Gym C · Upper body and core (easy spin if you like)"]
    ]), el("p", { class: "small", text: "Swapping days is fine. Keep an easy day between the Tuesday and Thursday rides and keep one full rest day per week." }));
    const N = P.nutrition;
    clear($("nutrition")).append(table(["Day", "kcal", "Protein", "Carbs", "Fat"],
      ["rest", "ride", "long"].map((k) => [N[k].label, N[k].kcal, N[k].protein + " g", N[k].carbs + " g", N[k].fat + " g"])),
      el("ul", { class: "lines" },
        el("li", { text: "Ride under 75 min: water and electrolytes. 75 min to 2 h: 30–60 g carbs per hour. Over 2 h: 70–90 g per hour." }),
        el("li", { text: "Within 2 h after a ride: 40 g protein and a good portion of carbs." }),
        el("li", { text: "Weigh yourself 3 mornings a week. If the weekly average moves more than 0.5 kg for 2 weeks, adjust by 200 kcal per day." }),
        el("li", { text: "Ask your doctor about vitamin D for the winter." })));
    clear($("sleep-rules")).append(el("ul", { class: "lines" },
      el("li", { text: "Stick to 8 hours. Before early rides, go to bed earlier instead of sleeping less." }),
      el("li", { text: "Try to finish the gym by 22:00 and eat 1 to 2 h after." }),
      el("li", { text: "Get up at about the same time every day (at most 1 h difference), weekends too." }),
      el("li", { text: "No caffeine after 15:00 on days you train late." })));
  }

  // ------------------------------------------------------------ guided routines: morning (before the page opens) and good night
  // Your day ends when you tap "Schlafen gehen", not at midnight. One question per screen, everything skippable,
  // skipped items stay open and can be done later in any order.
  const STATE = "coach.state";
  function dayState() { try { return JSON.parse(localStorage.getItem(STATE) || "{}"); } catch (e) { return {}; } }
  function setDayState(p) { localStorage.setItem(STATE, JSON.stringify(Object.assign(dayState(), p))); }
  const nightKey = (d) => "coach.night." + d;
  function nightOf(d) { try { return JSON.parse(localStorage.getItem(nightKey(d)) || "null"); } catch (e) { return null; } }
  function morningDue() {
    const st = dayState(), m = st.lastMorning, n = st.lastNight, now = Date.now();
    if (n && (!m || n.at > m.at)) return !bedLock() && now - n.at > 3 * 3600e3; // in bed: the morning starts once the bed lock ends (at least 3 h after "Go to sleep")
    if (!m) return !moDone(ymd(new Date()));
    // no "Schlafen gehen" tapped: new calendar day from 04:00, at least 12 h after the last morning
    return ymd(new Date()) > m.d && new Date().getHours() >= 4 && now - m.at > 12 * 3600e3;
  }
  const moDone = (d) => !!((checkin(d) || {}).morning || {}).done;

  const SLEEPFEEL = ["Very bad", "Bad", "Okay", "Good", "Very good"];
  const MOOD = ["Awful", "Not great", "Okay", "Good", "Great"];
  const TRI = [["no", "No"], ["na", "Not sure"], ["yes", "Yes"]];
  // evening habits: asked at night, or the next morning if the good-night routine was skipped
  const EVENING = [
    ["alcohol", "glass", "Alcohol today?", "Even 1–2 drinks measurably lower HRV and deep sleep."],
    ["lateCaffeine", "cup", "Caffeine after 3 pm?", "Caffeine works for 6–8 hours."],
    ["lateMeal", "fork", "Big meal in the last 2 hours before bed?", "Digestion raises your heart rate at night."],
    ["sugar", "candy", "Lots of added sugar today?", null],
    ["lateTraining", "gym", "Hard training after 8 pm?", "Heart rate stays up longer afterwards."],
    ["stress", "frown", "Stressful day?", null],
    ["daylight", "sun", "20+ minutes of daylight outside?", "Daylight makes you tired in the evening."]
  ];
  const STRETCHES = [
    ["Cat-cow", "On all fours, slowly round and arch your back.", 40],
    ["Hip flexor left", "Deep lunge, right knee on the floor, push the hips forward.", 40],
    ["Hip flexor right", "Switch sides.", 40],
    ["Chest in a doorframe", "Forearm on the frame, gently turn your upper body away. 25 s per side.", 50],
    ["Hamstrings", "Standing, bend forward with a straight back, knees slightly bent.", 40],
    ["Child's pose", "Sit on your heels, arms far forward, breathe calmly into your back.", 40]
  ];

  // ---- storage per flow: morning answers live in the day's check-in, night answers in coach.night.<day>
  let F = null; // { kind, d, items, i, single, timer }
  const store = () => F.kind === "morning" ? (checkin(F.d) || { sick: "no" }) : (nightOf(F.d) || {});
  function put(patch) {
    const cur = store(), next = Object.assign({}, cur, patch);
    localStorage.setItem(F.kind === "morning" ? LS.check(F.d) : nightKey(F.d), JSON.stringify(next));
    return next;
  }
  function answer(id, patch) { const o = store(); const skip = Object.assign({}, o.skip); delete skip[id]; put(Object.assign({ skip }, patch)); }
  function skipItem(id) { const o = store(); put({ skip: Object.assign({}, o.skip, { [id]: true }) }); }
  function stopTimer() { if (F && F.timer) { clearInterval(F.timer); F.timer = null; } }

  function morningItems(d) {
    const its = [{ id: "intro", kind: "intro" },
      { id: "weigh", kind: "weigh", t: "Weigh in", ic: "scale" },
      { id: "breath", kind: "breath", t: "Calm breathing", ic: "breath", pat: [4, 2, 6], secs: 120 },
      { id: "stretch", kind: "stretch", t: "Stretch", ic: "stretch" },
      { id: "teeth", kind: "timer", t: "Brush teeth", ic: "tooth", secs: 120, sub: "2 minutes. Start the timer when you begin." },
      { id: "sleepFeel", kind: "pick", t: "How did you sleep?", ic: "moon", key: "sleepFeel", opts: SLEEPFEEL.map((x, i) => [i + 1, x]) },
      { id: "feel", kind: "pick", t: "How do you feel, from 1 to 10?", ic: "gym", key: "feel", grid: true, opts: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((x) => [x, String(x)]) },
      { id: "sore", kind: "pick", t: "Heavy legs on the stairs?", ic: "leg", key: "sore", opts: [[false, "No"], [true, "Yes"]] },
      { id: "sick", kind: "pick", t: "Sick?", ic: "temp", key: "sick", opts: [["no", "No, healthy"], ["above", "Above the neck (runny nose, throat)"], ["below", "Fever or chest"]] },
      { id: "device", kind: "tri", t: "Used your phone in bed?", ic: "phone", key: "device", sub: "Screens and stimulation delay falling asleep." }];
    if (!nightOf(addDays(d, -1))) for (const [k, ic, t, sub] of EVENING) its.push({ id: k, kind: "tri", t: "Yesterday: " + t.replace(" today?", "?").replace("today", "yesterday"), ic, key: k, sub });
    its.push({ id: "effect", kind: "effect", t: "What your night means", fixed: true }, { id: "plan", kind: "plan", t: "Your session today", fixed: true });
    return its;
  }
  function nightItems() {
    return [{ id: "intro", kind: "nintro" },
      { id: "mood", kind: "pick", t: "How was your day?", ic: "smile", key: "mood", opts: MOOD.map((x, i) => [i + 1, x]) },
      ...EVENING.map(([k, ic, t, sub]) => ({ id: k, kind: "tri", t, ic, key: k, sub })),
      { id: "water", kind: "water", t: "How much water today?", ic: "drop" },
      { id: "tomorrow", kind: "tomorrow", t: "Prepare for tomorrow", ic: "bag" },
      { id: "room", kind: "tip", t: "Cool, dark room", ic: "temp", sub: "16–19 °C is best for sleep. Open the window for 5 minutes, close the blinds, cover small lights." },
      { id: "lights", kind: "tip", t: "Dim the lights", ic: "bulb", sub: "Only warm, dim light in the last hour. iPhone: Control Centre, long-press brightness, Night Shift on." },
      { id: "brain", kind: "note", t: "Clear your head", ic: "note", sub: "Jot down what is on tomorrow. A to-do list before bed is shown to help you fall asleep faster." },
      { id: "breath", kind: "breath", t: "Wind down: 4-7-8 breathing", ic: "breath", pat: [4, 7, 8], secs: 114, sub: "4 s in through the nose, hold 7 s, 8 s slowly out. 6 rounds." },
      { id: "phone", kind: "tip", t: "Put the phone away", ic: "phoneoff", sub: "Charger out of reach of the bed. The alarm still rings." },
      { id: "sleep", kind: "sleep", t: "Go to sleep", fixed: true }];
  }
  function openItems(kind, d) {
    const o = kind === "morning" ? (checkin(d) || {}) : (nightOf(d) || {});
    const its = kind === "morning" ? morningItems(d) : nightItems();
    return its.filter((x) => o.skip && o.skip[x.id]);
  }

  function openFlow(kind, opts) {
    opts = opts || {};
    const d = kind === "morning" ? (opts.d || ymd(new Date())) : today();
    F = { kind, d, items: kind === "morning" ? morningItems(d) : nightItems(), i: 0, single: !!opts.single, timer: null, must: !!opts.must };
    if (opts.at) { const k = F.items.findIndex((x) => x.id === opts.at); if (k >= 0) F.i = k; }
    else if (kind === "morning" && opts.must) { const o = store(); const k = F.items.findIndex((x) => x.id === (o.morning && o.morning.at_item)); if (k > 0) F.i = k; }
    moShow(kind === "night");
    draw();
  }
  // the morning screen wipes in diagonally, the night screen grows as a dark circle from the button you tapped
  function moShow(night) {
    const m = $("morning"), was = !m.classList.contains("hidden") && !m.classList.contains("leaving");
    clearTimeout(m._t); m.classList.remove("leaving");
    m.style.setProperty("--wx", window.FX.last.x + "px"); m.style.setProperty("--wy", window.FX.last.y + "px");
    if (!was) { m.classList.remove("enter"); void m.offsetWidth; m.classList.add("enter"); }
    m.classList.remove("hidden"); m.classList.toggle("night", night); document.body.classList.add("mo-lock");
  }
  function closeFlow() {
    stopTimer(); F = null;
    const m = $("morning");
    if (window.FX.ok() && !m.classList.contains("hidden")) { m.classList.add("leaving"); clearTimeout(m._t); m._t = setTimeout(() => { m.classList.add("hidden"); m.classList.remove("leaving", "night", "enter"); }, 420); }
    else { m.classList.add("hidden"); m.classList.remove("night", "enter"); }
    document.body.classList.remove("mo-lock"); renderAll();
  }
  function next() {
    stopTimer();
    if (F.single) { closeFlow(); return; }
    F.i = Math.min(F.i + 1, F.items.length - 1);
    if (F.kind === "morning") { const o = store(); put({ morning: Object.assign({}, o.morning, { at_item: F.items[F.i].id }) }); }
    draw(); $("morning").scrollTop = 0;
  }
  function back() { stopTimer(); if (F.i > 0) { F.i--; draw(); } }
  const btn = (text, cls, fn, dis) => { const b = el("button", { type: "button", class: cls || "primary", text }); if (dis) b.disabled = true; b.addEventListener("click", fn); return b; };
  const moBtn = btn;
  const mmss2 = (s) => { s = Math.ceil(s); return Math.floor(s / 60) + ":" + pad(s % 60); };
  function countdown(secs, label, onEnd, onTick) {
    const t = el("div", { class: "mo-time", text: mmss2(secs) }), wrap = el("div", { class: "mo-timer" }, t, el("div", { class: "mo-tl muted", text: label || "" }));
    let left = secs;
    const go = () => {
      if (F.timer) return;
      const end = Date.now() + left * 1000;
      F.timer = setInterval(() => { left = Math.max(0, (end - Date.now()) / 1000); window.FX.odo(t, mmss2(left)); if (onTick) onTick(secs - left); if (left <= 0) { stopTimer(); if (onEnd) onEnd(); } }, 200);
    };
    return { node: wrap, go };
  }

  function topBar() {
    const box = clear($("mo-prog"));
    const real = F.items.filter((x) => x.kind !== "intro" && x.kind !== "nintro");
    const o = store();
    if (!F.single) real.forEach((x) => { const k = F.items.indexOf(x); box.append(el("span", { class: "mo-dot" + (k < F.i ? (o.skip && o.skip[x.id] ? " skip" : " isdone") : k === F.i ? " now" : "") })); });
    else box.append(el("span", { class: "mo-single", text: F.kind === "morning" ? "Open from this morning" : "Good-night routine" }));
    const canClose = F.single || F.kind === "night" || !F.must;
    const x = el("button", { type: "button", class: "mo-x" + (canClose ? "" : " hidden"), "aria-label": "Close", text: "✕" });
    x.addEventListener("click", closeFlow); box.append(x);
  }
  // footer for a skippable screen: Back · Skip (do later)
  function foot(it, body) {
    if (it.fixed) return;
    const row = el("div", { class: "mo-foot" });
    if (F.i > 1 && !F.single) row.append(btn("Back", "sheet-btn ghost", back));
    row.append(btn("Skip, do it later", "sheet-btn ghost", () => { skipItem(it.id); next(); }));
    body.append(row);
  }
  function qHead(it, sub) { return el("div", { class: "mo-qh" }, it.ic ? el("div", { class: "mo-qi" }, icon(it.ic)) : null, el("h2", { text: it.t }), sub || it.sub ? el("p", { class: "muted", text: sub || it.sub }) : null); }
  function breathing(body, it, onDone) {
    const [a, h, b] = it.pat, cyc = a + h + b;
    const orb = el("div", { class: "mo-breath" }, el("div", { class: "mo-orb" }), el("div", { class: "mo-ph", text: "Ready" }));
    orb.firstChild.style.animationDuration = cyc + "s";
    orb.firstChild.style.setProperty("--in", Math.round(a / cyc * 100) + "%"); orb.firstChild.style.setProperty("--hold", Math.round((a + h) / cyc * 100) + "%");
    orb.firstChild.classList.add(h >= 6 ? "p478" : "p426");
    const done = btn("Done", "primary", onDone, true);
    const cd = countdown(it.secs, "", () => { orb.classList.remove("run"); orb.lastChild.textContent = "Done"; done.disabled = false; },
      (t) => { const p = t % cyc; orb.lastChild.textContent = p < a ? "Breathe in" : p < a + h ? "Hold" : "Breathe out"; });
    const st = btn("Start", "sheet-btn", () => { orb.classList.add("run"); cd.go(); st.remove(); done.disabled = false; done.textContent = "Done (early)"; });
    body.append(orb, cd.node, st, done);
  }

  function draw() {
    topBar();
    const body = clear($("mo-body")), it = F.items[F.i], o = store(), d = F.d;
    // a new step slides in from the side it comes from; answering on the same step does not
    if (F.at !== F.i) { body.classList.remove("mo-step", "mo-back"); void body.offsetWidth; body.classList.add("mo-step"); if (F.at != null && F.i < F.at) body.classList.add("mo-back"); F.at = F.i; }
    const k = it.kind;
    if (k === "intro") {
      body.append(el("div", { class: "mo-hello" }, el("div", { class: "mo-sun" }, icon("sun")), el("h1", { text: `${greeting()}, Max` }),
        el("p", { class: "muted", text: "One step at a time. Skip anything and do it later." })));
      const ul = el("ol", { class: "mo-list" });
      [["scale", "Weigh in"], ["breath", "Breathe, 2 min"], ["stretch", "Stretch, 4 min"], ["tooth", "Brush teeth"], ["note", "A few questions about the night"], ["ok", "Accept your session"]]
        .forEach(([ic, t]) => ul.append(el("li", null, el("span", { class: "mo-ic" }, icon(ic)), el("b", { text: t }))));
      body.append(ul, btn("Start", "primary", next));
      return;
    }
    if (k === "nintro") {
      const wake = new Date(Date.now() + sleepMins() * 60000);
      body.append(el("div", { class: "mo-hello" }, el("div", { class: "mo-sun" }, icon("moon")), el("h1", { text: "Good night, Max" }),
        el("p", { class: "muted", text: `A few questions, then wind down. Alarm at ${wake.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}.` })));
      const ul = el("ol", { class: "mo-list" });
      [["smile", "How was your day, what happened"], ["bag", "Prepare for tomorrow"], ["temp", "Room, light, clear your head"], ["breath", "2 min 4-7-8 breathing"], ["bed", "Go to sleep: focus and alarm"]]
        .forEach(([ic, t]) => ul.append(el("li", null, el("span", { class: "mo-ic" }, icon(ic)), el("b", { text: t }))));
      body.append(ul, btn("Start", "primary", next), btn("Go to sleep now", "sheet-btn ghost", () => { F.i = F.items.length - 1; draw(); }));
      return;
    }
    if (k === "weigh") {
      const last = (lastWith(d, "weight") || {}).v || (S.athlete && S.athlete.icu_weight) || "";
      body.append(qHead(it, "After getting up, before breakfast."));
      const inp = el("input", { type: "text", inputmode: "decimal", id: "mo-kg", placeholder: last ? String(last) : "79.0", autocomplete: "off" });
      if (o.weight) inp.value = String(o.weight);
      const err = el("p", { class: "error" });
      body.append(el("label", { class: "field mo-kg" }, document.createTextNode("Weight in kg"), inp), err,
        ...(last ? [el("p", { class: "muted small", text: `Last: ${last} kg` })] : []),
        btn("Save", "primary", () => {
          const v = parseFloat(inp.value.replace(",", "."));
          if (!(v >= 40 && v <= 160)) { err.textContent = "Please enter a weight between 40 and 160 kg."; return; }
          const kg = Math.round(v * 10) / 10;
          answer("weigh", { weight: kg, routine: Object.assign({}, o.routine, { weigh: true }) });
          S.wellness[d] = Object.assign({}, S.wellness[d], { weight: kg });
          api(`/wellness/${d}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ weight: kg }) }).catch(() => {});
          next();
        }));
      foot(it, body); return;
    }
    if (k === "breath") {
      body.append(qHead(it, it.sub || "4 s in, hold 2 s, 6 s out. Follow the circle."));
      breathing(body, it, () => { answer(it.id, { routine: Object.assign({}, store().routine, { [it.id]: true }) }); next(); });
      foot(it, body); return;
    }
    if (k === "timer") {
      body.append(qHead(it));
      const cd = countdown(it.secs, "");
      const st = btn("Start timer", "sheet-btn", () => { cd.go(); st.remove(); });
      body.append(el("div", { class: "mo-card" }, el("p", { class: "mo-big mo-bigic" }, icon(it.ic)), cd.node), st,
        btn("Done", "primary", () => { answer(it.id, { routine: Object.assign({}, store().routine, { [it.id]: true }) }); next(); }));
      foot(it, body); return;
    }
    if (k === "stretch") {
      let i = 0;
      body.append(qHead(it, "6 exercises. The timer moves on automatically."));
      const card = el("div", { class: "mo-card" }), list = el("ol", { class: "mo-list sm" });
      const done = btn("Done", "primary", () => { answer("stretch", { routine: Object.assign({}, store().routine, { stretch: true }) }); next(); });
      STRETCHES.forEach((x) => list.append(el("li", null, el("div", null, el("b", { text: x[0] }), el("small", { text: x[2] + " s" })))));
      const show = (auto) => {
        stopTimer(); clear(card);
        [...list.children].forEach((li, n) => { li.className = n < i ? "isdone" : n === i ? "now" : ""; });
        if (i >= STRETCHES.length) { card.append(el("p", { class: "mo-big", text: "Done" })); return; }
        const x = STRETCHES[i];
        const cd = countdown(x[2], `${i + 1} of ${STRETCHES.length}`, () => { i++; show(true); });
        card.append(el("p", { class: "mo-big", text: x[0] }), el("p", { class: "muted", text: x[1] }), cd.node);
        if (auto) cd.go(); else card.append(btn("Start", "sheet-btn", (e) => { e.target.remove(); cd.go(); }));
      };
      show(false);
      body.append(card, done, list);
      foot(it, body); return;
    }
    if (k === "pick" || k === "tri") {
      body.append(qHead(it));
      const opts = k === "tri" ? TRI : it.opts;
      const cur = k === "tri" ? ((F.kind === "morning" ? (o.journal || {}) : (o.journal || {}))[it.key]) : o[it.key];
      const box = el("div", { class: "mo-opts" + (it.grid ? " grid" : "") });
      for (const [v, label] of opts) {
        const b = el("button", { type: "button", class: "mo-opt" + (cur === v ? " on" : "") + (k === "tri" ? " t-" + v : ""), text: (k === "tri" ? { no: "✕  ", na: "–  ", yes: "✓  " }[v] : "") + label });
        b.addEventListener("click", () => {
          [...box.children].forEach((x) => x.classList.toggle("on", x === b));
          if (k === "tri") answer(it.id, { journal: Object.assign({}, store().journal, { [it.key]: v }) });
          else answer(it.id, { [it.key]: v, at: F.kind === "morning" ? Date.now() : store().at });
          setTimeout(next, 220);
        });
        box.append(b);
      }
      body.append(box);
      foot(it, body); return;
    }
    if (k === "water") {
      body.append(qHead(it));
      const J = Object.assign({}, o.journal);
      let v = J.water != null ? J.water : 2;
      const val = el("div", { class: "mo-water", text: String(v) + " l" });
      const ch = (dx) => { v = Math.max(0, Math.min(8, Math.round((v + dx) * 2) / 2)); val.textContent = String(v) + " l"; };
      body.append(el("div", { class: "step big" }, btn("−", "stepb", () => ch(-0.5)), val, btn("+", "stepb", () => ch(0.5))),
        btn("Save", "primary", () => { answer("water", { journal: Object.assign({}, store().journal, { water: v }) }); next(); }));
      foot(it, body); return;
    }
    if (k === "tip") {
      body.append(qHead(it), btn("Done", "primary", () => { answer(it.id, { routine: Object.assign({}, store().routine, { [it.id]: true }) }); next(); }));
      foot(it, body); return;
    }
    if (k === "note") {
      body.append(qHead(it));
      const ta = el("textarea", { class: "mo-note", rows: "4", placeholder: "Tomorrow: …", maxlength: "500" });
      ta.value = o.note || "";
      body.append(ta, btn("Save", "primary", () => { answer(it.id, { note: ta.value.slice(0, 500), routine: Object.assign({}, store().routine, { [it.id]: true }) }); next(); }));
      foot(it, body); return;
    }
    if (k === "tomorrow") {
      body.append(qHead(it, "Lay out clothes, bottles and food for tomorrow."));
      const t = addDays(d, 1);
      let s = null; try { s = planned(t); } catch (e) { s = null; }
      if (s) body.append(el("div", { class: "mo-sess new" }, el("small", { text: "Tomorrow · " + fmtDate(t, { weekday: "long" }) }), el("b", { text: s.title }), s.mins ? el("span", { class: "muted", text: hm(s.mins) }) : null),
        el("p", { class: "muted small", text: hasBike(s) ? "Bike: lay out 2 full bottles, gel or bar, fan, HR strap." : s.kind === "gym" || s.kind === "ride+gym" ? "Gym: pack bag, shoes, shaker." : "Rest day: just sleep in." }));
      body.append(btn("Done", "primary", () => { answer("tomorrow", { routine: Object.assign({}, store().routine, { tomorrow: true }) }); next(); }));
      if (s && s.kind !== "rest") body.append(btn("Change tomorrow's training", "sheet-btn ghost", () => openSwap(t, () => F && draw())));
      foot(it, body); return;
    }
    if (k === "sleep") {
      body.append(el("div", { class: "mo-hello" }, el("div", { class: "mo-sun" }, icon("bed")), el("h1", { text: "Go to sleep" })));
      let mins = sleepMins();
      const wakeT = el("div", { class: "mo-wake" });
      const upd = () => { const w = new Date(Date.now() + mins * 60000); wakeT.textContent = "Alarm " + w.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }); };
      const seg = el("div", { class: "seg" });
      for (const m of [420, 450, 480, 510, 540]) {
        const b = el("button", { type: "button", class: m === mins ? "on" : "", text: String(m / 60) + " h" });
        b.addEventListener("click", () => { mins = m; [...seg.children].forEach((x) => x.classList.toggle("on", x === b)); upd(); });
        seg.append(b);
      }
      upd();
      const sc = localStorage.getItem("coach.shortcut") === "1";
      const scT = el("button", { type: "button", class: "toggle" + (sc ? " on" : ""), text: "Run shortcut: sleep focus and alarm" });
      scT.addEventListener("click", () => { const on = localStorage.getItem("coach.shortcut") !== "1"; localStorage.setItem("coach.shortcut", on ? "1" : "0"); scT.classList.toggle("on", on); });
      const open = openItems("night", d).filter((x) => x.kind !== "sleep");
      body.append(el("p", { class: "muted", text: "Tapping ends your day. The app stays locked until shortly before your alarm, then the morning routine starts." }), wakeT, seg, el("div", { class: "mo-q" }, scT),
        el("p", { class: "muted small", text: "The shortcut \"Coach Schlafen\" has to be set up once (steps in the chat)." }),
        ...(open.length ? [el("p", { class: "muted small", text: "Skipped: " + open.map((x) => x.t).join(", ") })] : []),
        btn("Go to sleep", "primary big-night", () => {
          localStorage.setItem("coach.sleepMins", String(mins));
          put({ at: Date.now(), bed: Date.now(), sleepMins: mins });
          setDayState({ lastNight: { d, at: Date.now(), mins } });
          pushNight(d);
          window.FX.wipe("#05041A").then((w) => { showBedLock(); window.FX.unwipe(w); });
          if (localStorage.getItem("coach.shortcut") === "1") location.href = "shortcuts://run-shortcut?name=" + encodeURIComponent("Coach Schlafen") + "&input=text&text=" + mins;
        }));
      return;
    }
    if (k === "effect") return drawEffect(body, d, o);
    if (k === "plan") return drawPlan(body, d);
  }
  function sleepMins() { const v = parseInt(localStorage.getItem("coach.sleepMins") || "480", 10); return v >= 360 && v <= 600 ? v : 480; }

  function drawEffect(body, d, c) {
    body.append(el("div", { class: "mo-h" }, el("h2", { text: "What your night means today" }), el("p", { class: "muted", text: "Measurements against your normal range, plus how you feel." })));
    if (!S.loaded) { body.append(el("p", { class: "muted", text: "Loading your data from intervals.icu…" })); return; }
    const w = S.wellness[d] || {};
    const rows = el("div", { class: "mo-eff" });
    const row = (label, val, verdict, tone) => rows.append(el("div", { class: "eff " + (tone || "") }, el("span", { text: label }), el("b", { text: val }), el("small", { text: verdict })));
    const sl = sleepH(d);
    row("Sleep", sl != null ? hm(sl * 60) : "–", sl == null ? "no data yet" : sl < P.rules.sleepMinH ? "too short" : sl < 7.5 ? "a bit short" : "good", sl == null ? "" : sl < P.rules.sleepMinH ? "bad" : sl < 7.5 ? "mid" : "good");
    const n = nightOf(addDays(d, -1));
    if (n && n.bed) { const bt = new Date(n.bed); row("To bed", bt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }), bt.getHours() >= 1 && bt.getHours() < 12 ? "late" : "", bt.getHours() >= 1 && bt.getHours() < 12 ? "mid" : "good"); }
    const sc = sleepScoreOf(w);
    if (sc != null) row("Sleep score", String(Math.round(sc)), sc < 60 ? "low" : sc < 75 ? "medium" : "good", sc < 60 ? "bad" : sc < 75 ? "mid" : "good");
    const hn = hrvNorm(d), hrv = num(w.hrv);
    if (hrv != null) { const lo = hn && hrv < hn.lo, hi = hn && hrv > hn.hi; row("HRV", Math.round(hrv) + " ms", hn ? (lo ? `below normal (${Math.round(hn.med)})` : hi ? `above normal (${Math.round(hn.med)})` : `normal (${Math.round(hn.med)})`) : "", lo ? "bad" : "good"); }
    if (w.restingHR != null) { const b = baselineRhr(d), up = w.restingHR - b; row("Resting HR", w.restingHR + " bpm", up >= P.rules.rhrWatch ? `+${Math.round(up)} above normal` : "normal", up >= P.rules.rhrAbove ? "bad" : up >= P.rules.rhrWatch ? "mid" : "good"); }
    if (c.sleepFeel != null) row("How you feel", SLEEPFEEL[c.sleepFeel - 1], c.sleepFeel <= 2 ? "counts as a signal" : "fine", c.sleepFeel <= 2 ? "bad" : c.sleepFeel === 3 ? "mid" : "good");
    body.append(rows);
    const a = assess(d);
    const J = Object.assign({}, n && n.journal, c.journal);
    const hints = [];
    if (J.device === "yes") hints.push("Phone in bed: screens and stimulation delay falling asleep.");
    if (J.lateMeal === "yes") hints.push("Late meal: often raises your heart rate at night.");
    if (J.alcohol === "yes") hints.push("Alcohol: usually lowers HRV and deep sleep clearly.");
    if (J.lateCaffeine === "yes") hints.push("Caffeine after 3 pm: works into the night.");
    if (J.lateTraining === "yes") hints.push("Late hard training: heart rate stays up longer.");
    if (J.stress === "yes") hints.push("Stressful day: often restless sleep and lower HRV.");
    const verdict = a.signals ? `${a.signals} recovery signal${a.signals > 1 ? "s" : ""}` : "No warning signals";
    body.append(el("div", { class: "mo-card " + (a.signals ? "warn" : "ok") }, ...[el("p", { class: "mo-big", text: verdict }),
      a.reasons.length ? el("ul", { class: "lines" }, ...a.reasons.map((x) => el("li", { text: x }))) : el("p", { class: "muted", text: "Your night fits your plan." }),
      hints.length ? el("p", { class: "mo-sec", text: "Possible reasons from yesterday" }) : null,
      hints.length ? el("ul", { class: "lines" }, ...hints.map((x) => el("li", { text: x }))) : null,
      a.info.length ? el("p", { class: "muted small", text: a.info.join(" ") }) : null].filter(Boolean)));
    const y = addDays(d, -1), yw = S.wellness[y] || {}, ya = actsOn(y);
    const mins = (f) => ya.filter(f).reduce((x, q) => x + (q.moving_time || q.elapsed_time || 0) / 60, 0);
    const goals = [["shoe", "10,000+ steps", yw.steps || 0, 10000, (v) => Math.round(v).toLocaleString("en-GB")],
      ["bike", "30+ min bike", mins((q) => /Ride/.test(q.type || "")), 30, (v) => Math.round(v) + " min"],
      ["gym", "20+ min strength", mins((q) => /Weight|Strength/.test(q.type || "")), 20, (v) => Math.round(v) + " min"]];
    const gb = el("div", { class: "mo-goals" });
    for (const [ic, t, v, goal, f] of goals) gb.append(el("div", { class: "hab" + (v >= goal ? " hit" : "") }, el("span", { class: "mo-ic" }, icon(ic)), el("span", { class: "hab-t", text: t }), el("b", { text: f(v) + (v >= goal ? " ✓" : "") })));
    body.append(el("p", { class: "mo-sec", text: "Yesterday, automatically" }), gb, btn("On to the plan", "primary", next));
  }

  function drawPlan(body, d) {
    body.append(el("div", { class: "mo-h" }, el("h2", { text: "Your session today" })));
    if (!S.loaded) { body.append(el("p", { class: "muted", text: "Loading your data…" })); return; }
    const res = decide(d);
    const finish = (choice) => {
      put({ choice, morning: { done: true, at: Date.now() } });
      setDayState({ lastMorning: { d, at: Date.now() } });
      pushCheckin(d);
      const open = openItems("morning", d);
      closeFlow();
      showToast(open.length ? `Check-in saved. ${open.length} ${open.length > 1 ? "items" : "item"} open, catch up under "Routines".` : "Check-in saved", null, "ok");
      if (!open.length) window.FX.confetti();
    };
    const sCard = (lab, x, cls) => el("div", { class: "mo-sess " + (cls || "") }, ...[el("small", { text: lab }), el("b", { text: x.title }), x.mins ? el("span", { class: "muted", text: hm(x.mins) }) : null].filter(Boolean));
    if (res.suggested) {
      body.append(el("p", { class: "muted", text: res.a.level === "stop" ? "No training with fever or chest symptoms. This can't be overridden." : "Because of your night I suggest a change. You decide." }),
        sCard("Planned", res.plan, "old"), sCard("Suggested", res.sug, "new"),
        btn(res.a.level === "stop" ? "Understood" : "Accept suggestion", "primary", () => finish("accept")));
      if (res.a.level !== "stop") body.append(btn("Keep plan: " + res.plan.title, "sheet-btn", () => finish("keep")));
    } else {
      body.append(el("p", { class: "muted", text: res.plan.kind === "rest" ? "Today is a rest day." : res.a.signals ? `${res.a.signals} recovery signal${res.a.signals > 1 ? "s" : ""}, but no hard session is planned today. It stays as is; listen to your body.` : "Your numbers look good. The session stays as is." }),
        sCard("Today", res.s, "new"), btn("Accept", "primary", () => finish("accept")));
    }
    body.append(btn("Change training", "sheet-btn ghost", () => openSwap(d, () => { if (F) draw(); })));
    if (res.s.swapped) body.append(btn("Undo my change", "sheet-btn ghost", () => { setSwap(d, null); draw(); }));
  }

  function pushNight(d) {
    const n = nightOf(d) || {}, J = n.journal || {}, parts = [];
    if (n.mood) parts.push(`day ${n.mood}/5`);
    const yes = EVENING.filter(([k]) => J[k] === "yes").map(([, , t]) => t.replace("?", ""));
    if (yes.length) parts.push(yes.join(", "));
    if (J.water != null) parts.push(`water ${J.water} l`);
    if (n.bed) parts.push("bed " + new Date(n.bed).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }));
    putComments(d, null, "Evening: " + (parts.join(", ") || "ok"));
  }
  // morning and evening share the day's wellness comment in intervals: keep both lines
  function putComments(d, morning, evening) {
    const k = "coach.comments." + d; let c = {}; try { c = JSON.parse(localStorage.getItem(k) || "{}"); } catch (e) { c = {}; }
    if (morning) c.m = morning; if (evening) c.e = evening;
    localStorage.setItem(k, JSON.stringify(c));
    const text = [c.m, c.e].filter(Boolean).join("\n");
    api(`/wellness/${d}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ comments: text }) }).catch(() => {});
  }

  // Today card: open morning items and the good-night button
  // All routines in one widget: morning, check-in, habits and good night, each as a ring with a number.
  function routineRing(pct, ic, done) {
    const r = 19, c = 2 * Math.PI * r, t = document.createElement("template");
    t.innerHTML = `<svg class="rt-ring" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="${r}" class="rt-tr"/><circle cx="24" cy="24" r="${r}" class="rt-fg${done ? " ok" : ""}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - Math.max(0, Math.min(1, pct)))).toFixed(1)}"/></svg>`;
    return el("span", { class: "rt-r" }, t.content.firstChild, el("span", { class: "rt-ic" }, icon(ic)));
  }
  function renderRoutineCard() {
    const box = $("routine-card"); if (!box) return;
    clear(box);
    const d = today(), h = new Date().getHours();
    // morning: steps done so far (skipped ones stay open)
    const c = checkin(d) || {}, mSteps = morningItems(d).filter((x) => x.t && !x.fixed);
    const mSkip = Object.keys(c.skip || {}).filter((k) => mSteps.some((x) => x.id === k)).length;
    const at = mSteps.findIndex((x) => x.id === (c.morning && c.morning.at_item));
    const mDone = moDone(d) ? mSteps.length - mSkip : Math.max(0, at);
    // habits: last night's evening answers (asked at night, or this morning if the night routine was skipped)
    const J = Object.assign({}, (nightOf(addDays(d, -1)) || {}).journal, c.journal);
    const hAns = EVENING.filter(([k]) => J[k] === "yes" || J[k] === "no"), hGood = hAns.filter(([k]) => (k === "daylight") === (J[k] === "yes")).length;
    // good night: steps answered tonight
    const nd = nightOf(d) || {}, nSteps = nightItems().filter((x) => x.t && !x.fixed);
    const nSkip = Object.keys(nd.skip || {}).filter((k) => nSteps.some((x) => x.id === k)).length;
    const nAns = nSteps.filter((x) => x.key ? (nd[x.key] != null || (nd.journal || {})[x.key] != null) : x.id === "water" ? (nd.journal || {}).water != null : false).length;
    const nDone = nd.bed ? nSteps.length - nSkip : nAns;
    const tiles = [
      ["sun", "Morning", `${mDone}/${mSteps.length}`, mDone / mSteps.length, moDone(d) && !mSkip, () => openFlow("morning", { d, single: false })],
      ["gym", "Check-in", c.feel != null ? c.feel + "/10" : "–", c.feel != null ? 1 : 0, c.feel != null, openCheckin],
      ["leaf", "Habits", hAns.length ? `${hGood}/${EVENING.length}` : "–", hGood / EVENING.length, hAns.length && hGood === EVENING.length, () => openFlow("night")],
      ["moon", "Night", `${nDone}/${nSteps.length}`, nDone / nSteps.length, !!nd.bed, () => openFlow("night")]
    ];
    const all = tiles.filter((x) => x[4]).length;
    box.append(el("div", { class: "rt-h" }, el("h3", { text: "Routines" }), el("span", { class: "rt-n", text: `${all} of ${tiles.length} done` })));
    const grid = el("div", { class: "rt-grid" });
    for (const [ic, k, v, pct, done, fn] of tiles) {
      const b = el("button", { type: "button", class: "rt-t", "aria-label": `${k}: ${v}` }, routineRing(pct, ic, done), el("b", { text: v }), el("span", { text: k }));
      b.addEventListener("click", fn); grid.append(b);
    }
    box.append(grid);
    const open = moDone(d) ? openItems("morning", d) : [];
    if (open.length) { const row = el("div", { class: "rc-open" }); for (const it of open) row.append(btn(it.t, "rc-chip", () => openFlow("morning", { d, at: it.id, single: true }))); box.append(row); }
    if (!nd.bed && (h >= 18 || h < 4)) box.append(btn("Start good-night routine", "primary", () => openFlow("night")));
  }

  // After "Go to sleep" the app stays locked until an hour before the alarm (at least 3 h), so you put the phone away.
  function bedLock() {
    const st = dayState(), m = st.lastMorning, n = st.lastNight;
    if (!n || (m && m.at > n.at) || n.open) return null;
    const until = n.at + Math.max(3 * 3600e3, ((n.mins || sleepMins()) - 60) * 60000);
    return Date.now() < until ? until : null;
  }
  function showBedLock() {
    const until = bedLock(); if (!until) return;
    stopTimer();
    F = { kind: "lock", d: today(), items: [{ id: "lock", kind: "lock" }], i: 0, single: true, timer: null };
    moShow(true);
    clear($("mo-prog"));
    const n = dayState().lastNight, hhmm = (t) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    const alarm = n.at + (n.mins || sleepMins()) * 60000;
    const hold = el("button", { type: "button", class: "sheet-btn ghost mo-hold", text: "Hold 3 s to open anyway" });
    let ht = null;
    const cancel = () => { clearTimeout(ht); ht = null; hold.classList.remove("holding"); };
    hold.addEventListener("pointerdown", (e) => {
      e.preventDefault(); hold.classList.add("holding");
      ht = setTimeout(() => { cancel(); const st = dayState(); setDayState({ lastNight: Object.assign({}, st.lastNight, { open: Date.now() }) }); closeFlow(); }, 3000);
    });
    for (const ev of ["pointerup", "pointerleave", "pointercancel"]) hold.addEventListener(ev, cancel);
    hold.addEventListener("contextmenu", (e) => e.preventDefault());
    clear($("mo-body")).append(el("div", { class: "mo-hello mo-bed" }, el("div", { class: "mo-sun" }, icon("moon")), el("h1", { text: "Good night, Max" }),
      el("p", { class: "muted", text: "Your day is over. Put the phone away and sleep." }),
      el("div", { class: "mo-wake", text: "Alarm " + hhmm(alarm) }),
      el("p", { class: "muted small", text: "Coach opens again at " + hhmm(until) + "." })), hold);
    F.timer = setInterval(() => { if (!bedLock()) { closeFlow(); gateMorning(); } }, 30000);
  }

  function gateMorning() {
    if (!localStorage.getItem(LS.key)) return;
    if (F && F.kind === "lock") { if (bedLock()) return; closeFlow(); }
    if (!F && bedLock()) { showBedLock(); return; }
    if (F) { if (F.kind === "morning" && (F.items[F.i].kind === "effect" || F.items[F.i].kind === "plan")) draw(); return; }
    if (morningDue()) openFlow("morning", { must: true });
  }
  function openCheckin() { closeSheets(); openFlow("morning", { d: today(), at: "sleepFeel", single: false, must: false }); }

  function pushCheckin(d) {
    const c = checkin(d) || {}, parts = [];
    if (c.sleepFeel != null) parts.push(`sleep ${c.sleepFeel}/5`);
    if (c.feel != null) parts.push(`feel ${c.feel}/10`);
    if (c.sore) parts.push("Beine schwer");
    if (c.sick && c.sick !== "no") parts.push(c.sick === "above" ? "sick above neck" : "fever/chest");
    const J = c.journal || {}, yes = [["device", "phone in bed"]].concat(EVENING.map(([k, , t]) => [k, t.replace("?", "")])).filter(([k]) => J[k] === "yes").map(([, t]) => t);
    if (yes.length) parts.push("last night: " + yes.join(", "));
    if (c.note) parts.push("note: " + c.note);
    putComments(d, "Check-in: " + (parts.join(", ") || "ok"), null);
  }

  // ------------------------------------------------------------ "Tag ändern": pick, preview, accept
  /** When a hard session is replaced, it moves to the next easy day of the same week, so the week keeps its key work. */
  /** Interval days and tests. A long Zone 2 ride counts as hard for the recovery check, but is fine next to a hard day. */
  const isKey = (s) => !!s && s.hard && !(s.kind === "ride" && s.mins >= 150 && !/[×x]\s*\d|test/i.test(s.title));
  function moveTarget(d, from) {
    const sun = addDays(mondayOf(d), 6);
    for (let e = from && from > d ? from : addDays(d, 1); e <= sun; e = addDays(e, 1)) {
      if (swapOf(e) || logOf(e) || actsOn(e).length || availOn(e)) continue;
      const s = planned(e);
      if (s.hard || s.kind === "test" || !(s.kind === "ride" || s.kind === "rest")) continue;
      const nx = addDays(e, 1), pv = addDays(e, -1);
      if (nx <= sun && (isKey(planned(nx)) || planned(nx).kind === "test")) continue;
      if (pv !== d && isKey(planned(pv))) continue;
      return e;
    }
    return null;
  }
  function applyChange(d, code) {
    setSwap(d, null);
    const orig = plannedRaw(d), n = swapSession(d, code), e = orig.hard && !(n && n.hard) ? moveTarget(d) : null;
    localStorage.setItem(LS.swap(d), JSON.stringify({ to: code, at: Date.now(), moved: e || undefined }));
    if (e) localStorage.setItem(LS.swap(e), JSON.stringify({ to: "day:" + d, at: Date.now(), auto: d }));
    const x = n && n.hard && !orig.hard ? easeNext(d) : null;
    if (x) { const o = swapOf(d); o.eased = x.day; localStorage.setItem(LS.swap(d), JSON.stringify(o)); }
    return { moved: e, eased: x };
  }
  /** The day after a new hard session: if it is hard too (and still open), what would happen to it. */
  function easeCheck(d) {
    const nx = addDays(d, 1);
    if (nx < today() || swapOf(nx) || logOf(nx) || actsOn(nx).length || availOn(nx)) return null;
    const s = planned(nx);
    // only interval days get eased; a long Zone 2 ride after a hard day is fine
    if (!isKey(s)) return null;
    return { day: nx, title: s.title, to: moveTarget(nx) };
  }
  /** Two hard days in a row: the second one becomes an easy hour, its key session moves to a free easy day if there is one. */
  function easeNext(d) {
    const x = easeCheck(d); if (!x) return null;
    localStorage.setItem(LS.swap(x.day), JSON.stringify({ to: "indoor60", at: Date.now(), easedBy: d, moved: x.to || undefined }));
    if (x.to) localStorage.setItem(LS.swap(x.to), JSON.stringify({ to: "day:" + x.day, at: Date.now(), auto: x.day }));
    return x;
  }

  // ------------------------------------------------------------ after the day: what you actually did
  // coach.log.<date> = { s: "done" | "skip" | "other", c: custom session, at, moved, eased }
  function logOf(d) { try { return JSON.parse(localStorage.getItem(LS.log(d)) || "null"); } catch (e) { return null; } }
  function setLog(d, v) {
    const prev = logOf(d);
    if (prev && prev.moved) { const m = swapOf(prev.moved); if (m && m.auto === d && m.log) localStorage.removeItem(LS.swap(prev.moved)); }
    if (prev && prev.eased) { const m = swapOf(prev.eased); if (m && m.easedBy === d) setSwap(prev.eased, null); }
    if (!v) { localStorage.removeItem(LS.log(d)); return {}; }
    const rec = { s: v.s, c: v.c || undefined, auto: v.auto || undefined, at: Date.now() }, out = {};
    const plan = planned(d);
    // a skipped key session moves to the next free easy day this week
    if (v.s === "skip" && plan.hard) {
      const e = moveTarget(d, today() > d ? today() : addDays(d, 1));
      if (e) { localStorage.setItem(LS.swap(e), JSON.stringify({ to: "day:" + d, at: Date.now(), auto: d, log: true })); rec.moved = e; out.moved = e; }
    }
    // something hard instead of an easy day: tomorrow's key session gets eased
    if (v.s === "other" && v.c && customSession(v.c).hard && !plan.hard) {
      localStorage.setItem(LS.log(d), JSON.stringify(rec));
      const x = easeNext(d); if (x) { rec.eased = x.day; out.eased = x; }
    }
    localStorage.setItem(LS.log(d), JSON.stringify(rec));
    return out;
  }
  /** Past days of this week with a planned session but nothing recorded and nothing logged count as a rest day:
   *  the session is struck out and the week adapts like a skip. A session that syncs later undoes it. */
  function autoSkip() {
    const t = today();
    for (let d = mondayOf(t); d < t; d = addDays(d, 1)) {
      const L = logOf(d);
      if (L && L.auto) { if (actsOn(d).length) setLog(d, null); continue; }
      if (L) continue;
      const s = planned(d);
      if (s.kind === "rest" || s.kind === "free") continue;
      if (doneState(d, s).state === "open") setLog(d, { s: "skip", auto: true });
    }
  }
  /** Endurance minutes you logged by hand on a day without a recorded activity. */
  function loggedMins(d, s) {
    const L = logOf(d); if (!L || L.s === "skip") return 0;
    const x = L.s === "other" ? loggedSession(d) : s;
    return x && x.mins && x.kind !== "gym" && x.kind !== "rest" ? x.mins : 0;
  }
  const loggedSession = (d) => { const L = logOf(d); return L && L.s === "other" && L.c ? customSession(L.c) : null; };
  const SWAP_GROUPS = [["Easier or shorter", ["indoor60", "indoor90", "run", "rest"]], ["Gym instead", ["gymA", "gymB", "gymC"]]];
  /** Build-your-own editor: type, duration, intensity (or gym day), note. Calls onChange(c) on every tap. */
  function customEditor(init, onChange) {
    const c = Object.assign({ t: "ride", m: 60, i: "z2", g: "A", sets: 3, n: "" }, init || {});
    const box = el("div", { class: "ce-box" });
    const chips = (opts, key, cls) => {
      const row = el("div", { class: "ce-chips " + (cls || "") });
      for (const [v, t] of opts) {
        const b = el("button", { type: "button", class: c[key] === v ? "on" : "", text: t, "aria-pressed": c[key] === v ? "true" : "false" });
        b.addEventListener("click", () => { c[key] = v; for (const x of row.children) { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b ? "true" : "false"); } sync(); });
        row.append(b);
      }
      return row;
    };
    const lab = (t) => el("p", { class: "ce-l", text: t });
    const typeRow = chips([["ride", "Indoor ride"], ["out", "Outdoor ride"], ["run", "Run"], ["gym", "Gym"], ["rest", "Rest"], ["other", "Other"]], "t", "ce-3");
    const minV = el("b", { class: "ce-min", text: hm(c.m) });
    const step = (dl) => { c.m = clampN(c.m + dl, 15, 480); minV.textContent = hm(c.m); for (const x of quick.children) x.classList.toggle("on", +x.dataset.m === c.m); sync(); };
    const minus = el("button", { type: "button", class: "ce-step", text: "−", "aria-label": "15 minutes less" }), plus = el("button", { type: "button", class: "ce-step", text: "+", "aria-label": "15 minutes more" });
    minus.addEventListener("click", () => step(-15)); plus.addEventListener("click", () => step(15));
    const quick = el("div", { class: "ce-chips ce-q" });
    for (const m of [45, 60, 90, 120, 180, 240]) { const b = el("button", { type: "button", class: c.m === m ? "on" : "", text: hm(m), "data-m": String(m) }); b.addEventListener("click", () => { c.m = m; minV.textContent = hm(m); for (const x of quick.children) x.classList.toggle("on", x === b); sync(); }); quick.append(b); }
    const durW = el("div", null, lab("Duration"), el("div", { class: "ce-dur" }, minus, minV, plus), quick);
    const intW = el("div", null, lab("Intensity"), chips(Object.keys(INT).map((k) => [k, INT[k].name]), "i", "ce-3"));
    const gymW = el("div", null, lab("Gym day"), chips([["A", "A · Push"], ["B", "B · Pull"], ["C", "C · Upper + core"]], "g", "ce-3"), lab("Sets"), chips([[3, "3 sets"], [2, "2 sets"]], "sets"));
    const note = el("input", { type: "text", class: "ce-note", maxlength: "80", placeholder: "Note (optional), e.g. group ride, hilly", value: c.n || "" });
    note.addEventListener("input", () => { c.n = note.value; sync(); });
    const noteW = el("div", null, lab("Note"), note);
    box.append(lab("Type"), typeRow, durW, intW, gymW, noteW);
    function sync() {
      const t = c.t;
      durW.classList.toggle("hidden", t === "rest" || t === "gym");
      intW.classList.toggle("hidden", !(t === "ride" || t === "out" || t === "run"));
      gymW.classList.toggle("hidden", t !== "gym");
      noteW.querySelector(".ce-l").textContent = t === "other" ? "What is it?" : "Note";
      const out = { t };
      if (t !== "rest" && t !== "gym") out.m = c.m;
      if (t === "ride" || t === "out" || t === "run") out.i = c.i;
      if (t === "gym") { out.g = c.g; out.sets = c.sets; }
      if ((c.n || "").trim()) out.n = c.n.trim();
      onChange(out);
    }
    box.sync = sync;
    return box;
  }
  /** A start value for the editor from a planned session, so small edits stay small. */
  function editorSeed(s) {
    const t = s.kind === "run" ? "run" : s.kind === "gym" ? "gym" : s.kind === "rest" || s.kind === "free" ? "rest" : "ride";
    const lv = /vo2|30\/30/i.test(s.title) ? "vo2" : /threshold|ftp/i.test(s.title) ? "thr" : /sweet|ss\b/i.test(s.title) ? "ss" : /tempo/i.test(s.title) ? "tempo" : /recovery/i.test(s.title) ? "rec" : "z2";
    return { t, m: s.mins ? Math.round(s.mins / 15) * 15 || 60 : 60, i: lv, g: s.gym || "A", sets: s.sets === 2 ? 2 : 3 };
  }
  const wday = (d) => fmtDate(d, { weekday: "long" });
  function openSwap(d, after) {
    const box = clear($("swap-body")), cur = swapOf(d), orig = plannedRaw(d);
    $("swap-title").textContent = "Change training · " + fmtDate(d, { weekday: "long", day: "numeric", month: "short" });
    let pickCode = null;
    const prev = el("div", { class: "mo-card hidden" });
    const ok = el("button", { type: "button", class: "primary", text: "Apply", disabled: "" });
    box.append(el("p", { class: "muted small first", text: "Planned: " + orig.title }));
    const all = [];
    const preview = (code) => {
      pickCode = code;
      const n = swapSession(d, code); if (!n) return;
      const e = orig.hard && !n.hard ? (cur && cur.moved ? cur.moved : moveTarget(d)) : null;
      const x = n.hard && !orig.hard ? easeCheck(d) : null;
      const y = addDays(d, -1), yHard = n.hard && (planned(y).hard || actsOn(y).some((a) => (a.icu_intensity || 0) >= 85 || (a.icu_training_load || 0) >= 120));
      const msgs = [];
      if (orig.hard && !n.hard) msgs.push(e ? `The plan adapts: "${orig.title}" moves to ${wday(e)}.` : `"${orig.title}" drops out this week, there is no free easy day left.`);
      if (x) msgs.push(`The plan adapts: ${wday(x.day)} was hard too, it becomes an easy hour.` + (x.to ? ` "${x.title}" moves to ${wday(x.to)}.` : ` "${x.title}" drops out this week.`));
      if (yHard) msgs.push("Yesterday was hard too. Two hard days in a row: keep it controlled and stop early if the watts feel wrong.");
      clear(prev).append(el("p", { class: "mo-big", text: n.title }), el("ul", { class: "lines" }, ...n.lines.slice(0, 3).map((l) => el("li", { text: l }))),
        ...msgs.map((t) => el("p", { class: "sw-move", text: t })));
      prev.classList.remove("hidden"); ok.disabled = false;
    };
    for (const [g, codes] of SWAP_GROUPS) {
      const opts = el("div", { class: "sw-opts" });
      for (const code of codes) {
        const o = SWAPS.find((x) => x[0] === code); if (!o) continue;
        const b = el("button", { type: "button", class: cur && cur.to === code ? "cur" : "", text: o[1] });
        all.push(b);
        b.addEventListener("click", () => { all.forEach((x) => x.classList.toggle("on", x === b)); preview(code); });
        opts.append(b);
      }
      box.append(el("p", { class: "sw-g", text: g }), opts);
    }
    ok.addEventListener("click", () => {
      if (!pickCode) return;
      const r = applyChange(d, pickCode); closeSwap();
      const bits = [];
      if (r.moved) bits.push(`${orig.title} is now on ${wday(r.moved)}.`);
      if (r.eased) bits.push(`${wday(r.eased.day)} is now easy.`);
      showToast("Changed. " + bits.join(" "), null, "ok");
      if (after) after(); renderAll();
    });
    box.append(prev, ok);
    if (cur) box.append(moBtn("As planned", "sheet-btn", () => { setSwap(d, null); closeSwap(); showToast("Back to the plan.", null, "ok"); if (after) after(); renderAll(); }));
    if (d === today()) box.append(moBtn("Already trained? Log what you did", "sheet-btn ghost", () => openLog(d, after)));
    window.FX.show($("swap-scrim")); window.FX.show($("swap-sheet"));
  }
  /** After the day (or later): what did you actually do? The rest of the week adapts to it. */
  function openLog(d, after) {
    const box = clear($("swap-body")), cur = logOf(d), plan = planned(d), acts = actsOn(d);
    $("swap-title").textContent = "What did you do · " + fmtDate(d, { weekday: "long", day: "numeric", month: "short" });
    box.append(el("p", { class: "muted small first", text: "Planned: " + plan.title }));
    if (acts.length) box.append(el("p", { class: "muted small", text: "Recorded: " + acts.map((a) => `${a.name || a.type} · ${hm((a.moving_time || a.elapsed_time || 0) / 60)}`).join(", ") }));
    let pick = null;
    const prev = el("div", { class: "mo-card hidden" });
    const ok = el("button", { type: "button", class: "primary", text: "Save", disabled: "" });
    const opts = el("div", { class: "sw-opts" });
    const choices = [["done", "As planned ✓"], ["skip", "Skipped"], ["other", "Something else"]];
    const bs = [];
    const show = (v) => {
      pick = v;
      const msgs = [];
      if (v.s === "skip" && plan.hard) { const e = cur && cur.moved ? cur.moved : moveTarget(d, today() > d ? today() : addDays(d, 1)); msgs.push(e ? `The plan adapts: "${plan.title}" moves to ${wday(e)}.` : `"${plan.title}" drops out this week, no free easy day is left. Don't make it up, just carry on.`); }
      if (v.s === "skip" && !plan.hard) msgs.push("No problem: an easy day doesn't need to be made up.");
      const n = v.s === "other" && v.c ? customSession(v.c) : null;
      if (n && n.hard && !plan.hard) { const x = easeCheck(d); if (x) msgs.push(`The plan adapts: ${wday(x.day)} was hard too, it becomes an easy hour.` + (x.to ? ` "${x.title}" moves to ${wday(x.to)}.` : "")); }
      clear(prev).append(el("p", { class: "mo-big", text: v.s === "done" ? plan.title : v.s === "skip" ? "Skipped" : n ? n.title : "" }), ...msgs.map((t) => el("p", { class: "sw-move", text: t })));
      prev.classList.remove("hidden"); ok.disabled = false;
    };
    const ed = customEditor(cur && cur.c ? cur.c : editorSeed(plan), (c) => show({ s: "other", c }));
    ed.classList.add("hidden");
    for (const [v, t] of choices) {
      const b = el("button", { type: "button", class: cur && cur.s === v ? "cur" : "", text: t });
      b.addEventListener("click", () => { bs.forEach((x) => x.classList.toggle("on", x === b)); ed.classList.toggle("hidden", v !== "other"); if (v === "other") ed.sync(); else show({ s: v }); });
      bs.push(b); opts.append(b);
    }
    box.append(opts, ed, prev, ok);
    ok.addEventListener("click", () => {
      if (!pick) return;
      const r = setLog(d, pick); closeSwap();
      const bits = ["Saved."];
      if (r.moved) bits.push(`${plan.title} is now on ${wday(r.moved)}.`);
      if (r.eased) bits.push(`${wday(r.eased.day)} is now easy.`);
      showToast(bits.join(" "), null, "ok");
      if (after) after(); renderAll();
    });
    if (cur) box.append(moBtn("Remove my entry", "sheet-btn", () => { setLog(d, null); closeSwap(); showToast("Entry removed.", null, "ok"); if (after) after(); renderAll(); }));
    box.append(moBtn("+ Add another session (gym, ride…)", "sheet-btn ghost", () => openAdd(d, null, after)));
    if (cur && cur.s === "other") bs[2].click();
    window.FX.show($("swap-scrim")); window.FX.show($("swap-sheet"));
  }
  function closeSwap() { window.FX.hide($("swap-sheet")); window.FX.hide($("swap-scrim")); }

  // ------------------------------------------------------------ shell
  function showLogin(msg) {
    $("login").classList.remove("hidden");
    $("login-error").textContent = msg || "";
    if (msg) $("key-input").setAttribute("aria-invalid", "true"); else $("key-input").removeAttribute("aria-invalid");
    document.body.classList.add("login-only");
    window.FX.skeleton(false);
    if (msg) window.FX.shake($("login"));
    renderHeader();
    status("");
  }
  function hideLogin() { $("login").classList.add("hidden"); document.body.classList.remove("login-only"); switchTab(currentTab, true); }

  function greeting() { const h = new Date().getHours(); return h < 11 ? "Good morning" : h < 18 ? "Hello" : "Good evening"; }
  function renderHeader() { /* the header is drawn by os.js */ }
  // Tab groups for the iPhone tab bar. On a Mac (from 1024 px) every section is shown on one page.
  const GROUP = { today: "home", week: "plan", trends: "insights", cycling: "rad", gym: "gym" };
  let currentTab = "home";
  const scrollPos = {};
  const wide = () => window.matchMedia("(min-width: 1024px)").matches;
  function switchTab(name, force) {
    name = GROUP[name] || name;
    if (name === currentTab && !force) { window.scrollTo({ top: 0, behavior: calm.matches ? "auto" : "smooth" }); return; }
    scrollPos[currentTab] = window.scrollY;
    currentTab = name;
    document.body.dataset.tab = name; { const l = document.querySelector(`#tabs button[data-tab="${name}"] span`); if (l && window.OS && window.OS.isMobile()) { window.FX.swapText($("bar-title"), l.textContent); window.FX.swapText($("lt-t"), l.textContent); } }
    $("lt-d").textContent = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    for (const b of $("tabs").querySelectorAll("button")) { const on = b.dataset.tab === name; b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false"); }
    for (const sec of document.querySelectorAll("section.sec")) {
      const on = wide() || sec.dataset.group === name;
      sec.classList.toggle("off", !on);
      if (on && !wide()) { sec.classList.remove("enter"); void sec.offsetWidth; sec.classList.add("enter"); }
    }
    // 60 fps: a tab that is already drawn and has nothing new is not drawn again, so the switch animation starts at once
    if (wide() || tabGen[name] !== renderGen + "|" + todayKey()) { switching = true; try { renderAll(); } finally { switching = false; } }
    renderRest();
    if (!wide()) window.scrollTo(0, scrollPos[name] || 0);
  }
  const todayKey = () => new Date().toDateString();
  const visible = (id) => {
    const n = $(id); if (!n) return false;
    const sec = n.closest("section.sec"); if (!sec) return true;
    if (sec.classList.contains("off")) return false;
    return wide() || !sec.classList.contains("acc") || sec.classList.contains("open");
  };
  // Insights and Rad: one category open at a time (iPhone). Charts are drawn when their category opens.
  function toggleAcc(sec, force) {
    if (!sec || wide()) return;
    const open = force != null ? force : !sec.classList.contains("open");
    for (const x of document.querySelectorAll(`section.sec.acc[data-group="${sec.dataset.group}"]`)) { x.classList.toggle("open", false); x.querySelector(".acc-h").setAttribute("aria-expanded", "false"); }
    sec.classList.toggle("open", open); sec.querySelector(".acc-h").setAttribute("aria-expanded", open ? "true" : "false");
    renderAll();
    if (open) requestAnimationFrame(() => sec.scrollIntoView({ behavior: calm.matches ? "auto" : "smooth", block: "start" }));
  }
  function reveal(id) {
    const sec = $(id); if (!sec) return;
    closeSheets();
    if (!wide() && sec.dataset.group !== currentTab) switchTab(sec.dataset.group, true);
    if (sec.classList.contains("acc") && !wide()) toggleAcc(sec, true);
    else requestAnimationFrame(() => sec.scrollIntoView({ behavior: calm.matches ? "auto" : "smooth", block: "start" }));
  }
  function openCoach() { if (window.OS && window.OS.renderCoach) window.OS.renderCoach(); openSheet("coach-sheet"); $("coach-sheet").scrollTop = 0; }
  // renderGen counts changes to the data; drawing a tab only because you opened it is not a change
  let renderGen = 0, switching = false; const tabGen = {};
  function renderAll() {
    if (!switching) renderGen++;
    tabGen[currentTab] = renderGen + "|" + todayKey();
    renderHeader();
    if (!S.loaded) return;
    renderToday();
    if (visible("tab-week")) renderWeek();
    if (visible("tab-trends")) renderTrends();
    if (visible("tab-gym")) renderGym();
    if (visible("tab-cycling")) renderCycling();
    if (window.OS) window.OS.render({ bodyInsights, gymInsights, S, today, planned, decide, ftp, switchTab, openActivity, openCheckin, reveal, setRange: (v) => { S.range = v; if (visible("tab-trends")) renderTrends(); }, targetFtp: Math.max(P.planFtp, Math.ceil(ftp() * 1.05 / 5) * 5) });
  }

  function applyTheme() { document.documentElement.setAttribute("data-theme", "light"); }
  // sheets slide in and out (motion.js); on the phone the page behind steps back, the bell drawer pushes it down
  function openSheet(id) { window.FX.show($("scrim")); window.FX.show($(id)); }
  function closeSheets() { window.FX.hide($("scrim")); for (const sh of document.querySelectorAll(".sheet")) window.FX.hide(sh); }

  // every dialog: focus moves in, Tab stays inside, focus goes back to what opened it
  const DIALOGS = [...document.querySelectorAll(".sheet, #palette, #share, #drawer")];
  const openDialog = () => DIALOGS.filter((d) => !d.classList.contains("hidden")).sort((x, y) => (+getComputedStyle(x).zIndex || 0) - (+getComputedStyle(y).zIndex || 0)).pop() || null;
  let opener = null;
  for (const d of DIALOGS) { d.tabIndex = -1; d.setAttribute("aria-modal", "true"); }
  const dialogObs = new MutationObserver(() => {
    const d = openDialog(), now = document.activeElement;
    if (d) { if (!DIALOGS.some((x) => x.contains(now)) && now !== document.body) opener = now; if (!d.contains(now)) d.focus({ preventScroll: true }); }
    else if (opener) { const o = opener; opener = null; if (o.isConnected) o.focus({ preventScroll: true }); }
  });
  for (const d of DIALOGS) dialogObs.observe(d, { attributes: true, attributeFilter: ["class"] });
  document.addEventListener("keydown", (e) => {
    const d = openDialog(); if (!d) return;
    if (e.key === "Escape" && d.classList.contains("sheet")) { e.preventDefault(); if (d.id === "swap-sheet") closeSwap(); else closeSheets(); return; }
    if (e.key !== "Tab") return;
    const f = [...d.querySelectorAll("button, a[href], input, select, textarea, summary, [tabindex='0']")].filter((n) => !n.disabled && n.getClientRects().length);
    if (!f.length) { e.preventDefault(); d.focus(); return; }
    const first = f[0], last = f[f.length - 1], at = document.activeElement;
    if (e.shiftKey && (at === first || at === d)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || !d.contains(at))) { e.preventDefault(); first.focus(); }
  });

  /** iPhone (especially the home-screen app) keeps old files cached. Check for a new version and reload. */
  // Update check. A navigation to a URL the phone has never loaded (?v=<version>) can't come
  // from any cache, so it always gets the new index.html; the address is cleaned up afterwards.
  function freshLoad(v) { location.replace(location.pathname + "?v=" + encodeURIComponent(v)); }
  async function checkUpdate() {
    try {
      const u = new URL(location.href), asked = u.searchParams.get("v");
      if (asked) { u.searchParams.delete("v"); history.replaceState(null, "", u.pathname + u.search + u.hash); }
      const r = await fetch("version.json?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) return;
      const v = (await r.json()).v;
      if (!v || v === BUILD) return;
      if (asked === v) return; // already tried this version on a fresh URL: don't loop
      await Promise.all(["./", "index.html", "app.js?v=" + v, "os.js?v=" + v, "os-calc.js?v=" + v, "motion.js?v=" + v, "food.js?v=" + v, "style.css?v=" + v].map((x) => fetch(x, { cache: "reload" }).catch(() => null)));
      freshLoad(v);
    } catch (e) { /* offline: keep running */ }
  }

  // Strava sign-in: Strava sends you back here with ?code=…; show it so it can go into the GitHub workflow.
  function stravaReturn() {
    const u = new URL(location.href), code = u.searchParams.get("code"), err = u.searchParams.get("error"), scope = u.searchParams.get("scope") || "";
    if (!code && !err) return;
    for (const k of ["code", "error", "scope", "state"]) u.searchParams.delete(k);
    history.replaceState(null, "", u.pathname + u.search + u.hash);
    if (err || !/activity:read/.test(scope)) {
      $("strava-title").textContent = "Strava not connected";
      $("strava-msg").textContent = err ? "Strava sign-in was cancelled. Try again from Settings → Connect Strava." : "Please allow access to your activities on the Strava screen (keep the activity box ticked) and try again.";
      for (const id of ["strava-code", "strava-copy", "strava-steps"]) { const n = $(id); (n.closest("label") || n).classList.add("hidden"); }
    } else {
      $("strava-msg").textContent = "Strava said yes. Copy this code and give it to the sync job once. It works only once and only for a few minutes, so do it now.";
      $("strava-code").value = code;
    }
    openSheet("strava-sheet");
  }
  // health sync on open: start the health-sync GitHub workflow, wait for it, then reload.
  // The token only goes to api.github.com and only for this one repository.
  const GHK = "coach.ghToken", GHR = "https://api.github.com/repos/springer022-svg/health-sync";
  let syncBusy = false, syncLineT = null;
  function syncLine(t, keep) { clearTimeout(syncLineT); $("sync-line").textContent = t; if (t && !keep) syncLineT = setTimeout(() => { $("sync-line").textContent = ""; }, 10000); }
  async function gh(path, opt) {
    const r = await fetch(GHR + path, Object.assign({ cache: "no-store", referrerPolicy: "no-referrer", credentials: "omit" }, opt || {}, {
      headers: { Authorization: "Bearer " + localStorage.getItem(GHK), Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" }
    }));
    if (r.status === 401 || r.status === 403 || r.status === 404) { const e = new Error("gh " + r.status); e.auth = true; throw e; }
    if (!r.ok) throw new Error("gh " + r.status);
    return r.status === 204 ? null : r.json();
  }
  const hhmm = (iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const wait = (ms) => new Promise((res) => setTimeout(res, ms));
  async function latestRun() { const j = await gh("/actions/workflows/447421487/runs?per_page=1"); return (j && j.workflow_runs && j.workflow_runs[0]) || null; }
  async function syncOnOpen() {
    if (syncBusy || !localStorage.getItem(GHK) || !localStorage.getItem(LS.key)) return;
    syncBusy = true;
    let last = null;
    try {
      last = await latestRun();
      const age = last ? Date.now() - new Date(last.created_at).getTime() : Infinity;
      let since;
      if (age < 5 * 60000) {
        if (last.status === "completed") return;
        since = new Date(last.created_at).getTime() - 1000; // a run is already going: follow it
      } else {
        since = Date.now() - 15000;
        await gh("/actions/workflows/447421487/dispatches", { method: "POST", body: JSON.stringify({ ref: "main" }) });
      }
      syncLine("Syncing health data…", true);
      let run = null;
      for (let i = 0; i < 24; i++) {
        await wait(i ? 10000 : 5000);
        const r = await latestRun();
        if (r && new Date(r.created_at).getTime() >= since) { run = r; if (r.status === "completed") break; }
      }
      if (!run || run.status !== "completed") throw new Error("sync timeout");
      if (await load(true)) { renderAll(); announceNew(); }
      syncLine(run.conclusion === "success" ? "Updated " + hhmm(run.updated_at) : "Sync failed. Last update " + hhmm(run.updated_at));
    } catch (e) {
      if (e.auth) syncLine("GitHub token not accepted. Check it in Settings (⋯).");
      else syncLine(last ? "Sync not possible right now. Last update " + hhmm(last.updated_at) : "Sync not possible right now.");
    } finally { syncBusy = false; }
  }

  async function start() {
    applyTheme();
    checkUpdate();
    stravaReturn();
    if (!localStorage.getItem(LS.key)) { showLogin(); return; }
    hideLogin();
    readCache(); if (!S.loaded) window.FX.skeleton(true);
    renderAll(); gateMorning();
    if (await load()) { renderAll(); announceNew(true); gateMorning(); }
    window.FX.skeleton(false);
    syncOnOpen();
  }

  // events
  if (wide()) document.querySelector("#tab-week .list-card").open = true;
  $("tabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) switchTab(b.dataset.tab); });
  $("key-input").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("key-save").click(); } });
  $("key-input").addEventListener("input", () => { $("login-error").textContent = ""; $("key-input").removeAttribute("aria-invalid"); });
  $("key-save").addEventListener("click", async () => {
    const k = $("key-input").value.trim();
    if (!k) { $("login-error").textContent = "Please paste the key first."; $("key-input").setAttribute("aria-invalid", "true"); $("key-input").focus(); window.FX.shake($("key-input")); return; }
    localStorage.setItem(LS.key, k); $("key-input").value = "";
    hideLogin();
    if (!S.loaded) window.FX.skeleton(true);
    if (await load()) renderAll();
    window.FX.skeleton(false);
    gateMorning();
    syncOnOpen();
  });
  $("refresh").addEventListener("click", async () => {
    if (!localStorage.getItem(LS.key)) return;
    const b = $("refresh"), inSheet = !$("bell-sheet").classList.contains("hidden");
    b.classList.add("spin"); window.FX.swapText(b, "Loading…");
    let good = false;
    try { good = await load(); if (good) renderAll(); } finally { b.classList.remove("spin"); }
    window.FX.swapText(b, good ? "Up to date" : "Reload data");
    setTimeout(() => window.FX.swapText(b, "Reload data"), 2200);
    if (!inSheet) showToast(good && !$("status").textContent ? "Data is up to date." : "intervals.icu is not reachable right now.", null, good && !$("status").textContent ? "ok" : "warn");
    syncOnOpen();
  });
  function openSettings() { $("ftp-input").value = localStorage.getItem(LS.ftp) || ""; applyTheme(); openSheet("settings"); }
  // the ⋯ menu, the phone drawer and the quick-add plus all lead to the same actions
  $("m-settings").addEventListener("click", openSettings);
  $("dr-settings").addEventListener("click", openSettings);
  $("m-reload").addEventListener("click", () => $("refresh").click());
  for (const id of ["m-check", "dr-check", "fab-check"]) $(id).addEventListener("click", openCheckin);
  for (const id of ["m-off", "fab-off"]) $(id).addEventListener("click", () => $("q-timeoff").click());
  $("m-guide").addEventListener("click", openGuide);
  $("fab-food").addEventListener("click", openFuel);
  $("fab-add").addEventListener("click", () => openAdd(today()));
  $("close-settings").addEventListener("click", closeSheets);
  $("app-version").textContent = BUILD;
  $("force-update").addEventListener("click", () => freshLoad(BUILD + "-" + Date.now()));
  $("close-info").addEventListener("click", closeSheets);
  $("swap-scrim").addEventListener("click", closeSwap);
  $("swap-cancel").addEventListener("click", closeSwap);
  $("today-change").addEventListener("click", (e) => { e.stopPropagation(); if (e.currentTarget.dataset.log) openLog(today()); else openSwap(today()); });
  $("today-details").addEventListener("click", (e) => { e.stopPropagation(); openTodaySheet(); });
  $("coach-w").addEventListener("click", openCoach);
  document.addEventListener("click", (e) => { const h = e.target.closest(".acc-h"); if (h) toggleAcc(h.closest("section.sec")); });
  document.addEventListener("click", (e) => { const b = e.target.closest(".info-btn"); if (b) openInfo(b.dataset.info); });
  $("scrim").addEventListener("click", closeSheets);
  $("plus").addEventListener("click", () => { closeSheets(); openSheet("quick"); });
  $("bell").addEventListener("click", () => { window.FX.renderNotes($("bell-list"), (id) => { closeSheets(); openActivity(id); }); openSheet("bell-sheet"); });
  $("q-close").addEventListener("click", closeSheets);
  $("q-checkin").addEventListener("click", () => { closeSheets(); openCheckin(); });
  document.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeSheets(); });
  $("verdict").addEventListener("click", openTodaySheet);
  $("verdict").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openTodaySheet(); } });
  $("mini-checkin").addEventListener("click", openCheckin);
  $("mini-sleep").addEventListener("click", openSleep);
  $("mini-fuel").addEventListener("click", openFuel);
  $("open-guide").addEventListener("click", openGuide);
  $("s-guide").addEventListener("click", () => { closeSheets(); openGuide(); });
  $("strava-id").value = localStorage.getItem("coach.stravaId") || "";
  $("gh-token").value = localStorage.getItem(GHK) ? "••••••••" : "";
  $("gh-save").addEventListener("click", () => {
    const t = $("gh-token").value.trim();
    if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(t)) { $("gh-token").focus(); window.FX.shake($("gh-token")); return; }
    localStorage.setItem(GHK, t); $("gh-token").value = "••••••••"; window.FX.swapText($("gh-save"), "Saved");
    closeSheets(); showToast("GitHub token saved. Health sync starts now.", null, "ok"); syncOnOpen();
  });
  $("gh-forget").addEventListener("click", () => { localStorage.removeItem(GHK); $("gh-token").value = ""; syncLine(""); });
  $("strava-connect").addEventListener("click", () => {
    const id = $("strava-id").value.trim();
    if (!/^\d+$/.test(id)) { $("strava-id").focus(); window.FX.shake($("strava-id")); return; }
    localStorage.setItem("coach.stravaId", id);
    const back = location.origin + location.pathname;
    location.href = "https://www.strava.com/oauth/authorize?" + new URLSearchParams({ client_id: id, response_type: "code", redirect_uri: back, approval_prompt: "force", scope: "activity:read_all" });
  });
  $("strava-copy").addEventListener("click", async () => {
    const f = $("strava-code"); f.select();
    try { await navigator.clipboard.writeText(f.value); } catch (e) { document.execCommand("copy"); }
    window.FX.swapText($("strava-copy"), "Copied");
  });
  $("bw-next").addEventListener("click", openNextRide);
  $("bw-all").addEventListener("click", () => openBikeSheet("rides", "Rides"));
  $("raceday").addEventListener("click", () => openBikeSheet("test", "Ramp test"));
  $("gx-start").addEventListener("click", startGym);
  $("gx-finish").addEventListener("click", finishGym);
  $("gx-rest").addEventListener("click", restToggle);
  $("gx-rest-plus").addEventListener("click", restPlus);
  $("gx-edit").addEventListener("click", () => { gxEdit = !gxEdit; renderGym(); });
  $("gx-plan").addEventListener("click", () => { const g = curProg(); let d = today(); for (let i = 0; i < 21; i++) { const x = addDays(today(), i); if ((i ? planned(x) : decide(x).s).gym === g) { d = x; break; } } selDay = d; switchTab("plan"); renderWeek(); });
  $("gx-3d-f").addEventListener("toggle", () => { if ($("gx-3d-f").open) renderGym(); });
  $("rest-pill").addEventListener("click", () => $("gx-live").scrollIntoView({ behavior: calm.matches ? "auto" : "smooth", block: "center" }));
  new IntersectionObserver((es) => { restCardVisible = es.some((x) => x.isIntersecting); renderRest(); }, { threshold: 0.3 }).observe($("gx-live"));
  renderRest();
  $("q-timeoff").addEventListener("click", () => { closeSheets(); selDay = today(); switchTab("week"); $("avail").open = true; setTimeout(() => $("avail-h").scrollIntoView({ behavior: calm.matches ? "auto" : "smooth", block: "start" }), 60); });
  $("ftp-save").addEventListener("click", () => {
    const v = parseInt($("ftp-input").value, 10);
    if (v > 0) localStorage.setItem(LS.ftp, String(v)); else localStorage.removeItem(LS.ftp);
    closeSheets(); renderAll(); showToast(v > 0 ? `FTP set to ${v} W.` : "FTP comes from intervals.icu again.", null, "ok");
  });
  $("key-forget").addEventListener("click", () => {
    for (const k of Object.keys(localStorage)) if (k === LS.key || k === LS.cache) localStorage.removeItem(k);
    S.loaded = false; S.wellness = {}; S.activities = [];
    closeSheets(); showLogin("The key was removed from this device.");
  });
  $("sore").addEventListener("click", () => { const d = today(); saveCheckin(d, { sore: !((checkin(d) || {}).sore) }); });
  $("sick").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) saveCheckin(today(), { sick: b.dataset.v }); });
  $("av-mode").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; avMode = b.dataset.v; for (const x of $("av-mode").querySelectorAll("button")) x.classList.toggle("on", x === b); });
  $("av-save").addEventListener("click", saveAvail);
  let rz, wasWide = wide(); window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { if (wide() !== wasWide) { wasWide = wide(); switchTab(currentTab, true); } else if (visible("tab-trends")) renderTrends(); }, 200); });
  // Auto-refresh: a ride from Zwift lands in intervals.icu within a minute or two of saving it.
  // The page reloads data when you open it or come back to it (after 2 min), and every 3 min while it is open.
  let lastLoad = Date.now(), busy = false;
  async function quietRefresh(minAge) {
    if (busy || !localStorage.getItem(LS.key) || !S.loaded || Date.now() - lastLoad < minAge) return;
    busy = true; lastLoad = Date.now();
    try { if (await load(true)) { renderAll(); announceNew(); } } finally { busy = false; }
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    gateMorning();
    checkUpdate();
    quietRefresh(2 * 60000);
    syncOnOpen();
  });
  window.addEventListener("pageshow", (e) => { if (e.persisted) quietRefresh(2 * 60000); });
  setInterval(() => { if (document.visibilityState === "visible") quietRefresh(3 * 60000 - 5000); }, 30000);

  // expose engine for tests
  window.COACH = { planned, plannedRaw, setSwap, decide, assess, S, addDays, availOn, missedBefore };
  start();
})();
