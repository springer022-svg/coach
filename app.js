/* Coach page: reads intervals.icu live with the API key stored on this device,
   applies the plan and the recovery rules from plan.js. No server, no tracking. */
(function () {
  "use strict";
  const P = window.PLAN;
  // Must match version.json and the ?v= on the files in index.html. Bump all three on every change.
  const BUILD = "2026.12.16-5";
  const API = "https://intervals.icu/api/v1/athlete/0";
  const LS = {
    key: "coach.key", ftp: "coach.ftp", gym: "coach.gym",
    check: (d) => "coach.checkin." + d, cache: "coach.cache", swap: (d) => "coach.swap." + d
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
  const fmtDate = (s, opt) => parse(s).toLocaleDateString("de-DE", opt || { weekday: "short", day: "numeric", month: "short" });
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
  const S = { wellness: {}, activities: [], events: [], avail: [], hrZ2: 159, ftpIntervals: null, weekOffset: 0, range: Math.min(365, +(localStorage.getItem("os.range") || 365)) || 365, loaded: false };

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
    return { kind, hard, mins: Math.round(mins), gym, sets, title, lines: lines.filter(Boolean), fromCalendar: true };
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
  /** The planned session for a date, including a change you made yourself ("Tag ändern"). */
  function planned(d) { return applySwap(d, plannedRaw(d)); }

  // ------------------------------------------------------------ your own day changes
  const SWAPS = [
    ["rest", "Ruhetag", () => ({ kind: "rest", hard: false, title: "Ruhetag", lines: ["Full rest day. Optional 15 min mobility."] })],
    ["indoor60", "Rolle: 60 min Zone 2", () => ({ kind: "ride", hard: false, mins: 60, title: "Rolle 60 min Zone 2", lines: [`Zone 2 only: ${z2()}. Cadence 85–95 rpm.`, "No intervals."] })],
    ["indoor90", "Rolle: 90 min Zone 2", () => ({ kind: "ride", hard: false, mins: 90, title: "Rolle 90 min Zone 2", lines: [`Zone 2 only: ${z2()}. Cadence 85–95 rpm.`, "Optional: 4×30 s fast spin (110+ rpm)."] })],
    ["gymA", "Gym A · Push", () => gymSession("A", 3)],
    ["gymB", "Gym B · Pull", () => gymSession("B", 3)],
    ["gymC", "Gym C · Oberkörper + Core", () => gymSession("C", 3)],
    ["run", "Locker laufen 40 min", () => ({ kind: "run", hard: false, mins: 40, title: "Locker laufen 40 min", lines: [`Keep heart rate under ${S.hrZ2} bpm (easy).`, "Flat route."] })]
  ];
  function swapOf(d) { try { return JSON.parse(localStorage.getItem(LS.swap(d)) || "null"); } catch (e) { return null; } }
  function swapSession(d, code) {
    if (code.startsWith("day:")) return plannedRaw(code.slice(4));
    const o = SWAPS.find((x) => x[0] === code); return o ? o[2]() : null;
  }
  function applySwap(d, s) {
    const o = swapOf(d); if (!o) return s;
    const n = swapSession(d, o.to); if (!n) return s;
    const r = JSON.parse(JSON.stringify(n));
    r.adjusted = o.to.startsWith("day:") ? `Von dir getauscht mit ${fmtDate(o.to.slice(4))} (geplant war: ${s.title})` : `Von dir geändert (geplant war: ${s.title})`;
    r.swapped = true; r.origTitle = s.title; r.fromCalendar = false;
    return r;
  }
  function setSwap(d, code) {
    const prev = swapOf(d);
    if (prev && prev.moved) { const m = swapOf(prev.moved); if (m && m.auto === d) localStorage.removeItem(LS.swap(prev.moved)); }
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
    if (c.sick === "below") return { level: "stop", reasons: ["Fever, chest symptoms or illness below the neck: no training until symptom-free for 24 h."], info };
    const base = baselineRhr(d);
    let signals = 0;
    // HRV: below your usual range and clearly under your normal
    const hn = hrvNorm(d), hrv = num(w.hrv);
    const hrvLow = hn && hrv != null && hrv < hn.lo && hrv <= hn.med * (1 - R.hrvDropPct / 100);
    const rhrUp = w.restingHR != null ? w.restingHR - base : null;
    if (w.restingHR != null) {
      if (rhrUp >= R.rhrAbove) { reasons.push(`Resting HR ${w.restingHR} bpm is ${round(rhrUp)} above your normal ${round(base)}.`); signals++; }
      else if (rhrUp >= R.rhrWatch && hrvLow) { reasons.push(`Resting HR ${w.restingHR} bpm is ${round(rhrUp)} above your normal ${round(base)}, together with a low HRV.`); signals++; }
      else if (rhrUp >= 2) info.push(`Resting HR ${w.restingHR} bpm is ${round(rhrUp)} above your normal ${round(base)}: watch it tomorrow (signal from +${R.rhrWatch} with low HRV, or +${R.rhrAbove}).`);
    } else info.push("No resting HR for today yet.");
    // HRV and readiness count as one signal together (readiness is half HRV)
    let rec = false;
    if (hrvLow) { reasons.push(`HRV ${Math.round(hrv)} ms is ${Math.round((1 - hrv / hn.med) * 100)}% under your normal ${Math.round(hn.med)} ms.`); rec = true; }
    if (w.readiness != null && w.readiness < R.readinessMin) { reasons.push(`Readiness ${Math.round(w.readiness)} is low (under ${R.readinessMin}).`); rec = true; }
    if (rec) signals++;
    const sl = sleepH(d), sl1 = sleepH(addDays(d, -1));
    if (sl != null) {
      if (sl < R.sleepMinH) { reasons.push(`Only ${hm(sl * 60)} sleep (under ${R.sleepMinH} h).`); signals++; }
      else if (sl < R.twoNightsMinH && sl1 != null && sl1 < R.twoNightsMinH) { reasons.push(`Two short nights in a row (${hm(sl1 * 60)} and ${hm(sl * 60)}).`); signals++; }
    } else info.push("No sleep data for last night yet.");
    if (c.sleepFeel != null && c.sleepFeel <= 2 && !reasons.some((x) => /sleep|short nights/i.test(x))) { reasons.push(`Du hast deinen Schlaf mit ${c.sleepFeel}/5 bewertet.`); signals++; }
    if (c.feel != null && c.feel <= R.feelMax) { reasons.push(`You feel ${c.feel}/10.`); signals++; }
    if (c.sore) { reasons.push("Legs sore on stairs."); signals++; }
    if (c.sick === "above") return { level: "rest", reasons: ["Sick above the neck."].concat(reasons), info, signals: signals + 1 };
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
      s = { kind: "rest", hard: false, title: "No training today", lines: ["Rest until you have been symptom-free for 24 h.", "Missed sessions don't get made up: just carry on with the plan."] }; changed = true;
    } else if (a.level === "rest" && plan.kind !== "rest") {
      s = { kind: "rest", hard: false, title: "Full rest day", lines: ["Two warning signals (or sick): rest today.", "Missed sessions don't get made up: just carry on with the plan."] }; changed = true;
    } else if (a.level === "easy" && plan.hard) {
      const sleepOnly = a.reasons.length === 1 && /sleep|short nights/i.test(a.reasons[0]);
      if (plan.kind === "ride" && plan.mins >= 150) {
        s = { kind: "ride", hard: false, mins: 90, title: "Easy swap: 90 min Zone 2", lines: [`Zone 2 only: ${z2()}. No efforts.`, "Do the long ride on another day this week if you feel good."] };
      } else {
        s = { kind: "ride", hard: false, mins: 60, title: "Easy swap: 45–60 min Zone 2", lines: [`Zone 2 only: ${z2()}. No intervals.`,
          plan.kind === "test" ? "Move the FTP test to the next day you feel good." :
          sleepOnly ? "Alternative after a short night: do the planned workout with a third fewer intervals." : "If you feel worse, rest instead."] };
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
    if (!quiet) status("Lade Daten von intervals.icu…");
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
      const runS = ((ath && ath.sportSettings) || []).find((x) => (x.types || []).includes("Run"));
      if (runS && runS.hr_zones && runS.hr_zones[1]) S.hrZ2 = runS.hr_zones[1];
      S.loaded = true;
      try { localStorage.setItem(LS.cache, JSON.stringify({ at: Date.now(), wellness: S.wellness, activities: S.activities.map(slimAct), ftp: S.ftpIntervals, events: S.events, hrZ2: S.hrZ2, athlete: S.athlete, curves: S.curves })); } catch (e) { /* storage full: fine */ }
      status("");
    } catch (e) {
      if (e.auth) { localStorage.removeItem(LS.key); showLogin("intervals.icu hat den Schlüssel nicht angenommen. Bitte füge ihn noch einmal ein."); return false; }
      const c = readCache();
      status(c ? `Offline oder intervals.icu nicht erreichbar. Stand der Daten: ${new Date(c.at).toLocaleString("de-DE")}.` : "intervals.icu ist nicht erreichbar. Prüfe deine Verbindung und lade die Daten neu.");
    }
    return true;
  }
  // only the fields the page uses go into the offline copy
  const KEEP = ["id", "start_date_local", "type", "name", "description", "moving_time", "elapsed_time", "distance", "trainer", "average_heartrate", "max_heartrate", "total_elevation_gain", "calories", "average_cadence", "icu_weighted_avg_watts", "icu_average_watts", "icu_training_load", "icu_intensity", "icu_rolling_ftp", "icu_ftp", "average_speed", "gear", "device_name", "kg_lifted", "icu_efficiency_factor", "external_id", "source"];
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
  const BADGE = { go: ["Wie geplant", "good"], easy: ["Locker getauscht", "warn"], rest: ["Ruhetag", "bad"], stop: ["Kein Training", "bad"] };

  function renderToday() {
    const d = today();
    const ph = phaseOf(d);
    const w = weekRow(d);
    const off = d >= P.weeks[0].mon ? missedBefore(mondayOf(d)) : 0;
    const av = availOn(d);
    $("phase").textContent = av ? "Auszeit" : ph ? ph.name + (w && w.easy ? " · leichte Woche" : "") : "";
    $("today-date").textContent = "Heute · " + fmtDate(d, { weekday: "long", day: "numeric", month: "long" });
    renderRings(d);
    renderMonitor(d);

    const r = decide(d);
    let [label, cls] = BADGE[r.a.level];
    if (r.a.level === "easy" && !r.changed) label = r.plan.kind === "rest" ? "Ruhetag" : "OK: heute ist eh locker";
    if (r.kept) { label = "Plan behalten (deine Wahl)"; cls = "warn"; }
    else if ((r.a.level === "go") && r.plan.kind === "rest") label = "Ruhetag";
    else if (r.a.level === "go" && r.plan.hard && r.a.info.length) label = "Los (noch keine Erholungsdaten)";
    const b = $("verdict-badge"); b.textContent = label; b.className = "badge " + cls;
    $("session-title").textContent = r.s.title;
    $("ss-title").textContent = r.s.title;
    // compact chips on the card, full text in the sheet
    const chips = clear($("session-chips"));
    const chip = (t, c) => chips.append(el("span", { class: "chip" + (c ? " " + c : ""), text: t }));
    if (r.s.mins) chip(hm(r.s.mins), "c-time");
    const wm = (r.s.lines.join(" ").match(/(\d{2,3})(?:–(\d{2,3}))? W/) || []);
    if (wm[0] && hasBike(r.s)) chip(wm[0], "c-watt");
    if (r.s.kind === "gym" || r.s.kind === "ride+gym") chip("Gym", "c-gym");
    if (r.s.adjusted) chip("Angepasst", "c-adj");
    // done or still open: the activity of the day counts when it matches the planned kind
    const ds = doneState(d, r.s), hero = $("verdict");
    hero.classList.toggle("isdone", ds.state === "ok");
    hero.classList.toggle("isrest", ds.state === "rest");
    const st = $("today-status");
    st.textContent = ds.state === "ok" ? "✓ Erledigt" : ds.state === "part" ? "Teilweise erledigt" : ds.state === "rest" ? "Ruhetag" : "Offen";
    st.className = "th-st " + ds.state;
    clear($("today-ic")).append(icon(kindIcon(r.s)));
    const dn = clear($("today-done"));
    dn.classList.toggle("hidden", !ds.acts.length);
    for (const a of ds.acts.slice(0, 2)) {
      const mins = (a.moving_time || a.elapsed_time || 0) / 60;
      const bits = [hm(mins)]; if (a.distance) bits.push(round(a.distance / 1000, 1) + " km"); if (a.icu_training_load) bits.push(a.icu_training_load + " Last");
      const row = el("button", { type: "button", class: "th-done" }, el("span", { class: "ck", text: "✓" }), el("span", null, el("b", { text: a.name || a.type }), document.createTextNode(" · " + bits.join(" · "))));
      row.addEventListener("click", (e) => { e.stopPropagation(); openActivity(a.id); });
      dn.append(row);
    }
    $("today-change").classList.toggle("hidden", ds.state === "ok");
    const mini = $("swap-mini");
    if (r.a.reasons.length) { mini.classList.remove("hidden"); mini.textContent = (r.changed ? "Geändert: " : "Achtung: ") + r.a.signals + (r.a.signals > 1 ? " Erholungssignale" : " Erholungssignal"); }
    else mini.classList.add("hidden");
    const ul = clear($("session-lines"));
    if (r.s.adjusted) ul.append(el("li", { class: "adj", text: "Angepasst: " + r.s.adjusted }));
    else if (r.s.fromCalendar) ul.append(el("li", { class: "muted", text: "Aus deinem intervals.icu-Kalender." }));
    for (const l of r.s.lines) ul.append(el("li", { text: l }));
    for (const i of r.a.info) ul.append(el("li", { class: "muted", text: i }));
    if (r.plan.hard && !r.changed && r.plan.mins < 150 && r.plan.kind !== "test") ul.append(el("li", { class: "muted", text: "In the session: if you can't hold the target for the first two intervals, stop the intervals and ride Zone 2. That's a good call, not a failure." }));

    const box = $("swap-box");
    if (r.a.reasons.length) {
      box.classList.remove("hidden");
      $("swap-box").querySelector(".swap-title").textContent = r.changed ? "Warum geändert" : "Achtung";
      const rl = clear($("swap-reasons"));
      for (const x of r.a.reasons) rl.append(el("li", { text: x }));
      $("original-session").textContent = r.changed ? "Geplant war: " + r.plan.title : "";
    } else box.classList.add("hidden");

    renderTiles(d);
    renderCheckin(d);
    renderRoutineCard();
    renderMinis(d, r.s);
    renderLastAct();
  }

  /** Is today's training done? Rides count for ride days, gym sessions for gym days, both for ride+gym. */
  function doneState(d, s) {
    const acts = actsOn(d);
    if (s.kind === "rest" || s.kind === "free") return { state: acts.length ? "ok" : "rest", acts };
    const need = [];
    if (hasBike(s)) need.push(isRideAct);
    if (s.kind === "gym" || s.kind === "ride+gym") need.push(isGymAct);
    if (s.kind === "run") need.push((a) => /Run|Walk/.test(a.type || ""));
    if (!need.length) need.push(() => true);
    const hit = need.filter((f) => acts.some(f)).length;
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
  function ring(label, value, max, unit, shown, tone) {
    const R = 48, C = 2 * Math.PI * R;
    const svgEl = sv("svg", { viewBox: "0 0 120 120", role: "img", "aria-label": `${label} ${shown == null ? "no data" : shown + (unit || "")}` });
    svgEl.append(sv("circle", { cx: 60, cy: 60, r: 56, class: "r-face" }));
    svgEl.append(sv("circle", { cx: 60, cy: 60, r: R, class: "r-track", "stroke-width": 11 }));
    const frac = value == null ? 0 : Math.max(0, Math.min(1, value / max));
    const col = value == null ? null : window.RG(frac);
    const arc = sv("circle", { cx: 60, cy: 60, r: R, class: "r-val", "stroke-width": 11, "stroke-dasharray": C.toFixed(1), "stroke-dashoffset": C.toFixed(1), transform: "rotate(-90 60 60)" });
    if (col) { arc.style.stroke = col; }
    if (frac > 0) svgEl.append(arc);
    const t = sv("text", { x: 60, y: 66, "text-anchor": "middle" });
    const n = sv("tspan", { class: "r-num" }); n.textContent = shown == null ? "–" : String(shown); if (col) n.style.fill = col;
    t.append(n);
    if (unit && shown != null) { const u = sv("tspan", { class: "r-unit", dx: 2 }); u.textContent = unit; t.append(u); }
    svgEl.append(t);
    requestAnimationFrame(() => requestAnimationFrame(() => arc.setAttribute("stroke-dashoffset", (C * (1 - frac)).toFixed(1))));
    return el("div", { class: "ring " + (tone || "") }, svgEl, el("div", { class: "ring-label", text: label }));
  }
  function weekCardio(d) {
    const mon = mondayOf(d); let plan = 0, done = 0;
    for (let i = 0; i < 7; i++) { const x = addDays(mon, i); const s = planned(x); if (s.mins) plan += s.mins; for (const a of actsOn(x)) done += (a.moving_time || a.elapsed_time || 0) / 60; }
    return { plan, done };
  }
  function renderRings(d) {
    const box = clear($("rings"));
    const w = S.wellness[d] || {};
    const rd = num(w.readiness), ss = sleepScoreOf(w);
    const wk = weekCardio(d);
    const pct = wk.plan ? Math.round(100 * wk.done / wk.plan) : null;
    const tone = (v, lo, hi) => v == null ? "" : v < lo ? "t-bad" : v < hi ? "t-warn" : "t-good";
    box.append(ring("Bereitschaft", rd, 100, "", rd == null ? null : Math.round(rd), tone(rd, P.rules.readinessMin, 65)));
    box.append(ring("Schlaf", ss, 100, "", ss == null ? null : Math.round(ss), tone(ss, 50, 70)));
    box.append(ring("Woche", pct, 100, "%", pct, "t-blue"));
  }

  const ICON = {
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
    if (o.v == null) {
      card.append(el("div", { class: "mon-v", text: "Keine Daten" }), el("div", { class: "mon-s na", text: "noch nicht synchronisiert" }));
      card.append(el("div", { class: "gauge" }));
      return card;
    }
    card.append(el("div", { class: "mon-v" }, document.createTextNode(o.shown), o.unit ? el("small", { text: o.unit }) : null));
    let st = "ok", txt = "Normal", sym = "✓";
    if (o.r) {
      if (o.v > o.r.hi) { st = "hi"; txt = o.hiText || "Höher"; sym = "↑"; }
      else if (o.v < o.r.lo) { st = "lo"; txt = o.loText || "Niedriger"; sym = "↓"; }
      if (o.goodHigh && st === "hi") { st = "ok"; sym = "✓"; }
      if (o.goodLow && st === "lo") { st = "ok"; sym = "✓"; }
    } else { st = "na"; txt = "Basis wird aufgebaut"; sym = ""; }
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
    box.append(monitorCard({ label: "RHR", icon: "heart", v: rhr, shown: rhr == null ? "" : String(Math.round(rhr)), unit: " bpm", r: normalRange(d, "restingHR"), goodLow: true }));
    box.append(monitorCard({ label: "HRV", icon: "wave", v: hrv, shown: hrv == null ? "" : String(Math.round(hrv)), unit: " ms", r: normalRange(d, "hrv"), goodHigh: true }));
    box.append(monitorCard({ label: "Sleep", icon: "moon", v: sl, shown: sl == null ? "" : hm(sl * 60), unit: "", r: { lo: 7.5, hi: 9.5, min: 5, max: 9.5 }, loText: "Short", hiText: "Long" }));
    box.append(monitorCard({ label: "Breathing", icon: "lungs", v: rr, shown: rr == null ? "" : String(rr), unit: " /min", r: normalRange(d, "respiration") }));
    box.append(monitorCard({ label: "SpO2", icon: "drop", v: sp, shown: sp == null ? "" : String(sp), unit: " %", r: normalRange(d, "spO2"), goodHigh: true }));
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
      el("div", { class: "mini-s", text: [c.sore ? "Beine schwer" : null, c.sick && c.sick !== "no" ? "krank" : null].filter(Boolean).join(" · ") || "Gefühl notiert" }));
    else mc.append(el("div", { class: "mini-v v-blue", text: "Tippen" }), el("div", { class: "mini-s", text: "Wie fühlst du dich?" }));
    $("checkin-saved").textContent = c.at ? "Gespeichert " + new Date(c.at).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + ". Der Plan für heute berücksichtigt es schon." : "Deine Antworten ändern den Plan für heute sofort.";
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
    for (const [k, l, u] of [["kcal", "Kalorien", ""], ["p", "Eiweiß", " g"], ["c", "Kohlenh.", " g"], ["f", "Fett", " g"]]) {
      const fr = tg[k] ? Math.min(1, t[k] / tg[k]) : 0;
      const bar = el("div", { class: "fbar" }, el("i")); bar.firstChild.style.width = Math.round(fr * 100) + "%"; bar.firstChild.style.background = window.RG(fr);
      tot.append(el("div", null, el("span", { text: l }), el("b", { text: t[k] + u }), bar, el("small", { text: "Ziel " + tg[k] + u })));
    }
    box.append(el("p", { class: "muted small first", text: "Ziel heute: " + n.label }), tot);
    const ta = el("textarea", { class: "food-in", placeholder: "Was hast du gegessen?", "aria-label": "Was hast du gegessen?", rows: "2" });
    const miss = el("p", { class: "food-miss hidden" });
    const add = el("button", { type: "button", class: "primary", text: "Eintragen" });
    add.addEventListener("click", () => {
      const r = window.FOOD.parse(ta.value);
      if (r.items.length) {
        const all = foodOf(d); all.push({ at: Date.now(), text: ta.value.trim(), items: r.items });
        localStorage.setItem(foodKey(d), JSON.stringify(all)); pushFood(d);
      }
      if (r.miss.length) { ta.value = r.miss.join(", "); }
      clear(box); renderFuel(s, box);
      if (r.miss.length) { const m = box.querySelector(".food-miss"); m.textContent = "Nicht erkannt: " + r.miss.join(", ") + ". Schreib es mit Menge, z. B. „150 g Reis“, oder als bekanntes Lebensmittel."; m.classList.remove("hidden"); box.querySelector(".food-in").value = r.miss.join(", "); }
      renderMinis(d, todaySession || planned(d));
    });
    box.append(ta);
    if (!list.length) box.append(el("p", { class: "food-ex", text: "Zum Beispiel: 2 Eier, 80 g Haferflocken, 1 Banane, 300 ml Milch" }));
    box.append(miss, add);
    if (list.length) {
      const ul = el("ul", { class: "food-list" });
      list.forEach((e, i) => {
        const k = e.items.reduce((a, x) => a + x.kcal, 0), pr = e.items.reduce((a, x) => a + x.p, 0);
        const del = el("button", { type: "button", class: "food-del", text: "×", "aria-label": "Eintrag löschen" });
        del.addEventListener("click", () => { const all = foodOf(d); all.splice(i, 1); localStorage.setItem(foodKey(d), JSON.stringify(all)); pushFood(d); clear(box); renderFuel(s, box); renderMinis(d, todaySession || planned(d)); });
        ul.append(el("li", null, el("div", null, document.createTextNode(e.text), el("small", { text: e.items.map((x) => x.food + " " + x.g + " g").join(" · ") })), el("span", { class: "fk", text: k + " kcal · " + pr + " g P" }), del));
      });
      box.append(el("h3", { class: "gh", text: "Heute gegessen" }), ul);
    }
    const ul = el("ul", { class: "lines" });
    const rideDay = s.kind === "ride" || s.kind === "ride+gym" || s.kind === "test";
    if (rideDay && s.mins) {
      const m = s.mins;
      ul.append(el("li", { text: m < 75 ? "Auf dem Rad: Wasser + Elektrolyte; an Intervalltagen sind Kohlenhydrate gut." : m <= 120 ? "Auf dem Rad: 30–60 g Kohlenhydrate pro Stunde." : "Auf dem Rad: 70–90 g Kohlenhydrate pro Stunde (Drink, Gels, Bananen, Reiskuchen)." }));
      ul.append(el("li", { text: "Danach innerhalb von 2 h: 40 g Eiweiß plus eine ordentliche Portion Kohlenhydrate." }));
    }
    ul.append(el("li", { text: "Eiweiß auf 4 Portionen à 35–45 g verteilen. Kreatin 3–5 g, egal wann." }));
    box.append(el("h3", { class: "gh", text: "Tipps" }), ul);
  }
  function macro(l, v, u) { return el("div", { class: "macro-i" }, el("div", { class: "tile-label", text: l }), el("div", { class: "macro-v", text: v + " " + u })); }

  function renderSleep(d, box) {
    const w = S.wellness[d];
    if (!w || !w.sleepSecs) { box.append(el("p", { class: "muted", text: "Für letzte Nacht ist noch kein Schlaf da. Abgeglichen wird um 06:30, 09:30, 13:00 und 22:00 Uhr." })); return; }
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
    ms.append(el("div", { class: "mini-k", text: "Letzte Nacht" }));
    if (w && w.sleepSecs) {
      const h = w.sleepSecs / 3600;
      ms.append(el("div", { class: "mini-v " + (h < P.rules.sleepMinH ? "v-bad" : h < 7.5 ? "v-warn" : "v-good"), text: hm(w.sleepSecs / 60) }));
      const bar = sleepBar(w); if (bar) ms.append(bar); else ms.append(el("div", { class: "mini-s", text: "geschlafen" }));
    } else ms.append(el("div", { class: "mini-v", text: "–" }), el("div", { class: "mini-s", text: "noch nicht synchronisiert" }));
    const mf = clear($("mini-fuel"));
    const n = fuelFor(s), t = foodTotals(d), any = foodOf(d).length;
    mf.append(el("div", { class: "mini-k", text: any ? "Essen heute" : "Essen heute · tippen zum Eintragen" }));
    const row = el("div", { class: "mini-fuel-bar" });
    for (const [k, l, u, tgv] of [["kcal", "kcal", "", n.kcal], ["p", "Eiweiß", " g", n.protein], ["c", "Kohlenh.", " g", n.carbs], ["f", "Fett", " g", n.fat]]) {
      const tg = mid(tgv), fr = tg ? Math.min(1, t[k] / tg) : 0;
      const bar = el("div", { class: "fbar" }, el("i")); bar.firstChild.style.width = Math.round(fr * 100) + "%"; bar.firstChild.style.background = window.RG(fr);
      row.append(el("div", null, el("b", { text: any ? String(t[k]) : "0" }), bar, el("span", { text: l }), el("span", { text: "von " + tg + u })));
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
  function openSleep() { openDetail("Letzte Nacht", (b) => renderSleep(today(), b)); }
  function openFuel() { openDetail("Essen heute", (b) => renderFuel(todaySession || planned(today()), b)); }
  function openGuide() { renderGuide(); openSheet("guide"); }

  // ------------------------------------------------------------ activities: last one on Today, toast for new ones
  const isRideAct = (a) => /Ride/.test(a.type || "");
  const isGymAct = (a) => /Weight|Strength|Workout/.test(a.type || "");
  function actLine(a) {
    const bits = [hm((a.moving_time || a.elapsed_time || 0) / 60)];
    if (isRideAct(a) && a.distance) bits.push(round(a.distance / 1000, 1) + " km");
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
    const when = d === today() ? "Heute" : d === addDays(today(), -1) ? "Gestern" : fmtDate(d);
    clear(b).append(el("span", { class: "la-i" + (isRideAct(a) ? " ride" : "") }, actIcon(a)),
      el("span", { class: "la-t" }, el("span", { class: "mini-k", text: "Letzte Einheit · " + when }), el("b", { text: a.name || a.type }), el("span", { class: "mini-s", text: actLine(a) })),
      Number.isFinite(Number(a.icu_training_load)) && a.icu_training_load !== null ? el("span", { class: "la-load" }, el("b", { text: String(a.icu_training_load) }), el("span", { text: "Last" })) : "");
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
  let toastT = null;
  function showToast(text, id) {
    const t = $("toast"); t.textContent = text; t.dataset.id = id || ""; t.classList.remove("hidden");
    clearTimeout(toastT); toastT = setTimeout(hideToast, 8000);
  }
  function hideToast() { $("toast").classList.add("hidden"); }
  function openActivity(id) {
    const a = S.activities.find((x) => String(x.id) === String(id));
    if (!a) return;
    if (isRideAct(a)) openRide(a); else openOtherAct(a);
  }

  // ------------------------------------------------------------ cycling tab
  function renderCycling() {
    const t = today(), mon = mondayOf(t);
    const rides = S.activities.filter(isRideAct);
    const wk = rides.filter((a) => (a.start_date_local || "").slice(0, 10) >= mon);
    const sum = (arr, f) => arr.reduce((x, a) => x + (f(a) || 0), 0);
    const r28 = rides.filter((a) => (a.start_date_local || "").slice(0, 10) >= addDays(t, -27));
    const kg = (lastWith(t, "weight") || {}).v || 79;
    clear($("cyc-tiles")).append(
      tile("Diese Woche", hm(sum(wk, (a) => a.moving_time) / 60), "", `${round(sum(wk, (a) => a.distance) / 1000, 0)} km · Last ${sum(wk, (a) => a.icu_training_load)}`, "v-blue"),
      tile("Letzte 4 Wochen", hm(sum(r28, (a) => a.moving_time) / 60), "", `${r28.length} Fahrten · ${round(sum(r28, (a) => a.distance) / 1000, 0)} km`, "v-white"),
      tile("FTP", ftp(), "W", round(ftp() / kg, 2) + " W/kg", "v-blue"),
      tile("Längste (4 Wo.)", r28.length ? hm(Math.max(...r28.map((a) => a.moving_time || 0)) / 60) : "–", "", "Ziel: 4 h+", "v-good"));
    const box = clear($("ride-list"));
    if (!rides.length) box.append(el("p", { class: "muted card", text: "Keine Fahrten in den letzten 4 Monaten." }));
    let curMonth = "";
    for (const a of rides.slice(0, 12)) {
      const d = (a.start_date_local || "").slice(0, 10);
      const m = parse(d).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
      if (m !== curMonth) { curMonth = m; box.append(el("div", { class: "list-h", text: m })); }
      const row = el("button", { type: "button", class: "card ride-row" },
        el("span", { class: "rr-d" }, el("b", { text: String(parse(d).getDate()) }), el("span", { text: parse(d).toLocaleDateString("de-DE", { weekday: "short" }) })),
        el("span", { class: "rr-t" }, el("b", { text: a.name || a.type }), el("span", { class: "mini-s", text: [hm((a.moving_time || 0) / 60), a.distance ? round(a.distance / 1000, 1) + " km" : null, a.trainer || /Virtual/.test(a.type) ? "Rolle" : "draußen"].filter(Boolean).join(" · ") })),
        el("span", { class: "rr-n" }, el("b", { class: "v-blue", text: a.icu_weighted_avg_watts ? a.icu_weighted_avg_watts + " W" : "–" }), el("span", { text: a.icu_training_load != null ? "Last " + a.icu_training_load : "" })));
      row.addEventListener("click", () => openRide(a));
      box.append(row);
    }
    renderZones();
    ensureBike();
    renderBikeKm(rides);
  }

  // total distance on the bike: intervals.icu gear if there is a bike, else all rides on intervals.icu
  let bikeKmBusy = false;
  function stravaBike() {
    const t = today();
    for (let i = 0; i < 30; i++) { const w = S.wellness[addDays(t, -i)]; if (w && w.BikeKm != null) return { km: w.BikeKm, h: w.BikeHours, n: w.BikeRides }; }
    return null;
  }
  function showBikeKm(c) {
    const box = $("bike-km");
    const sv = (localStorage.getItem("coach.bikeMode") || autoBikeMode()) === "outdoor" ? stravaBike() : null;
    if (sv) {
      box.querySelector("span").textContent = "Auf dem Rad · Strava";
      box.querySelector("b").textContent = Math.round(sv.km).toLocaleString("de-DE") + " km";
      box.querySelector("small").textContent = [sv.h != null ? Math.round(sv.h).toLocaleString("de-DE") + " h" : null, sv.n != null ? sv.n + " Fahrten" : null, "gesamt"].filter(Boolean).join(" · ");
      return;
    }
    box.querySelector("span").textContent = "Auf dem Rad";
    box.querySelector("b").textContent = c ? Math.round(c.km).toLocaleString("de-DE") + " km" : "–";
    box.querySelector("small").textContent = !c ? "" : c.src === "gear" ? c.name || "Rad" : "alle Fahrten" + (c.since ? " seit " + fmtDate(c.since, { month: "short", year: "numeric" }) : "");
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
  async function openRide(a) {
    $("ride-title").textContent = a.name || "Ride";
    const d = (a.start_date_local || "").slice(0, 10);
    $("ride-sub").textContent = fmtDate(d, { weekday: "long", day: "numeric", month: "long" }) + " · " + (a.start_date_local || "").slice(11, 16) + (a.trainer || /Virtual/.test(a.type) ? " · Rolle" : " · draußen");
    const body = clear($("ride-body"));
    body.append(el("p", { class: "muted", text: "Lade Fahrt…" }));
    openSheet("ride");
    let R;
    try { R = await fetchRide(a.id); } catch (e) { clear(body).append(el("p", { class: "error", text: "Die Fahrt konnte nicht von intervals.icu geladen werden. Prüf deine Verbindung und versuch es noch einmal." })); return; }
    const A = R.act || a, st = R.st;
    clear(body);
    const f = A.icu_ftp || ftp();
    const grid = el("div", { class: "stats" });
    grid.append(
      stat("Zeit", hm((A.moving_time || 0) / 60), "", "v-white"),
      stat("Strecke", A.distance ? round(A.distance / 1000, 1) : null, "km", "v-white"),
      stat("Last", A.icu_training_load, "", "v-blue"),
      stat("Ø Leistung", A.icu_average_watts, "W", "v-blue"),
      stat("Norm. Leistung", A.icu_weighted_avg_watts, "W", "v-blue"),
      stat("Intensität", A.icu_intensity != null ? Math.round(A.icu_intensity) : null, "%", A.icu_intensity > 90 ? "v-warn" : "v-blue"),
      stat("Ø Puls", A.average_heartrate != null ? Math.round(A.average_heartrate) : null, "bpm", "v-hr"),
      stat("Max. Puls", A.max_heartrate, "bpm", "v-hr"),
      stat("Trittfrequenz", A.average_cadence != null ? Math.round(A.average_cadence) : null, "rpm", "v-white"),
      stat("Kalorien", A.calories, "kcal", "v-warn"),
      stat("Höhenmeter", A.total_elevation_gain != null ? Math.round(A.total_elevation_gain) : null, "m", "v-white"),
      stat("Kohlenhydrate", A.carbs_used, "g", "v-warn"));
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
    if (pz.some((z) => z.secs)) body.append(zoneBars("Zeit in Leistungszonen", pz.map((z, i) => ({ k: pzl[i] || z.id, s: z.secs })), "pz"));
    const hz = A.icu_hr_zone_times || [];
    if (hz.some((x) => x)) body.append(zoneBars("Zeit in Pulszonen", hz.map((x, i) => ({ k: "Z" + (i + 1), s: x })), "hz"));

    // best efforts in this ride
    const c = R.curve;
    if (c && c.secs && c.watts) {
      const best = (sec) => { const i = c.secs.indexOf(sec); return i >= 0 ? c.watts[i] : null; };
      const row = el("div", { class: "stats bests" });
      for (const [lab, sec] of [["5 s", 5], ["1 min", 60], ["5 min", 300], ["20 min", 1200], ["60 min", 3600]]) { const v = best(sec); if (v) row.append(stat(lab, v, "W", sec >= 1200 ? "v-blue" : sec >= 300 ? "v-good" : "v-warn")); }
      if (row.childNodes.length) body.append(el("h3", { class: "gh", text: "Beste Leistung in dieser Fahrt" }), row);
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
      t.append(tb); body.append(el("h3", { class: "gh", text: "Intervalle" }), t);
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
    if (A.description && !/^\s*$/.test(A.description)) body.append(el("h3", { class: "gh", text: "Notizen" }), el("p", { class: "small pre", text: A.description }));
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
        stat("Zeit", hm((a.moving_time || a.elapsed_time || 0) / 60), "", "v-white"),
        stat("Ø Puls", a.average_heartrate != null ? Math.round(a.average_heartrate) : null, "bpm", "v-hr"),
        stat("Max. Puls", a.max_heartrate, "bpm", "v-hr"),
        stat("Last", a.icu_training_load, "", "v-blue"),
        stat("Kalorien", a.calories, "kcal", "v-warn")));
      const sets = parseBevel(a.description || "");
      if (sets.length) {
        for (const ex of sets) {
          const vol = ex.sets.reduce((x, s2) => x + (s2.kg || 0) * (s2.reps || 0), 0);
          b.append(el("div", { class: "ex" }, el("div", { class: "ex-h" }, el("b", { text: ex.name }), vol ? el("span", { class: "v-blue", text: Math.round(vol) + " kg" }) : null),
            el("div", { class: "chips" }, ...ex.sets.map((s2) => el("span", { class: "chip", text: s2.kg != null ? `${String(s2.kg).replace(".", ",")} kg × ${s2.reps}` : s2.raw })))));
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
      } else { cur = { name: line.split(" · ")[0], sets: [] }; out.push(cur); }
    }
    return out.filter((e) => e.sets.length);
  }
  function renderGymRecent() {
    const box = $("gym-recent"); if (!box) return;
    clear(box);
    const list = S.activities.filter(isGymAct).slice(0, 6);
    if (!list.length) { box.append(el("p", { class: "muted small", text: "Keine Gym-Einheiten in den letzten 4 Monaten." })); return; }
    for (const a of list) {
      const d = (a.start_date_local || "").slice(0, 10);
      const sets = parseBevel(a.description || "");
      const vol = sets.reduce((x, e) => x + e.sets.reduce((y, s2) => y + (s2.kg || 0) * (s2.reps || 0), 0), 0);
      const row = el("button", { type: "button", class: "ride-row gym-row" },
        el("span", { class: "rr-d" }, el("b", { text: String(parse(d).getDate()) }), el("span", { text: parse(d).toLocaleDateString("de-DE", { month: "short" }) })),
        el("span", { class: "rr-t" }, el("b", { text: a.name || "Gym" }), el("span", { class: "mini-s", text: `${hm((a.moving_time || 0) / 60)} · ${sets.length} Übungen` })),
        el("span", { class: "rr-n" }, el("b", { class: "v-blue", text: vol ? (vol >= 1000 ? round(vol / 1000, 1) + " t" : Math.round(vol) + " kg") : "–" }), el("span", { text: "Volumen" })));
      row.addEventListener("click", () => openOtherAct(a));
      box.append(row);
    }
  }

  // ------------------------------------------------------------ 3D heroes (loaded only when Cycling or Gym is opened)
  let sceneMod = null, bike3d = null, bikeMode = null, athlete3d = null, athleteKey = "";
  function scenes() {
    if (!sceneMod) sceneMod = import("./scene3d.js?v=" + BUILD).catch(() => null);
    return sceneMod;
  }
  function autoBikeMode() {
    const r = S.activities.find(isRideAct);
    return r && (r.trainer || /Virtual/.test(r.type || "")) ? "indoor" : r ? "outdoor" : "indoor";
  }
  async function ensureBike() {
    const mode = localStorage.getItem("coach.bikeMode") || autoBikeMode();
    for (const b of $("bike-mode").querySelectorAll("button")) b.classList.toggle("on", b.dataset.v === mode);
    if (window.OS && window.OS.placeKnob) window.OS.placeKnob($("bike-mode"));
    if (bike3d && bikeMode === mode) return;
    const M = await scenes(); if (!M) { $("bike3d").classList.add("hidden"); return; }
    try { if (bike3d) bike3d.dispose(); bike3d = M.mountBike($("bike3d"), { indoor: mode === "indoor", model: "vendor/models/grizl.glb?v=" + BUILD }); bikeMode = mode; }
    catch (e) { $("bike3d").classList.add("hidden"); }
  }

  // muscle groups from exercise names (English plan names and German Bevel names)
  const MUSCLE_RX = [
    ["chest", /chest|bench|brust|fly|flys|pec|bankdr/i],
    ["shoulders", /shoulder|military|lateral|seitheb|schulter|overhead press|face pull|rear delt|delt|frontheb/i],
    ["triceps", /tricep|trizep|pushdown|dip|french/i],
    ["biceps", /curl|bizep|bicep/i],
    ["back", /row|rudern|pulldown|latzug|pull-?up|klimmz|\blat\b|back|rücken|pullover/i],
    ["forearms", /hammer|forearm|unterarm|wrist/i],
    ["core", /core|plank|crunch|\babs?\b|bauch|leg raise|beinheb|russian|pallof|hollow/i]
  ];
  const MUSCLE_NAME = { chest: "Brust", shoulders: "Schultern", triceps: "Trizeps", biceps: "Bizeps", back: "Rücken", forearms: "Unterarme", core: "Rumpf" };
  function musclesOf(name) { return MUSCLE_RX.filter(([, rx]) => rx.test(name)).map(([k]) => k); }
  function gymFocus() {
    // today's gym session, or the next one in the coming week
    for (let i = 0; i < 8; i++) {
      const d = addDays(today(), i), s = i === 0 ? decide(d).s : planned(d);
      if (s.gym && P.gym[s.gym]) return { d, i, s, G: P.gym[s.gym] };
    }
    return null;
  }
  async function ensureAthlete(targets) {
    const kg = (lastWith(today(), "weight") || {}).v || 78;
    const key = kg + "|" + targets.join(",");
    if (athlete3d && athleteKey === key) return;
    if (athlete3d && athleteKey.split("|")[0] === String(kg)) { athlete3d.setTargets(targets); athleteKey = key; return; }
    const M = await scenes(); if (!M) { $("athlete3d").classList.add("hidden"); return; }
    try { if (athlete3d) athlete3d.dispose(); athlete3d = M.mountAthlete($("athlete3d"), { weight: kg, height: 1.84, targets }); athleteKey = key; }
    catch (e) { $("athlete3d").classList.add("hidden"); }
  }
  function renderGymHero() {
    const f = gymFocus();
    const targets = f ? [...new Set(f.G.items.flatMap(([n]) => musclesOf(n)))] : [];
    $("gym-when").textContent = !f ? "Diese Woche kein Gym" : f.i === 0 ? "Heute · " + f.G.name.split(" · ")[0] : (f.i === 1 ? "Morgen" : fmtDate(f.d, { weekday: "long" })) + " · " + f.G.name.split(" · ")[0];
    $("gym-title").textContent = f ? (f.G.name.split(" · ")[1] || f.G.name).replace("Upper strength + core", "Upper + core") : "Rest";
    clear($("gym-targets")).append(...targets.map((t) => el("span", { class: "chip c-watt", text: MUSCLE_NAME[t] })));
    ensureAthlete(targets);
    // session card
    $("tc-name").textContent = f ? f.G.name + (f.s.sets ? ` · ${f.s.sets} sets` : "") : "Free session";
    const saved = gymWeights();
    let sets = 0, vol = 0;
    if (f) for (const [name, reps, start, n] of f.G.items) {
      const ns = Math.min(n || 3, f.s.sets || 3); sets += ns;
      const w = saved[f.s.gym + ":" + name] != null ? saved[f.s.gym + ":" + name] : start;
      const r = String(reps).split(/[–-]/).map(Number); const mid = r.length > 1 ? (r[0] + r[1]) / 2 : r[0];
      if (typeof w === "number" && mid) vol += w * mid * ns;
    }
    clear($("tc-stats")).append(
      statMini("Übungen", f ? f.G.items.length : "–", "v-white"),
      statMini("Sätze", sets || "–", "v-blue"),
      statMini("Geplantes Volumen", vol ? (vol >= 1000 ? round(vol / 1000, 1) + " t" : Math.round(vol) + " kg") : "–", "v-good"));
    renderTimer();
  }
  function statMini(k, v, c) { return el("div", { class: "tcs" }, el("b", { class: c, text: String(v) }), el("span", { text: k })); }

  // session timer (kept on this device, survives closing the app)
  const TK = "coach.gymTimer";
  const timerState = () => { try { return JSON.parse(localStorage.getItem(TK) || "null") || { acc: 0, start: null }; } catch (e) { return { acc: 0, start: null }; } };
  let timerTick = null;
  function renderTimer() {
    const t = timerState(), ms = t.acc + (t.start ? Date.now() - t.start : 0), sec = Math.floor(ms / 1000);
    $("tc-time").textContent = `${pad(Math.floor(sec / 3600))}:${pad(Math.floor(sec / 60) % 60)}:${pad(sec % 60)}`;
    $("tc-go").textContent = t.start ? "❚❚" : "▶"; $("tc-go").setAttribute("aria-label", t.start ? "Pause" : "Start");
    $("tc-state").textContent = t.start ? "running" : ms ? "paused" : "";
    clearInterval(timerTick);
    if (t.start) timerTick = setInterval(() => { if (visible("tab-gym")) renderTimer(); }, 1000);
  }
  function timerToggle() { const t = timerState(); if (t.start) { t.acc += Date.now() - t.start; t.start = null; } else t.start = Date.now(); localStorage.setItem(TK, JSON.stringify(t)); renderTimer(); }
  function timerStop() {
    const b = $("tc-stop");
    if (!b.classList.contains("arm")) { b.classList.add("arm"); setTimeout(() => b.classList.remove("arm"), 2500); return; }
    b.classList.remove("arm"); localStorage.removeItem(TK); renderTimer();
  }

  // rest timer between sets (end time kept on this device, so it survives switching apps)
  const RK = "coach.rest";
  const restState = () => { try { return JSON.parse(localStorage.getItem(RK) || "null") || { len: 90, end: null }; } catch (e) { return { len: 90, end: null }; } };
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
    } catch (e) { /* no sound: the card still flashes */ }
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  }
  function renderRest() {
    const r = restState(), left = r.end ? Math.max(0, Math.ceil((r.end - Date.now()) / 1000)) : r.len;
    const running = !!r.end && left > 0;
    if (r.end && left <= 0) { const late = Date.now() - r.end; r.end = null; saveRest(r); if (late < 60000) { flashRest(); beep(); } }
    $("rest-time").textContent = mmss(running ? left : r.len);
    $("rest-go").textContent = running ? "■" : "▶"; $("rest-go").setAttribute("aria-label", running ? "Stop rest" : "Start rest");
    $("rest-state").textContent = running ? "resting" : "";
    $("rest-bar").style.width = running ? (100 * left / r.len).toFixed(1) + "%" : "0%";
    $("rest-card").classList.toggle("running", running);
    for (const b of $("rest-presets").children) b.classList.toggle("on", Number(b.dataset.s) === r.len);
    const pill = $("rest-pill");
    pill.textContent = running ? "Rest " + mmss(left) : "";
    pill.classList.toggle("hidden", !running || !visible("tab-gym") || restCardVisible);
    clearInterval(restTick);
    if (running) restTick = setInterval(renderRest, 250);
  }
  function flashRest() {
    const c = $("rest-card"); c.classList.remove("flash"); void c.offsetWidth; c.classList.add("flash");
    showToast("Pause vorbei. Nächster Satz!", null);
  }
  function restToggle() {
    const r = restState();
    if (r.end && r.end > Date.now()) r.end = null; else r.end = Date.now() + r.len * 1000;
    saveRest(r);
    try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch (e) { /* ignore */ }
    renderRest();
  }
  function restPreset(sec) { const r = restState(); r.len = sec; if (r.end && r.end > Date.now()) r.end = Date.now() + sec * 1000; saveRest(r); renderRest(); }
  function restPlus() { const r = restState(); if (r.end && r.end > Date.now()) r.end += 15000; else { r.len = Math.min(600, r.len + 15); } saveRest(r); renderRest(); }

  // exercise order per program, changed by dragging the handle (kept on this device)
  const OK = "coach.gymOrder";
  const gymOrders = () => { try { return JSON.parse(localStorage.getItem(OK) || "{}"); } catch (e) { return {}; } };
  function orderedItems(g) {
    const items = P.gym[g].items, ord = gymOrders()[g];
    if (!ord) return items;
    const pos = (n) => { const i = ord.indexOf(n); return i < 0 ? 999 : i; };
    return items.slice().sort((x, y) => pos(x[0]) - pos(y[0]));
  }
  function dragRows(tb, g) {
    tb.addEventListener("pointerdown", (e) => {
      const h = e.target.closest(".drag"); if (!h) return;
      e.preventDefault();
      const row = h.closest("tr"); row.classList.add("dragging");
      const move = (ev) => {
        const rows = [...tb.children].filter((r) => r !== row);
        let before = null;
        for (const r of rows) { const b = r.getBoundingClientRect(); if (ev.clientY < b.top + b.height / 2) { before = r; break; } }
        if (before !== row.nextSibling) tb.insertBefore(row, before);
      };
      const up = () => {
        window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
        row.classList.remove("dragging");
        const o = gymOrders(); o[g] = [...tb.children].map((r) => r.dataset.n);
        const def = P.gym[g].items.map((i) => i[0]);
        if (o[g].join("|") === def.join("|")) delete o[g];
        localStorage.setItem(OK, JSON.stringify(o)); renderGym();
      };
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
    });
  }

  function gymSessions() {
    return S.activities.filter(isGymAct).map((a) => {
      const ex = parseBevel(a.description || "");
      return { a, d: (a.start_date_local || "").slice(0, 10), ex, vol: ex.reduce((x, e) => x + e.sets.reduce((y, s2) => y + (s2.kg || 0) * (s2.reps || 0), 0), 0) };
    });
  }
  function renderGymStats() {
    const ss = gymSessions(), mon = mondayOf(today());
    const pts = [];
    for (let w = 7; w >= 0; w--) {
      const m = addDays(mon, -7 * w), e = addDays(m, 6);
      const v = ss.filter((x) => x.d >= m && x.d <= e).reduce((t, x) => t + x.vol, 0);
      pts.push({ d: m, v: v / 1000 });
    }
    lineChart("gym-chart", [{ name: "Volume", cls: "c1", pts }], { min: 0, area: true, h: 140, fmt: (v) => round(v, 1) + " t", xl: (p) => fmtDate(p.d, { day: "numeric", month: "short" }), xt: (p) => "Week of " + fmtDate(p.d, { day: "numeric", month: "short" }) });
    // sets per muscle group in the last 4 weeks
    const cnt = {}; for (const k in MUSCLE_NAME) cnt[k] = 0;
    for (const x of ss.filter((x) => x.d >= addDays(today(), -27))) for (const e of x.ex) for (const m of musclesOf(e.name)) cnt[m] += e.sets.length;
    const rows = Object.keys(MUSCLE_NAME).map((k) => ({ k: MUSCLE_NAME[k], s: cnt[k] })).sort((a, b) => b.s - a.s);
    const box = clear($("gym-muscles"));
    if (!rows.some((r) => r.s)) { box.append(el("p", { class: "muted small", text: "Keine Gym-Sätze in den letzten 4 Wochen." })); return; }
    const max = Math.max(...rows.map((r) => r.s));
    rows.forEach((r) => {
      const bar = el("span", { class: "zb-bar mz" }); bar.style.width = (100 * r.s / max).toFixed(1) + "%";
      box.append(el("div", { class: "zb" }, el("span", { class: "zb-k", text: r.k }), el("span", { class: "zb-track" }, bar), el("span", { class: "zb-v", text: r.s ? r.s + " Sätze" : "–" })));
    });
  }

  // ------------------------------------------------------------ render: week
  const isRide = (a) => /Ride/.test(a.type || "");
  function actsOn(d) { return S.activities.filter((a) => (a.start_date_local || "").slice(0, 10) === d); }

  let selDay = null;
  function kindIcon(s) {
    return s.kind === "test" ? "test" : s.kind === "rest" || s.kind === "free" ? "rest" : s.kind === "gym" ? "gym" : s.kind === "run" ? "run" : hasBike(s) ? "bike" : "gym";
  }
  function pillText(s) {
    return s.kind === "test" ? "test" : s.hard && s.mins >= 150 ? "long" : s.hard ? "key ride" : s.kind === "rest" ? "rest" : s.kind === "gym" ? "gym" : s.kind === "run" ? "run / cardio" : s.kind === "free" ? "free" : "easy";
  }
  // ------------------------------------------------------------ plan: the week as a list, drag a row by its grip to swap two days
  let openRow = null;
  const GRIP = '<svg viewBox="0 0 10 16"><circle cx="2.5" cy="2.5" r="1.6"/><circle cx="7.5" cy="2.5" r="1.6"/><circle cx="2.5" cy="8" r="1.6"/><circle cx="7.5" cy="8" r="1.6"/><circle cx="2.5" cy="13.5" r="1.6"/><circle cx="7.5" cy="13.5" r="1.6"/></svg>';
  function weekDays() { const mon = addDays(mondayOf(today()), 7 * S.weekOffset); return Array.from({ length: 7 }, (_, i) => addDays(mon, i)); }
  const movable = (d) => d >= today() && !actsOn(d).length;
  function renderWeek() {
    const days = weekDays(), mon = days[0];
    const w = weekRow(mon);
    $("week-label").textContent = `${fmtDate(mon, { day: "numeric", month: "short" })} – ${fmtDate(days[6], { day: "numeric", month: "short" })}` + (w && w.easy ? " · leichte Woche" : "");
    const list = clear($("wk-list"));
    let plannedMin = 0, doneMin = 0, load = 0, changed = 0, canMove = 0;
    for (const d of days) {
      const isT = d === today();
      const s = isT ? decide(d).s : planned(d);
      if (s.mins) plannedMin += s.mins;
      const acts = actsOn(d);
      for (const a of acts) { doneMin += (a.moving_time || a.elapsed_time || 0) / 60; load += a.icu_training_load || 0; }
      const ds = doneState(d, s), mv = movable(d);
      if (swapOf(d) && d >= today()) changed++;
      if (mv) canMove++;
      const row = el("div", { class: ["wk-row", isT ? "today" : "", ds.state === "ok" ? "isdone" : "", d < today() ? "past" : "", s.hard ? "hard" : ""].filter(Boolean).join(" "), "data-d": d });
      if (mv) row.dataset.mv = "1";
      const grip = el("button", { type: "button", class: "wk-grip", "aria-label": "Ziehen zum Verschieben: " + s.title });
      grip.innerHTML = GRIP; // constant markup only
      if (!mv) grip.disabled = true;
      const a0 = acts.find(isRideAct) || acts[0];
      const sub = a0 ? "Ist: " + (a0.distance ? round(a0.distance / 1000, 1) + " km · " : "") + hm((a0.moving_time || a0.elapsed_time || 0) / 60)
        : s.swapped ? (s.mins ? hm(s.mins) + " · " : "") + "geändert" : s.mins ? hm(s.mins) : "";
      const t = el("button", { type: "button", class: "wk-t", "aria-expanded": openRow === d ? "true" : "false" }, el("b", { text: s.title }), sub ? el("small", { class: s.swapped && !a0 ? "mv" : "", text: sub }) : null);
      t.addEventListener("click", () => { openRow = openRow === d ? null : d; renderWeek(); });
      const c = el("span", { class: "wk-c" + (ds.state === "ok" ? " on" : "") }); if (ds.state === "ok") c.append(icon("check"));
      row.append(grip, el("div", { class: "wk-d" }, el("b", { text: parse(d).toLocaleDateString("de-DE", { weekday: "short" }).replace(".", "") }), el("span", { text: parse(d).getDate() + "." + (parse(d).getMonth() + 1) + "." })), t, c);
      if (openRow === d) {
        const x = el("div", { class: "wk-x" });
        const ul = el("ul", { class: "lines" });
        if (s.adjusted) ul.append(el("li", { class: "adj", text: s.adjusted }));
        for (const l of s.lines) ul.append(el("li", { text: l }));
        x.append(ul);
        for (const a of acts) x.append(el("div", { class: "done" }, el("span", { class: "check", text: "✓" }), el("span", { text: `${a.name || a.type} · ${hm((a.moving_time || a.elapsed_time || 0) / 60)}${a.icu_training_load ? " · " + a.icu_training_load + " Last" : ""}` })));
        if (d >= today() && ds.state !== "ok") x.append(moBtn("Training ändern", "sheet-btn", () => openSwap(d)));
        row.append(x);
      }
      list.append(row);
    }
    const hint = clear($("wk-hint"));
    if (canMove > 1 && !localStorage.getItem("coach.dragHint")) hint.append(document.createTextNode("Halte den Griff ⠿ links und zieh die Einheit auf einen anderen Tag."));
    if (changed) { const r = el("button", { type: "button", class: "wk-reset", text: "Woche wie geplant" }); r.addEventListener("click", () => { for (const d of days) if (d >= today()) localStorage.removeItem(LS.swap(d)); showToast("Woche zurück auf den Plan."); renderAll(); }); hint.append(r); }
    clear($("week-sum")).append(
      el("span", {}, el("b", { text: hm(plannedMin) }), document.createTextNode("geplant")),
      el("span", {}, el("b", { text: hm(doneMin) }), document.createTextNode("erledigt")),
      el("span", {}, el("b", { text: String(Math.round(load)) }), document.createTextNode("Last")));
    renderAvail();
    renderRecent();
  }
  /** swap whatever two days currently show (works with earlier changes too) */
  function exchange(a, b) {
    const code = (d) => { const o = swapOf(d); return o ? o.to : "day:" + d; };
    const ca = code(a), cb = code(b);
    const put = (d, c) => { if (c === "day:" + d) localStorage.removeItem(LS.swap(d)); else localStorage.setItem(LS.swap(d), JSON.stringify({ to: c, at: Date.now() })); };
    put(a, cb); put(b, ca);
  }
  (function dragWeek() {
    const list = $("wk-list");
    let dr = null;
    list.addEventListener("pointerdown", (e) => {
      const g = e.target.closest(".wk-grip"); if (!g || g.disabled) return;
      e.preventDefault();
      const row = g.closest(".wk-row");
      dr = { row, y0: e.clientY, over: null };
      row.classList.add("dragging");
      try { g.setPointerCapture(e.pointerId); } catch (x) { /* fine */ }
    });
    list.addEventListener("pointermove", (e) => {
      if (!dr) return;
      e.preventDefault();
      dr.row.style.transform = `translateY(${e.clientY - dr.y0}px)`;
      let over = null;
      for (const r of list.querySelectorAll(".wk-row[data-mv]")) {
        if (r === dr.row) continue;
        const b = r.getBoundingClientRect();
        if (e.clientY >= b.top && e.clientY <= b.bottom) over = r;
      }
      if (over !== dr.over) { if (dr.over) dr.over.classList.remove("drop"); if (over) over.classList.add("drop"); dr.over = over; }
    });
    const end = () => {
      if (!dr) return;
      const { row, over } = dr; dr = null;
      row.classList.remove("dragging"); row.style.transform = "";
      if (!over) return;
      over.classList.remove("drop");
      const a = row.dataset.d, b = over.dataset.d;
      exchange(a, b);
      localStorage.setItem("coach.dragHint", "1");
      openRow = null;
      showToast(`Getauscht: ${fmtDate(a, { weekday: "long" })} und ${fmtDate(b, { weekday: "long" })}.`);
      renderAll();
    };
    list.addEventListener("pointerup", end);
    list.addEventListener("pointercancel", end);
  })();

  // ------------------------------------------------------------ time off: list, add, remove
  let avMode = "nobike";
  function renderAvail() {
    const box = clear($("avail-list"));
    const upcoming = S.avail.filter((a) => a.to >= addDays(today(), -14));
    if (!upcoming.length) box.append(el("p", { class: "muted small", text: "Nichts geplant." }));
    for (const a of upcoming) {
      const row = el("div", { class: "av-row" },
        el("div", {}, el("strong", { text: `${fmtDate(a.from)} – ${fmtDate(a.to)}` }), el("div", { class: "small", text: MODES[a.mode] + (a.name && !/^Coach:/.test(a.name) ? ` · ${a.name}` : "") })));
      const del = el("button", { type: "button", class: "av-del", text: "Entfernen" });
      del.addEventListener("click", async () => {
        if (!del.classList.contains("arm")) { del.classList.add("arm"); del.textContent = "Zum Entfernen noch mal tippen"; return; }
        del.disabled = true; del.textContent = "Removing…";
        try { await api(`/events/${a.id}`, { method: "DELETE" }); await load(); renderAll(); }
        catch (e) { del.disabled = false; del.textContent = "Entfernen"; $("av-err").textContent = "Entfernen hat nicht geklappt: intervals.icu ist nicht erreichbar."; }
      });
      row.append(del); box.append(row);
    }
    if (!$("av-from").value) { $("av-from").value = today(); $("av-to").value = addDays(today(), 6); }
    for (const b of $("av-mode").querySelectorAll("button")) b.classList.toggle("on", b.dataset.v === avMode);
  }
  async function saveAvail() {
    const from = $("av-from").value, to = $("av-to").value, err = $("av-err");
    err.textContent = "";
    if (!from || !to) { err.textContent = "Bitte wähle beide Tage aus."; return; }
    if (to < from) { err.textContent = "Der letzte Tag liegt vor dem ersten."; return; }
    const body = {
      category: "HOLIDAY",
      start_date_local: from + "T00:00:00",
      end_date_local: addDays(to, 1) + "T00:00:00",
      name: "Coach: " + MODES[avMode],
      description: "coach:" + avMode + "\nAdded on the Coach page. The page swaps sessions on these days and moves later weeks back if a week is lost.",
      training_availability: avMode === "none" ? "UNAVAILABLE" : "LIMITED"
    };
    const bt = $("av-save"); bt.disabled = true; bt.textContent = "Saving…";
    try {
      await api("/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      $("av-from").value = "";
      await load(); renderAll();
    } catch (e) { err.textContent = "Speichern hat nicht geklappt: intervals.icu ist nicht erreichbar. Versuch es noch einmal."; }
    bt.disabled = false; bt.textContent = "Speichern";
  }

  function renderRecent() {
    const box = clear($("recent"));
    const list = S.activities.slice(0, 12);
    if (!list.length) { box.append(el("p", { class: "muted", text: "Keine Einheiten in den letzten 60 Tagen." })); return; }
    const t = el("table", { class: "tbl" });
    t.append(el("thead", {}, el("tr", {}, el("th", { text: "Datum" }), el("th", { text: "Einheit" }), el("th", { class: "num", text: "Zeit" }), el("th", { class: "num", text: "Last" }))));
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
    if (!all.length) { host.append(el("p", { class: "muted small", text: "In diesem Zeitraum gibt es noch keine Daten." })); return; }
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
    for (const r of opt.refs || []) {
      if (r.v < lo || r.v > hi) continue;
      s.append(svg("line", { x1: m.l, x2: Wd - m.r, y1: y(r.v), y2: y(r.v), class: "ref" }));
      if (r.label) { const tx = svg("text", { x: m.l + 4, y: y(r.v) - 4, class: "ref-lbl" }); tx.textContent = r.label; s.append(tx); }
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
    push: { label: "Push", prio: 2 },
    ok: { label: "On track", prio: 1 },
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
      if (!L) out.fitness = { tag: "none", text: "Noch keine Fitnessdaten." };
      else {
        const prev = wv(addDays(L.d, -7), "ctl"), ramp = prev != null ? L.v - prev : null;
        const brk = availOn(today());
        let tag = "ok", text;
        if (ramp == null) text = `Fitness ${Math.round(L.v)}. Not enough history for a ramp rate yet.`;
        else if (ramp > 8) { tag = "recover"; text = `Fitness ${sgn(ramp)} in 7 days. That is faster than your body adapts: keep the easy days truly easy this week.`; }
        else if (ramp >= 3) text = `Fitness ${sgn(ramp)} in 7 days: a productive build. Keep going as planned.`;
        else if (brk) text = `Fitness ${sgn(ramp)} in 7 days during planned time off. That is expected and comes back quickly.`;
        else if (ramp >= 1) { tag = "push"; text = `Fitness ${sgn(ramp)} in 7 days: gentle. Longer Zone 2 rides are the cheapest way to add more.`; }
        else { tag = "push"; text = `Fitness ${sgn(ramp)} in 7 days: flat or falling. Consistency moves it: hit the planned rides, especially the long one.`; }
        out.fitness = { tag, text, xband: true, ramp, numbers: `Fitness now ${Math.round(L.v)}${ramp != null ? `, ramp ${sgn(ramp)} per week` : ""}. Productive ramp: +3 to +7 per week.` };
      }
    }
    // Form
    {
      const L = latest(formOf);
      if (!L) out.form = { tag: "none", text: "Noch keine Formdaten." };
      else {
        const f = L.v, zone = (v) => v < -30 ? 0 : v < -10 ? 1 : v <= 5 ? 2 : 3, z = zone(f);
        const pts = series(null, formOf), k = streakBack(pts, (v) => zone(v) === z);
        let tag, text;
        if (z === 0) { tag = "recover"; text = `Form ${sgn(f)}: deep fatigue. Make the next 1–2 days easy or off before the next hard session.`; }
        else if (z === 1) { tag = "ok"; text = `Form ${sgn(f)}: productive training zone${k > 1 ? ` for ${k} days` : ""}. This is where fitness is built.`; }
        else if (z === 2) { tag = "push"; text = `Form ${sgn(f)}: neutral. You can take the planned hard sessions at full intensity.`; }
        else if (k >= 7 && !availOn(today())) { tag = "push"; text = `Fresh for ${k} days (form ${sgn(f)}). Fitness starts to slip: time to load again.`; }
        else { tag = "push"; text = `Form ${sgn(f)}: fresh. A good day for a hard session or a test.`; }
        const firstStreak = pts.length - k;
        out.form = { tag, text, hl: (p, i) => p.v < -30 || i >= firstStreak, hlLabel: z === 0 ? "Deep fatigue" : "Current stretch",
          numbers: `Form today ${sgn(f)}. Productive: −10 to −30. Fresh: above +5.` };
      }
    }
    // Readiness
    {
      const L = latest("readiness");
      if (!L) out.readiness = { tag: "none", text: "Noch kein Readiness-Wert." };
      else {
        const r = L.v, a7 = mean(windowVals(L.d, "readiness", 0, 6)), a28 = mean(windowVals(L.d, "readiness", 7, 34));
        let tag = "ok", text = `Readiness ${Math.round(r)}: in your normal range.`;
        if (r < R.readinessMin) { tag = "recover"; text = `Readiness ${Math.round(r)} is under ${R.readinessMin}. Hard sessions swap to Zone 2 today.`; }
        else if (a28 != null && a7 < a28 - 5) { tag = "watch"; text = `7-day average ${Math.round(a7)} is below your usual ${Math.round(a28)}. Protect sleep and keep easy days easy.`; }
        else if (r >= 70) { tag = "push"; text = `Readiness ${Math.round(r)}: well recovered. Go full on today's hard session.`; }
        out.readiness = { tag, text, hl: (p) => p.v < R.readinessMin, hlLabel: `Under ${R.readinessMin}`, refs: [{ v: R.readinessMin, label: String(R.readinessMin) }],
          numbers: `Today ${Math.round(r)}, 7-day average ${a7 != null ? Math.round(a7) : "–"}${a28 != null ? `, before that ${Math.round(a28)}` : ""}.` };
      }
    }
    // HRV
    {
      const L = latest("hrv"), N = L && hrvNorm(L.d);
      if (!L) out.hrv = { tag: "none", text: "Noch keine HRV." };
      else if (!N) out.hrv = { tag: "ok", text: `HRV ${Math.round(L.v)} ms. A week of data is needed to know your normal.` };
      else {
        const isLow = (v, d) => { const n = hrvNorm(d); return n && v < n.lo; };
        const k = streakBack(series("hrv"), isLow);
        let tag = "ok", text = `HRV ${Math.round(L.v)} ms: within your normal ${Math.round(N.lo)}–${Math.round(N.hi)} ms.`;
        if (k >= 3) { tag = "recover"; text = `HRV below your normal ${k} days in a row. Recovery first: easy rides and an early night until it bounces back.`; }
        else if (L.v < N.lo && L.v <= N.med * (1 - R.hrvDropPct / 100)) { tag = "recover"; text = `HRV ${Math.round(L.v)} ms is ${Math.round((1 - L.v / N.med) * 100)}% under your normal ${Math.round(N.med)} ms. That is a swap signal: hard sessions become Zone 2 today.`; }
        else if (L.v < N.lo) { tag = "watch"; text = `HRV ${Math.round(L.v)} ms is below your normal (${Math.round(N.lo)}–${Math.round(N.hi)}). One low day is fine; watch tomorrow.`; }
        else if (L.v > N.hi) { tag = "push"; text = `HRV ${Math.round(L.v)} ms is above your normal: your body is well recovered.`; }
        out.hrv = { tag, text, hl: (p) => isLow(p.v, p.d), hlLabel: "Below your normal", refs: [{ v: N.med, label: "normal" }],
          numbers: `Last ${Math.round(L.v)} ms. Your normal right now: ${Math.round(N.lo)}–${Math.round(N.hi)} ms (middle ${Math.round(N.med)}).` };
      }
    }
    // Resting HR
    {
      const L = latest("restingHR");
      if (!L) out.rhr = { tag: "none", text: "Noch kein Ruhepuls." };
      else {
        const base = baselineRhr(L.d), diff = L.v - base;
        let tag = "ok", text = `Resting HR ${Math.round(L.v)} bpm: at your normal (${Math.round(base)}).`;
        if (diff >= R.rhrAbove) { tag = "recover"; text = `Resting HR ${Math.round(L.v)} is ${Math.round(diff)} above your normal ${Math.round(base)}. Fatigue, stress or a cold coming: take it easy.`; }
        else if (diff >= R.rhrWatch) { tag = "watch"; text = `Resting HR ${Math.round(L.v)} is ${Math.round(diff)} above normal. With a low HRV this counts as a swap signal; otherwise watch it tomorrow.`; }
        else if (diff >= 2) { tag = "watch"; text = `Resting HR ${Math.round(L.v)} is ${Math.round(diff)} above your normal ${Math.round(base)}. Small rise: on its own just normal day-to-day noise, but watch it.`; }
        else if (diff <= -2) text = `Resting HR ${Math.round(L.v)} bpm, below your normal ${Math.round(base)}. Well recovered.`;
        out.rhr = { tag, text, hl: (p) => p.v >= baselineRhr(p.d) + R.rhrAbove, hlLabel: `${R.rhrAbove}+ above normal`, refs: [{ v: base, label: "normal" }],
          numbers: `Last ${Math.round(L.v)} bpm. Your normal (28-day middle): ${Math.round(base)} bpm. Swap signal from ${Math.round(base + R.rhrAbove)} bpm.` };
      }
    }
    // Sleep
    {
      const L = latest(sleepHOf);
      if (!L) out.sleep = { tag: "none", text: "Noch keine Schlafdaten." };
      else {
        const week = windowVals(L.d, sleepHOf, 0, 6), avg = mean(week), debt = week.reduce((t, h) => t + Math.max(0, 8 - h), 0);
        const prev = wv(addDays(L.d, -1), sleepHOf);
        let tag = "ok", text = `Averaging ${hm(avg * 60)} this week. Sleep is doing its job.`;
        if (L.v < R.sleepMinH) { tag = "recover"; text = `Only ${hm(L.v * 60)} last night. That is a swap signal: aim for bed before midnight tonight.`; }
        else if (L.v < R.twoNightsMinH && prev != null && prev < R.twoNightsMinH) { tag = "recover"; text = `Two short nights in a row. Recovery is limited: an early night matters more than any session.`; }
        else if (debt >= 3) { tag = "watch"; text = `Sleep debt ${hm(debt * 60)} this week vs 8 h a night. Bed 30 min earlier for 4 nights clears most of it.`; }
        else if (avg < 7.5) { tag = "watch"; text = `Averaging ${hm(avg * 60)}. Another 30 min a night is the easiest recovery gain you have.`; }
        out.sleep = { tag, text, hl: (p) => p.v < 7, hlLabel: "Under 7 h", refs: [{ v: 7, label: "7 h" }],
          numbers: `Last night ${hm(L.v * 60)}. 7-night average ${hm(avg * 60)}, debt vs 8 h: ${hm(debt * 60)}.` };
      }
    }
    // Sleep score
    {
      const L = latest(sleepScoreOf);
      if (!L) out.sleepscore = { tag: "none", text: "Noch kein Schlafwert." };
      else {
        const a7 = mean(windowVals(L.d, sleepScoreOf, 0, 6)), h = wv(L.d, sleepHOf);
        let tag = "ok", text = `Sleep score ${Math.round(L.v)}, 7-day average ${Math.round(a7)}.`;
        if (L.v < 60) { tag = "watch"; text = h != null && h >= 7 ? `Score ${Math.round(L.v)} although you slept ${hm(h * 60)}: quality was low. Late meals, screens or a warm room are the usual causes.` : `Score ${Math.round(L.v)}: a short or restless night. Go to bed earlier tonight.`; }
        else if (a7 < 65) { tag = "watch"; text = `7-day average ${Math.round(a7)}. Your sleep is the weak spot of recovery right now.`; }
        out.sleepscore = { tag, text, hl: (p) => p.v < 60, hlLabel: "Under 60", refs: [{ v: 60, label: "60" }],
          numbers: `Last night ${Math.round(L.v)}, 7-day average ${Math.round(a7)}. Aim for 70+.` };
      }
    }
    return out;
  }

  const CHART_NAMES = { fitness: "Fitness", form: "Form", readiness: "Readiness", hrv: "HRV", rhr: "Resting HR", sleep: "Sleep", sleepscore: "Sleep score" };
  function tagPill(tag) { return el("span", { class: "tag t-" + tag, text: TAGS[tag].label }); }
  function renderFocus(I) {
    const box = clear($("focus-list"));
    const keys = Object.keys(I).filter((k) => I[k].tag !== "ok" && I[k].tag !== "none")
      .sort((a, b) => TAGS[I[b].tag].prio - TAGS[I[a].tag].prio || (I[b].tag === "recover") - (I[a].tag === "recover"));
    if (!keys.length) { box.append(el("p", { class: "muted", text: "Everything is in your normal range. Train as planned and keep the long rides long." })); return; }
    for (const k of keys.slice(0, 3)) {
      const row = el("button", { type: "button", class: "focus-row" }, tagPill(I[k].tag),
        el("span", { class: "fr-t" }, el("b", { text: CHART_NAMES[k] + ". " }), document.createTextNode(I[k].text)));
      row.addEventListener("click", () => $("cc-" + k).scrollIntoView({ behavior: calm.matches ? "auto" : "smooth", block: "center" }));
      box.append(row);
    }
  }
  function renderFocusLine(key, ins) {
    const box = clear($("fx-" + key));
    box.append(tagPill(ins.tag), el("span", { text: ins.text }));
  }

  let lastInsights = {};
  function renderTrends() {
    if (!visible("tab-trends")) return;
    const I = lastInsights = insights();
    renderFocus(I);
    for (const k in I) renderFocusLine(k, I[k]);
    const n = S.range, hlOpt = (ins) => ins && ins.hl ? { hl: ins.hl, hlLabel: ins.hlLabel, refs: ins.refs } : { refs: ins && ins.refs };
    lineChart("ch-fitness", [
      { name: "Fitness", cls: "c1", pts: series("ctl") },
      { name: "Fatigue", cls: "c2", pts: series("atl") }
    ], { min: 0, xband: I.fitness.xband ? { from: n - 8, to: n - 1, label: I.fitness.ramp != null ? `${sgn(I.fitness.ramp)} / 7 days` : "last 7 days" } : null });
    lineChart("ch-form", [{ name: "Form", cls: "c1", pts: series(null, formOf) }],
      Object.assign({ zero: true, fmt: (v) => sgn(v), bands: [{ from: -30, to: -10, cls: "b-good" }] }, hlOpt(I.form)));
    lineChart("ch-readiness", [{ name: "Readiness", cls: "c1", pts: series("readiness") }], { min: 30, max: 100, fmt: (v) => Math.round(v), rg: true, refs: I.readiness && I.readiness.refs });
    lineChart("ch-hrv", [{ name: "HRV", cls: "c1", pts: series("hrv") }], Object.assign({ fmt: (v) => Math.round(v) + " ms" }, hlOpt(I.hrv)));
    lineChart("ch-rhr", [{ name: "Resting HR", cls: "c1", pts: series("restingHR") }], Object.assign({ fmt: (v) => Math.round(v) + " bpm" }, hlOpt(I.rhr)));
    lineChart("ch-sleep", [{ name: "Sleep", cls: "c1", pts: series(null, sleepHOf) }],
      Object.assign({ min: 5, max: 9, fmt: (v) => hm(v * 60), bands: [{ from: 7.5, to: 9, cls: "b-good" }] }, hlOpt(I.sleep)));
    lineChart("ch-sleepscore", [{ name: "Schlafwert", cls: "c1", pts: series(null, sleepScoreOf) }], { fmt: (v) => Math.round(v), rg: true, refs: I.sleepscore && I.sleepscore.refs });
  }

  // ------------------------------------------------------------ info sheet (tap the i on a chart)
  const INFO = {
    gym: { t: "How to progress", what: "Stop each set 1–2 reps before failure. When you reach the top of the rep range on all sets, add weight next time: +2.5 kg on presses, rows and pulldowns, +1–1.25 kg on isolation moves.",
      read: "Rest 2–3 min on the first two exercises, 60–90 s on the rest. Tap a weight in your program to change it; it is saved on this device. Recent sessions come from Bevel via intervals.icu: tap one to see every set.",
      good: "Easy weeks: 2 sets per exercise. Legs stay on the bike; the gym is upper body and core only." },
    focus: { t: "Focus now", what: "A short list of what matters most today for getting fitter and recovering fast. It is built from the same rules that swap your hard sessions.",
      read: "Recover: your body needs rest first. Watch: something is drifting, keep an eye on it. Push: you have room to train harder or more. On track items are left out. Tap a row to jump to its chart.",
      good: "An empty list means everything is in your normal range: just follow the plan." },
    fitness: { t: "Fitness and fatigue", what: "Fitness (CTL) is your average daily training load over roughly the last 6 weeks. Fatigue (ATL) is the same over roughly the last 7 days. intervals.icu calculates both from the load of every ride.",
      read: "Fitness rises slowly when you train consistently and falls slowly when you stop. Fatigue jumps after hard days and drops quickly with rest. The highlighted window is the last 7 days; the number on it is how much Fitness changed (your ramp rate).",
      good: "A ramp of +3 to +7 per week builds fitness safely. Above +8 per week raises the risk of overreaching or getting sick. Over months, a rising Fitness line is what lifts your FTP." },
    form: { t: "Form", what: "Fitness minus fatigue. It tells you how fresh or tired you are compared with what you are used to.",
      read: "Negative means you trained more than usual lately, which is what makes you adapt. Positive means you are rested. The blue part is the stretch you are in now, plus any days of deep fatigue.",
      good: "−10 to −30 (shaded) is the productive zone in build weeks. Below −30 is deep fatigue: back off. Around 0 to +10 is fresh: ideal for the ramp test and key sessions. Easy weeks should bring you back toward 0." },
    readiness: { t: "Readiness", what: "Your own daily score from 0 to 100, made by the sync: HRV counts 50 %, resting HR 25 % and sleep 25 %, each compared with your last 6 weeks.",
      read: "Above 70 means well recovered, 45 to 70 is normal. Highlighted days are under 45: that counts as a recovery signal and can turn a hard day into Zone 2.",
      good: "Stable or rising from week to week. One low day is normal; several in a row means sleep, stress or training load needs attention." },
    hrv: { t: "HRV", what: "Heart rate variability: the tiny variation in time between heartbeats, measured overnight by your Fitbit. Higher means your nervous system is relaxed and recovered.",
      read: "Only compare it with yourself, never with other people. The dashed line is your normal (middle of the last 28 days). Highlighted days are clearly below your normal, by more than your usual day-to-day swing.",
      good: "Staying inside your normal band, or slowly rising over months as you get fitter. Three or more low days in a row means recovery first. Alcohol, late meals, illness, stress and very hard sessions push it down." },
    rhr: { t: "Resting heart rate", what: "Your lowest heart rate while asleep, measured by your Fitbit.",
      read: "The dashed line is your normal (middle of the last 28 days). Highlighted days are 5 or more beats above it, a classic sign of fatigue, stress, heat or a cold coming. It is one of the swap rules.",
      good: "At or a little below your normal. A resting HR that slowly falls over months shows better aerobic fitness." },
    sleep: { t: "Sleep", what: "Time actually asleep (not time in bed), from your Fitbit.",
      read: "The shaded band, 7.5 to 9 hours, is your target. Highlighted nights are under 7 hours. Under 6.5 hours, or two nights in a row under 7, counts as a swap signal.",
      good: "About 8 hours on average. Sleep is when training turns into fitness and muscle, so it is the cheapest performance boost you have. Since you go to bed after midnight, an earlier bedtime is the main lever." },
    sleepscore: { t: "Sleep score", what: "The coach sleep score from 0 to 100, made by the sync: duration counts 50, deep and REM sleep 25, sleep efficiency 15 and sleeping heart rate 10.",
      read: "Highlighted nights are under 60. Look at the trend more than at a single night.",
      good: "70 or more on most nights. If the score is low while the hours were fine, the cause is usually quality: late meals, screens, a warm room or a hard late session." }
  };
  function openInfo(key) {
    const X = INFO[key]; if (!X) return;
    $("info-title").textContent = X.t;
    const body = clear($("info-body"));
    const ins = lastInsights[key];
    if (ins && ins.tag !== "none") body.append(el("div", { class: "focus info-now" }, tagPill(ins.tag), el("span", { text: ins.text })));
    for (const [h, txt] of [["What it is", X.what], ["How to read it", X.read], ["What's good for you", X.good]]) body.append(el("h3", { text: h }), el("p", { text: txt }));
    if (ins && ins.numbers) body.append(el("h3", { text: "Your numbers" }), el("p", { text: ins.numbers }));
    openSheet("info");
  }

  // ------------------------------------------------------------ render: gym
  function gymWeights() { try { return JSON.parse(localStorage.getItem(LS.gym) || "{}"); } catch (e) { return {}; } }
  function renderGym() {
    renderGymHero();
    renderGymStats();
    renderGymRecent();
    const box = clear($("gym-list"));
    const saved = gymWeights();
    const nextGym = (() => { for (let i = 0; i < 7; i++) { const s = planned(addDays(today(), i)); if (s.gym) return { g: s.gym, d: addDays(today(), i), sets: s.sets }; } return null; })();
    for (const g of ["A", "B", "C"]) {
      const G = P.gym[g];
      const card = el("div", { class: "card" });
      const isNext = nextGym && nextGym.g === g;
      card.append(el("h2", { text: G.name }), el("p", { class: "muted small", text: G.day + (isNext ? ` · nächstes: ${fmtDate(nextGym.d)} (${nextGym.sets} Sätze)` : "") }));
      const t = el("table", { class: "tbl" });
      t.append(el("thead", {}, el("tr", {}, el("th", { "aria-label": "Move" }), el("th", { text: "Übung" }), el("th", { text: "Sätze × Wdh." }), el("th", { class: "num", text: "Gewicht" }))));
      const tb = el("tbody");
      orderedItems(g).forEach(([name, reps, start, sets]) => {
        const k = g + ":" + name;
        const cur = saved[k] != null ? saved[k] : start;
        const btn = el("button", { type: "button", class: "wbtn", text: typeof cur === "number" ? cur + " kg" : String(cur) });
        btn.addEventListener("click", () => editWeight(btn, k, cur));
        tb.append(el("tr", { "data-n": name }, el("td", { class: "drag", "aria-label": "Drag to move " + name, text: "≡" }), el("td", { text: name }), el("td", { text: `${sets || 3} × ${reps}` }), el("td", { class: "num" }, btn)));
      });
      dragRows(tb, g);
      t.append(tb); card.append(t);
      if (gymOrders()[g]) {
        const rb = el("button", { type: "button", class: "link-btn", text: "Reihenfolge zurücksetzen" });
        rb.addEventListener("click", () => { const o = gymOrders(); delete o[g]; localStorage.setItem(OK, JSON.stringify(o)); renderGym(); });
        card.append(rb);
      }
      box.append(card);
    }
  }
  function editWeight(btn, k, cur) {
    const inp = el("input", { type: "text", inputmode: "decimal", class: "winput", value: String(cur) });
    btn.replaceWith(inp); inp.focus(); inp.select();
    const done = () => {
      const raw = inp.value.trim().replace(",", ".");
      const s = gymWeights();
      if (raw === "") delete s[k]; else s[k] = isNaN(Number(raw)) ? raw : Number(raw);
      localStorage.setItem(LS.gym, JSON.stringify(s)); renderGym();
    };
    inp.addEventListener("blur", done); inp.addEventListener("keydown", (e) => { if (e.key === "Enter") inp.blur(); });
  }

  // ------------------------------------------------------------ render: guide
  function table(head, rows) {
    const t = el("table", { class: "tbl" });
    t.append(el("thead", {}, el("tr", {}, ...head.map((h) => el("th", { text: h })))));
    const tb = el("tbody"); for (const r of rows) tb.append(el("tr", {}, ...r.map((c) => el("td", { text: String(c) })))); t.append(tb); return t;
  }
  function renderZones() {
    $("ftp-note").textContent = `Watt aus FTP ${ftp()} W. Nach jedem Test FTP in intervals.icu ändern, die Seite folgt.`;
    clear($("zones")).append(table(["Zone", "% FTP", "Watt", "Gefühl"], [
      ["Erholung", "< 55 %", `< ${W(55)} W`, "kaum treten"],
      ["Zone 2", "56–75 %", `${W(56)}–${W(75)} W`, "ganze Sätze"],
      ["Tempo", "76–87 %", `${W(76)}–${W(87)} W`, "kurze Sätze"],
      ["Sweet Spot", "88–94 %", `${W(88)}–${W(94)} W`, "hart, 20+ min"],
      ["Schwelle", "95–105 %", `${W(95)}–${W(105)} W`, "nur Wortfetzen"],
      ["VO2max", "106–120 %", `${W(106)}–${W(120)} W`, "sehr hart, 3–5 min"]
    ]));
  }
  function renderGuide() {
    const R = P.rules;
    const rb = clear($("rules"));
    rb.append(el("p", { class: "small", text: "The page checks these every morning before a hard day (Tue, Thu, Sat, tests) and swaps the session for you." }));
    rb.append(table(["Signal", "Threshold", "Action"], [
      ["Resting HR", `${R.rhrAbove}+ bpm above your normal (28-day median), or ${R.rhrWatch}+ with low HRV`, "Hard ride → 45–60 min Zone 2"],
      ["HRV", `${R.hrvDropPct}%+ under your normal and below your usual range (counts together with readiness)`, "Hard ride → Zone 2"],
      ["Sleep", `Under ${R.sleepMinH} h, or two nights under ${R.twoNightsMinH} h`, "Zone 2, or cut intervals by a third"],
      ["Readiness", `Own score under ${R.readinessMin}`, "Hard ride → Zone 2"],
      ["How you feel", `${R.feelMax}/10 or lower, or legs sore on stairs`, "Zone 2 or rest"],
      ["Two signals, or sick above the neck", "–", "Full rest day"],
      ["Fever, chest, illness below the neck", "–", "No training until symptom-free for 24 h"]
    ]));
    rb.append(el("p", { class: "small", text: "In a session: if you can't hold target watts for the first two intervals, stop the intervals and ride the rest in Zone 2. Missed sessions don't get made up." }));
    rb.append(el("p", { class: "small", text: "Time off (Week tab → Time off and limits, or a Holiday / Sick / Injured entry in intervals.icu): rides become easy runs or gym cardio (heart rate in Zone 2), gym stays. A week that loses 3 of its 4 ride days moves the rest of the plan back a week, tests included. The first hard ride after 7+ days off the bike is cut to two thirds of the intervals. Workouts you plan in the intervals.icu calendar replace the page's own session for that day." }));
    const rm = clear($("roadmap"));
    const ul = el("ul", { class: "lines" });
    for (const p of P.phases) ul.append(el("li", { text: `${fmtDate(p.from, { day: "numeric", month: "short" })} – ${fmtDate(p.to, { day: "numeric", month: "short" })}: ${p.name}. ${p.note}` }));
    rm.append(ul, el("p", { class: "small", text: "Targets by 14 March: FTP 220–230 W, a strong 4.5 h ride, +2.5 kg on main lifts at the same reps, body weight 78–80 kg." }));
    clear($("std-week")).append(table(["Day", "Session"], [
      ["Mon", "Gym A · Push (evening), 60 min"], ["Tue", "Sweet spot / threshold ride, 90 min"], ["Wed", "Zone 2 ride 90 min + Gym B · Pull"],
      ["Thu", "VO2max ride, 75 min"], ["Fri", "Rest (optional 15 min mobility)"], ["Sat", "Long Zone 2 ride, 3–4.5 h"], ["Sun", "Gym C · Upper + core (optional recovery spin)"]
    ]), el("p", { class: "small", text: "Swapping days is fine. Keep one easy day between Tuesday's and Thursday's rides, and a full rest day each week." }));
    const N = P.nutrition;
    clear($("nutrition")).append(table(["Day", "kcal", "Protein", "Carbs", "Fat"],
      ["rest", "ride", "long"].map((k) => [N[k].label, N[k].kcal, N[k].protein + " g", N[k].carbs + " g", N[k].fat + " g"])),
      el("ul", { class: "lines" },
        el("li", { text: "Under 75 min ride: water + electrolytes. 75 min–2 h: 30–60 g carbs/h. Over 2 h: 70–90 g carbs/h." }),
        el("li", { text: "Within 2 h after a ride: 40 g protein plus a proper carb portion." }),
        el("li", { text: "Weigh yourself 3 mornings a week. If the weekly average moves more than 0.5 kg for 2 weeks, adjust by 200 kcal/day." }),
        el("li", { text: "Ask your doctor about vitamin D for the German winter." })));
    clear($("sleep-rules")).append(el("ul", { class: "lines" },
      el("li", { text: "Keep 8 hours. On early ride days move bedtime earlier rather than cutting sleep." }),
      el("li", { text: "Finish evening gym by 22:00 when you can; eat dinner within 1–2 h after." }),
      el("li", { text: "Keep wake-up time within 1 h every day, weekends included." }),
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
    if (n && (!m || n.at > m.at)) return now - n.at > 3 * 3600e3; // in bed: the morning starts 3 h after "Schlafen gehen"
    if (!m) return !moDone(ymd(new Date()));
    // no "Schlafen gehen" tapped: new calendar day from 04:00, at least 12 h after the last morning
    return ymd(new Date()) > m.d && new Date().getHours() >= 4 && now - m.at > 12 * 3600e3;
  }
  const moDone = (d) => !!((checkin(d) || {}).morning || {}).done;

  const SLEEPFEEL = ["Sehr schlecht", "Schlecht", "Okay", "Gut", "Sehr gut"];
  const MOOD = ["Mies", "Eher schlecht", "Okay", "Gut", "Super"];
  const TRI = [["no", "Nein"], ["na", "Weiß nicht"], ["yes", "Ja"]];
  // evening habits: asked at night, or the next morning if the good-night routine was skipped
  const EVENING = [
    ["alcohol", "🍷", "Alkohol heute?", "Schon 1–2 Drinks senken HRV und Tiefschlaf messbar."],
    ["lateCaffeine", "☕", "Koffein nach 15 Uhr?", "Koffein wirkt 6–8 Stunden nach."],
    ["lateMeal", "🍽️", "Große Mahlzeit in den letzten 2 Stunden vor dem Schlafen?", "Verdauung hebt den Puls in der Nacht."],
    ["sugar", "🍬", "Viel zugesetzter Zucker heute?", null],
    ["lateTraining", "🏋️", "Hartes Training nach 20 Uhr?", "Der Puls bleibt danach länger oben."],
    ["stress", "😣", "Stressiger Tag?", null],
    ["daylight", "☀️", "20+ Minuten Tageslicht draußen?", "Licht am Tag macht abends müde."]
  ];
  const STRETCHES = [
    ["Katze-Kuh", "Im Vierfüßlerstand den Rücken langsam rund und hohl machen.", 40],
    ["Hüftbeuger links", "Tiefer Ausfallschritt, rechtes Knie am Boden, Hüfte nach vorn schieben.", 40],
    ["Hüftbeuger rechts", "Seite wechseln.", 40],
    ["Brust am Türrahmen", "Unterarm an den Rahmen, Oberkörper sanft wegdrehen. Je Seite 25 s.", 50],
    ["Rückseite Oberschenkel", "Im Stehen mit geradem Rücken nach vorn beugen, Knie leicht gebeugt.", 40],
    ["Kindhaltung", "Auf den Fersen sitzen, Arme weit nach vorn, ruhig in den Rücken atmen.", 40]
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
      { id: "weigh", kind: "weigh", t: "Wiegen", ic: "⚖️" },
      { id: "breath", kind: "breath", t: "Ruhig atmen", ic: "🌬️", pat: [4, 2, 6], secs: 120 },
      { id: "stretch", kind: "stretch", t: "Dehnen", ic: "🧘" },
      { id: "teeth", kind: "timer", t: "Zähne putzen", ic: "🪥", secs: 120, sub: "2 Minuten. Starte den Timer, wenn du anfängst." },
      { id: "sleepFeel", kind: "pick", t: "Wie hast du geschlafen?", ic: "🌙", key: "sleepFeel", opts: SLEEPFEEL.map((x, i) => [i + 1, x]) },
      { id: "feel", kind: "pick", t: "Wie fühlst du dich, von 1 bis 10?", ic: "💪", key: "feel", grid: true, opts: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((x) => [x, String(x)]) },
      { id: "sore", kind: "pick", t: "Beine schwer auf der Treppe?", ic: "🦵", key: "sore", opts: [[false, "Nein"], [true, "Ja"]] },
      { id: "sick", kind: "pick", t: "Krank?", ic: "🤒", key: "sick", opts: [["no", "Nein, gesund"], ["above", "Über dem Hals (Schnupfen, Hals)"], ["below", "Fieber oder Brust"]] },
      { id: "device", kind: "tri", t: "Handy im Bett benutzt?", ic: "📱", key: "device", sub: "Bildschirm und Reize verschieben das Einschlafen." }];
    if (!nightOf(addDays(d, -1))) for (const [k, ic, t, sub] of EVENING) its.push({ id: k, kind: "tri", t: "Gestern: " + t.replace(" heute?", "?").replace("heute", "gestern"), ic, key: k, sub });
    its.push({ id: "effect", kind: "effect", t: "Was deine Nacht bedeutet", fixed: true }, { id: "plan", kind: "plan", t: "Deine Einheit heute", fixed: true });
    return its;
  }
  function nightItems() {
    return [{ id: "intro", kind: "nintro" },
      { id: "mood", kind: "pick", t: "Wie war dein Tag?", ic: "🙂", key: "mood", opts: MOOD.map((x, i) => [i + 1, x]) },
      ...EVENING.map(([k, ic, t, sub]) => ({ id: k, kind: "tri", t, ic, key: k, sub })),
      { id: "water", kind: "water", t: "Wie viel Wasser heute?", ic: "💧" },
      { id: "tomorrow", kind: "tomorrow", t: "Morgen vorbereiten", ic: "🎒" },
      { id: "room", kind: "tip", t: "Zimmer kühl und dunkel", ic: "🌡️", sub: "16–19 °C schlafen sich am besten. Fenster 5 Minuten auf, Rollladen zu, kleine Lichter abdecken." },
      { id: "lights", kind: "tip", t: "Licht dimmen", ic: "💡", sub: "Die letzte Stunde nur warmes, schwaches Licht. iPhone: Kontrollzentrum, Helligkeit lange drücken, Night Shift an." },
      { id: "brain", kind: "note", t: "Kopf frei machen", ic: "📝", sub: "Schreib kurz auf, was morgen ansteht. Eine To-do-Liste vor dem Schlafen hilft nachweislich, schneller einzuschlafen." },
      { id: "breath", kind: "breath", t: "Runterfahren: 4-7-8 Atmung", ic: "🌬️", pat: [4, 7, 8], secs: 114, sub: "4 s ein durch die Nase, 7 s halten, 8 s langsam aus. 6 Runden." },
      { id: "phone", kind: "tip", t: "Handy weglegen", ic: "📵", sub: "Ladekabel außerhalb der Reichweite vom Bett. Der Wecker klingelt trotzdem." },
      { id: "sleep", kind: "sleep", t: "Schlafen gehen", fixed: true }];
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
    $("morning").classList.remove("hidden"); document.body.classList.add("mo-lock");
    $("morning").classList.toggle("night", kind === "night");
    draw();
  }
  function closeFlow() { stopTimer(); F = null; $("morning").classList.add("hidden"); $("morning").classList.remove("night"); document.body.classList.remove("mo-lock"); renderAll(); }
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
      F.timer = setInterval(() => { left = Math.max(0, (end - Date.now()) / 1000); t.textContent = mmss2(left); if (onTick) onTick(secs - left); if (left <= 0) { stopTimer(); if (onEnd) onEnd(); } }, 200);
    };
    return { node: wrap, go };
  }

  function topBar() {
    const box = clear($("mo-prog"));
    const real = F.items.filter((x) => x.kind !== "intro" && x.kind !== "nintro");
    const o = store();
    if (!F.single) real.forEach((x) => { const k = F.items.indexOf(x); box.append(el("span", { class: "mo-dot" + (k < F.i ? (o.skip && o.skip[x.id] ? " skip" : " isdone") : k === F.i ? " now" : "") })); });
    else box.append(el("span", { class: "mo-single", text: F.kind === "morning" ? "Offen von heute Morgen" : "Gute-Nacht-Routine" }));
    const canClose = F.single || F.kind === "night" || !F.must;
    const x = el("button", { type: "button", class: "mo-x" + (canClose ? "" : " hidden"), "aria-label": "Schließen", text: "✕" });
    x.addEventListener("click", closeFlow); box.append(x);
  }
  // footer for a skippable screen: Zurück · Überspringen (später machen)
  function foot(it, body) {
    if (it.fixed) return;
    const row = el("div", { class: "mo-foot" });
    if (F.i > 1 && !F.single) row.append(btn("Zurück", "sheet-btn ghost", back));
    row.append(btn("Überspringen, später machen", "sheet-btn ghost", () => { skipItem(it.id); next(); }));
    body.append(row);
  }
  function qHead(it, sub) { return el("div", { class: "mo-qh" }, it.ic ? el("div", { class: "mo-qi", text: it.ic }) : null, el("h2", { text: it.t }), sub || it.sub ? el("p", { class: "muted", text: sub || it.sub }) : null); }
  function breathing(body, it, onDone) {
    const [a, h, b] = it.pat, cyc = a + h + b;
    const orb = el("div", { class: "mo-breath" }, el("div", { class: "mo-orb" }), el("div", { class: "mo-ph", text: "Bereit" }));
    orb.firstChild.style.animationDuration = cyc + "s";
    orb.firstChild.style.setProperty("--in", Math.round(a / cyc * 100) + "%"); orb.firstChild.style.setProperty("--hold", Math.round((a + h) / cyc * 100) + "%");
    orb.firstChild.classList.add(h >= 6 ? "p478" : "p426");
    const done = btn("Fertig", "primary", onDone, true);
    const cd = countdown(it.secs, "", () => { orb.classList.remove("run"); orb.lastChild.textContent = "Geschafft"; done.disabled = false; },
      (t) => { const p = t % cyc; orb.lastChild.textContent = p < a ? "Einatmen" : p < a + h ? "Halten" : "Ausatmen"; });
    const st = btn("Start", "sheet-btn", () => { orb.classList.add("run"); cd.go(); st.remove(); done.disabled = false; done.textContent = "Fertig (vorzeitig)"; });
    body.append(orb, cd.node, st, done);
  }

  function draw() {
    topBar();
    const body = clear($("mo-body")), it = F.items[F.i], o = store(), d = F.d;
    const k = it.kind;
    if (k === "intro") {
      body.append(el("div", { class: "mo-hello" }, el("div", { class: "mo-sun", text: "☀️" }), el("h1", { text: `${greeting()}, Max` }),
        el("p", { class: "muted", text: "Erst die Morgenroutine, dann die Seite. Eine Frage nach der anderen. Was gerade nicht passt, überspringst du und machst es später." })));
      const ul = el("ol", { class: "mo-list" });
      [["⚖️", "Wiegen"], ["🌬️", "2 min atmen"], ["🧘", "Dehnen, 4 min"], ["🪥", "Zähne putzen"], ["📓", "Ein paar Fragen zur Nacht"], ["✅", "Deine Einheit annehmen"]]
        .forEach(([ic, t]) => ul.append(el("li", null, el("span", { class: "mo-ic", text: ic }), el("b", { text: t }))));
      body.append(ul, btn("Los geht's", "primary", next));
      return;
    }
    if (k === "nintro") {
      const wake = new Date(Date.now() + sleepMins() * 60000);
      body.append(el("div", { class: "mo-hello" }, el("div", { class: "mo-sun", text: "🌙" }), el("h1", { text: "Gute Nacht, Max" }),
        el("p", { class: "muted", text: `Ein paar Fragen zum Tag, dann runterfahren. Mit „Schlafen gehen“ endet dein Tag, und der Wecker steht auf ${wake.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}.` })));
      const ul = el("ol", { class: "mo-list" });
      [["🙂", "Wie war dein Tag, was war heute"], ["🎒", "Morgen vorbereiten"], ["🌡️", "Zimmer, Licht, Kopf frei"], ["🌬️", "2 min 4-7-8 Atmung"], ["😴", "Schlafen gehen: Fokus und Wecker"]]
        .forEach(([ic, t]) => ul.append(el("li", null, el("span", { class: "mo-ic", text: ic }), el("b", { text: t }))));
      body.append(ul, btn("Starten", "primary", next), btn("Gleich schlafen gehen", "sheet-btn ghost", () => { F.i = F.items.length - 1; draw(); }));
      return;
    }
    if (k === "weigh") {
      const last = (lastWith(d, "weight") || {}).v || (S.athlete && S.athlete.icu_weight) || "";
      body.append(qHead(it, "Nach dem Aufstehen, vor dem Frühstück."));
      const inp = el("input", { type: "text", inputmode: "decimal", id: "mo-kg", placeholder: last ? String(last).replace(".", ",") : "79,0", autocomplete: "off" });
      if (o.weight) inp.value = String(o.weight).replace(".", ",");
      const err = el("p", { class: "error" });
      body.append(el("label", { class: "field mo-kg" }, document.createTextNode("Gewicht in kg"), inp), err,
        last ? el("p", { class: "muted small", text: `Zuletzt: ${String(last).replace(".", ",")} kg` }) : null,
        btn("Speichern", "primary", () => {
          const v = parseFloat(inp.value.replace(",", "."));
          if (!(v >= 40 && v <= 160)) { err.textContent = "Bitte ein Gewicht zwischen 40 und 160 kg eintragen."; return; }
          const kg = Math.round(v * 10) / 10;
          answer("weigh", { weight: kg, routine: Object.assign({}, o.routine, { weigh: true }) });
          S.wellness[d] = Object.assign({}, S.wellness[d], { weight: kg });
          api(`/wellness/${d}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ weight: kg }) }).catch(() => {});
          next();
        }));
      foot(it, body); return;
    }
    if (k === "breath") {
      body.append(qHead(it, it.sub || "4 s ein, 2 s halten, 6 s aus. Folge dem Kreis."));
      breathing(body, it, () => { answer(it.id, { routine: Object.assign({}, store().routine, { [it.id]: true }) }); next(); });
      foot(it, body); return;
    }
    if (k === "timer") {
      body.append(qHead(it));
      const cd = countdown(it.secs, "");
      const st = btn("Timer starten", "sheet-btn", () => { cd.go(); st.remove(); });
      body.append(el("div", { class: "mo-card" }, el("p", { class: "mo-big", text: it.ic }), cd.node), st,
        btn("Erledigt", "primary", () => { answer(it.id, { routine: Object.assign({}, store().routine, { [it.id]: true }) }); next(); }));
      foot(it, body); return;
    }
    if (k === "stretch") {
      let i = 0;
      body.append(qHead(it, "6 Übungen. Der Timer springt automatisch weiter."));
      const card = el("div", { class: "mo-card" }), list = el("ol", { class: "mo-list sm" });
      const done = btn("Fertig", "primary", () => { answer("stretch", { routine: Object.assign({}, store().routine, { stretch: true }) }); next(); });
      STRETCHES.forEach((x) => list.append(el("li", null, el("div", null, el("b", { text: x[0] }), el("small", { text: x[2] + " s" })))));
      const show = (auto) => {
        stopTimer(); clear(card);
        [...list.children].forEach((li, n) => { li.className = n < i ? "isdone" : n === i ? "now" : ""; });
        if (i >= STRETCHES.length) { card.append(el("p", { class: "mo-big", text: "Geschafft 💪" })); return; }
        const x = STRETCHES[i];
        const cd = countdown(x[2], `${i + 1} von ${STRETCHES.length}`, () => { i++; show(true); });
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
      const val = el("div", { class: "mo-water", text: String(v).replace(".", ",") + " l" });
      const ch = (dx) => { v = Math.max(0, Math.min(8, Math.round((v + dx) * 2) / 2)); val.textContent = String(v).replace(".", ",") + " l"; };
      body.append(el("div", { class: "step big" }, btn("−", "stepb", () => ch(-0.5)), val, btn("+", "stepb", () => ch(0.5))),
        btn("Speichern", "primary", () => { answer("water", { journal: Object.assign({}, store().journal, { water: v }) }); next(); }));
      foot(it, body); return;
    }
    if (k === "tip") {
      body.append(qHead(it), btn("Erledigt", "primary", () => { answer(it.id, { routine: Object.assign({}, store().routine, { [it.id]: true }) }); next(); }));
      foot(it, body); return;
    }
    if (k === "note") {
      body.append(qHead(it));
      const ta = el("textarea", { class: "mo-note", rows: "4", placeholder: "Morgen: …", maxlength: "500" });
      ta.value = o.note || "";
      body.append(ta, btn("Speichern", "primary", () => { answer(it.id, { note: ta.value.slice(0, 500), routine: Object.assign({}, store().routine, { [it.id]: true }) }); next(); }));
      foot(it, body); return;
    }
    if (k === "tomorrow") {
      body.append(qHead(it, "Kleidung, Flaschen und Essen für morgen bereitlegen."));
      const t = addDays(d, 1);
      let s = null; try { s = planned(t); } catch (e) { s = null; }
      if (s) body.append(el("div", { class: "mo-sess new" }, el("small", { text: "Morgen · " + fmtDate(t, { weekday: "long" }) }), el("b", { text: s.title }), s.mins ? el("span", { class: "muted", text: hm(s.mins) }) : null),
        el("p", { class: "muted small", text: hasBike(s) ? "Rad: 2 volle Flaschen, Gel oder Riegel, Ventilator, Pulsgurt bereitlegen." : s.kind === "gym" || s.kind === "ride+gym" ? "Gym: Tasche, Schuhe, Shaker bereitlegen." : "Ruhetag: einfach ausschlafen." }));
      body.append(btn("Erledigt", "primary", () => { answer("tomorrow", { routine: Object.assign({}, store().routine, { tomorrow: true }) }); next(); }));
      if (s && s.kind !== "rest") body.append(btn("Training morgen ändern", "sheet-btn ghost", () => openSwap(t, () => F && draw())));
      foot(it, body); return;
    }
    if (k === "sleep") {
      body.append(el("div", { class: "mo-hello" }, el("div", { class: "mo-sun", text: "😴" }), el("h1", { text: "Schlafen gehen" })));
      let mins = sleepMins();
      const wakeT = el("div", { class: "mo-wake" });
      const upd = () => { const w = new Date(Date.now() + mins * 60000); wakeT.textContent = "Wecker " + w.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }); };
      const seg = el("div", { class: "seg" });
      for (const m of [420, 450, 480, 510, 540]) {
        const b = el("button", { type: "button", class: m === mins ? "on" : "", text: String(m / 60).replace(".5", ",5") + " h" });
        b.addEventListener("click", () => { mins = m; [...seg.children].forEach((x) => x.classList.toggle("on", x === b)); upd(); });
        seg.append(b);
      }
      upd();
      const sc = localStorage.getItem("coach.shortcut") === "1";
      const scT = el("button", { type: "button", class: "toggle" + (sc ? " on" : ""), text: "Kurzbefehl starten: Schlafen-Fokus und Wecker" });
      scT.addEventListener("click", () => { const on = localStorage.getItem("coach.shortcut") !== "1"; localStorage.setItem("coach.shortcut", on ? "1" : "0"); scT.classList.toggle("on", on); });
      const open = openItems("night", d).filter((x) => x.kind !== "sleep");
      body.append(el("p", { class: "muted", text: "Mit dem Tippen endet dein Tag. Die Morgenroutine kommt nach dem Aufwachen." }), wakeT, seg, el("div", { class: "mo-q" }, scT),
        el("p", { class: "muted small", text: "Der Kurzbefehl „Coach Schlafen“ muss einmal angelegt werden (Anleitung im Chat)." }),
        open.length ? el("p", { class: "muted small", text: "Übersprungen: " + open.map((x) => x.t).join(", ") }) : null,
        btn("Schlafen gehen", "primary big-night", () => {
          localStorage.setItem("coach.sleepMins", String(mins));
          put({ at: Date.now(), bed: Date.now(), sleepMins: mins });
          setDayState({ lastNight: { d, at: Date.now() } });
          pushNight(d);
          const w = new Date(Date.now() + mins * 60000);
          clear(body).append(el("div", { class: "mo-hello" }, el("div", { class: "mo-sun", text: "🌙" }), el("h1", { text: "Gute Nacht" }),
            el("p", { class: "muted", text: `Wecker ${w.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}. Bis morgen.` })), btn("Schließen", "sheet-btn ghost", closeFlow));
          if (localStorage.getItem("coach.shortcut") === "1") location.href = "shortcuts://run-shortcut?name=" + encodeURIComponent("Coach Schlafen") + "&input=text&text=" + mins;
        }));
      return;
    }
    if (k === "effect") return drawEffect(body, d, o);
    if (k === "plan") return drawPlan(body, d);
  }
  function sleepMins() { const v = parseInt(localStorage.getItem("coach.sleepMins") || "480", 10); return v >= 360 && v <= 600 ? v : 480; }

  function drawEffect(body, d, c) {
    body.append(el("div", { class: "mo-h" }, el("h2", { text: "Was deine Nacht heute bedeutet" }), el("p", { class: "muted", text: "Messwerte gegen deinen Normalbereich, dazu dein Gefühl." })));
    if (!S.loaded) { body.append(el("p", { class: "muted", text: "Lade deine Daten von intervals.icu…" })); return; }
    const w = S.wellness[d] || {};
    const rows = el("div", { class: "mo-eff" });
    const row = (label, val, verdict, tone) => rows.append(el("div", { class: "eff " + (tone || "") }, el("span", { text: label }), el("b", { text: val }), el("small", { text: verdict })));
    const sl = sleepH(d);
    row("Schlaf", sl != null ? hm(sl * 60) : "–", sl == null ? "noch keine Daten" : sl < P.rules.sleepMinH ? "zu kurz" : sl < 7.5 ? "etwas kurz" : "gut", sl == null ? "" : sl < P.rules.sleepMinH ? "bad" : sl < 7.5 ? "mid" : "good");
    const n = nightOf(addDays(d, -1));
    if (n && n.bed) { const bt = new Date(n.bed); row("Ins Bett", bt.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }), bt.getHours() >= 1 && bt.getHours() < 12 ? "spät" : "", bt.getHours() >= 1 && bt.getHours() < 12 ? "mid" : "good"); }
    const sc = sleepScoreOf(w);
    if (sc != null) row("Schlafscore", String(Math.round(sc)), sc < 60 ? "niedrig" : sc < 75 ? "mittel" : "gut", sc < 60 ? "bad" : sc < 75 ? "mid" : "good");
    const hn = hrvNorm(d), hrv = num(w.hrv);
    if (hrv != null) { const lo = hn && hrv < hn.lo, hi = hn && hrv > hn.hi; row("HRV", Math.round(hrv) + " ms", hn ? (lo ? `unter normal (${Math.round(hn.med)})` : hi ? `über normal (${Math.round(hn.med)})` : `normal (${Math.round(hn.med)})`) : "", lo ? "bad" : "good"); }
    if (w.restingHR != null) { const b = baselineRhr(d), up = w.restingHR - b; row("Ruhepuls", w.restingHR + " bpm", up >= P.rules.rhrWatch ? `+${Math.round(up)} über normal` : "normal", up >= P.rules.rhrAbove ? "bad" : up >= P.rules.rhrWatch ? "mid" : "good"); }
    if (c.sleepFeel != null) row("Dein Gefühl", SLEEPFEEL[c.sleepFeel - 1], c.sleepFeel <= 2 ? "zählt als Signal" : "passt", c.sleepFeel <= 2 ? "bad" : c.sleepFeel === 3 ? "mid" : "good");
    body.append(rows);
    const a = assess(d);
    const J = Object.assign({}, n && n.journal, c.journal);
    const hints = [];
    if (J.device === "yes") hints.push("Handy im Bett: Bildschirm und Reize verschieben das Einschlafen.");
    if (J.lateMeal === "yes") hints.push("Späte Mahlzeit: hebt oft den Puls in der Nacht.");
    if (J.alcohol === "yes") hints.push("Alkohol: senkt die HRV und den Tiefschlaf meist deutlich.");
    if (J.lateCaffeine === "yes") hints.push("Koffein nach 15 Uhr: wirkt bis in die Nacht.");
    if (J.lateTraining === "yes") hints.push("Spätes hartes Training: Puls bleibt länger oben.");
    if (J.stress === "yes") hints.push("Stressiger Tag: oft unruhiger Schlaf und niedrigere HRV.");
    const verdict = a.signals ? `${a.signals} Erholungssignal${a.signals > 1 ? "e" : ""}` : "Keine Warnsignale";
    body.append(el("div", { class: "mo-card " + (a.signals ? "warn" : "ok") }, ...[el("p", { class: "mo-big", text: verdict }),
      a.reasons.length ? el("ul", { class: "lines" }, ...a.reasons.map((x) => el("li", { text: x }))) : el("p", { class: "muted", text: "Deine Nacht passt zu deinem Plan." }),
      hints.length ? el("p", { class: "mo-sec", text: "Mögliche Gründe von gestern" }) : null,
      hints.length ? el("ul", { class: "lines" }, ...hints.map((x) => el("li", { text: x }))) : null,
      a.info.length ? el("p", { class: "muted small", text: a.info.join(" ") }) : null].filter(Boolean)));
    const y = addDays(d, -1), yw = S.wellness[y] || {}, ya = actsOn(y);
    const mins = (f) => ya.filter(f).reduce((x, q) => x + (q.moving_time || q.elapsed_time || 0) / 60, 0);
    const goals = [["👟", "10.000+ Schritte", yw.steps || 0, 10000, (v) => Math.round(v).toLocaleString("de-DE")],
      ["🚴", "30+ min Rad", mins((q) => /Ride/.test(q.type || "")), 30, (v) => Math.round(v) + " min"],
      ["🏋️", "20+ min Kraft", mins((q) => /Weight|Strength/.test(q.type || "")), 20, (v) => Math.round(v) + " min"]];
    const gb = el("div", { class: "mo-goals" });
    for (const [ic, t, v, goal, f] of goals) gb.append(el("div", { class: "hab" + (v >= goal ? " hit" : "") }, el("span", { class: "mo-ic", text: ic }), el("span", { class: "hab-t", text: t }), el("b", { text: f(v) + (v >= goal ? " ✓" : "") })));
    body.append(el("p", { class: "mo-sec", text: "Gestern automatisch" }), gb, btn("Weiter zum Plan", "primary", next));
  }

  function drawPlan(body, d) {
    body.append(el("div", { class: "mo-h" }, el("h2", { text: "Deine Einheit heute" })));
    if (!S.loaded) { body.append(el("p", { class: "muted", text: "Lade deine Daten…" })); return; }
    const res = decide(d);
    const finish = (choice) => {
      put({ choice, morning: { done: true, at: Date.now() } });
      setDayState({ lastMorning: { d, at: Date.now() } });
      pushCheckin(d);
      const open = openItems("morning", d);
      closeFlow();
      showToast(open.length ? `Check-in gespeichert. ${open.length} ${open.length > 1 ? "Punkte" : "Punkt"} offen, nachholen unter „Routinen“.` : "Check-in gespeichert. Guten Tag!");
    };
    const sCard = (lab, x, cls) => el("div", { class: "mo-sess " + (cls || "") }, ...[el("small", { text: lab }), el("b", { text: x.title }), x.mins ? el("span", { class: "muted", text: hm(x.mins) }) : null].filter(Boolean));
    if (res.suggested) {
      body.append(el("p", { class: "muted", text: res.a.level === "stop" ? "Mit Fieber oder Brustbeschwerden kein Training. Das kann ich nicht abwählen." : "Wegen deiner Nacht schlage ich eine Änderung vor. Du entscheidest." }),
        sCard("Geplant", res.plan, "old"), sCard("Vorschlag", res.sug, "new"),
        btn(res.a.level === "stop" ? "Verstanden" : "Vorschlag annehmen", "primary", () => finish("accept")));
      if (res.a.level !== "stop") body.append(btn("Plan behalten: " + res.plan.title, "sheet-btn", () => finish("keep")));
    } else {
      body.append(el("p", { class: "muted", text: res.plan.kind === "rest" ? "Heute ist Ruhetag." : res.a.signals ? `${res.a.signals} Erholungssignal${res.a.signals > 1 ? "e" : ""}, aber heute ist keine harte Einheit geplant. Sie bleibt so; hör auf deinen Körper.` : "Deine Werte passen. Die Einheit bleibt so." }),
        sCard("Heute", res.s, "new"), btn("Annehmen", "primary", () => finish("accept")));
    }
    body.append(btn("Training ändern", "sheet-btn ghost", () => openSwap(d, () => { if (F) draw(); })));
    if (res.s.swapped) body.append(btn("Eigene Änderung zurücknehmen", "sheet-btn ghost", () => { setSwap(d, null); draw(); }));
  }

  function pushNight(d) {
    const n = nightOf(d) || {}, J = n.journal || {}, parts = [];
    if (n.mood) parts.push(`day ${n.mood}/5`);
    const yes = EVENING.filter(([k]) => J[k] === "yes").map(([, , t]) => t.replace("?", ""));
    if (yes.length) parts.push(yes.join(", "));
    if (J.water != null) parts.push(`water ${J.water} l`);
    if (n.bed) parts.push("bed " + new Date(n.bed).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }));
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
  function renderRoutineCard() {
    const box = $("routine-card"); if (!box) return;
    clear(box);
    const d = today(), open = moDone(d) ? openItems("morning", d) : [];
    const h = new Date().getHours();
    box.append(el("div", { class: "card-h" }, el("div", null, el("h3", { text: "Routinen" }), el("p", { text: open.length ? "Übersprungen heute Morgen, jetzt nachholen?" : moDone(d) ? "Morgenroutine erledigt" : "Morgenroutine noch offen" }))));
    if (open.length) { const row = el("div", { class: "rc-open" }); for (const it of open) row.append(btn((it.ic ? it.ic + " " : "") + it.t, "rc-chip", () => openFlow("morning", { d, at: it.id, single: true }))); box.append(row); }
    const nd = nightOf(d), nightDone = !!(nd && nd.bed);
    box.append(btn(nightDone ? "Gute Nacht ✓ · nochmal öffnen" : h >= 18 || h < 4 ? "🌙 Gute-Nacht-Routine starten" : "🌙 Gute-Nacht-Routine", h >= 18 || h < 4 ? "primary" : "sheet-btn", () => openFlow("night")));
  }

  function gateMorning() {
    if (!localStorage.getItem(LS.key)) return;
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
  function moveTarget(d) {
    const sun = addDays(mondayOf(d), 6);
    for (let e = addDays(d, 1); e <= sun; e = addDays(e, 1)) {
      if (swapOf(e) || actsOn(e).length || availOn(e)) continue;
      const s = planned(e);
      if (s.hard || s.kind === "test" || !(s.kind === "ride" || s.kind === "rest")) continue;
      const nx = addDays(e, 1), pv = addDays(e, -1);
      if (nx <= sun && (planned(nx).hard || planned(nx).kind === "test")) continue;
      if (pv !== d && planned(pv).hard) continue;
      return e;
    }
    return null;
  }
  function applyChange(d, code) {
    setSwap(d, null);
    const orig = plannedRaw(d), e = orig.hard ? moveTarget(d) : null;
    localStorage.setItem(LS.swap(d), JSON.stringify({ to: code, at: Date.now(), moved: e || undefined }));
    if (e) localStorage.setItem(LS.swap(e), JSON.stringify({ to: "day:" + d, at: Date.now(), auto: d }));
    return e;
  }
  const SWAP_GROUPS = [["Leichter oder kürzer", ["indoor60", "indoor90", "run", "rest"]], ["Stattdessen Gym", ["gymA", "gymB", "gymC"]]];
  function openSwap(d, after) {
    const box = clear($("swap-body")), cur = swapOf(d), orig = plannedRaw(d);
    $("swap-title").textContent = "Training ändern · " + fmtDate(d, { weekday: "long", day: "numeric", month: "short" });
    let pickCode = null;
    const prev = el("div", { class: "mo-card hidden" });
    const ok = el("button", { type: "button", class: "primary", text: "Übernehmen", disabled: "" });
    box.append(el("p", { class: "muted small first", text: "Geplant: " + orig.title }));
    const all = [];
    for (const [g, codes] of SWAP_GROUPS) {
      const opts = el("div", { class: "sw-opts" });
      for (const code of codes) {
        const o = SWAPS.find((x) => x[0] === code); if (!o) continue;
        const b = el("button", { type: "button", class: cur && cur.to === code ? "cur" : "", text: o[1] });
        all.push(b);
        b.addEventListener("click", () => {
          pickCode = code; all.forEach((x) => x.classList.toggle("on", x === b));
          const n = swapSession(d, code);
          const e = orig.hard && !(cur && cur.moved) ? moveTarget(d) : cur && cur.moved ? cur.moved : null;
          clear(prev).append(el("p", { class: "mo-big", text: n.title }), el("ul", { class: "lines" }, ...n.lines.slice(0, 2).map((l) => el("li", { text: l }))),
            orig.hard ? el("p", { class: "sw-move", text: e ? `Der Plan passt sich an: „${orig.title}“ wandert auf ${fmtDate(e, { weekday: "long" })}.` : `„${orig.title}“ fällt diese Woche aus, es gibt keinen freien leichten Tag mehr.` }) : null);
          prev.classList.remove("hidden"); ok.disabled = false;
        });
        opts.append(b);
      }
      box.append(el("p", { class: "sw-g", text: g }), opts);
    }
    ok.addEventListener("click", () => {
      if (!pickCode) return;
      const e = applyChange(d, pickCode); closeSwap();
      showToast(e ? `Geändert. ${orig.title} jetzt am ${fmtDate(e, { weekday: "long" })}.` : "Geändert.");
      if (after) after(); renderAll();
    });
    box.append(prev, ok);
    if (cur) box.append(moBtn("Wie geplant", "sheet-btn", () => { setSwap(d, null); closeSwap(); showToast("Zurück auf den Plan."); if (after) after(); renderAll(); }));
    $("swap-sheet").classList.remove("hidden"); $("swap-scrim").classList.remove("hidden");
  }
  function closeSwap() { $("swap-sheet").classList.add("hidden"); $("swap-scrim").classList.add("hidden"); }

  // ------------------------------------------------------------ shell
  function showLogin(msg) {
    $("login").classList.remove("hidden");
    $("login-error").textContent = msg || "";
    if (msg) $("key-input").setAttribute("aria-invalid", "true"); else $("key-input").removeAttribute("aria-invalid");
    document.body.classList.add("login-only");
    renderHeader();
    status("");
  }
  function hideLogin() { $("login").classList.add("hidden"); document.body.classList.remove("login-only"); switchTab(currentTab, true); }

  function greeting() { const h = new Date().getHours(); return h < 11 ? "Guten Morgen" : h < 18 ? "Hallo" : "Guten Abend"; }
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
    document.body.dataset.tab = name;
    for (const b of $("tabs").querySelectorAll("button")) { const on = b.dataset.tab === name; b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false"); }
    for (const sec of document.querySelectorAll("section.sec")) {
      const on = wide() || sec.dataset.group === name;
      sec.classList.toggle("off", !on);
      if (on && !wide()) { sec.classList.remove("enter"); void sec.offsetWidth; sec.classList.add("enter"); }
    }
    renderAll();
    renderRest();
    if (!wide()) window.scrollTo(0, scrollPos[name] || 0);
  }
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
  function renderAll() {
    renderHeader();
    if (!S.loaded) return;
    renderToday();
    if (visible("tab-week")) renderWeek();
    if (visible("tab-trends")) renderTrends();
    if (visible("tab-gym")) renderGym();
    if (visible("tab-cycling")) renderCycling();
    if (window.OS) window.OS.render({ S, today, planned, decide, ftp, switchTab, openActivity, openCheckin, reveal, setRange: (v) => { S.range = v; if (visible("tab-trends")) renderTrends(); }, targetFtp: P.planFtp });
  }

  function applyTheme() { document.documentElement.setAttribute("data-theme", "light"); }
  function openSheet(id) { $("scrim").classList.remove("hidden"); $(id).classList.remove("hidden"); }
  function closeSheets() { $("scrim").classList.add("hidden"); for (const sh of document.querySelectorAll(".sheet")) sh.classList.add("hidden"); }

  // every dialog: focus moves in, Tab stays inside, focus goes back to what opened it
  const DIALOGS = [...document.querySelectorAll(".sheet, #palette, #share")];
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
      await Promise.all(["./", "index.html", "app.js?v=" + v, "os.js?v=" + v, "os-calc.js?v=" + v, "food.js?v=" + v, "style.css?v=" + v].map((x) => fetch(x, { cache: "reload" }).catch(() => null)));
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
  const hhmm = (iso) => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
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
      syncLine("Gleiche Gesundheitsdaten ab…", true);
      let run = null;
      for (let i = 0; i < 24; i++) {
        await wait(i ? 10000 : 5000);
        const r = await latestRun();
        if (r && new Date(r.created_at).getTime() >= since) { run = r; if (r.status === "completed") break; }
      }
      if (!run || run.status !== "completed") throw new Error("sync timeout");
      if (await load(true)) { renderAll(); announceNew(); }
      syncLine(run.conclusion === "success" ? "Aktualisiert " + hhmm(run.updated_at) : "Abgleich fehlgeschlagen. Letzter Stand " + hhmm(run.updated_at));
    } catch (e) {
      if (e.auth) syncLine("GitHub token not accepted. Check it in Settings (⋯).");
      else syncLine(last ? "Abgleich gerade nicht möglich. Letzter Stand " + hhmm(last.updated_at) : "Abgleich gerade nicht möglich.");
    } finally { syncBusy = false; }
  }

  async function start() {
    applyTheme();
    checkUpdate();
    stravaReturn();
    if (!localStorage.getItem(LS.key)) { showLogin(); return; }
    hideLogin();
    readCache(); renderAll(); gateMorning();
    if (await load()) { renderAll(); announceNew(true); gateMorning(); }
    syncOnOpen();
  }

  // events
  $("tabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) switchTab(b.dataset.tab); });
  $("key-input").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("key-save").click(); } });
  $("key-input").addEventListener("input", () => { $("login-error").textContent = ""; $("key-input").removeAttribute("aria-invalid"); });
  $("key-save").addEventListener("click", async () => {
    const k = $("key-input").value.trim();
    if (!k) { $("login-error").textContent = "Bitte füge zuerst den Schlüssel ein."; $("key-input").setAttribute("aria-invalid", "true"); $("key-input").focus(); return; }
    localStorage.setItem(LS.key, k); $("key-input").value = "";
    hideLogin();
    if (await load()) renderAll();
    gateMorning();
    syncOnOpen();
  });
  $("refresh").addEventListener("click", async () => {
    if (!localStorage.getItem(LS.key)) return;
    $("refresh").classList.add("spin");
    try { if (await load()) renderAll(); } finally { $("refresh").classList.remove("spin"); }
    syncOnOpen();
  });
  $("open-settings").addEventListener("click", () => { $("ftp-input").value = localStorage.getItem(LS.ftp) || ""; applyTheme(); openSheet("settings"); });
  $("close-settings").addEventListener("click", closeSheets);
  $("app-version").textContent = BUILD;
  $("force-update").addEventListener("click", () => freshLoad(BUILD + "-" + Date.now()));
  $("close-info").addEventListener("click", closeSheets);
  $("swap-scrim").addEventListener("click", closeSwap);
  $("swap-cancel").addEventListener("click", closeSwap);
  $("today-change").addEventListener("click", (e) => { e.stopPropagation(); openSwap(today()); });
  $("today-details").addEventListener("click", (e) => { e.stopPropagation(); openSheet("session-sheet"); });
  $("coach-w").addEventListener("click", openCoach);
  document.addEventListener("click", (e) => { const h = e.target.closest(".acc-h"); if (h) toggleAcc(h.closest("section.sec")); });
  document.addEventListener("click", (e) => { const b = e.target.closest(".info-btn"); if (b) openInfo(b.dataset.info); });
  $("scrim").addEventListener("click", closeSheets);
  $("plus").addEventListener("click", () => { closeSheets(); openSheet("quick"); });
  $("bell").addEventListener("click", () => { $("bell-dot").classList.add("hidden"); openSheet("bell-sheet"); });
  $("q-close").addEventListener("click", closeSheets);
  $("q-checkin").addEventListener("click", () => { closeSheets(); openCheckin(); });
  document.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeSheets(); });
  $("verdict").addEventListener("click", () => openSheet("session-sheet"));
  $("verdict").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openSheet("session-sheet"); } });
  $("mini-checkin").addEventListener("click", openCheckin);
  $("mini-sleep").addEventListener("click", openSleep);
  $("mini-fuel").addEventListener("click", openFuel);
  $("open-guide").addEventListener("click", openGuide);
  $("s-guide").addEventListener("click", () => { closeSheets(); openGuide(); });
  $("strava-id").value = localStorage.getItem("coach.stravaId") || "";
  $("gh-token").value = localStorage.getItem(GHK) ? "••••••••" : "";
  $("gh-save").addEventListener("click", () => {
    const t = $("gh-token").value.trim();
    if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(t)) { $("gh-token").focus(); return; }
    localStorage.setItem(GHK, t); $("gh-token").value = "••••••••"; $("gh-save").textContent = "Gespeichert ✓";
    closeSheets(); syncOnOpen();
  });
  $("gh-forget").addEventListener("click", () => { localStorage.removeItem(GHK); $("gh-token").value = ""; syncLine(""); });
  $("strava-connect").addEventListener("click", () => {
    const id = $("strava-id").value.trim();
    if (!/^\d+$/.test(id)) { $("strava-id").focus(); return; }
    localStorage.setItem("coach.stravaId", id);
    const back = location.origin + location.pathname;
    location.href = "https://www.strava.com/oauth/authorize?" + new URLSearchParams({ client_id: id, response_type: "code", redirect_uri: back, approval_prompt: "force", scope: "activity:read_all" });
  });
  $("strava-copy").addEventListener("click", async () => {
    const f = $("strava-code"); f.select();
    try { await navigator.clipboard.writeText(f.value); $("strava-copy").textContent = "Copied ✓"; } catch (e) { document.execCommand("copy"); $("strava-copy").textContent = "Copied ✓"; }
  });
  $("bike-mode").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; localStorage.setItem("coach.bikeMode", b.dataset.v); ensureBike(); renderBikeKm(S.activities.filter(isRideAct)); });
  $("tc-go").addEventListener("click", timerToggle);
  $("tc-stop").addEventListener("click", timerStop);
  $("rest-go").addEventListener("click", restToggle);
  $("rest-plus").addEventListener("click", restPlus);
  $("rest-presets").addEventListener("click", (e) => { const b = e.target.closest("button[data-s]"); if (b) restPreset(Number(b.dataset.s)); });
  $("rest-pill").addEventListener("click", () => $("rest-card").scrollIntoView({ behavior: calm.matches ? "auto" : "smooth", block: "center" }));
  new IntersectionObserver((es) => { restCardVisible = es.some((x) => x.isIntersecting); renderRest(); }, { threshold: 0.3 }).observe($("rest-card"));
  renderRest();
  $("toast").addEventListener("click", () => { const id = $("toast").dataset.id; hideToast(); if (id) openActivity(id); });
  $("q-timeoff").addEventListener("click", () => { closeSheets(); S.weekOffset = 0; switchTab("week"); $("avail").open = true; setTimeout(() => $("avail-h").scrollIntoView({ behavior: calm.matches ? "auto" : "smooth", block: "start" }), 60); });
  $("ftp-save").addEventListener("click", () => {
    const v = parseInt($("ftp-input").value, 10);
    if (v > 0) localStorage.setItem(LS.ftp, String(v)); else localStorage.removeItem(LS.ftp);
    closeSheets(); renderAll();
  });
  $("key-forget").addEventListener("click", () => {
    for (const k of Object.keys(localStorage)) if (k === LS.key || k === LS.cache) localStorage.removeItem(k);
    S.loaded = false; S.wellness = {}; S.activities = [];
    closeSheets(); showLogin("Der Schlüssel wurde von diesem Gerät entfernt.");
  });
  $("sore").addEventListener("click", () => { const d = today(); saveCheckin(d, { sore: !((checkin(d) || {}).sore) }); });
  $("sick").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) saveCheckin(today(), { sick: b.dataset.v }); });
  $("av-mode").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; avMode = b.dataset.v; for (const x of $("av-mode").querySelectorAll("button")) x.classList.toggle("on", x === b); });
  $("av-save").addEventListener("click", saveAvail);
  $("week-prev").addEventListener("click", () => { S.weekOffset--; openRow = null; renderWeek(); });
  $("week-next").addEventListener("click", () => { S.weekOffset++; openRow = null; renderWeek(); });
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
