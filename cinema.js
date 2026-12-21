/* Cinema dashboard on the Overview: Ride/Gym Galaxy, Ghost Mode, Performance DNA, Activity, Pulse, Soundwave, Form wave.
   Every number is computed here from the activities intervals.icu sends (rides) and the Bevel sets in the gym sessions.
   window.CINEMA.render(top, cards, { rides, gym, today, easyHr }) draws into two containers; CINEMA.stop() pauses it.
   rides: { t: "YYYY-MM-DDTHH:MM", min, km, v (m/s), hr }   gym: { t, min, hr, tons } */
(function () {
  "use strict";
  const DAY = 86400000;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  const d0 = (s) => new Date(s.slice(0, 10) + "T00:00:00Z").getTime();
  const hourOf = (s) => +s.slice(11, 13) || 12;
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  function linreg(xs, ys) {
    const mx = mean(xs), my = mean(ys); let sxy = 0, sxx = 0;
    for (let i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) * (xs[i] - mx); }
    const b = sxx ? sxy / sxx : 0; return { a: my - b * mx, b };
  }
  function mmss(min) { const s = Math.round(Math.abs(min) * 60), m = Math.floor(s / 60), r = s % 60; return m + ":" + (r < 10 ? "0" : "") + r; }

  /* ------------------------------------------------------------ metrics */
  function compute(items, kind, todayStr, easyHr) {
    if (!items.length) return null;
    const amount = kind === "ride" ? (r) => r.km : (g) => g.tons;
    const xOf = kind === "ride" ? (r) => 1000 / (r.v * 60) : (g) => g.tons * 1000 / g.min; // min/km  |  kg/min
    const easy = kind === "ride" ? (r) => r.hr != null && r.hr <= easyHr : (g) => g.hr != null;
    const today = d0(todayStr), yearAgo = today - 365 * DAY;
    const all = items.map((it, i) => Object.assign({}, it, { day: d0(it.t), i, load: it.hr != null ? it.min * it.hr / 150 : it.min }));
    const year = all.filter((o) => o.day > yearAgo && o.day <= today);
    // galaxy + regression of HR on x; more than 1 SD above the line = glows
    const gal = year.filter((o) => o.hr != null && (kind === "gym" ? o.tons > 0 && o.min >= 10 : o.v > 0 && o.km > 0));
    gal.forEach((o) => { o.x = xOf(o); o.size = amount(o); });
    let reg = null, sd = 0, outliers = 0, top = null;
    if (gal.length >= 3) {
      reg = linreg(gal.map((o) => o.x), gal.map((o) => o.hr));
      gal.forEach((o) => { o.res = o.hr - (reg.a + reg.b * o.x); });
      sd = Math.sqrt(gal.reduce((s, o) => s + o.res * o.res, 0) / (gal.length - 1));
      gal.forEach((o) => { o.out = o.res > sd; });
      outliers = gal.filter((o) => o.out).length;
      top = gal.filter((o) => o.day > today - 30 * DAY).sort((a, b) => b.res - a.res)[0] || null;
    }
    // load = min x HR / 150; fitness 42-day EWMA, fatigue 7-day EWMA, form = fitness - fatigue
    const first = Math.min(...all.map((o) => o.day));
    const nDays = Math.max(1, Math.round((today - first) / DAY) + 1);
    const loads = new Array(nDays).fill(0);
    all.forEach((o) => { const k = Math.round((o.day - first) / DAY); if (k >= 0 && k < nDays) loads[k] += o.load; });
    const fit = [], fat = []; let f = 0, g = 0;
    for (let k = 0; k < nDays; k++) { f += (loads[k] - f) / 42; g += (loads[k] - g) / 7; fit.push(f); fat.push(g); }
    const formToday = fit[nDays - 1] - fat[nDays - 1];
    const fitChange4w = fit[nDays - 1] - (nDays > 28 ? fit[nDays - 1 - 28] : 0);
    const dna = { fit: fit.slice(-84), fat: fat.slice(-84) };
    const score = Math.max(0, Math.min(100, (formToday + 30) / 40 * 100));
    const word = score < 20 ? "Very tired" : score < 45 ? "Tired" : score < 70 ? "Balanced" : score < 90 ? "Fresh" : "Very fresh";
    // soundwave: one stroke per session in the last 12 months, top 7 % lit
    const sw = year.slice().sort((a, b) => (a.t < b.t ? -1 : 1));
    const nTop = Math.ceil(sw.length * 0.07);
    const thr = sw.length ? sw.map((o) => o.load).sort((a, b) => b - a)[nTop - 1] : 0;
    const wave = sw.map((o) => ({ pos: (o.day - yearAgo) / (today - yearAgo), load: o.load, hot: o.load >= thr }));
    const total = year.reduce((s, o) => s + amount(o), 0);
    const longest = year.length ? Math.max(...year.map(amount)) : 0;
    // this week (Mon-Sun); without a session this week: the latest week that has one
    const dow = (new Date(today).getUTCDay() + 6) % 7, mon = today - dow * DAY;
    const weekOf = (m) => all.filter((o) => o.day >= m && o.day < m + 7 * DAY);
    let wk = weekOf(mon), wkMon = mon, fallback = false;
    while (!wk.length && wkMon > first) { wkMon -= 7 * DAY; wk = weekOf(wkMon); fallback = true; }
    const pills = wk.map((o) => { const h = hourOf(o.t); return { d: Math.round((o.day - wkMon) / DAY), slot: h < 11 ? 0 : h < 16 ? 1 : 2, amt: amount(o) }; });
    const weekAmount = wk.reduce((s, o) => s + amount(o), 0);
    const hrDays = [];
    for (let dd = 0; dd < 7; dd++) {
      const e = wk.filter((o) => Math.round((o.day - wkMon) / DAY) === dd && easy(o)).map((o) => Math.round(o.hr));
      hrDays.push(e.length ? [Math.min(...e), Math.max(...e)] : null);
    }
    const easyAll = wk.filter(easy).map((o) => o.hr);
    const hrAvg = easyAll.length ? mean(easyAll) : null;
    const w12 = all.filter((o) => o.day > today - 84 * DAY && o.day <= today);
    const perWeekAmt = w12.reduce((s, o) => s + amount(o), 0) / 12, perWeekN = w12.length / 12;
    // ghost: best 3 of the last 8 weeks against the same 8 weeks a year ago, or your first 8 weeks while there is no year yet
    const ghostMode = first <= today - 395 * DAY ? "year" : "start";
    const nowW = all.filter((o) => o.day > today - 56 * DAY && o.day <= today);
    const refStart = ghostMode === "year" ? today - 365 * DAY - 56 * DAY : first - DAY;
    const refW = all.filter((o) => o.day > refStart && o.day <= refStart + 56 * DAY);
    function est(list) {
      if (kind === "ride") {
        const c = list.filter((o) => o.km > 0 && o.min > 0 && o.v > 0).sort((a, b) => b.v - a.v).slice(0, 3);
        return c.length < 3 ? null : mean(c.map((o) => o.min * Math.pow(10 / o.km, 1.06))); // Riegel, 10 km
      }
      const c = list.filter((o) => o.tons > 0 && o.min >= 10).sort((a, b) => b.tons / b.min - a.tons / a.min).slice(0, 3);
      return c.length < 3 ? null : mean(c.map((o) => o.tons * 1000 / o.min * 60)); // kg in 60 min
    }
    const gNow = est(nowW), gRef = ghostMode === "start" && nowW.some((o) => refW.includes(o)) ? null : est(refW);
    let ghost = null;
    if (gNow != null && gRef != null) {
      ghost = { mode: ghostMode, now: gNow, ref: gRef, refFrom: refStart + DAY, refTo: refStart + 56 * DAY };
      if (kind === "ride") { ghost.lead = gRef - gNow; ghost.text = (ghost.lead >= 0 ? "+" : "−") + mmss(ghost.lead); }
      else { ghost.lead = gNow - gRef; ghost.text = (ghost.lead >= 0 ? "+" : "−") + Math.round(Math.abs(ghost.lead)) + " kg"; }
    }
    return { kind, today, yearAgo, gal, reg, sd, outliers, top, dna, formToday, fitChange4w, score, word, wave, total, count: year.length, longest,
      pills, weekMon: wkMon, weekFallback: fallback, weekAmount, hrDays, hrAvg, perWeekAmt, perWeekN, ghost };
  }

  /* ------------------------------------------------------------ markup (constant; data goes in with textContent) */
  const SVG = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const TOP = `<div class="cn-gal">
      <canvas class="cn-cv" id="cn-galaxy" aria-hidden="true"></canvas>
      <div class="cn-photo" id="cn-photo"></div>
      <div class="cn-bar">
        <div class="cn-seg" role="tablist" aria-label="Galaxy"><button type="button" class="cn-pill on" data-cn="ride" role="tab">Ride</button><button type="button" class="cn-pill" data-cn="gym" role="tab">Gym</button></div>
        <button type="button" class="cn-pill cn-ph" id="cn-photo-btn" aria-label="Choose a background photo">${SVG('<rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="12" cy="12" r="3.2"/>')}</button>
        <input type="file" id="cn-photo-in" accept="image/*" hidden>
      </div>
      <div class="cn-glass cn-label"><div class="cn-row"><div><h3 id="cn-g-title"></h3><p id="cn-g-sub"></p></div><b class="cn-n" id="cn-g-out">0</b></div>
        <div class="cn-leg"><span><i class="hot"></i><span id="cn-g-leg"></span></span><span><i></i>On the Line</span></div></div>
      <div class="cn-glass cn-tip" id="cn-tip"><b></b><span></span><span class="hot"></span></div>
    </div>`;
  const CARD = (id, ic, title, per, body) => `<section class="cn-glass cn-card" id="${id}"><div class="cn-hd"><span class="cn-ic">${SVG(ic)}</span><h3>${title}</h3><span class="cn-per" id="${id}-per">${per}</span></div>${body}</section>`;
  const CARDS = `<div class="cn-cards">
    ${CARD("cn-ghost", '<path d="M6 20V10a6 6 0 0 1 12 0v10l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5z"/><circle cx="10" cy="10.5" r=".9" fill="currentColor"/><circle cx="14" cy="10.5" r=".9" fill="currentColor"/>', "Ghost Mode", "",
      `<div class="cn-days" id="cn-gdays"></div><div class="cn-gauge"><canvas id="cn-gauge"></canvas><div class="cn-mid"><small id="cn-gh-ll">Ahead</small><b class="cn-grad" id="cn-gh-lead"></b></div></div>
       <div class="cn-two"><div><small>Today</small><b id="cn-gh-now"></b></div><div><small id="cn-gh-rl"></small><b id="cn-gh-ref"></b></div></div>`)}
    ${CARD("cn-act", '<path d="M3 12h4l3-7 4 14 3-7h4"/>', "Activity", "", `<div class="cn-agrid" id="cn-agrid"></div><div class="cn-foot"><div><b class="cn-big" id="cn-act-amt"></b><span class="cn-u" id="cn-act-u"></span></div></div>`)}
    ${CARD("cn-dna", '<path d="M7 3c0 6 10 6 10 12s-10 3-10 6M17 3c0 6-10 6-10 12s10 3 10 6M8.5 7h7M8.5 17h7"/>', "Performance DNA", "12 weeks",
      `<canvas class="cn-dnacv" id="cn-dnacv"></canvas><div class="cn-foot"><div><small>Form</small><b class="cn-big" id="cn-dna-form"></b></div><div class="r"><small>Fitness, 4 Weeks</small><b class="cn-big" id="cn-dna-fit"></b></div></div>`)}
    ${CARD("cn-hr", '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/><path d="M7.5 12h2.5l1.2-2.2 1.8 4 1.2-1.8H17"/>', "Heart Rate", "",
      `<div class="cn-hrbars" id="cn-hrbars"></div><div class="cn-wd"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div><div class="cn-foot"><div><b class="cn-big" id="cn-hr-avg"></b><span class="cn-u">bpm</span></div></div>`)}
    ${CARD("cn-wave", '<path d="M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4"/>', "Training Soundwave", "12 months",
      `<div class="cn-wc"><b class="cn-big cn-grad" id="cn-sw-total"></b><span class="cn-u" id="cn-sw-u"></span></div><canvas class="cn-wavecv" id="cn-wavecv"></canvas>
       <div class="cn-foot"><div><b class="cn-mid-n" id="cn-sw-n"></b><span class="cn-u" id="cn-sw-nl"></span></div><div class="r"><span class="cn-u" id="cn-sw-ll"></span><b class="cn-mid-n" id="cn-sw-long"></b></div></div>`)}
    ${CARD("cn-form", '<path d="M2 12c2.5-4 5-4 7.5 0s5 4 7.5 0 3.5-3 5-2"/>', "Form Wave", "Today",
      `<div class="cn-fw"><canvas class="cn-formcv" id="cn-formcv"></canvas><div class="cn-fmid"><b class="cn-big" id="cn-fw-score"></b><span id="cn-fw-word"></span></div></div>
       <div class="cn-foot"><div><small>Weekly Avg</small><b class="cn-mid-n" id="cn-fw-amt"></b><span class="cn-u" id="cn-fw-u"></span></div><div class="r"><small id="cn-fw-nl"></small><b class="cn-mid-n" id="cn-fw-n"></b></div></div>`)}
  </div>`;

  /* ------------------------------------------------------------ drawing */
  const $ = (id) => document.getElementById(id);
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const nf = (v, d) => v.toLocaleString("en-GB", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  const sgn = (v, d) => (v >= 0 ? "+" : "−") + nf(Math.abs(v), d);
  const dstr = (ms) => { const x = new Date(ms); return x.getUTCDate() + " " + MON[x.getUTCMonth()]; };
  const LBL = {
    ride: { gal: "Ride Galaxy", sub: (n) => n + " rides with heart rate", leg: "High HR for the Pace", xAx: "Pace", unit: "km", amtDec: 0, nl: "rides", ll: "Longest ", longDec: 1, fwN: "Rides per Week" },
    gym: { gal: "Gym Galaxy", sub: (n) => n + " sessions with heart rate", leg: "High HR for the Density", xAx: "Density", unit: "t", amtDec: 1, nl: "sessions", ll: "Biggest ", longDec: 2, fwN: "Sessions per Week" }
  };
  function sprite(rgb, core) {
    const s = 64, cv = document.createElement("canvas"); cv.width = cv.height = s; const c = cv.getContext("2d");
    const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, `rgba(${rgb},1)`); g.addColorStop(core, `rgba(${rgb},.55)`); g.addColorStop(0.45, `rgba(${rgb},.12)`); g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g; c.fillRect(0, 0, s, s); return cv;
  }
  let SPR = null;
  function rnd(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
  function gauss(r) { return Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r()); }
  function fitCanvas(cv) {
    const w = cv.clientWidth, h = cv.clientHeight, r = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.max(1, Math.round(w * r)); cv.height = Math.max(1, Math.round(h * r));
    const c = cv.getContext("2d"); c.setTransform(r, 0, 0, r, 0, 0); return { c, w, h };
  }

  let D = null, kind = localStorage.getItem("coach.cinemaKind") === "gym" ? "gym" : "ride", M = null, L = LBL.ride, G = {}, raf = 0, t0 = 0, visible = true, wide = false, io = null;
  let tops = null, cardsEl = null;

  function setupGalaxy() {
    G = { cv: $("cn-galaxy"), stars: [], dust: [] };
    if (!M.reg) return;
    const r = rnd(kind === "ride" ? 7 : 11);
    const xs = M.gal.map((o) => o.x), hs = M.gal.map((o) => o.hr);
    G.axis = { xmin: Math.min(...xs), xmax: Math.max(...xs), hmin: Math.round(Math.min(...hs)), hmax: Math.round(Math.max(...hs)) };
    const smax = Math.max(...M.gal.map((o) => o.size));
    const dirX = kind === "ride" ? -1 : 1; // ride: faster = right
    const msd = (a) => { const m = mean(a); return [m, Math.sqrt(a.reduce((p, q) => p + (q - m) * (q - m), 0) / a.length) || 1]; };
    const MX = msd(xs), MH = msd(hs);
    G.stars = M.gal.map((o, i) => {
      const th = r() * Math.PI * 2, ph = Math.acos(2 * r() - 1), rad = 2.2 + r() * 1.6;
      return { o, i, x: dirX * (o.x - MX[0]) / (2.1 * MX[1]), y: (o.hr - MH[0]) / (2.1 * MH[1]), z: (o.day - M.yearAgo) / (M.today - M.yearAgo) * 2 - 1,
        r: 2.6 + 8.5 * Math.sqrt(o.size / smax), sx: rad * Math.sin(ph) * Math.cos(th), sy: rad * Math.cos(ph) * 0.6, sz: rad * Math.sin(ph) * Math.sin(th), delay: r() * 350 };
    });
    const nxs = G.stars.map((s) => s.x), nys = G.stars.map((s) => s.y);
    G.e = { x0: Math.min(...nxs) - 0.08, x1: Math.max(...nxs) + 0.08, y0: Math.min(...nys) - 0.1, y1: Math.max(...nys) + 0.1 };
    const inl = G.stars.filter((s) => !s.o.out), base = inl.length ? inl : G.stars;
    G.c = { x: mean(base.map((s) => s.x)), y: mean(base.map((s) => s.y)), z: mean(base.map((s) => s.z)) };
    const dist = (s) => Math.hypot(s.x - G.c.x, s.y - G.c.y, (s.z - G.c.z) * 0.6);
    const ds = base.map(dist).sort((a, b) => a - b), q1 = ds[Math.floor(ds.length * 0.4)], q2 = ds[Math.floor(ds.length * 0.78)];
    G.stars.forEach((s) => { const d = dist(s); s.spr = s.o.out ? SPR.out : d <= q1 ? SPR.core : d <= q2 ? SPR.amber : SPR.cool; });
    // dust gathers where the stars are densest
    const dens = G.stars.map((s) => { let n = 0; for (const t of G.stars) if (Math.hypot(s.x - t.x, s.y - t.y, s.z - t.z) < 0.35) n++; return n * n; });
    const tot = dens.reduce((a, b) => a + b, 0), nDust = wide ? 2000 : 1400;
    for (let k = 0; k < nDust; k++) {
      let u = r() * tot, j = 0; while (j < dens.length - 1 && u > dens[j]) { u -= dens[j]; j++; }
      const s = G.stars[j];
      G.dust.push({ x: s.x + gauss(r) * 0.11, y: s.y + gauss(r) * 0.09, z: s.z + gauss(r) * 0.13, a: 0.05 + r() * 0.2, w: r() < 0.12 ? 1.6 : 1, sx: (r() - 0.5) * 6, sy: (r() - 0.5) * 2.4, sz: (r() - 0.5) * 6 });
    }
    // five alpha groups: one fill per group instead of one state change per grain
    G.dustB = [0, 1, 2, 3, 4].map((k) => ({ a: 0.07 + k * 0.04, list: G.dust.filter((d) => Math.min(4, Math.floor((d.a - 0.05) / 0.04)) === k) }));
    G.chain = G.stars.slice().sort((a, b) => (a.o.t < b.o.t ? -1 : 1));
    G.top = M.top ? G.stars.find((s) => s.o === M.top) : null;
    G.months = [];
    const d = new Date(M.yearAgo); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1);
    while (d.getTime() <= M.today) { G.months.push({ z: (d.getTime() - M.yearAgo) / (M.today - M.yearAgo) * 2 - 1, n: MON[d.getUTCMonth()] }); d.setUTCMonth(d.getUTCMonth() + 1); }
    G.start = performance.now(); G.fitDone = false;
  }
  function drawGalaxy(now) {
    if (!G.ctx || !G.stars.length) return;
    const c = G.ctx.c, W = G.ctx.w, H = G.ctx.h, RM = calm.matches;
    c.clearRect(0, 0, W, H);
    const tt = (now - t0) / 1000;
    const yaw = -1.2 + (RM ? 0 : 18 * Math.PI / 180 * Math.sin(2 * Math.PI * tt / 24)), pitch = wide ? 0.11 : 0.2;
    let cy0 = Math.cos(yaw), sy0 = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const SX = wide ? 1.5 : 1.0, SY = wide ? 0.62 : 0.8, SZ = wide ? 2.7 : 1.4, CAM = 14;
    let F = G.F || W, CX = G.CX || W / 2, CYc = G.CY || H / 2;
    const P = (x, y, z) => {
      x *= SX; y *= SY; z *= SZ;
      const x1 = x * cy0 - z * sy0, z1 = x * sy0 + z * cy0, y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp, d = CAM - z2, k = F / d;
      return { x: CX + x1 * k, y: CYc - y2 * k, k: k / (F / CAM), d };
    };
    const E = G.e;
    if (!G.fitDone) { // fit the cloud and the axes into the canvas at every swing angle
      let bx0 = 1e9, bx1 = -1e9, by0 = 1e9, by1 = -1e9; const keep = [cy0, sy0];
      F = W; CX = 0; CYc = 0;
      const grow = (q) => { bx0 = Math.min(bx0, q.x); bx1 = Math.max(bx1, q.x); by0 = Math.min(by0, q.y); by1 = Math.max(by1, q.y); };
      for (const deg of [-18, 0, 18]) {
        const yw = -1.2 + deg * Math.PI / 180; cy0 = Math.cos(yw); sy0 = Math.sin(yw);
        G.stars.forEach((s) => grow(P(s.x, s.y, s.z)));
        [[E.x1, E.y0, -1.08], [E.x0, E.y0, -1.08], [E.x1, E.y0, 1.08], [E.x1, E.y1, -1.08]].forEach((v) => grow(P(v[0], v[1], v[2])));
      }
      cy0 = keep[0]; sy0 = keep[1];
      const top = wide ? 46 : 64, bot = wide ? 112 : 128, sl = wide ? 60 : 26, sr = wide ? 70 : 44;
      const k = Math.min((W - sl - sr) / (bx1 - bx0), (H - top - bot) / (by1 - by0));
      G.F = F = W * k; G.CX = CX = sl + (W - sl - sr) / 2 - (bx0 + bx1) / 2 * k; G.CY = CYc = top + (H - top - bot) / 2 - (by0 + by1) / 2 * k;
      G.fitDone = true;
    }
    const fly = RM ? 1 : Math.min(1, (now - G.start) / 2000);
    const ease = (p) => { p = Math.max(0, Math.min(1, p)); return 1 - Math.pow(1 - p, 3); };
    // axes from the far corner
    c.globalCompositeOperation = "source-over";
    c.lineWidth = 1; c.strokeStyle = `rgba(240,238,233,${0.16 * fly})`;
    c.font = "500 11px -apple-system,system-ui,sans-serif"; c.fillStyle = `rgba(236,230,220,${0.5 * fly})`;
    const o = P(E.x1, E.y0, -1.08), ax = P(E.x0, E.y0, -1.08), ay = P(E.x1, E.y1, -1.08), az = P(E.x1, E.y0, 1.08);
    [ax, ay, az].forEach((p) => { c.beginPath(); c.moveTo(o.x, o.y); c.lineTo(p.x, p.y); c.stroke(); });
    c.textAlign = "right"; c.fillText(L.xAx, Math.max(c.measureText(L.xAx).width + 4, ax.x - 8), ax.y + 4); c.textAlign = "left";
    c.fillText("Heart Rate", ay.x - 10, ay.y - 8); c.fillText("Time →", az.x + 8, az.y + 4);
    c.fillStyle = `rgba(236,230,220,${0.34 * fly})`; c.font = "10.5px -apple-system,system-ui,sans-serif";
    G.months.forEach((m, mi) => { if (!wide && mi % 2) return; const p = P(E.x1, E.y0, m.z); if (Math.hypot(p.x - o.x, p.y - o.y) < 40) return; c.fillRect(p.x - 0.5, p.y - 3, 1, 6); c.fillText(m.n, p.x - 8, p.y + 15); });
    const a = G.axis, fx = (v) => kind === "ride" ? mmss(v) + " /km" : nf(v) + " kg/min";
    const x0 = P(E.x0 + 0.08, E.y0, -1.08), x1 = P(E.x1 - 0.08, E.y0, -1.08);
    c.fillText(fx(kind === "ride" ? a.xmax : a.xmin), Math.max(4, x0.x - 20), x0.y + 16); c.textAlign = "right"; c.fillText(fx(kind === "ride" ? a.xmin : a.xmax), x1.x - 4, x1.y + 18); c.textAlign = "left";
    const y0 = P(E.x1, E.y0 + 0.1, -1.08), y1 = P(E.x1, E.y1 - 0.1, -1.08);
    c.fillText(a.hmin + " bpm", y0.x + 8, y0.y - 4); c.fillText(a.hmax + " bpm", y1.x + 8, y1.y + 4);
    const pts = G.stars.map((s) => { const e = RM ? 1 : ease((now - G.start - s.delay) / 2000); return { s, p: P(s.sx + (s.x - s.sx) * e, s.sy + (s.y - s.sy) * e, s.sz + (s.z - s.sz) * e), e }; });
    // warm core
    const cc = P(G.c.x, G.c.y, G.c.z);
    c.globalCompositeOperation = "lighter";
    c.save(); c.translate(cc.x, cc.y); c.scale(1, 0.42);
    if (!G.core || G.coreW !== W) {
      G.coreW = W; G.core = c.createRadialGradient(0, 0, 0, 0, 0, W * 0.3);
      G.core.addColorStop(0, "rgba(255,232,205,.16)"); G.core.addColorStop(0.5, "rgba(133,206,209,.05)"); G.core.addColorStop(1, "rgba(0,0,0,0)");
    }
    c.globalAlpha = fly; c.fillStyle = G.core; c.beginPath(); c.arc(0, 0, W * 0.3, 0, 7); c.fill(); c.globalAlpha = 1; c.restore();
    // time line through the sessions
    c.globalCompositeOperation = "source-over";
    c.strokeStyle = `rgba(240,238,233,${0.13 * fly})`; c.lineWidth = 0.6; c.beginPath();
    G.chain.forEach((s, i) => { const q = pts[s.i].p; if (i) c.lineTo(q.x, q.y); else c.moveTo(q.x, q.y); }); c.stroke();
    c.globalCompositeOperation = "lighter";
    const de = RM ? 1 : ease((now - G.start) / 2200);
    c.fillStyle = "rgb(255,240,220)";
    for (const grp of G.dustB) {
      c.globalAlpha = grp.a * de; c.beginPath();
      for (const d of grp.list) { const q = P(d.sx + (d.x - d.sx) * de, d.sy + (d.y - d.sy) * de, d.sz + (d.z - d.sz) * de), w = d.w * q.k; c.rect(q.x, q.y, w, w); }
      c.fill();
    }
    c.globalAlpha = 1;
    pts.sort((A, B) => B.p.d - A.p.d);
    for (const it of pts) {
      const s = it.s, q = it.p, blur = Math.min(1, Math.abs(q.d - CAM) / SZ * 1.15);
      let rr = s.r * q.k * (1 + 1.3 * blur * blur) * (wide ? 1 : 0.82);
      if (s.o.out && !RM) rr *= 1 + 0.14 * Math.sin(tt * 2.3 + s.i);
      c.globalAlpha = (s.o.out ? 1 : 0.78) * (1 - 0.62 * blur * blur) * (0.25 + 0.75 * it.e);
      const R = rr * 3.2; c.drawImage(s.spr, q.x - R, q.y - R, R * 2, R * 2);
      if (s.o.out) { c.globalAlpha *= 0.5; c.drawImage(SPR.white, q.x - R * 0.35, q.y - R * 0.35, R * 0.7, R * 0.7); }
    }
    c.globalAlpha = 1; c.globalCompositeOperation = "source-over";
    // ring + glass tooltip on the biggest gap of the last 30 days
    const tip = $("cn-tip");
    if (G.top && fly >= 1) {
      const q = pts.find((it) => it.s === G.top).p;
      const pr = 14 + G.top.r * q.k + (RM ? 0 : 2 * Math.sin(tt * 2));
      c.strokeStyle = "rgba(133,206,209,.9)"; c.lineWidth = 1.4; c.beginPath(); c.arc(q.x, q.y, pr, 0, 7); c.stroke();
      c.strokeStyle = "rgba(133,206,209,.25)"; c.lineWidth = 5; c.beginPath(); c.arc(q.x, q.y, pr + 4, 0, 7); c.stroke();
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      let lx = q.x + pr + 14, ly = q.y - th - pr * 0.4;
      if (lx + tw > W - 8) lx = q.x - pr - 14 - tw;
      lx = Math.max(8, lx); if (ly < 56) ly = q.y + pr + 8; ly = Math.min(H - th - 112, ly);
      tip.style.transform = `translate(${Math.round(lx)}px, ${Math.round(ly)}px)`;
      tip.classList.add("on");
    } else tip.classList.remove("on");
  }
  function drawDNA(now) {
    if (!G.dna) return; const c = G.dna.c, W = G.dna.w, H = G.dna.h; c.clearRect(0, 0, W, H);
    const fitA = M.dna.fit, fatA = M.dna.fat, N = fitA.length; if (N < 2) return;
    const diff = fitA.map((f, i) => fatA[i] - f), dmin = Math.min(...diff), dmax = Math.max(...diff);
    const ph = calm.matches ? 0 : (now - t0) / 1000 * 0.9, cy = H / 2, pad = 6, A = [], B = [];
    for (let i = 0; i < N; i++) {
      const x = pad + i / (N - 1) * (W - pad * 2), amp = 5 + (H / 2 - 9) * (diff[i] - dmin) / ((dmax - dmin) || 1), th = i * 0.3 + ph, s = Math.sin(th), z = Math.cos(th);
      A.push({ x, y: cy + amp * s, z }); B.push({ x, y: cy - amp * s, z: -z });
    }
    const strand = (Pp, col, front) => {
      c.beginPath();
      for (let i = 1; i < Pp.length; i++) { if (((Pp[i].z + Pp[i - 1].z) / 2 > 0) !== front) continue; c.moveTo(Pp[i - 1].x, Pp[i - 1].y); c.lineTo(Pp[i].x, Pp[i].y); }
      if (front) { c.strokeStyle = `rgba(${col},.18)`; c.lineWidth = 7; c.stroke(); }
      c.strokeStyle = `rgba(${col},${front ? 0.95 : 0.22})`; c.lineWidth = front ? 2.4 : 1.6; c.stroke();
    };
    c.lineCap = "round";
    strand(A, "240,238,233", false); strand(B, "133,206,209", false);
    c.beginPath(); for (let j = 0; j < N; j += 3) { c.moveTo(A[j].x, A[j].y); c.lineTo(B[j].x, B[j].y); }
    c.strokeStyle = "rgba(240,238,233,.16)"; c.lineWidth = 1; c.stroke();
    strand(A, "240,238,233", true); strand(B, "133,206,209", true);
  }
  function drawForm(now) {
    if (!G.form) return; const c = G.form.c, W = G.form.w, H = G.form.h; c.clearRect(0, 0, W, H);
    const t = calm.matches ? 0 : (now - t0) / 1000, cols = ["133,206,209", "191,224,223", "240,238,233", "120,180,190"];
    for (let l = 0; l < 4; l++) {
      c.beginPath();
      for (let x = 0; x <= W; x += 4) { const y = H / 2 + Math.sin(x / W * Math.PI * (1.6 + l * 0.35) + t * (0.35 + l * 0.08) + l * 1.3) * (14 + l * 6) * Math.sin(x / W * Math.PI); if (x) c.lineTo(x, y); else c.moveTo(x, y); }
      c.strokeStyle = `rgba(${cols[l]},${0.55 - l * 0.09})`; c.lineWidth = 1.6 - l * 0.2; c.stroke();
    }
  }
  function drawGauge() {
    const gh = M.ghost; if (!gh) return;
    const f = fitCanvas($("cn-gauge")), c = f.c, W = f.w, H = f.h; c.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H - 14, R = Math.min(W / 2 - 22, H - 30);
    let pT, pG; const better = kind === "ride" ? gh.now <= gh.ref : gh.now >= gh.ref, ratio = kind === "ride" ? gh.now / gh.ref : gh.ref / gh.now;
    if (better) { pT = 0.9; pG = 0.9 * ratio; } else { pG = 0.9; pT = 0.9 / ratio; }
    for (let i = 0; i < 54; i++) {
      const p = i / 53, a2 = Math.PI + p * Math.PI;
      c.strokeStyle = p <= pT ? "rgba(255,255,255,.85)" : "rgba(255,255,255,.28)"; c.lineWidth = 2; c.lineCap = "round";
      c.beginPath(); c.moveTo(cx + Math.cos(a2) * (R - 14), cy + Math.sin(a2) * (R - 14)); c.lineTo(cx + Math.cos(a2) * R, cy + Math.sin(a2) * R); c.stroke();
    }
    const dot = (p, col, r, glow) => {
      const a2 = Math.PI + p * Math.PI, x = cx + Math.cos(a2) * (R + 10), y = cy + Math.sin(a2) * (R + 10);
      if (glow) { const g = c.createRadialGradient(x, y, 0, x, y, 24); g.addColorStop(0, "rgba(133,206,209,.65)"); g.addColorStop(1, "rgba(133,206,209,0)"); c.fillStyle = g; c.beginPath(); c.arc(x, y, 24, 0, 7); c.fill(); }
      c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    };
    dot(pG, "rgba(255,255,255,.38)", 6, false); dot(pT, "#85CED1", 7, true);
  }
  function drawWave() {
    const f = fitCanvas($("cn-wavecv")), c = f.c, W = f.w, H = f.h; c.clearRect(0, 0, W, H);
    if (!M.wave.length) return;
    const mx = Math.max(...M.wave.map((w) => w.load)) || 1, mid = H / 2; c.lineCap = "round";
    for (const hot of [false, true]) for (const w of M.wave) {
      if (w.hot !== hot) continue;
      const x = 3 + w.pos * (W - 6), h = Math.max(3, w.load / mx * (H - 6));
      c.strokeStyle = hot ? "#85CED1" : "rgba(215,205,192,.42)"; c.lineWidth = 2.2; c.shadowColor = hot ? "rgba(133,206,209,.9)" : "transparent"; c.shadowBlur = hot ? 10 : 0;
      c.beginPath(); c.moveTo(x, mid - h / 2); c.lineTo(x, mid + h / 2); c.stroke();
    }
    c.shadowBlur = 0;
  }

  /* ------------------------------------------------------------ numbers count up */
  let counters = [];
  function setNum(id, val, fmt) { const e = $(id); if (!e) return; e._v = val; e._f = fmt; counters.push(e); e.textContent = fmt(calm.matches ? val : 0); }
  function runCounters(now) {
    let p = Math.min(1, (now - t0 - 300) / 1400); if (p < 0) p = 0;
    const e = 1 - Math.pow(1 - p, 3);
    for (const el of counters) el.textContent = el._f(calm.matches ? el._v : el._v * e);
    return p < 1;
  }

  function fill() {
    L = LBL[kind];
    M = compute(kind === "ride" ? D.rides : D.gym, kind, D.today, D.easyHr || 159);
    counters = []; t0 = performance.now();
    for (const b of tops.querySelectorAll("[data-cn]")) { const on = b.dataset.cn === kind; b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false"); }
    const has = !!M, hasGal = has && !!M.reg;
    tops.classList.toggle("cn-empty", !hasGal);
    cardsEl.classList.toggle("hidden", !has);
    if (!has) { $("cn-g-title").textContent = L.gal; $("cn-g-sub").textContent = "No sessions yet"; return; }
    $("cn-g-title").textContent = L.gal; $("cn-g-sub").textContent = L.sub(M.gal.length); $("cn-g-leg").textContent = L.leg;
    setNum("cn-g-out", M.outliers, (v) => nf(Math.round(v)));
    const tip = $("cn-tip"), tp = M.top;
    if (tp) {
      const dt = new Date(tp.day);
      tip.children[0].textContent = WD[dt.getUTCDay()] + ", " + dt.getUTCDate() + " " + MON[dt.getUTCMonth()];
      tip.children[1].textContent = kind === "ride" ? `${nf(tp.km, 1)} km · ${mmss(tp.x)} /km · ${Math.round(tp.hr)} bpm` : `${nf(tp.tons, 2)} t · ${nf(tp.x)} kg/min · ${Math.round(tp.hr)} bpm`;
      tip.children[2].textContent = (tp.res >= 0 ? "+" : "−") + nf(Math.abs(tp.res)) + " bpm over the line";
    }
    // week
    const per = M.weekFallback ? dstr(M.weekMon) + " – " + dstr(M.weekMon + 6 * DAY) : "This week";
    $("cn-act-per").textContent = per; $("cn-hr-per").textContent = per;
    const grid = $("cn-agrid"); grid.textContent = "";
    const mx = Math.max(1, ...M.pills.map((p) => p.amt));
    for (const slot of [0, 1, 2]) {
      grid.append(Object.assign(document.createElement("i"), { className: "rl r" + slot }));
      for (let d = 0; d < 7; d++) {
        const cell = document.createElement("div"); cell.className = "cell";
        for (const p of M.pills.filter((q) => q.d === d && q.slot === slot)) { const pl = document.createElement("b"); pl.style.width = (22 + 78 * p.amt / mx) + "%"; cell.append(pl); }
        grid.append(cell);
      }
    }
    grid.append(document.createElement("span"));
    for (const d of ["M", "T", "W", "T", "F", "S", "S"]) grid.append(Object.assign(document.createElement("span"), { className: "dl", textContent: d }));
    setNum("cn-act-amt", M.weekAmount, (v) => nf(v, L.amtDec)); $("cn-act-u").textContent = L.unit;
    // pulse
    const hb = $("cn-hrbars"); hb.textContent = "";
    const vals = []; M.hrDays.forEach((r) => { if (r) vals.push(r[0], r[1]); });
    const lo = Math.min(...vals) - 8, hi = Math.max(...vals) + 8;
    $("cn-hr").classList.toggle("hidden", !vals.length);
    for (const r of M.hrDays) {
      const col = document.createElement("div"); col.className = "col";
      if (r) {
        const top = (1 - (r[1] - lo) / (hi - lo)) * 100, bot = (r[0] - lo) / (hi - lo) * 100;
        const b = document.createElement("i"); b.style.top = top + "%"; b.style.bottom = bot + "%"; col.append(b);
        const v = document.createElement("span"); v.textContent = r[1]; v.style.top = `calc(${top}% - 15px)`; col.append(v);
        if (r[0] !== r[1]) { const v2 = document.createElement("span"); v2.className = "lo"; v2.textContent = r[0]; v2.style.bottom = `calc(${bot}% - 15px)`; col.append(v2); }
      }
      hb.append(col);
    }
    if (M.hrAvg != null) setNum("cn-hr-avg", M.hrAvg, (v) => nf(Math.round(v)));
    // dna
    setNum("cn-dna-form", M.formToday, (v) => sgn(v, 1)); setNum("cn-dna-fit", M.fitChange4w, (v) => sgn(v, 1));
    // ghost
    const gh = M.ghost;
    $("cn-ghost").classList.toggle("hidden", !gh);
    if (gh) {
      const yr = gh.mode === "year";
      $("cn-ghost-per").textContent = yr ? "vs. 12 months ago" : "vs. first 8 weeks";
      $("cn-gh-ll").textContent = gh.lead >= 0 ? "Ahead" : "Behind";
      $("cn-gh-lead").textContent = gh.text;
      $("cn-gh-now").textContent = kind === "ride" ? mmss(gh.now) : nf(gh.now / 1000, 1) + " t";
      $("cn-gh-ref").textContent = kind === "ride" ? mmss(gh.ref) : nf(gh.ref / 1000, 1) + " t";
      $("cn-gh-rl").textContent = yr ? "Ghost, a year ago" : "Ghost · " + dstr(gh.refFrom) + " – " + dstr(gh.refTo);
      const gd = $("cn-gdays"); gd.textContent = "";
      ["M", "T", "W", "T", "F", "S", "S"].forEach((l, d) => gd.append(Object.assign(document.createElement("span"), { textContent: l, className: M.pills.some((p) => p.d === d) ? "lit" : "" })));
    }
    // soundwave + form
    setNum("cn-sw-total", M.total, (v) => nf(v, kind === "ride" ? 0 : 1)); $("cn-sw-u").textContent = L.unit;
    setNum("cn-sw-n", M.count, (v) => nf(Math.round(v))); $("cn-sw-nl").textContent = L.nl;
    $("cn-sw-ll").textContent = L.ll; setNum("cn-sw-long", M.longest, (v) => nf(v, L.longDec) + " " + L.unit);
    setNum("cn-fw-score", M.score, (v) => nf(Math.round(v))); $("cn-fw-word").textContent = M.word;
    setNum("cn-fw-amt", M.perWeekAmt, (v) => nf(v, 1)); $("cn-fw-u").textContent = L.unit;
    setNum("cn-fw-n", M.perWeekN, (v) => nf(v, 1)); $("cn-fw-nl").textContent = L.fwN;
    for (const e of [tops, cardsEl]) { e.classList.remove("cn-in"); void e.offsetWidth; e.classList.add("cn-in"); }
    setupGalaxy(); size();
  }
  function size() {
    if (!M) return;
    wide = tops.clientWidth >= 760;
    G.ctx = G.cv && G.stars.length ? fitCanvas(G.cv) : null; G.fitDone = false;
    G.dna = fitCanvas($("cn-dnacv")); G.form = fitCanvas($("cn-formcv"));
    drawGauge(); drawWave(); frame(performance.now(), true);
  }
  function frame(now, once) {
    raf = 0;
    if (!M) return;
    const counting = runCounters(now);
    drawGalaxy(now); drawDNA(now); drawForm(now);
    if (!once && visible && !document.hidden && (!calm.matches || counting)) raf = requestAnimationFrame(frame);
  }
  function play() { if (!raf && M && visible && !document.hidden) raf = requestAnimationFrame(frame); }

  /* ------------------------------------------------------------ photo: read in the browser, kept on this device only */
  const PK = "coach.cinemaPhoto";
  function showPhoto(url) { const p = $("cn-photo"); if (!p) return; p.style.backgroundImage = url ? `url("${url}")` : ""; p.classList.toggle("on", !!url); }
  function pickPhoto(file) {
    const fr = new FileReader();
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 2000 / Math.max(img.width, img.height)), cv = document.createElement("canvas");
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        const url = cv.toDataURL("image/jpeg", 0.86); showPhoto(url);
        try { localStorage.setItem(PK, url); } catch (e) { /* too big for storage: shown for now only */ }
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  }

  function render(top, cards, data) {
    D = data;
    if (!SPR) SPR = { out: sprite("133,206,209", 0.16), core: sprite("255,246,228", 0.14), amber: sprite("236,222,196", 0.14), cool: sprite("150,170,205", 0.14), white: sprite("255,255,255", 0.1) };
    if (tops !== top || !top.firstChild) {
      tops = top; cardsEl = cards;
      const t1 = document.createElement("template"); t1.innerHTML = TOP; top.replaceChildren(t1.content); // constant markup only
      const t2 = document.createElement("template"); t2.innerHTML = CARDS; cards.replaceChildren(t2.content);
      for (const b of top.querySelectorAll("[data-cn]")) b.addEventListener("click", () => { if (kind === b.dataset.cn) return; kind = b.dataset.cn; localStorage.setItem("coach.cinemaKind", kind); fill(); play(); });
      $("cn-photo-btn").addEventListener("click", () => { if (localStorage.getItem(PK) && $("cn-photo").classList.contains("on")) { localStorage.removeItem(PK); showPhoto(null); } else $("cn-photo-in").click(); });
      $("cn-photo-in").addEventListener("change", (e) => { const f = e.target.files && e.target.files[0]; if (f) pickPhoto(f); e.target.value = ""; });
      try { showPhoto(localStorage.getItem(PK)); } catch (e) { /* ignore */ }
      if (io) io.disconnect();
      if ("IntersectionObserver" in window) { io = new IntersectionObserver((en) => { visible = en.some((x) => x.isIntersecting); if (visible) play(); }, { rootMargin: "80px" }); io.observe(top); io.observe(cards); }
      let rz = 0; window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(size, 150); });
      document.addEventListener("visibilitychange", play);
    }
    fill(); play();
  }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }
  window.CINEMA = { render, stop, compute, replay: () => { if (D) { fill(); play(); } } };
})();
