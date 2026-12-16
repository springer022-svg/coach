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
    empty: "rgba(255,255,255,.06)", lime: "#D8FF4F", warn: "#FF9F5A", warnBg: "rgba(255,140,60,.16)", neu: "#4A4A52", ink: "#F5F5F7", ink2: "#C4C4CC", ink3: "#93939C",
    grid: "rgba(255,255,255,.08)", red: "#FF453A"
  };
  /** 0–1 to a colour from red (0) over yellow to green (1), for every 0–100 score on the page */
  function RG(p) { p = Math.max(0, Math.min(1, +p || 0)); return "hsl(" + Math.round(p * 125) + ", 78%, " + Math.round(64 - 16 * Math.sin(p * Math.PI)) + "%)"; }
  window.RG = RG;
  let C = null, D = null, J = null, RANGE = +(localStorage.getItem("os.range") || 365);
  if (![90, 180, 365].includes(RANGE)) RANGE = 365;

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
  /** German number: comma decimals, narrow space for thousands, real minus sign */
  function nf(x, d) {
    if (x == null || !isFinite(x)) return "–";
    d = d || 0;
    const neg = x < 0; let s = Math.abs(x).toFixed(d);
    if (+s === 0) return (0).toFixed(d).replace(".", ",");
    let [i, f] = s.split(".");
    if (i.length > 4 || (i.length === 4 && d === 0 && Math.abs(x) >= 10000)) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, THIN);
    else if (i.length >= 4) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, THIN);
    return (neg ? MINUS : "") + i + (f ? "," + f : "");
  }
  const sg = (x, d) => (x == null || !isFinite(x)) ? "–" : (Math.round(x * Math.pow(10, d || 0)) > 0 ? "+" : "") + nf(x, d);
  const MON = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
  const MONL = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
  const WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
  const WDL = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
  const dS = (s) => s ? (+s.slice(8, 10)) + ". " + MON[+s.slice(5, 7) - 1] + "." : "–";
  const dL = (s) => WDL[K.wdOf(s)] + ", " + (+s.slice(8, 10)) + ". " + MONL[+s.slice(5, 7) - 1];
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
      let frac = "fast nichts";
      if (ratio >= 0.12) { let bestN = 2; for (let n = 2; n <= 6; n++) if (Math.abs(1 / n - ratio) < Math.abs(1 / bestN - ratio)) bestN = n; frac = ["", "", "die Hälfte", "ein Drittel", "ein Viertel", "ein Fünftel", "ein Sechstel"][bestN]; }
      let startW = null; for (let i = done.length - 1; i >= 0; i--) if (done[i].h >= bAvg * 0.5) { startW = done[i + 1] || null; break; }
      const m = startW ? MONL[+startW.mon.slice(5, 7) - 1] : MONL[+recent[0].mon.slice(5, 7) - 1];
      const pct = Math.round((rAvg / bAvg - 1) * 100);
      cands.push({ key: "crash", score: 60 + (0.5 - ratio) * 80, target: "s-umfang",
        head: frac === "fast nichts" ? ["Seit " + m + " fährst du", "fast nichts"] : ["Seit " + m + " nur noch", frac], sentence: `In den letzten sechs Wochen warst du im Schnitt ${hh(rAvg)} pro Woche auf dem Rad, in den zwölf Wochen davor ${hh(bAvg)}.`,
        nums: [[hh(rAvg), "Schnitt jetzt"], [hh(bAvg), "Schnitt davor"], [nf(pct) + " %", "Veränderung"]],
        how: [`Wochen von Montag bis Sonntag, nur Fahrten, Bewegungszeit.`, `Jetzt: Mittel der letzten 6 abgeschlossenen Wochen = ${nf(rAvg, 1)} h.`, `Davor: Mittel der 12 Wochen davor = ${nf(bAvg, 1)} h, Verhältnis ${nf(rAvg / bAvg, 2)}.`],
        chart: "weeks", ref: bAvg });
    }
    // 2. load rising faster than the base
    if (d.acwr != null && d.acwr > 1.5 && d.acute >= 80) {
      cands.push({ key: "acwr", score: 55 + Math.min(30, (d.acwr - 1.5) * 20), target: "s-form",
        head: ["Die Belastung wächst schneller als", "die Basis"], sentence: `Die letzten 7 Tage brachten ${nf(d.acute)} Punkte, die vier Wochen davor im Schnitt ${nf(d.chronic)} pro Woche.`,
        nums: [[nf(d.acute), "Punkte in 7 Tagen"], [nf(d.chronic), "Wochenschnitt davor"], [nf(d.acwr, 2), "akut zu chronisch"]],
        how: ["Belastung je Einheit: Stunden × ((Puls − Ruhepuls) / (Schwellenpuls − Ruhepuls))² × 100.", `Akut: Summe der letzten 7 Tage = ${nf(d.acute)}.`, `Chronisch: 28 Tage davor / 4 = ${nf(d.chronic)}, Verhältnis ${nf(d.acwr, 2)}.`],
        chart: "acwr" });
    }
    // 3. easy rides too hard
    const I = d.intensity;
    if (I.easyN >= 5 && I.easyHigh.length / I.easyN >= 0.4) {
      const sh = I.easyHigh.length / I.easyN;
      cands.push({ key: "easy", score: 40 + sh * 40, target: "s-intens",
        head: ["Deine lockeren Fahrten sind", "zu hart"], sentence: `${I.easyHigh.length} von ${I.easyN} lockeren Fahrten der letzten zwölf Wochen lagen im Schnitt in Zone 3 oder höher, ab ${d.bounds[1]} Puls.`,
        nums: [[I.easyHigh.length + " von " + I.easyN, "in Zone 3+"], [nf(I.easyMedHr) + " bpm", "Median-Puls locker"], [nf(d.bounds[1]) + " bpm", "Grenze Zone 3"]],
        how: ["Locker: Fahrt ab 20 min, Name klingt nicht nach Intervallen, Test oder Rennen.", `Zone 3 beginnt bei 90 % des Schwellenpulses ${d.lthr} = ${d.bounds[1]} Puls.`, "Gezählt wird der Durchschnittspuls der ganzen Fahrt."],
        chart: "easy" });
    }
    // 4. a jump week
    if (d.jump && K.diff(d.jump.mon, d.T) <= 21) {
      cands.push({ key: "jump", score: 50, target: "s-umfang",
        head: ["Die Woche ab " + dS(d.jump.mon) + " war ein", "großer Sprung"], sentence: `Mit ${hh(d.jump.h)} lag sie ${d.jump.pct} % über dem Schnitt der vier Wochen davor (${hh(d.jump.avg)}).`,
        nums: [[hh(d.jump.h), "Sprungwoche"], [hh(d.jump.avg), "4-Wochen-Schnitt"], ["+" + d.jump.pct + " %", "Sprung"]],
        how: ["Sprung: Woche ab 3 h, mehr als 30 % über dem Schnitt der vier Wochen davor.", "Nur die jüngste Sprungwoche zählt.", "Gezählt werden Stunden auf dem Rad."], chart: "weeks", ref: d.jump.avg });
    }
    // 5. real progress at the same heart rate
    const sp = d.speedHr.spd;
    if (sp && sp.late - sp.early >= 1) {
      cands.push({ key: "prog", score: 45, target: "s-leistung",
        head: ["Bei gleichem Puls bist du", "spürbar schneller"], sentence: `Im Band ${d.speedHr.band.lo}–${d.speedHr.band.hi} Puls fährst du ${nf(sp.late, 1)} km/h statt ${nf(sp.early, 1)} km/h.`,
        nums: [[nf(sp.early, 1) + " km/h", "früher"], [nf(sp.late, 1) + " km/h", "jetzt"], [sg(+nf(sp.late, 1).replace(",", ".") - +nf(sp.early, 1).replace(",", "."), 1) + " km/h", "Veränderung"]],
        how: ["Nur gleichmäßige Fahrten draußen, 15 bis 120 km, ohne Intervalle.", "Das Pulsband mit den meisten Fahrten, 6 Schläge breit.", sp.how + "."], chart: "speed" });
    }
    if (!cands.length) cands.push({ key: "clean", score: 1, target: "s-form",
      head: ["Dein Training ist", "sauber verteilt"], sentence: "Kein Einbruch, kein Sprung, die lockeren Fahrten bleiben locker und die Belastung wächst im normalen Rahmen.",
      nums: [[nf(d.acwr, 2), "akut zu chronisch"], [d.hits6 + " von 6", "Wochen mit 3 Fahrten"], [nf(d.intensity.easyPct) + " %", "locker"]],
      how: ["Geprüft: Einbruch, Sprung, zu hartes Lockeres, Belastung, Fortschritt.", "Keine Regel hat angeschlagen.", "Grundlage: die letzten zwölf Wochen."], chart: "form" });
    cands.sort((a, b) => b.score - a.score);
    out.befund = cands[0];
    out.rAvg = rAvg; out.bAvg = bAvg;

    // six insights, one from each corner
    const ins = [];
    const b20 = d.best(1200, d.curves.c84) || d.best(1200);
    if (b20) ins.push({ c: "Fortschritt", ic: "bolt", t: "20 Minuten mit " + b20.w + " W", s: `${b20.day ? "Am " + dS(b20.day) + " " : ""}hast du 20 Minuten im Schnitt ${b20.w} W gehalten, das sind ${nf(b20.wkg, 2)} W/kg.`, v: nf(b20.wkg, 2), vu: "W/kg", ev: "beste 20 min der letzten " + (d.curves.c84 ? "12 Wochen" : "12 Monate"), proof: b20.day && K.diff(b20.day, d.T) <= 90 && d.powerRides84 >= 2, go: "s-leistung" });
    if (d.acwr != null) { const w = acwrWord(d.acwr); ins.push({ c: "Risiko", ic: "gauge", t: "Belastung " + w, s: `Die letzten 7 Tage brachten ${nf(d.acute)} Punkte gegen ${nf(d.chronic)} im Wochenschnitt davor.`, v: nf(d.acwr, 2), vu: "", ev: "akut zu chronisch · Rampe " + sg(d.ramp, 1), proof: d.chronic >= 30, risk: d.acwr > 1.3, go: "s-form" }); }
    if (d.testInfo && d.test) ins.push({ c: "Test", ic: "flag", t: "Ramp-Test in " + d.test.inDays + (d.test.inDays === 1 ? " Tag" : " Tagen"), s: `Die Chance auf ${d.testInfo.target} W liegt bei ${d.testInfo.chance} %, geschätzt aus deiner besten Minute (${d.testInfo.way.basis.w} W).`, v: nf(d.testInfo.chance), vu: "%", ev: dL(d.test.d) + " · ± " + d.testInfo.way.sd + " W", proof: d.powerRides84 >= 3, go: "s-leistung" });
    ins.push({ c: "Konstanz", ic: "repeat", t: d.hits6 + " von 6 Wochen mit 3 Fahrten", s: `Aktuelle Serie ${d.streak} ${d.streak === 1 ? "Woche" : "Wochen"}, die längste in zwölf Monaten waren ${d.longest}.`, v: d.hits6 + "/6", vu: "", ev: d.activeDays + " aktive Tage in 12 Monaten", proof: true, go: "s-umfang" });
    const hb = d.habits;
    if (hb.top) ins.push({ c: "Gewohnheit", ic: "clock", t: "Meist " + WDL[hb.top.wd] + "s um " + hb.top.h + " Uhr", s: `${hb.top.n} deiner ${hb.n} Fahrten im gewählten Zeitraum starteten zu dieser Stunde, ${nf(hb.before9)} % vor 9 Uhr.`, v: pad(hb.top.h) + ":00", vu: "", ev: hb.n + " Fahrten · " + rangeLabel(), proof: hb.n >= 10, go: "s-intens" });
    const bk = bikeTotals();
    if (bk) ins.push({ c: "Material", ic: "bike", t: nf(bk.km) + " km auf dem Rad", s: `${nf(bk.rides)} Fahrten und ${nf(bk.h)} Stunden laut Strava, davon ${nf(d.year.outdoorKm)} km draußen in zwölf Monaten.`, v: nf(bk.km), vu: "km", ev: bk.src, proof: true, go: "s-material" });
    out.ins = ins.slice(0, 6);

    // greeting
    const chips = [];
    chips.push({ ic: "wave", t: "Form " + sg(d.now.form) });
    if (d.testInfo && d.test) chips.push({ ic: "flag", t: "Test in " + d.test.inDays + " T." });
    const n7 = d.acts.filter((a) => a.day > K.add(d.T, -7)).length;
    chips.push({ ic: "bike", t: n7 + (n7 === 1 ? " Einheit" : " Einheiten") + " in 7 Tagen" });
    let line;
    if (d.test && d.test.inDays <= 10) line = `Noch ${d.test.inDays} ${d.test.inDays === 1 ? "Tag" : "Tage"} bis zum Ramp-Test, deine Form steht bei ${sg(d.now.form)}.`;
    else line = `Deine Fitness liegt bei ${nf(d.now.ctl)}, die Form bei ${sg(d.now.form)}.`;
    if (out.befund.key === "crash") line += " Der Herbst war ruhig, jetzt baust du wieder auf.";
    out.greet = { line, chips };

    out.repair = repairGuide();
    out.qa = questions();
    return out;
  }
  function acwrWord(v) { return v < 0.8 ? "unter dem Gewohnten" : v <= 1.3 ? "im Zielkorridor" : v <= 1.5 ? "erhöht" : "deutlich erhöht"; }
  function formWord(f) { return f < -25 ? "sehr belastet" : f < -10 ? "im Aufbau" : f <= 5 ? "ausgeglichen" : f <= 15 ? "frisch" : "sehr frisch"; }
  function chanceWord(p) { return p < 20 ? "unwahrscheinlich" : p < 40 ? "eher nicht" : p < 60 ? "offen" : p < 80 ? "gut möglich" : "sehr wahrscheinlich"; }
  function rangeLabel() { return RANGE === 90 ? "letzte 3 Monate" : RANGE === 180 ? "letzte 6 Monate" : "letzte 12 Monate"; }
  function bikeTotals() {
    const S = C.S; let w = null;
    for (let i = 0; i < 30 && !w; i++) { const x = S.wellness[K.add(D.T, -i)]; if (x && x.BikeKm) w = x; }
    if (w) return { km: w.BikeKm, h: w.BikeHours || 0, rides: w.BikeRides || 0, src: "Strava, alle Fahrten mit dem Rad" };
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
      return { d: d.T, old: r.plan.title, neu: r.s.title, head: "Ich habe heute leichter gemacht",
        why: `Ich tausche die Einheit, weil deine Morgenwerte nicht passen: ${why || "Erholungssignal"}.`, keep: "Der Rest der Woche bleibt, wie er ist.",
        nums: [[sg(d.now.form), "Form"], [nf(d.acwr, 2), "akut zu chronisch"], [String((r.a.reasons || []).length), "Signale"]] };
    }
    // b) a hard non-key ride the day before a key session
    for (let i = 0; i < rows.length - 1; i++) {
      const a = rows[i], b = rows[i + 1];
      if (a.d < d.T || !a.s || !b.s) continue;
      if (a.s.hard && !key(a.s) && !/opener/i.test(a.s.title || "") && key(b.s)) {
        return { d: a.d, old: a.s.title, neu: "Locker 60 min Zone 2 (" + zoneW(56, 75) + ")", head: "Ich nehme den Druck vor " + WDL[K.wdOf(b.d)] + " raus",
          why: `Ich mache ${WDL[K.wdOf(a.d)]} leicht, damit die Schlüsseleinheit am ${WDL[K.wdOf(b.d)]} gelingt. Deine Form steht bei ${sg(d.now.form)}, die Belastung bei ${nf(d.acwr, 2)} gegen die Basis, und ${a.s.mins || 60} harte Minuten direkt davor kosten mehr, als sie bringen.`,
          keep: "Die Schlüsseleinheit selbst bleibt unverändert.", nums: [[sg(d.now.form), "Form"], [nf(d.acwr, 2), "akut zu chronisch"], [String(a.s.mins || 60) + " min", "harte Minuten"]] };
      }
    }
    // c) easy rides too hard: put a heart-rate cap on the next easy ride
    const I = d.intensity;
    if (I.easyN >= 5 && I.easyHigh.length / I.easyN >= 0.4) {
      const nxt = rows.find((x) => x.d >= d.T && x.s && /zone 2|z2|easy|locker|recovery|spin/i.test(x.s.title || "") && !x.did.length);
      if (nxt) return { d: nxt.d, old: nxt.s.title, neu: nxt.s.title + " · Puls unter " + d.bounds[0], head: "Ich setze dir eine Pulsgrenze",
        why: `Ich deckle die lockere Fahrt bei ${d.bounds[0]} Puls, weil ${I.easyHigh.length} von ${I.easyN} lockeren Fahrten über ${d.bounds[1]} lagen, im Median bei ${nf(I.easyMedHr)}.`,
        keep: "Dauer und Tag bleiben gleich.", nums: [[I.easyHigh.length + "/" + I.easyN, "zu hart"], [nf(I.easyMedHr), "Median-Puls"], [String(d.bounds[0]), "neue Grenze"]] };
    }
    // nothing to fix: say why the week fits
    const hardDays = rows.filter((x) => x.s && x.s.hard).map((x) => x.d);
    let b2b = 0; for (const x of hardDays) if (hardDays.includes(K.add(x, 1))) b2b++;
    const test = rows.find((x) => x.s && x.s.kind === "test");
    const before = test ? rows.find((x) => x.d === K.add(test.d, -1)) : null;
    const why = [];
    if (test && before && before.s && !before.s.hard) why.push(`Vor dem Test am ${WDL[K.wdOf(test.d)]} steht ein ruhiger Tag (${before.s.title}).`);
    why.push(b2b ? `${b2b}× folgen zwei harte Tage aufeinander, aber keiner davon vor einer Schlüsseleinheit.` : "Kein harter Tag folgt direkt auf einen anderen.");
    return { none: true, head: "Diese Woche passt", why: why.join(" "), keep: "Ich ändere nichts.", nums: [[String(hardDays.length), "harte Tage"], [String(b2b), "harte Tage am Stück"], [sg(d.now.form), "Form"]] };
  }
  function zoneW(a, b) { const f = C.ftp(); return Math.round(f * a / 100) + "–" + Math.round(f * b / 100) + " W"; }

  function questions() {
    const d = D, qs = [];
    if (d.testInfo && d.test) {
      const t = d.testInfo, w = t.way;
      qs.push({ q: "Schaffe ich " + t.target + " W?", h: t.chance >= 50 ? "Es ist knapp, aber drin" : "Eher noch nicht, aber nah dran",
        p: [`Ich schätze dein Ergebnis im Ramp-Test auf ${w.pred} W. Zwift nimmt 75 % deiner besten Minute im Test, und deine beste Minute der letzten Wochen liegt bei ${w.basis.w} W${w.basis.day ? " (" + dS(w.basis.day) + ")" : ""}.`,
          `Mit einer Tagesform-Streuung von ± ${w.sd} W liegt die Chance auf ${t.target} W bei ${t.chance} %. Ausgeruht, mit Ventilator und ohne harte Einheit am Vortag holst du das Maximum heraus.`],
        n: [[w.pred + " W", "Schätzung"], [t.target + " W", "Ziel"], [t.chance + " %", "Chance"]] });
    }
    const I = d.intensity;
    qs.push({ q: "Fahre ich locker genug?", h: I.easyN && I.easyHigh.length / I.easyN >= 0.4 ? "Nein, zu oft in Zone 3" : "Meistens ja",
      p: [`Von ${I.easyN} lockeren Fahrten der letzten zwölf Wochen lagen ${I.easyHigh.length} im Schnitt über ${d.bounds[1]} Puls, das ist Zone 3. Der Median deiner lockeren Fahrten liegt bei ${nf(I.easyMedHr)} Puls.`,
        `Für Zone 2 bleibst du unter ${d.bounds[0]} Puls oder in ${zoneW(56, 75)}. Auf der Rolle hilft die Wattvorgabe, draußen eher der Puls.`],
      n: [[I.easyHigh.length + "/" + I.easyN, "in Zone 3+"], [nf(I.easyMedHr), "Median-Puls"], ["< " + d.bounds[0], "Zone 2"]] });
    qs.push({ q: "Wie fit bin ich gerade?", h: "Fitness " + nf(d.now.ctl) + ", Form " + sg(d.now.form),
      p: [`Deine Fitness, der 42-Tage-Schnitt deiner Belastung, liegt bei ${nf(d.now.ctl)}. Vor sieben Tagen waren es ${nf(d.now.ctl - (d.ramp || 0))}, die Rampe beträgt ${sg(d.ramp, 1)}.`,
        `Die Ermüdung liegt bei ${nf(d.now.atl)}, die Form also bei ${sg(d.now.form)}: ${formWord(d.now.form)}. ${J && J.bAvg ? `Im Sommer bist du ${hh(J.bAvg)} pro Woche gefahren, daran kannst du anknüpfen.` : ""}`],
      n: [[nf(d.now.ctl), "Fitness"], [nf(d.now.atl), "Ermüdung"], [sg(d.now.form), "Form"]] });
    qs.push({ q: "Was hat mein Jahr gebracht?", h: nf(d.year.km) + " km in zwölf Monaten",
      p: [`In den letzten zwölf Monaten bist du ${nf(d.year.rides)}-mal gefahren, ${nf(d.year.h)} Stunden und ${nf(d.year.km)} km. Dein bester Monat war ${d.bestMonth ? MONL[+d.bestMonth.m.slice(5, 7) - 1] + " mit " + nf(d.bestMonth.km) + " km" : "–"}.`,
        `Dazu kamen ${nf(d.acts.filter((a) => a.sport === "Kraft" && a.day >= K.add(d.T, -364)).length)} Gym-Einheiten. Aktiv warst du an ${d.activeDays} Tagen, die längste Serie waren ${d.dayStreak} Tage am Stück.`],
      n: [[nf(d.year.km), "km"], [nf(d.year.h), "Stunden"], [String(d.activeDays), "aktive Tage"]] });
    return qs.slice(0, 4);
  }

  // ------------------------------------------------------------ 1 overview
  function renderGreet() {
    const box = clear($("greet"));
    const h = new Date().getHours();
    const hello = h < 11 ? "Guten Morgen" : h < 18 ? "Hallo" : "Guten Abend";
    box.append(el("div", { class: "g-tile" }, el("span", { class: "g-emo", text: "🚴", "aria-hidden": "true" }), el("i", { class: "lime ring" })));
    box.append(el("h2", { class: "g-hello" }, hello + ",", el("br"), NAME, el("span", { class: "g-dot", text: ".", "aria-hidden": "true" })));
    box.append(el("p", { class: "g-line", text: J.greet.line }));
    box.append(el("div", { class: "g-chips" }, ...J.greet.chips.map((c) => chip(c.t, "white", c.ic))));
  }

  let yearMode = localStorage.getItem("os.year") || "km";
  function renderYear() {
    const box = clear($("yearcard")), y = D.year;
    const top = el("div", { class: "yc-top" }, el("span", { class: "yc-k", text: "Immer die letzten 12 Monate" }));
    const seg = el("div", { class: "segc light", role: "radiogroup", "aria-label": "Skyline" }, el("i", { class: "knob" }),
      el("button", { type: "button", "data-v": "km", class: yearMode === "km" ? "on" : null, text: "Kilometer" }),
      el("button", { type: "button", "data-v": "load", class: yearMode === "load" ? "on" : null, text: "Belastung" }));
    segc(seg, (v) => { yearMode = v; localStorage.setItem("os.year", v); drawSkyline($("skyline"), true); });
    top.append(seg); box.append(top);
    const n = el("div", { class: "yc-num" }); countUp(n, y.km, (v) => nf(v)); n.append(el("small", { text: " km" }));
    box.append(n);
    box.append(el("div", { class: "yc-sub" },
      el("span", null, el("b", { text: nf(y.rides) }), " Fahrten"), el("span", null, el("b", { text: nf(y.h) }), " Stunden"),
      el("span", null, el("b", { text: y.elevKnown ? nf(y.elev) : "–" }), " Höhenmeter")));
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
    const s = sv("svg", { viewBox: `${minX} ${minY} ${maxX - minX} ${maxY - minY}`, class: "sky", role: "img", "aria-label": "Dein Jahr als 3D-Stadt" });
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
      return [dL(x.d), x.ride ? [{ v: nf(x.km, 1) + " km", n: "Rad", c: COL.u2 }, { v: nf(x.load) + " Pkt", n: "Belastung" }] : x.active ? [{ v: x.names.join(", "), n: "" }] : [{ v: "Ruhetag" }]];
    });
    host.append(s);
    host.append(srTable("Rad-Kilometer je Monat", ["Monat", "km"], Object.keys(D.months).sort().map((k) => [MONL[+k.slice(5, 7) - 1] + " " + k.slice(0, 4), nf(D.months[k], 1)])));
  }

  function renderFormCard() {
    const box = clear($("formcard")), f = D.now.form;
    box.append(el("div", { class: "sc-k" }, icon("wave"), el("span", { text: "Form heute" })));
    const v = el("div", { class: "sc-v" }); countUp(v, f, (x) => sg(x)); box.append(el("div", { class: "sc-row" }, v, el("span", { class: "sc-w", text: formWord(f) })));
    const scale = el("div", { class: "fscale" });
    const segs = [[-40, -25], [-25, -10], [-10, 5], [5, 15], [15, 30]];
    for (const [a, b] of segs) scale.append(el("i", { class: f >= a && f < b || (b === 30 && f >= 30) || (a === -40 && f < -40) ? "on" : null }));
    const pos = Math.max(0, Math.min(1, (f + 40) / 70));
    const dot = el("b", { class: "fdot" }); dot.style.left = (pos * 100) + "%"; scale.append(dot);
    box.append(scale, el("div", { class: "fscale-l" }, el("span", { text: "belastet" }), el("span", { text: "frisch" })));
    box.append(el("div", { class: "sc-foot" }, el("span", null, "Fitness ", el("b", { text: nf(D.now.ctl) })), el("span", null, "Ermüdung ", el("b", { text: nf(D.now.atl) }))));
  }
  function renderTestCard() {
    const box = clear($("testcard"));
    if (!D.test || !D.testInfo) { box.append(el("div", { class: "sc-k" }, icon("flag"), el("span", { text: "Nächster Test" })), el("p", { class: "muted small", text: "Kein Test im Plan der nächsten Wochen." })); return; }
    const t = D.testInfo;
    box.append(el("div", { class: "sc-k" }, icon("flag"), el("span", { text: "Ramp-Test · " + dS(D.test.d) })));
    const v = el("div", { class: "sc-v" }); countUp(v, D.test.inDays, (x) => nf(x));
    box.append(el("div", { class: "sc-row" }, v, el("span", { class: "sc-w", text: D.test.inDays === 1 ? "Tag" : "Tage" })));
    box.append(el("div", { class: "tc-lines" },
      el("div", null, el("span", { text: "Am Testtag" }), el("b", { text: t.way.pred + " W" })),
      el("div", null, el("span", { text: "Ziel" }), el("b", { text: t.target + " W" }))));
    const bar = el("div", { class: "tbar" }, el("i")); bar.firstChild.style.width = Math.min(100, t.way.pred / t.target * 100) + "%";
    box.append(bar, el("div", { class: "tc-ch" }, el("span", { text: "Chance" }), el("b", { text: t.chance + " %" })));
  }

  // ------------------------------------------------------------ 2 insights
  function renderBefund() {
    const box = clear($("befund")), b = J.befund;
    const L = el("div", { class: "bf-l" });
    L.append(el("div", { class: "bf-top" }, orb(), chip("The Reveal", "acc"), el("span", { class: "bf-from", text: "aus " + D.y.length + " Einheiten · " + MODEL })));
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
      const I = D.intensity, pts = D.acts.filter((a) => a.sport === "Rad" && a.day >= K.add(D.T, -83) && !a.qual && !a.test && a.hr && a.secs >= 1200);
      const x0 = K.add(D.T, -83), xs = (d) => m.l + (w - m.l - m.r) * K.diff(x0, d) / 83;
      const lo = Math.min(D.bounds[0] - 15, ...pts.map((p) => p.hr)) - 3, hi = Math.max(D.bounds[3] + 4, ...pts.map((p) => p.hr)) + 3;
      const ys = (v) => m.t + (h - m.t - m.b) * (1 - (v - lo) / (hi - lo));
      gridY(s, w, m, lo, hi, ys, 4);
      s.append(sv("rect", { x: m.l, y: ys(hi), width: w - m.l - m.r, height: ys(D.bounds[1]) - ys(hi), fill: COL.us, "fill-opacity": 0.7 }));
      s.append(sv("line", { x1: m.l, x2: w - m.r, y1: ys(D.bounds[1]), y2: ys(D.bounds[1]), stroke: COL.u, "stroke-width": 1.5 }));
      s.append(sv("text", { x: w - m.r - 4, y: ys(D.bounds[1]) - 6, class: "lbl acc", "text-anchor": "end", text: "Zone 3 · ab " + D.bounds[1] + " Puls" }));
      monthTicks(s, x0, D.T, xs, h);
      pts.forEach((p) => s.append(sv("circle", { cx: xs(p.day), cy: ys(p.hr), r: 6.5, fill: p.hr >= D.bounds[1] ? COL.u : COL.neu, stroke: "#fff", "stroke-width": 2, class: "pop", "data-i": p.id })));
      hover(s, (e) => { const c = e.target.closest && e.target.closest("circle[data-i]"); if (!c) return null; const p = pts.find((x) => String(x.id) === c.dataset.i); return p ? [dL(p.day), [{ v: p.hr + " bpm", n: "Puls", c: p.hr >= D.bounds[1] ? COL.u : COL.neu }, { v: p.kmh ? nf(p.kmh, 1) + " km/h" : hmin(p.secs / 3600), n: p.km ? nf(p.km, 1) + " km" : "" }, { v: p.name }]] : null; });
      rows = pts.map((p) => [p.day, p.hr, p.km ? nf(p.km, 1) : "–"]);
      host.append(s, srTable("Lockere Fahrten, Puls", ["Datum", "Puls", "km"], rows));
      return;
    }
    if (b.chart === "acwr") {
      const ser = []; for (let i = 59; i >= 0; i--) { const d = K.add(D.T, -i); let a = 0, c = 0; for (let k = 0; k < 7; k++) a += loadOn(K.add(d, -k)); for (let k = 7; k < 35; k++) c += loadOn(K.add(d, -k)); ser.push({ d, v: c > 0 ? a / (c / 4) : null }); }
      lineInto(s, w, h, m, ser, { ref: 1.5, refLabel: "1,5 · deutlich erhöht", fmt: (v) => nf(v, 2), name: "akut zu chronisch" });
      host.append(s, srTable("Akut zu chronisch", ["Datum", "Wert"], ser.map((p) => [p.d, p.v == null ? "–" : nf(p.v, 2)]))); return;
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
      s.append(sv("text", { x: w - m.r, y: ys(b.ref) - 7, class: "lbl acc", "text-anchor": "end", text: "Schnitt davor " + hh(b.ref) }));
    }
    hover(s, (e) => { const r = s.getBoundingClientRect(); const i = Math.floor(((e.clientX - r.left) / r.width * w - m.l) / bw); const x = wk[i]; return x ? ["Woche ab " + dS(x.mon), [{ v: hh(x.h), n: "auf dem Rad", c: COL.neu }, { v: nf(x.rides) + " Fahrten" }]] : null; });
    host.append(s, srTable("Stunden je Woche", ["Woche ab", "Stunden"], wk.map((x) => [x.mon, nf(x.h, 1)])));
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

  function renderInsights() {
    const box = clear($("ins-grid"));
    for (const x of J.ins) {
      const card = el("button", { type: "button", class: "card ins-card" + (x.risk ? " risk" : "") });
      card.append(el("div", { class: "ic-top" }, el("span", { class: "ic-sq" }, icon(x.ic)), chip(x.proof ? "belegt" : "Hinweis", x.proof ? "acc" : ""), big(x.v, "ic-v", x.vu ? " " + x.vu : "")));
      card.append(el("h4", { text: x.t }), el("p", { text: x.s }));
      card.append(el("div", { class: "ic-ev" }, el("span", { text: x.c + " · " + x.ev }), icon("arrow")));
      card.addEventListener("click", () => jump(x.go));
      box.append(card);
    }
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
    box.append(cardHead("Fitness, Ermüdung, Form", rangeLabel() + " · Tageslast aus Puls und Dauer",
      el("div", { class: "legend2" }, el("span", null, el("i", { class: "k u" }), "Fitness"), el("span", null, el("i", { class: "k g" }), "Ermüdung"), el("span", null, el("i", { class: "k f" }), "Form"))));
    const host = el("div", { class: "chart2" }); box.append(host);
    requestAnimationFrame(() => {
      clear(host);
      const ser = D.series.filter((p) => p.d > K.add(D.T, -RANGE));
      const w = W(host, 300), h1 = 220, h2 = 90, gap = 18, H = h1 + gap + h2 + 22, m = { l: 34, r: 64, t: 14, b: 0 };
      const s = sv("svg", { viewBox: `0 0 ${w} ${H}`, class: "osvg", role: "img", "aria-label": "Fitness, Ermüdung und Form" });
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
      const lab = [[ys(L.ctl), "Fitness " + nf(L.ctl), COL.u], [ys(L.atl), "Ermüdung " + nf(L.atl), COL.ink3], [fy(L.form), "Form " + sg(L.form), COL.ink2]];
      if (Math.abs(lab[0][0] - lab[1][0]) < 13) { if (lab[0][0] < lab[1][0]) lab[0][0] -= 7, lab[1][0] += 7; else lab[0][0] += 7, lab[1][0] -= 7; }
      for (const [y, t, c] of lab) s.append(sv("text", { x: w - m.r + 6, y: y + 4, class: "lbl", fill: c, text: t }));
      // months
      ser.forEach((p, i) => { if (p.d.slice(8, 10) === "01") s.append(sv("text", { x: xs(i), y: H - 4, class: "tick", "text-anchor": "middle", text: MON[+p.d.slice(5, 7) - 1] })); });
      const cross = sv("line", { class: "cross hidden", y1: m.t, y2: h1 + gap + h2 }); s.append(cross);
      hover(s, (e) => { const r = s.getBoundingClientRect(); const i = Math.max(0, Math.min(ser.length - 1, Math.round(((e.clientX - r.left) / r.width * w - m.l) / ((w - m.l - m.r) / Math.max(1, ser.length - 1))))); const p = ser[i]; cross.setAttribute("x1", xs(i)); cross.setAttribute("x2", xs(i)); cross.classList.remove("hidden");
        return [dL(p.d), [{ v: nf(p.ctl, 1), n: "Fitness", c: COL.u }, { v: nf(p.atl, 1), n: "Ermüdung", c: COL.ink3 }, { v: sg(p.form, 1), n: "Form", c: COL.ramp[2] }, { v: nf(p.load), n: "Tageslast" }]]; });
      s.addEventListener("pointerleave", () => cross.classList.add("hidden"));
      host.append(s, srTable("Fitness, Ermüdung, Form", ["Datum", "Fitness", "Ermüdung", "Form", "Last"], ser.filter((_, i) => i % 7 === 0).map((p) => [p.d, nf(p.ctl, 1), nf(p.atl, 1), sg(p.form, 1), nf(p.load)])));
      settle(box);
    });
  }
  function renderAcwr() {
    const box = clear($("acwrcard")), v = D.acwr;
    box.append(cardHead("Belastung", "akut zu chronisch"));
    const w = 260, h = 150, cx = 130, cy = 132, R = 104, a0 = Math.PI, a1 = 2 * Math.PI;
    const ang = (x) => a0 + (Math.max(0.4, Math.min(2, x)) - 0.4) / 1.6 * (a1 - a0);
    const pt = (x, r) => [cx + Math.cos(ang(x)) * r, cy + Math.sin(ang(x)) * r];
    const arc = (x1, x2, r) => { const [sx, sy] = pt(x1, r), [ex, ey] = pt(x2, r); return `M${sx},${sy}A${r},${r} 0 0 1 ${ex},${ey}`; };
    const s = sv("svg", { viewBox: `0 0 ${w} ${h}`, class: "osvg gauge2", role: "img", "aria-label": "Akut zu chronisch " + nf(v, 2) });
    for (const [x1, x2, c] of [[0.4, 0.8, COL.empty], [0.8, 1.3, COL.ramp[0]], [1.3, 1.5, "#FFE2CC"], [1.5, 2.0, "#FFC9A6"]]) s.append(sv("path", { d: arc(x1 + 0.01, x2 - 0.01, R), stroke: c, "stroke-width": 14, fill: "none" }));
    if (v != null) {
      s.append(sv("path", { d: arc(0.4, Math.min(2, v), R - 20), stroke: COL.u, "stroke-width": 3, fill: "none", "stroke-linecap": "round", class: "draw", pathLength: 1 }));
      const [dx, dy] = pt(v, R); s.append(sv("circle", { cx: dx, cy: dy, r: 7, fill: COL.u, stroke: "#fff", "stroke-width": 2.5 }));
    }
    for (const [x, t] of [[0.4, "0,4"], [2.0, "2,0"]]) { const [tx, ty] = pt(x, R + 2); s.append(sv("text", { x: tx, y: ty + 16, class: "tick", "text-anchor": "middle", text: t })); }
    const g = el("div", { class: "gwrap" }, s);
    const mid = el("div", { class: "g-mid" }); const n = el("div", { class: "g-v" }); countUp(n, v || 0, (x) => nf(x, 2)); mid.append(n, el("span", { text: v == null ? "noch zu wenig Daten" : acwrWord(v) }));
    g.append(mid); box.append(g);
    box.append(el("div", { class: "mini3" },
      el("div", null, el("span", { text: "Rampe" }), el("b", { text: sg(D.ramp, 1) }), el("small", { text: "Fitness in 7 Tagen" })),
      el("div", null, el("span", { text: "Monotonie" }), el("b", { text: D.monotony == null ? "–" : nf(D.monotony, 1) }), el("small", { text: "Mittel / Streuung" })),
      el("div", null, el("span", { text: "Punkte 7 Tage" }), el("b", { text: nf(D.acute) }), el("small", { text: "Ø Woche " + nf(D.chronic) }))));
    box.append(el("p", { class: "star", text: "* Akut zu chronisch ist in der Forschung umstritten. Ein Hinweis, kein Urteil." }));
  }

  // ------------------------------------------------------------ 4 performance
  let rdWay = "ramp", rdTarget = null;
  function renderRaceDay() {
    const box = clear($("raceday"));
    const ways = D.ways, first = ways.ramp || ways.t20 || ways.model;
    if (!first) { box.append(cardHead("Testtag", null), el("p", { class: "muted", text: "Noch keine Fahrten mit Leistungsmesser. Sobald Zwift-Fahrten mit Watt da sind, rechnet die Karte deine Chance aus." })); return; }
    if (!ways[rdWay]) rdWay = first.key;
    const head = el("div", { class: "rd-head" }, el("span", { class: "rd-sq" }, icon("flag")), chip("Race Day", "acc"),
      el("span", { class: "rd-name", text: D.test ? "Ramp-Test · " + dL(D.test.d) + " · Zwift, drinnen" : "Dein nächster FTP-Test" }),
      D.test ? chip("in " + D.test.inDays + (D.test.inDays === 1 ? " Tag" : " Tagen"), "") : null);
    box.append(head);
    const g = el("div", { class: "rd-grid" }); box.append(g);
    const L = el("div", { class: "rd-l" }), M = el("div", { class: "rd-m" }), R = el("div", { class: "rd-r" });
    g.append(L, M, R);
    const w = ways[rdWay];
    if (rdTarget == null) rdTarget = D.testInfo ? D.testInfo.target : w.pred;
    const chanceNode = el("div", { class: "rd-ch" }), chanceLbl = el("p", { class: "rd-cl" });
    L.append(chanceNode, chanceLbl);
    const panel = el("div", { class: "rd-panel" });
    const seg = el("div", { class: "segc", role: "radiogroup", "aria-label": "Testart" }, el("i", { class: "knob" }),
      ...["ramp", "t20", "model"].filter((k) => ways[k]).map((k) => el("button", { type: "button", "data-v": k, class: k === rdWay ? "on" : null, text: ways[k].label })));
    segc(seg, (v) => { rdWay = v; rdTarget = D.testInfo ? D.testInfo.target : ways[v].pred; renderRaceDay(); });
    const tv = el("b", { class: "rd-tv" });
    const lo = Math.round(w.pred * 0.9), hi = Math.round(w.pred * 1.1);
    const slider = el("input", { type: "range", min: Math.min(lo, rdTarget), max: Math.max(hi, rdTarget), step: 1, value: rdTarget, "aria-label": "Ziel in Watt" });
    const need1 = el("b"), need2 = el("b");
    panel.append(seg, el("div", { class: "rd-trow" }, el("span", { text: "Ziel" }), tv), slider,
      el("div", { class: "rd-fields" }, el("div", null, el("span", { text: w.needLabel }), need1), el("div", null, el("span", { text: "Ziel in W/kg" }), need2)));
    L.append(panel);
    const curve = el("div", { class: "rd-curve" }); M.append(curve);
    // how the number comes about
    const rowsBox = el("div", { class: "rd-rows" });
    const row = (ic, k, sub, v) => el("div", { class: "rd-row" }, el("span", { class: "rd-ic" }, icon(ic)), el("div", null, el("b", { text: k }), el("small", { text: sub })), el("span", { class: "rd-rv", text: v }));
    rowsBox.append(
      row("bolt", "Fitness", w.basis ? `${w.basisLabel} ${w.basis.w} W${w.basis.day ? " · " + dS(w.basis.day) : ""} · × ${nf(w.factor, 2)}` : w.basisLabel, w.pred + " W"),
      row("thermo", "Wetter", rdWay === "ramp" && D.test ? "Zwift, drinnen mit Ventilator" : "–", rdWay === "ramp" && D.test ? "nichts" : "–"),
      row("mountain", "Strecke", rdWay === "ramp" && D.test ? "Rampe auf der Rolle, flach" : "–", rdWay === "ramp" && D.test ? "nichts" : "–"),
      row("dice", "Unsicherheit", w.why, "± " + w.sd + " W"));
    R.append(el("h4", { class: "rd-rh", text: "So entsteht die Zahl" }), rowsBox, el("div", { class: "rd-day" }, el("span", { text: "Am Testtag" }), big(w.pred + " W", "rd-dv")));
    box.append(el("p", { class: "star", text: "* Chance = Anteil einer Normalverteilung um die Schätzung mit der Streuung oben, der über dem Ziel liegt. Drinnen gibt es kein Rennwetter, deshalb holt die Seite keine Wetterdaten." }));
    function update() {
      const t = +slider.value; rdTarget = t;
      const ch = D.chanceFor(w, t);
      clear(chanceNode).append(...bigParts(String(ch)), el("small", { text: "%" }));
      clear(chanceLbl).append("Chance auf ", el("b", { text: t + " W" }), " · " + chanceWord(ch));
      tv.textContent = t + " W"; need1.textContent = w.need(t) + " W"; need2.textContent = nf(t / D.weight, 2);
      bell(curve, w, t);
    }
    slider.addEventListener("input", update);
    requestAnimationFrame(() => { placeKnob(seg); update(); });
  }
  function bell(host, w, target) {
    clear(host);
    const wd = W(host, 260), h = 230, m = { l: 12, r: 12, t: 34, b: 40 };
    const lo = w.pred - 3.2 * w.sd, hi = w.pred + 3.2 * w.sd;
    const xs = (x) => m.l + (wd - m.l - m.r) * (x - lo) / (hi - lo);
    const pdf = (x) => Math.exp(-0.5 * Math.pow((x - w.pred) / w.sd, 2));
    const ys = (p) => m.t + (h - m.t - m.b) * (1 - p);
    const s = sv("svg", { viewBox: `0 0 ${wd} ${h}`, class: "osvg", role: "img", "aria-label": "Mögliche Testergebnisse" });
    const pts = []; for (let i = 0; i <= 120; i++) { const x = lo + (hi - lo) * i / 120; pts.push([x, pdf(x)]); }
    const toD = (arr) => arr.map((p, i) => (i ? "L" : "M") + xs(p[0]).toFixed(1) + "," + ys(p[1]).toFixed(1)).join("");
    s.append(sv("path", { d: toD(pts) + `L${xs(hi)},${ys(0)}L${xs(lo)},${ys(0)}Z`, fill: COL.empty, stroke: COL.neu, "stroke-width": 1.5 }));
    const t = Math.max(lo, Math.min(hi, target));
    const right = pts.filter((p) => p[0] >= t); right.unshift([t, pdf(t)]);
    s.append(sv("defs", null, sv("linearGradient", { id: "bellg", x1: 0, y1: 0, x2: 0, y2: 1 }, sv("stop", { offset: 0, "stop-color": COL.u2, "stop-opacity": 0.85 }), sv("stop", { offset: 1, "stop-color": COL.u, "stop-opacity": 0.35 }))));
    s.append(sv("path", { d: toD(right) + `L${xs(hi)},${ys(0)}L${xs(t)},${ys(0)}Z`, fill: "url(#bellg)" }));
    s.append(sv("path", { d: toD(right), fill: "none", stroke: COL.u, "stroke-width": 2 }));
    s.append(sv("line", { x1: xs(t), x2: xs(t), y1: m.t - 8, y2: ys(0), stroke: COL.u, "stroke-width": 2 }));
    s.append(sv("circle", { cx: xs(t), cy: ys(pdf(t)), r: 5, fill: COL.u, stroke: "#fff", "stroke-width": 2 }));
    s.append(sv("text", { x: xs(t), y: m.t - 14, class: "lbl acc", "text-anchor": "middle", text: "Ziel " + target + " W" }));
    s.append(sv("line", { x1: xs(w.pred), x2: xs(w.pred), y1: ys(1), y2: ys(0), stroke: COL.ink, "stroke-width": 1.2, "stroke-dasharray": "4 4" }));
    s.append(sv("text", { x: xs(w.pred), y: h - 16, class: "lbl", "text-anchor": "middle", text: w.pred + " W" }));
    s.append(sv("text", { x: xs(w.pred), y: h - 3, class: "tick", "text-anchor": "middle", text: "am Testtag" }));
    const step = niceStep((hi - lo) / 5);
    for (let x = Math.ceil(lo / step) * step; x <= hi; x += step) if (Math.abs(xs(x) - xs(w.pred)) > 26) s.append(sv("text", { x: xs(x), y: h - 16, class: "tick", "text-anchor": "middle", text: nf(x) }));
    s.append(sv("text", { x: m.l, y: h - 3, class: "tick", text: "schwächer" }), sv("text", { x: wd - m.r, y: h - 3, class: "tick", "text-anchor": "end", text: "stärker" }));
    s.append(sv("line", { x1: m.l, x2: wd - m.r, y1: ys(0), y2: ys(0), class: "gl strong" }));
    hover(s, (e) => { const r = s.getBoundingClientRect(); const x = lo + ((e.clientX - r.left) / r.width * wd - m.l) / (wd - m.l - m.r) * (hi - lo); const W0 = Math.round(x); return [W0 + " W oder mehr", [{ v: D.chanceFor(w, W0) + " %", n: "Chance", c: COL.u }]]; });
    host.append(s);
  }
  function renderPred() {
    const box = clear($("predcard")), mdl = D.model;
    box.append(cardHead("Leistungsprognosen", mdl ? `Modell aus deiner Leistungskurve · CP ${mdl.cp} W · ${nf(D.weight, 1)} kg` : "Noch kein Leistungsmodell"));
    const rows = [[60, "1 min", "Ramp-Test nutzt 75 % davon"], [300, "5 min", "VO2max-Bereich"], [1200, "20 min", "klassischer FTP-Test"], [3600, "60 min", "FTP"]];
    const list = el("div", { class: "pred-list" });
    for (const [secs, lbl, sub] of rows) {
      const b = D.best(secs), p = D.predictP(secs);
      const isTest = secs === 60;
      list.append(el("div", { class: "pred-row" + (isTest ? " hl" : "") },
        el("div", null, el("b", { text: lbl }), el("small", { text: (b ? "Bestwert " + b.w + " W" + (b.day ? " · " + dS(b.day) : "") : "kein Bestwert") + " · " + sub })),
        el("div", { class: "pred-v" }, big(p ? nf(p) : (b ? nf(b.w) : "–"), "", " W"), el("small", { text: p ? nf(p / D.weight, 2) + " W/kg" : "" }))));
    }
    box.append(list);
    box.append(el("button", { type: "button", class: "textbtn", on: { click: () => jump("s-leistung") } }, "Ziel durchspielen", icon("arrow")));
    box.append(el("p", { class: "star", text: "* Prognose = kritische Leistung + W′ / Dauer (Morton-Modell aus intervals.icu). Bestwerte aus zwölf Monaten." }));
  }
  function renderSpeed() { const box = clear($("spdcard")); drawSpeed(box, false); }
  function drawSpeed(box, inBefund) {
    const sp = D.speedHr;
    if (!inBefund) box.append(cardHead("Tempo bei gleichem Puls", sp.band && sp.n ? `${rangeLabel()} · Band ${sp.band.lo}–${sp.band.hi} Puls · ${sp.n} Fahrten draußen` : "gleichmäßige Fahrten draußen"));
    if (!sp.spd || !sp.band) { box.append(el("p", { class: "muted", text: `Zu wenige gleichmäßige Fahrten draußen im gewählten Zeitraum (${sp.total} Fahrten, davon ${sp.n} im häufigsten Pulsband). Das Modul erscheint, sobald drei Monate mit je drei Fahrten zusammenkommen.` })); return; }
    const e1 = +sp.spd.early.toFixed(1), l1 = +sp.spd.late.toFixed(1), dlt = l1 - e1;
    if (!inBefund) box.append(el("div", { class: "spd-top" }, big(sg(dlt, 1), "spd-v", " km/h"), el("p", { text: `Früh ${nf(e1, 1)} km/h, spät ${nf(l1, 1)} km/h (${sp.spd.how}).` })));
    const host = el("div", { class: "chart2" }); box.append(host);
    requestAnimationFrame(() => {
      const ms = sp.months, w = W(host, 280), h = inBefund ? 260 : 200, m = { l: 40, r: 50, t: 18, b: 22 };
      const vals = ms.filter((x) => x.v != null).map((x) => x.v);
      const lo = Math.min(...vals) - 1, hi = Math.max(...vals) + 1;
      const xs = (i) => m.l + (w - m.l - m.r) * (i + 0.5) / ms.length, ys = (v) => m.t + (h - m.t - m.b) * (1 - (v - lo) / (hi - lo));
      const s = sv("svg", { viewBox: `0 0 ${w} ${h}`, class: "osvg", role: "img", "aria-label": "Tempo bei gleichem Puls je Monat" });
      gridY(s, w, m, lo, hi, ys, 4, (v) => nf(v, 0));
      s.append(sv("text", { x: m.l - 34, y: m.t - 6, class: "tick", text: "km/h · schneller ↑" }));
      const pts = ms.map((x, i) => x.v != null ? [xs(i), ys(x.v), x] : null).filter(Boolean);
      // regression line
      if (pts.length >= 2) { const n = pts.length, mx = K.mean(pts.map((p) => p[0])), my = K.mean(pts.map((p) => p[1])); let a = 0, b = 0; for (const p of pts) { a += (p[0] - mx) * (p[1] - my); b += (p[0] - mx) * (p[0] - mx); } const k = b ? a / b : 0; s.append(sv("line", { x1: pts[0][0], y1: my + k * (pts[0][0] - mx), x2: pts[n - 1][0], y2: my + k * (pts[n - 1][0] - mx), stroke: COL.ink3, "stroke-dasharray": "5 4", "stroke-width": 1.2 })); }
      const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join("");
      s.append(areaGrad(s, "spg")); s.append(sv("path", { d: d + `L${pts[pts.length - 1][0]},${h - m.b}L${pts[0][0]},${h - m.b}Z`, fill: "url(#spg)" }));
      s.append(sv("path", { d, class: "ln draw", stroke: COL.u, pathLength: 1 }));
      pts.forEach((p, i) => s.append(sv("circle", { cx: p[0], cy: p[1], r: 5, fill: i === pts.length - 1 ? COL.u : "#fff", stroke: COL.u, "stroke-width": 2 })));
      const L = pts[pts.length - 1]; s.append(sv("text", { x: L[0] + 9, y: L[1] + 4, class: "lbl acc", text: nf(L[2].v, 1) }));
      ms.forEach((x, i) => { if (ms.length <= 7 || i % 2 === 0 || i === ms.length - 1) s.append(sv("text", { x: xs(i), y: h - 6, class: "tick", "text-anchor": "middle", text: MON[+x.m.slice(5, 7) - 1] })); });
      hover(s, (e) => { const r = s.getBoundingClientRect(); const i = Math.floor(((e.clientX - r.left) / r.width * w - m.l) / ((w - m.l - m.r) / ms.length)); const x = ms[i]; return x ? [MONL[+x.m.slice(5, 7) - 1] + " " + x.m.slice(0, 4), [{ v: x.v != null ? nf(x.v, 1) + " km/h" : "zu wenige Fahrten", n: x.n + " Fahrten im Band", c: COL.u }]] : null; });
      host.append(s, srTable("Tempo bei gleichem Puls", ["Monat", "km/h", "Fahrten"], ms.map((x) => [x.m, x.v == null ? "–" : nf(x.v, 1), x.n])));
      if (!inBefund) box.append(el("p", { class: "star", text: `* Aussortiert: ${sp.dropped} Fahrten (Intervalle, Tests, über 8 Höhenmeter je km oder Tempo mehr als 25 % vom Median entfernt). Leere Monate haben weniger als drei Fahrten im Band.` }));
      settle(box.closest(".card"));
    });
  }

  // ------------------------------------------------------------ 5 volume
  function renderWeeks() {
    const box = clear($("weekcard"));
    const n = RANGE === 90 ? 13 : RANGE === 180 ? 26 : 53, wk = D.weeks.slice(-n);
    box.append(cardHead("Wochenumfang", `${rangeLabel()} · Wochenziel ${hh(D.target.h)} (${D.target.src === "Plan" ? "aus dem Plan" : "abgeleitet aus vier Wochen"})`));
    const host = el("div", { class: "chart2" }); box.append(host);
    requestAnimationFrame(() => {
      const w = W(host, 300), h = 220, m = { l: 34, r: 12, t: 24, b: 22 };
      const max = Math.max(D.target.h, ...wk.map((x) => Math.max(x.h, x.avg4 || 0))) * 1.15 || 1;
      const ys = (v) => m.t + (h - m.t - m.b) * (1 - v / max);
      const s = sv("svg", { viewBox: `0 0 ${w} ${h}`, class: "osvg", role: "img", "aria-label": "Stunden je Woche" });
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
      s.append(sv("text", { x: m.l + 4, y: ys(D.target.h) - 6, class: "lbl acc", text: "Wochenziel " + hh(D.target.h) }));
      hover(s, (e) => { const r = s.getBoundingClientRect(); const i = Math.floor(((e.clientX - r.left) / r.width * w - m.l) / bw); const x = wk[i]; return x ? ["Woche ab " + dS(x.mon) + (x.current ? " · läuft" : ""), [{ v: hh(x.h), n: "Rad", c: x.current ? COL.u : COL.neu }, { v: nf(x.km) + " km", n: x.rides + " Fahrten" }, { v: x.avg4 != null ? hh(x.avg4) : "–", n: "4-Wochen-Schnitt", c: COL.ink }]] : null; });
      host.append(s, srTable("Wochenumfang", ["Woche ab", "Stunden", "km", "Fahrten"], wk.map((x) => [x.mon, nf(x.h, 1), nf(x.km), x.rides])));
      box.append(el("div", { class: "legend2" }, el("span", null, el("i", { class: "k n" }), "Woche"), el("span", null, el("i", { class: "k blk" }), "4-Wochen-Schnitt"), el("span", null, el("i", { class: "k dash" }), "laufende Woche")));
      settle(box);
    });
  }
  function renderRings() {
    const box = clear($("ringcard"));
    box.append(cardHead("Ringe", "Woche, Konstanz, Plan"));
    const cur = D.weeks[D.weeks.length - 1];
    const pWeek = D.target.h ? Math.min(1.5, cur.h / D.target.h) : 0;
    const pCons = D.hits6 / 6;
    let due = 0, met = 0;
    for (const r of D.week) { if (r.d > D.T || !r.s || r.s.kind === "rest" || r.s.kind === "free") continue; due++; if (r.did.length) met++; }
    const pPlan = due ? met / due : 0;
    const rings = [[pWeek, RG(pWeek), 1], [pCons, RG(pCons), 2], [pPlan, RG(pPlan), 3]];
    const s = sv("svg", { viewBox: "0 0 200 200", class: "rings3", role: "img", "aria-label": "Ringe" });
    rings.forEach(([p, c, k], i) => {
      const r = 86 - i * 22, C2 = 2 * Math.PI * r;
      s.append(sv("circle", { cx: 100, cy: 100, r, fill: "none", stroke: COL.us, "stroke-width": 16 }));
      const arc = sv("circle", { cx: 100, cy: 100, r, fill: "none", stroke: c, "stroke-width": 16, "stroke-linecap": "round", transform: "rotate(-90 100 100)", "stroke-dasharray": C2, "stroke-dashoffset": C2 * (1 - Math.min(1, p)), class: "ringarc" });
      arc.style.setProperty("--c", C2); arc.style.animationDelay = (i * 250) + "ms";
      s.append(arc);
    });
    box.append(el("div", { class: "rings-wrap" }, s));
    const col = (c, p, n, t) => { const d = el("div", { class: "rk" }, el("i"), big(nf(p * 100) + " %", "rk-v"), el("b", { text: n }), el("small", { text: t })); d.firstChild.style.background = c; return d; };
    box.append(el("div", { class: "rk3" }, col(RG(pWeek), pWeek, "Woche", hh(cur.h, 1) + " von " + hh(D.target.h, 1)), col(RG(pCons), pCons, "Konstanz", D.hits6 + " von 6 Wochen mit 3 Fahrten"), col(RG(pPlan), pPlan, "Plan", due ? met + " von " + due + " Einheiten bis heute" : "noch nichts fällig")));
    box.append(el("div", { class: "mini3" },
      el("div", null, el("span", { text: "Aktuelle Serie" }), el("b", { text: D.streak + " W." }), el("small", { text: "Wochen mit 3 Fahrten" })),
      el("div", null, el("span", { text: "Längste Serie" }), el("b", { text: D.longest + " W." }), el("small", { text: "in 12 Monaten" })),
      el("div", null, el("span", { text: "Aktive Tage" }), el("b", { text: String(D.activeDays) }), el("small", { text: "in 12 Monaten" }))));
  }
  function renderCalendar() {
    const box = clear($("calcard"));
    box.append(cardHead("Dein Jahr, Tag für Tag", "Rad-Kilometer je Tag · Gym und andere Tage in Grau"));
    const wrap = el("div", { class: "cal-wrap" }); box.append(wrap);
    const scroller = el("div", { class: "cal-scroll" }); wrap.append(scroller);
    const days = D.daysY, first = K.mondayOf(days[0].d), nW = Math.floor(K.diff(first, D.T) / 7) + 1;
    const cs = 15, gp = 3, lw = 22, w = lw + nW * (cs + gp), h = 18 + 7 * (cs + gp);
    const s = sv("svg", { viewBox: `0 0 ${w} ${h}`, width: w, height: h, class: "cal", role: "img", "aria-label": "Kalender" });
    const lvl = (km) => km <= 0 ? null : km < 20 ? 0 : km < 40 ? 1 : km < 60 ? 2 : km < 90 ? 3 : 4;
    ["Mo", "", "Mi", "", "Fr", "", "So"].forEach((t, i) => t && s.append(sv("text", { x: 0, y: 18 + i * (cs + gp) + 11, class: "tick", text: t })));
    let lastM = "";
    for (const x of days) {
      const u = Math.floor(K.diff(first, x.d) / 7), v = K.wdOf(x.d), L = lvl(x.km);
      const fill = L != null ? COL.ramp[L] : x.active ? "#4A4A55" : COL.empty;
      const r = sv("rect", { x: lw + u * (cs + gp), y: 18 + v * (cs + gp), width: cs, height: cs, rx: 4, fill, "data-d": x.d });
      if (x.d === D.T) { r.setAttribute("stroke", COL.ink); r.setAttribute("stroke-width", 1.5); }
      s.append(r);
      if (x.d.slice(5, 7) !== lastM && v === 0) { lastM = x.d.slice(5, 7); s.append(sv("text", { x: lw + u * (cs + gp), y: 11, class: "tick", text: MON[+lastM - 1] })); }
    }
    hover(s, (e) => { const d = e.target.getAttribute && e.target.getAttribute("data-d"); const x = d && days.find((y) => y.d === d); return x ? [dL(x.d), x.ride ? [{ v: nf(x.km, 1) + " km", n: "Rad", c: COL.u }] : [{ v: x.active ? x.names.join(", ") : "Ruhetag" }]] : null; });
    scroller.append(s);
    const side = el("div", { class: "cal-side" },
      el("div", null, el("span", { text: "Aktive Tage" }), big(String(D.activeDays)), el("small", { text: D.rideDays + " davon auf dem Rad" })),
      el("div", null, el("span", { text: "Längste Serie" }), big(D.dayStreak + " Tage"), el("small", { text: D.dayStreakEnd ? "bis " + dS(D.dayStreakEnd) : "" })),
      el("div", null, el("span", { text: "Bester Monat" }), big(D.bestMonth ? MON[+D.bestMonth.m.slice(5, 7) - 1] : "–"), el("small", { text: D.bestMonth ? nf(D.bestMonth.km) + " km · " + D.bestMonth.m.slice(0, 4) : "" })));
    wrap.append(side);
    const leg = el("div", { class: "cal-leg" }, el("span", { text: "weniger" }));
    for (const c of [COL.empty, ...COL.ramp]) { const i = el("i"); i.style.background = c; leg.append(i); }
    leg.append(el("span", { text: "mehr · bis 20, 40, 60, 90 km, darüber" }));
    box.append(leg);
    requestAnimationFrame(() => { scroller.scrollLeft = scroller.scrollWidth; });
  }

  // ------------------------------------------------------------ 6 intensity and habits
  function renderIntensity() {
    const box = clear($("intcard")), I = D.intensity;
    box.append(cardHead("Intensität nach Einheit", rangeLabel() + " · Fahrten mit Puls"));
    box.append(el("div", { class: "int-top" }, big(I.easyPct == null ? "–" : nf(I.easyPct) + " %", "int-v"), el("p", { text: "locker (Zone 1 und 2) · üblich sind rund 80" })));
    const bar = el("div", { class: "zstack" });
    I.pct.forEach((p, i) => { if (p <= 0) return; const s = el("i"); s.style.flexGrow = p; s.style.background = COL.ramp[i]; s.title = "Z" + (i + 1); bar.append(s); });
    box.append(bar);
    const b = D.bounds, rngs = ["unter " + b[0], b[0] + "–" + (b[1] - 1), b[1] + "–" + (b[2] - 1), b[2] + "–" + (b[3] - 1), "ab " + b[3]];
    box.append(el("div", { class: "zleg" }, ...I.pct.map((p, i) => { const d = el("div", null, el("i"), el("b", { text: "Z" + (i + 1) }), el("span", { text: rngs[i] }), el("em", { text: nf(p) + " %" })); d.firstChild.style.background = COL.ramp[i]; return d; })));
    box.append(el("div", { class: "mini3" },
      el("div", { class: I.easyN && I.easyHigh.length / I.easyN >= 0.4 ? "warn" : "" }, el("span", { text: "Lockere in Z3+" }), el("b", { text: I.easyHigh.length + " von " + I.easyN }), el("small", { text: "letzte 12 Wochen" })),
      el("div", null, el("span", { text: "Harte über Schwelle" }), el("b", { text: I.hardOver + " von " + I.hardN }), el("small", { text: "Schnitt ≥ " + D.lthr + " Puls" })),
      el("div", null, el("span", { text: "Hart am Stück" }), el("b", { text: I.b2b + "×" }), el("small", { text: "zwei harte Tage" }))));
    box.append(el("p", { class: "star", text: "* Jede Fahrt zählt komplett in der Zone ihres Durchschnittspulses. Zonen bei 85, 90, 95 und 100 % des Schwellenpulses " + D.lthr + "." }));
    box.append(srTable("Intensität", ["Zone", "Puls", "Anteil"], I.pct.map((p, i) => ["Z" + (i + 1), rngs[i], nf(p) + " %"])));
  }
  function renderHabits() {
    const box = clear($("habitcard")), H = D.habits;
    box.append(cardHead("Wann du fährst", rangeLabel() + " · " + H.n + " Fahrten"));
    box.append(el("div", { class: "int-top" }, big(H.before9 == null ? "–" : nf(H.before9) + " %", "int-v"), el("p", { text: H.top ? "vor 9 Uhr · am häufigsten " + WDL[H.top.wd] + " " + H.top.h + " Uhr" : "vor 9 Uhr" })));
    const host = el("div", { class: "chart2" }); box.append(host);
    requestAnimationFrame(() => {
      const w = W(host, 280), lw = 26, cw = (w - lw - 4) / 24, ch = 24, h = 7 * ch + 22;
      const s = sv("svg", { viewBox: `0 0 ${w} ${h}`, class: "osvg", role: "img", "aria-label": "Fahrten nach Wochentag und Stunde" });
      const max = Math.max(1, ...H.grid.flat());
      for (let d = 0; d < 7; d++) {
        s.append(sv("text", { x: 0, y: d * ch + ch / 2 + 4, class: "tick", text: WD[d] }));
        for (let hr = 0; hr < 24; hr++) {
          const n = H.grid[d][hr], cx = lw + cw * (hr + 0.5), cy = d * ch + ch / 2;
          if (!n) { s.append(sv("circle", { cx, cy, r: 1.6, fill: COL.empty })); continue; }
          const isTop = H.top && H.top.wd === d && H.top.h === hr;
          const r = Math.max(3, Math.sqrt(n / max) * Math.min(cw, ch) * 0.48);
          s.append(sv("circle", { cx, cy, r, fill: COL.u, "fill-opacity": isTop ? 1 : 0.25 + 0.6 * n / max, stroke: isTop ? "#fff" : null, "stroke-width": isTop ? 2 : null, "data-k": d + "-" + hr, class: "pop" }));
        }
      }
      for (const hr of [0, 6, 12, 18, 23]) s.append(sv("text", { x: lw + cw * (hr + 0.5), y: h - 4, class: "tick", "text-anchor": "middle", text: hr + " Uhr" }));
      hover(s, (e) => { const k = e.target.getAttribute && e.target.getAttribute("data-k"); if (!k) return null; const [d, hr] = k.split("-").map(Number); return [WDL[d] + ", " + hr + "–" + (hr + 1) + " Uhr", [{ v: H.grid[d][hr] + " Fahrten", c: COL.u }]]; });
      host.append(s, srTable("Fahrten je Wochentag", ["Tag", "Fahrten"], H.wdCount.map((n, i) => [WDL[i], n])));
      settle(box);
    });
  }

  // ------------------------------------------------------------ 7 records
  function renderRecords() {
    const box = clear($("reccard"));
    box.append(cardHead("Rekorde", "immer 12 Monate · neu = letzte 21 Tage"));
    const g = el("div", { class: "rec-grid" });
    for (const r of D.rec.slice(0, 8)) {
      const isNew = r.day && K.diff(r.day, D.T) <= 21;
      const val = r.time ? r.time : r.unit === "km" ? nf(r.v, r.d || 0) : nf(r.v);
      g.append(el("div", { class: "rec" }, isNew ? chip("Neu", "acc new") : null, el("span", { text: r.k }), big(val, "rec-v", r.time ? " Uhr" : " " + r.unit),
        el("small", { text: (r.sub ? nf(r.sub, 2) + " W/kg · " : "") + (r.week ? "Woche ab " : "") + dY(r.day) })));
    }
    box.append(g);
  }
  let numTimer = 0;
  function renderNumbers() {
    const box = clear($("numcard")), y = D.year;
    box.append(cardHead("In Zahlen", "immer 12 Monate, alle Sportarten"));
    const tiles = [
      [nf(y.km / 40075 * 100, 1) + " %", "einer Erdumrundung", "40 075 km"],
      [nf(y.km / 42.195), "Marathondistanzen", "auf dem Rad"],
      [y.elevKnown ? nf(y.elev / 8849, 1) + "×" : "–", "Mount Everest", "8 849 m"],
      [nf(y.allH / 24, 1), "Tage in Bewegung", nf(y.allH) + " Stunden"],
      [nf(y.revs / 1000) + " Tsd.", "Kurbelumdrehungen", y.revsEst ? "teils geschätzt (85/min)" : "aus der Trittfrequenz"],
      [y.calN ? nf(y.cal / 800) : "–", "verbrannte Pizzen", y.calN ? "800 kcal je Pizza · " + y.calN + " Einheiten" : "keine Kalorien"]
    ];
    const g = el("div", { class: "num-grid" });
    tiles.forEach((t) => g.append(el("div", { class: "nt" }, big(t[0], "nt-v"), el("b", { text: t[1] }), el("small", { text: t[2] }))));
    box.append(g);
    clearInterval(numTimer);
    let i = 0; const kids = [...g.children]; kids[0].classList.add("on");
    if (!reduce.matches) numTimer = setInterval(() => { if (document.hidden) return; kids[i].classList.remove("on"); i = (i + 1) % kids.length; kids[i].classList.add("on"); }, 2600);
  }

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
    box.append(el("div", { class: "ask-h" }, el("span", { class: "orb-sq" }, orb()), el("div", null, el("h3", { text: "Frag " + MODEL }), el("p", { text: "vorbereitet aus deinen Daten · funktioniert offline" }))));
    const qs = el("div", { class: "ask-q" });
    J.qa.forEach((q, i) => qs.append(el("button", { type: "button", class: i === qaSel ? "on" : null, text: q.q, on: { click: () => { qaSel = i; renderAsk(); answer(true); } } })));
    box.append(qs);
    const ans = el("div", { class: "ask-a", id: "ask-a", "aria-live": "polite" }); box.append(ans);
    const inp = el("input", { type: "text", placeholder: "Eigene Frage…", "aria-label": "Eigene Frage" });
    const note = el("p", { class: "ask-note muted small" });
    const send = el("button", { type: "button", class: "ask-send", "aria-label": "Frage kopieren" }, icon("send"));
    const go = async () => { const q = inp.value.trim(); if (!q) return; try { await navigator.clipboard.writeText(q); note.textContent = "Kopiert. Stell die Frage im Chat mit Claude, diese Seite rechnet offline."; } catch (e) { note.textContent = "Stell die Frage im Chat mit Claude, diese Seite rechnet offline."; } };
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
  function renderGear() {
    const box = clear($("gearcard")), bk = bikeTotals(), y = D.year;
    box.append(cardHead("Rad und Rolle", "dein Gravelbike, drinnen und draußen"));
    const rows = el("div", { class: "gear" });
    const lastOut = D.acts.filter((a) => a.sport === "Rad" && !a.indoor).pop(), lastIn = D.acts.filter((a) => a.sport === "Rad" && a.indoor).pop();
    if (bk) rows.append(gearRow("Rad gesamt", nf(bk.km) + " km", `${nf(bk.rides)} Fahrten · ${nf(bk.h)} h · laut Strava`, 1));
    rows.append(gearRow("Draußen, 12 Monate", nf(y.outdoorKm) + " km", `${y.outdoorN} Fahrten · zuletzt ${lastOut ? dS(lastOut.day) : "–"}`, bk ? y.outdoorKm / bk.km : 0));
    rows.append(gearRow("Rolle (Zwift), 12 Monate", hh(y.indoorH), `${y.indoorN} Fahrten · zuletzt ${lastIn ? dS(lastIn.day) : "–"}`, y.h ? y.indoorH / y.h : 0));
    box.append(rows);
  }
  function gearRow(k, v, sub, p) { const bar = el("div", { class: "gbar" }, el("i")); bar.firstChild.style.width = Math.max(2, Math.min(100, p * 100)) + "%"; return el("div", { class: "grow2" }, el("div", { class: "g-t" }, el("b", { text: k }), el("span", { text: v })), bar, el("small", { text: sub })); }
  const SPORT_ORDER = ["Rad", "Kraft", "Lauf", "Trail", "Wandern", "Schwimmen", "Sonstiges"];
  function renderSports() {
    const box = clear($("sportcard")), sp = D.sports;
    box.append(cardHead("Sportarten", "Stunden · " + rangeLabel()));
    const max = Math.max(1, ...Object.values(sp));
    const list = el("div", { class: "sbars" });
    for (const k of SPORT_ORDER) if (sp[k]) { const b = el("div", { class: "sb" }, el("span", { text: k }), el("div", { class: "sb-t" }, el("i")), el("b", { text: hh(sp[k]) })); b.querySelector("i").style.width = (sp[k] / max * 100) + "%"; list.append(b); }
    box.append(list);
  }
  function renderData() {
    const box = clear($("datacard"));
    box.append(cardHead("Daten und Annahmen", null));
    const first = D.acts.length ? D.acts[0].day : D.T;
    const kv = [["Quelle", "intervals.icu, live im Browser"], ["Zeitraum", dS(first) + " " + first.slice(0, 4) + " bis " + dS(D.T) + " " + D.T.slice(0, 4)],
      ["Maximalpuls", D.maxHr ? D.maxHr + " · " + D.maxHrSrc : "–"], ["Ruhepuls", D.rest + " · " + D.restSrc], ["Schwellenpuls", D.lthr + " · " + D.lthrSrc],
      ["Gewicht", nf(D.weight, 1) + " kg"], ["Belastung", "Stunden × Pulsanteil² × 100; eine Stunde an der Schwelle = 100 Punkte"],
      ["Ohne Puls", D.estimated + (D.estimated === 1 ? " Einheit" : " Einheiten") + " geschätzt (Kraft 0,55, Rad 0,65)"], ["Testwetter", "drinnen auf der Rolle, kein Wetter"], ["Strecke", "Zwift-Rampe, keine Höhenmeter"]];
    box.append(el("dl", { class: "kv2" }, ...kv.flatMap(([k, v]) => [el("dt", { text: k }), el("dd", { text: v })])));
  }
  let logSport = "Alle", logSort = { k: "day", dir: -1 }, logAll = false;
  function renderLog() {
    const box = clear($("logcard")), acts = D.y.slice();
    box.append(cardHead("Logbuch", acts.length + " Einheiten in zwölf Monaten"));
    const sports = ["Alle", ...SPORT_ORDER.filter((s) => acts.some((a) => a.sport === s))];
    box.append(el("div", { class: "fchips" }, ...sports.map((s) => el("button", { type: "button", class: s === logSport ? "on" : null, text: s, on: { click: () => { logSport = s; logAll = false; renderLog(); } } }))));
    let rows = acts.filter((a) => logSport === "Alle" || a.sport === logSport);
    const keyF = { day: (a) => a.day + pad(a.hour) + pad(a.minute), name: (a) => a.name.toLowerCase(), sport: (a) => a.sport, km: (a) => a.km || 0, secs: (a) => a.secs, kmh: (a) => a.kmh || 0, hr: (a) => a.hr || 0, elev: (a) => a.elev || 0, load: (a) => a.load };
    rows.sort((a, b) => { const x = keyF[logSort.k](a), y2 = keyF[logSort.k](b); return (x > y2 ? 1 : x < y2 ? -1 : 0) * logSort.dir; });
    const n = rows.length; if (!logAll) rows = rows.slice(0, 12);
    const cols = [["day", "Datum"], ["name", "Einheit"], ["sport", "Sport"], ["km", "Distanz"], ["secs", "Zeit"], ["kmh", "Tempo"], ["hr", "Puls"], ["elev", "Höhe"], ["load", "Last"]];
    const t = el("table", { class: "log" });
    t.append(el("thead", null, el("tr", null, ...cols.map(([k, l]) => el("th", { class: ["km", "secs", "kmh", "hr", "elev", "load"].includes(k) ? "r" : null },
      el("button", { type: "button", class: logSort.k === k ? "on" : null, text: l + (logSort.k === k ? (logSort.dir < 0 ? " ↓" : " ↑") : ""), on: { click: () => { logSort = { k, dir: logSort.k === k ? -logSort.dir : -1 }; renderLog(); } } }))))));
    const tb = el("tbody");
    for (const a of rows) {
      const tr = el("tr", { class: "click", on: { click: () => C.openActivity && C.openActivity(a.id) } },
        el("td", { text: dS(a.day) + " " + a.day.slice(2, 4) + " · " + pad(a.hour) + ":" + pad(a.minute) }), el("td", { class: "nm", text: a.name }),
        el("td", null, chip(a.sport, a.sport === "Rad" ? "acc" : "")), el("td", { class: "r", text: a.km ? nf(a.km, 1) + " km" : "–" }),
        el("td", { class: "r", text: hmin(a.secs / 3600) }), el("td", { class: "r", text: a.kmh && !a.indoor ? nf(a.kmh, 1) + " km/h" : a.watts ? a.watts + " W" : "–" }),
        el("td", { class: "r", text: a.hr ? String(Math.round(a.hr)) : "–" }), el("td", { class: "r", text: a.elev != null ? nf(a.elev) + " m" : "–" }), el("td", { class: "r", text: nf(a.load) + (a.loadEst ? "*" : "") }));
      tb.append(tr);
    }
    t.append(tb);
    box.append(el("div", { class: "log-wrap" }, t));
    if (!logAll && n > 12) box.append(el("button", { type: "button", class: "textbtn", on: { click: () => { logAll = true; renderLog(); } } }, "Alle " + n + " anzeigen", icon("arrow")));
    box.append(el("p", { class: "star", text: "* Last ohne Puls geschätzt. Tempo nur draußen, auf der Rolle stehen die Watt." }));
  }

  // ------------------------------------------------------------ chrome: nav, header, island, palette, share
  const SECS = [["s-today", "Übersicht", "home"], ["s-form", "Form und Belastung", "wave"], ["s-recovery", "Erholung", "heart"], ["s-intens", "Intensität", "gauge"],
    ["s-overview", "Dein Jahr", "spark"], ["s-leistung", "Leistung und Test", "bolt"], ["s-bike", "Dein Rad", "bike"], ["s-umfang", "Umfang und Konstanz", "bars"], ["s-rekorde", "Rekorde", "trophy"],
    ["s-material", "Material und Daten", "box"], ["s-plan", "Plan", "cal"], ["s-gym", "Gym", "dumbbell"]];
  const isMobile = () => window.matchMedia("(max-width: 1023px)").matches;
  function buildNav() {
    const nav = clear($("nav"));
    for (const [id, name, ic] of SECS) {
      const a = el("a", { href: "#" + id, "data-sec": id }, icon(ic), el("span", { text: name }));
      if (id === "s-insights") a.append(el("i", { class: "cnt", id: "nav-cnt" }));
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
      const sec = $(best); if (sec) $("bar-title").textContent = sec.dataset.title || "";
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
    for (const [id, name, ic] of SECS) items.push({ g: "Springen zu", t: name, ic, run: () => jump(id) });
    items.push({ g: "Aktionen", t: "Teilen-Karte", ic: "share", run: openShare });
    items.push({ g: "Aktionen", t: "Analyse öffnen", ic: "spark", run: () => $("coach-w").click() });
    items.push({ g: "Aktionen", t: "Race Day", ic: "flag", run: () => jump("s-leistung") });
    items.push({ g: "Aktionen", t: "Morgen-Check-in", ic: "sun", run: () => C.openCheckin && C.openCheckin() });
    for (const [v, l] of [[90, "3 Monate"], [180, "6 Monate"], [365, "12 Monate"]]) items.push({ g: "Aktionen", t: "Zeitraum " + l, ic: "cal", run: () => setRange(v) });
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
    if (!palList.length) box.append(el("p", { class: "muted small pal-none", text: "Nichts gefunden." }));
  }
  function openShare() {
    const box = clear($("sharecard"));
    const top = el("div", { class: "sh-top" }, el("span", { class: "sh-name", text: NAME }), el("span", { class: "sh-k", text: "Mein Jahr auf dem Rad" }), el("div", { class: "sh-km" }, ...bigParts(nf(D.year.km)), el("small", { text: " km" })), el("div", { class: "sh-sky", id: "sh-sky" }));
    const b = J.befund;
    const bot = el("div", { class: "sh-bot" }, el("h3", null, b.head[0] + " ", el("span", { class: "acc-t", text: b.head[1] })),
      el("div", { class: "bf-nums sm" }, ...b.nums.map((n) => el("div", null, big(n[0], "bf-n"), el("span", { text: n[1] })))),
      el("div", { class: "sh-foot" }, el("span", { text: "Training OS · " + MODEL }), el("span", { text: "Coach" })));
    box.append(top, bot);
    $("share").classList.remove("hidden");
    const keep = yearMode; drawSkyline($("sh-sky"), false); yearMode = keep;
  }
  function setRange(v) {
    RANGE = v; localStorage.setItem("os.range", String(v));
    document.querySelectorAll("#range-seg button, #range-seg-m button").forEach((b) => b.classList.toggle("on", +b.dataset.v === v));
    knobs();
    const y = window.scrollY;
    D = K.compute(ctxFor(), RANGE);
    renderFitness(); renderWeeks(); renderSpeed(); renderIntensity(); renderHabits(); renderSports();
    if (C.setRange) C.setRange(v);
    window.scrollTo(0, y);
  }
  function ctxFor() { return { S: C.S, today: C.today(), planned: C.planned, targetFtp: C.targetFtp }; }

  // ------------------------------------------------------------ main
  let wired = false;
  function wire() {
    if (wired) return; wired = true;
    buildNav(); setupReveal(); setupSpy();
    segc($("range-seg"), (v) => setRange(+v)); segc($("range-seg-m"), (v) => setRange(+v));
    document.querySelectorAll("#range-seg button, #range-seg-m button").forEach((b) => b.classList.toggle("on", +b.dataset.v === RANGE));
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
  function drawAllCharts() { renderYear(); renderFitness(); renderWeeks(); renderSpeed(); renderHabits(); renderBefund(); renderRaceDay(); }

  function render(ctx) {
    C = ctx;
    wire();
    try {
      D = K.compute(ctxFor(), RANGE);
      J = judge();
    } catch (e) { console.error("Training OS", e); return; }
    const parts = [renderYear, renderFormCard, renderFitness, renderAcwr, renderRaceDay, renderPred, renderSpeed,
      renderWeeks, renderRings, renderCalendar, renderIntensity, renderHabits, renderRecords, renderNumbers, renderGear, renderSports, renderData, renderLog, coachWidget, sums];
    for (const f of parts) { try { f(); } catch (e) { console.error("Training OS", f.name, e); } }
    $("src-n").textContent = D.y.length + " Einheiten · " + nf(D.year.km) + " km";
    $("me-sub").textContent = "FTP-Schätzung " + (D.testInfo ? D.testInfo.way.pred : C.ftp()) + " W";
    $("bar-date").textContent = dL(D.T);
    $("foot-date").textContent = dY(D.T);
    const cnt = $("nav-cnt"); if (cnt) cnt.textContent = String(J.ins.length);
    island();
    requestAnimationFrame(() => { knobs(); watch(); });
  }

  /** the one analysis widget on Übersicht: a headline, opens the full analysis */
  function coachWidget() {
    $("cw-k").textContent = "Analyse deiner Daten";
    $("cw-h").textContent = J.befund.head.join(" ");
    const risk = J.ins.filter((x) => x.risk).length;
    const n = $("cw-n"); n.textContent = risk ? risk + " Achtung" : J.ins.length + " Befunde"; n.classList.toggle("warn", !!risk);
  }
  function renderCoach() {
    if (!D) return;
    for (const f of [renderBefund, renderInsights, renderPlan, renderAsk]) { try { f(); } catch (e) { console.error("Training OS", f.name, e); } }
  }
  /** key number on each closed category */
  function sums() {
    const put = (k, t) => { const n = document.querySelector(`[data-sum="${k}"]`); if (n) n.textContent = t; };
    put("form", "Form " + sg(D.now.form));
    const w = C.S.wellness[C.today()] || {};
    put("recovery", w.readiness != null ? "Readiness " + Math.round(w.readiness) : "");
    const rn = document.querySelector('[data-sum="recovery"]'); if (rn) rn.style.color = w.readiness != null ? RG(w.readiness / 100) : "";
    put("intens", D.intensity && D.intensity.easyN ? Math.round(100 * (1 - D.intensity.easyHigh.length / D.intensity.easyN)) + " % locker" : "");
    put("year", nf(D.year.km) + " km");
    put("perf", D.testInfo ? "Test " + dS(D.test.d) : C.ftp() + " W FTP");
    put("bike", D.year.rides + " Fahrten");
    const cur = D.weeks[D.weeks.length - 1]; put("vol", cur ? hh(cur.h, 1) + " diese Woche" : "");
  }

  window.OS = { render, renderCoach, knobs, jump, isMobile, nf, placeKnob, segc };
})();
