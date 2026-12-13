/* Training OS: all numbers for the dashboard, computed in the browser from intervals.icu data.
   Formulas follow the "Training OS" prompt by felsr.com, adapted from running to cycling:
   load from heart rate, fitness/fatigue 42/7 days, acute:chronic, monotony, weekly volume,
   test-day chance (Zwift Ramp Test instead of a race), speed at the same heart rate, records. */
(function () {
  "use strict";
  const DAY = 86400000;
  const pad = (n) => String(n).padStart(2, "0");
  const utc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const ymdU = (t) => { const d = new Date(t); return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); };
  const add = (s, n) => ymdU(utc(s) + n * DAY);
  const diff = (a, b) => Math.round((utc(b) - utc(a)) / DAY); // days from a to b
  const wdOf = (s) => (new Date(utc(s)).getUTCDay() + 6) % 7; // 0 = Monday
  const mondayOf = (s) => add(s, -wdOf(s));
  const median = (a) => { const s = a.filter((x) => x != null && isFinite(x)).sort((x, y) => x - y); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const mean = (a) => { const s = a.filter((x) => x != null && isFinite(x)); return s.length ? s.reduce((x, y) => x + y, 0) / s.length : null; };
  const sum = (a) => a.reduce((x, y) => x + (y || 0), 0);

  // names that sound like a quality session (German and English). "Intervals icu:" is just the sync prefix.
  const QUAL = /×|\d\s*x\s*\d|schwelle|tempo|intervall|interval|rennen|wettkampf|steigerung|einfahren|race|sweet ?spot|\bss\b|threshold|vo2|ramp|ftp|test|opener|over.?under|sprint|30\/30|attack/i;
  const isQual = (name) => QUAL.test(String(name || "").replace(/intervals[ .]?icu:?/i, ""));
  const TEST_RX = /ramp|ftp[ -]?test/i;

  function sportOf(t) {
    t = t || "";
    if (/Ride|Cycl|Velomobile/.test(t)) return "Rad";
    if (/WeightTraining|Workout|Crossfit|Yoga|Pilates/.test(t)) return "Kraft";
    if (/TrailRun/.test(t)) return "Trail";
    if (/Run/.test(t)) return "Lauf";
    if (/Hike|Walk/.test(t)) return "Wandern";
    if (/Swim/.test(t)) return "Schwimmen";
    return "Sonstiges";
  }
  const NOHR_FACTOR = { Kraft: 0.55, Rad: 0.65, Wandern: 0.6, Lauf: 0.75, Trail: 0.8, Schwimmen: 0.65, Sonstiges: 0.6 };

  function norm(a) {
    const st = String(a.start_date_local || "");
    const day = st.slice(0, 10), hour = +st.slice(11, 13) || 0, minute = +st.slice(14, 16) || 0;
    const secs = a.moving_time || a.elapsed_time || 0;
    const km = a.distance ? a.distance / 1000 : null;
    const sport = sportOf(a.type);
    return {
      id: a.id, day, hour, minute, wd: day ? wdOf(day) : 0, sport, type: a.type || "",
      indoor: !!(a.trainer || /Virtual/.test(a.type || "")), name: a.name || "", secs,
      km: km && km > 0.05 ? km : null, hr: a.average_heartrate || null, maxhr: a.max_heartrate || null,
      elev: a.total_elevation_gain != null ? a.total_elevation_gain : null, cal: a.calories || null,
      cad: a.average_cadence || null, watts: a.icu_weighted_avg_watts || a.icu_average_watts || null,
      gear: a.gear && a.gear.name ? a.gear.name : null, raw: a
    };
  }

  // powers from an intervals.icu power curve (secs/watts arrays)
  function curveAt(c, s) {
    if (!c || !c.secs) return null;
    const i = c.secs.indexOf(s);
    if (i < 0) return null;
    const w = (c.watts || c.values || [])[i];
    return w ? { w, act: (c.activity_id || [])[i] || null } : null;
  }

  // normal distribution
  function erf(x) { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; }
  const cdf = (x, m, s) => 0.5 * (1 + erf((x - m) / (s * Math.SQRT2)));

  /** C: { S, today, planned(d), weightKg } */
  function compute(C, rangeDays) {
    const S = C.S, T = C.today;
    const ath = S.athlete || {};
    const ss = (ath.sportSettings || []).find((s) => (s.types || []).includes("Ride")) || {};
    const R = rangeDays || 365;

    // ---------- parameters
    const lthr = ss.lthr || 178;
    const rhrs = []; for (let i = 0; i < 28; i++) { const w = S.wellness[add(T, -i)]; if (w && w.restingHR) rhrs.push(w.restingHR); }
    let rest, restSrc;
    if (rhrs.length >= 5) { rest = Math.round(median(rhrs)); restSrc = "gemessen, Median aus " + rhrs.length + " Tagen"; }
    else if (ath.icu_resting_hr) { rest = ath.icu_resting_hr; restSrc = "aus intervals.icu"; }
    else { rest = 50; restSrc = "angenommen"; }
    let weight = ath.icu_weight || null;
    for (let i = 0; i < 60 && !weight; i++) { const w = S.wellness[add(T, -i)]; if (w && w.weight) weight = w.weight; }
    weight = weight || 79;
    const bounds = [0.85, 0.9, 0.95, 1].map((p) => Math.round(p * lthr));
    const zoneOf = (hr) => hr < bounds[0] ? 1 : hr < bounds[1] ? 2 : hr < bounds[2] ? 3 : hr < bounds[3] ? 4 : 5;

    // ---------- activities
    const acts = (S.activities || []).map(norm).filter((a) => a.day && a.day <= T).sort((a, b) => (a.day + pad(a.hour) + pad(a.minute)).localeCompare(b.day + pad(b.hour) + pad(b.minute)));
    let estimated = 0;
    for (const a of acts) {
      const h = a.secs / 3600;
      if (a.hr && a.hr > rest) { const f = (a.hr - rest) / (lthr - rest); a.load = h * f * f * 100; }
      else { const f = NOHR_FACTOR[a.sport] || 0.6; a.load = h * f * f * 100; a.loadEst = true; estimated++; }
      a.qual = a.sport === "Rad" && isQual(a.name);
      a.test = a.sport === "Rad" && TEST_RX.test(a.name);
      a.kmh = a.km && a.secs ? a.km / (a.secs / 3600) : null;
    }
    const ride = (a) => a.sport === "Rad";
    const from365 = add(T, -364), fromR = add(T, -(R - 1)), from84 = add(T, -83);
    const y = acts.filter((a) => a.day >= from365);
    const inR = acts.filter((a) => a.day >= fromR);

    // max HR: highest ride max HR that a second ride gets within 3 beats of
    const mx = acts.filter((a) => a.maxhr && a.maxhr <= 215).map((a) => a.maxhr).sort((a, b) => b - a);
    let maxHr = null;
    for (let i = 0; i < mx.length - 1 && maxHr == null; i++) if (mx[i] - mx[i + 1] <= 3) maxHr = mx[i];
    const maxHrSrc = maxHr ? "aus deinen Einheiten" : "aus intervals.icu";
    if (!maxHr) maxHr = ss.max_hr || null;

    // ---------- daily load, fitness, fatigue
    const first = acts.length ? acts[0].day : add(T, -400);
    const nDays = diff(first, T) + 1;
    const days = [], loadOf = {};
    for (let i = 0; i < nDays; i++) days.push(add(first, i));
    for (const a of acts) loadOf[a.day] = (loadOf[a.day] || 0) + a.load;
    const dl = days.map((d) => loadOf[d] || 0);
    const init = mean(dl.slice(0, 28)) || 0;
    let ctl = init, atl = init;
    const series = [];
    for (let i = 0; i < days.length; i++) {
      ctl += (dl[i] - ctl) / 42; atl += (dl[i] - atl) / 7;
      series.push({ d: days[i], load: dl[i], ctl, atl, form: ctl - atl });
    }
    const at = (d) => series.find((p) => p.d === d) || null;
    const now = series[series.length - 1] || { ctl: 0, atl: 0, form: 0 };
    const wk = at(add(T, -7));
    const ramp = wk ? now.ctl - wk.ctl : null;
    const sumDays = (a, b) => { let s = 0; for (let d = a; d <= b; d = add(d, 1)) s += loadOf[d] || 0; return s; };
    const acute = sumDays(add(T, -6), T), chronic = sumDays(add(T, -34), add(T, -7)) / 4;
    const acwr = chronic > 0 ? acute / chronic : null;
    const l7 = []; for (let i = 6; i >= 0; i--) l7.push(loadOf[add(T, -i)] || 0);
    const m7 = mean(l7), sd7 = Math.sqrt(mean(l7.map((x) => (x - m7) * (x - m7))));
    const monotony = sd7 > 0 ? m7 / sd7 : null;

    // ---------- weeks (Monday to Sunday): 52 complete + the current one
    const mon0 = mondayOf(T), weeks = [];
    for (let i = 52; i >= 0; i--) {
      const mon = add(mon0, -7 * i), end = add(mon, 6);
      const w = acts.filter((a) => a.day >= mon && a.day <= end);
      const rides = w.filter(ride);
      weeks.push({ mon, current: i === 0, h: sum(rides.map((a) => a.secs)) / 3600, km: sum(rides.map((a) => a.km)), rides: rides.length, load: sum(w.map((a) => a.load)), all: w.length });
    }
    for (let i = 0; i < weeks.length; i++) { const p = weeks.slice(Math.max(0, i - 4), i); weeks[i].avg4 = p.length === 4 ? mean(p.map((w) => w.h)) : null; }
    let jump = null;
    for (let i = weeks.length - 2; i >= 4 && !jump; i--) { const w = weeks[i]; if (w.h >= 3 && w.avg4 != null && w.h > w.avg4 * 1.3) jump = { mon: w.mon, h: w.h, avg: w.avg4, pct: Math.round((w.h / w.avg4 - 1) * 100) }; }
    const done = weeks.slice(0, -1);
    const last4 = done.slice(-4);
    // weekly target: ride hours of the plan for this week
    let planMins = 0;
    for (let i = 0; i < 7; i++) { try { const s = C.planned(add(mon0, i)); if (s && /ride|test/.test(s.kind) && s.mins) planMins += s.mins; } catch (e) { /* no plan */ } }
    const target = planMins ? { h: planMins / 60, src: "Plan" } : { h: mean(last4.map((w) => w.h)) || 0, src: "abgeleitet" };
    // consistency: weeks with at least 3 rides
    const hit = (w) => w.rides >= 3;
    let streak = 0; for (let i = done.length - 1; i >= 0 && hit(done[i]); i--) streak++;
    if (hit(weeks[weeks.length - 1])) streak++;
    let longest = 0, run = 0; for (const w of weeks) { run = hit(w) ? run + 1 : 0; longest = Math.max(longest, run); }
    const hits6 = done.slice(-6).filter(hit).length;
    // active days
    const activeSet = new Set(y.map((a) => a.day)), rideSet = new Set(y.filter(ride).map((a) => a.day));
    let dayStreak = 0, dayStreakEnd = null, r2 = 0;
    for (let d = from365; d <= T; d = add(d, 1)) { r2 = activeSet.has(d) ? r2 + 1 : 0; if (r2 > dayStreak) { dayStreak = r2; dayStreakEnd = d; } }
    let curDays = 0; for (let d = T; activeSet.has(d); d = add(d, -1)) curDays++;

    // ---------- year totals (12 months)
    const yr = y.filter(ride);
    const year = {
      km: sum(yr.map((a) => a.km)), rides: yr.length, h: sum(yr.map((a) => a.secs)) / 3600,
      elev: sum(yr.map((a) => a.elev)), elevKnown: yr.filter((a) => a.elev != null).length,
      allH: sum(y.map((a) => a.secs)) / 3600, sessions: y.length,
      cal: sum(y.map((a) => a.cal)), calN: y.filter((a) => a.cal).length,
      indoorH: sum(yr.filter((a) => a.indoor).map((a) => a.secs)) / 3600, outdoorKm: sum(yr.filter((a) => !a.indoor).map((a) => a.km)),
      indoorN: yr.filter((a) => a.indoor).length, outdoorN: yr.filter((a) => !a.indoor).length
    };
    let revs = 0, revsEst = 0;
    for (const a of yr) { const mins = a.secs / 60; if (a.cad) revs += a.cad * mins; else { revs += 85 * mins; revsEst++; } }
    year.revs = revs; year.revsEst = revsEst;

    // per day for the skyline and the calendar (last 365 days)
    const daysY = [];
    for (let d = from365; d <= T; d = add(d, 1)) {
      const r = y.filter((a) => a.day === d);
      const rr = r.filter(ride);
      daysY.push({ d, km: sum(rr.map((a) => a.km)), rideH: sum(rr.map((a) => a.secs)) / 3600, load: sum(r.map((a) => a.load)), ride: rr.length > 0, active: r.length > 0, names: r.map((a) => a.name) });
    }
    // best month (ride km)
    const months = {};
    for (const a of yr) { const k = a.day.slice(0, 7); months[k] = (months[k] || 0) + (a.km || 0); }
    let bestMonth = null; for (const k in months) if (!bestMonth || months[k] > bestMonth.km) bestMonth = { m: k, km: months[k] };

    // ---------- power and the test
    const curves = S.curves || {};
    const c1y = curves["1y"], c84 = curves["84d"];
    const actById = {}; for (const a of acts) actById[a.id] = a;
    const best = (s, c) => { const p = curveAt(c || c1y, s); if (!p) return null; const a = actById[p.act]; return { w: p.w, wkg: p.w / weight, day: a ? a.day : null, name: a ? a.name : null }; };
    const powerRides84 = acts.filter((a) => ride(a) && a.day >= from84 && a.watts).length;
    const models = (c1y && c1y.powerModels) || [];
    const morton = models.find((m) => m.type === "MORTON_3P") || models[0] || null;
    const model = morton ? { cp: morton.criticalPower, wp: morton.wPrime, pmax: morton.pMax || null, ftp: morton.ftp } : null;
    const predictP = (t) => { if (!model || !model.cp || !model.wp) return null; const k = model.pmax && model.pmax > model.cp ? model.wp / (model.pmax - model.cp) : 0; return model.cp + model.wp / (t + k); };
    const eftp = (S.activities || []).map((a) => a.icu_rolling_ftp).find((v) => v) || (model && model.ftp) || null;
    // three ways to predict the test, like the four distances in the prompt
    const b60 = best(60, c84) || best(60), b1200 = best(1200, c84) || best(1200);
    const ages = (b) => b && b.day ? diff(b.day, T) : 999;
    const ways = {
      ramp: b60 ? { key: "ramp", label: "Ramp-Test", pred: Math.round(0.75 * b60.w), basis: b60, factor: 0.75, basisLabel: "beste 1 min", need: (t) => Math.round(t / 0.75), needLabel: "nötige 1 min" } : null,
      t20: b1200 ? { key: "t20", label: "20-min-Test", pred: Math.round(0.95 * b1200.w), basis: b1200, factor: 0.95, basisLabel: "beste 20 min", need: (t) => Math.round(t / 0.95), needLabel: "nötige 20 min" } : null,
      model: eftp ? { key: "model", label: "Modell", pred: Math.round(eftp), basis: null, factor: 1, basisLabel: "eFTP aus der Leistungskurve", need: (t) => t, needLabel: "nötige FTP" } : null
    };
    const BAND = { ramp: 0.04, t20: 0.03, model: 0.05 };
    for (const k in ways) {
      const w = ways[k]; if (!w) continue;
      let sd = w.pred * BAND[k], why = [];
      if (w.basis && ages(w.basis) > 90) { sd *= 1.25; why.push("Beleg älter als 90 Tage"); }
      if (powerRides84 < 3) { sd *= 1.25; why.push("weniger als 3 Fahrten mit Leistung in 12 Wochen"); }
      w.sd = Math.max(1, Math.round(sd)); w.why = why.length ? why.join(", ") : "normale Tagesform (± " + Math.round(BAND[k] * 100) + " %)";
    }
    const chanceFor = (w, target) => w ? Math.round(100 * (1 - cdf(target - 0.5, w.pred, w.sd))) : null;
    // the next test from the plan (calendar first, then generated sessions)
    let test = null;
    for (let i = 0; i <= 140 && !test; i++) {
      const d = add(T, i);
      let s = null; try { s = C.planned(d); } catch (e) { s = null; }
      if (s && (s.kind === "test" || TEST_RX.test(s.title || ""))) test = { d, title: s.title, inDays: i };
    }
    const targetW = C.targetFtp || 201;
    const testInfo = ways.ramp ? { way: ways.ramp, target: targetW, chance: chanceFor(ways.ramp, targetW) } : null;

    // ---------- speed at the same heart rate (outdoor rides)
    const out = acts.filter((a) => ride(a) && !a.indoor && a.hr && a.kmh && a.km >= 15 && a.km <= 120 && a.day >= fromR);
    const medSpd = median(out.map((a) => a.kmh));
    let dropped = 0;
    const clean = out.filter((a) => {
      const ok = !a.qual && !a.test && (a.elev == null || a.elev / a.km <= 8) && medSpd && Math.abs(a.kmh / medSpd - 1) <= 0.25;
      if (!ok) dropped++; return ok;
    });
    let band = null;
    for (let lo = 100; lo <= 190; lo++) { const n = clean.filter((a) => a.hr >= lo && a.hr < lo + 6).length; if (!band || n > band.n) band = { lo, hi: lo + 5, n }; }
    const inBand = band ? clean.filter((a) => a.hr >= band.lo && a.hr < band.lo + 6) : [];
    const byMonth = {};
    for (const a of inBand) { const k = a.day.slice(0, 7); (byMonth[k] = byMonth[k] || []).push(a.kmh); }
    const monthsR = [];
    for (let m = fromR.slice(0, 7); m <= T.slice(0, 7);) { const v = byMonth[m]; monthsR.push({ m, n: v ? v.length : 0, v: v && v.length >= 3 ? median(v) : null }); const yy = +m.slice(0, 4), mm = +m.slice(5, 7); m = mm === 12 ? (yy + 1) + "-01" : yy + "-" + pad(mm + 1); }
    const valid = monthsR.filter((x) => x.v != null);
    const q1 = inBand.filter((a) => a.day < add(fromR, 91)), q4 = inBand.filter((a) => a.day > add(T, -91));
    let spd = null;
    if (q1.length >= 3 && q4.length >= 3) spd = { early: median(q1.map((a) => a.kmh)), late: median(q4.map((a) => a.kmh)), how: "erste gegen letzte 91 Tage" };
    else if (valid.length >= 2) spd = { early: valid[0].v, late: valid[valid.length - 1].v, how: "erster gegen letzten Monat mit genug Fahrten", em: valid[0].m, lm: valid[valid.length - 1].m };
    const speedHr = { band, months: monthsR, spd, dropped, n: inBand.length, total: out.length };

    // ---------- intensity and habits
    const r84 = acts.filter((a) => ride(a) && a.day >= from84);
    const easy = r84.filter((a) => !a.qual && !a.test && a.hr && a.secs >= 1200);
    const easyHigh = easy.filter((a) => a.hr >= bounds[1]);
    const hard = acts.filter((a) => ride(a) && a.day >= from84 && (a.qual || a.test));
    const hardOver = hard.filter((a) => a.hr && a.hr >= lthr);
    const hardDays = new Set(hard.map((a) => a.day));
    let b2b = 0; for (const d of hardDays) if (hardDays.has(add(d, 1))) b2b++;
    const zmin = [0, 0, 0, 0, 0];
    for (const a of inR) if (ride(a) && a.hr) zmin[zoneOf(a.hr) - 1] += a.secs / 60;
    const ztot = sum(zmin);
    const intensity = { zmin, pct: zmin.map((m) => ztot ? m / ztot * 100 : 0), easyPct: ztot ? (zmin[0] + zmin[1]) / ztot * 100 : null, easyN: easy.length, easyHigh, easyMedHr: median(easy.map((a) => a.hr)), easyMedSpd: median(easy.filter((a) => a.kmh && !a.indoor).map((a) => a.kmh)), hardN: hard.length, hardOver: hardOver.length, b2b };
    const grid = []; for (let i = 0; i < 7; i++) grid.push(new Array(24).fill(0));
    const rR = inR.filter(ride);
    for (const a of rR) grid[a.wd][a.hour]++;
    let top = null; for (let w = 0; w < 7; w++) for (let h = 0; h < 24; h++) if (grid[w][h] && (!top || grid[w][h] > top.n)) top = { wd: w, h, n: grid[w][h] };
    const habits = { grid, top, before9: rR.length ? rR.filter((a) => a.hour < 9).length / rR.length * 100 : null, n: rR.length, wdCount: [0, 1, 2, 3, 4, 5, 6].map((w) => rR.filter((a) => a.wd === w).length) };
    const sports = {}; for (const a of inR) sports[a.sport] = (sports[a.sport] || 0) + a.secs / 3600;

    // ---------- records (12 months)
    const rec = [];
    const rb = (k, s) => { const b = best(s); if (b) rec.push({ k, v: b.w, unit: "W", sub: b.wkg, day: b.day }); };
    rb("Beste 1 min", 60); rb("Beste 5 min", 300); rb("Beste 20 min", 1200);
    const longestRide = yr.filter((a) => a.km).sort((a, b) => b.km - a.km)[0];
    if (longestRide) rec.push({ k: "Längste Fahrt", v: longestRide.km, unit: "km", day: longestRide.day, d: 1 });
    const bigWeek = weeks.filter((w) => w.mon >= add(from365, -6)).sort((a, b) => b.km - a.km)[0];
    if (bigWeek && bigWeek.km) rec.push({ k: "Größte Woche", v: bigWeek.km, unit: "km", day: bigWeek.mon, week: true });
    const mostElev = y.filter((a) => a.elev).sort((a, b) => b.elev - a.elev)[0];
    if (mostElev) rec.push({ k: "Meiste Höhenmeter", v: mostElev.elev, unit: "m", day: mostElev.day });
    const earliest = y.slice().sort((a, b) => (a.hour * 60 + a.minute) - (b.hour * 60 + b.minute))[0];
    if (earliest) rec.push({ k: "Früheste Einheit", time: pad(earliest.hour) + ":" + pad(earliest.minute), day: earliest.day });
    if (dayStreak) rec.push({ k: "Längste Tagesserie", v: dayStreak, unit: dayStreak === 1 ? "Tag" : "Tage", day: dayStreakEnd });

    // ---------- the week of the plan
    // on Sunday the coming week is more useful than the one that is ending
    const wStart = wdOf(T) === 6 ? add(mon0, 7) : mon0;
    const week = [];
    for (let i = 0; i < 7; i++) {
      const d = add(wStart, i);
      let s = null; try { s = C.planned(d); } catch (e) { s = null; }
      const did = acts.filter((a) => a.day === d);
      week.push({ d, s, did, past: d < T, today: d === T });
    }

    return {
      T, R, lthr, lthrSrc: ss.lthr ? "Einstellung in intervals.icu" : "angenommen", rest, restSrc, weight, maxHr, maxHrSrc, bounds, zoneOf,
      acts, y, inR, estimated, series, now, ramp, acute, chronic, acwr, monotony, l7,
      weeks, jump, target, streak, longest, hits6, activeDays: activeSet.size, rideDays: rideSet.size, dayStreak, dayStreakEnd, curDays,
      year, daysY, bestMonth, months,
      curves: { c1y, c84 }, best, model, predictP, eftp, ways, chanceFor, test, testInfo, powerRides84,
      speedHr, intensity, habits, sports, rec, week, mon0, add, diff, cdf, isQual
    };
  }

  window.OSCALC = { compute, add, diff, wdOf, mondayOf, median, mean, sum, cdf, isQual };
})();
