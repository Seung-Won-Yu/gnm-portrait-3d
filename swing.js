// 옷자락의 관성: 바지통과 셔츠 밑단이 몸보다 늦게 끌려오고, 빠르게 움직이면 물결이 아래로 흘러내린다
import * as THREE from "three";
const ss = THREE.MathUtils.smoothstep, clamp = THREE.MathUtils.clamp;
// 천은 몸에 막혀 한쪽으로만 부푼다. 그래서 앞·뒤·왼쪽·오른쪽을 따로 두고, 물결은 두 박자로 나눠 흐르게 한다
const DIR = [[1, 0], [-1, 0], [0, 1], [0, -1]], PER = DIR.length + 2;
const PARTS = {
  shirt: [{ bone: "spine_1", top: -0.04, low: -0.36, cx: 0, cz: 0.005, wave: 3, drop: 17, far: 0.035, rip: 0.007, lag: 0.030, side: 0, down: 0.25 }],
  pants: [1, -1].map((side) => ({ bone: side > 0 ? "left_knee" : "right_knee", top: -0.52, low: -1.08, cx: 0.16 * side, cz: -0.05, wave: 2, drop: 15, far: 0.034, rip: 0.008, lag: 0.013, side, down: 0.30 })),
};
const ARM = /arm|elbow|hand/;

export function makeSwing(calm) {
  const parts = [], v = new THREE.Vector3(), q = new THREE.Vector3(), m = new THREE.Matrix4();
  // 옷 그물에 흔들림 모양을 덧붙인다. 붙인 개수를 돌려준다
  function add(kind, mesh, pos, nor) {
    const g = mesh.geometry, P = g.attributes.position, N = g.attributes.normal, n = P.count, first = pos.length, names = mesh.skeleton.bones.map((b) => b.name), wi = g.attributes.skinIndex, ww = g.attributes.skinWeight;
    for (const c of PARTS[kind]) {
      const at = pos.length, D = Array.from({ length: PER }, () => new Float32Array(n * 3)), E = Array.from({ length: PER }, () => new Float32Array(n * 3));
      for (let i = 0; i < n; i++) {
        const x = P.getX(i), y = P.getY(i), z = P.getZ(i); let w = ss(-y, -c.top, -c.low); if (w <= 0 || (c.side && x * c.side < 0)) continue;
        if (kind === "shirt") { let arm = 0; for (let k = 0; k < 4; k++) if (ARM.test(names[wi.getComponent(i, k)])) arm += ww.getComponent(i, k); w *= 1 - ss(arm, 0.05, 0.4); }
        else w *= ss(Math.abs(x), 0.01, 0.06);
        const a = Math.atan2(z - c.cz, x - c.cx), ox = Math.cos(a), oz = Math.sin(a);
        DIR.forEach(([dx, dz], k) => { const s = w * w * (0.03 + 0.97 * ss(ox * dx + oz * dz, -0.35, 0.9)) * c.far; D[k][i * 3] = dx * s; D[k][i * 3 + 2] = dz * s; });
        const ph = c.wave * a + c.drop * y, r = 0.09, nx = N.getX(i), nz = N.getZ(i);
        for (let k = 0; k < 2; k++) { const h = Math.cos(ph - k * Math.PI / 2) * w * c.rip, s = Math.sin(ph - k * Math.PI / 2) * w * c.rip, j = DIR.length + k; D[j][i * 3] = nx * h; D[j][i * 3 + 2] = nz * h; E[j][i * 3] = -oz * s * c.wave / r; E[j][i * 3 + 1] = s * c.drop; E[j][i * 3 + 2] = ox * s * c.wave / r; }
      }
      pos.push(...D); nor.push(...E);
      parts.push({ c, mesh, at, i: names.indexOf(c.bone), p: new THREE.Vector3(), avg: new THREE.Vector3(), x: new THREE.Vector3(), vx: new THREE.Vector3(), on: false, phase: 0, amp: 0 });
    }
    return pos.length - first;
  }
  function step(dt) {
    if (dt <= 0) return;
    for (const s of parts) {
      const { c } = s, b = s.mesh.skeleton.bones[s.i]; m.multiplyMatrices(b.matrixWorld, s.mesh.skeleton.boneInverses[s.i]); // 처음 자세의 자리를 지금 자리로 옮기는 행렬
      q.set(c.cx, THREE.MathUtils.lerp(c.top, c.low, 0.8), c.cz).applyMatrix4(m);
      if (!s.on) { s.p.copy(q); s.on = true; continue; }
      v.copy(q).sub(s.p).divideScalar(dt).clampLength(0, 5); s.p.copy(q); s.avg.lerp(v, 1 - Math.exp(-dt * 2.5));
      const speed = v.length(); if (!c.side) v.addScaledVector(s.avg, -0.75); // 셔츠는 고른 속도에서는 조금만 밀린다
      v.y *= c.down; v.multiplyScalar(-c.lag * (calm ? 0.4 : 1) / c.far);
      for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) { const h = Math.min(left, 1 / 120); s.vx.addScaledVector(q.copy(v).sub(s.x), 210 * h).multiplyScalar(Math.exp(-13 * h)); s.x.addScaledVector(s.vx, h); }
      const e = m.elements, X = s.x, lx = e[0] * X.x + e[1] * X.y + e[2] * X.z, lz = e[8] * X.x + e[9] * X.y + e[10] * X.z, I = s.mesh.morphTargetInfluences;
      DIR.forEach(([dx, dz], k) => { I[s.at + k] = clamp(lx * dx + lz * dz, 0, 1); });
      const want = calm ? 0 : clamp(speed * (c.side ? 0.30 : 0.35), 0, 1); s.amp += (want - s.amp) * (1 - Math.exp(-dt * (want > s.amp ? 9 : 3))); s.phase += dt * (3 + speed * 3.2);
      I[s.at + 4] = Math.cos(s.phase) * s.amp; I[s.at + 5] = -Math.sin(s.phase) * s.amp;
    }
  }
  return { add, step };
}
