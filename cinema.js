/* Performance widgets: Performance DNA and Heart Rate on the Overview, Activity and Form Wave on Health.
   Every number is computed here from the activities intervals.icu sends (rides) and the Bevel sets in the gym sessions.
   window.CINEMA.render(home, health, { rides, gym, today, easyHr }) draws into two containers.
   rides: { t: "YYYY-MM-DDTHH:MM", min, km, v (m/s), hr }   gym: { t, min, hr, tons }
   Motion: transform and opacity only, handed to the compositor once. No canvas and no per-frame script. */
(function () {
  "use strict";
  const DAY = 86400000;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  const d0 = (s) => new Date(s.slice(0, 10) + "T00:00:00Z").getTime();
  const hourOf = (s) => +s.slice(11, 13) || 12;
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

  /* ------------------------------------------------------------ metrics */
  function compute(items, kind, todayStr, easyHr) {
    if (!items.length) return null;
    const amount = kind === "ride" ? (r) => r.km : (g) => g.tons;
    const easy = kind === "ride" ? (r) => r.hr != null && r.hr <= easyHr : (g) => g.hr != null;
    const today = d0(todayStr);
    const all = items.map((it) => Object.assign({}, it, { day: d0(it.t), load: it.hr != null ? it.min * it.hr / 150 : it.min }));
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
    return { kind, today, dna, formToday, fitChange4w, score, word, pills, weekMon: wkMon, weekFallback: fallback, weekAmount, hrDays, hrAvg, perWeekAmt, perWeekN };
  }

  /* ------------------------------------------------------------ markup (constant; data goes in with textContent) */
  const SVG = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const CARD = (id, ic, title, per, body) => `<section class="cn-glass cn-card" id="${id}"><div class="cn-hd"><span class="cn-ic">${SVG(ic)}</span><h3>${title}</h3><span class="cn-per" id="${id}-per">${per}</span></div>${body}</section>`;
  const SEG = `<div class="cn-bar"><div class="cn-seg" role="tablist" aria-label="Sport"><button type="button" class="cn-pill" data-cn="ride" role="tab">Ride</button><button type="button" class="cn-pill" data-cn="gym" role="tab">Gym</button></div></div>`;
  const HOME = SEG + `<div class="cn-cards">
    ${CARD("cn-dna", '<path d="M7 3c0 6 10 6 10 12s-10 3-10 6M17 3c0 6-10 6-10 12s10 3 10 6M8.5 7h7M8.5 17h7"/>', "Performance DNA", "12 weeks",
      `<div class="cn-helix" id="cn-helix" aria-hidden="true"></div><div class="cn-foot"><div><small>Form</small><b class="cn-big" id="cn-dna-form"></b></div><div class="r"><small>Fitness, 4 Weeks</small><b class="cn-big" id="cn-dna-fit"></b></div></div>`)}
    ${CARD("cn-hr", '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/><path d="M7.5 12h2.5l1.2-2.2 1.8 4 1.2-1.8H17"/>', "Heart Rate", "",
      `<div class="cn-hrbars" id="cn-hrbars"></div><div class="cn-wd"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div><div class="cn-foot"><div><b class="cn-big" id="cn-hr-avg"></b><span class="cn-u">bpm</span></div></div>`)}
  </div>`;
  const HEALTH = SEG + `<div class="cn-cards">
    ${CARD("cn-act", '<path d="M3 12h4l3-7 4 14 3-7h4"/>', "Activity", "", `<div class="cn-agrid" id="cn-agrid"></div><div class="cn-foot"><div><b class="cn-big" id="cn-act-amt"></b><span class="cn-u" id="cn-act-u"></span></div></div>`)}
    ${CARD("cn-form", '<path d="M2 12c2.5-4 5-4 7.5 0s5 4 7.5 0 3.5-3 5-2"/>', "Form Wave", "Today",
      `<div class="cn-fw"><div class="cn-waves" id="cn-waves" aria-hidden="true"></div><div class="cn-fmid"><b class="cn-big" id="cn-fw-score"></b><span id="cn-fw-word"></span></div></div>
       <div class="cn-foot"><div><small>Weekly Avg</small><b class="cn-mid-n" id="cn-fw-amt"></b><span class="cn-u" id="cn-fw-u"></span></div><div class="r"><small id="cn-fw-nl"></small><b class="cn-mid-n" id="cn-fw-n"></b></div></div>`)}
  </div>`;

  /* ------------------------------------------------------------ drawing */
  const $ = (id) => document.getElementById(id);
  const mk = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const nf = (v, d) => v.toLocaleString("en-GB", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  const sgn = (v, d) => (v >= 0 ? "+" : "−") + nf(Math.abs(v), d);
  const dstr = (ms) => { const x = new Date(ms); return x.getUTCDate() + " " + MON[x.getUTCMonth()]; };
  const LBL = {
    ride: { unit: "km", amtDec: 0, fwN: "Rides per Week" },
    gym: { unit: "t", amtDec: 1, fwN: "Sessions per Week" }
  };

  let D = null, kind = localStorage.getItem("coach.cinemaKind") === "gym" ? "gym" : "ride", M = null, L = LBL.ride;
  let homeEl = null, healthEl = null, io = null, loops = [];

  // the helix turns once in TURN ms; one keyframe list per bead, sampled finely enough that the steps can't be seen
  const TURN = 7000, STEPS = 24, COLS = 34;
  function turn(node, frames, delay) {
    if (calm.matches || !node.animate) return;
    const a = node.animate(frames, { duration: TURN, iterations: Infinity, delay, easing: "linear" });
    loops.push(a);
  }
  /** Performance DNA: two strands of beads joined by rungs. How far they swing is fatigue against fitness on that day. */
  function drawDNA() {
    const box = $("cn-helix"); box.textContent = "";
    const fitA = M.dna.fit, fatA = M.dna.fat, N = fitA.length; if (N < 2) return;
    const diff = fitA.map((f, i) => fatA[i] - f), dmin = Math.min(...diff), dmax = Math.max(...diff), H = 96;
    for (let k = 0; k < COLS; k++) {
      const f = k / (COLS - 1) * (N - 1), i = Math.round(f), amp = 14 + (H / 2 - 19) * (diff[i] - dmin) / ((dmax - dmin) || 1), at = f * 0.2 / (2 * Math.PI);
      const pose = (p, side) => { const th = 2 * Math.PI * p; return { transform: `translateY(${(side * amp * Math.sin(th)).toFixed(2)}px) scale(${(0.78 + 0.22 * side * Math.cos(th)).toFixed(3)})`, opacity: +(0.62 + 0.38 * side * Math.cos(th)).toFixed(3) }; };
      const rung = (p) => ({ transform: `scaleY(${(amp / (H / 2) * Math.sin(2 * Math.PI * p)).toFixed(4)})` });
      const col = mk("i", "hx"), r = mk("i", "hx-r"), a = mk("i", "hx-b a"), b = mk("i", "hx-b b");
      col.style.left = (k / (COLS - 1) * 100).toFixed(2) + "%";
      if (k % 2) r.hidden = true;
      col.append(r, a, b); box.append(col);
      const list = (f) => Array.from({ length: STEPS + 1 }, (_, s) => f(s / STEPS));
      const start = ((at % 1) + 1) % 1; // where this column is in the turn right now
      Object.assign(a.style, pose(start, 1)); Object.assign(b.style, pose(start, -1)); Object.assign(r.style, rung(start));
      turn(a, list((p) => pose(p, 1)), -start * TURN); turn(b, list((p) => pose(p, -1)), -start * TURN);
      if (!r.hidden) turn(r, list(rung), -start * TURN);
    }
  }
  /** Form Wave: four lines, each two periods wide, sliding by exactly one period */
  function drawForm() {
    const box = $("cn-waves"); box.textContent = "";
    for (let l = 0; l < 4; l++) {
      const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      s.setAttribute("viewBox", "0 0 400 130"); s.setAttribute("preserveAspectRatio", "none"); s.setAttribute("class", "fw fw" + l);
      let d = ""; for (let x = 0; x <= 400; x += 5) d += (x ? "L" : "M") + x + " " + (65 + Math.sin(x / 200 * 2 * Math.PI + l * 1.3) * (16 + l * 7)).toFixed(1);
      p.setAttribute("d", d); p.setAttribute("vector-effect", "non-scaling-stroke"); s.append(p); box.append(s);
    }
  }

  /* ------------------------------------------------------------ numbers count up */
  let counters = [], raf = 0, t0 = 0;
  function setNum(id, val, fmt) { const e = $(id); if (!e) return; counters.push({ e, val, fmt }); e.textContent = fmt(calm.matches ? val : 0); }
  function count(now) {
    raf = 0;
    const p = Math.max(0, Math.min(1, (now - t0 - 200) / 1100)), k = 1 - Math.pow(1 - p, 3);
    for (const c of counters) { const t = c.fmt(c.val * k); if (c.t !== t) { c.t = t; c.e.textContent = t; } }
    if (p < 1) raf = requestAnimationFrame(count);
  }

  function fill() {
    L = LBL[kind];
    M = compute(kind === "ride" ? D.rides : D.gym, kind, D.today, D.easyHr || 159);
    loops.forEach((a) => a.cancel()); loops = []; counters = [];
    for (const box of [homeEl, healthEl]) {
      for (const b of box.querySelectorAll("[data-cn]")) { const on = b.dataset.cn === kind; b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false"); }
      box.querySelector(".cn-cards").classList.toggle("hidden", !M);
    }
    if (!M) return;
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
    // heart rate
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
    // dna + form
    setNum("cn-dna-form", M.formToday, (v) => sgn(v, 1)); setNum("cn-dna-fit", M.fitChange4w, (v) => sgn(v, 1));
    setNum("cn-fw-score", M.score, (v) => nf(Math.round(v))); $("cn-fw-word").textContent = M.word;
    setNum("cn-fw-amt", M.perWeekAmt, (v) => nf(v, 1)); $("cn-fw-u").textContent = L.unit;
    setNum("cn-fw-n", M.perWeekN, (v) => nf(v, 1)); $("cn-fw-nl").textContent = L.fwN;
    drawDNA(); drawForm();
    for (const e of [homeEl, healthEl]) { e.classList.remove("cn-in"); void e.offsetWidth; e.classList.add("cn-in"); }
    if (!calm.matches) { t0 = performance.now(); if (!raf) raf = requestAnimationFrame(count); }
  }

  function render(home, health, data) {
    D = data;
    if (homeEl !== home || !home.firstChild) {
      homeEl = home; healthEl = health;
      for (const [box, html] of [[home, HOME], [health, HEALTH]]) {
        const t = document.createElement("template"); t.innerHTML = html; box.replaceChildren(t.content); // constant markup only
        for (const b of box.querySelectorAll("[data-cn]")) b.addEventListener("click", () => { if (kind === b.dataset.cn) return; kind = b.dataset.cn; localStorage.setItem("coach.cinemaKind", kind); fill(); });
      }
      // off screen: the loops rest
      if (io) io.disconnect();
      if ("IntersectionObserver" in window) {
        io = new IntersectionObserver((en) => { for (const x of en) { x.target.classList.toggle("cn-rest", !x.isIntersecting); if (x.target === homeEl) loops.forEach((a) => (x.isIntersecting ? a.play() : a.pause())); } }, { rootMargin: "80px" });
        io.observe(home); io.observe(health);
      }
    }
    fill();
  }
  // a full-screen flow (morning, night) covers the page: the loops rest as well
  let covered = false;
  new MutationObserver(() => {
    const now = document.body.classList.contains("mo-lock"); if (now === covered) return; covered = now;
    if (!homeEl) return;
    homeEl.classList.toggle("cn-rest", now); if (healthEl) healthEl.classList.toggle("cn-rest", now);
    loops.forEach((a) => (now || !homeEl.offsetParent ? a.pause() : a.play()));
  }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  window.CINEMA = { render, compute };
})();
