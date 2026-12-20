/* Sunrise: the canvas sky behind the morning routine.
   intro():  dark pre-dawn sky, a glass sun peeking over the hills. Drag it up (or tap it) and the sky turns to
             dawn; the sun is a lens that shows "Good morning, Max." refracted with colour fringes. Let go high
             enough and it settles: the lens relaxes into plain text, the sun floats up and shrinks.
   burst():  the routines pop out of the sun as little glass bubbles and fly into their widgets.
   board():  behind the widget board the sun sits in the header and climbs with every routine done.
   finale(): all done, rays.
   Only transform-free canvas drawing; frames are drawn only while something moves. */
(function () {
  "use strict";
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  const SANS = '-apple-system, "SF Pro Display", system-ui, sans-serif';
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const easeInOut = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const backOut = (t) => { const c1 = 1.4, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const mix = (a, b, t) => { const x = hex(a), y = hex(b); return `rgb(${Math.round(lerp(x[0], y[0], t))},${Math.round(lerp(x[1], y[1], t))},${Math.round(lerp(x[2], y[2], t))})`; };

  // sky at sun progress 0 (night), .55 (dawn), 1 (morning): top, middle, horizon
  const SKY = [
    [0, "#07060A", "#0A0807", "#100C0A"],
    [0.55, "#0B0907", "#1A120C", "#3A2618"],
    [1, "#0D0A08", "#1E1610", "#46321F"]
  ];
  function skyAt(p) {
    p = clamp(p, 0, 1);
    const i = p < SKY[1][0] ? 0 : 1, a = SKY[i], b = SKY[i + 1], t = (p - a[0]) / (b[0] - a[0]);
    return [mix(a[1], b[1], t), mix(a[2], b[2], t), mix(a[3], b[3], t)];
  }

  // seeded random so stars and hills stay put between frames and visits
  function rng(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }

  function create(canvas, opts) {
    opts = opts || {};
    const ctx = canvas.getContext("2d");
    let W = 0, H = 0, dpr = 1, raf = 0, alive = true;
    const S = {
      mode: "idle", // idle | drag | rising | risen | board
      p: 0, sx: 0, sy: 0, R: 120, y0: 0, y1: 0,
      lensK: 1, textA: 1, textLight: 0, glow: 0, stars: 1, day: 0, rays: 0, raySpin: 0,
      t: 0, hint: 1
    };
    const anims = [];
    let stars = [], hillA = [], hillB = [], chans = null, bubbles = [];
    const lens = document.createElement("canvas"), lctx = lens.getContext("2d");
    // the sky is a smooth gradient: drawn on a quarter-size canvas behind this one and only when it changes
    const sky = document.createElement("canvas"), sctx = sky.getContext("2d");
    sky.className = "ri-skylo"; sky.setAttribute("aria-hidden", "true");
    canvas.parentNode.insertBefore(sky, canvas);
    let skyKey = "";
    // sprites made once per size: sun body, glass overlay, glow
    let sunImg = null, glassImg = null, glowImg = null;
    let greeting = opts.greeting || ["Good morning, ", "Max."];
    let textBox = { x: 0, y: 0, size: 38 };
    let boardAnchor = null; // () => {x, y, r} in css px

    function layout() {
      const r = canvas.getBoundingClientRect();
      W = Math.max(1, r.width); H = Math.max(1, r.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      S.R = Math.min(W * 0.36, H * 0.2, 168);
      S.y0 = H * 0.86 + S.R * 0.18;
      textBox.size = Math.round(clamp(W * 0.094, 28, 46));
      textBox.x = W / 2; textBox.y = Math.round(H * 0.42);
      S.y1 = textBox.y;
      if (S.mode === "idle") { S.sx = W / 2; S.sy = S.y0; }
      const rnd = rng(7);
      stars = Array.from({ length: Math.round(W * H / 3200) }, () => ({ x: rnd() * W, y: rnd() * H * 0.72, r: 0.4 + rnd() * 1.1, ph: rnd() * 6.28, sp: 0.6 + rnd() * 1.6 }));
      const hill = (base, amp, seed) => { const rr = rng(seed), k = [rr() * 3, rr() * 3, rr() * 3]; const pts = []; for (let i = 0; i <= 48; i++) { const x = i / 48; pts.push([x * W, base - amp * (0.55 * Math.sin(x * 2.1 + k[0]) + 0.3 * Math.sin(x * 5.3 + k[1]) + 0.15 * Math.sin(x * 11 + k[2]))]); } return pts; };
      hillA = hill(H * 0.87, H * 0.035, 11); hillB = hill(H * 0.93, H * 0.025, 29);
      buildText();
      lens.width = lens.height = Math.ceil(S.R * 2 * dpr);
      sky.width = Math.max(2, Math.round(W / 4)); sky.height = Math.max(2, Math.round(H / 4)); skyKey = "";
      buildSprites();
      kick();
    }

    // the greeting, drawn once per size into three tinted copies: multiplied on the bright sun they give
    // dark text where they overlap and colour fringes where the lens pulls them apart
    function buildText() {
      chans = ["#00FFFF", "#FF00FF", "#FFFF00"].map((col) => {
        const c = document.createElement("canvas"); c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
        const g = c.getContext("2d"); g.scale(dpr, dpr); g.fillStyle = col; drawGreeting(g, 1); return c;
      });
    }
    function greetFont(italic) { return `${italic ? "500" : "300"} ${textBox.size}px ${SANS}`; }
    function drawGreeting(g, a) {
      g.save(); g.globalAlpha = a; g.textBaseline = "middle";
      g.font = greetFont(false); const w1 = g.measureText(greeting[0]).width;
      g.font = greetFont(true); const w2 = g.measureText(greeting[1]).width;
      const x0 = textBox.x - (w1 + w2) / 2;
      g.font = greetFont(false); g.textAlign = "left"; g.fillText(greeting[0], x0, textBox.y);
      g.font = greetFont(true); g.fillText(greeting[1], x0 + w1, textBox.y);
      g.restore();
    }

    // ---------------------------------------------------------------- drawing
    const skyP = () => S.mode === "board" ? lerp(S.p, lerp(0.8, 1, S.day), S.bt) : S.p;
    function buildSprites() {
      const R = S.R, D = Math.ceil(R * 2 * dpr);
      sunImg = document.createElement("canvas"); sunImg.width = sunImg.height = D;
      sunFill(sunImg.getContext("2d"), D / 2, D / 2, D / 2);
      glassImg = document.createElement("canvas"); glassImg.width = glassImg.height = D;
      const g = glassImg.getContext("2d"), c = D / 2;
      let f = g.createRadialGradient(c, c, c * 0.72, c, c, c);
      f.addColorStop(0, "rgba(60,120,130,0)"); f.addColorStop(1, "rgba(60,120,130,.30)");
      g.fillStyle = f; g.fillRect(0, 0, D, D);
      f = g.createRadialGradient(c * 0.62, c * 0.5, 0, c * 0.62, c * 0.5, c * 0.55);
      f.addColorStop(0, "rgba(255,255,255,.5)"); f.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = f; g.fillRect(0, 0, D, D);
      g.lineWidth = 1.5 * dpr;
      for (const [col, dx] of [["rgba(255,120,150,.5)", -1.2], ["rgba(90,200,210,.6)", 1.2], ["rgba(255,255,255,.75)", 0]]) { g.strokeStyle = col; g.beginPath(); g.arc(c + dx * dpr, c, c - 1.2 * dpr, 0, 6.2832); g.stroke(); }
      glowImg = document.createElement("canvas"); glowImg.width = glowImg.height = 256;
      const h = glowImg.getContext("2d"); f = h.createRadialGradient(128, 128, 0, 128, 128, 128);
      f.addColorStop(0, "rgba(240,238,233,.7)"); f.addColorStop(0.18, "rgba(220,232,228,.45)"); f.addColorStop(0.45, "rgba(133,206,209,.16)"); f.addColorStop(1, "rgba(133,206,209,0)");
      h.fillStyle = f; h.fillRect(0, 0, 256, 256);
    }
    function drawSky() {
      const p = skyP(), key = p.toFixed(3);
      if (key !== skyKey) {
        skyKey = key;
        const [top, mid, bot] = skyAt(p), hh = sky.height;
        const g = sctx.createLinearGradient(0, 0, 0, hh);
        g.addColorStop(0, top); g.addColorStop(0.55, mid); g.addColorStop(0.9, bot); g.addColorStop(1, bot);
        sctx.fillStyle = g; sctx.fillRect(0, 0, sky.width, hh);
      }
      ctx.clearRect(0, 0, W, H);
      // stars fade out as the sun comes up
      const sa = S.stars * (1 - smooth(0.05, 0.75, p));
      if (sa > 0.01) {
        ctx.fillStyle = "#FFFFFF";
        for (const s of stars) {
          ctx.globalAlpha = sa * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(S.t * s.sp + s.ph))) * (1 - s.y / (H * 0.9));
          ctx.fillRect(s.x - s.r, s.y - s.r, s.r * 2, s.r * 2);
        }
        ctx.globalAlpha = 1;
      }
    }
    function sunPos() {
      if (S.mode !== "board" || !boardAnchor) return { x: S.sx, y: S.sy, r: S.R * S.rs };
      const a = boardAnchor(), t = { x: a.x, y: a.y + (1 - S.day) * a.r * 0.9, r: a.r * lerp(0.86, 1, S.day) };
      if (S.bt >= 1 || !S.from) return t;
      // coming from the intro: the sun glides from above the greeting into the header
      const e = S.bt;
      return { x: lerp(S.from.x, t.x, e), y: lerp(S.from.y, t.y, e) - Math.sin(e * Math.PI) * 30, r: lerp(S.from.r, t.r, e) };
    }
    function drawGlow(s, strength) {
      const r = s.r * (3.4 + 1.4 * strength);
      ctx.globalAlpha = clamp(strength / 1.4, 0, 1);
      ctx.drawImage(glowImg, s.x - r, s.y - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
    }
    function drawRays(s) {
      if (S.rays <= 0.01) return;
      ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(S.raySpin);
      const n = 14, len = Math.max(W, H) * 0.8;
      const g = ctx.createRadialGradient(0, 0, s.r, 0, 0, len);
      g.addColorStop(0, `rgba(240,238,233,${0.4 * S.rays})`); g.addColorStop(1, "rgba(133,206,209,0)");
      ctx.fillStyle = g;
      for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, w = 0.07; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, len, a - w, a + w); ctx.closePath(); ctx.fill(); }
      ctx.restore();
    }
    function sunFill(g, cx, cy, r) {
      const f = g.createRadialGradient(cx - r * 0.25, cy - r * 0.3, r * 0.05, cx, cy, r);
      f.addColorStop(0, "#FFF9EE"); f.addColorStop(0.45, "#F5EEE2"); f.addColorStop(0.8, "#E2E5DE"); f.addColorStop(1, "#A9DADB");
      g.fillStyle = f; g.beginPath(); g.arc(cx, cy, r, 0, 6.2832); g.fill();
    }
    // drawImage with the source rectangle kept inside the image (Safari draws nothing otherwise)
    function blit(g, img, sx, sy, sw, sh, dx, dy, dw, dh) {
      const iw = img.width, ih = img.height;
      if (sw <= 0 || sh <= 0) return;
      let x0 = sx, y0 = sy, x1 = sx + sw, y1 = sy + sh;
      const cx0 = Math.max(0, x0), cy0 = Math.max(0, y0), cx1 = Math.min(iw, x1), cy1 = Math.min(ih, y1);
      if (cx1 <= cx0 || cy1 <= cy0) return;
      const kx = dw / sw, ky = dh / sh;
      g.drawImage(img, cx0, cy0, cx1 - cx0, cy1 - cy0, dx + (cx0 - x0) * kx, dy + (cy0 - y0) * ky, (cx1 - cx0) * kx, (cy1 - cy0) * ky);
    }
    function drawLensSun(s) {
      const R = s.r, D = Math.ceil(R * 2 * dpr), k = S.lensK;
      if (lens.width < D) lens.width = lens.height = D;
      lctx.setTransform(1, 0, 0, 1, 0, 0);
      lctx.globalCompositeOperation = "source-over"; lctx.globalAlpha = 1;
      lctx.clearRect(0, 0, D, D);
      lctx.drawImage(sunImg, 0, 0, D, D);
      if (S.textA > 0.01 && chans) {
        // a sphere magnifies the middle and squeezes the rim: horizontal strips, each sampled from a smaller
        // (centre) or nearly equal (edge) source band; each colour channel bends a little differently.
        // Only strips that can see the line of text are drawn.
        lctx.globalCompositeOperation = "multiply"; lctx.globalAlpha = S.textA;
        const N = 40, strip = D / N, m0s = [0.6, 0.64, 0.68];
        const bandA = textBox.y - textBox.size, bandB = textBox.y + textBox.size;
        for (let c = 0; c < 3; c++) {
          const m = 1 - k * (1 - m0s[c]);
          const f = (v) => v * (m + (1 - m) * v * v);
          for (let i = 0; i < N; i++) {
            const v0 = -1 + (2 * i) / N, v1 = v0 + 2 / N, vm = (v0 + v1) / 2;
            const yA = s.y + f(v0) * R, yB = s.y + f(v1) * R;
            if (yB < bandA || yA > bandB) continue;
            const sx = m + (1 - m) * vm * vm;
            blit(lctx, chans[c], (s.x - R * sx) * dpr, yA * dpr, 2 * R * sx * dpr, (yB - yA) * dpr, 0, i * strip, D, strip + 0.5);
          }
        }
      }
      // glass: rim shade, highlight and the coloured edge, fading as the lens relaxes
      lctx.globalCompositeOperation = "source-over"; lctx.globalAlpha = 0.35 + 0.65 * k;
      lctx.drawImage(glassImg, 0, 0, D, D);
      lctx.globalAlpha = 1;
      lctx.globalCompositeOperation = "destination-in";
      lctx.fillStyle = "#000";
      lctx.beginPath(); lctx.arc(D / 2, D / 2, D / 2, 0, 6.2832); lctx.fill();
      lctx.globalCompositeOperation = "source-over";
      ctx.drawImage(lens, 0, 0, D, D, s.x - R, s.y - R, R * 2, R * 2);
    }
    function drawHills() {
      const p = skyP();
      for (const [pts, a, b] of [[hillA, "#0A0807", "#0B0908"], [hillB, "#050404", "#060505"]]) {
        ctx.fillStyle = mix(a, b, smooth(0, 1, p));
        ctx.beginPath(); ctx.moveTo(0, H); for (const [x, y] of pts) ctx.lineTo(x, y); ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
      }
    }
    function drawBubbles(now) {
      for (const b of bubbles) {
        if (b.gone) continue;
        const a = b.alpha == null ? 1 : b.alpha;
        if (a <= 0) continue;
        ctx.save(); ctx.globalAlpha = a; ctx.translate(b.x, b.y); ctx.scale(b.s, b.s);
        ctx.drawImage(b.img, -b.img._r, -b.img._r, b.img._r * 2, b.img._r * 2);
        ctx.restore();
      }
    }
    function frame(now) {
      raf = 0;
      if (!alive) return;
      const dt = Math.min(64, now - (S.last || now)); S.last = now; S.t += dt / 1000;
      let moving = false;
      for (let i = anims.length - 1; i >= 0; i--) {
        const a = anims[i], t = clamp((now - a.start) / a.dur, 0, 1);
        if (now < a.start) { moving = true; continue; }
        a.fn(a.ease ? a.ease(t) : t);
        if (t >= 1) { anims.splice(i, 1); if (a.done) a.done(); } else moving = true;
      }
      if (bubbles.length && stepBubbles(dt, now)) moving = true;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawSky();
      const s = sunPos();
      drawGlow(s, S.mode === "board" ? lerp(0.35 + S.p * 0.75 + S.glow, lerp(0.55, 1.15, S.day), S.bt) : 0.35 + S.p * 0.75 + S.glow);
      drawRays(s);
      if (S.mode === "board" || S.lensK <= 0.001) ctx.drawImage(sunImg, s.x - s.r, s.y - s.r, s.r * 2, s.r * 2); else drawLensSun(s);
      // the greeting is light on the dark sky and turns to deep teal as the morning gets bright
      if (S.textLight > 0.01) { ctx.fillStyle = "#F0EEE9"; drawGreeting(ctx, S.textLight); }
      drawHills();
      drawBubbles(now);
      // idle: stars twinkle, the sun breathes a little until it is touched
      if (S.mode === "idle" && !calm.matches) { S.sy = S.y0 - Math.sin(S.t * 1.6) * 4 * S.hint; moving = true; }
      if (S.rays > 0.01 && !calm.matches) { S.raySpin += dt * 0.00012; moving = true; }
      if (moving || S.mode === "drag") kick();
    }
    function kick() { if (!raf && alive) raf = requestAnimationFrame(frame); }
    function anim(dur, fn, ease, delay) {
      return new Promise((res) => { anims.push({ start: performance.now() + (delay || 0), dur: Math.max(1, dur), fn, ease, done: res }); kick(); });
    }
    S.rs = 1; S.bt = 1;

    // ---------------------------------------------------------------- intro interaction
    let drag = null, risenResolve = null, onProgress = opts.onProgress || (() => {});
    const progOf = (y) => clamp((S.y0 - y) / (S.y0 - S.y1), 0, 1.2);
    function setY(y) { S.sy = y; S.p = clamp(progOf(y), 0, 1); onProgress(S.p); }
    function onDown(e) {
      if (S.mode !== "idle") return;
      const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      // grab: on the sun, or anywhere in the lower half of the screen
      if (Math.hypot(x - S.sx, y - S.sy) > S.R * 1.25 && y < H * 0.5) return;
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      drag = { id: e.pointerId, x0: x, y0: y, sy0: S.sy, t: performance.now(), samples: [[performance.now(), y]], moved: false };
      S.mode = "drag"; S.hint = 0; kick();
    }
    function onMove(e) {
      if (!drag || e.pointerId !== drag.id) return;
      const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      let ny = drag.sy0 + (y - drag.y0);
      if (Math.abs(y - drag.y0) > 6) drag.moved = true;
      // rubber band past the target and below the start
      if (ny < S.y1) ny = S.y1 - Math.pow(S.y1 - ny, 0.75);
      if (ny > S.y0) ny = S.y0 + (ny - S.y0) * 0.25;
      S.sx = W / 2 + (x - drag.x0) * 0.28;
      setY(ny);
      drag.samples.push([performance.now(), y]); if (drag.samples.length > 6) drag.samples.shift();
    }
    function onUp(e) {
      if (!drag || e.pointerId !== drag.id) return;
      const sm = drag.samples, a = sm[0], b = sm[sm.length - 1];
      const vy = b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0; // px per ms, negative = up
      const tap = !drag.moved && performance.now() - drag.t < 350;
      drag = null;
      if (tap || S.p > 0.42 || (vy < -0.55 && S.p > 0.08)) rise(); else fallBack();
    }
    function fallBack() {
      const fx = S.sx, fy = S.sy;
      S.mode = "rising";
      anim(520, (t) => { S.sx = lerp(fx, W / 2, t); setY(lerp(fy, S.y0, t)); }, backOut).then(() => { S.mode = "idle"; S.hint = 1; });
    }
    async function rise() {
      if (S.mode === "rising" || S.mode === "risen") return;
      S.mode = "rising";
      if (opts.onRise) opts.onRise();
      const fx = S.sx, fy = S.sy, quick = calm.matches;
      await anim(quick ? 1 : 620, (t) => { S.sx = lerp(fx, W / 2, t); setY(lerp(fy, S.y1, t)); }, backOut);
      // the lens relaxes, the text turns to light, the sun floats above and shrinks
      const topY = S.y1 - textBox.size * 0.5 - S.R * 0.36 - 40;
      anim(quick ? 1 : 520, (t) => { S.lensK = 1 - t; S.glow = 0.3 * t; }, easeInOut);
      anim(quick ? 1 : 520, (t) => { S.textA = 1 - t; S.textLight = t; }, easeInOut, quick ? 0 : 140);
      await anim(quick ? 1 : 900, (t) => { S.rs = lerp(1, 0.36, t); S.sy = lerp(S.y1, topY, t); S.p = lerp(1, 0.96, t); }, easeInOut, quick ? 0 : 260);
      S.mode = "risen";
      if (risenResolve) risenResolve();
    }
    function onKey(e) {
      if (S.mode !== "idle") return;
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowUp") { e.preventDefault(); rise(); }
    }

    // ---------------------------------------------------------------- bubbles: the routines leave the sun
    const bubbleCache = {};
    function bubbleImg(emoji, r) {
      const key = emoji + r; if (bubbleCache[key]) return bubbleCache[key];
      const c = document.createElement("canvas"), D = Math.ceil(r * 2 * dpr) + 4; c.width = c.height = D;
      const g = c.getContext("2d"), m = D / 2, rr = r * dpr;
      let f = g.createRadialGradient(m - rr * 0.3, m - rr * 0.35, rr * 0.1, m, m, rr);
      f.addColorStop(0, "rgba(255,255,255,.55)"); f.addColorStop(0.6, "rgba(255,220,190,.22)"); f.addColorStop(1, "rgba(255,160,140,.35)");
      g.fillStyle = f; g.beginPath(); g.arc(m, m, rr, 0, 6.2832); g.fill();
      g.strokeStyle = "rgba(255,255,255,.75)"; g.lineWidth = 1.2 * dpr; g.stroke();
      if (/^M/.test(emoji)) {
        // a line icon from the app's set (24 grid), drawn in ink
        const k = rr * 1.1 / 24; g.save(); g.translate(m - 12 * k, m - 12 * k); g.scale(k, k);
        g.strokeStyle = "rgba(23,21,31,.88)"; g.lineWidth = 2; g.lineCap = "round"; g.lineJoin = "round"; g.stroke(new Path2D(emoji)); g.restore();
      } else if (emoji) {
        g.font = `${Math.round(rr * 1.05)}px sans-serif`;
        g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(emoji, m, m + rr * 0.06);
      }
      c._r = D / 2 / dpr;
      return (bubbleCache[key] = c);
    }
    function stepBubbles(dt, now) {
      let live = false;
      const k = dt / 16.67, floor = H * 0.9;
      for (const b of bubbles) {
        if (b.gone) continue;
        live = true;
        if (b.phase === "fly") {
          const t = clamp((now - b.t0) / b.dur, 0, 1), e = easeInOut(t);
          // arc: a little lift in the middle of the flight
          b.x = lerp(b.fx, b.tx, e); b.y = lerp(b.fy, b.ty, e) - Math.sin(t * Math.PI) * 40;
          b.s = lerp(b.fs, b.ts, e);
          if (t >= 1) { b.gone = true; if (b.land) b.land(); }
        } else {
          b.vy += 0.32 * k; b.x += b.vx * k; b.y += b.vy * k; b.vx *= Math.pow(0.992, k);
          if (b.y > floor) { b.y = floor; b.vy *= -0.55; }
          if (b.y < 26) { b.y = 26; b.vy = Math.abs(b.vy) * 0.5; }
          if (b.x < 24 || b.x > W - 24) { b.vx *= -0.7; b.x = clamp(b.x, 24, W - 24); }
          b.s = Math.min(1, b.s + 0.08 * k);
        }
      }
      if (!live) bubbles = [];
      return live;
    }
    // targets: [{emoji, rect: () => DOMRect, land()}]; resolves when every bubble has landed
    function burst(targets, hold) {
      const s = sunPos(), r = 22;
      if (calm.matches) { targets.forEach((t) => t.land && t.land()); return Promise.resolve(); }
      bubbles = targets.map((t, i) => {
        // near the top of the screen the fan opens sideways and down, so nothing flies off the screen
        const high = s.y < H * 0.3, spread = (i / Math.max(1, targets.length - 1) - 0.5);
        const a = high ? Math.PI / 2 + spread * 3.6 + (Math.random() - 0.5) * 0.2 : -Math.PI / 2 + spread * 2.4 + (Math.random() - 0.5) * 0.25;
        const v = high ? 5 + Math.random() * 3.5 : 7 + Math.random() * 4.5;
        return { emoji: t.emoji, img: bubbleImg(t.emoji, r), x: s.x, y: s.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, s: 0.2, phase: "pop", t: t };
      });
      kick();
      return new Promise((res) => {
        setTimeout(() => {
          let left = bubbles.length;
          bubbles.forEach((b, i) => {
            const rc = b.t.rect(), cr = canvas.getBoundingClientRect();
            Object.assign(b, { phase: "fly", t0: performance.now() + i * 45, dur: 620, fx: b.x, fy: b.y, fs: b.s,
              tx: rc.left - cr.left + rc.width / 2, ty: rc.top - cr.top + rc.height / 2, ts: Math.max(0.5, rc.width / (r * 2)),
              land: () => { if (b.t.land) b.t.land(); if (--left === 0) res(); } });
          });
          kick();
        }, hold || 950);
      });
    }

    // ---------------------------------------------------------------- board mode and finale
    function board(anchor, day, animate) {
      const fromIntro = S.mode === "risen", start = fromIntro ? sunPos() : null;
      boardAnchor = anchor;
      const from = S.mode === "board" ? S.day : 0;
      if (S.mode !== "board") {
        S.mode = "board"; S.lensK = 0; S.textA = 0;
        if (fromIntro && !calm.matches) {
          // the greeting fades, the sun glides up into the header, the sky settles to the board's light
          S.from = start; S.bt = 0; S.day = day;
          anim(420, (t) => { S.textLight = 1 - t; }, easeOut);
          return anim(950, (t) => { S.bt = t; }, easeInOut);
        }
        S.textLight = 0; S.bt = 1; S.p = 0.72;
      }
      if (!animate || calm.matches) { S.day = day; kick(); return Promise.resolve(); }
      return anim(900, (t) => { S.day = lerp(from, day, t); }, easeOut);
    }
    function finale() {
      if (calm.matches) { S.rays = 0.6; kick(); return Promise.resolve(); }
      return anim(1400, (t) => { S.rays = Math.sin(t * Math.PI / 2) * 0.9; }, easeOut);
    }
    // the intro mode is left in place; the board takes over the same canvas
    function intro(text) {
      if (text) { greeting = text; buildText(); }
      S.mode = "idle"; S.p = 0; S.lensK = 1; S.textA = 1; S.textLight = 0; S.rs = 1; S.glow = 0; S.rays = 0; S.hint = 1;
      S.sx = W / 2; S.sy = S.y0; onProgress(0); kick();
      return new Promise((res) => { risenResolve = res; });
    }
    // where the sun (and the greeting) sit after rising, for the DOM text placed under it
    const textInfo = () => ({ y: textBox.y, size: textBox.size });

    const ro = new ResizeObserver(() => layout());
    ro.observe(canvas);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("keydown", onKey);
    layout();

    return {
      intro, rise, burst, board, finale, textInfo, kick,
      state: () => S.mode,
      destroy() { alive = false; sky.remove(); cancelAnimationFrame(raf); ro.disconnect(); canvas.removeEventListener("pointerdown", onDown); canvas.removeEventListener("pointermove", onMove); canvas.removeEventListener("pointerup", onUp); canvas.removeEventListener("pointercancel", onUp); canvas.removeEventListener("keydown", onKey); }
    };
  }

  // NOAA sunrise for a day and place (minutes after local midnight); good to about a minute
  function sunrise(date, lat, lon) {
    const rad = Math.PI / 180, start = new Date(date.getFullYear(), 0, 0), n = Math.floor((date - start) / 864e5);
    const g = 2 * Math.PI / 365 * (n - 1);
    const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    const ha = Math.acos(Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl)) - Math.tan(lat * rad) * Math.tan(decl)) / rad;
    const utcMin = 720 - 4 * (lon + ha) - eq;
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0) + utcMin * 60000);
    return d;
  }

  window.SUNRISE = { create, sunrise };
})();
