/* Training OS: the dashboard layer of the Coach page (layout, charts, insights, coach text).
   Every chart is an SVG built here from the numbers in os-calc.js; texts go in via textContent. */
(function () {
  "use strict";
  const MODEL = "Claude Opus 5.5";
  const NAME = "Max";
  const K = window.OSCALC;
  const $ = (id) => document.getElementById(id);
  const NS = "http://www.w3.org/2000/svg";
  const COL = {
    u: "#7B61FF", u2: "#9580FF", ut: "#C9BDFF", us: "rgba(123,97,255,.2)", ramp: ["#2E2759", "#463A9E", "#6650E0", "#8B78FF", "#B4A6FF"],
    empty: "rgba(255,255,255,.06)", lime: "#D8FF4F", warn: "#FF7B7B", warnBg: "rgba(255,105,105,.16)", neu: "#4A4A52", ink: "#F5F5F7", ink2: "#C4C4CC", ink3: "#93939C",
    grid: "rgba(255,255,255,.08)", red: "#FF453A"
  };
  /** 0–1 to a colour from red (0) over yellow to green (1), for every 0–100 score on the page */
  function RG(p) { p = Math.max(0, Math.min(1, +p || 0)); return "hsl(" + Math.round(p * 125) + ", 78%, " + Math.round(64 - 16 * Math.sin(p * Math.PI)) + "%)"; }
  window.RG = RG;
  let C = null, D = null, J = null, RANGE = 90; // charts show three months; ⌘K still switches to 6 or 12

  // ------------------------------------------------------------ helpers
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      const v = attrs[k]; if (v == null || v === false) continue;
      if (k === "class") e.className = v; else if (k === "text") e.textContent = v;
      else if (k === "on") for (const ev in v) e.addEventListener(ev, v[ev]);
      else e.setAttribute(k, v);
    }
    for (const c of kids) if (c != null && c !== false) e.append(c);
    return e;
  }
  function sv(tag, attrs, ...kids) {
    const e = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) { const v = attrs[k]; if (v == null) continue; if (k === "text") e.textContent = v; else e.setAttribute(k, v); }
    for (const c of kids) if (c != null) e.append(c);
    return e;
  }
  const clear = (n) => { while (n && n.firstChild) n.removeChild(n.firstChild); return n; };
  const pad = (n) => String(n).padStart(2, "0");
  const THIN = " ", MINUS = "−";
  /** English number: dot decimals, narrow space for thousands, real minus sign */
  function nf(x, d) {
    if (x == null || !isFinite(x)) return "–";
    d = d || 0;
    const neg = x < 0; let s = Math.abs(x).toFixed(d);
    if (+s === 0) return (0).toFixed(d);
    let [i, f] = s.split(".");
    if (i.length > 4 || (i.length === 4 && d === 0 && Math.abs(x) >= 10000)) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, THIN);
    else if (i.length >= 4) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, THIN);
    return (neg ? MINUS : "") + i + (f ? "." + f : "");
  }
  const sg = (x, d) => (x == null || !isFinite(x)) ? "–" : (Math.round(x * Math.pow(10, d || 0)) > 0 ? "+" : "") + nf(x, d);
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const WDL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const dS = (s) => s ? (+s.slice(8, 10)) + " " + MON[+s.slice(5, 7) - 1] : "–";
  const dL = (s) => WDL[K.wdOf(s)] + ", " + (+s.slice(8, 10)) + " " + MONL[+s.slice(5, 7) - 1];
  const dY = (s) => dS(s) + " " + s.slice(0, 4);
  const hmin = (h) => { const m = Math.round(h * 60); return Math.floor(m / 60) + ":" + pad(m % 60) + " h"; };
  const hh = (h, d) => nf(h, d == null ? 1 : d) + " h";
  /** big number; the narrow space becomes its own element so the tight letter spacing can't swallow it */
  function big(str, cls, unit) {
    const s = el("span", { class: "num " + (cls || "") });
    String(str).split(THIN).forEach((part, i) => { if (i) s.append(el("span", { class: "thin", "aria-hidden": "true" })); s.append(part); });
    const pm = String(str).replace(THIN, "").match(/^(\d+(?:,\d+)?)\s?%$/);
    if (pm && +pm[1].replace(",", ".") <= 100) s.style.color = RG(+pm[1].replace(",", ".") / 100);
    if (unit) s.append(el("small", { text: unit }));
    return s;
  }
  function countUp(node, value, fmt) {
    node.dataset.count = "1";
    node._final = fmt(value);
    node._run = () => {
      if (!animOK()) { node.textContent = ""; node.append(...bigParts(node._final)); return; }
      const t0 = performance.now();
      const step = (now) => {
        const p = Math.min(1, (now - t0) / 1100), e = 1 - Math.pow(1 - p, 3);
        clear(node).append(...bigParts(p < 1 ? fmt(value * e) : node._final));
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    clear(node).append(...bigParts(node._final));
    return node;
  }
  function bigParts(str) { const out = []; String(str).split(THIN).forEach((p, i) => { if (i) out.push(el("span", { class: "thin", "aria-hidden": "true" })); out.push(document.createTextNode(p)); }); return out; }

  // icons in the SF Symbols style: 24 grid, 1.8 stroke, round ends, no fill (the spark is filled)
  const IC = {
    home: "M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5H15v-6H9v6H5.5A1.5 1.5 0 0 1 4 19z",
    sun: "M12 7.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4",
    spark: "!M12 3c.6 4.6 3.4 7.4 8 8-4.6.6-7.4 3.4-8 8-.6-4.6-3.4-7.4-8-8 4.6-.6 7.4-3.4 8-8z",
    wave: "M3 12h3.5l2.5-6 4 12 2.5-6H21",
    heart: "M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z",
    bolt: "M13.5 3 5.5 13.5h6L10.5 21l8-10.5h-6z",
    bike: "M6.5 19a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2zM17.5 19a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2zM6.5 15.4 10 9h5l2.5 6.4M10 9l2.4 6.4H11M13.4 6h2.4",
    bars: "M5 20v-8M10 20V5M15 20v-10M20 20v-5",
    gauge: "M4.5 17a8 8 0 1 1 15 0M12 13l4-3.5",
    trophy: "M8 4h8v5a4 4 0 0 1-8 0zM8 5.5H5V7a3 3 0 0 0 3 3M16 5.5h3V7a3 3 0 0 1-3 3M12 13v4M8.5 20h7M10 17h4v3h-4z",
    cal: "M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V7A1.5 1.5 0 0 1 5 5.5zM3.5 10h17M8 3.5v4M16 3.5v4",
    dumbbell: "M7 7v10M17 7v10M4 9.5v5M20 9.5v5M7 12h10",
    box: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9",
    flag: "M5.5 21V4M5.5 4.5h11l-2 4 2 4h-11",
    arrow: "M5 12h14M13 6l6 6-6 6",
    clock: "M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16zM12 8v4.5l3 2",
    pulse: "M3 12h4l2-4 3 9 2.5-5H21",
    target: "M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16zM12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 11.5v1",
    thermo: "M10 14.5V5a2 2 0 0 1 4 0v9.5a3.5 3.5 0 1 1-4 0z",
    mountain: "M3 19l6-10 4 6 2.5-3.5L21 19z",
    dice: "M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 9h.01M15 15h.01M15 9h.01M9 15h.01",
    check: "M5 12.5l4.5 4.5L19 7.5",
    repeat: "M4 12a8 8 0 0 1 13.7-5.6L20 9M20 4.5V9h-4.5M20 12a8 8 0 0 1-13.7 5.6L4 15M4 19.5V15h4.5",
    share: "M12 3.5v11M8 7.5l4-4 4 4M6 11.5v7A1.5 1.5 0 0 0 7.5 20h9a1.5 1.5 0 0 0 1.5-1.5v-7",
    send: "M5 12h14M13 6l6 6-6 6"
  };
  function icon(name, cls) {
    const p = IC[name] || IC.spark, filled = p[0] === "!";
    return sv("svg", { viewBox: "0 0 24 24", class: "ic " + (cls || ""), "aria-hidden": "true" }, sv("path", { d: filled ? p.slice(1) : p, class: filled ? "fill" : null }));
  }
  const orb = (cls) => el("span", { class: "orb " + (cls || ""), "aria-hidden": "true" });
  const chip = (text, cls, ic) => el("span", { class: "chip2 " + (cls || "") }, ic ? icon(ic) : null, text);
  function cardHead(title, sub, right) { return el("div", { class: "card-h" }, el("div", null, el("h3", { text: title }), sub ? el("p", { text: sub }) : null), right || null); }
  /** hidden table for screen readers, inside a 1x1 box so it can't push the page sideways */
  function srTable(caption, head, rows) {
    const t = el("table", null, el("caption", { text: caption }), el("tr", null, ...head.map((h) => el("th", { text: h }))));
    for (const r of rows) t.append(el("tr", null, ...r.map((c) => el("td", { text: String(c) }))));
    return el("div", { class: "sr" }, t);
  }
  const W = (host, min) => Math.max(min || 280, Math.round(host.clientWidth || 0) || 600);

  // tooltip: dark, date on top, values bold with a short color key
  const tipEl = () => $("ostip");
  function tip(e, date, rows) {
    const t = tipEl(); if (!t) return;
    clear(t);
    if (date) t.append(el("div", { class: "ot-d", text: date }));
    for (const r of rows) t.append(el("div", { class: "ot-r" }, r.c ? el("i", { class: "ot-k" }) : null, el("b", { text: r.v }), r.n ? el("span", { text: r.n }) : null));
    [...t.querySelectorAll(".ot-k")].forEach((k, i) => { const c = rows.filter((r) => r.c)[i]; if (c) k.style.background = c.c; });
    t.classList.remove("hidden");
    const x = e.clientX, y = e.clientY, w = t.offsetWidth, h = t.offsetHeight;
    t.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, x + 14)) + "px";
    t.style.top = Math.max(8, y - h - 14 < 8 ? y + 18 : y - h - 14) + "px";
  }
  const untip = () => { const t = tipEl(); if (t) t.classList.add("hidden"); };
  function hover(node, fn) {
    node.addEventListener("pointermove", (e) => { const r = fn(e); if (r) tip(e, r[0], r[1]); else untip(); });
    node.addEventListener("pointerleave", untip);
    node.addEventListener("pointerdown", (e) => { const r = fn(e); if (r) tip(e, r[0], r[1]); });
  }

  // ------------------------------------------------------------ motion
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  let animAllowed = false;
  function animOK() { return animAllowed && !reduce.matches && document.documentElement.getAttribute("data-stand") !== "voll"; }
  let revObs = null, revealedAny = false;
  function setupReveal() {
    const root = document.documentElement;
    if (reduce.matches || document.hidden || root.getAttribute("data-stand") === "voll") { animAllowed = false; return; }
    animAllowed = true;
    root.classList.add("anim");
    revObs = new IntersectionObserver((es) => {
      const vis = es.filter((x) => x.isIntersecting).map((x) => x.target);
      vis.forEach((n, i) => { setTimeout(() => show(n), i * 70); revObs.unobserve(n); });
    }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
    // watchdog: if nothing has appeared after 2.5 s, show everything
    setTimeout(() => { if (!revealedAny) { root.classList.remove("anim"); animAllowed = false; document.querySelectorAll("[data-count]").forEach((n) => n._run && n._run()); } }, 2500);
  }
  function show(n) {
    revealedAny = true; n.classList.add("in");
    n.querySelectorAll("[data-count]").forEach((c) => c._run && c._run());
    n.querySelectorAll(".draw").forEach((p) => p.classList.add("go"));
  }
  function watch() {
    const cards = document.querySelectorAll(".content .card, .greet, .ins-card");
    cards.forEach((c) => {
      if (c.dataset.rv) { if (!animOK()) show(c); return; }
      c.dataset.rv = "1";
      if (animOK() && revObs) { c.classList.add("rv"); revObs.observe(c); } else show(c);
    });
  }
  // after a re-render inside an already visible card, run counters and draws right away
  function settle(node) { if (node && node.classList.contains("in")) show(node); }

  // ------------------------------------------------------------ segment control (pill rail with a sliding knob)
  function placeKnob(seg) {
    const on = seg.querySelector("button.on"), k = seg.querySelector(".knob");
    if (!on || !k || !seg.offsetWidth) return;
    k.style.width = on.offsetWidth + "px";
    k.style.transform = "translateX(" + (on.offsetLeft - 4) + "px)";
  }
  function segc(seg, onPick) {
    seg.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b || !seg.contains(b)) return;
      seg.querySelectorAll("button").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b ? "true" : "false"); });
      placeKnob(seg);
      if (onPick) onPick(b.dataset.v);
    });
  }
  function knobs() { document.querySelectorAll(".segc").forEach(placeKnob); }

  // ------------------------------------------------------------ the verdict layer (all from the numbers)
  function judge() {
    const d = D, out = {};
    const done = d.weeks.slice(0, -1);
    const recent = done.slice(-6), before = done.slice(-18, -6);
    const rAvg = K.mean(recent.map((w) => w.h)) || 0, bAvg = K.mean(before.map((w) => w.h)) || 0;
    const cands = [];
    // 1. volume crash
    if (bAvg >= 2 && rAvg < bAvg * 0.5) {
      const ratio = rAvg / bAvg;
      let frac = "almost nothing";
      if (ratio >= 0.12) { let bestN = 2; for (let n = 2; n <= 6; n++) if (Math.abs(1 / n - ratio) < Math.abs(1 / bestN - ratio)) bestN = n; frac = ["", "", "half", "a third", "a quarter", "a fifth", "a sixth"][bestN]; }
      let startW = null; for (let i = done.length - 1; i >= 0; i--) if (done[i].h >= bAvg * 0.5) { startW = done[i + 1] || null; break; }
      const m = startW ? MONL[+startW.mon.slice(5, 7) - 1] : MONL[+recent[0].mon.slice(5, 7) - 1];
      const pct = Math.round((rAvg / bAvg - 1) * 100);
      cands.push({ key: "crash", score: 60 + (0.5 - ratio) * 80, target: "s-bike",
        head: frac === "almost nothing" ? ["Since " + m + " you have ridden", "almost nothing"] : ["Since " + m + " you ride only", frac], sentence: `Over the last six weeks you averaged ${hh(rAvg)} a week on the bike, in the twelve weeks before ${hh(bAvg)}.`,
        nums: [[hh(rAvg), "average now"], [hh(bAvg), "average before"], [nf(pct) + " %", "change"]],
        how: [`Weeks Monday to Sunday, rides only, moving time.`, `Now: mean of the last 6 completed weeks = ${nf(rAvg, 1)} h.`, `Before: mean of the 12 weeks before = ${nf(bAvg, 1)} h, ratio ${nf(rAvg / bAvg, 2)}.`],
        chart: "weeks", ref: bAvg });
    }
    // 2. load rising faster than the base
    if (d.acwr != null && d.acwr > 1.5 && d.acute >= 80) {
      cands.push({ key: "acwr", score: 55 + Math.min(30, (d.acwr - 1.5) * 20), target: "s-form",
        head: ["Load is rising faster than", "your base"], sentence: `The last 7 days brought ${nf(d.acute)} points, the four weeks before averaged ${nf(d.chronic)} a week.`,
        nums: [[nf(d.acute), "points in 7 days"], [nf(d.chronic), "weekly average before"], [nf(d.acwr, 2), "load: 7 days vs usual"]],
        how: ["Load per session: hours × ((HR − resting HR) / (threshold HR − resting HR))² × 100.", `Acute: sum of the last 7 days = ${nf(d.acute)}.`, `Chronic: 28 days before / 4 = ${nf(d.chronic)}, ratio ${nf(d.acwr, 2)}.`],
        chart: "acwr" });
    }
    // 3. easy rides too hard
    const I = d.intensity;
    if (I.easyN >= 5 && I.easyHigh.length / I.easyN >= 0.4) {
      const sh = I.easyHigh.length / I.easyN;
      cands.push({ key: "easy", score: 40 + sh * 40, target: "s-insights",
        head: ["Your easy rides are", "too hard"], sentence: `${I.easyHigh.length} of ${I.easyN} easy rides in the last twelve weeks averaged Zone 3 or higher, from ${d.bounds[1]} bpm.`,
        nums: [[I.easyHigh.length + " of " + I.easyN, "in Zone 3+"], [nf(I.easyMedHr) + " bpm", "median HR easy"], [nf(d.bounds[1]) + " bpm", "Zone 3 starts"]],
        how: ["Easy: ride of 20 min or more whose name doesn't sound like intervals, a test or a race.", `Zone 3 starts at 90 % of threshold HR ${d.lthr} = ${d.bounds[1]} bpm.`, "The average HR of the whole ride counts."],
        chart: "easy" });
    }
    // 4. a jump week
    if (d.jump && K.diff(d.jump.mon, d.T) <= 21) {
      cands.push({ key: "jump", score: 50, target: "s-bike",
        head: ["The week of " + dS(d.jump.mon) + " was a", "big jump"], sentence: `At ${hh(d.jump.h)} it was ${d.jump.pct} % above the average of the four weeks before (${hh(d.jump.avg)}).`,
        nums: [[hh(d.jump.h), "jump week"], [hh(d.jump.avg), "4-week average"], ["+" + d.jump.pct + " %", "jump"]],
        how: ["Jump: a week of 3 h or more, over 30 % above the average of the four weeks before.", "Only the most recent jump week counts.", "Hours on the bike are counted."], chart: "weeks", ref: d.jump.avg });
    }
    // 5. real progress at the same heart rate
    const sp = d.speedHr.spd;
    if (sp && sp.late - sp.early >= 1) {
      cands.push({ key: "prog", score: 45, target: "s-bike",
        head: ["At the same heart rate you are", "clearly faster"], sentence: `In the ${d.speedHr.band.lo}–${d.speedHr.band.hi} bpm band you ride ${nf(sp.late, 1)} km/h instead of ${nf(sp.early, 1)} km/h.`,
        nums: [[nf(sp.early, 1) + " km/h", "before"], [nf(sp.late, 1) + " km/h", "now"], [sg(+nf(sp.late, 1).replace(",", ".") - +nf(sp.early, 1).replace(",", "."), 1) + " km/h", "change"]],
        how: ["Only steady outdoor rides, 15 to 120 km, no intervals.", "The heart rate band with the most rides, 6 beats wide.", sp.how + "."], chart: "speed" });
    }
    if (!cands.length) cands.push({ key: "clean", score: 1, target: "s-form",
      head: ["Your training is", "well balanced"], sentence: "No drop, no jump, easy rides stay easy and load is growing at a normal pace.",
      nums: [[nf(d.acwr, 2), "load: 7 days vs usual"], [d.hits6 + " of 6", "weeks with 3 rides"], [nf(d.intensity.easyPct) + " %", "easy"]],
      how: ["Checked: drop, jump, easy rides too hard, load, progress.", "No rule fired.", "Based on the last twelve weeks."], chart: "form" });
    cands.sort((a, b) => b.score - a.score);
    out.befund = cands[0];
    out.rAvg = rAvg; out.bAvg = bAvg;

    // six insights, one from each corner
    const ins = [];
    const b20 = d.best(1200, d.curves.c84) || d.best(1200);
    if (b20) ins.push({ c: "Progress", ic: "bolt", t: "20 minutes at " + b20.w + " W", s: `${b20.day ? "On " + dS(b20.day) + " " : ""}you held ${b20.w} W for 20 minutes, that is ${nf(b20.wkg, 2)} W/kg.`, v: nf(b20.wkg, 2), vu: "W/kg", ev: "best 20 min of the last " + (d.curves.c84 ? "12 weeks" : "12 months"), proof: b20.day && K.diff(b20.day, d.T) <= 90 && d.powerRides84 >= 2, go: "s-bike" });
    if (d.acwr != null) { const w = acwrWord(d.acwr); ins.push({ c: "Risk", ic: "gauge", t: "Load " + w, s: `The last 7 days brought ${nf(d.acute)} points against a weekly average of ${nf(d.chronic)} before.`, v: nf(d.acwr, 2), vu: "", ev: "acute to chronic · ramp " + sg(d.ramp, 1), proof: d.chronic >= 30, risk: d.acwr > 1.3, go: "s-form" }); }
    if (d.testInfo && d.test) ins.push({ c: "Test", ic: "flag", t: "Ramp test in " + d.test.inDays + (d.test.inDays === 1 ? " day" : " days"), s: `The chance of ${d.testInfo.target} W is ${d.testInfo.chance} %, estimated from your best minute (${d.testInfo.way.basis.w} W).`, v: nf(d.testInfo.chance), vu: "%", ev: dL(d.test.d) + " · ± " + d.testInfo.way.sd + " W", proof: d.powerRides84 >= 3, go: "s-bike" });
    ins.push({ c: "Consistency", ic: "repeat", t: d.hits6 + " of 6 weeks with 3 rides", s: `Current streak ${d.streak} ${d.streak === 1 ? "week" : "weeks"}, the longest in twelve months was ${d.longest}.`, v: d.hits6 + "/6", vu: "", ev: d.activeDays + " active days in 12 months", proof: true, go: "s-bike" });
    const hb = d.habits;
    if (hb.top) ins.push({ c: "Habit", ic: "clock", t: "Mostly " + WDL[hb.top.wd] + "s at " + hb.top.h + ":00", s: `${hb.top.n} of your ${hb.n} rides in the chosen range started in this hour, ${nf(hb.before9)} % before 9 am.`, v: pad(hb.top.h) + ":00", vu: "", ev: hb.n + " rides · " + rangeLabel(), proof: hb.n >= 10, go: "s-insights" });
    const bk = bikeTotals();
    if (bk) ins.push({ c: "Material", ic: "bike", t: nf(bk.km) + " km on the bike", s: `${nf(bk.rides)} rides and ${nf(bk.h)} hours according to Strava, ${nf(d.year.outdoorKm)} km of it outdoors in twelve months.`, v: nf(bk.km), vu: "km", ev: bk.src, proof: true, go: "s-bike" });
    out.ins = ins.slice(0, 6);

    // greeting
    const chips = [];
    chips.push({ ic: "wave", t: "Form " + sg(d.now.form) });
    if (d.testInfo && d.test) chips.push({ ic: "flag", t: "Test in " + d.test.inDays + " d" });
    const n7 = d.acts.filter((a) => a.day > K.add(d.T, -7)).length;
    chips.push({ ic: "bike", t: n7 + (n7 === 1 ? " session" : " sessions") + " in 7 days" });
    let line;
    if (d.test && d.test.inDays <= 10) line = `${d.test.inDays} ${d.test.inDays === 1 ? "day" : "days"} to the ramp test, your form is ${sg(d.now.form)}.`;
    else line = `Your fitness is ${nf(d.now.ctl)}, your form ${sg(d.now.form)}.`;
    if (out.befund.key === "crash") line += " The autumn was quiet, now you are building again.";
    out.greet = { line, chips };

    out.repair = repairGuide();
    out.qa = questions();
    return out;
  }
  function acwrWord(v) { return v < 0.8 ? "below usual" : v <= 1.3 ? "in the target range" : v <= 1.5 ? "raised" : "clearly raised"; }
  function formWord(f) { return f < -25 ? "very loaded" : f < -10 ? "building" : f <= 5 ? "balanced" : f <= 15 ? "fresh" : "very fresh"; }
  function chanceWord(p) { return p < 20 ? "unlikely" : p < 40 ? "rather not" : p < 60 ? "open" : p < 80 ? "quite possible" : "very likely"; }
  function rangeLabel() { return RANGE === 90 ? "last 3 months" : RANGE === 180 ? "last 6 months" : "last 12 months"; }
  function bikeTotals() {
    const S = C.S; let w = null;
    for (let i = 0; i < 30 && !w; i++) { const x = S.wellness[K.add(D.T, -i)]; if (x && x.BikeKm) w = x; }
    if (w) return { km: w.BikeKm, h: w.BikeHours || 0, rides: w.BikeRides || 0, src: "Strava, all rides on the bike" };
    return null;
  }

  /** Repair guide: the one session in the coming days that holds progress back most, fixed. */
  function repairGuide() {
    const d = D, rows = d.week;
    const key = (s) => s && (s.kind === "test" || /long ride|lange|ramp|ftp|test|sweet spot|threshold|schwelle/i.test(s.title || ""));
    // a) today's recovery rules already swapped the session
    let r = null; try { r = C.decide(d.T); } catch (e) { r = null; }
    if (r && r.changed && rows.some((x) => x.d === d.T)) {
      const why = (r.a.reasons || []).slice(0, 2).join(" ");
      return { d: d.T, old: r.plan.title, neu: r.s.title, head: "I made today easier",
        why: `I swapped the session because your morning numbers are off: ${why || "recovery signal"}.`, keep: "The rest of the week stays as it is.",
        nums: [[sg(d.now.form), "Form"], [nf(d.acwr, 2), "load: 7 days vs usual"], [String((r.a.reasons || []).length), "signals"]] };
    }
    // b) a hard non-key ride the day before a key session
    for (let i = 0; i < rows.length - 1; i++) {
      const a = rows[i], b = rows[i + 1];
      if (a.d < d.T || !a.s || !b.s) continue;
      if (a.s.hard && !key(a.s) && !/opener/i.test(a.s.title || "") && key(b.s)) {
        return { d: a.d, old: a.s.title, neu: "Easy 60 min Zone 2 (" + zoneW(56, 75) + ")", head: "I take the pressure off before " + WDL[K.wdOf(b.d)],
          why: `I make ${WDL[K.wdOf(a.d)]} easy so the key session on ${WDL[K.wdOf(b.d)]} goes well. Your form is ${sg(d.now.form)}, load ${nf(d.acwr, 2)} against your base, and ${a.s.mins || 60} hard minutes right before cost more than they bring.`,
          keep: "The key session itself stays the same.", nums: [[sg(d.now.form), "Form"], [nf(d.acwr, 2), "load: 7 days vs usual"], [String(a.s.mins || 60) + " min", "hard minutes"]] };
      }
    }
    // c) easy rides too hard: put a heart-rate cap on the next easy ride
    const I = d.intensity;
    if (I.easyN >= 5 && I.easyHigh.length / I.easyN >= 0.4) {
      const nxt = rows.find((x) => x.d >= d.T && x.s && /zone 2|z2|easy|locker|recovery|spin/i.test(x.s.title || "") && !x.did.length);
      if (nxt) return { d: nxt.d, old: nxt.s.title, neu: nxt.s.title + " · HR under " + d.bounds[0], head: "I set you a heart rate cap",
        why: `I cap the easy ride at ${d.bounds[0]} bpm because ${I.easyHigh.length} of ${I.easyN} easy rides were above ${d.bounds[1]}, median ${nf(I.easyMedHr)}.`,
        keep: "Duration and day stay the same.", nums: [[I.easyHigh.length + "/" + I.easyN, "too hard"], [nf(I.easyMedHr), "median HR"], [String(d.bounds[0]), "new cap"]] };
    }
    // nothing to fix: say why the week fits
    const hardDays = rows.filter((x) => x.s && x.s.hard).map((x) => x.d);
    let b2b = 0; for (const x of hardDays) if (hardDays.includes(K.add(x, 1))) b2b++;
    const test = rows.find((x) => x.s && x.s.kind === "test");
    const before = test ? rows.find((x) => x.d === K.add(test.d, -1)) : null;
    const why = [];
    if (test && before && before.s && !before.s.hard) why.push(`Before the test on ${WDL[K.wdOf(test.d)]} there is a quiet day (${before.s.title}).`);
    why.push(b2b ? `${b2b}× two hard days follow each other, but none of them before a key session.` : "No hard day follows directly on another.");
    return { none: true, head: "This week fits", why: why.join(" "), keep: "I change nothing.", nums: [[String(hardDays.length), "hard days"], [String(b2b), "hard days in a row"], [sg(d.now.form), "Form"]] };
  }
  function zoneW(a, b) { const f = C.ftp(); return Math.round(f * a / 100) + "–" + Math.round(f * b / 100) + " W"; }

  function questions() {
    const d = D, qs = [];
    if (d.testInfo && d.test) {
      const t = d.testInfo, w = t.way;
      qs.push({ q: "Can I make " + t.target + " W?", h: t.chance >= 50 ? "It's tight, but possible" : "Not quite yet, but close",
        p: [`I estimate your ramp test result at ${w.pred} W. Zwift takes 75 % of your best minute in the test, and your best minute of recent weeks is ${w.basis.w} W${w.basis.day ? " (" + dS(w.basis.day) + ")" : ""}.`,
          `With a day-to-day spread of ± ${w.sd} W, the chance of ${t.target} W is ${t.chance} %. Rested, with a fan and no hard session the day before, you get the most out of it.`],
        n: [[w.pred + " W", "estimate"], [t.target + " W", "target"], [t.chance + " %", "chance"]] });
    }
    const I = d.intensity;
    qs.push({ q: "Do I ride easy enough?", h: I.easyN && I.easyHigh.length / I.easyN >= 0.4 ? "No, too often in Zone 3" : "Mostly yes",
      p: [`Of ${I.easyN} easy rides in the last twelve weeks, ${I.easyHigh.length} averaged above ${d.bounds[1]} bpm, which is Zone 3. The median of your easy rides is ${nf(I.easyMedHr)} bpm.`,
        `For Zone 2 stay under ${d.bounds[0]} bpm or at ${zoneW(56, 75)}. On the trainer the watt target helps, outdoors rather heart rate.`],
      n: [[I.easyHigh.length + "/" + I.easyN, "in Zone 3+"], [nf(I.easyMedHr), "median HR"], ["< " + d.bounds[0], "Zone 2"]] });
    qs.push({ q: "How fit am I right now?", h: "Fitness " + nf(d.now.ctl) + ", Form " + sg(d.now.form),
      p: [`Your fitness, the 42-day average of your load, is ${nf(d.now.ctl)}. Seven days ago it was ${nf(d.now.ctl - (d.ramp || 0))}, the ramp is ${sg(d.ramp, 1)}.`,
        `Fatigue is ${nf(d.now.atl)}, so form is ${sg(d.now.form)}: ${formWord(d.now.form)}. ${J && J.bAvg ? `In summer you rode ${hh(J.bAvg)} a week, you can build on that.` : ""}`],
      n: [[nf(d.now.ctl), "Fitness"], [nf(d.now.atl), "Fatigue"], [sg(d.now.form), "Form"]] });
    qs.push({ q: "What did my year bring?", h: nf(d.year.km) + " km in twelve months",
      p: [`In the last twelve months you rode ${nf(d.year.rides)} times, ${nf(d.year.h)} hours and ${nf(d.year.km)} km. Your best month was ${d.bestMonth ? MONL[+d.bestMonth.m.slice(5, 7) - 1] + " with " + nf(d.bestMonth.km) + " km" : "–"}.`,
        `Plus ${nf(d.acts.filter((a) => a.sport === "Strength" && a.day >= K.add(d.T, -364)).length)} gym sessions on top. You were active on ${d.activeDays} days, the longest streak was ${d.dayStreak} days in a row.`],
      n: [[nf(d.year.km), "km"], [nf(d.year.h), "hours"], [String(d.activeDays), "active days"]] });
    return qs.slice(0, 4);
  }

  // ------------------------------------------------------------ 1 overview
  function renderGreet() {
    const box = clear($("greet"));
    const h = new Date().getHours();
    const hello = h < 11 ? "Good morning" : h < 18 ? "Hello" : "Good evening";
    box.append(el("div", { class: "g-tile" }, el("span", { class: "g-emo", text: "🚴", "aria-hidden": "true" }), el("i", { class: "lime ring" })));
    box.append(el("h2", { class: "g-hello" }, hello + ",", el("br"), NAME, el("span", { class: "g-dot", text: ".", "aria-hidden": "true" })));
    box.append(el("p", { class: "g-line", text: J.greet.line }));
    box.append(el("div", { class: "g-chips" }, ...J.greet.chips.map((c) => chip(c.t, "white", c.ic))));
  }

  let yearMode = localStorage.getItem("os.year") || "km";
  function renderYear() {
    const box = clear($("yearcard")), y = D.year;
    if ($("bw-mv-year")) $("bw-mv-year").textContent = nf(y.km) + " km";
    const top = el("div", { class: "yc-top" }, el("span", { class: "yc-k", text: "Always the last 12 months" }));
    const seg = el("div", { class: "segc light", role: "radiogroup", "aria-label": "Skyline" }, el("i", { class: "knob" }),
      el("button", { type: "button", "data-v": "km", class: yearMode === "km" ? "on" : null, text: "Kilometer" }),
      el("button", { type: "button", "data-v": "load", class: yearMode === "load" ? "on" : null, text: "Load" }));
    segc(seg, (v) => { yearMode = v; localStorage.setItem("os.year", v); drawSkyline($("skyline"), true); });
    top.append(seg); box.append(top);
    const n = el("div", { class: "yc-num" }); countUp(n, y.km, (v) => nf(v)); n.append(el("small", { text: " km" }));
    box.append(n);
    box.append(el("div", { class: "yc-sub" },
      el("span", null, el("b", { text: nf(y.rides) }), " rides"), el("span", null, el("b", { text: nf(y.h) }), " hours"),
      el("span", null, el("b", { text: y.elevKnown ? nf(y.elev) : "–" }), " m climbed")));
    box.append(el("div", { class: "skyline", id: "skyline" }));
    requestAnimationFrame(() => { drawSkyline($("skyline"), false); placeKnob(seg); });
  }
  /** the year as a 3D city: one column per day on a grid of weeks (u) and weekdays (v) */
  function drawSkyline(host, regrow) {
    if (!host) return;
    clear(host);
    const days = D.daysY, first = days[0].d, u0 = K.diff(K.mondayOf(first), first) / 7;
    const val = (x) => yearMode === "km" ? x.km : x.load;
    const max = Math.max(1, ...days.map(val));
    let maxDay = days.reduce((a, b) => val(b) > val(a) ? b : a, days[0]);
    const cells = days.map((x) => {
      const u = Math.floor((K.diff(K.mondayOf(first), x.d)) / 7), v = 6 - K.wdOf(x.d);
      const v_ = val(x), h = v_ > 0 ? Math.max(2.5, v_ / max * 132) : 0;
      return { x, u, v, h, val: v_ };
    });
    const P = (u, v, h) => [8.2 * u + 5.0 * v, -1.8 * u + 3.1 * v - h];
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (const c of cells) for (const [du, dv, hh2] of [[0.17, 0.17, c.h], [0.83, 0.83, 0], [0.17, 0.83, 0], [0.83, 0.17, c.h]]) { const [px, py] = P(c.u + du, c.v + dv, hh2); minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py); }
    minY -= 18; maxY += 16; minX -= 4; maxX += 30;
    const s = sv("svg", { viewBox: `${minX} ${minY} ${maxX - minX} ${maxY - minY}`, class: "sky", role: "img", "aria-label": "Your year as a 3D city" });
    cells.sort((a, b) => (a.v - 0.61 * a.u) - (b.v - 0.61 * b.u));
    const nW = Math.max(...cells.map((c) => c.u)) + 1;
    for (const c of cells) {
      const isMax = c.x === maxDay && c.val > 0;
      const g = sv("g", { class: "col" });
      const poly = (pts, fill, op) => sv("polygon", { points: pts.map((p) => p.join(",")).join(" "), fill, "fill-opacity": op == null ? null : op });
      const a = c.u + 0.17, b = c.u + 0.83, va = c.v + 0.17, vb = c.v + 0.83;
      if (c.h <= 0) {
        g.append(poly([P(a, va, 0), P(b, va, 0), P(b, vb, 0), P(a, vb, 0)], "#FFFFFF", c.x.active ? 0.2 : 0.085));
      } else {
        const top = isMax ? COL.lime : "#FFFFFF", left = isMax ? "#BDE23C" : "#B7A6FA", front = isMax ? "#9BC226" : "#7C5FF4";
        g.append(poly([P(a, va, 0), P(a, vb, 0), P(a, vb, c.h), P(a, va, c.h)], left));
        g.append(poly([P(a, vb, 0), P(b, vb, 0), P(b, vb, c.h), P(a, vb, c.h)], front));
        g.append(poly([P(a, va, c.h), P(b, va, c.h), P(b, vb, c.h), P(a, vb, c.h)], top));
        if (animOK() || regrow) { g.classList.add("grow"); g.style.animationDelay = Math.round(c.u / nW * 900) + "ms"; g.style.transformOrigin = P(c.u + 0.5, c.v + 0.5, 0).join("px ") + "px"; }
      }
      g.dataset.i = days.indexOf(c.x);
      s.append(g);
    }
    // month names along the front edge (v = 6, Monday)
    let lastM = "";
    for (const x of days) {
      const m = x.d.slice(5, 7);
      if (m !== lastM && +x.d.slice(8, 10) <= 7 && K.wdOf(x.d) === 0) {
        lastM = m; const u = Math.floor(K.diff(K.mondayOf(first), x.d) / 7); const [px, py] = P(u + 0.2, 7.6, 0);
        s.append(sv("text", { x: px, y: py, class: "sky-m", text: MON[+m - 1] }));
      }
    }
    if (maxDay && val(maxDay) > 0) {
      const u = Math.floor(K.diff(K.mondayOf(first), maxDay.d) / 7), v = 6 - K.wdOf(maxDay.d);
      const h = Math.max(2.5, val(maxDay) / max * 132);
      const [px, py] = P(u + 0.5, v + 0.17, h);
      s.append(sv("line", { x1: px, y1: py, x2: px + 10, y2: py - 10, class: "sky-ln" }));
      s.append(sv("text", { x: px + 12, y: py - 12, class: "sky-v", text: (yearMode === "km" ? nf(val(maxDay)) + " km" : nf(val(maxDay)) + " Pkt") + " · " + dS(maxDay.d) }));
    }
    hover(s, (e) => {
      const g = e.target.closest && e.target.closest("g.col"); if (!g) return null;
      const x = days[+g.dataset.i]; if (!x) return null;
      return [dL(x.d), x.ride ? [{ v: nf(x.km, 1) + " km", n: "Bike", c: COL.u2 }, { v: nf(x.load) + " pts", n: "Load" }] : x.active ? [{ v: x.names.join(", "), n: "" }] : [{ v: "Rest day" }]];
    });
    host.append(s);
    host.append(srTable("Bike km per month", ["Month", "km"], Object.keys(D.months).sort().map((k) => [MONL[+k.slice(5, 7) - 1] + " " + k.slice(0, 4), nf(D.months[k], 1)])));
  }

  function renderFormCard() {
    const box = clear($("formcard")), f = D.now.form;
    box.append(el("div", { class: "sc-k" }, icon("wave"), el("span", { text: "Form today" })));
    const v = el("div", { class: "sc-v" }); countUp(v, f, (x) => sg(x)); box.append(el("div", { class: "sc-row" }, v, el("span", { class: "sc-w", text: formWord(f) })));
    const scale = el("div", { class: "fscale" });
    const segs = [[-40, -25], [-25, -10], [-10, 5], [5, 15], [15, 30]];
    for (const [a, b] of segs) scale.append(el("i", { class: f >= a && f < b || (b === 30 && f >= 30) || (a === -40 && f < -40) ? "on" : null }));
    const pos = Math.max(0, Math.min(1, (f + 40) / 70));
    const dot = el("b", { class: "fdot" }); dot.style.left = (pos * 100) + "%"; scale.append(dot);
    box.append(scale, el("div", { class: "fscale-l" }, el("span", { text: "belastet" }), el("span", { text: "frisch" })));
    box.append(el("div", { class: "sc-foot" }, el("span", null, "Fitness ", el("b", { text: nf(D.now.ctl) })), el("span", null, "Fatigue ", el("b", { text: nf(D.now.atl) }))));
  }
  function renderTestCard() {
    const box = clear($("testcard"));
    if (!D.test || !D.testInfo) { box.append(el("div", { class: "sc-k" }, icon("flag"), el("span", { text: "Next test" })), el("p", { class: "muted small", text: "No test in the plan for the coming weeks." })); return; }
    const t = D.testInfo;
    box.append(el("div", { class: "sc-k" }, icon("flag"), el("span", { text: "Ramp-Test · " + dS(D.test.d) })));
    const v = el("div", { class: "sc-v" }); countUp(v, D.test.inDays, (x) => nf(x));
    box.append(el("div", { class: "sc-row" }, v, el("span", { class: "sc-w", text: D.test.inDays === 1 ? "day" : "days" })));
    box.append(el("div", { class: "tc-lines" },
      el("div", null, el("span", { text: "Am Testtag" }), el("b", { text: t.way.pred + " W" })),
      el("div", null, el("span", { text: "Target" }), el("b", { text: t.target + " W" }))));
    const bar = el("div", { class: "tbar" }, el("i")); bar.firstChild.style.width = Math.min(100, t.way.pred / t.target * 100) + "%";
    box.append(bar, el("div", { class: "tc-ch" }, el("span", { text: "Chance" }), el("b", { text: t.chance + " %" })));
  }

  // ------------------------------------------------------------ 2 insights
  function renderBefund() {
    const box = clear($("befund")), b = J.befund;
    const L = el("div", { class: "bf-l" });
    L.append(el("div", { class: "bf-top" }, orb(), chip("Key finding", "acc"), el("span", { class: "bf-from", text: "from " + D.y.length + " sessions · " + MODEL })));
    const h = el("h3", { class: "bf-h" }, b.head[0] + " ", el("span", { class: "acc-t", text: b.head[1] }));
    L.append(h, el("p", { class: "bf-s", text: b.sentence }));
    L.append(el("div", { class: "bf-nums" }, ...b.nums.map((n) => el("div", null, big(n[0], "bf-n"), el("span", { text: n[1] })))));
    const det = el("details", { class: "bf-how" }, el("summary", { text: "Rechenweg" }), el("ol", null, ...b.how.map((x) => el("li", { text: x }))));
    L.append(det);
    const R = el("div", { class: "bf-r" });
    box.append(L, R);
    requestAnimationFrame(() => drawBefundChart(R, b));
  }
  function drawBefundChart(host, b) {
    clear(host);
    const w = W(host, 300), h = 260, m = { l: 34, r: 14, t: 26, b: 24 };
    const s = sv("svg", { viewBox: `0 0 ${w} ${h}`, class: "osvg", role: "img" });
    let rows = [];
    if (b.chart === "easy") {
      const I = D.intensity, pts = D.acts.filter((a) => a.sport === "Bike" && a.day >= K.add(D.T, -83) && !a.qual && !a.test && a.hr && a.secs >= 1200);
      const x0 = K.add(D.T, -83), xs = (d) => m.l + (w - m.l - m.r) * K.diff(x0, d) / 83;
      const lo = Math.min(D.bounds[0] - 15, ...pts.map((p) => p.hr)) - 3, hi = Math.max(D.bounds[3] + 4, ...pts.map((p) => p.hr)) + 3;
      const ys = (v) => m.t + (h - m.t - m.b) * (1 - (v - lo) / (hi - lo));
      gridY(s, w, m, lo, hi, ys, 4);
      s.append(sv("rect", { x: m.l, y: ys(hi), width: w - m.l - m.r, height: ys(D.bounds[1]) - ys(hi), fill: COL.us, "fill-opacity": 0.7 }));
      s.append(sv("line", { x1: m.l, x2: w - m.r, y1: ys(D.bounds[1]), y2: ys(D.bounds[1]), stroke: COL.u, "stroke-width": 1.5 }));
      s.append(sv("text", { x: w - m.r - 4, y: ys(D.bounds[1]) - 6, class: "lbl acc", "text-anchor": "end", text: "Zone 3 · from " + D.bounds[1] + " bpm" }));
      monthTicks(s, x0, D.T, xs, h);
      pts.forEach((p) => s.append(sv("circle", { cx: xs(p.day), cy: ys(p.hr), r: 6.5, fill: p.hr >= D.bounds[1] ? COL.u : COL.neu, stroke: "#fff", "stroke-width": 2, class: "pop", "data-i": p.id })));
      hover(s, (e) => { const c = e.target.closest && e.target.closest("circle[data-i]"); if (!c) return null; const p = pts.find((x) => String(x.id) === c.dataset.i); return p ? [dL(p.day), [{ v: p.hr + " bpm", n: "HR", c: p.hr >= D.bounds[1] ? COL.u : COL.neu }, { v: p.kmh ? nf(p.kmh, 1) + " km/h" : hmin(p.secs / 3600), n: p.km ? nf(p.km, 1) + " km" : "" }, { v: p.name }]] : null; });
      rows = pts.map((p) => [p.day, p.hr, p.km ? nf(p.km, 1) : "–"]);
      host.append(s, srTable("Easy rides, heart rate", ["Date", "HR", "km"], rows));
      return;
    }
    if (b.chart === "acwr") {
      const ser = []; for (let i = 59; i >= 0; i--) { const d = K.add(D.T, -i); let a = 0, c = 0; for (let k = 0; k < 7; k++) a += loadOn(K.add(d, -k)); for (let k = 7; k < 35; k++) c += loadOn(K.add(d, -k)); ser.push({ d, v: c > 0 ? a / (c / 4) : null }); }
      lineInto(s, w, h, m, ser, { ref: 1.5, refLabel: "1.5 · clearly raised", fmt: (v) => nf(v, 2), name: "load: 7 days vs usual" });
      host.append(s, srTable("Acute to chronic", ["Date", "Value"], ser.map((p) => [p.d, p.v == null ? "–" : nf(p.v, 2)]))); return;
    }
    if (b.chart === "speed") { drawSpeed(host, true); return; }
    if (b.chart === "form") { const ser = D.series.slice(-90).map((p) => ({ d: p.d, v: p.form })); lineInto(s, w, h, m, ser, { ref: 0, refLabel: "0", fmt: (v) => sg(v), name: "Form" }); host.append(s); return; }
    // weeks: hours per week with the reference average as the accent line
    const wk = D.weeks.slice(-26);
    const max = Math.max(b.ref || 0, ...wk.map((x) => x.h)) * 1.12 || 1;
    const ys = (v) => m.t + (h - m.t - m.b) * (1 - v / max);
    gridY(s, w, m, 0, max, ys, 4, (v) => nf(v) + " h");
    const bw = (w - m.l - m.r) / wk.length, barW = Math.min(24, bw * 0.62);
    wk.forEach((x, i) => {
      const bx = m.l + bw * i + (bw - barW) / 2, by = ys(x.h), bh = Math.max(0, ys(0) - by);
      s.append(barPath(bx, by, barW, bh, x.current ? COL.us : COL.neu, x.current ? { stroke: COL.u, dash: true } : null, i));
      if (+x.mon.slice(8, 10) <= 7) s.append(sv("text", { x: bx + barW / 2, y: h - 6, class: "tick", "text-anchor": "middle", text: MON[+x.mon.slice(5, 7) - 1] }));
    });
    if (b.ref) {
      s.append(sv("line", { x1: m.l, x2: w - m.r, y1: ys(b.ref), y2: ys(b.ref), stroke: COL.u, "stroke-width": 2, "stroke-linecap": "round" }));
      s.append(sv("text", { x: w - m.r, y: ys(b.ref) - 7, class: "lbl acc", "text-anchor": "end", text: "Average before " + hh(b.ref) }));
    }
    hover(s, (e) => { const r = s.getBoundingClientRect(); const i = Math.floor(((e.clientX - r.left) / r.width * w - m.l) / bw); const x = wk[i]; return x ? ["Week of " + dS(x.mon), [{ v: hh(x.h), n: "on the bike", c: COL.neu }, { v: nf(x.rides) + " rides" }]] : null; });
    host.append(s, srTable("Hours per week", ["Week of", "Hours"], wk.map((x) => [x.mon, nf(x.h, 1)])));
  }
  const loadOn = (d) => { let s = 0; for (const a of D.acts) if (a.day === d) s += a.load; return s; };
  function gridY(s, w, m, lo, hi, ys, n, fmt) {
    const step = niceStep((hi - lo) / n);
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) {
      s.append(sv("line", { x1: m.l, x2: w - m.r, y1: ys(v), y2: ys(v), class: "gl" }));
      s.append(sv("text", { x: m.l - 6, y: ys(v) + 3.5, class: "tick", "text-anchor": "end", text: fmt ? fmt(v) : nf(v, step < 1 ? 1 : 0) }));
    }
  }
  function niceStep(x) { const p = Math.pow(10, Math.floor(Math.log10(x || 1))), f = x / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; }
  function monthTicks(s, from, to, xs, h) { for (let d = from; d <= to; d = K.add(d, 1)) if (d.slice(8, 10) === "01") s.append(sv("text", { x: xs(d), y: h - 6, class: "tick", "text-anchor": "middle", text: MON[+d.slice(5, 7) - 1] })); }
  /** bar: max 24 px wide, 5 px rounded on top, square at the bottom */
  function barPath(x, y, w, h, fill, outline, i) {
    const r = Math.min(5, w / 2, h);
    const d = h <= 0.5 ? `M${x},${y}h${w}` : `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
    const p = sv("path", { d, fill, class: "bar" });
    if (outline) { p.setAttribute("stroke", outline.stroke); p.setAttribute("stroke-width", 1.5); if (outline.dash) p.setAttribute("stroke-dasharray", "4 3"); }
    if (i != null) p.style.animationDelay = (i * 18) + "ms";
    return p;
  }
  function lineInto(s, w, h, m, ser, o) {
    const vals = ser.map((p) => p.v).filter((v) => v != null);
    if (!vals.length) return;
    let lo = Math.min(...vals, o.ref != null ? o.ref : Infinity), hi = Math.max(...vals, o.ref != null ? o.ref : -Infinity);
    const padv = (hi - lo) * 0.12 || 1; lo -= padv; hi += padv;
    const xs = (i) => m.l + (w - m.l - m.r) * i / Math.max(1, ser.length - 1), ys = (v) => m.t + (h - m.t - m.b) * (1 - (v - lo) / (hi - lo));
    gridY(s, w, m, lo, hi, ys, 4, o.fmt);
    if (o.ref != null) { s.append(sv("line", { x1: m.l, x2: w - m.r, y1: ys(o.ref), y2: ys(o.ref), stroke: COL.u, "stroke-width": 1.5, "stroke-dasharray": "5 4" })); s.append(sv("text", { x: w - m.r, y: ys(o.ref) - 6, class: "lbl acc", "text-anchor": "end", text: o.refLabel })); }
    let d = "", started = false; ser.forEach((p, i) => { if (p.v == null) return; d += (started ? "L" : "M") + xs(i).toFixed(1) + "," + ys(p.v).toFixed(1); started = true; });
    s.append(areaGrad(s, "ag" + Math.random().toString(36).slice(2, 7)));
    const gid = s.lastChild.firstChild.id;
    const lastI = ser.map((p) => p.v != null).lastIndexOf(true), firstI = ser.findIndex((p) => p.v != null);
    s.append(sv("path", { d: d + `L${xs(lastI)},${ys(lo)}L${xs(firstI)},${ys(lo)}Z`, fill: `url(#${gid})` }));
    s.append(sv("path", { d, class: "ln draw", stroke: COL.u, pathLength: 1 }));
    monthTicks(s, ser[0].d, ser[ser.length - 1].d, (dd) => xs(ser.findIndex((p) => p.d === dd)), h);
    const lp = ser[lastI]; s.append(sv("circle", { cx: xs(lastI), cy: ys(lp.v), r: 4.5, fill: COL.u, stroke: "#fff", "stroke-width": 2 }));
    s.append(sv("text", { x: xs(lastI) - 8, y: ys(lp.v) - 10, class: "lbl", "text-anchor": "end", text: o.fmt(lp.v) }));
    const cross = sv("line", { class: "cross hidden", y1: m.t, y2: h - m.b }); s.append(cross);
    hover(s, (e) => { const r = s.getBoundingClientRect(); const i = Math.round(((e.clientX - r.left) / r.width * w - m.l) / ((w - m.l - m.r) / Math.max(1, ser.length - 1))); const p = ser[Math.max(0, Math.min(ser.length - 1, i))]; if (!p) return null; cross.setAttribute("x1", xs(ser.indexOf(p))); cross.setAttribute("x2", xs(ser.indexOf(p))); cross.classList.remove("hidden"); return [dL(p.d), [{ v: p.v == null ? "–" : o.fmt(p.v), n: o.name, c: COL.u }]]; });
    s.addEventListener("pointerleave", () => cross.classList.add("hidden"));
  }
  function areaGrad(s, id) {
    return sv("defs", null, sv("linearGradient", { id, x1: 0, y1: 0, x2: 0, y2: 1 }, sv("stop", { offset: 0, "stop-color": COL.u, "stop-opacity": 0.16 }), sv("stop", { offset: 1, "stop-color": COL.u, "stop-opacity": 0 })));
  }

  function jump(id) {
    if (C && C.reveal) { C.reveal(id); return; }
    const sec = $(id); if (!sec) return;
    if (isMobile()) { const g = sec.dataset.group; if (g && document.body.dataset.tab !== g && C.switchTab) C.switchTab(g, true); }
    setTimeout(() => {
      sec.scrollIntoView({ behavior: reduce.matches ? "auto" : "smooth", block: "start" });
      sec.classList.remove("glow"); void sec.offsetWidth; sec.classList.add("glow");
    }, 30);
  }

  // ------------------------------------------------------------ 3 form and load
  function renderFitness() {
    const box = clear($("fitcard"));
    box.append(cardHead("Fitness, fatigue, form", rangeLabel() + " · daily load from heart rate and duration",
      el("div", { class: "legend2" }, el("span", null, el("i", { class: "k u" }), "Fitness"), el("span", null, el("i", { class: "k g" }), "Fatigue"), el("span", null, el("i", { class: "k f" }), "Form"))));
    const host = el("div", { class: "chart2" }); box.append(host);
    requestAnimationFrame(() => {
      clear(host);
      const ser = D.series.filter((p) => p.d > K.add(D.T, -RANGE));
      const w = W(host, 300), roomy = window.innerWidth > 1180, h1 = roomy ? 360 : 220, h2 = roomy ? 120 : 90, gap = 18, H = h1 + gap + h2 + 22, m = { l: 34, r: 84, t: 14, b: 0 };
      const s = sv("svg", { viewBox: `0 0 ${w} ${H}`, class: "osvg", role: "img", "aria-label": "Fitness, fatigue and form" });
      const xs = (i) => m.l + (w - m.l - m.r) * i / Math.max(1, ser.length - 1);
      const hi = Math.max(10, ...ser.map((p) => Math.max(p.ctl, p.atl))) * 1.1;
      const ys = (v) => m.t + (h1 - m.t) * (1 - v / hi);
      gridY(s, w, m, 0, hi, ys, 4);
      // tests and races: vertical hairlines with a dot and name
      for (const a of D.acts.filter((x) => x.test && x.day > K.add(D.T, -RANGE))) { const i = ser.findIndex((p) => p.d === a.day); if (i < 0) continue; s.append(sv("line", { x1: xs(i), x2: xs(i), y1: m.t, y2: h1, class: "gl" })); s.append(sv("circle", { cx: xs(i), cy: m.t, r: 3, fill: COL.ink })); s.append(sv("text", { x: xs(i) + 5, y: m.t + 4, class: "tick", text: "Test" })); }
      const path = (key) => ser.map((p, i) => (i ? "L" : "M") + xs(i).toFixed(1) + "," + ys(p[key]).toFixed(1)).join("");
      s.append(areaGrad(s, "fitg")); s.append(sv("path", { d: path("ctl") + `L${xs(ser.length - 1)},${ys(0)}L${xs(0)},${ys(0)}Z`, fill: "url(#fitg)" }));
      s.append(sv("path", { d: path("atl"), class: "ln draw", stroke: COL.ink3, "stroke-opacity": 0.55, "stroke-width": 1.5, pathLength: 1 }));
      s.append(sv("path", { d: path("ctl"), class: "ln draw", stroke: COL.u, pathLength: 1 }));
      // form as thin bars around zero
      const fy0 = h1 + gap, fmax = Math.max(10, ...ser.map((p) => Math.abs(p.form)));
      const fy = (v) => fy0 + h2 / 2 - v / fmax * (h2 / 2);
      s.append(sv("line", { x1: m.l, x2: w - m.r, y1: fy(0), y2: fy(0), class: "gl strong" }));
      const bw = Math.max(1, (w - m.l - m.r) / ser.length - 0.6);
      ser.forEach((p, i) => { const y0 = fy(0), y1 = fy(p.form); s.append(sv("rect", { x: xs(i) - bw / 2, y: Math.min(y0, y1), width: bw, height: Math.max(0.5, Math.abs(y1 - y0)), fill: p.form >= 0 ? COL.ramp[2] : COL.neu })); });
      // direct labels at the right end
      const L = ser[ser.length - 1];
      const lab = [[ys(L.ctl), "Fitness " + nf(L.ctl), COL.u], [ys(L.atl), "Fatigue " + nf(L.atl), COL.ink3], [fy(L.form), "Form " + sg(L.form), COL.ink2]];
      if (Math.abs(lab[0][0] - lab[1][0]) < 13) { if (lab[0][0] < lab[1][0]) lab[0][0] -= 7, lab[1][0] += 7; else lab[0][0] += 7, lab[1][0] -= 7; }
      for (const [y, t, c] of lab) s.append(sv("text", { x: w - m.r + 6, y: y + 4, class: "lbl", fill: c, text: t }));
      // months
      ser.forEach((p, i) => { if (p.d.slice(8, 10) === "01") s.append(sv("text", { x: xs(i), y: H - 4, class: "tick", "text-anchor": "middle", text: MON[+p.d.slice(5, 7) - 1] })); });
      const cross = sv("line", { class: "cross hidden", y1: m.t, y2: h1 + gap + h2 }); s.append(cross);
      hover(s, (e) => { const r = s.getBoundingClientRect(); const i = Math.max(0, Math.min(ser.length - 1, Math.round(((e.clientX - r.left) / r.width * w - m.l) / ((w - m.l - m.r) / Math.max(1, ser.length - 1))))); const p = ser[i]; cross.setAttribute("x1", xs(i)); cross.setAttribute("x2", xs(i)); cross.classList.remove("hidden");
        return [dL(p.d), [{ v: nf(p.ctl, 1), n: "Fitness", c: COL.u }, { v: nf(p.atl, 1), n: "Fatigue", c: COL.ink3 }, { v: sg(p.form, 1), n: "Form", c: COL.ramp[2] }, { v: nf(p.load), n: "Daily load" }]]; });
      s.addEventListener("pointerleave", () => cross.classList.add("hidden"));
      host.append(s, srTable("Fitness, fatigue, form", ["Date", "Fitness", "Fatigue", "Form", "Load"], ser.filter((_, i) => i % 7 === 0).map((p) => [p.d, nf(p.ctl, 1), nf(p.atl, 1), sg(p.form, 1), nf(p.load)])));
      settle(box);
    });
  }

  // ------------------------------------------------------------ 4 performance
  let rdTarget = null;
  /** the next test: your chance, one slider, one sentence */
  function renderRaceDay() {
    const w = D.ways.ramp || D.ways.t20 || D.ways.model;
    if (rdTarget == null) rdTarget = D.testInfo ? D.testInfo.target : w ? w.pred : null;
    // the widget on the Bike tab: days to go, target, chance
    const card = clear($("raceday")), t = D.test;
    const SVG = (inner) => { const tpl = document.createElement("template"); tpl.innerHTML = inner; return tpl.content.firstChild; };
    card.append(el("div", { class: "bw-h" }, el("span", { class: "bw-k" }, SVG('<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>'), el("span", { text: t && /ramp/i.test(t.title) ? "Ramp test" : t ? t.title.replace(/^.*?:\s*/, "").replace(/\s*\(.*$/, "") : "Next test" })),
      el("span", { class: "bw-sub", text: t ? dS(t.d) : "" })));
    const row = el("div", { class: "bw-row" });
    row.append(el("div", { class: "bw-grow" }, el("div", { class: "bw-n lg" }, el("span", { text: t ? String(t.inDays) : "–" }), el("small", { text: t ? (t.inDays === 1 ? "day" : "days") : "" })), t ? null : el("div", { class: "bw-sub", text: "no test planned" })));
    if (w && rdTarget) {
      const p = D.chanceFor(w, rdTarget);
      row.append(el("div", { class: "bw-right" }, el("div", { class: "bw-n md" }, el("span", { text: String(rdTarget) }), el("small", { text: "W" })), el("div", { class: "bw-sub", text: "target" })));
      const r = 28, c = 2 * Math.PI * r;
      const rs = SVG(`<svg class="bw-ring" viewBox="0 0 64 64" aria-hidden="true"><circle class="tr" cx="32" cy="32" r="${r}" stroke-width="8"/><circle class="fg" cx="32" cy="32" r="${r}" stroke-width="8" stroke-dasharray="${(c * p / 100).toFixed(1)} ${c.toFixed(1)}"/></svg>`);
      const fg = rs.querySelector(".fg"); fg.style.setProperty("--c", c.toFixed(1)); fg.style.stroke = RG(p / 100);
      row.append(el("div", { class: "bw-ringbox sm" }, rs, el("b", { text: p + "%" })));
    }
    card.append(row);
    card.setAttribute("aria-label", (t ? `${t.title} in ${t.inDays} days` : "Next test") + ". Open details");
    // the full version with the slider lives in the sheet
    const box = clear($("rd-full"));
    box.append(el("p", { class: "muted small", text: t ? "Ramp test on " + dL(t.d) + (t.inDays === 0 ? ", today" : t.inDays === 1 ? ", tomorrow" : ", in " + t.inDays + " days") : "No test planned yet" }));
    if (!w) { box.append(el("p", { class: "muted", text: "No rides with a power meter yet. Once Zwift rides with watts are in, your chance shows here." })); return; }
    const ch = el("div", { class: "rd-ch" }), lbl = el("p", { class: "rd-cl" }), tv = el("b", { class: "rd-tv" });
    const lo = Math.round(w.pred * 0.9), hi = Math.round(w.pred * 1.1);
    const slider = el("input", { type: "range", min: Math.min(lo, rdTarget), max: Math.max(hi, rdTarget), step: 1, value: rdTarget, "aria-label": "Target in watts" });
    box.append(ch, lbl, el("div", { class: "rd-trow" }, el("span", { text: "Your target" }), tv), slider,
      el("p", { class: "muted small rd-note", text: `Estimated: you can do ${w.pred} W. Drag the slider to check another target.` }));
    const update = () => {
      const tt = +slider.value; rdTarget = tt; const p = D.chanceFor(w, tt);
      clear(ch).append(...bigParts(String(p)), el("small", { text: "%" }));
      clear(lbl).append("Chance of ", el("b", { text: tt + " W" }), ", " + chanceWord(p)); tv.textContent = tt + " W";
    };
    slider.addEventListener("input", update); slider.addEventListener("change", () => { const keep = rdTarget; renderRaceDay(); rdTarget = keep; }); update();
  }
  function drawSpeed(box, inBefund) {
    const sp = D.speedHr;
    if (!inBefund) box.append(cardHead("Speed at the same heart rate", sp.band && sp.n ? `${rangeLabel()} · band ${sp.band.lo}–${sp.band.hi} bpm · ${sp.n} outdoor rides` : "steady outdoor rides"));
    if (!sp.spd || !sp.band) { box.append(el("p", { class: "muted", text: `Too few steady outdoor rides in the chosen range (${sp.total} rides, ${sp.n} of them in the most common heart rate band). This appears once three months with three rides each come together.` })); return; }
    const e1 = +sp.spd.early.toFixed(1), l1 = +sp.spd.late.toFixed(1), dlt = l1 - e1;
    if (!inBefund) box.append(el("div", { class: "spd-top" }, big(sg(dlt, 1), "spd-v", " km/h"), el("p", { text: `Early ${nf(e1, 1)} km/h, late ${nf(l1, 1)} km/h (${sp.spd.how}).` })));
    const host = el("div", { class: "chart2" }); box.append(host);
    requestAnimationFrame(() => {
      const ms = sp.months, w = W(host, 280), h = inBefund ? 260 : 200, m = { l: 40, r: 50, t: 18, b: 22 };
      const vals = ms.filter((x) => x.v != null).map((x) => x.v);
      const lo = Math.min(...vals) - 1, hi = Math.max(...vals) + 1;
      const xs = (i) => m.l + (w - m.l - m.r) * (i + 0.5) / ms.length, ys = (v) => m.t + (h - m.t - m.b) * (1 - (v - lo) / (hi - lo));
      const s = sv("svg", { viewBox: `0 0 ${w} ${h}`, class: "osvg", role: "img", "aria-label": "Speed at the same heart rate per month" });
      gridY(s, w, m, lo, hi, ys, 4, (v) => nf(v, 0));
      s.append(sv("text", { x: m.l - 34, y: m.t - 6, class: "tick", text: "km/h · faster ↑" }));
      const pts = ms.map((x, i) => x.v != null ? [xs(i), ys(x.v), x] : null).filter(Boolean);
      // regression line
      if (pts.length >= 2) { const n = pts.length, mx = K.mean(pts.map((p) => p[0])), my = K.mean(pts.map((p) => p[1])); let a = 0, b = 0; for (const p of pts) { a += (p[0] - mx) * (p[1] - my); b += (p[0] - mx) * (p[0] - mx); } const k = b ? a / b : 0; s.append(sv("line", { x1: pts[0][0], y1: my + k * (pts[0][0] - mx), x2: pts[n - 1][0], y2: my + k * (pts[n - 1][0] - mx), stroke: COL.ink3, "stroke-dasharray": "5 4", "stroke-width": 1.2 })); }
      const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join("");
      s.append(areaGrad(s, "spg")); s.append(sv("path", { d: d + `L${pts[pts.length - 1][0]},${h - m.b}L${pts[0][0]},${h - m.b}Z`, fill: "url(#spg)" }));
      s.append(sv("path", { d, class: "ln draw", stroke: COL.u, pathLength: 1 }));
      pts.forEach((p, i) => s.append(sv("circle", { cx: p[0], cy: p[1], r: 5, fill: i === pts.length - 1 ? COL.u : "#fff", stroke: COL.u, "stroke-width": 2 })));
      const L = pts[pts.length - 1]; s.append(sv("text", { x: L[0] + 9, y: L[1] + 4, class: "lbl acc", text: nf(L[2].v, 1) }));
      ms.forEach((x, i) => { if (ms.length <= 7 || i % 2 === 0 || i === ms.length - 1) s.append(sv("text", { x: xs(i), y: h - 6, class: "tick", "text-anchor": "middle", text: MON[+x.m.slice(5, 7) - 1] })); });
      hover(s, (e) => { const r = s.getBoundingClientRect(); const i = Math.floor(((e.clientX - r.left) / r.width * w - m.l) / ((w - m.l - m.r) / ms.length)); const x = ms[i]; return x ? [MONL[+x.m.slice(5, 7) - 1] + " " + x.m.slice(0, 4), [{ v: x.v != null ? nf(x.v, 1) + " km/h" : "too few rides", n: x.n + " rides in the band", c: COL.u }]] : null; });
      host.append(s, srTable("Speed at the same heart rate", ["Month", "km/h", "Rides"], ms.map((x) => [x.m, x.v == null ? "–" : nf(x.v, 1), x.n])));
      if (!inBefund) box.append(el("p", { class: "star", text: `* Left out: ${sp.dropped} rides (intervals, tests, over 8 m climbing per km or speed more than 25 % off the median). Empty months have fewer than three rides in the band.` }));
      settle(box.closest(".card"));
    });
  }

  // ------------------------------------------------------------ 5 volume
  function renderWeeks() {
    const box = clear($("weekcard"));
    { const full = D.weeks.filter((x) => !x.current).slice(-4); if ($("bw-mv-vol") && full.length) $("bw-mv-vol").textContent = "Ø " + hh(full.reduce((t, x) => t + x.h, 0) / full.length) + " / week"; }
    const n = RANGE === 90 ? 13 : RANGE === 180 ? 26 : 53, wk = D.weeks.slice(-n);
    box.append(cardHead("Weekly volume", `${rangeLabel()} · weekly target ${hh(D.target.h)} (${D.target.src === "Plan" ? "from the plan" : "from the last four weeks"})`));
    const host = el("div", { class: "chart2" }); box.append(host);
    requestAnimationFrame(() => {
      const w = W(host, 300), h = window.innerWidth > 1180 ? 400 : 220, m = { l: 34, r: 12, t: 24, b: 22 };
      const max = Math.max(D.target.h, ...wk.map((x) => Math.max(x.h, x.avg4 || 0))) * 1.15 || 1;
      const ys = (v) => m.t + (h - m.t - m.b) * (1 - v / max);
      const s = sv("svg", { viewBox: `0 0 ${w} ${h}`, class: "osvg", role: "img", "aria-label": "Hours per week" });
      gridY(s, w, m, 0, max, ys, 4, (v) => nf(v) + " h");
      const bw = (w - m.l - m.r) / wk.length, barW = Math.min(24, bw * 0.66);
      wk.forEach((x, i) => {
        const bx = m.l + bw * i + (bw - barW) / 2, by = ys(x.h);
        const isJump = D.jump && D.jump.mon === x.mon;
        s.append(barPath(bx, by, barW, ys(0) - by, x.current ? COL.us : isJump ? COL.u : COL.neu, x.current ? { stroke: COL.u, dash: true } : null, i));
        if (isJump) s.append(sv("text", { x: bx + barW / 2, y: by - 6, class: "lbl acc", "text-anchor": "middle", text: "+" + D.jump.pct + " %" }));
        const first = K.add(x.mon, 6).slice(0, 7) !== x.mon.slice(0, 7) || x.mon.slice(8, 10) === "01";
        if (first && (wk.length < 30 || +K.add(x.mon, 6).slice(5, 7) % 2 === 1)) s.append(sv("text", { x: bx + barW / 2, y: h - 6, class: "tick", "text-anchor": "middle", text: MON[+K.add(x.mon, 6).slice(5, 7) - 1] }));
      });
      const avg = wk.map((x, i) => x.avg4 != null ? [m.l + bw * i + bw / 2, ys(x.avg4)] : null).filter(Boolean);
      if (avg.length > 1) s.append(sv("path", { d: avg.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join(""), class: "ln", stroke: COL.ink, "stroke-width": 1.6 }));
      s.append(sv("line", { x1: m.l, x2: w - m.r, y1: ys(D.target.h), y2: ys(D.target.h), stroke: COL.u, "stroke-width": 1, "stroke-dasharray": "2 3" }));
      s.append(sv("text", { x: m.l + 4, y: ys(D.target.h) - 6, class: "lbl acc", text: "Weekly goal " + hh(D.target.h) }));
      hover(s, (e) => { const r = s.getBoundingClientRect(); const i = Math.floor(((e.clientX - r.left) / r.width * w - m.l) / bw); const x = wk[i]; return x ? ["Week of " + dS(x.mon) + (x.current ? " · in progress" : ""), [{ v: hh(x.h), n: "Bike", c: x.current ? COL.u : COL.neu }, { v: nf(x.km) + " km", n: x.rides + " rides" }, { v: x.avg4 != null ? hh(x.avg4) : "–", n: "4-week average", c: COL.ink }]] : null; });
      host.append(s, srTable("Weekly volume", ["Week of", "Hours", "km", "Rides"], wk.map((x) => [x.mon, nf(x.h, 1), nf(x.km), x.rides])));
      box.append(el("div", { class: "legend2" }, el("span", null, el("i", { class: "k n" }), "Week"), el("span", null, el("i", { class: "k blk" }), "4-week average"), el("span", null, el("i", { class: "k dash" }), "current week")));
      settle(box);
    });
  }

  // ------------------------------------------------------------ 6 intensity and habits

  // ------------------------------------------------------------ 7 records
  function renderRecords() {
    const box = clear($("reccard"));
    box.append(cardHead("Records", "always 12 months · new = last 21 days"));
    const g = el("div", { class: "rec-grid" });
    for (const r of D.rec.slice(0, 8)) {
      const isNew = r.day && K.diff(r.day, D.T) <= 21;
      const val = r.time ? r.time : r.unit === "km" ? nf(r.v, r.d || 0) : nf(r.v);
      g.append(el("div", { class: "rec" }, isNew ? chip("New", "acc new") : null, el("span", { text: r.k }), big(val, "rec-v", r.time ? "" : " " + r.unit),
        el("small", { text: (r.sub ? nf(r.sub, 2) + " W/kg · " : "") + (r.week ? "Week of " : "") + (r.day ? dY(r.day) : "") })));
    }
    box.append(g);
    const top = D.rec.find((r) => /20/.test(r.k) && r.unit === "W") || D.rec[0];
    if ($("bw-mv-rec") && top) $("bw-mv-rec").textContent = top.k + " · " + (top.time ? top.time : nf(top.v, top.d || 0) + " " + top.unit);
  }
  let numTimer = 0;

  // ------------------------------------------------------------ 8 plan and coach
  function renderPlan() {
    const box = clear($("plancard")), R = J.repair;
    const why = el("div", { class: "pw-why" }, el("div", { class: "pw-wh" }, orb(), el("b", { text: R.head })), el("p", { text: R.why }),
      R.none ? null : el("p", { class: "pw-fix" }, el("span", { class: "pw-old", text: R.old }), document.createTextNode(" → "), el("b", { class: "pw-new", text: R.neu })),
      el("div", { class: "bf-nums sm" }, ...R.nums.map((n) => el("div", null, big(n[0], "bf-n"), el("span", { text: n[1] })))));
    box.append(why);
  }
  let qaSel = 0, typing = 0;
  function renderAsk() {
    const box = clear($("askcard"));
    box.append(el("div", { class: "ask-h" }, el("span", { class: "orb-sq" }, orb()), el("div", null, el("h3", { text: "Ask " + MODEL }), el("p", { text: "prepared from your data · works offline" }))));
    const qs = el("div", { class: "ask-q" });
    J.qa.forEach((q, i) => qs.append(el("button", { type: "button", class: i === qaSel ? "on" : null, text: q.q, on: { click: () => { qaSel = i; renderAsk(); answer(true); } } })));
    box.append(qs);
    const ans = el("div", { class: "ask-a", id: "ask-a", "aria-live": "polite" }); box.append(ans);
    const inp = el("input", { type: "text", placeholder: "Your own question…", "aria-label": "Your own question" });
    const note = el("p", { class: "ask-note muted small" });
    const send = el("button", { type: "button", class: "ask-send", "aria-label": "Copy question" }, icon("send"));
    const go = async () => { const q = inp.value.trim(); if (!q) return; try { await navigator.clipboard.writeText(q); note.textContent = "Copied. Ask the question in the chat with Claude, this page calculates offline."; } catch (e) { note.textContent = "Ask the question in the chat with Claude, this page calculates offline."; } };
    send.addEventListener("click", go); inp.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    box.append(el("div", { class: "ask-in" }, inp, send), note);
    answer(false);
  }
  function answer(animate) {
    const box = $("ask-a"); if (!box) return;
    const q = J.qa[qaSel]; clear(box);
    box.append(el("h4", { text: q.h }));
    const ps = q.p.map(() => el("p")); ps.forEach((p) => box.append(p));
    box.append(el("div", { class: "bf-nums sm" }, ...q.n.map((n) => el("div", null, big(n[0], "bf-n"), el("span", { text: n[1] })))));
    clearInterval(typing);
    if (!animate || !animOK()) { q.p.forEach((t, i) => (ps[i].textContent = t)); return; }
    const words = q.p.map((t) => t.split(" ")); let pi = 0, wi = 0;
    const cur = el("i", { class: "cursor" });
    typing = setInterval(() => {
      if (pi >= words.length) { clearInterval(typing); cur.remove(); return; }
      ps[pi].textContent = words[pi].slice(0, ++wi).join(" "); ps[pi].append(cur);
      if (wi >= words[pi].length) { pi++; wi = 0; }
    }, 28);
  }

  // ------------------------------------------------------------ 9 material and data
  const SPORT_ORDER = ["Bike", "Strength", "Run", "Trail", "Hike", "Swim", "Other"];

  // ------------------------------------------------------------ chrome: nav, header, island, palette, share
  const SECS = [["s-today", "Overview", "home"], ["s-insights", "Insights", "spark"], ["s-form", "Form", "wave"], ["s-recovery", "Recovery", "heart"],
    ["s-bike", "Bike", "bike"], ["s-plan", "Plan", "cal"], ["s-gym", "Gym", "dumbbell"]];
  const isMobile = () => window.matchMedia("(max-width: 1023px)").matches;
  function buildNav() {
    const nav = clear($("nav"));
    for (const [id, name, ic] of SECS) {
      const a = el("a", { href: "#" + id, "data-sec": id }, icon(ic), el("span", { text: name }));
      a.addEventListener("click", (e) => { e.preventDefault(); jump(id); });
      nav.append(a);
    }
  }
  function setupSpy() {
    let tick = 0;
    const secs = [...document.querySelectorAll("section.sec")];
    // the section under the header line; at the very end of the page, the last one that is visible
    const spy = () => {
      tick = 0;
      const shown = secs.filter((s) => s.offsetParent !== null); if (!shown.length) return;
      const end = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4 && window.scrollY > 0;
      const line = end ? window.innerHeight : window.innerHeight * 0.4;
      let best = shown[0].id; for (const s of shown) if (s.getBoundingClientRect().top <= line) best = s.id;
      document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("on", a.dataset.sec === best));
      const sec = $(best); if (sec) { const tab = isMobile() && document.querySelector("#tabs button.on span"); window.FX.swapText($("bar-title"), tab ? tab.textContent : sec.dataset.title || ""); }
    };
    window.addEventListener("scroll", () => { if (!tick) tick = requestAnimationFrame(spy); }, { passive: true });
    spy();
  }
  let islandDone = false;
  function island() {
    const b = $("island"); if (!J) return;
    $("isl-s").textContent = J.ins.length + " Insights";
    $("isl-b").textContent = J.befund.head.join(" ");
    if (islandDone) return; islandDone = true;
    if (reduce.matches) return;
    setTimeout(() => { b.classList.add("open"); setTimeout(() => b.classList.remove("open"), 5200); }, 1500);
  }
  function palItems() {
    const items = [];
    for (const [id, name, ic] of SECS) items.push({ g: "Jump to", t: name, ic, run: () => jump(id) });
    items.push({ g: "Actions", t: "Share card", ic: "share", run: openShare });
    items.push({ g: "Actions", t: "Open analysis", ic: "spark", run: () => $("coach-w").click() });
    items.push({ g: "Actions", t: "Next test", ic: "flag", run: () => jump("s-bike") });
    items.push({ g: "Actions", t: "Morning check-in", ic: "sun", run: () => C.openCheckin && C.openCheckin() });
    for (const [v, l] of [[90, "3 months"], [180, "6 months"], [365, "12 months"]]) items.push({ g: "Actions", t: "Range " + l, ic: "cal", run: () => setRange(v) });
    if (J) J.ins.forEach((x) => items.push({ g: "Insights", t: x.t, ic: x.ic, run: () => jump(x.go) }));
    return items;
  }
  let palSel = 0, palList = [];
  function openPalette() {
    $("palette").classList.remove("hidden"); $("pal-scrim").classList.remove("hidden");
    $("pal-q").value = ""; palSel = 0; drawPal(); setTimeout(() => $("pal-q").focus(), 10);
  }
  function closePalette() { $("palette").classList.add("hidden"); $("pal-scrim").classList.add("hidden"); }
  function drawPal() {
    const q = $("pal-q").value.trim().toLowerCase();
    palList = palItems().filter((x) => !q || x.t.toLowerCase().includes(q) || x.g.toLowerCase().includes(q));
    palSel = Math.max(0, Math.min(palSel, palList.length - 1));
    const box = clear($("pal-list")); let g = "";
    palList.forEach((x, i) => {
      if (x.g !== g) { g = x.g; box.append(el("div", { class: "pal-g", text: g })); }
      box.append(el("button", { type: "button", role: "option", class: "pal-i" + (i === palSel ? " on" : ""), "aria-selected": i === palSel ? "true" : "false", on: { click: () => { closePalette(); x.run(); }, mousemove: () => { if (palSel !== i) { palSel = i; drawPal(); } } } }, icon(x.ic), el("span", { text: x.t })));
    });
    if (!palList.length) box.append(el("p", { class: "muted small pal-none", text: "Nothing found." }));
  }
  function openShare() {
    const box = clear($("sharecard"));
    const top = el("div", { class: "sh-top" }, el("span", { class: "sh-name", text: NAME }), el("span", { class: "sh-k", text: "My year on the bike" }), el("div", { class: "sh-km" }, ...bigParts(nf(D.year.km)), el("small", { text: " km" })), el("div", { class: "sh-sky", id: "sh-sky" }));
    const b = J.befund;
    const bot = el("div", { class: "sh-bot" }, el("h3", null, b.head[0] + " ", el("span", { class: "acc-t", text: b.head[1] })),
      el("div", { class: "bf-nums sm" }, ...b.nums.map((n) => el("div", null, big(n[0], "bf-n"), el("span", { text: n[1] })))),
      el("div", { class: "sh-foot" }, el("span", { text: "Training OS · " + MODEL }), el("span", { text: "Coach" })));
    box.append(top, bot);
    $("share").classList.remove("hidden");
    const keep = yearMode; drawSkyline($("sh-sky"), false); yearMode = keep;
  }
  function setRange(v) {
    RANGE = v;
    const y = window.scrollY;
    D = K.compute(ctxFor(), RANGE);
    renderFitness(); renderWeeks();
    if (C.setRange) C.setRange(v);
    window.scrollTo(0, y);
  }
  function ctxFor() { return { S: C.S, today: C.today(), planned: C.planned, targetFtp: C.targetFtp }; }

  // ------------------------------------------------------------ main
  let wired = false;
  function wire() {
    if (wired) return; wired = true;
    buildNav(); setupReveal(); setupSpy();
    $("search-btn").addEventListener("click", openPalette); $("search-m").addEventListener("click", openPalette);
    $("pal-scrim").addEventListener("click", closePalette);
    $("pal-q").addEventListener("input", () => { palSel = 0; drawPal(); });
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("palette").classList.contains("hidden") ? openPalette() : closePalette(); return; }
      if ($("palette").classList.contains("hidden")) { if (e.key === "Escape") $("share").classList.add("hidden"); return; }
      if (e.key === "Escape") closePalette();
      else if (e.key === "ArrowDown") { e.preventDefault(); palSel = Math.min(palList.length - 1, palSel + 1); drawPal(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); palSel = Math.max(0, palSel - 1); drawPal(); }
      else if (e.key === "Enter") { const x = palList[palSel]; if (x) { closePalette(); x.run(); } }
    });
    $("share-btn").addEventListener("click", () => { if (D) openShare(); });
    $("share").addEventListener("click", () => $("share").classList.add("hidden"));
    $("island").addEventListener("click", () => { const b = $("island"); if (!b.classList.contains("open") && !isMobile()) { b.classList.add("open"); setTimeout(() => b.classList.remove("open"), 5200); } else { b.classList.remove("open"); $("coach-w").click(); } });
    let rz = 0; window.addEventListener("resize", () => { knobs(); clearTimeout(rz); rz = setTimeout(() => { if (D) { drawAllCharts(); } }, 220); });
    // press feedback on pointer down, not on release
    document.addEventListener("pointerdown", (e) => { const b = e.target.closest("button, .ins-card, a"); if (b) { b.classList.add("press"); const up = () => { b.classList.remove("press"); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); }; window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up); } });
  }
  function drawAllCharts() { renderYear(); renderFitness(); renderWeeks(); renderBefund(); }

  function render(ctx) {
    C = ctx;
    wire();
    try {
      D = K.compute(ctxFor(), RANGE);
      J = judge();
    } catch (e) { console.error("Training OS", e); return; }
    const parts = [renderInsightList, renderYear, renderFormCard, renderFitness, renderRaceDay, renderWeeks, renderRecords, coachWidget, sums];
    for (const f of parts) { try { f(); } catch (e) { console.error("Training OS", f.name, e); } }
    $("src-n").textContent = D.y.length + " sessions · " + nf(D.year.km) + " km";
    $("me-sub").textContent = "FTP estimate " + (D.testInfo ? D.testInfo.way.pred : C.ftp()) + " W";
    $("bar-date").textContent = dL(D.T);
    $("foot-date").textContent = dY(D.T);
    island();
    requestAnimationFrame(() => { knobs(); watch(); });
  }

  /** the one analysis widget on the overview: a headline, opens the full analysis */
  /** two or three sentences per area; the first sentence of a card carries the weight */
  function renderInsightList() {
    const box = clear($("ins-list"));
    const group = (title, ic, rows, go) => {
      const card = el("div", { class: "card span-4 il" }, el("div", { class: "il-h" }, icon(ic), el("h3", { text: title })));
      if (!rows.length) card.append(el("p", { class: "muted", text: "Not enough data yet." }));
      for (const r of rows) {
        const b = el("button", { type: "button", class: "il-r" + (r.warn ? " warn" : "") }, el("b", { text: r.t }), el("span", { text: r.s }));
        b.addEventListener("click", () => jump(r.go || go)); card.append(b);
      }
      return card;
    };
    box.append(group("Recovery", "heart", C.bodyInsights(), "s-recovery"), group("Bike", "bike", rideInsights(), "s-bike"), group("Gym", "dumbbell", C.gymInsights(), "s-gym"));
  }
  function rideInsights() {
    const out = [], I = D.intensity, full = D.weeks.filter((x) => !x.current), avg = (l) => l.length ? l.reduce((t, x) => t + x.h, 0) / l.length : 0;
    if (D.testInfo && D.test && D.test.inDays <= 14) out.push({ t: `Ramp test ${D.test.inDays === 0 ? "today" : D.test.inDays === 1 ? "tomorrow" : "in " + D.test.inDays + " days"}`, s: `Your chance of ${D.testInfo.target} W is ${D.testInfo.chance} %.` });
    if (I.easyN >= 4 && I.easyHigh.length / I.easyN >= 0.4) out.push({ t: "Easy rides are too hard", s: `${I.easyHigh.length} of ${I.easyN} were above ${D.bounds[1]} bpm. Ride them slower and you will have more power on hard days.`, warn: true });
    const now = avg(full.slice(-4)), was = avg(full.slice(-8, -4));
    if (now && was) { const d = Math.round(100 * (now / was - 1));
      out.push(Math.abs(d) < 10 ? { t: "Your volume is steady", s: `On average ${hh(now, 1)} a week over the last 4 weeks.` } : { t: d > 0 ? `${d} % more time on the bike` : `${-d} % less time on the bike`, s: `Lately ${hh(now, 1)} a week, in the 4 weeks before ${hh(was, 1)}.`, warn: d <= -30 }); }
    const b = D.best(1200, D.curves.c84);
    if (b && b.day && K.diff(b.day, D.T) <= 21) out.push({ t: `20 minutes at ${b.w} W`, s: `Your best of the last 12 weeks, ridden on ${dS(b.day)}` });
    out.push({ t: `${D.hits6} of 6 weeks with 3 rides`, s: "Regular riding brings you more than single hard days." });
    return out.slice(0, 2);
  }
  function sums() {
    const put = (k, t) => { const n = document.querySelector(`[data-sum="${k}"]`); if (n) n.textContent = t; };
    put("form", formWord(D.now.form));
    const r = (C.S.wellness[C.today()] || {}).readiness; put("recovery", r == null ? "" : r < 45 ? "low" : r < 70 ? "normal" : "good");
  }
  function coachWidget() {
    $("cw-k").textContent = "Analysis of your data";
    window.FX.decode($("cw-h"), J.befund.head.join(" "));
  }
  function renderCoach() {
    if (!D) return;
    for (const f of [renderBefund, renderPlan, renderAsk]) { try { f(); } catch (e) { console.error("Training OS", f.name, e); } }
  }
  /** key number on each closed category */

  /** a Bike sheet opened: draw its chart now that it has a width */
  function drawBike(k) { if (!D) return; try { if (k === "year") renderYear(); else if (k === "vol") renderWeeks(); } catch (e) { console.error("Training OS", e); } }
  window.OS = { render, renderCoach, knobs, jump, isMobile, nf, placeKnob, segc, drawBike };
})();
