// 머리카락: 가닥 하나하나를 카메라를 향한 가는 띠로 그린다. 멀어지면 가닥 수를 줄이고 그만큼 굵게 한다
import * as THREE from "three";

const STEP = 5e-5, MID = new THREE.Vector3(0.004, 0.42, 0.052);
function unpack(buf) {
  const v = new DataView(buf), n = v.getUint32(0, true), k = v.getUint32(4, true), m = n * (6 + (k - 2) * 3), u = new Uint8Array(buf, 8);
  const s = new Int16Array(m); for (let i = 0; i < m; i++) s[i] = u[i] | (u[m + i] << 8);
  const L = u.subarray(m * 2, m * 2 + n * k), C = u.subarray(m * 2 + n * k, m * 2 + n * k + n * 3), W = u.subarray(m * 2 + n * (k + 3));
  const P = new Float32Array(n * k * 3), D = new Uint8Array(n * k * 4);
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {
      let p = s[a * n + i], d = s[(3 + a) * n + i], o = (i * k) * 3 + a; P[o] = p * STEP; p += d; P[o + 3] = p * STEP;
      for (let j = 0; j < k - 2; j++) { d += s[6 * n + (j * 3 + a) * n + i]; p += d; P[o + (j + 2) * 3] = p * STEP; }
    }
    let l = 0; for (let j = 0; j < k; j++) { l = (l + L[j * n + i]) & 255; const o = (i * k + j) * 4; for (let a = 0; a < 3; a++) D[o + a] = (l * C[a * n + i]) / 255; D[o + 3] = W[i]; }
  }
  return { n, k, P, D };
}
function build({ n, k, P, D }) {
  const N = n * k * 2, pos = new Float32Array(N * 3), tan = new Int8Array(N * 4), col = new Uint8Array(N * 4), ix = new Uint32Array(n * (k - 1) * 6); let q = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) {
    const c = (i * k + j) * 3, a = j ? c - 3 : c, b = j < k - 1 ? c + 3 : c, x = P[b] - P[a], y = P[b + 1] - P[a + 1], z = P[b + 2] - P[a + 2], l = 127 / (Math.hypot(x, y, z) || 1);
    for (let s = 0; s < 2; s++) { const o = (i * k + j) * 2 + s; pos.set([P[c], P[c + 1], P[c + 2]], o * 3); tan[o * 4] = x * l; tan[o * 4 + 1] = y * l; tan[o * 4 + 2] = z * l; tan[o * 4 + 3] = s ? j + 1 : -(j + 1); const e = (i * k + j) * 4; for (let g = 0; g < 4; g++) col[o * 4 + g] = D[e + g]; }
    if (j < k - 1) { const o = (i * k + j) * 2; ix[q++] = o; ix[q++] = o + 1; ix[q++] = o + 3; ix[q++] = o; ix[q++] = o + 3; ix[q++] = o + 2; }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("tang", new THREE.BufferAttribute(tan, 4)); g.setAttribute("tint", new THREE.BufferAttribute(col, 4, true)); g.setIndex(new THREE.BufferAttribute(ix, 1)); return g;
}
export function makeHair({ renderer, uniforms }) {
  const u = { uT: uniforms.wind, uS: uniforms.sway, uAt: { value: new THREE.Vector3(0, 9, 0) }, uPush: { value: new THREE.Vector3() }, uW: { value: 1 }, uPx: { value: 0.001 }, uMin: { value: 1 }, uFar: { value: 0 }, uMid: { value: MID } }, K = "8.";
  const head = `attribute vec4 tang, tint; uniform float uT, uW, uPx, uMin, uFar; uniform vec3 uS, uMid, uAt, uPush; varying vec3 vT, vHue, vOut; varying float vA, vAlong;\n`;
  const move = `#include <begin_vertex>
      float at_ = (abs(tang.w) - 1.) / (${K} - 1.), tip_ = at_ * at_;
      transformed += tip_ * (uS + .0011 * vec3(sin(uT*1.7+position.y*38.+position.z*21.), .35*sin(uT*2.1+position.x*44.), sin(uT*1.3+position.x*29.)));
      { vec3 d_ = position - uAt; transformed += uPush * exp(-dot(d_, d_) * 420.) * at_ * (.6 + .4 * sin(position.x * 310. + position.z * 270.)); } // 손이나 커서가 스친 자리`;
  // 가닥마다 밝기와 색이 조금씩 다르다. 스무 가닥에 한 가닥은 햇빛에 바랜 밝은 가닥, 뿌리는 짙고 끝은 옅다
  const widen = (px) => `#include <project_vertex>
      { vec3 t_ = normalize(mat3(modelViewMatrix) * tang.xyz), e_ = ${px ? "normalize(mvPosition.xyz)" : "vec3(0., 0., -1.)"}, s_ = cross(t_, e_); s_ /= max(length(s_), .02);
        float w_ = .00034 * uW * tint.a * 1.275 * mix(1., .28, smoothstep(.45, 1., at_)) * mix(.75, 1., smoothstep(0., .2, at_)), m_ = ${px ? "uPx * uMin * -mvPosition.z" : "0."}, f_ = max(w_, m_);
        mvPosition.xyz += s_ * sign(tang.w) * f_ * .5; gl_Position = projectionMatrix * mvPosition; ${px ? "vT = t_; float id_ = fract(sin(floor(float(gl_VertexID) / 16.) * 12.9898) * 43758.5453), ib_ = fract(id_ * 71.31), ic_ = fract(id_ * 317.7); vHue = pow(tint.rgb, vec3(2.5)) * 1.46 * mix(mix(.50, 1.42, ib_ * ib_ * .6 + ib_ * .4), .84, uFar * .75) * mix(.80, 1.16, at_); float gr_ = dot(vHue, vec3(.35, .5, .15)); vHue = mix(vHue, vec3(gr_) * vec3(1.30, .98, .62), .10 + .16 * ic_ * (1. - uFar)); if (ic_ > .945 && uFar < .5) vHue = vHue * 1.5 + vec3(.030, .023, .014) * at_; vA = clamp((w_ / f_ * (1. + uFar * 1.6) - id_ * .55) / .45, 0., 1.); vA = mix(vA, smoothstep(.2, .6, vA), uFar); vAlong = at_; vOut = normalMatrix * normalize(position - uMid);" : ""} }`;
  // 한 칸보다 가는 가닥은 흐리게 그리는 대신 그 비율만큼만 골라 그린다 (vA)
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.585, 0.63, 0.65), roughness: 1, metalness: 0, side: THREE.DoubleSide, alphaToCoverage: true });
  // 가장자리 투명도가 화면 자체에 남으면 페이지 배경이 비친다: 색만 쓰고 투명도는 건드리지 않는다
  Object.assign(m, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = head + s.vertexShader.replace("#include <begin_vertex>", move).replace("#include <project_vertex>", widen(true));
    s.fragmentShader = "varying vec3 vT, vHue, vOut; varying float vA, vAlong; uniform float uFar;\n" + s.fragmentShader
      // 가닥끼리 드리운 그림자는 속으로 빛이 새어 완전히 검지 않다
      .replace("#include <lights_fragment_begin>", THREE.ShaderChunk.lights_fragment_begin.replaceAll("getShadow(", ".42 + .58 * getShadow("))
      .replace("#include <color_fragment>", "diffuseColor.rgb *= vHue; diffuseColor.a = vA; if (vA < .12) discard;")
      // 띠의 앞뒤와 상관없이, 머리 바깥을 향하되 가닥에 수직인 쪽으로 빛을 받는다
      .replace("#include <normal_fragment_begin>", "vec3 T_ = normalize(vT), o_ = normalize(vOut); vec3 normal = normalize(mix(o_, o_ - T_ * dot(o_, T_), .55)); vec3 nonPerturbedNormal = normal;")
      // 머리카락 윤기: 가닥을 따라 퍼지는 띠 모양 빛 두 겹 (겉의 흰빛, 속을 지나온 금빛)
      .replace("#include <opaque_fragment>", `#if NUM_DIR_LIGHTS > 0
        { vec3 V_ = normalize(vViewPosition), lit_ = reflectedLight.directDiffuse / max(diffuseColor.rgb, vec3(.004)); float k_ = dot(lit_, vec3(.333)); vec3 L_ = directionalLights[0].direction;
          vec3 t1 = normalize(T_ + o_ * .10), t2 = normalize(T_ - o_ * .14), H_ = normalize(L_ + V_); float a1 = sqrt(max(0., 1. - pow(dot(t1, H_), 2.))), a2 = sqrt(max(0., 1. - pow(dot(t2, H_), 2.)));
          outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse; // 기본 반사는 어두운 골을 뿌옇게 만들어 뺀다
          outgoingLight += k_ * (pow(a1, 90.) * .024 * (1. - uFar * .8) * vec3(1., .88, .70) + pow(a2, 22.) * .55 * diffuseColor.rgb) * (1. - uFar * .6);
          outgoingLight += diffuseColor.rgb * vec3(1., .72, .45) * pow(clamp(dot(-V_, L_), 0., 1.), 4.) * .5; }
      #endif
      #include <opaque_fragment>`);
  };
  // 그림자는 앞쪽 일부 가닥만 굵게 드리운다
  const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  depth.onBeforeCompile = (s) => { Object.assign(s.uniforms, u, { uW: { value: 4 } }); s.vertexShader = head.replace("varying vec3 vT, vHue, vOut; varying float vA, vAlong;", "") + s.vertexShader.replace("#include <begin_vertex>", move).replace("#include <project_vertex>", widen(false)); };
  const parts = [], ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), size = new THREE.Vector2();
  function attach(bone, o) { bone.add(o); o.position.copy(bone.userData.rest).negate(); o.frustumCulled = false; }
  const rub = { x: new THREE.Vector3(), v: new THREE.Vector3(), a: new THREE.Vector3() };
  return {
    parts,
    // 스친 자리(머리뼈 기준)와 미는 힘. 힘이 끊기면 출렁이며 돌아온다
    rub(at, force) { u.uAt.value.lerp(at, rub.x.lengthSq() < 1e-6 ? 1 : 0.35); rub.v.addScaledVector(force, 1); },
    step(dt) { rub.a.copy(rub.x).multiplyScalar(-130).addScaledVector(rub.v, -9); rub.v.addScaledVector(rub.a, dt).clampLength(0, 0.55); rub.x.addScaledVector(rub.v, dt).clampLength(0, 0.022); u.uPush.value.copy(rub.x); },
    add(buf, bone) {
      const d = unpack(buf), g = build(d), o = new THREE.Mesh(g, m); o.receiveShadow = true; attach(bone, o); parts.push({ o, n: d.n, per: (d.k - 1) * 6 });
      if (parts.length === 1) { const c = new THREE.BufferGeometry(); c.setIndex(g.index); for (const a of ["position", "tang", "tint"]) c.setAttribute(a, g.attributes[a]); c.setDrawRange(0, 2600 * (d.k - 1) * 6); const s = new THREE.Mesh(c, ghost); s.castShadow = true; s.customDepthMaterial = depth; attach(bone, s); }
      return o;
    },
    // 거리에 맞춰 가닥 수와 굵기를 정한다
    lod(dist, camera, far) {
      renderer.getDrawingBufferSize(size); u.uPx.value = 2 / (camera.projectionMatrix.elements[5] * size.y); u.uFar.value = far;
      const all = parts.reduce((a, p) => a + p.n, 0), want = Math.min(all, Math.round(THREE.MathUtils.lerp(all, 13000, THREE.MathUtils.smoothstep(dist, 1.0, 3.0)))); let left = want;
      for (const p of parts) { const c = Math.min(p.n, left); left -= c; p.o.visible = c > 0; p.o.geometry.setDrawRange(0, c * p.per); }
      u.uW.value = Math.pow(61000 / Math.max(want, 1), 0.72); u.uMin.value = THREE.MathUtils.lerp(0.9, 1.25, far);
    },
  };
}
