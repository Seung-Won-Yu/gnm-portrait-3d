import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

// 바닥, 발밑 그늘, 의자, 휴대폰, 컵
export function makeProps({ scene, man, bones, BG, meta }) {
  const std = (c, r = 0.7, x = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, ...x });
  const mesh = (g, m, x = 0, y = 0, z = 0, p) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; p?.add(o); return o; };
  const at = { value: new THREE.Vector3() };
  const canvas = (n, f) => { const c = document.createElement("canvas"); c.width = c.height = n; f(c.getContext("2d"), n); return new THREE.CanvasTexture(c); };

  // 바닥: 걸음이 보이도록 옅은 이음매와 얼룩을 두고, 멀어지면 배경에 섞인다
  const tile = canvas(512, (g, n) => {
    const im = g.createImageData(n, n), low = (s) => { const k = n / s, a = Array.from({ length: s * s }, Math.random); return (x, y) => { const u = x / k, v = y / k, i = u | 0, j = v | 0, f = u - i, h = v - j, p = (a, b) => a * (1 - f * f * (3 - 2 * f)) + b * f * f * (3 - 2 * f), w = h * h * (3 - 2 * h), q = (i, j) => a[(j % s) * s + (i % s)]; return p(q(i, j), q(i + 1, j)) * (1 - w) + p(q(i, j + 1), q(i + 1, j + 1)) * w; }; }, A = low(4), B = low(16), C = low(64);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const e = Math.min(x, y, n - x, n - y), v = 238 + (A(x, y) - 0.5) * 14 + (B(x, y) - 0.5) * 9 + (C(x, y) - 0.5) * 7 + (Math.random() - 0.5) * 7 - (e < 1.6 ? 52 : e < 3 ? 16 : 0), i = (y * n + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    g.putImageData(im, 0, 0);
  });
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping; tile.anisotropy = 16; tile.repeat.set(36, 36);
  const fm = new THREE.MeshLambertMaterial({ map: tile, transparent: true });
  fm.color.setRGB(0.42, 0.415, 0.42);
  fm.onBeforeCompile = (s) => {
    s.uniforms.uAt = at; s.uniforms.uBg = { value: BG };
    s.vertexShader = "varying vec3 vW;\n" + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vW = (modelMatrix * vec4(position, 1.)).xyz;");
    s.fragmentShader = "uniform vec3 uAt; uniform vec3 uBg; varying vec3 vW;\n" + s.fragmentShader.replace("#include <opaque_fragment>", "float far_ = smoothstep(.8, 7.5, distance(vW.xz, uAt.xz)); outgoingLight = mix(outgoingLight, uBg, far_);\n#include <opaque_fragment>");
  };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(43.2, 43.2).rotateX(-Math.PI / 2), fm); floor.renderOrder = -3; scene.add(floor);
  // 그림자는 발에서 멀어질수록 옅어진다
  const sm = new THREE.ShadowMaterial({ opacity: 0.42 }); sm.onBeforeCompile = (s) => {
    s.uniforms.uAt = at; s.vertexShader = "varying vec3 vW;\n" + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vW = (modelMatrix * vec4(position, 1.)).xyz;");
    s.fragmentShader = "uniform vec3 uAt; varying vec3 vW;\n" + s.fragmentShader.replace("#include <tonemapping_fragment>", "gl_FragColor.a *= 1. - smoothstep(.15, 1.25, distance(vW.xz, uAt.xz));\n#include <tonemapping_fragment>");
  };
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.8).rotateX(-Math.PI / 2), sm); shade.receiveShadow = true; shade.renderOrder = -2; scene.add(shade);
  // 발밑 접촉 그늘
  const soft = canvas(128, (g, n) => { const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2); r.addColorStop(0, "rgba(0,0,0,.62)"); r.addColorStop(0.5, "rgba(0,0,0,.26)"); r.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = r; g.fillRect(0, 0, n, n); });
  const blob = (w, d) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: soft, transparent: true, depthWrite: false })); o.renderOrder = -1; scene.add(o); return o; };
  const feet = { left: blob(0.21, 0.42), right: blob(0.21, 0.42) }, under = blob(1.0, 1.0), ring = new THREE.Mesh(new THREE.RingGeometry(0.075, 0.09, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1b1b1d, transparent: true, opacity: 0, depthWrite: false }));
  ring.renderOrder = -1; scene.add(ring);

  // 의자
  const chair = new THREE.Group(), wood = new THREE.MeshPhysicalMaterial({ color: 0x6d4a2f, roughness: 0.72, specularIntensity: 0.22 }), pad = std(0x3a3d42, 0.95); scene.add(chair);
  const leg = (x, z, h, y, tx, tz) => { const o = mesh(new THREE.CylinderGeometry(0.016, 0.012, h, 14), wood, x, y, z, chair); o.rotation.set(tx, 0, tz); };
  for (const x of [-1, 1]) { leg(x * 0.19, 0.18, 0.43, 0.215, -0.06, x * 0.06); leg(x * 0.18, -0.19, 0.43, 0.215, 0.10, x * 0.05); leg(x * 0.18, -0.235, 0.46, 0.65, -0.13, 0); }
  mesh(new RoundedBoxGeometry(0.44, 0.026, 0.43, 4, 0.012), wood, 0, 0.421, 0, chair); mesh(new RoundedBoxGeometry(0.41, 0.032, 0.40, 5, 0.016), pad, 0, 0.443, 0, chair);
  for (const [y, h, z] of [[0.83, 0.10, -0.257], [0.68, 0.045, -0.238]]) { const o = mesh(new RoundedBoxGeometry(0.40, h, 0.018, 4, 0.008), wood, 0, y, z, chair); o.rotation.x = -0.13; }

  // 휴대폰과 컵: 오른손 뼈에 붙는다
  const phone = new THREE.Group(); mesh(new RoundedBoxGeometry(0.072, 0.148, 0.0085, 5, 0.004), std(0x17181b, 0.35, { metalness: 0.3 }), 0, 0, 0, phone);
  const screen = mesh(new THREE.PlaneGeometry(0.066, 0.141), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.30, 0.36, 0.44) }), 0, 0, 0.0046, phone); screen.castShadow = false;
  const mug = new THREE.Group(), glaze = std(0xd9d4c8, 0.32); { const p = [[0, -0.007], [0.034, -0.007], [0.0375, -0.003], [0.0385, 0.012], [0.0385, 0.09], [0.0375, 0.0925], [0.0355, 0.09], [0.0355, 0.012], [0, 0.010]].map(([x, y]) => new THREE.Vector2(x, y - 0.046)); mesh(new THREE.LatheGeometry(p, 48), glaze, 0, 0, 0, mug); const h = mesh(new THREE.TorusGeometry(0.025, 0.0055, 12, 28, Math.PI * 1.15), glaze, 0, 0.002, 0.036, mug); h.rotation.set(0, -Math.PI / 2, 0); h.rotation.z = -Math.PI * 0.57; mesh(new THREE.CircleGeometry(0.0355, 32).rotateX(-Math.PI / 2), std(0x2a1710, 0.15), 0, 0.028, 0, mug); }
  // 컵을 올려 두는 둥근 탁자
  const table = new THREE.Group(), TOP = 0.90; scene.add(table);
  mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.022, 48), wood, 0, TOP - 0.011, 0, table); mesh(new THREE.CylinderGeometry(0.018, 0.018, TOP - 0.03, 20), wood, 0, (TOP - 0.03) / 2, 0, table); mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.018, 40), wood, 0, 0.009, 0, table);
  const pools = { chair: blob(0.8, 0.8), table: blob(0.55, 0.55) };
  // 컵에서 오르는 김
  const puff = canvas(64, (g, n) => { const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2); r.addColorStop(0, "rgba(255,255,255,.55)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, n, n); });
  const steam = [0, 1, 2, 3].map(() => { const o = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, transparent: true, depthWrite: false, opacity: 0 })); scene.add(o); return o; });
  // 휴대폰 화면: 글과 그림이 손가락을 따라 올라간다
  const feed = canvas(256, (g, n) => { g.fillStyle = "#e9edf2"; g.fillRect(0, 0, n, n); for (let i = 0; i < 4; i++) { const y = i * 64; g.fillStyle = ["#9db4c8", "#c9b196", "#a8bfa4", "#b7a9c4"][i]; g.fillRect(16, y + 6, 224, 30); g.fillStyle = "#7d8794"; g.fillRect(16, y + 42, 180, 5); g.fillRect(16, y + 52, 120, 5); } });
  feed.wrapS = feed.wrapT = THREE.RepeatWrapping; feed.colorSpace = THREE.SRGBColorSpace; feed.repeat.set(1, 1.6); screen.material.map = feed; screen.material.color.setScalar(0.62);
  phone.visible = false;
  const q = new THREE.Quaternion(), v = new THREE.Vector3(), s = (t, a, b) => THREE.MathUtils.smoothstep(t, a, b);
  let pulse = 0, held = false, clock = 0, mugIn = 1; const up = THREE.Object3D.DEFAULT_UP, hq = new THREE.Quaternion(), home = { yaw: 0 }, inHand = {};
  const api = {
    chair, phone, mug, floor, table, steam,
    // 가운데 자리를 두고 왼쪽에 의자, 오른쪽에 탁자를 놓는다
    set(x, z, yaw) { const y = meta().floor; chair.position.set(-0.95, 0, -0.75).applyAxisAngle(up, yaw); table.position.set(0.95, 0, -0.30).applyAxisAngle(up, yaw); for (const o of [chair, table]) { o.position.x += x; o.position.z += z; o.position.y = y; } chair.rotation.y = yaw + 0.35; home.yaw = yaw - 0.30; api.rest(); },
    // 앉을 자리와 탁자 앞에 설 자리
    seat() { const p = new THREE.Vector3(0, 0, meta().seatZ + 0.045).applyAxisAngle(up, chair.rotation.y); return { p: chair.position.clone().sub(p), yaw: chair.rotation.y }; },
    stand() { return { p: table.position.clone().sub(new THREE.Vector3(-0.17, 0, 0.42).applyAxisAngle(up, home.yaw)), yaw: home.yaw }; },
    rest() { held = false; mug.removeFromParent(); scene.add(mug); const p = new THREE.Vector3(0, 0, -0.09).applyAxisAngle(up, home.yaw); mug.position.copy(table.position).add(p); mug.position.y = meta().floor + TOP + 0.053; mug.quaternion.setFromAxisAngle(up, home.yaw + Math.PI); },
    // 컵을 잡을 때 손목이 있어야 할 자리와 방향
    grip(at, q) { hq.setFromAxisAngle(up, home.yaw); q.copy(hq).multiply(inHand.turn); at.set(0, 0, -0.09).applyAxisAngle(up, home.yaw).add(table.position); at.y = meta().floor + TOP + 0.053; return at.sub(v.copy(inHand.mug).applyQuaternion(q)); },
    take() { held = true; mug.removeFromParent(); bones.right_hand.add(mug); mug.position.copy(inHand.mug); mug.quaternion.copy(inHand.mugQ); },
    get held() { return held; },
    // 가구를 뚫고 걷지 않게 밀어낸다
    block(p, r = 0.36) { for (const o of [chair, table]) { const R = r + (o === chair ? 0.06 : 0), x = p.x - o.position.x, z = p.z - o.position.z, d = Math.hypot(x, z); if (d < R && d > 1e-4) { p.x += (x / d) * (R - d); p.z += (z / d) * (R - d); } } },
    ready() {
      const m = meta(), a = new THREE.Vector3(...m.grip.along), p = new THREE.Vector3(...m.grip.palm), u = a.clone().cross(p), h = bones.right_hand;
      floor.position.y = m.floor; shade.position.y = m.floor + 0.0015; h.add(phone);
      phone.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(a.clone().cross(p), a, p)); phone.position.copy(a).multiplyScalar(0.118).addScaledVector(p, 0.030);
      const o = p.clone().addScaledVector(a, -p.dot(a)).normalize(), w = a.clone().cross(o);
      inHand.mugQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(p.clone().negate(), u, a.clone().negate())); inHand.mug = a.clone().multiplyScalar(0.082).addScaledVector(p, 0.050);
      inHand.turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(o, w, a)).invert(); // 손의 (손바닥, 위, 손끝) 을 몸의 (왼쪽, 위, 앞) 으로
      api.set(0, 0, 0);
    },
    place(o) { chair.position.copy(o.position); chair.position.y = meta().floor; chair.rotation.y = o.rotation.y; v.set(0, 0, meta().seatZ + 0.045).applyAxisAngle(THREE.Object3D.DEFAULT_UP, o.rotation.y); chair.position.x += v.x; chair.position.z += v.z; },
    mark(p) { ring.position.set(p.x, meta().floor + 0.004, p.z); pulse = 1; },
    update(body, dt) {
      const m = meta(), T = (c) => (m.clips[c].n - 1) / m.clips[c].fps; at.value.copy(man.position); shade.position.x = man.position.x; shade.position.z = man.position.z;
      const g = body.act === "휴대폰 보기" ? s(body.actT, 0.25, 0.6) * (1 - s(body.actT, T("phone") - 0.6, T("phone") - 0.25)) : 0;
      const inUse = body.act === "휴대폰 보기" && body.real; phone.visible = inUse ? body.actT < T("phone") - 0.12 : g > 0.01; phone.scale.setScalar(inUse ? 1 : Math.max(g, 0.01));
      if (body.act === "마시기" ? !held && !body.real : held && !body.act && !body.reach) { if (body.act) api.take(); else { api.rest(); mugIn = 0; } } mugIn = Math.min(1, mugIn + dt * 5); mug.scale.setScalar(Math.max(0.01, s(mugIn, 0, 1)));
      clock += dt; feed.offset.y = -body.scroll; mug.getWorldPosition(v); steam.forEach((o, i) => { const k = (clock * 0.32 + i / 4) % 1; o.position.set(v.x + Math.sin(clock * 0.9 + i * 2 + k * 3) * 0.012 * k, v.y + 0.045 + k * 0.13, v.z + Math.cos(clock * 0.7 + i * 1.7) * 0.010 * k); o.scale.setScalar(0.03 + k * 0.06); o.material.opacity = 0.20 * Math.sin(k * Math.PI) * mugIn; });
      pools.chair.position.set(chair.position.x, m.floor + 0.0012, chair.position.z); pools.table.position.set(table.position.x, m.floor + 0.0012, table.position.z); pools.chair.material.opacity = pools.table.material.opacity = 0.5;
      pulse = Math.max(0, pulse - dt * 1.1); ring.material.opacity = pulse * 0.7; ring.scale.setScalar(1 + (1 - pulse) * 0.6);
      man.updateMatrixWorld(true);
      for (const k in feet) { bones[k + "_foot"].getWorldPosition(v); bones[k + "_toe_base"].getWorldPosition(at.toe ||= new THREE.Vector3()); const o = feet[k], y = Math.min(v.y - 0.075, at.toe.y - 0.02) - m.floor; o.position.set((v.x + at.toe.x) / 2, m.floor + 0.002, (v.z + at.toe.z) / 2); o.rotation.y = Math.atan2(at.toe.x - v.x, at.toe.z - v.z); o.material.opacity = 0.95 * (1 - s(y, 0, 0.12)); }
      bones.hips.getWorldPosition(v); under.position.set(v.x, m.floor + 0.001, v.z); under.material.opacity = 0.42;
    },
  };
  return api;
}
