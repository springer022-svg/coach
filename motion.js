/* Coach motion layer (18 Dec): small, reusable transitions for the whole app.
   Every helper falls back to the plain end state when motion is reduced, so nothing depends on an animation finishing.
   app.js and os.js call window.FX; the rest (tab bar, header, tilt, carousel, menus) wires itself here. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
  const phone = () => window.matchMedia("(max-width: 1023px)").matches;
  const narrow = () => window.matchMedia("(max-width: 699px)").matches; // bottom sheets; wider screens get the right drawer
  const ok = () => !calm.matches && document.documentElement.getAttribute("data-stand") !== "voll";
  const EASE = "cubic-bezier(.23, 1, .32, 1)", SPRING = "cubic-bezier(.34, 1.56, .64, 1)", DRAWER = "cubic-bezier(.32, .72, 0, 1)";
  const NS = "http://www.w3.org/2000/svg";
  function mk(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function svg(markup) { const t = document.createElement("template"); t.innerHTML = markup; return t.content.firstChild; } // constant markup only

  // where the last tap or click happened: wipes start there
  const last = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  document.addEventListener("pointerdown", (e) => { last.x = e.clientX; last.y = e.clientY; }, true);

  // things that should animate only the first time they show up in this session
  const seen = new Set();
  function first(key) { if (seen.has(key)) return false; seen.add(key); return true; }
  const values = new Map();
  function changed(key, v) { const o = values.get(key); values.set(key, v); return o !== v; }

  // ------------------------------------------------------------ text state swap (old text leaves upwards, new comes in from below)
  function textOf(node) { return node.querySelector(":scope > .ts-in") ? node._txt : node.textContent; }
  function swapText(node, text) {
    if (!node) return;
    text = String(text);
    const old = textOf(node);
    if (old === text) return;
    node._txt = text;
    if (!ok() || !old || !node.isConnected || !node.offsetParent) { node.textContent = text; return; }
    const cs = getComputedStyle(node);
    if (cs.position === "static") node.style.position = "relative";
    node.textContent = "";
    const inn = mk("span", "ts-in" + (/…$/.test(text) ? " shimmer" : ""), text), out = mk("span", "ts-out", old);
    out.setAttribute("aria-hidden", "true");
    const flex = /flex|grid/.test(cs.display);
    out.style.justifyContent = flex ? (cs.justifyContent === "normal" ? "flex-start" : cs.justifyContent) : cs.textAlign === "center" ? "center" : cs.textAlign === "right" || cs.textAlign === "end" ? "flex-end" : "flex-start";
    node.append(inn, out);
    const drop = () => { if (out.isConnected) out.remove(); };
    out.addEventListener("animationend", drop); setTimeout(drop, 700);
  }

  // ------------------------------------------------------------ word by word text reveal
  function words(node, text, key) {
    if (!node) return;
    text = String(text);
    if (!ok() || !changed(key || node.id, text)) { if (node.textContent !== text) { node.textContent = text; node.removeAttribute("aria-label"); } return; }
    node.textContent = "";
    node.setAttribute("aria-label", text);
    text.split(/(\s+)/).forEach((p, i) => {
      if (/^\s+$/.test(p)) { node.append(document.createTextNode(p)); return; }
      const w = mk("span", "w", p); w.setAttribute("aria-hidden", "true"); w.style.animationDelay = (i / 2) * 55 + "ms"; node.append(w);
    });
  }

  // ------------------------------------------------------------ number pop-in (each character springs in, once per new value)
  function pop(node, text, key) {
    if (!node) return node;
    text = String(text);
    if (!ok() || !changed(key, text)) { node.textContent = text; return node; }
    node.textContent = "";
    node.setAttribute("aria-label", text);
    [...text].forEach((ch, i) => { const s = mk("span", ch === " " ? "pn sp" : "pn", ch); s.setAttribute("aria-hidden", "true"); s.style.animationDelay = i * 38 + "ms"; node.append(s); });
    return node;
  }

  // ------------------------------------------------------------ odometer: digits roll to their new value
  const DIG = /[0-9]/;
  function odo(node, text) {
    if (!node) return;
    text = String(text);
    if (node._odo === text && node.querySelector(".od")) return;
    const prev = node._odo;
    node._odo = text;
    const same = prev != null && prev.length === text.length && [...prev].every((c, i) => DIG.test(c) === DIG.test(text[i]) && (DIG.test(c) || c === text[i]));
    if (!same || !node.querySelector(".od")) {
      node.textContent = "";
      const sr = mk("span", "sr", text), vis = mk("span", "od"); vis.setAttribute("aria-hidden", "true");
      for (const c of text) {
        if (!DIG.test(c)) { vis.append(mk("span", "od-x", c)); continue; }
        const col = mk("span", "od-c"), strip = mk("span", "od-s");
        for (let k = 0; k <= 10; k++) strip.append(mk("span", null, String(k % 10)));
        strip.style.transform = `translateY(${-+c * 100 / 11}%)`; strip._d = +c;
        col.append(strip); vis.append(col);
      }
      node.append(sr, vis);
      return;
    }
    node.querySelector(".sr").textContent = text;
    const strips = node.querySelectorAll(".od-s");
    let k = 0;
    [...text].forEach((c) => {
      if (!DIG.test(c)) return;
      const s = strips[k++], from = s._d, to = +c;
      if (from === to) return;
      s._d = to;
      const at = (i) => `translateY(${-i * 100 / 11}%)`;
      if (!ok()) { s.style.transition = "none"; s.style.transform = at(to); return; }
      if (from === 9 && to === 0) {          // counting up past 9: roll on to the second 0, then jump back to the first
        s.style.transition = ""; s.style.transform = at(10);
        const snap = () => { s.removeEventListener("transitionend", snap); if (s._d === 0) { s.style.transition = "none"; s.style.transform = at(0); void s.offsetWidth; s.style.transition = ""; } };
        s.addEventListener("transitionend", snap);
      } else if (from === 0 && to === 9) {   // counting down past 0: start from the second 0, roll back one step
        s.style.transition = "none"; s.style.transform = at(10); void s.offsetWidth; s.style.transition = ""; s.style.transform = at(9);
      } else { s.style.transition = ""; s.style.transform = at(to); }
    });
  }

  // ------------------------------------------------------------ text decode (letters scramble, then settle left to right)
  const GLYPHS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghkmnpqrstuvwxyz0123456789%+–";
  function decode(node, text) {
    if (!node) return;
    text = String(text);
    if (node._dec === text) return;
    node._dec = text;
    cancelAnimationFrame(node._decRaf);
    if (!ok() || !node.textContent || node.textContent === "…") { node.textContent = text; return; }
    const t0 = performance.now(), dur = Math.min(1100, 320 + text.length * 22);
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur), fixed = Math.floor(p * text.length);
      let s = text.slice(0, fixed);
      for (let i = fixed; i < text.length; i++) s += /\s/.test(text[i]) ? text[i] : GLYPHS[(Math.random() * GLYPHS.length) | 0];
      node.textContent = s;
      if (p < 1) node._decRaf = requestAnimationFrame(step); else node.textContent = text;
    };
    node._decRaf = requestAnimationFrame(step);
  }

  // ------------------------------------------------------------ icon swap (old icon shrinks and blurs out, new one springs in)
  function swapIcon(path, d) {
    if (!path || path.getAttribute("d") === d && !path._next) return;
    if (!ok() || !path.isConnected) { path.setAttribute("d", d); return; }
    const host = path.ownerSVGElement || path;
    path._next = d;
    if (path._busy) return;
    path._busy = true;
    host.animate([{ transform: "scale(1)", opacity: 1 }, { transform: "scale(.4)", opacity: 0 }], { duration: 110, easing: "ease-in", fill: "forwards" }).finished.then(() => {
      path.setAttribute("d", path._next); path._next = null; path._busy = false;
      host.animate([{ transform: "scale(.4)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], { duration: 340, easing: SPRING, fill: "forwards" });
    }).catch(() => { path.setAttribute("d", path._next || d); path._busy = false; });
  }

  // ------------------------------------------------------------ error shake, delete collapse, input dissolve
  function shake(node) {
    if (!node) return;
    node.classList.remove("err-flash"); void node.offsetWidth; node.classList.add("err-flash");
    setTimeout(() => node.classList.remove("err-flash"), 900);
    if (!ok()) return;
    node.animate([{ transform: "translateX(0)" }, { transform: "translateX(-9px)" }, { transform: "translateX(8px)" }, { transform: "translateX(-6px)" }, { transform: "translateX(4px)" }, { transform: "translateX(-2px)" }, { transform: "translateX(0)" }], { duration: 440, easing: "ease-out" });
    if (navigator.vibrate) try { navigator.vibrate(30); } catch (e) { /* ignore */ }
  }
  function collapse(node) {
    if (!node || !ok()) return Promise.resolve();
    const cs = getComputedStyle(node), h = node.offsetHeight;
    node.style.overflow = "hidden"; node.style.pointerEvents = "none";
    const a = node.animate([
      { height: h + "px", opacity: 1, transform: "scale(1)", marginTop: cs.marginTop, marginBottom: cs.marginBottom, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, offset: 0 },
      { height: h + "px", opacity: 0, transform: "scale(.94)", marginTop: cs.marginTop, marginBottom: cs.marginBottom, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, offset: .45 },
      { height: "0px", opacity: 0, transform: "scale(.94)", marginTop: "0px", marginBottom: "0px", paddingTop: "0px", paddingBottom: "0px", offset: 1 }
    ], { duration: 420, easing: EASE, fill: "forwards" });
    return a.finished.catch(() => {});
  }
  function dissolve(input, was) {
    if (!input) return;
    const text = was != null ? was : input.value;
    input.value = "";
    if (!ok() || !text.trim() || !input.isConnected) return;
    const r = input.getBoundingClientRect(), cs = getComputedStyle(input);
    const o = mk("div", "dissolve");
    o.setAttribute("aria-hidden", "true");
    Object.assign(o.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px", font: cs.font, lineHeight: cs.lineHeight, letterSpacing: cs.letterSpacing,
      paddingTop: cs.paddingTop, paddingRight: cs.paddingRight, paddingBottom: cs.paddingBottom, paddingLeft: cs.paddingLeft, borderWidth: cs.borderTopWidth, color: cs.color });
    [...text].forEach((ch) => {
      if (ch === "\n") { o.append(document.createElement("br")); return; }
      const s = mk("span", null, ch);
      s.style.setProperty("--dx", (Math.random() * 36 - 18).toFixed(1) + "px");
      s.style.setProperty("--dy", (-8 - Math.random() * 26).toFixed(1) + "px");
      s.style.setProperty("--rz", (Math.random() * 40 - 20).toFixed(0) + "deg");
      s.style.animationDelay = (Math.random() * 220).toFixed(0) + "ms";
      o.append(s);
    });
    document.body.append(o);
    input.classList.add("dissolving");
    setTimeout(() => { o.remove(); input.classList.remove("dissolving"); }, 1000);
  }

  // ------------------------------------------------------------ confetti burst
  const CONF = ["#85CED1", "#BFE0DF", "#F0EEE9", "#FFFFFF", "#A9DADB", "#E7C79C"];
  function confetti(x, y, n) {
    if (!ok()) return;
    if (x == null) { x = window.innerWidth / 2; y = window.innerHeight * 0.35; }
    const c = mk("canvas", "confetti"), dpr = Math.min(2, window.devicePixelRatio || 1), W = window.innerWidth, H = window.innerHeight;
    c.width = W * dpr; c.height = H * dpr; c.setAttribute("aria-hidden", "true");
    document.body.append(c);
    const g = c.getContext("2d"); g.scale(dpr, dpr);
    const P = Array.from({ length: n || 140 }, () => {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1, v = 7 + Math.random() * 10;
      return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.35, w: 5 + Math.random() * 6, h: 8 + Math.random() * 8,
        c: CONF[(Math.random() * CONF.length) | 0], round: Math.random() < 0.3, t: 0, life: 90 + Math.random() * 60, wob: Math.random() * 10 };
    });
    let alive = true, frames = 0;
    const tick = () => {
      g.clearRect(0, 0, W, H);
      alive = false; frames++;
      for (const p of P) {
        p.t++; if (p.t > p.life) continue;
        alive = true;
        p.vy += 0.32; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx + Math.sin((p.t + p.wob) / 6) * 0.6; p.y += p.vy; p.r += p.vr;
        g.save(); g.globalAlpha = Math.max(0, 1 - Math.max(0, p.t - p.life * 0.7) / (p.life * 0.3));
        g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c;
        if (p.round) { g.beginPath(); g.arc(0, 0, p.w / 2, 0, Math.PI * 2); g.fill(); }
        else { const sq = Math.abs(Math.cos(p.t / 7)); g.fillRect(-p.w / 2, -p.h * sq / 2, p.w, p.h * sq); }
        g.restore();
      }
      if (alive && frames < 400) requestAnimationFrame(tick); else c.remove();
    };
    requestAnimationFrame(tick);
    if (navigator.vibrate) try { navigator.vibrate([15, 40, 15]); } catch (e) { /* ignore */ }
  }
  function confettiFrom(node) { if (!node) return confetti(); const r = node.getBoundingClientRect(); confetti(r.left + r.width / 2, r.top + Math.min(r.height / 2, 80)); }

  // ------------------------------------------------------------ circular wipe (dark mode wipe into the night screens)
  function wipe(color, x, y) {
    if (!ok()) return Promise.resolve(null);
    x = x == null ? last.x : x; y = y == null ? last.y : y;
    const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)) + 8;
    const w = mk("div", "wipe"); w.style.background = color; w.setAttribute("aria-hidden", "true");
    document.body.append(w);
    // 60 fps: a round disc that scales up (GPU) instead of a growing clip-path (repainted every frame)
    Object.assign(w.style, { left: x - r + "px", top: y - r + "px", width: 2 * r + "px", height: 2 * r + "px", right: "auto", bottom: "auto", borderRadius: "50%", willChange: "transform" });
    const a = w.animate([{ transform: "scale(0.001)" }, { transform: "scale(1)" }], { duration: 620, easing: "cubic-bezier(.65, 0, .35, 1)", fill: "forwards" });
    return a.finished.then(() => w, () => w);
  }
  function unwipe(w) {
    if (!w) return;
    w.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 360, easing: "ease", fill: "forwards" }).finished.then(() => w.remove(), () => w.remove());
  }

  // ------------------------------------------------------------ toast stack
  const CHECK = '<svg class="t-ck" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M7.5 12.5l3 3 6-6.5"/></svg>';
  const ICONS = {
    ok: CHECK,
    warn: '<svg class="t-wn" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 7.5v5.5M12 16.5v.01"/></svg>',
    act: '<svg class="t-ac" viewBox="0 0 24 24"><path d="M3 12h4l2-5 4 10 2-5h6"/></svg>',
    info: '<svg class="t-in" viewBox="0 0 24 24"><path d="M12 3c.6 4.6 3.4 7.4 8 8-4.6.6-7.4 3.4-8 8-.6-4.6-3.4-7.4-8-8 4.6-.6 7.4-3.4 8-8z"/></svg>'
  };
  const stack = [];
  let hoverStack = false;
  // every message is kept for the bell (iOS Notification Center), newest first
  const NOTES = "coach.notes";
  function notes() { try { return JSON.parse(localStorage.getItem(NOTES) || "[]"); } catch (e) { return []; } }
  function keepNote(text, kind, id) {
    const all = notes(); all.unshift({ text, kind, id: id || null, at: Date.now(), seen: false });
    try { localStorage.setItem(NOTES, JSON.stringify(all.slice(0, 30))); } catch (e) { /* full */ }
    const dot = $("bell-dot"); if (dot) dot.classList.remove("hidden");
  }
  function ago(t) { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "now" : m < 60 ? m + "m ago" : m < 24 * 60 ? Math.round(m / 60) + "h ago" : new Date(t).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }); }
  function renderNotes(box, onOpen) {
    if (!box) return;
    box.textContent = "";
    const all = notes().filter((n) => Date.now() - n.at < 7 * 864e5);
    const clock = () => { const d = new Date(); if ($("nc-date")) $("nc-date").textContent = d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }); if ($("nc-time")) $("nc-time").textContent = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }); };
    clock();
    if (!all.length) { box.append(mk("p", "nc-empty", "No notifications")); return; }
    const today = new Date().toDateString();
    let grp = "";
    all.forEach((n, i) => {
      const g = new Date(n.at).toDateString() === today ? "Today" : "Earlier";
      if (g !== grp) {
        grp = g;
        const h = mk("div", "nc-h"); h.append(mk("span", null, g));
        if (i === 0) { const c = mk("button", "nc-clear", "Clear"); c.type = "button"; c.addEventListener("click", () => { localStorage.removeItem(NOTES); Promise.all([...box.querySelectorAll(".nc-n")].map(collapse)).then(() => renderNotes(box, onOpen)); }); h.append(c); }
        box.append(h);
      }
      const card = mk(n.id ? "button" : "div", "nc-n k-" + n.kind + (n.seen ? "" : " new"));
      if (n.id) { card.type = "button"; card.addEventListener("click", () => onOpen && onOpen(n.id)); }
      card.style.animationDelay = Math.min(i, 8) * 40 + "ms";
      const ic = svg(ICONS[n.kind] || ICONS.info); ic.classList.add("nc-ic");
      const top = mk("div", "nc-top"); top.append(mk("b", null, "Coach"), mk("small", null, ago(n.at)));
      const body = mk("div", "nc-b"); body.append(top, mk("span", null, n.text));
      card.append(ic, body); box.append(card);
    });
    const marked = notes().map((n) => Object.assign(n, { seen: true }));
    try { localStorage.setItem(NOTES, JSON.stringify(marked)); } catch (e) { /* full */ }
    const dot = $("bell-dot"); if (dot) dot.classList.add("hidden");
  }
  function toastBox() {
    let box = $("toasts");
    if (!box) {
      box = mk("ol", "toasts"); box.id = "toasts"; box.setAttribute("aria-live", "polite"); box.setAttribute("aria-label", "Messages");
      box.addEventListener("pointerenter", () => { hoverStack = true; layout(); });
      box.addEventListener("pointerleave", () => { hoverStack = false; layout(); });
      document.body.append(box);
    }
    return box;
  }
  function layout() {
    const top = phone(), live = stack.filter((t) => !t.gone);
    let y = 0;
    live.forEach((t, i) => {
      const n = t.node, h = n.offsetHeight;
      n.classList.toggle("behind", i > 0 && !hoverStack);
      n.style.zIndex = String(100 - i);
      let ty, sc, op;
      if (hoverStack) { ty = (top ? y : -y); sc = 1; op = i < 4 ? 1 : 0; y += h + 8; }
      else { ty = (top ? 1 : -1) * Math.min(i, 2) * 10; sc = 1 - Math.min(i, 3) * 0.05; op = i < 3 ? 1 : 0; }
      n.style.setProperty("--ty", ty + "px"); n.style.setProperty("--sc", String(sc)); n.style.opacity = String(op);
      n.style.pointerEvents = op ? "" : "none";
    });
    if (!hoverStack && live[0]) { const h0 = live[0].node.offsetHeight; for (const t of live.slice(1)) t.node.style.setProperty("--h0", h0 + "px"); }
  }
  function dismiss(t) {
    if (t.gone) return;
    t.gone = true; clearTimeout(t.timer);
    t.node.classList.add("t-exit");
    const rm = () => { t.node.remove(); const i = stack.indexOf(t); if (i >= 0) stack.splice(i, 1); };
    if (ok()) setTimeout(rm, 360); else rm();
    layout();
  }
  function toast(text, opt) {
    opt = opt || {};
    const box = toastBox(), kind = opt.kind || "info";
    if (opt.keep !== false) keepNote(text, kind, opt.id);
    const li = mk("li", "toast2 k-" + kind + " t-enter");
    const body = mk(opt.onClick ? "button" : "div", "t-b");
    if (opt.onClick) body.type = "button";
    body.append(svg(ICONS[kind] || ICONS.info), mk("span", "t-tx", text));
    if (opt.onClick) body.append(mk("span", "t-go", "Open"));
    li.append(body);
    const t = { node: li, gone: false, timer: null };
    body.addEventListener("click", () => { if (opt.onClick) opt.onClick(); dismiss(t); });
    // swipe a toast away (up on the phone, sideways on a Mac)
    let sx = 0, sy = 0, drag = false;
    li.addEventListener("pointerdown", (e) => { sx = e.clientX; sy = e.clientY; drag = true; });
    li.addEventListener("pointerup", (e) => { if (!drag) return; drag = false; if (sy - e.clientY > 30 || Math.abs(e.clientX - sx) > 70) { e.preventDefault(); dismiss(t); } });
    li.addEventListener("pointercancel", () => { drag = false; });
    stack.unshift(t);
    box.prepend(li);
    // only the newest few stay; the rest leave
    stack.filter((x) => !x.gone).slice(4).forEach(dismiss);
    layout();
    requestAnimationFrame(() => requestAnimationFrame(() => li.classList.remove("t-enter")));
    const ms = opt.ms || (kind === "act" ? 9000 : 5200);
    const arm = () => { clearTimeout(t.timer); t.timer = setTimeout(() => { if (hoverStack) arm(); else dismiss(t); }, ms); };
    arm();
    if (opt.confetti) confetti();
    return t;
  }

  // ------------------------------------------------------------ sheets: close animation, layered drawer (phone), right drawer (Mac), push-down drawer (bell)
  function anyOpen() { return [...document.querySelectorAll(".sheet")].some((s) => !s.classList.contains("hidden") && !s._closing); }
  // iOS card sheets: the page behind first gets a clip the size of the screen (invisible), then shrinks back with
  // rounded corners; a second sheet pushes the first one back the same way.
  let order = 0, unlayer = 0;
  function setLayer() {
    const body = document.body, open = [...document.querySelectorAll(".sheet")].filter((s) => !s.classList.contains("hidden") && !s._closing).sort((a, b) => (a._order || 0) - (b._order || 0));
    const push = open.find((s) => s.classList.contains("top-drawer") && narrow());
    const layer = narrow() && open.length > 0 && !push && ok();
    if (!body.classList.contains("layered") && !body.classList.contains("pushed")) { body.style.setProperty("--sy", window.scrollY + "px"); body.style.setProperty("--vh", window.innerHeight + "px"); }
    if (layer || push) { clearTimeout(unlayer); body.classList.add("lprep"); }
    if (layer && !body.classList.contains("layered")) requestAnimationFrame(() => requestAnimationFrame(() => { if (body.classList.contains("lprep")) body.classList.add("layered"); }));
    if (!layer) body.classList.remove("layered");
    body.classList.toggle("pushed", !!push && ok());
    if (push) body.style.setProperty("--pd", Math.min(push.offsetHeight, window.innerHeight * 0.85) + "px");
    if (!layer && !push) { clearTimeout(unlayer); unlayer = setTimeout(() => { if (!body.classList.contains("layered") && !body.classList.contains("pushed")) body.classList.remove("lprep"); }, 520); }
    open.forEach((s, i) => s.classList.toggle("under", i < open.length - 1 && narrow()));
    body.classList.toggle("sheet-open", open.length > 0);
  }
  function show(node) {
    if (!node) return;
    node._closing = false; clearTimeout(node._hideT);
    node._order = ++order;
    node.style.removeProperty("transform"); node.style.removeProperty("transition");
    node.classList.remove("closing", "hidden");
    if (node.classList.contains("sheet")) requestAnimationFrame(setLayer);
  }
  function hide(node) {
    if (!node || node.classList.contains("hidden") || node._closing) return;
    if (!ok()) { node.classList.add("hidden"); if (node.classList.contains("sheet")) setLayer(); return; }
    node._closing = true;
    node.classList.add("closing");
    if (node.classList.contains("sheet")) setLayer();
    node._hideT = setTimeout(() => { if (!node._closing) return; node._closing = false; node.classList.remove("closing", "under"); node.classList.add("hidden"); node.style.removeProperty("transform"); node.style.removeProperty("transition"); }, 300);
  }

  // ---- iOS interactive dismissal: pull a sheet down by its grabber (the bell drawer up, the side drawer left)
  function dragDismiss() {
    let d = null;
    document.addEventListener("pointerdown", (e) => {
      const g = e.target.closest(".sheet .grab, .sheet .nc-clock"); if (!g || !narrow()) return;
      const sh = g.closest(".sheet"); if (sh._closing) return;
      d = { sh, y0: e.clientY, t0: performance.now(), up: sh.classList.contains("top-drawer"), dy: 0, id: e.pointerId };
      sh.style.transition = "none"; document.body.classList.add("sheet-drag");
      try { g.setPointerCapture(e.pointerId); } catch (x) { /* fine */ }
    });
    document.addEventListener("pointermove", (e) => {
      if (!d || e.pointerId !== d.id) return;
      let dy = e.clientY - d.y0; if (d.up) dy = -dy;
      d.dy = dy > 0 ? dy : dy / 4; // rubber band the wrong way
      d.sh.style.transform = `translateY(${(d.up ? -1 : 1) * d.dy}px)`;
      $("app").style.setProperty("--drag", String(Math.max(0, Math.min(1, d.dy / 400))));
    });
    const end = (e) => {
      if (!d || (e && e.pointerId !== d.id)) return;
      const { sh, dy, t0 } = d; d = null;
      const v = dy / Math.max(1, performance.now() - t0);
      $("app").style.removeProperty("--drag"); document.body.classList.remove("sheet-drag");
      sh.style.transition = "transform .45s " + DRAWER;
      if (dy > 120 || (dy > 30 && v > 0.6)) {
        const sw = sh.id === "swap-sheet";
        if (sw) { hide(sh); hide($("swap-scrim")); } else { document.querySelectorAll(".sheet").forEach(hide); hide($("scrim")); }
      } else sh.style.transform = "";
    };
    document.addEventListener("pointerup", end); document.addEventListener("pointercancel", end);
  }

  // ------------------------------------------------------------ swipe actions (swipe a row left to delete it)
  let swOpen = null;
  document.addEventListener("pointerdown", (e) => { if (swOpen && !swOpen.row.contains(e.target)) { const o = swOpen; swOpen = null; o.close(); } }, true);
  function swipe(row, onAction) {
    const fg = row.querySelector(".sw-row"); if (!fg) return;
    let x0 = 0, y0 = 0, dx = 0, on = false, locked = null, open = false;
    const W = 88;
    const set = (v, anim) => { fg.style.transition = anim ? "transform .35s " + EASE : "none"; fg.style.transform = v ? `translateX(${v}px)` : ""; row.style.setProperty("--sw", String(Math.min(1, Math.abs(v) / W))); };
    fg.addEventListener("pointerdown", (e) => { if (e.target.closest("button") || e.button > 0) return; x0 = e.clientX; y0 = e.clientY; dx = 0; on = true; locked = null; });
    fg.addEventListener("pointermove", (e) => {
      if (!on) return;
      const mx = e.clientX - x0, my = e.clientY - y0;
      if (locked == null && Math.hypot(mx, my) > 8) { locked = Math.abs(mx) > Math.abs(my) ? "x" : "y"; if (locked === "x") try { fg.setPointerCapture(e.pointerId); } catch (x) { /* fine */ } }
      if (locked !== "x") return;
      e.preventDefault();
      dx = Math.min(0, mx + (open ? -W : 0));
      if (dx < -W) dx = -W + (dx + W) * 0.85;
      set(dx, false);
      row.classList.toggle("sw-arm", dx < -row.offsetWidth * 0.5);
    });
    const end = () => {
      if (!on) return; on = false;
      if (locked !== "x") return;
      if (dx < -row.offsetWidth * 0.5) { set(-row.offsetWidth, true); setTimeout(() => onAction(), 180); return; }
      open = dx < -W * 0.5; set(open ? -W : 0, true); row.classList.remove("sw-arm");
      swOpen = open ? { row, close: () => { open = false; set(0, true); } } : null;
    };
    fg.addEventListener("pointerup", end); fg.addEventListener("pointercancel", end);
    const act = row.querySelector(".sw-act"); if (act) act.addEventListener("click", () => onAction());
  }

  // ------------------------------------------------------------ like button burst
  function burst(btn) {
    if (!ok() || !btn) return;
    const r = mk("span", "burst"); r.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 8; i++) { const d = mk("i"); d.style.setProperty("--a", i * 45 + "deg"); r.append(d); }
    btn.append(r); setTimeout(() => r.remove(), 700);
  }

  // ================================================================== self-wiring parts
  // ---- tab bar: one indicator that stretches from the old tab to the new one, and a compact bar while scrolling down
  function tabbar() {
    const bar = $("tabs"); if (!bar) return;
    const ind = mk("i", "tb-ind"); ind.setAttribute("aria-hidden", "true"); bar.prepend(ind); bar.classList.add("has-ind");
    let cur = null;
    const rect = (b) => ({ l: b.offsetLeft, w: b.offsetWidth });
    const place = (b, anim) => {
      if (!b || !b.offsetWidth) return;
      const to = rect(b), from = cur;
      ind.style.left = to.l + "px"; ind.style.width = to.w + "px";
      if (anim && from && ok() && (from.l !== to.l)) {
        // stretches from the old tab to the new one: moved and scaled from its final place, so nothing is laid out again
        const l = Math.min(from.l, to.l), r = Math.max(from.l + from.w, to.l + to.w), at = (x, w, y) => `translateX(${(x - to.l).toFixed(1)}px) scale(${(w / to.w).toFixed(4)}, ${y})`;
        ind.style.transformOrigin = "0 50%";
        ind.animate([{ transform: at(from.l, from.w, 1) }, { transform: at(l, r - l, 0.86), offset: 0.45 }, { transform: at(to.l, to.w, 1) }], { duration: 460, easing: "cubic-bezier(.3, .7, .2, 1)" });
      }
      cur = to;
    };
    const onBtn = () => bar.querySelector("button.on");
    new MutationObserver(() => { const b = onBtn(); if (!scrub && b && (!cur || cur.l !== b.offsetLeft)) place(b, true); }).observe(bar, { subtree: true, attributes: true, attributeFilter: ["class"] });
    // iOS 26: drag along the bar and the glass lens follows your finger; let go on a tab to open it
    let scrub = null;
    const btns = () => [...bar.querySelectorAll("button")];
    bar.addEventListener("pointerdown", (e) => {
      if (document.body.classList.contains("nav-compact") || e.button > 0) return;
      scrub = { x0: e.clientX, on: false, id: e.pointerId };
    });
    bar.addEventListener("pointermove", (e) => {
      if (!scrub || e.pointerId !== scrub.id) return;
      if (!scrub.on && Math.abs(e.clientX - scrub.x0) < 10) return;
      if (!scrub.on) { scrub.on = true; try { bar.setPointerCapture(e.pointerId); } catch (x) { /* fine */ } bar.classList.add("scrub"); }
      const r = bar.getBoundingClientRect(), w = cur ? cur.w : 60;
      const l = Math.max(8, Math.min(r.width - 8 - w, e.clientX - r.left - w / 2));
      scrub.l = l; ind.style.translate = (l - (cur ? cur.l : 0)).toFixed(1) + "px 0";
      const hit = btns().find((b) => { const x = e.clientX - r.left; return x >= b.offsetLeft && x < b.offsetLeft + b.offsetWidth; });
      btns().forEach((b) => b.classList.toggle("hover", b === hit));
    });
    const scrubEnd = (e) => {
      if (!scrub || e.pointerId !== scrub.id) return;
      const was = scrub.on, sl = scrub.l; scrub = null; ind.style.translate = "";
      if (!was) return;
      bar.classList.remove("scrub");
      const hit = bar.querySelector("button.hover"); btns().forEach((b) => b.classList.remove("hover"));
      e.preventDefault();
      if (hit && !hit.classList.contains("on")) { cur = { l: sl, w: cur ? cur.w : hit.offsetWidth }; hit.click(); }
      else { if (cur) cur = { l: sl, w: cur.w }; place(onBtn(), true); }
      bar._noClick = performance.now();
    };
    bar.addEventListener("pointerup", scrubEnd); bar.addEventListener("pointercancel", scrubEnd);
    // the bar shrinks to the active tab and back: one layout change, then only scale and opacity move
    const compact = (on) => {
      if (document.body.classList.contains("nav-compact") === on) return;
      document.body.classList.toggle("nav-compact", on);
      if (ok()) bar.animate([{ scale: on ? "1.35" : ".86", opacity: 0.2 }, { scale: "1", opacity: 1 }], { duration: 300, easing: "cubic-bezier(.2, .9, .25, 1.12)" });
    };
    // the click that ends a scrub, or a tap on the minimised pill, must not switch tabs
    document.addEventListener("click", (e) => {
      if (!bar.contains(e.target)) return;
      if (bar._noClick && performance.now() - bar._noClick < 400 && e.isTrusted) { bar._noClick = 0; e.stopPropagation(); e.preventDefault(); return; }
      if (document.body.classList.contains("nav-compact")) { e.stopPropagation(); e.preventDefault(); compact(false); }
    }, true);
    new ResizeObserver(() => place(onBtn(), false)).observe(bar);
    requestAnimationFrame(() => place(onBtn(), false));
    let lastY = window.scrollY, tick = 0, ltH = 0, lastP = "", lastZ = "";
    window.addEventListener("resize", () => { ltH = 0; }, { passive: true });
    const onScroll = () => {
      tick = 0;
      const y = window.scrollY, dy = y - lastY; lastY = y;
      document.body.classList.toggle("scrolled", y > 4);
      // iOS large title: 0 at the top, 1 once it has slid under the bar; pulling down past the top stretches it
      // 60 fps: only the bar and the title get the new values (not the whole page), and only when they change
      const lt = $("lt"), bar = $("bar");
      if (!ltH && lt && lt.offsetHeight) ltH = lt.offsetHeight;
      const p = Math.max(0, Math.min(1, y / (ltH || 64))).toFixed(3), z = (1 + Math.max(0, -y) / 500).toFixed(3);
      if (p !== lastP) { lastP = p; if (lt) lt.style.setProperty("--lt", p); if (bar) bar.style.setProperty("--lt", p); document.body.classList.toggle("lt-in", p > 0.85); }
      if (z !== lastZ && lt) { lastZ = z; lt.style.setProperty("--ltz", z); }
      if (!phone() || document.body.classList.contains("sheet-open")) return;
      if (y < 60 || dy < -8) compact(false);
      else if (dy > 8 && y > 120) compact(true);
    };
    window.addEventListener("scroll", () => { if (!tick) tick = requestAnimationFrame(onScroll); }, { passive: true });
    onScroll();
  }

  // ---- 3D tilt with a glare that follows the pointer (Mac), and a small press tilt on the phone
  const TILT = ".today-hero, .il, .mini, .coach-w, .raceday, .sharecard, #ride-list .ride-row, .dc";
  function tilt() {
    let curEl = null;
    const glare = (n) => { if (!n.querySelector(":scope > .glare")) { const g = mk("span", "glare"); g.setAttribute("aria-hidden", "true"); n.append(g); } };
    const apply = (n, e, max) => {
      const r = n.getBoundingClientRect(), px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
      const k = max / Math.max(1, Math.min(r.width, r.height) / 160); // big cards tilt less
      n.style.setProperty("--rx", (-py * k).toFixed(2) + "deg"); n.style.setProperty("--ry", (px * k).toFixed(2) + "deg");
      n.style.setProperty("--mx", ((px + 0.5) * 100).toFixed(1) + "%"); n.style.setProperty("--my", ((py + 0.5) * 100).toFixed(1) + "%");
    };
    const reset = (n) => { if (!n) return; n.classList.remove("tilting"); n.style.removeProperty("--rx"); n.style.removeProperty("--ry"); };
    document.addEventListener("pointermove", (e) => {
      if (!ok() || e.pointerType !== "mouse" || !fine.matches) return;
      const n = e.target.closest(TILT);
      if (n !== curEl) { reset(curEl); curEl = n; }
      if (!n) return;
      glare(n); n.classList.add("tilting"); apply(n, e, 7);
    }, { passive: true });
    document.addEventListener("pointerleave", () => { reset(curEl); curEl = null; });
    // phone: lean toward the finger while it is down
    document.addEventListener("pointerdown", (e) => {
      if (!ok() || e.pointerType === "mouse") return;
      const n = e.target.closest(".today-hero, .il, .mini, .coach-w"); if (!n || e.target.closest(".th-btn, .il-r, .th-done")) return;
      glare(n); n.classList.add("tilting", "touch"); apply(n, e, 4);
      const up = () => { n.classList.remove("touch"); reset(n); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); };
      window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
    }, { passive: true });
  }

  // ---- carousel depth for the recent rides on the phone
  function carousel() {
    const box = $("ride-list"); if (!box) return;
    let raf = 0;
    const run = () => {
      raf = 0;
      if (getComputedStyle(box).overflowX !== "auto") { for (const c of box.children) c.style.removeProperty("--d"); return; }
      const r = box.getBoundingClientRect(), mid = r.left + r.width / 2;
      for (const c of box.children) { const b = c.getBoundingClientRect(); const d = Math.min(1, Math.abs(b.left + b.width / 2 - mid) / (b.width || 1)); c.style.setProperty("--d", d.toFixed(3)); }
    };
    const req = () => { if (!raf) raf = requestAnimationFrame(run); };
    box.addEventListener("scroll", req, { passive: true });
    window.addEventListener("resize", req);
    new MutationObserver(req).observe(box, { childList: true });
    new ResizeObserver(req).observe(box);
  }

  // ---- checkboxes: every toggle gets a box whose check is drawn when it turns on
  const BOX = '<svg class="cbx" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="2.5" width="19" height="19" rx="6"/><path d="M7 12.5l3.3 3.3L17 9"/></svg>';
  function decorate(t) {
    if (!t.querySelector(":scope > .cbx")) t.prepend(svg(BOX));
    const on = t.classList.contains("on");
    if (t.getAttribute("aria-pressed") !== String(on)) {
      const was = t.hasAttribute("aria-pressed");
      t.setAttribute("aria-pressed", String(on));
      if (was && on && ok()) { t.classList.remove("just"); void t.offsetWidth; t.classList.add("just"); }
    }
  }
  function toggles() {
    document.querySelectorAll(".toggle").forEach(decorate);
    new MutationObserver((ms) => {
      const todo = new Set();
      for (const m of ms) {
        const t = m.target;
        if (t.nodeType === 1 && t.classList.contains("toggle")) todo.add(t);
        for (const n of m.addedNodes || []) if (n.nodeType === 1) { if (n.classList.contains("toggle")) todo.add(n); n.querySelectorAll && n.querySelectorAll(".toggle").forEach((x) => todo.add(x)); }
      }
      todo.forEach(decorate);
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  }

  // ---- shimmer on status lines while something loads
  function shimmerLines() {
    for (const id of ["status", "sync-line"]) {
      const n = $(id); if (!n) continue;
      const set = () => n.classList.toggle("shimmer", /…\s*$/.test(n.textContent));
      new MutationObserver(set).observe(n, { childList: true, characterData: true, subtree: true }); set();
    }
  }

  // ---- popovers: the ⋯ menu morphs out of its button, the serif side drawer, the gooey plus
  let openPop = null;
  function closePop(focusBack) {
    const p = openPop; if (!p) return; openPop = null;
    p.panel.classList.remove("open"); p.btn.setAttribute("aria-expanded", "false");
    if (p.scrim) hide(p.scrim);
    document.body.classList.remove(p.bodyCls || "_");
    if (p.onClose) p.onClose();
    const done = () => { if (!p.panel.classList.contains("open")) p.panel.classList.add("hidden"); };
    if (ok()) setTimeout(done, p.ms || 320); else done();
    if (focusBack) p.btn.focus({ preventScroll: true });
  }
  function openPopover(p) {
    if (openPop) { const same = openPop.panel === p.panel; closePop(); if (same) return; }
    openPop = p;
    p.panel.classList.remove("hidden"); void p.panel.offsetWidth; p.panel.classList.add("open");
    p.btn.setAttribute("aria-expanded", "true");
    if (p.scrim) show(p.scrim);
    document.body.style.setProperty("--sy", window.scrollY + "px");
    if (p.bodyCls) document.body.classList.add(p.bodyCls);
    if (p.onOpen) p.onOpen();
    const f = p.panel.querySelector("button, a, input"); if (f) setTimeout(() => f.focus({ preventScroll: true }), 40);
  }
  function popovers() {
    const menuBtn = $("open-settings"), menu = $("menu");
    if (menuBtn && menu) {
      menuBtn.setAttribute("aria-haspopup", "menu"); menuBtn.setAttribute("aria-expanded", "false");
      menuBtn.addEventListener("click", () => {
        const r = menuBtn.getBoundingClientRect();
        menu.style.top = r.top + "px"; menu.style.right = (window.innerWidth - r.right) + "px";
        openPopover({ panel: menu, btn: menuBtn, ms: 300 });
      });
      menu.addEventListener("click", (e) => { if (e.target.closest("button")) closePop(); });
      menu.addEventListener("keydown", (e) => {
        const items = [...menu.querySelectorAll("button")], i = items.indexOf(document.activeElement);
        if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
        if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      });
    }
    const dBtn = $("menu-m"), drawer = $("drawer"), dScrim = $("drawer-scrim");
    if (dBtn && drawer) {
      dBtn.setAttribute("aria-expanded", "false");
      dBtn.addEventListener("click", () => {
        const tab = document.body.dataset.tab;
        drawer.querySelectorAll("[data-tab]").forEach((a) => a.classList.toggle("on", a.dataset.tab === tab));
        openPopover({ panel: drawer, btn: dBtn, scrim: dScrim, bodyCls: "drawn", ms: 420 });
      });
      drawer.addEventListener("click", (e) => {
        const b = e.target.closest("button"); if (!b) return;
        closePop();
        if (b.dataset.tab) { const t = document.querySelector(`#tabs button[data-tab="${b.dataset.tab}"]`); if (t) t.click(); }
      });
      if (dScrim) dScrim.addEventListener("click", () => closePop(true));
    }
    const fab = $("fab"), fabBtn = $("fab-main");
    if (fab && fabBtn) {
      fabBtn.addEventListener("click", () => {
        const open = !fab.classList.contains("open");
        fab.classList.toggle("open", open); fabBtn.setAttribute("aria-expanded", String(open));
        fabBtn.setAttribute("aria-label", open ? "Close quick add" : "Quick add");
        fab.querySelectorAll(".fab-i").forEach((b) => { b.tabIndex = open ? 0 : -1; });
      });
      fab.addEventListener("click", (e) => { const b = e.target.closest(".fab-i"); if (b) { fab.classList.remove("open"); fabBtn.setAttribute("aria-expanded", "false"); fab.querySelectorAll(".fab-i").forEach((x) => { x.tabIndex = -1; }); } });
      document.addEventListener("pointerdown", (e) => { if (fab.classList.contains("open") && !fab.contains(e.target)) fabBtn.click(); });
      fab.querySelectorAll(".fab-i").forEach((b) => { b.tabIndex = -1; });
    }
    document.addEventListener("pointerdown", (e) => { if (openPop && !openPop.panel.contains(e.target) && !openPop.btn.contains(e.target) && !(openPop.scrim && openPop.scrim.contains(e.target))) closePop(); });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (openPop) { e.stopPropagation(); closePop(true); }
      else if (fab && fab.classList.contains("open")) fabBtn.click();
    }, true);
  }

  // ---- side drawer: drag it back to the left to close, swipe in from the left edge to open
  function drawerGestures() {
    const dr = $("drawer"), btn = $("menu-m"); if (!dr || !btn) return;
    let g = null;
    document.addEventListener("pointerdown", (e) => {
      if (!phone() || e.pointerType === "mouse") return;
      const open = dr.classList.contains("open");
      if (open && dr.contains(e.target)) g = { open: true, x0: e.clientX, y0: e.clientY, dx: 0, lock: null };
      else if (!open && e.clientX < 18 && !document.body.classList.contains("sheet-open") && !document.body.classList.contains("mo-lock") && !openPop) g = { open: false, x0: e.clientX, y0: e.clientY, dx: 0, lock: null };
    }, true);
    document.addEventListener("pointermove", (e) => {
      if (!g) return;
      const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
      if (g.lock == null && Math.hypot(dx, dy) > 10) g.lock = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (g.lock !== "x") return;
      const w = dr.offsetWidth || 320;
      if (!g.open && !g.shown) { g.shown = true; dr.classList.remove("hidden"); dr.style.transition = "none"; }
      dr.style.transition = "none";
      const x = g.open ? Math.min(0, dx) : Math.min(0, -w + dx);
      g.dx = dx; dr.style.transform = `translateX(${x}px)`;
    }, { passive: true });
    const end = () => {
      if (!g) return;
      const s = g; g = null;
      if (s.lock !== "x") { if (s.shown) dr.classList.add("hidden"); return; }
      dr.style.transition = ""; dr.style.transform = "";
      if (s.open) { if (s.dx < -80) closePop(); }
      else if (s.dx > 80) { dr.classList.add("hidden"); btn.click(); }
      else dr.classList.add("hidden");
    };
    document.addEventListener("pointerup", end, true); document.addEventListener("pointercancel", end, true);
  }

  // ---- tab change: the new page drops in
  function pageDrop() {
    new MutationObserver(() => {
      let i = 0;
      document.querySelectorAll("section.sec.enter").forEach((s) => { if (!s.classList.contains("off")) s.style.setProperty("--i", String(i++)); });
    }).observe($("main") || document.body, { subtree: true, attributes: true, attributeFilter: ["class"] });
  }

  // ---- skeletons: shown until the first data arrives
  function skeleton(on) {
    const b = document.body;
    if (on) { b.classList.add("skel"); return; }
    if (!b.classList.contains("skel")) return;
    b.classList.remove("skel");
    if (ok()) { b.classList.add("unskel"); setTimeout(() => b.classList.remove("unskel"), 900); }
  }

  function init() {
    tabbar(); tilt(); carousel(); toggles(); shimmerLines(); popovers(); pageDrop(); dragDismiss(); drawerGestures();
    window.addEventListener("resize", () => { if (anyOpen()) setLayer(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();

  window.FX = { ok, first, changed, swapText, words, pop, odo, decode, swapIcon, shake, collapse, dissolve, confetti, confettiFrom, wipe, unwipe, toast, renderNotes, show, hide, setLayer, swipe, burst, skeleton, closePop, last };
})();
