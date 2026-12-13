// 3D scenes for the Coach page: an unbranded gravel bike built from simple shapes in code
// (optionally on a generic smart trainer), and a realistic athlete body made from the
// MakeHuman base mesh (CC0 1.0) with highlighted muscle groups.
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

  // soft studio light for the light page: white sky, light grey bounce, one key, one rim
  scene.add(new T.HemisphereLight(0xffffff, 0xd9d7e2, 1.5));
  const key = new T.DirectionalLight(0xffffff, 2.0); key.position.set(2.5, 3.5, 3); scene.add(key);
  const fill = new T.DirectionalLight(0xf1f0ff, 0.7); fill.position.set(-3, 1.5, 2); scene.add(fill);
  const rim = new T.DirectionalLight(0xffffff, 0.9); rim.position.set(-1.5, 2.5, -3); scene.add(rim);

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

// ------------------------------------------------------------------ bike
// Matte periwinkle carbon gravel frame (sloping top tube, seat stays dropped below the
// top tube), tan-wall tyres, black deep rims, 2x crank. Indoors it sits on a generic
// direct-drive trainer with a round flywheel housing, A-frame legs, a front wheel
// block and a floor mat. No brand names or logos anywhere.
export function mountBike(host, opt) {
  opt = opt || {};
  const indoor = !!opt.indoor;
  const S = stage(host, { cam: V(0.1, 0.98, 3.5), look: V(0, 0.44, 0), fov: 28, yaw: -0.55, sway: 0.4, tick });
  const frameMat = new T.MeshPhysicalMaterial({ color: opt.color || 0x8e90e6, metalness: 0.05, roughness: 0.58, clearcoat: 0.25, clearcoatRoughness: 0.7, sheen: 0.4, sheenColor: new T.Color(0xc9c8ff) });
  const black = new T.MeshStandardMaterial({ color: 0x17171b, roughness: 0.55, metalness: 0.2 });
  const gloss = new T.MeshStandardMaterial({ color: 0x101013, roughness: 0.3, metalness: 0.4 });
  const rubber = new T.MeshStandardMaterial({ color: 0x1c1c1f, roughness: 0.95 });
  const tan = new T.MeshStandardMaterial({ color: 0xc89a5c, roughness: 0.8 });
  const metal = new T.MeshStandardMaterial({ color: 0xbfc3cc, roughness: 0.3, metalness: 0.85 });
  const dark = new T.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.4, metalness: 0.7 });
  const spokeM = new T.MeshStandardMaterial({ color: 0x222228, roughness: 0.4, metalness: 0.6 });
  const bike = new T.Group(); S.root.add(bike);

  const R = V(-0.52, 0.36), F = V(0.53, 0.36), BB = V(-0.09, 0.285), SC = V(-0.215, 0.74), HT = V(0.33, 0.81), HB = V(0.375, 0.65);
  const along = (p, q, t) => p.clone().lerp(q, t);
  // main frame: oversized down tube, slim sloping top tube
  bike.add(tube(SC, HT, 0.025, frameMat, 0.022));
  bike.add(tube(BB, HB, 0.04, frameMat, 0.033));
  bike.add(tube(BB, SC, 0.028, frameMat, 0.024));
  bike.add(tube(V(HB.x, HB.y - 0.02), V(HT.x, HT.y + 0.015), 0.036, frameMat, 0.032));
  const junction = new T.Mesh(new T.SphereGeometry(0.03, 16, 12), frameMat); junction.position.copy(SC); bike.add(junction);
  const SSJ = along(BB, SC, 0.83); // seat stays meet the seat tube below the top tube
  for (const z of [-1, 1]) {
    bike.add(tube(V(BB.x, BB.y, 0.032 * z), V(R.x, R.y, 0.068 * z), 0.019, frameMat, 0.012));
    bike.add(tube(V(SSJ.x, SSJ.y, 0.02 * z), V(R.x, R.y + 0.01, 0.068 * z), 0.012, frameMat, 0.009));
    const fc = new T.CatmullRomCurve3([V(HB.x, HB.y, 0.045 * z), V(HB.x + 0.04, HB.y - 0.11, 0.055 * z), V(F.x - 0.02, F.y + 0.07, 0.058 * z), V(F.x, F.y, 0.058 * z)]);
    bike.add(new T.Mesh(new T.TubeGeometry(fc, 20, 0.016, 10, false), frameMat));
  }
  bike.add(tube(V(BB.x, BB.y, -0.048), V(BB.x, BB.y, 0.048), 0.03, frameMat));
  // black seat clamp, long exposed seatpost, saddle
  const sdir = new T.Vector3().subVectors(SC, BB).normalize();
  bike.add(tube(SC.clone().addScaledVector(sdir, -0.01), SC.clone().addScaledVector(sdir, 0.03), 0.03, gloss));
  const SP = SC.clone().addScaledVector(sdir, 0.2);
  bike.add(tube(SC, SP, 0.014, black));
  const saddle = new T.Mesh(new T.CapsuleGeometry(0.034, 0.2, 6, 14), black);
  saddle.rotation.z = Math.PI / 2; saddle.scale.set(1, 0.75, 1.35); saddle.position.set(SP.x + 0.015, SP.y + 0.02, 0); bike.add(saddle);
  // stem, spacers and flared drop bars
  const ST = V(HT.x + 0.1, HT.y + 0.04);
  bike.add(tube(V(HT.x, HT.y + 0.045), V(HT.x, HT.y), 0.02, black));
  bike.add(tube(V(HT.x, HT.y + 0.035), ST, 0.017, black));
  bike.add(tube(V(ST.x, ST.y, -0.21), V(ST.x, ST.y, 0.21), 0.013, black));
  for (const z of [-1, 1]) {
    const c = new T.CatmullRomCurve3([V(ST.x, ST.y, 0.205 * z), V(ST.x + 0.06, ST.y + 0.005, 0.212 * z), V(ST.x + 0.095, ST.y - 0.045, 0.225 * z), V(ST.x + 0.075, ST.y - 0.115, 0.242 * z), V(ST.x + 0.01, ST.y - 0.13, 0.255 * z), V(ST.x - 0.045, ST.y - 0.125, 0.258 * z)]);
    bike.add(new T.Mesh(new T.TubeGeometry(c, 30, 0.013, 8, false), black));
    const hood = new T.Mesh(new T.CapsuleGeometry(0.017, 0.055, 4, 8), black);
    hood.position.set(ST.x + 0.078, ST.y + 0.012, 0.214 * z); hood.rotation.z = -0.9; bike.add(hood);
    const lever = tube(V(ST.x + 0.09, ST.y - 0.01, 0.216 * z), V(ST.x + 0.1, ST.y - 0.1, 0.222 * z), 0.007, black); bike.add(lever);
  }
  // bottle cages on down tube and seat tube
  function cage(p, q) {
    const g = new T.Group(); const dir = new T.Vector3().subVectors(q, p).normalize();
    const c = new T.Mesh(new T.TorusGeometry(0.036, 0.0045, 6, 24, Math.PI * 1.25), black);
    c.rotation.z = -Math.PI * 0.125; c.position.y = 0.05; g.add(c);
    const c2 = c.clone(); c2.position.y = 0.11; g.add(c2);
    g.add(tube(V(-0.036, 0.04), V(-0.036, 0.12), 0.004, black)); g.add(tube(V(0.036, 0.04), V(0.036, 0.12), 0.004, black));
    g.position.copy(p); g.quaternion.setFromUnitVectors(V(0, 1, 0), dir);
    return g;
  }
  const dc = cage(along(BB, HB, 0.28), HB); dc.translateX(-0.04); bike.add(dc);
  const sc = cage(along(BB, SC, 0.18), SC); sc.translateX(0.034); bike.add(sc);

  // wheels: tan-wall tyres, black deep rims, disc rotors
  function wheel() {
    const g = new T.Group();
    g.add(new T.Mesh(new T.TorusGeometry(0.343, 0.024, 14, 80), rubber));
    const wall = new T.Mesh(new T.TorusGeometry(0.326, 0.02, 12, 80), tan); wall.scale.z = 1.05; g.add(wall);
    const rim = new T.Mesh(new T.TorusGeometry(0.3, 0.014, 10, 80), black); rim.scale.set(1, 1, 0.9); g.add(rim);
    const hub = new T.Mesh(new T.CylinderGeometry(0.02, 0.02, 0.11, 16), black); hub.rotation.x = Math.PI / 2; g.add(hub);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, side = i % 2 ? 1 : -1;
      g.add(tube(V(0, 0, 0.035 * side), V(Math.cos(a) * 0.288, Math.sin(a) * 0.288, 0.004 * side), 0.0016, spokeM));
    }
    const rotor = new T.Mesh(new T.RingGeometry(0.045, 0.08, 40), new T.MeshStandardMaterial({ color: 0xbfc3cc, roughness: 0.3, metalness: 0.85, side: T.DoubleSide }));
    rotor.position.z = -0.058; g.add(rotor);
    const caliperHolder = new T.Mesh(new T.CircleGeometry(0.03, 20), dark); caliperHolder.position.z = -0.06; g.add(caliperHolder);
    return g;
  }
  const front = wheel(); front.position.copy(F); bike.add(front);
  let rear = null;
  if (!indoor) { rear = wheel(); rear.position.copy(R); bike.add(rear); }
  // cassette, rear derailleur, 2x crank
  const cas = new T.Group(); cas.position.set(R.x, R.y, 0.045);
  for (let i = 0; i < 12; i++) { const c = new T.Mesh(new T.CylinderGeometry(0.024 + i * 0.0045, 0.024 + i * 0.0045, 0.0022, 28), metal); c.rotation.x = Math.PI / 2; c.position.z = 0.026 - i * 0.0038; cas.add(c); }
  bike.add(cas);
  const rd = new T.Group(); rd.position.set(R.x + 0.005, R.y - 0.09, 0.075);
  rd.add(tube(V(0, 0.07), V(0.01, -0.02), 0.012, black));
  const pulley1 = new T.Mesh(new T.CylinderGeometry(0.016, 0.016, 0.008, 16), black); pulley1.rotation.x = Math.PI / 2; pulley1.position.set(0.01, -0.02, 0); rd.add(pulley1);
  const pulley2 = pulley1.clone(); pulley2.position.set(0.035, -0.08, 0); rd.add(pulley2);
  rd.add(tube(V(0.01, -0.02), V(0.035, -0.08), 0.01, black));
  bike.add(rd);
  const crank = new T.Group(); crank.position.set(BB.x, BB.y, 0);
  const big = new T.Mesh(new T.TorusGeometry(0.105, 0.008, 8, 56), gloss); big.position.z = 0.074; crank.add(big);
  const small = new T.Mesh(new T.TorusGeometry(0.076, 0.007, 8, 48), gloss); small.position.z = 0.066; crank.add(small);
  const spider = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 0.012, 4), black); spider.rotation.x = Math.PI / 2; spider.position.z = 0.07; crank.add(spider);
  for (const [z, sgn] of [[0.085, 1], [-0.085, -1]]) {
    const arm = new T.Mesh(new T.BoxGeometry(0.024, 0.172, 0.016), black); arm.position.set(0, -0.086 * sgn, z); crank.add(arm);
    const ped = new T.Mesh(new T.BoxGeometry(0.07, 0.014, 0.075), black); ped.position.set(0, -0.172 * sgn, z + 0.045 * Math.sign(z)); crank.add(ped);
  }
  bike.add(crank);
  const chainM = new T.MeshStandardMaterial({ color: 0x8a8d96, metalness: 0.8, roughness: 0.35 });
  bike.add(tube(V(BB.x, BB.y + 0.105, 0.072), V(R.x, R.y + 0.045, 0.045), 0.004, chainM));
  bike.add(tube(V(BB.x, BB.y - 0.105, 0.072), V(R.x + 0.04, R.y - 0.17, 0.07), 0.004, chainM));

  let floorY = 0.0;
  if (indoor) {
    // generic direct-drive trainer: round flywheel housing, A-frame legs, wheel block, mat
    floorY = -0.03;
    const shell = new T.MeshStandardMaterial({ color: 0x1a1a1e, roughness: 0.5, metalness: 0.25 });
    const cover = new T.MeshStandardMaterial({ color: 0x2c2d33, roughness: 0.3, metalness: 0.5 });
    const tr = new T.Group(); tr.position.copy(R); bike.add(tr);
    const body = new T.Mesh(new T.CylinderGeometry(0.075, 0.075, 0.12, 28), shell); body.rotation.x = Math.PI / 2; body.position.set(0, -0.02, 0); tr.add(body);
    const fly = new T.Mesh(new T.CylinderGeometry(0.2, 0.2, 0.05, 56), shell); fly.rotation.x = Math.PI / 2; fly.position.set(-0.04, -0.04, 0.105); tr.add(fly);
    const lid = new T.Mesh(new T.CylinderGeometry(0.19, 0.19, 0.012, 56), cover); lid.rotation.x = Math.PI / 2; lid.position.set(-0.04, -0.04, 0.135); tr.add(lid);
    const rim2 = new T.Mesh(new T.TorusGeometry(0.195, 0.008, 8, 64), shell); rim2.position.set(-0.04, -0.04, 0.132); tr.add(rim2);
    const back = new T.Mesh(new T.CylinderGeometry(0.11, 0.11, 0.07, 36), shell); back.rotation.x = Math.PI / 2; back.position.set(-0.1, -0.13, -0.04); tr.add(back);
    const groundY = -R.y + floorY + 0.012;
    // legs: one forward, one back, each ending in a crossbar foot with round caps
    for (const [x0, x1] of [[0.02, 0.27], [-0.05, -0.3]]) {
      for (const z of [-0.04, 0.04]) tr.add(tube(V(x0, -0.08, z), V(x1, groundY + 0.028, z), 0.018, shell));
      tr.add(tube(V(x1, groundY + 0.022, -0.27), V(x1, groundY + 0.022, 0.27), 0.022, shell));
      for (const z of [-0.27, 0.27]) { const cap = new T.Mesh(new T.CylinderGeometry(0.03, 0.03, 0.03, 20), cover); cap.rotation.x = Math.PI / 2; cap.position.set(x1, groundY + 0.026, z); tr.add(cap); }
    }
    tr.add(tube(V(0, -0.02, -0.06), V(0, -0.02, 0.06), 0.012, metal)); // through axle
    // front wheel block
    const blk = new T.Mesh(new T.BoxGeometry(0.26, 0.05, 0.12), shell); blk.position.set(F.x, floorY + 0.025 + 0.012, 0); bike.add(blk);
    // floor mat
    const mat = new T.Mesh(new T.BoxGeometry(1.95, 0.012, 0.72), new T.MeshStandardMaterial({ color: 0x232327, roughness: 0.95 }));
    mat.position.set(-0.02, floorY + 0.006, 0); bike.add(mat);
  }
  S.root.add(blob(2.3, 0.9, floorY + 0.0005));

  function tick(t, reduce) {
    if (reduce) return;
    const sp = indoor ? 1.6 : 0.9;
    crank.rotation.z = -t * sp;
    if (!indoor) front.rotation.z = -t * sp * 2.6;
    if (rear) rear.rotation.z = -t * sp * 2.6;
    cas.rotation.z = -t * sp * 2.6;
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
