// 3D scenes for the Coach page: an unbranded gravel bike (optionally on a smart trainer)
// and an athlete figure with highlighted muscle groups. Everything is built from simple
// shapes in code, so there are no model files or third-party designs involved.
import * as T from "./vendor/three.min.js";

const V = (x, y, z) => new T.Vector3(x, y, z || 0);

// ------------------------------------------------------------------ shared stage
function stage(host, opt) {
  const canvas = document.createElement("canvas");
  canvas.className = "c3d";
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:pan-y";
  host.append(canvas);
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(opt.fov || 30, 1, 0.1, 50);
  camera.position.copy(opt.cam);
  camera.lookAt(opt.look);

  scene.add(new T.HemisphereLight(0xe6ecff, 0x2a1522, 0.9));
  const key = new T.DirectionalLight(0xffffff, 2.4); key.position.set(2.5, 3.5, 3); scene.add(key);
  const blue = new T.PointLight(0x3d82ff, 6, 8, 1.6); blue.position.set(-2.2, 1.4, -1.5); scene.add(blue);
  const pink = new T.PointLight(0xff6fb0, 3.5, 8, 1.6); pink.position.set(2.2, 0.8, -1.8); scene.add(pink);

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

  function dispose() { stop(); io.disconnect(); renderer.dispose(); canvas.remove(); }
  return { scene, root, camera, renderer, dispose, render: () => renderer.render(scene, camera) };
}

function shadowTex() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, "rgba(0,0,0,0.55)"); gr.addColorStop(1, "rgba(0,0,0,0)");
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

// ------------------------------------------------------------------ bike
export function mountBike(host, opt) {
  opt = opt || {};
  const indoor = !!opt.indoor;
  const S = stage(host, { cam: V(0.15, 0.95, 3.35), look: V(0, 0.42, 0), fov: 28, yaw: -0.5, sway: 0.4, tick });
  const frameMat = new T.MeshPhysicalMaterial({ color: opt.color || 0xb8a6e3, metalness: 0.45, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.12 });
  const black = new T.MeshStandardMaterial({ color: 0x141418, roughness: 0.45, metalness: 0.3 });
  const rubber = new T.MeshStandardMaterial({ color: 0x1a1a1d, roughness: 0.92 });
  const tan = new T.MeshStandardMaterial({ color: 0xa88458, roughness: 0.85 });
  const metal = new T.MeshStandardMaterial({ color: 0xc9ccd4, roughness: 0.25, metalness: 0.9 });
  const spokeM = new T.MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.4, metalness: 0.7 });
  const bike = new T.Group(); S.root.add(bike);
  bike.position.x = 0.02;

  const R = V(-0.52, 0.36), F = V(0.52, 0.36), BB = V(-0.09, 0.285), SC = V(-0.235, 0.77), HT = V(0.33, 0.8), HB = V(0.372, 0.655);
  // main frame
  bike.add(tube(SC, HT, 0.026, frameMat, 0.023));
  bike.add(tube(BB, HB, 0.037, frameMat, 0.032));
  bike.add(tube(BB, SC, 0.026, frameMat, 0.021));
  bike.add(tube(HB, HT, 0.034, frameMat));
  for (const z of [-1, 1]) {
    bike.add(tube(V(BB.x, BB.y, 0.03 * z), V(R.x, R.y, 0.066 * z), 0.018, frameMat, 0.012));
    bike.add(tube(V(SC.x + 0.012, SC.y - 0.05, 0.022 * z), V(R.x, R.y, 0.066 * z), 0.011, frameMat, 0.009));
    const fc = new T.CatmullRomCurve3([V(HB.x, HB.y + 0.01, 0.045 * z), V(HB.x + 0.05, HB.y - 0.12, 0.055 * z), V(F.x - 0.015, F.y + 0.06, 0.057 * z), V(F.x, F.y, 0.057 * z)]);
    bike.add(new T.Mesh(new T.TubeGeometry(fc, 20, 0.014, 10, false), frameMat));
  }
  const bbShell = tube(V(BB.x, BB.y, -0.045), V(BB.x, BB.y, 0.045), 0.026, frameMat); bike.add(bbShell);
  // seatpost, saddle
  const sdir = new T.Vector3().subVectors(SC, BB).normalize();
  const SP = SC.clone().addScaledVector(sdir, 0.16);
  bike.add(tube(SC, SP, 0.0135, black));
  const saddle = new T.Mesh(new T.CapsuleGeometry(0.035, 0.2, 6, 14), black);
  saddle.rotation.z = Math.PI / 2; saddle.scale.set(1, 1, 1.3); saddle.position.set(SP.x + 0.01, SP.y + 0.02, 0); bike.add(saddle);
  // stem and drop bars (flared for gravel)
  const ST = V(HT.x + 0.1, HT.y + 0.035);
  bike.add(tube(V(HT.x, HT.y + 0.03), V(HT.x, HT.y - 0.005), 0.018, black));
  bike.add(tube(V(HT.x, HT.y + 0.025), ST, 0.016, black));
  bike.add(tube(V(ST.x, ST.y, -0.21), V(ST.x, ST.y, 0.21), 0.0125, black));
  for (const z of [-1, 1]) {
    const c = new T.CatmullRomCurve3([V(ST.x, ST.y, 0.205 * z), V(ST.x + 0.06, ST.y + 0.005, 0.212 * z), V(ST.x + 0.095, ST.y - 0.045, 0.225 * z), V(ST.x + 0.075, ST.y - 0.115, 0.242 * z), V(ST.x + 0.01, ST.y - 0.13, 0.255 * z), V(ST.x - 0.045, ST.y - 0.125, 0.258 * z)]);
    bike.add(new T.Mesh(new T.TubeGeometry(c, 30, 0.0125, 8, false), black));
    const hood = new T.Mesh(new T.CapsuleGeometry(0.016, 0.05, 4, 8), black);
    hood.position.set(ST.x + 0.075, ST.y + 0.01, 0.214 * z); hood.rotation.z = -0.9; bike.add(hood);
  }

  // wheels
  function wheel(spin) {
    const g = new T.Group();
    const tire = new T.Mesh(new T.TorusGeometry(0.345, 0.023, 14, 72), rubber); g.add(tire);
    const wall = new T.Mesh(new T.TorusGeometry(0.327, 0.012, 10, 72), tan); g.add(wall);
    const rim = new T.Mesh(new T.TorusGeometry(0.313, 0.011, 10, 72), black); g.add(rim);
    const hub = new T.Mesh(new T.CylinderGeometry(0.018, 0.018, 0.11, 16), metal); hub.rotation.x = Math.PI / 2; g.add(hub);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, side = i % 2 ? 1 : -1;
      g.add(tube(V(0, 0, 0.035 * side), V(Math.cos(a) * 0.305, Math.sin(a) * 0.305, 0.004 * side), 0.0015, spokeM));
    }
    const rotor = new T.Mesh(new T.RingGeometry(0.045, 0.08, 40), metal); rotor.position.z = -0.058; g.add(rotor);
    rotor.material = rotor.material.clone(); rotor.material.side = T.DoubleSide;
    g.userData.spin = spin;
    return g;
  }
  const front = wheel(true); front.position.copy(F); bike.add(front);
  let rear = null;
  if (!indoor) { rear = wheel(true); rear.position.copy(R); bike.add(rear); }
  // cassette and drivetrain
  const cas = new T.Group(); cas.position.set(R.x, R.y, 0.045);
  for (let i = 0; i < 11; i++) { const c = new T.Mesh(new T.CylinderGeometry(0.025 + i * 0.0045, 0.025 + i * 0.0045, 0.0022, 28), metal); c.rotation.x = Math.PI / 2; c.position.z = 0.025 - i * 0.004; cas.add(c); }
  bike.add(cas);
  const crank = new T.Group(); crank.position.set(BB.x, BB.y, 0);
  const ring = new T.Mesh(new T.TorusGeometry(0.1, 0.006, 8, 48), black); ring.position.z = 0.07; crank.add(ring);
  const spider = new T.Mesh(new T.CylinderGeometry(0.05, 0.05, 0.01, 5), black); spider.rotation.x = Math.PI / 2; spider.position.z = 0.068; crank.add(spider);
  for (const [z, sgn] of [[0.08, 1], [-0.08, -1]]) {
    const arm = new T.Mesh(new T.BoxGeometry(0.022, 0.172, 0.014), black); arm.position.set(0, -0.086 * sgn, z); crank.add(arm);
    const ped = new T.Mesh(new T.BoxGeometry(0.07, 0.016, 0.08), black); ped.position.set(0, -0.172 * sgn, z + 0.045 * Math.sign(z)); crank.add(ped);
  }
  bike.add(crank);
  // chain (two straight runs)
  const chainM = new T.MeshStandardMaterial({ color: 0x7a7d86, metalness: 0.8, roughness: 0.35 });
  bike.add(tube(V(BB.x, BB.y + 0.1, 0.07), V(R.x, R.y + 0.045, 0.045), 0.004, chainM));
  bike.add(tube(V(BB.x, BB.y - 0.1, 0.07), V(R.x, R.y - 0.045, 0.045), 0.004, chainM));

  let floorY = 0.0;
  if (indoor) {
    // generic direct-drive smart trainer (no branding)
    floorY = -0.045;
    const shell = new T.MeshStandardMaterial({ color: 0x1b1b20, roughness: 0.4, metalness: 0.4 });
    const glow = new T.MeshStandardMaterial({ color: 0x3d82ff, emissive: 0x3d82ff, emissiveIntensity: 1.6, roughness: 0.4 });
    const tr = new T.Group(); tr.position.copy(R); bike.add(tr);
    const fly = new T.Mesh(new T.CylinderGeometry(0.17, 0.17, 0.085, 48), shell); fly.rotation.x = Math.PI / 2; fly.position.z = -0.005; tr.add(fly);
    const ringG = new T.Mesh(new T.TorusGeometry(0.15, 0.006, 8, 64), glow); ringG.position.z = -0.05; tr.add(ringG);
    const ringG2 = ringG.clone(); ringG2.position.z = 0.04; tr.add(ringG2);
    const axleY = -R.y + floorY;
    tr.add(tube(V(0, 0, 0), V(-0.18, axleY + 0.03, 0), 0.03, shell));
    tr.add(tube(V(0, 0, 0), V(0.2, axleY + 0.03, 0), 0.03, shell));
    for (const x of [-0.2, 0.22]) { const foot = new T.Mesh(new T.BoxGeometry(0.06, 0.035, 0.62), shell); foot.position.set(x, axleY + 0.0175, 0); tr.add(foot); }
    const riser = new T.Mesh(new T.BoxGeometry(0.34, 0.045, 0.2), shell); riser.position.set(F.x, floorY + 0.0225 - 0.0, 0); bike.add(riser);
    bike.userData.trainer = { ringG, ringG2, glow };
  }
  S.root.add(blob(2.1, 0.75, floorY + 0.001));
  // soft floor disc
  const floor = new T.Mesh(new T.CircleGeometry(1.4, 64), new T.MeshStandardMaterial({ color: 0x120a10, roughness: 1, transparent: true, opacity: 0.55 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = floorY; S.root.add(floor);

  function tick(t, reduce) {
    if (reduce) return;
    const sp = indoor ? 1.6 : 0.9;
    crank.rotation.z = -t * sp;
    front.rotation.z = indoor ? 0 : -t * sp * 2.6;
    if (rear) rear.rotation.z = -t * sp * 2.6;
    cas.rotation.z = -t * sp * 2.6;
    if (bike.userData.trainer) bike.userData.trainer.glow.emissiveIntensity = 1.2 + Math.sin(t * 2) * 0.5;
  }
  return S;
}

// ------------------------------------------------------------------ athlete
// Muscle groups: chest, shoulders, triceps, biceps, back, forearms, core, legs
export function mountAthlete(host, opt) {
  opt = opt || {};
  const S = stage(host, { cam: V(0, 1.1, 3.55), look: V(0, 0.96, 0), fov: 30, yaw: 0.35, sway: 0.55, tick });
  const skin = new T.MeshStandardMaterial({ color: 0xd9c8bd, roughness: 0.55, metalness: 0.05 });
  const muscleBase = new T.MeshStandardMaterial({ color: 0xcdb9ad, roughness: 0.5, metalness: 0.05 });
  const hot = new T.MeshStandardMaterial({ color: 0x4a8cff, emissive: 0x2f6bff, emissiveIntensity: 0.9, roughness: 0.35 });
  const shorts = new T.MeshStandardMaterial({ color: 0x17121a, roughness: 0.8 });
  const shoes = new T.MeshStandardMaterial({ color: 0x1c1c22, roughness: 0.6 });
  const body = new T.Group(); S.root.add(body);
  const g = Math.sqrt((opt.weight || 78) / 78);
  body.scale.set(g, (opt.height || 1.84) / 1.84, g);

  const ell = (x, y, z, sx, sy, sz, mat, rx, ry, rz) => {
    const m = new T.Mesh(new T.SphereGeometry(1, 28, 20), mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz);
    m.rotation.set(rx || 0, ry || 0, rz || 0); body.add(m); return m;
  };
  const limb = (a, b, r, mat, r2) => { const m = tube(a, b, r, mat, r2); body.add(m); const c1 = new T.Mesh(new T.SphereGeometry(r, 18, 12), mat); c1.position.copy(a); body.add(c1); return m; };
  const groups = { chest: [], shoulders: [], triceps: [], biceps: [], back: [], forearms: [], core: [], legs: [] };
  const mus = (grp, m) => { m.material = muscleBase; groups[grp].push(m); return m; };

  // head and neck
  ell(0, 1.715, 0.005, 0.098, 0.118, 0.105, skin);
  limb(V(0, 1.56), V(0, 1.64), 0.056, skin);
  // torso (V-taper)
  ell(0, 1.385, -0.005, 0.185, 0.165, 0.115, skin);
  ell(0, 1.17, 0, 0.145, 0.16, 0.098, skin);
  const hips = ell(0, 0.985, 0, 0.165, 0.11, 0.108, shorts);
  // muscles on torso
  for (const s of [-1, 1]) {
    mus("chest", ell(0.083 * s, 1.405, 0.083, 0.088, 0.07, 0.042, null, 0.15, 0, -0.15 * s));
    mus("shoulders", ell(0.215 * s, 1.455, 0.0, 0.072, 0.072, 0.078, null));
    mus("back", ell(0.12 * s, 1.31, -0.07, 0.075, 0.135, 0.045, null, 0, 0, 0.25 * s));
    mus("core", ell(0.112 * s, 1.16, 0.035, 0.028, 0.09, 0.045, null));
  }
  mus("back", ell(0, 1.5, -0.06, 0.15, 0.07, 0.055, null));
  mus("core", ell(0, 1.175, 0.072, 0.075, 0.13, 0.03, null));
  // arms (slight A-pose)
  for (const s of [-1, 1]) {
    const sh = V(0.235 * s, 1.44), el = V(0.29 * s, 1.16), wr = V(0.325 * s, 0.92);
    limb(sh, el, 0.046, skin, 0.042);
    limb(el, wr, 0.04, skin, 0.03);
    const hand = ell(0.33 * s, 0.85, 0.005, 0.03, 0.06, 0.04, skin);
    const mid = sh.clone().lerp(el, 0.5);
    const ang = Math.atan2(el.x - sh.x, sh.y - el.y);
    mus("biceps", ell(mid.x, mid.y, 0.028, 0.038, 0.105, 0.034, null, 0, 0, ang));
    mus("triceps", ell(mid.x + 0.005 * s, mid.y + 0.01, -0.028, 0.04, 0.115, 0.034, null, 0, 0, ang));
    const fm = el.clone().lerp(wr, 0.4), fang = Math.atan2(wr.x - el.x, el.y - wr.y);
    mus("forearms", ell(fm.x, fm.y, 0.004, 0.038, 0.1, 0.036, null, 0, 0, fang));
    // legs
    const hip = V(0.095 * s, 0.94), kn = V(0.11 * s, 0.52), an = V(0.115 * s, 0.1);
    limb(hip, kn, 0.078, skin, 0.06);
    limb(kn, an, 0.056, skin, 0.04);
    mus("legs", ell(0.105 * s, 0.73, 0.035, 0.07, 0.17, 0.06, null));
    mus("legs", ell(0.115 * s, 0.36, -0.03, 0.05, 0.11, 0.05, null));
    const shoe = new T.Mesh(new T.BoxGeometry(0.1, 0.06, 0.26), shoes); shoe.position.set(0.12 * s, 0.035, 0.05); body.add(shoe);
    const sl = ell(0.1 * s, 0.9, 0, 0.09, 0.09, 0.1, shorts); sl.scale.y = 0.12;
  }
  void hips;
  S.root.add(blob(0.9, 0.6, 0.0));

  function setTargets(list) {
    const on = new Set(list || []);
    for (const k in groups) for (const m of groups[k]) m.material = on.has(k) ? hot : muscleBase;
  }
  setTargets(opt.targets);
  function tick(t, reduce) { if (!reduce) hot.emissiveIntensity = 0.75 + Math.sin(t * 2.2) * 0.35; }
  S.setTargets = setTargets;
  return S;
}
