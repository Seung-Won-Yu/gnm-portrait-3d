// 살아 있는 느낌: 무게 옮기기, 출발·멈춤의 쏠림, 숨, 누르면 반응, 물건 집기, 발 고정
import * as THREE from "three";
const V3 = () => new THREE.Vector3(), Q4 = () => new THREE.Quaternion(), ss = THREE.MathUtils.smoothstep, clamp = THREE.MathUtils.clamp;

// 뼈 둘(팔·다리)을 굽혀 끝을 목표에 맞춘다. w 는 섞는 정도, hq 는 끝뼈가 향할 방향
const A = V3(), B = V3(), C = V3(), T = V3(), D = V3(), P = V3(), n1 = V3(), n2 = V3(), q1 = Q4(), q2 = Q4(), q3 = Q4();
const aim = (bone, from, to) => { q1.setFromUnitVectors(from, to); bone.getWorldQuaternion(q2); bone.parent.getWorldQuaternion(q3).invert(); bone.quaternion.copy(q3.multiply(q1).multiply(q2)); bone.updateMatrixWorld(true); };
export function limb(a, b, c, target, w, pole, hq, soft = 0, mem = null) {
  if (w < 0.001) return; c.getWorldQuaternion(limb.q); a.getWorldPosition(A); b.getWorldPosition(B); c.getWorldPosition(C); T.copy(C).lerp(target, w);
  const l1 = A.distanceTo(B), l2 = B.distanceTo(C); D.copy(T).sub(A); let d = D.length(); const far = (l1 + l2) * (1 - soft * 1.5), give = (l1 + l2) * soft * 1.4; if (soft && d > far) d = far + give * (1 - Math.exp(-(d - far) / give)); /* 다 펴지기 직전에는 천천히 펴져 무릎이 튀지 않는다 */ d = clamp(d, Math.abs(l1 - l2) + 0.01, (l1 + l2) * 0.999); D.normalize();
  P.copy(B).sub(A).normalize(); if (pole) P.addScaledVector(pole, 0.35 * w); P.addScaledVector(D, -P.dot(D)).normalize();
  if (mem) { if (mem.on) { mem.p.lerp(P, 1 - Math.exp(-mem.dt * 9)); P.copy(mem.p).addScaledVector(D, -mem.p.dot(D)).normalize(); } mem.p.copy(P); mem.on = true; } // 굽히는 방향을 앞 순간에서 이어받는다
  const x = (l1 * l1 + d * d - l2 * l2) / (2 * d), y = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  n1.copy(B).sub(A).normalize(); n2.copy(D).multiplyScalar(x).addScaledVector(P, y).normalize(); aim(a, n1, n2);
  b.getWorldPosition(B); c.getWorldPosition(C); T.copy(A).addScaledVector(D, d); n1.copy(C).sub(B).normalize(); n2.copy(T).sub(B).normalize(); aim(b, n1, n2);
  if (hq) limb.q.slerp(hq, w); c.parent.getWorldQuaternion(q3).invert(); c.quaternion.copy(q3.multiply(limb.q)); c.updateMatrixWorld(true);
}
limb.q = Q4();

export function makeLife({ man, bones, body, calm }) {
  const E = new THREE.Euler(), Q = Q4(), v = V3(), foot = { left: null, right: null }, YUP = new THREE.Vector3(0, 1, 0); let base = null, sink = 0;
  for (const s in foot) foot[s] = { a: V3(), q: Q4(), was: null, p: V3(), yaw: 0, on: false, off: V3(), offYaw: 0, u: -1, from: V3(), out: V3(), turn: 0 };
  const turn = (n, x, y, z) => bones[n].quaternion.multiply(Q.setFromEuler(E.set(x, y, z)));
  const spring = (k, c) => ({ x: 0, v: 0, to(t, dt) { this.v += ((t - this.x) * k - this.v * c) * dt; this.x += this.v * dt; return this.x; } });
  const lean = spring(70, 9), roll = spring(60, 8), twist = spring(60, 8), dip = spring(80, 10), shift = { x: 0, to: 0, next: 4 };
  let last = 0, tired = 0, phase = 0, sigh = 9, nextSigh = 14, t = 0;
  const spots = [["head", 0, 0.09, 0.02, 0.125], ["spine_3", 0, 0.03, 0.02, 0.17], ["spine_1", 0, 0.05, 0.02, 0.16], ["hips", 0, 0, 0, 0.17]];
  for (const s of ["left", "right"]) { const k = s === "left" ? 1 : -1; spots.push([`${s}_arm`, k * 0.02, -0.02, 0, 0.09], [`${s}_elbow`, 0, 0, 0, 0.08], [`${s}_hand`, k * 0.02, -0.07, 0.02, 0.10], [`${s}_leg`, 0, -0.16, 0, 0.12], [`${s}_knee`, 0, -0.02, 0, 0.11], [`${s}_foot`, 0, -0.02, 0.06, 0.12]); }
  // 디딘 발은 그 자리에 붙어 있고, 몸이 앞서가면 한 발씩 떼어 따라온다
  const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
  function plant(s, dt) {
    const f = foot[s], o = foot[s === "left" ? "right" : "left"], a = f.a, sp = f.was ? Math.hypot(a.x - f.was.x, a.z - f.was.z) / Math.max(dt, 1e-3) : 0; (f.was ??= V3()).copy(a);
    const low = a.y - base < 0.016, slow = body.v < 0.2; let turnBy = 0;
    const loose = () => { f.on = false; f.off.copy(f.p).sub(a).setY(0); f.offYaw = wrap(f.yaw - body.yaw); };
    if (f.on && (Math.hypot(f.p.x - a.x, f.p.z - a.z) > 0.9)) { f.on = false; f.off.set(0, 0, 0); f.offYaw = 0; }
    if (f.on && (!low)) loose();
    if (f.on && f.u < 0 && o.u < 0) {
      const e = Math.hypot(f.p.x - a.x, f.p.z - a.z), y = Math.abs(wrap(f.yaw - body.yaw)), oe = o.on ? Math.hypot(o.p.x - o.a.x, o.p.z - o.a.z) : 0;
      if ((e > (slow ? 0.03 : 0.17) || y > (slow ? 0.16 : 0.5)) && e >= oe - 0.01) { f.u = 0; f.on = false; f.from.copy(f.p); f.offYaw = f.yaw; f.span = Math.min(1, 0.45 + e * 2.2 + y * 0.5); }
    }
    // 멈추는 중에 바닥을 스치는 발은 들어서 내려놓는다
    if (!f.on && f.u < 0 && low && sp >= 0.5 && L.acc < -1) { f.u = 0; f.from.copy(f.out); f.offYaw = body.yaw + f.offYaw; f.span = 0.5; }
    if (f.u >= 0) {
      f.u += dt / (0.26 + 0.16 * f.span); const u = Math.min(1, f.u), k = u * u * u * (u * (6 * u - 15) + 10); f.out.copy(f.from).lerp(a, k); f.out.y = Math.max(a.y, base) + 0.055 * f.span * Math.sin(Math.PI * Math.min(1, u * 1.04)) ** 1.5; turnBy = wrap(f.offYaw - body.yaw) * (1 - k); f.tip = Math.sin(Math.PI * u) * (1 - u) * 0.5 * f.span;
      if (u >= 1) { f.u = -1; f.tip = 0; f.off.set(0, 0, 0); f.offYaw = 0; if (low) { f.on = true; f.p.copy(a); f.yaw = body.yaw; } }
    } else if (f.on) { f.out.set(f.p.x, a.y, f.p.z); turnBy = wrap(f.yaw - body.yaw); } else {
      const k = Math.exp(-dt * 11); f.off.multiplyScalar(k); f.offYaw *= k; f.out.copy(a).add(f.off); turnBy = f.offYaw;
      if (low && sp < 0.5) { f.on = true; f.p.copy(f.out); f.yaw = body.yaw + f.offYaw; }
    }
    if (f.tip) f.q.multiply(Q.setFromEuler(E.set(f.tip, 0, 0))); f.q.premultiply(Q.setFromAxisAngle(YUP, turnBy));
  }
  // 늘어진 손이 허벅지에 파묻히지 않게 팔을 바깥으로 벌린다. 허벅지는 옆 10.5cm, 앞뒤 10cm인 기둥으로 본다
  const away = { left: 0, right: 0 }, NEAR = ["hand", "hand_middle_2", "hand_index_3", "hand_thumb_3"], side = V3(), front = V3();
  function clear(s, dt) {
    const g = s === "left" ? 1 : -1, arm = bones[`${s}_arm`]; let need = 0; side.set(Math.cos(body.yaw) * g, 0, -Math.sin(body.yaw) * g); front.set(Math.sin(body.yaw), 0, Math.cos(body.yaw));
    bones[`${s}_leg`].getWorldPosition(A); bones[`${s}_knee`].getWorldPosition(B); arm.getWorldPosition(D);
    if (!body.sit) for (const n of NEAR) { // 앉으면 손을 무릎에 얹으므로 서서히 푼다
      const b = bones[`${s}_${n}`]; if (!b) continue; b.getWorldPosition(C); const k = (C.y - A.y) / (B.y - A.y); if (k < -0.25 || k > 1) continue;
      T.copy(A).lerp(B, k); P.copy(C).sub(T); const z = P.dot(front) / 0.10; if (Math.abs(z) >= 1) continue;
      need = Math.max(need, (0.105 * Math.sqrt(1 - z * z) * ss(k, -0.25, 0) + 0.017 - P.dot(side)) / Math.max(0.3, D.y - C.y));
    }
    away[s] += (clamp(need, 0, 0.3) - away[s]) * (1 - Math.exp(-dt * (body.sit ? 5 : 14))); if (away[s] < 1e-3) return;
    arm.getWorldQuaternion(q2); arm.parent.getWorldQuaternion(q3).invert(); arm.quaternion.copy(q3.multiply(q1.setFromAxisAngle(front, g * away[s])).multiply(q2)); arm.updateMatrixWorld(true);
  }
  const L = {
    feel: null, feelT: 0, pokes: 0, pokeT: 0, get tired() { return tired; }, breath: 0,
    acc: 0, foot, next: null, mood(n, s, then) { L.feel = n; L.feelT = s; L.next = then || null; },
    // 어디를 눌렀는지: 뼈마다 둔 공 가운데 가장 앞에 맞는 것
    hit(ray) {
      let best = null; for (const [n, x, y, z, r] of spots) { const b = bones[n]; if (!b) continue; v.set(x, y, z).applyQuaternion(b.getWorldQuaternion(Q)).add(b.getWorldPosition(P)); const m = v.sub(ray.origin), along = m.dot(ray.direction), d2 = m.lengthSq() - along * along; if (along > 0 && d2 < r * r) { const at = along - Math.sqrt(r * r - d2); if (!best || at < best.at) best = { n, at }; } }
      return best;
    },
    // 밀린 방향으로 몸이 흔들렸다가 제자리로 돌아온다
    push(n, dir) {
      v.copy(dir).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -body.yaw); const k = n === "head" ? 0.7 : n.includes("leg") || n.includes("knee") || n.includes("foot") ? 0.35 : 1.15;
      lean.v += v.z * 1.1 * k; roll.v -= v.x * 1.0 * k; if (n.startsWith("left")) twist.v -= 1.4; if (n.startsWith("right")) twist.v += 1.4; dip.v -= 0.10 * k; L.pokes = L.pokeT > 0 ? L.pokes + 1 : 1; L.pokeT = 3.5;
    },
    // 바탕 동작 위에 얹는다
    over(dt, still) {
      t += dt; L.feelT -= dt; if (L.feelT <= 0) { const q = L.next; L.feel = null; if (q) L.mood(...q); } L.pokeT -= dt;
      const acc = clamp((body.v - last) / Math.max(dt, 1e-3), -4, 4); last = body.v; L.acc = acc; lean.to(clamp(acc * 0.034, -0.10, 0.09), dt); roll.to(-body.yawV * Math.min(body.v, 2) * 0.012, dt); twist.to(0, dt); dip.to(0, dt);
      tired = clamp(tired + dt * (body.v > 1.9 ? 0.11 : -0.07), 0, 1); phase += dt * (1.35 + tired * 2.3); if (t > nextSigh) { sigh = 0; nextSigh = t + 16 + Math.random() * 14; } sigh += dt;
      const deep = still && sigh < 3.4 ? Math.sin((sigh / 3.4) * Math.PI) ** 2 : 0, br = calm ? 0 : Math.sin(phase) * (1 + tired * 2.6) + deep * 3.2; L.breath = br;
      if (t > shift.next) { shift.to = shift.to > 0 ? -0.6 - Math.random() * 0.4 : 0.6 + Math.random() * 0.4; if (Math.random() < 0.25) shift.to = 0; shift.next = t + 5 + Math.random() * 7; }
      shift.x += ((still && !calm ? shift.to : 0) - shift.x) * (1 - Math.exp(-dt * (still ? 1.5 : 5)));
      man.updateMatrixWorld(true);
      for (const s in foot) { bones[`${s}_foot`].getWorldPosition(foot[s].a); foot[s].len = foot[s].a.distanceTo(bones[`${s}_leg`].getWorldPosition(A)) + 0.002; bones[`${s}_foot`].getWorldQuaternion(foot[s].q); }
      base ??= (foot.left.a.y + foot.right.a.y) / 2; for (const s in foot) plant(s, dt);
      if (!body.sit) { bones.hips.position.x += shift.x * 0.024; bones.hips.position.y += dip.x - Math.abs(shift.x) * 0.004; bones.hips.position.z += lean.x * 0.10; turn("hips", 0, shift.x * 0.05, -shift.x * 0.035); turn("spine_1", 0, -shift.x * 0.04, shift.x * 0.045); }
      // 디딘 발에 다리가 모자라면 골반을 낮춘다
      let need = 0; if (!body.sit) { man.updateMatrixWorld(true); for (const s in foot) { const l = bones[`${s}_leg`], k = bones[`${s}_knee`], c = bones[`${s}_foot`]; l.getWorldPosition(A); k.getWorldPosition(B); c.getWorldPosition(C); need = Math.max(need, foot[s].out.distanceTo(A) - Math.max(foot[s].len, (A.distanceTo(B) + B.distanceTo(C)) * 0.985)); } }
      sink += (clamp(need * 1.15, 0, 0.07) - sink) * (1 - Math.exp(-dt * (need > sink ? 26 : 9))); if (!body.sit) bones.hips.position.y -= sink;
      for (const [n, k] of [["spine_1", 0.30], ["spine_2", 0.35], ["spine_3", 0.35]]) turn(n, lean.x * k, twist.x * k, roll.x * k);
      turn("neck", -lean.x * 0.5, -twist.x * 0.35, -roll.x * 0.4 - shift.x * 0.012);
      turn("spine_3", -br * 0.007 + tired * 0.03, 0, 0); for (const s of ["left_shoulder", "right_shoulder"]) bones[s].position.y = bones[s].userData.pos.y + br * 0.0012 + tired * 0.003;
      // 걸음마다 똑같지 않게: 팔 흔들림과 상체가 조금씩 달라진다
      if (body.v > 0.05 && !calm) { const k = ss(body.v, 0.05, 1), n1_ = Math.sin(t * 0.9) * Math.sin(t * 0.37 + 1), n2_ = Math.sin(t * 0.71 + 2) * Math.sin(t * 0.29); turn("spine_2", n2_ * 0.018 * k, n1_ * 0.035 * k, n2_ * 0.014 * k); turn("left_arm", n1_ * 0.07 * k, 0, 0); turn("right_arm", n2_ * 0.07 * k, 0, 0); turn("head", n1_ * 0.02 * k, n2_ * 0.03 * k, 0); }
      // 손가락은 늘 아주 조금씩 움직인다
      if (!calm) for (const s of ["left", "right"]) ["index", "middle", "ring", "pinky"].forEach((f, i) => { const b = bones[`${s}_hand_${f}_2`]; if (b) b.quaternion.multiply(Q.setFromEuler(E.set(-0.045 * Math.sin(t * 0.7 + i * 0.9 + (s === "left" ? 2 : 0)) * Math.sin(t * 0.23 + i), 0, 0))); });
      man.updateMatrixWorld(true);
      for (const s in foot) limb(bones[`${s}_leg`], bones[`${s}_knee`], bones[`${s}_foot`], foot[s].out, 1, v.set(Math.sin(body.yaw), 0, Math.cos(body.yaw)), foot[s].q, 0.004);
      for (const s in foot) clear(s, dt);
    },
  };
  return L;
}
