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
