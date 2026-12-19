// 3D scenes for the Coach page: Max's bike model with crisp code-built wheels (a fully code-built bike is the fallback)
// (optionally on a generic smart trainer), and a realistic athlete body made from the
// MakeHuman base mesh (CC0 1.0) with highlighted muscle groups.
import * as T from "./vendor/three-r187-hd.min.js";

const V = (x, y, z) => new T.Vector3(x, y, z || 0);

// ------------------------------------------------------------------ shared stage
function stage(host, opt) {
  const canvas = document.createElement("canvas");
  canvas.className = "c3d";
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:pan-y";
  host.append(canvas);
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  if (opt.shadows) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap; }
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(opt.fov || 30, 1, 0.1, 50);
  camera.position.copy(opt.cam);
  camera.lookAt(opt.look);

  // studio lighting: a soft room environment for reflections, one shadow-casting key light
  const pm = new T.PMREMGenerator(renderer);
  const envRT = pm.fromScene(new T.RoomEnvironment(), 0.04);
  scene.environment = envRT.texture; scene.environmentIntensity = 0.6; pm.dispose();
  scene.add(new T.HemisphereLight(0xffffff, 0xdedce6, 0.35));
  const key = new T.DirectionalLight(0xffffff, 2.3); key.position.set(1.6, 3.2, 2.2); scene.add(key);
  if (opt.shadows) {
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 6; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.01;
    const c = key.shadow.camera; c.left = -1.4; c.right = 1.4; c.top = 1.4; c.bottom = -1.4; c.near = 0.5; c.far = 8;
  }
  const rim = new T.DirectionalLight(0xffffff, 0.55); rim.position.set(-1.5, 2.2, -3); scene.add(rim);

  const root = new T.Group(); scene.add(root);
  let center = opt.yaw || 0, yaw = center, target = yaw, drag = null, t0 = performance.now(), running = false, visible = false, raf = 0;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function size() {
    const w = host.clientWidth || 320, h = host.clientHeight || 300;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  function frame(now) {
    raf = 0;
    if (!running) return;
    const t = (now - t0) / 1000;
    if (!drag && !reduce) target = center + Math.sin(t * 0.25) * (opt.sway || 0.35);
    yaw += (target - yaw) * 0.08;
    root.rotation.y = yaw;
    if (opt.tick) opt.tick(t, reduce);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }
  function start() { if (running || !visible || document.hidden) return; running = true; size(); raf = requestAnimationFrame(frame); }
  function stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
  const io = new IntersectionObserver((es) => { visible = es.some((e) => e.isIntersecting); visible ? start() : stop(); }, { threshold: 0.01 });
  io.observe(host);
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
  window.addEventListener("resize", () => { if (running) size(); });

  // drag sideways to turn the model; vertical swipes still scroll the page
  canvas.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, yaw: target }; });
  window.addEventListener("pointermove", (e) => { if (drag) target = drag.yaw + (e.clientX - drag.x) * 0.01; });
  window.addEventListener("pointerup", () => { if (!drag) return; drag = null; center = target; t0 = performance.now(); });

  function dispose() { stop(); io.disconnect(); envRT.dispose(); renderer.dispose(); canvas.remove(); }
  function fitShadow() { key.target.position.set(0, 0.4, 0); scene.add(key.target); }
  return { scene, root, camera, renderer, dispose, fitShadow, render: () => renderer.render(scene, camera) };
}

function shadowTex() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, "rgba(20,16,48,0.28)"); gr.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
}
function blob(w, d, y) {
  const m = new T.Mesh(new T.PlaneGeometry(w, d), new T.MeshBasicMaterial({ map: shadowTex(), transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = y; return m;
}

// cylinder from a to b
function tube(a, b, r, mat, r2) {
  const dir = new T.Vector3().subVectors(b, a), len = dir.length();
  const m = new T.Mesh(new T.CylinderGeometry(r2 == null ? r : r2, r, len, 18, 1), mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(V(0, 1, 0), dir.normalize());
  return m;
}

// ------------------------------------------------------------------ bike (detailed)
// A detailed, unbranded gravel bike modelled from Max's photos: matte periwinkle carbon
// frame with dropped seat stays, tan-wall tyres with tread, deep black rims, straight-pull
// spokes, 2x crank with toothed rings, 12-speed cassette, chain, disc brakes, drop bars with
// hoods. Indoors it sits on a generic direct-drive trainer on a mat. No logos or names.
const TAU = Math.PI * 2;
const sgnPow = (x, p) => Math.sign(x) * Math.pow(Math.abs(x), p);

// sweep a (super)ellipse along a path; prof(t) -> [a in-plane half size, b half size along Z]
function sweep(pts, prof, o) {
  o = o || {};
  const curve = pts.isCurve ? pts : new T.CatmullRomCurve3(pts, false, "centripetal");
  const segs = o.segs || 40, rad = o.rad || 24, n = o.n || 2, up = o.up || V(0, 0, 1);
  const pos = [], idx = [], rings = [], uv = [];
  const N = new T.Vector3(), B = new T.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, p = curve.getPointAt(t), tg = curve.getTangentAt(t);
    N.crossVectors(up, tg); if (N.lengthSq() < 1e-6) N.crossVectors(V(0, 1, 0), tg); N.normalize();
    B.crossVectors(tg, N).normalize();
    const [a, b] = prof(t), ring = [];
    for (let j = 0; j < rad; j++) {
      const th = (j / rad) * TAU, c = sgnPow(Math.cos(th), 2 / n), s = sgnPow(Math.sin(th), 2 / n);
      ring.push(pos.length / 3);
      pos.push(p.x + N.x * a * c + B.x * b * s, p.y + N.y * a * c + B.y * b * s, p.z + N.z * a * c + B.z * b * s); uv.push(t, j / rad);
    }
    rings.push({ ring, p });
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < rad; j++) {
    const a = i * rad + j, b = i * rad + ((j + 1) % rad), c = a + rad, d = b + rad;
    idx.push(a, b, c, b, d, c);
  }
  if (o.caps !== false) for (const [k, flip] of [[0, true], [segs, false]]) {
    const { ring, p } = rings[k], c0 = pos.length / 3; pos.push(p.x, p.y, p.z); uv.push(0, 0);
    const base = pos.length / 3;
    for (const r of ring) { pos.push(pos[r * 3], pos[r * 3 + 1], pos[r * 3 + 2]); uv.push(0, 0); }
    for (let j = 0; j < rad; j++) { const a = base + j, b = base + ((j + 1) % rad); flip ? idx.push(c0, b, a) : idx.push(c0, a, b); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const lerp = (a, b, t) => a + (b - a) * t;
const taper = (a0, a1, b0, b1, e) => (t) => { const k = e ? Math.pow(t, e) : t; return [lerp(a0, a1, k), lerp(b0, b1, k)]; };
function ext(shape, depth, bevel, seg) {
  const g = new T.ExtrudeGeometry(shape, { depth, bevelEnabled: !!bevel, bevelThickness: bevel || 0, bevelSize: bevel || 0, bevelSegments: seg || 2, curveSegments: 24 });
  g.translate(0, 0, -depth / 2); g.computeVertexNormals(); return g;
}
function gearShape(teeth, rp, hole, tooth) {
  const s = new T.Shape(), st = TAU / teeth, h = tooth || 0.0042;
  for (let k = 0; k < teeth; k++) {
    const a = k * st, pts = [[a, rp - h], [a + 0.28 * st, rp + h * 0.75], [a + 0.5 * st, rp + h], [a + 0.72 * st, rp + h * 0.75]];
    pts.forEach(([ang, r], i) => (k === 0 && i === 0 ? s.moveTo : s.lineTo).call(s, Math.cos(ang) * r, Math.sin(ang) * r));
  }
  s.closePath();
  if (hole) { const p = new T.Path(); p.absarc(0, 0, hole, 0, TAU, true); s.holes.push(p); }
  return s;
}
function roundRect(w, h, r) {
  const s = new T.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}
function blobAt(p, sx, sy, sz, mat) { const m = new T.Mesh(new T.SphereGeometry(1, 32, 20), mat); m.position.copy(p); m.scale.set(sx, sy, sz); return m; }
function cyl(r, len, mat, seg) { const m = new T.Mesh(new T.CylinderGeometry(r, r, len, seg || 32), mat); m.rotation.x = Math.PI / 2; return m; } // along Z
function lathe(profile, mat, seg) { const g = new T.LatheGeometry(profile.map(([r, y]) => new T.Vector2(r, y)), seg || 96); const m = new T.Mesh(g, mat); m.rotation.x = Math.PI / 2; return m; } // axis Z


// ---- decals: the real names from Max's own bike, drawn as text on canvas textures
const FONT = '"Helvetica Neue", Arial, sans-serif';
function canvasTex(w, h, draw) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t;
}
function decalMat(tex) { return new T.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.5, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); }
// text along a swept tube on both sides, sized like the real decals in Max's photos.
// h = letter height / tube depth, fit = share of the segment the word fills, sx = letter width
// factor (1 = normal, <1 condensed), rev = read towards the start of the segment
function tubeDecal(pts, prof, t0, t1, text, o) {
  const curve = new T.CatmullRomCurve3(pts, false, "centripetal");
  const len = curve.getLength() * (t1 - t0), seg = [];
  for (let i = 0; i <= 24; i++) seg.push(curve.getPointAt(lerp(t0, t1, i / 24)));
  const W = 2048, H = 1024, n = o.n || 2;
  const a = prof((t0 + t1) / 2)[0], capM = 2 * a * (o.h || 0.6);
  // angle range on the tube that covers the letter height (superellipse mapping)
  const dTh = 2 * (Math.PI / 2 - Math.acos(Math.pow(Math.min(0.999, capM / (2 * a)), n / 2)));
  const capV = (H * dTh) / TAU;
  const tex = canvasTex(W, H, (g) => {
    g.fillStyle = o.color || "#17162a"; g.textBaseline = "alphabetic"; g.textAlign = "left";
    const fpx = 400; g.font = o.font.replace("#", fpx + "px");
    const m = g.measureText("H"), capH = m.actualBoundingBoxAscent || fpx * 0.72;
    const chars = [...text], sp = (o.spacing || 0.15) * capH, cw = chars.map((ch) => g.measureText(ch).width);
    const total = cw.reduce((x, y) => x + y, 0) + sp * (chars.length - 1);
    const sxPx = ((o.fit || 0.9) * W) / total, syPx = capV / capH;
    const drawSide = (cy, flipX, flipY) => {
      g.save(); g.translate(W / 2, cy); g.scale((flipX ? -1 : 1) * sxPx, (flipY ? -1 : 1) * syPx);
      let x = -total / 2; chars.forEach((ch, i) => { g.fillText(ch, x, capH / 2); x += cw[i] + sp; });
      g.restore();
    };
    const r = !!o.rev;
    drawSide(H * 0.75, r, !r); // drive side (+z)
    drawSide(H * 0.25, !r, r); // non-drive side (-z)
  });
  const geo = sweep(seg, (t) => { const [pa, pb] = prof(lerp(t0, t1, t)); return [pa * 1.01, pb * 1.01]; }, { segs: 40, rad: 72, n, caps: false });
  const mesh = new T.Mesh(geo, decalMat(tex)); mesh.userData.decal = true; return mesh;
}
// rim decal: bold "DT" + light "SWISS", white, at 6 and 12 o'clock like on Max's wheels
function rimDecal(r0, r1, z, mirror) {
  const S = 2048, rm = r1 + 0.002, pxm = S / 2 / rm;
  const parts = [["DT", `italic 900 # ${FONT}`, 0.95], [" ", `400 # ${FONT}`, 1], ["SWISS", `italic 300 # ${FONT}`, 1.25]];
  const tex = canvasTex(S, S, (g) => {
    g.fillStyle = "#f3f3f5"; g.textBaseline = "alphabetic"; g.textAlign = "left";
    const capPx = (r1 - r0) * pxm * 0.62, rr = ((r0 + r1) / 2) * pxm, fpx = Math.round(capPx / 0.72);
    const glyphs = [];
    for (const [str, font, wide] of parts) { g.font = font.replace("#", fpx + "px"); for (const ch of str) glyphs.push({ ch, font: font.replace("#", fpx + "px"), w: g.measureText(ch).width * wide, wide }); }
    const arcTarget = 0.17 * pxm, total = glyphs.reduce((x, q) => x + q.w, 0), k = arcTarget / total;
    for (const mid of [-Math.PI / 2]) {
      const dir = mid < 0 ? 1 : -1; let s = -arcTarget / 2;
      for (const q of glyphs) {
        const w = q.w * k, a = mid + dir * (s + w / 2) / rr; s += w;
        if (q.ch === " ") continue;
        g.save(); g.translate(S / 2 + Math.cos(a) * rr, S / 2 - Math.sin(a) * rr);
        g.rotate(mid < 0 ? -a - Math.PI / 2 : -a + Math.PI / 2); g.scale(k * q.wide, 1); g.font = q.font;
        g.fillText(q.ch, -g.measureText(q.ch).width / 2, capPx / 2); g.restore();
      }
    }
  });
  const m = new T.Mesh(new T.RingGeometry(r0, r1, 160, 1), decalMat(tex));
  const uv = m.geometry.attributes.uv, p = m.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / (2 * rm) + 0.5, p.getY(i) / (2 * rm) + 0.5);
  m.position.z = z; if (mirror) m.rotation.y = Math.PI; return m;
}

// ---- Max's bottle: pearly translucent white, white cap, "RIDE WITH FRIENDS" box label
function bottle(face) {
  const g = new T.Group(), H = 0.155, n = 40, prof = [[0, 0]];
  for (let i = 0; i <= n; i++) {
    const y = (i / n) * H;
    let r = 0.0365 - 0.0025 * Math.exp(-Math.pow((y - 0.085) / 0.022, 2));
    if (y < 0.006) r = 0.031 + (0.0055 * y) / 0.006;
    if (y > 0.135) r = lerp(0.0365, 0.029, (y - 0.135) / 0.02);
    prof.push([r, y]);
  }
  const tex = canvasTex(2048, 1024, (c, W, Hc) => {
    const sx = W / (TAU * 0.0365), sy = Hc / H;
    const X = (u) => W / 2 + u * sx, Y = (y) => Hc - y * sy;
    c.fillStyle = "#121214"; c.strokeStyle = "#121214";
    for (const yl of [0.101, 0.06]) { c.fillRect(X(-0.07), Y(yl) - 0.0013 * sy / 2, 0.14 * sx, 0.0013 * sy); }
    const text = (str, u, y, capM, font, stretch) => { c.save(); c.translate(X(u), Y(y)); c.scale((stretch || 1) * (sx / sy), 1); c.font = font.replace("#", Math.round(capM * sy * 1.38) + "px"); c.textAlign = "center"; c.textBaseline = "alphabetic"; c.fillText(str, 0, 0); c.restore(); };
    text("RIDE WITH", 0, 0.0835, 0.0135, `italic 900 # ${FONT}`, 0.92);
    text("FRIENDS", 0, 0.0655, 0.0135, `italic 900 # ${FONT}`, 0.92);
    text("CAF\u00c9 DU CYCLISTE", 0, 0.045, 0.0068, `800 # ${FONT}`, 0.62);
  });
  const pearl = new T.MeshPhysicalMaterial({ color: 0xf3f0e8, roughness: 0.32, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.25, sheen: 0.6, sheenColor: new T.Color(0xffffff), transparent: true, opacity: 0.94 });
  const body = new T.Mesh(new T.LatheGeometry(prof.map(([r, y]) => new T.Vector2(r, y)), 96), pearl);
  const lab = new T.Mesh(new T.LatheGeometry(prof.map(([r, y]) => new T.Vector2(r * 1.004, y)), 96), decalMat(tex));
  lab.rotation.y = face || 0; g.add(body, lab);
  const capM = new T.MeshPhysicalMaterial({ color: 0xf1eee6, roughness: 0.45, clearcoat: 0.3, sheen: 0.5, sheenColor: new T.Color(0xffffff) });
  const cap = [[0, H - 0.002], [0.0305, H - 0.002], [0.031, H + 0.004], [0.0315, H + 0.016], [0.026, H + 0.03], [0.012, H + 0.036], [0.0085, H + 0.037], [0.0085, H + 0.05], [0.006, H + 0.052], [0, H + 0.052]];
  g.add(new T.Mesh(new T.LatheGeometry(cap.map(([r, y]) => new T.Vector2(r, y)), 64), capM));
  const ring = new T.Mesh(new T.TorusGeometry(0.0305, 0.0016, 8, 64), pearl); ring.rotation.x = Math.PI / 2; ring.position.y = H - 0.004; g.add(ring);
  return g;
}

export function mountBike(host, opt) {
  opt = opt || {};
  const indoor = !!opt.indoor;
  const S = stage(host, { cam: V(0.1, 0.9, 3.25), look: V(0, 0.45, 0), fov: 28, yaw: opt.yaw != null ? opt.yaw : -0.42, sway: 0.38, tick, shadows: true });
  // materials (physically based)
  const paint = new T.MeshPhysicalMaterial({ color: 0x7e82d8, roughness: 0.5, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.42, sheen: 0.25, sheenRoughness: 0.6, sheenColor: new T.Color(0xd8d6ff) });
  const carbon = new T.MeshPhysicalMaterial({ color: 0x141417, roughness: 0.38, metalness: 0.1, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  const satin = new T.MeshStandardMaterial({ color: 0x18181b, roughness: 0.55, metalness: 0.15 });
  const tape = new T.MeshStandardMaterial({ color: 0x1b1b1e, roughness: 0.85 });
  const rubber = new T.MeshStandardMaterial({ color: 0x202022, roughness: 0.92 });
  const tanM = new T.MeshStandardMaterial({ color: 0xa9783f, roughness: 0.82 });
  const rimM = new T.MeshPhysicalMaterial({ color: 0x111114, roughness: 0.3, metalness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.2 });
  const steel = new T.MeshStandardMaterial({ color: 0xd4d7dc, roughness: 0.22, metalness: 1 });
  const cogM = new T.MeshStandardMaterial({ color: 0x8f939a, roughness: 0.28, metalness: 1 });
  const darkAlu = new T.MeshStandardMaterial({ color: 0x2e3035, roughness: 0.35, metalness: 0.85 });
  const chainM = new T.MeshStandardMaterial({ color: 0x9a9ea6, roughness: 0.3, metalness: 1 });
  const rotorM = new T.MeshStandardMaterial({ color: 0xc9ccd2, roughness: 0.18, metalness: 1, side: T.DoubleSide });

  const bike = new T.Group(); S.root.add(bike);
  // key points (metres) measured from the side photo: wheelbase 1.05 m, 700c x 45 mm tyres
  const R = V(-0.524, 0.341), F = V(0.526, 0.341), BB = V(-0.114, 0.268);
  const SC = V(-0.232, 0.732), HT = V(0.296, 0.818), HB = V(0.358, 0.676);
  const SSJ = BB.clone().lerp(SC, 0.8);
  const add = (m) => (bike.add(m), m);

  // ---- frame
  const dtPts = [BB.clone().add(V(0.01, 0.01)), BB.clone().lerp(HB, 0.5).add(V(0, 0.004)), HB.clone().add(V(-0.005, 0.012))], dtProf = taper(0.03, 0.04, 0.036, 0.031);
  add(new T.Mesh(sweep(dtPts, dtProf, { n: 2.7 }), paint));
  const logos = opt.logos !== false;
  if (logos) add(tubeDecal(dtPts, dtProf, 0.42, 0.97, "CANYON", { n: 2.7, h: 0.8, fit: 0.95, spacing: 0.42, font: `800 # ${FONT}`, color: "#1a1930" }));
  const ttPts = [SC.clone().add(V(-0.01, 0.0)), SC.clone().lerp(HT, 0.5).add(V(0, 0.006)), HT.clone().add(V(0.004, -0.012))], ttProf = taper(0.019, 0.022, 0.021, 0.024);
  add(new T.Mesh(sweep(ttPts, ttProf, { n: 2.4 }), paint));
  add(new T.Mesh(sweep([BB.clone().add(V(0, -0.01)), BB.clone().lerp(SC, 0.5), SC.clone().add(V(-0.004, 0.02))], taper(0.03, 0.019, 0.026, 0.017, 0.7), { n: 2.2 }), paint));
  const htDir = new T.Vector3().subVectors(HT, HB).normalize();
  add(new T.Mesh(sweep([HB.clone().addScaledVector(htDir, -0.025), HT.clone().addScaledVector(htDir, 0.012)], taper(0.031, 0.024, 0.031, 0.024), { segs: 8, n: 2.1 }), paint));
  add(blobAt(BB, 0.05, 0.042, 0.043, paint));
  add(cyl(0.024, 0.09, satin)).position.copy(BB);
  for (const z of [-1, 1]) {
    add(new T.Mesh(sweep([V(BB.x - 0.03, BB.y - 0.006, 0.03 * z), V(lerp(BB.x, R.x, 0.45), lerp(BB.y, R.y, 0.45) - 0.008, 0.058 * z), V(R.x + 0.022, R.y + 0.002, 0.066 * z)], taper(0.017, 0.010, 0.013, 0.009)), paint));
    const ssPts = [V(SSJ.x + 0.006, SSJ.y, 0.012 * z), V(lerp(SSJ.x, R.x, 0.35), lerp(SSJ.y, R.y, 0.35) + 0.004, 0.05 * z), V(R.x + 0.012, R.y + 0.024, 0.066 * z)], ssProf = taper(0.012, 0.008, 0.011, 0.008);
    add(new T.Mesh(sweep(ssPts, ssProf), paint));
    if (opt.logos !== false) add(tubeDecal(ssPts, ssProf, 0.2, 0.34, "GRIZL", { h: 0.62, fit: 0.9, spacing: 0.2, sx: 0.6, font: `800 # ${FONT}`, color: "#1a1930", rev: true }));
    add(blobAt(V(R.x + 0.012, R.y + 0.006, 0.066 * z), 0.02, 0.026, 0.008, paint));
    // fork legs
    add(new T.Mesh(sweep([V(HB.x - 0.004, HB.y - 0.018, 0.044 * z), V(HB.x + 0.03, HB.y - 0.12, 0.054 * z), V(F.x - 0.035, F.y + 0.09, 0.058 * z), V(F.x - 0.002, F.y + 0.006, 0.058 * z)], taper(0.021, 0.011, 0.016, 0.0095)), paint));
    add(blobAt(V(F.x, F.y, 0.058 * z), 0.015, 0.017, 0.008, paint));
  }
  const crown = add(new T.Mesh(sweep([V(HB.x - 0.004, HB.y - 0.03, -0.06), V(HB.x - 0.004, HB.y - 0.03, 0.06)], () => [0.024, 0.026], { segs: 6, up: V(0, 1, 0) }), paint));
  crown.scale.set(1, 1, 1);
  // thru axles, hanger
  for (const P of [R, F]) { const ax = add(cyl(0.0075, P === R ? 0.16 : 0.13, steel)); ax.position.copy(P); const nut = add(cyl(0.011, 0.008, satin)); nut.position.set(P.x, P.y, P === R ? -0.08 : -0.066); }

  // ---- seatpost, clamp, saddle
  const sDir = new T.Vector3().subVectors(SC, BB).normalize();
  const clamp = add(new T.Mesh(sweep([SC.clone().addScaledVector(sDir, -0.004), SC.clone().addScaledVector(sDir, 0.024)], () => [0.022, 0.02], { segs: 2, n: 2.4 }), satin));
  clamp.position.add(V(0, 0, 0));
  const SP = SC.clone().addScaledVector(sDir, 0.215);
  add(new T.Mesh(sweep([SC, SP], () => [0.0136, 0.0136], { segs: 6 }), carbon));
  add(new T.Mesh(sweep([SP.clone().add(V(-0.022, -0.004)), SP.clone().add(V(0.022, 0.004))], () => [0.012, 0.02], { segs: 4, n: 3 }), satin));
  {
    const s = new T.Shape(), half = [[0.142, 0.0], [0.13, 0.016], [0.07, 0.022], [0.0, 0.034], [-0.06, 0.062], [-0.1, 0.07], [-0.128, 0.062], [-0.136, 0.03], [-0.138, 0]];
    const v2 = (x, y) => new T.Vector2(x, y);
    s.moveTo(0.142, 0); s.splineThru(half.slice(1).map(([x, y]) => v2(x, y))); s.splineThru(half.slice(0, -1).reverse().map(([x, y]) => v2(x, -y)));
    const g = new T.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.009, bevelSize: 0.008, bevelSegments: 5, curveSegments: 40, steps: 1 });
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, p.getY(i) + 0.9 * Math.pow(Math.max(0, -x - 0.06), 2) + 0.35 * Math.pow(Math.max(0, x - 0.08), 2) - 1.6 * z * z); }
    g.computeVertexNormals();
    const saddle = add(new T.Mesh(g, new T.MeshPhysicalMaterial({ color: 0x18181b, roughness: 0.55, sheen: 0.4, sheenColor: new T.Color(0x555560), clearcoat: 0.15 })));
    saddle.position.set(SP.x + 0.005, SP.y + 0.024, 0);
    for (const z of [-1, 1]) add(new T.Mesh(sweep([V(SP.x - 0.1, SP.y + 0.026, 0.035 * z), V(SP.x - 0.05, SP.y + 0.006, 0.026 * z), V(SP.x + 0.06, SP.y + 0.008, 0.02 * z), V(SP.x + 0.11, SP.y + 0.026, 0.012 * z)], () => [0.0035, 0.0035], { rad: 10 }), carbon));
  }

  // ---- cockpit: spacers, stem, bars, hoods, levers
  const steerTop = HT.clone().addScaledVector(htDir, 0.042);
  add(new T.Mesh(sweep([HT.clone().addScaledVector(htDir, 0.008), steerTop], () => [0.0175, 0.0175], { segs: 4 }), satin));
  const ST = V(HT.x + 0.108, HT.y + 0.062);
  add(new T.Mesh(sweep([steerTop.clone().addScaledVector(htDir, -0.012), steerTop.clone().add(V(0.05, 0.012)), ST], taper(0.021, 0.019, 0.02, 0.019), { n: 2.6 }), satin));
  add(cyl(0.022, 0.05, satin)).position.copy(ST);
  add(new T.Mesh(sweep([steerTop.clone().addScaledVector(htDir, -0.016), steerTop.clone().addScaledVector(htDir, 0.004)], () => [0.019, 0.019], { segs: 2 }), satin));
  for (const z of [-1, 1]) {
    const bar = [V(ST.x, ST.y, 0.0), V(ST.x + 0.002, ST.y + 0.001, 0.1 * z), V(ST.x + 0.03, ST.y + 0.003, 0.192 * z), V(ST.x + 0.075, ST.y - 0.006, 0.21 * z), V(ST.x + 0.1, ST.y - 0.05, 0.222 * z), V(ST.x + 0.086, ST.y - 0.11, 0.232 * z), V(ST.x + 0.03, ST.y - 0.128, 0.24 * z), V(ST.x - 0.035, ST.y - 0.118, 0.243 * z)];
    add(new T.Mesh(sweep(bar, (t) => [t < 0.1 ? 0.0159 : 0.0125, t < 0.1 ? 0.0159 : 0.0125], { segs: 90, rad: 18 }), tape));
    add(new T.Mesh(sweep([V(ST.x + 0.07, ST.y - 0.002, 0.209 * z), V(ST.x + 0.1, ST.y + 0.008, 0.212 * z), V(ST.x + 0.125, ST.y + 0.03, 0.214 * z)], (t) => [0.013 + 0.005 * Math.sin(Math.PI * t * 0.9), 0.0125 - 0.003 * t], { segs: 24 }), satin));
    add(new T.Mesh(sweep([V(ST.x + 0.118, ST.y + 0.018, 0.215 * z), V(ST.x + 0.13, ST.y - 0.03, 0.218 * z), V(ST.x + 0.122, ST.y - 0.085, 0.224 * z), V(ST.x + 0.105, ST.y - 0.115, 0.228 * z)], taper(0.009, 0.006, 0.005, 0.004), { segs: 24, rad: 14 }), satin));
    // brake hose / wire
    add(new T.Mesh(sweep([V(ST.x + 0.07, ST.y - 0.01, 0.2 * z), V(ST.x + 0.02, ST.y - 0.06, 0.12 * z), V(HT.x + 0.02, HT.y - 0.03, 0.03 * z), V(HT.x - 0.01, HT.y - 0.05, 0.02 * z)], () => [0.0028, 0.0028], { rad: 8 }), satin));
  }
  // ---- bottle cages
  function cage(p, d, n) {
    const g = new T.Group(), zA = new T.Vector3().crossVectors(n, d).normalize(), m = new T.Matrix4().makeBasis(n, d, zA);
    for (const z of [-1, 1]) g.add(new T.Mesh(sweep([V(0.004, -0.0, 0.012 * z), V(0.02, 0.02, 0.03 * z), V(0.056, 0.06, 0.034 * z), V(0.06, 0.11, 0.03 * z), V(0.03, 0.15, 0.016 * z), V(0.012, 0.155, 0.004 * z)], () => [0.0052, 0.0045], { rad: 10 }), carbon));
    g.add(new T.Mesh(sweep([V(0.005, 0.0, -0.014), V(0.03, -0.006, 0), V(0.005, 0.0, 0.014)], () => [0.004, 0.004], { rad: 10, up: V(0, 1, 0) }), carbon));
    g.add(new T.Mesh(sweep([V(0.004, 0.02), V(0.004, 0.13)], () => [0.003, 0.012], { segs: 4, n: 3 }), carbon));
    if (opt.bottles !== false) { const b = bottle(zA.z > 0 ? Math.PI : 0); b.position.set(0.04, -0.004, 0); g.add(b); }
    g.quaternion.setFromRotationMatrix(m); g.position.copy(p); return g;
  }
  const dDir = new T.Vector3().subVectors(HB, BB).normalize();
  add(cage(BB.clone().lerp(HB, 0.26).addScaledVector(V(-dDir.y, dDir.x), 0.026), dDir, V(-dDir.y, dDir.x, 0)));
  add(cage(BB.clone().lerp(SC, 0.2).addScaledVector(V(sDir.y, -sDir.x), 0.019), sDir, V(sDir.y, -sDir.x, 0)));

  // ---- wheels
  function wheel(rear) {
    const g = new T.Group();
    const Rt = 0.341, bead = 0.302, w = 0.0225;
    // tyre: tan sidewalls + black tread crown
    const side = [], crownP = [];
    const cR = Rt - w * 1.02;
    for (let i = 0; i <= 18; i++) { const a = lerp(-Math.PI / 2, Math.PI / 10, i / 18); side.push([cR + w * Math.sin(a), w * Math.cos(a)]); }
    for (let i = 0; i <= 18; i++) { const a = lerp(Math.PI / 10, Math.PI - Math.PI / 10, i / 18); crownP.push([cR + w * Math.sin(a) + 0.0012 * Math.sin(Math.PI * i / 18), w * Math.cos(a)]); }
    const sideL = side.map(([r, y]) => [r, y]), sideR = side.map(([r, y]) => [r, -y]).reverse();
    g.add(lathe(sideL.slice().reverse(), tanM, 128)); g.add(lathe(sideR.slice().reverse(), tanM, 128));
    g.add(lathe(crownP.slice().reverse(), rubber, 160));
    // tread knobs
    const knobG = new T.BoxGeometry(0.0075, 0.0034, 0.0062); const nK = 110;
    const knobs = new T.InstancedMesh(knobG, rubber, nK * 4); const M4 = new T.Matrix4(), Q = new T.Quaternion(), Sc = V(1, 1, 1);
    let k = 0;
    for (let i = 0; i < nK; i++) for (const [zz, rr, off, tilt] of [[0.0075, Rt + 0.0012, 0, 0], [-0.0075, Rt + 0.0012, 0.5, 0], [0.0175, Rt - 0.0055, 0.25, 0.7], [-0.0175, Rt - 0.0055, 0.75, -0.7]]) {
      const a = ((i + off) / nK) * TAU;
      Q.setFromEuler(new T.Euler(tilt, 0, a + Math.PI / 2));
      M4.compose(V(Math.cos(a) * rr, Math.sin(a) * rr, zz), Q, Sc); knobs.setMatrixAt(k++, M4);
    }
    g.add(knobs);
    // deep rim (24 mm), hookless bead seat
    g.add(lathe([[0.278, 0.0], [0.279, 0.0085], [0.288, 0.0118], [0.302, 0.0122], [0.305, 0.0124], [0.305, 0.0], [0.305, -0.0124], [0.302, -0.0122], [0.288, -0.0118], [0.279, -0.0085], [0.278, 0]].reverse(), rimM, 160));
    // hub
    g.add(lathe([[0.006, -0.068], [0.017, -0.066], [0.017, -0.05], [0.028, -0.034], [0.028, -0.029], [0.016, -0.026], [0.015, 0.026], [0.028, 0.029], [0.028, 0.034], [0.017, 0.05], [0.017, 0.066], [0.006, 0.068]].reverse(), satin, 48));
    // straight-pull spokes, 2-cross, 24
    const spG = new T.CylinderGeometry(0.00105, 0.00105, 1, 6); spG.translate(0, 0.5, 0);
    const spokes = new T.InstancedMesh(spG, steel, 24); const nipG = new T.CylinderGeometry(0.0019, 0.0019, 0.012, 8); nipG.translate(0, 0.5 * 0.012, 0);
    const nips = new T.InstancedMesh(nipG, satin, 24);
    for (let i = 0; i < 24; i++) {
      const sideZ = i % 2 ? 1 : -1, lead = (i >> 1) % 2 ? 1 : -1, hA = (i / 24) * TAU;
      const hub = V(Math.cos(hA) * 0.026, Math.sin(hA) * 0.026, 0.031 * sideZ), rA = hA + lead * (TAU / 12) * 1.1;
      const rimP = V(Math.cos(rA) * 0.279, Math.sin(rA) * 0.279, 0.0035 * sideZ);
      const d = new T.Vector3().subVectors(rimP, hub), len = d.length();
      Q.setFromUnitVectors(V(0, 1, 0), d.clone().normalize());
      M4.compose(hub, Q, V(1, len, 1)); spokes.setMatrixAt(i, M4);
      M4.compose(rimP.clone().addScaledVector(d.normalize(), -0.006), Q, Sc); nips.setMatrixAt(i, M4);
    }
    g.add(spokes, nips);
    // 160 mm rotor on the non-drive side
    const rs = new T.Shape(); rs.absarc(0, 0, 0.08, 0, TAU, false);
    const inner = new T.Path(); inner.absarc(0, 0, 0.0635, 0, TAU, true); rs.holes.push(inner);
    for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU, h = new T.Path(); h.absarc(Math.cos(a) * 0.0718, Math.sin(a) * 0.0718, 0.0021, 0, TAU, true); rs.holes.push(h); }
    const rotor = new T.Mesh(ext(rs, 0.0018), rotorM); rotor.position.z = -0.051; g.add(rotor);
    const sp = new T.Shape(); sp.absarc(0, 0, 0.024, 0, TAU, false); const sh = new T.Path(); sh.absarc(0, 0, 0.011, 0, TAU, true); sp.holes.push(sh);
    const spider = new T.Mesh(ext(sp, 0.004), darkAlu); spider.position.z = -0.051; g.add(spider);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU, arm = new T.Mesh(sweep([V(Math.cos(a) * 0.02, Math.sin(a) * 0.02, -0.051), V(Math.cos(a + 0.25) * 0.045, Math.sin(a + 0.25) * 0.045, -0.051), V(Math.cos(a + 0.45) * 0.066, Math.sin(a + 0.45) * 0.066, -0.051)], () => [0.0045, 0.0012], { segs: 10, rad: 8, n: 4 }), darkAlu); g.add(arm); }
    if (logos) { g.add(rimDecal(0.2845, 0.3015, 0.0128, false)); g.add(rimDecal(0.2845, 0.3015, -0.0128, true)); }
    g.userData.spin = true;
    return g;
  }
  const front = wheel(false); front.position.copy(F); bike.add(front);
  let rear = null;
  if (!indoor) { rear = wheel(true); rear.position.copy(R); bike.add(rear); }
  // calipers
  const calipers = [];
  for (const [P, ang] of [[F, 2.1], [R, 0.35]]) {
    const c = add(new T.Mesh(ext(roundRect(0.058, 0.026, 0.01), 0.024, 0.003), satin));
    c.position.set(P.x + Math.cos(ang) * 0.072, P.y + Math.sin(ang) * 0.072, -0.05); c.rotation.z = ang + Math.PI / 2;
    calipers.push(c); c.userData.ang = ang;
  }

  // ---- drivetrain: cassette, derailleur, chainset, chain, pedals
  const COGS = [45, 39, 34, 30, 26, 23, 20, 17, 15, 13, 11, 10], pr = (n) => 0.0127 / (2 * Math.sin(Math.PI / n));
  const cas = new T.Group(); cas.position.set(R.x, R.y, 0);
  COGS.forEach((n, i) => { const m = new T.Mesh(ext(gearShape(n, pr(n), 0.0175, 0.0034), 0.0018, 0.0003, 1), cogM); m.position.z = 0.02 + i * 0.0039; cas.add(m); });
  cas.add(cyl(0.019, 0.05, darkAlu)).position.z = 0.04;
  bike.add(cas);
  const chainZ = 0.02 + 7 * 0.0039; // on the 17 t cog
  const crank = new T.Group(); crank.position.copy(BB);
  const bigR = pr(46), smR = pr(30);
  const big = new T.Mesh(ext(gearShape(46, bigR, bigR - 0.011), 0.0035, 0.0004, 1), darkAlu); big.position.z = chainZ; crank.add(big);
  const sm = new T.Mesh(ext(gearShape(30, smR, smR - 0.009), 0.0032, 0.0004, 1), darkAlu); sm.position.z = chainZ - 0.0085; crank.add(sm);
  for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.4; crank.add(new T.Mesh(sweep([V(0, 0, chainZ + 0.004), V(Math.cos(a) * 0.05, Math.sin(a) * 0.05, chainZ + 0.004), V(Math.cos(a + 0.12) * (bigR - 0.008), Math.sin(a + 0.12) * (bigR - 0.008), chainZ + 0.002)], taper(0.009, 0.007, 0.004, 0.003), { segs: 12, rad: 10, n: 3 }), satin)); }
  const armShape = () => { const s = new T.Shape(), L = 0.172; const pts = []; for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI; pts.push([Math.cos(a) * 0.021, Math.sin(a) * 0.021]); } for (let i = 0; i <= 16; i++) { const a = Math.PI + (i / 16) * Math.PI; pts.push([Math.cos(a) * 0.0125, -L + Math.sin(a) * 0.0125]); } s.moveTo(pts[0][0], pts[0][1]); pts.slice(1).forEach(([x, y]) => s.lineTo(x, y)); s.closePath(); return s; };
  for (const z of [1, -1]) {
    const arm = new T.Mesh(ext(armShape(), 0.012, 0.004, 3), carbon); arm.position.z = 0.075 * z; if (z < 0) arm.rotation.z = Math.PI; crank.add(arm);
    const pedal = new T.Group(); pedal.position.set(0, z > 0 ? -0.172 : 0.172, 0.075 * z + 0.05 * z); crank.add(pedal);
    const body = new T.Mesh(ext(roundRect(0.075, 0.016, 0.006), 0.07, 0.004), satin); pedal.add(body);
    const spindle = cyl(0.0055, 0.06, steel); spindle.position.z = -0.03 * z; pedal.add(spindle);
  }
  crank.add(cyl(0.012, 0.16, steel));
  bike.add(crank);
  // rear derailleur
  const jockey = V(R.x + 0.012, R.y - 0.072), tension = V(R.x + 0.006, R.y - 0.168);
  const rd = new T.Group(); bike.add(rd);
  rd.add(new T.Mesh(sweep([V(R.x + 0.004, R.y - 0.008, chainZ + 0.03), V(R.x - 0.026, R.y - 0.045, chainZ + 0.034), V(jockey.x - 0.01, jockey.y + 0.012, chainZ + 0.022)], taper(0.013, 0.011, 0.011, 0.009), { n: 2.8 }), satin));
  for (const P of [jockey, tension]) { const p = new T.Mesh(ext(gearShape(12, pr(12), 0.004, 0.0028), 0.006), satin); p.position.set(P.x, P.y, chainZ); rd.add(p); }
  const cageS = new T.Shape(); { const a = jockey, b = tension; cageS.absarc(a.x, a.y, 0.017, 0, Math.PI, false); cageS.lineTo(b.x - 0.022, b.y); cageS.absarc(b.x, b.y, 0.022, Math.PI, TAU, false); cageS.closePath(); }
  const cagePlate = new T.Mesh(ext(cageS, 0.003, 0.001), carbon); cagePlate.position.z = chainZ + 0.008; rd.add(cagePlate);
  // front derailleur
  add(new T.Mesh(sweep([BB.clone().lerp(SC, 0.24).add(V(0.02, 0.0, chainZ - 0.012)), BB.clone().lerp(SC, 0.24).add(V(0.06, -0.012, chainZ + 0.01))], () => [0.012, 0.009], { segs: 6, n: 3 }), satin));
  // chain path: ring top -> cog top, around the cog, S through the derailleur, back to the ring
  const path = [];
  const arc = (c, r, a0, a1, n) => { for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n); path.push(V(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, chainZ)); } };
  const cogR = pr(17), pulR = pr(12);
  arc(R, cogR, Math.PI / 2, Math.PI * 1.42, 14);
  arc(jockey, pulR, Math.PI * 0.6, -Math.PI * 0.45, 12);
  arc(tension, pulR, Math.PI * 0.62, Math.PI * 1.55, 12);
  arc(BB, bigR, -Math.PI * 0.52, Math.PI * 0.5, 40);
  path.push(path[0].clone());
  const lens = [0]; for (let i = 1; i < path.length; i++) lens.push(lens[i - 1] + path[i].distanceTo(path[i - 1]));
  const total = lens[lens.length - 1], pitch = 0.0127, nL = Math.floor(total / pitch);
  const plateG = new T.BoxGeometry(pitch * 1.18, 0.0068, 0.0009), rollG = new T.CylinderGeometry(0.0034, 0.0034, 0.0068, 10); rollG.rotateX(Math.PI / 2);
  const plates = new T.InstancedMesh(plateG, chainM, nL * 2), rollers = new T.InstancedMesh(rollG, chainM, nL);
  const M4 = new T.Matrix4(), Q = new T.Quaternion();
  let seg = 0;
  for (let i = 0; i < nL; i++) {
    const s = (i + 0.5) * (total / nL); while (seg < lens.length - 2 && lens[seg + 1] < s) seg++;
    const a = path[seg], b = path[seg + 1], t = (s - lens[seg]) / (lens[seg + 1] - lens[seg] || 1);
    const p = a.clone().lerp(b, t), d = new T.Vector3().subVectors(b, a).normalize();
    Q.setFromAxisAngle(V(0, 0, 1), Math.atan2(d.y, d.x));
    const outer = i % 2 ? 0.0046 : 0.0036;
    M4.compose(V(p.x, p.y, chainZ + outer), Q, V(1, 1, 1)); plates.setMatrixAt(i * 2, M4);
    M4.compose(V(p.x, p.y, chainZ - outer), Q, V(1, 1, 1)); plates.setMatrixAt(i * 2 + 1, M4);
    M4.compose(p.clone().addScaledVector(d, -pitch * 0.5 * (total / nL) / pitch), Q, V(1, 1, 1)); rollers.setMatrixAt(i, M4);
  }
  bike.add(plates, rollers);

  // ---- indoor trainer (generic direct drive) + mat + wheel block
  let floorY = 0, blkRef = null;
  const kit = []; // trainer, block and mat stay when the 3D model file replaces the code-built bike
  if (indoor) {
    floorY = -0.03;
    const shell = new T.MeshPhysicalMaterial({ color: 0x1b1b1e, roughness: 0.42, metalness: 0.1, clearcoat: 0.5, clearcoatRoughness: 0.35 });
    const cover = new T.MeshPhysicalMaterial({ color: 0x25262b, roughness: 0.3, metalness: 0.55, clearcoat: 0.6, clearcoatRoughness: 0.2 });
    const tr = new T.Group(); tr.position.copy(R); bike.add(tr); kit.push(tr);
    // flywheel housing (rounded edge) with a satin cover and two thin rings
    const hz = 0.1;
    const hp = [[0, -0.032], [0.18, -0.032], [0.196, -0.026], [0.203, -0.012], [0.203, 0.012], [0.196, 0.026], [0.18, 0.032], [0, 0.032]];
    const house = lathe(hp.reverse(), shell, 96); house.position.set(-0.035, -0.04, hz); tr.add(house);
    const lid = cyl(0.172, 0.004, cover, 96); lid.position.set(-0.035, -0.04, hz + 0.033); tr.add(lid);
    if (logos) {
      const wt = canvasTex(1024, 1024, (g) => { g.fillStyle = "#f2f2f4"; g.font = `bold 250px "Arial Rounded MT Bold", "Helvetica Neue", Arial, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.save(); g.translate(512, 395); g.scale(1.02, 1); g.fillText("wahoo", 0, 0); g.restore(); });
      const wl = new T.Mesh(new T.CircleGeometry(0.17, 64), decalMat(wt)); wl.position.set(-0.035, -0.04, hz + 0.0375); tr.add(wl);
      const mt = canvasTex(1024, 256, (g) => { g.fillStyle = "#cfd0d4"; g.font = `800 150px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("KICKR", 512, 128); });
      const ml = new T.Mesh(new T.PlaneGeometry(0.16, 0.04), decalMat(mt)); ml.rotation.x = -Math.PI / 2; ml.position.set(-0.86, floorY + 0.0145, 0.27); bike.add(ml); kit.push(ml);
    }
    for (const r of [0.12, 0.06]) { const ring = new T.Mesh(new T.TorusGeometry(r, 0.0018, 8, 96), shell); ring.position.set(-0.035, -0.04, hz + 0.036); tr.add(ring); }
    const capC = cyl(0.03, 0.01, shell, 40); capC.position.set(-0.035, -0.04, hz + 0.038); tr.add(capC);
    // body behind the cassette and the main spine
    const body = cyl(0.05, 0.11, shell, 40); body.position.set(-0.01, -0.03, 0.012); tr.add(body);
    tr.add(new T.Mesh(sweep([V(-0.01, -0.03, -0.045), V(-0.03, -0.14, -0.045), V(-0.02, -0.2, -0.04)], () => [0.035, 0.03], { n: 2.6 }), shell));
    const groundY = -R.y + floorY + 0.012;
    // legs: forward and back, feet are crossbars with rubber end caps
    for (const [x1, zz] of [[0.3, 1], [-0.31, -1]]) {
      tr.add(new T.Mesh(sweep([V(-0.02, -0.17, 0), V(x1 * 0.55, (groundY + 0.03) * 0.75, 0), V(x1, groundY + 0.03, 0)], taper(0.022, 0.018, 0.02, 0.017), { n: 2.4 }), shell));
      tr.add(new T.Mesh(sweep([V(x1, groundY + 0.024, -0.29), V(x1, groundY + 0.024, 0.29)], () => [0.022, 0.022], { segs: 4, up: V(0, 1, 0) }), shell));
      for (const z of [-0.3, 0.3]) { const cap = cyl(0.03, 0.034, rubber, 32); cap.position.set(x1, groundY + 0.026, z); tr.add(cap); }
    }
    tr.add(cyl(0.008, 0.17, steel));
    // front wheel block with a curved cradle
    const bs = new T.Shape(); bs.moveTo(-0.13, 0); bs.lineTo(0.13, 0); bs.lineTo(0.12, 0.05); bs.quadraticCurveTo(0.06, 0.054, 0.03, 0.03); bs.quadraticCurveTo(0, 0.016, -0.03, 0.03); bs.quadraticCurveTo(-0.06, 0.054, -0.12, 0.05); bs.closePath();
    const blk = add(new T.Mesh(ext(bs, 0.11, 0.005, 3), shell)); blk.position.set(F.x, floorY + 0.012, 0); kit.push(blk); blkRef = blk;
    // mat
    const mg = ext(roundRect(1.95, 0.74, 0.03), 0.008, 0.002, 2); mg.rotateX(-Math.PI / 2);
    const mat = add(new T.Mesh(mg, new T.MeshStandardMaterial({ color: 0x2a2a2d, roughness: 0.96 }))); mat.position.set(-0.03, floorY + 0.006, 0); mat.receiveShadow = true; kit.push(mat);
  }
  // soft contact shadow + real shadow catcher
  S.root.add(blob(2.2, 0.8, floorY + 0.0005));
  const catcher = new T.Mesh(new T.PlaneGeometry(6, 6), new T.ShadowMaterial({ opacity: 0.16 }));
  catcher.rotation.x = -Math.PI / 2; catcher.position.y = floorY + (indoor ? 0.0145 : 0.001); catcher.receiveShadow = true; S.root.add(catcher);
  bike.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  S.fitShadow(floorY);

  // ---- Max's own 3D model file (recoloured to match his photos). The code-built bike stays as the fallback.
  if (opt.model) {
    const url = opt.model;
    const MS = 1.73, MR = [-0.28658, 0.2001], MF = [0.30766, 0.2002]; // model scale (metres) and its axle centres
    const W2 = (x, y) => V(R.x + (x - MR[0]) * MS, R.y + (y - MR[1]) * MS);
    new T.GLTFLoader().load(url, (g) => {
      const m = g.scene;
      m.traverse((o) => { if (o.isMesh) { o.castShadow = true; const mt = o.material; if (mt.normalScale) mt.normalScale.multiplyScalar(0.6); } });
      // the generated wheels are lumpy (wobbly spokes, blobby tyres): drop them and keep the crisp code-built
      // wheels, hubs and calipers instead (the front-wheel triangles are already cut out of the file)
      const rearW = m.getObjectByName("rear");
      if (rearW) rearW.parent.remove(rearW);
      m.scale.setScalar(MS); m.position.set(R.x - MR[0] * MS, R.y - MR[1] * MS, 0);
      const keep = [...kit, front, ...calipers]; if (rear) keep.push(rear);
      for (const c of [...bike.children]) if (!keep.includes(c)) { bike.remove(c); c.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
      bike.add(m);
      const Fm = W2(MF[0], MF[1]);
      if (blkRef) blkRef.position.x = Fm.x;
      front.position.set(Fm.x, Fm.y, 0);
      calipers[0].position.set(Fm.x + Math.cos(calipers[0].userData.ang) * 0.072, Fm.y + Math.sin(calipers[0].userData.ang) * 0.072, -0.05);
      // bottle cages on the model's down tube and seat tube
      const dA = W2(-0.0412, 0.1643), dB = W2(0.1655, 0.4195), sA = W2(-0.0537, 0.1717), sB = W2(-0.1256, 0.4312);
      const dD = new T.Vector3().subVectors(dB, dA).normalize(), sD = new T.Vector3().subVectors(sB, sA).normalize();
      const dN = V(-dD.y, dD.x), sN = V(sD.y, -sD.x);
      bike.add(cage(dA.clone().lerp(dB, 0.3).addScaledVector(dN, 0.033), dD, dN));
      bike.add(cage(sA.clone().lerp(sB, 0.2).addScaledVector(sN, 0.027), sD, sN));
      bike.traverse((o) => { if (o.isMesh && !o.userData.decal) o.castShadow = true; });
      S.model = m;
    }, undefined, (e) => console.warn("bike model", e));
  }

  function tick(t, reduce) {
    if (reduce) return;
    const sp = indoor ? 1.5 : 0.8;
    crank.rotation.z = -t * sp;
    if (!indoor) front.rotation.z = -t * sp * 2.7;
    if (rear) rear.rotation.z = -t * sp * 2.7;
    cas.rotation.z = -t * sp * 2.7;
  }
  return S;
}

// ------------------------------------------------------------------ athlete
// Muscle groups: chest, shoulders, triceps, biceps, back, forearms, core, legs
export function mountAthlete(host, opt) {
  opt = opt || {};
  const S = stage(host, { cam: V(0, 1.05, 3.7), look: V(0, 1.0, 0), fov: 30, yaw: 0.3, sway: 0.5, tick });
  const body = new T.Group(); S.root.add(body);
  const sc = (opt.height || 1.84) / 1.84; body.scale.setScalar(sc);
  S.root.add(blob(1.1, 0.7, 0.0));
  // muscle channels stored in the model file, in this order
  const CH = ["chest", "shoulders", "triceps", "biceps", "back", "forearms", "core"];
  const U = { uOnA: { value: new T.Vector4() }, uOnB: { value: new T.Vector4() }, uLegs: { value: 0 }, uGlow: { value: 1 } };
  const mat = new T.MeshPhysicalMaterial({ color: 0xe9e1dc, roughness: 0.48, metalness: 0.0, clearcoat: 0.25, clearcoatRoughness: 0.6 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 rA; attribute vec4 rB; uniform vec4 uOnA; uniform vec4 uOnB; uniform float uLegs; varying float vHot; varying vec3 vP;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nfloat legs = (1.0 - smoothstep(0.66, 0.72, position.y)) * step(0.1, position.y) * uLegs;\nvHot = clamp(max(max(dot(rA, uOnA), dot(rB.xyz, uOnB.xyz)), legs), 0.0, 1.0); vP = transformed;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uGlow; varying float vHot; varying vec3 vP;")
      .replace("#include <color_fragment>", "#include <color_fragment>\nfloat vShorts = step(abs(vP.x), 0.27) * smoothstep(0.668, 0.676, vP.y) * (1.0 - smoothstep(0.975, 0.985, vP.y));\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.13, 0.55), vHot * 0.92);\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.05, 0.07), vShorts);")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.02, 0.2, 0.95) * vHot * uGlow * (1.0 - vShorts);");
  };
  let mesh = null, targets = opt.targets || [], dead = false;
  function setTargets(list) {
    targets = list || [];
    const on = new Set(targets), f = (k) => (on.has(k) ? 1 : 0);
    U.uOnA.value.set(f("chest"), f("shoulders"), f("triceps"), f("biceps"));
    U.uOnB.value.set(f("back"), f("forearms"), f("core"), 0);
    U.uLegs.value = f("legs");
  }
  setTargets(targets);
  // realistic body: MakeHuman base mesh (CC0), shaped to 184 cm, see vendor/LICENSE-makehuman.txt
  const q = new URL(import.meta.url).search;
  fetch(new URL("./vendor/athlete.bin" + q, import.meta.url)).then((r) => { if (!r.ok) throw new Error("model " + r.status); return r.arrayBuffer(); }).then((buf) => {
    if (dead) return;
    const hd = new DataView(buf, 0, 24);
    const nV = hd.getUint32(4, true), nI = hd.getUint32(8, true);
    let o = 24;
    const i16 = (n) => { const a = new Int16Array(buf, o, n); o += n * 2; const f = new Float32Array(n); for (let k = 0; k < n; k++) f[k] = a[k] / 10000; return f; };
    const pos = i16(nV * 3), up = i16(nV * 3), dn = i16(nV * 3);
    const lab = new Uint8Array(buf, o, nV * 8); o += nV * 8; if (o % 2) o++;
    const idx = new Uint16Array(buf, o, nI);
    const rA = new Float32Array(nV * 4), rB = new Float32Array(nV * 4);
    for (let k = 0; k < nV; k++) for (let c = 0; c < 4; c++) { rA[k * 4 + c] = lab[k * 8 + c] / 255; rB[k * 4 + c] = lab[k * 8 + 4 + c] / 255; }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(pos, 3));
    g.setAttribute("rA", new T.BufferAttribute(rA, 4));
    g.setAttribute("rB", new T.BufferAttribute(rB, 4));
    g.setIndex(new T.BufferAttribute(idx, 1));
    g.morphAttributes.position = [new T.BufferAttribute(up, 3), new T.BufferAttribute(dn, 3)];
    g.morphTargetsRelative = true;
    g.computeVertexNormals();
    mesh = new T.Mesh(g, mat);
    const w = Math.max(-1, Math.min(1, ((opt.weight || 78) - 78) / 20));
    mesh.morphTargetInfluences = [Math.max(0, w), Math.max(0, -w)];
    body.add(mesh);
    S.render();
  }).catch(() => { host.classList.add("hidden"); });
  function tick(t, reduce) { U.uGlow.value = reduce ? 0.9 : 0.75 + Math.sin(t * 2.2) * 0.3; }
  const dispose0 = S.dispose;
  S.dispose = () => { dead = true; dispose0(); };
  S.setTargets = setTargets;
  return S;
}
