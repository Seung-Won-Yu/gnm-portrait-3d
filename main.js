import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { makeProps } from "./props.js";

const $ = (id) => document.getElementById(id);
const canvas = $("view"), load = $("load"), hint = $("hint");
const touch = matchMedia("(pointer:coarse)").matches;
const calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
const { clamp, lerp, smoothstep, damp } = THREE.MathUtils;
const fail = (t) => { load.hidden = false; $("loadText").textContent = t; $("bar").parentNode.hidden = true; };

const clamp0 = (x, a, b) => Math.min(b, Math.max(a, x));
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" }); }
catch { fail("이 브라우저에서는 3D 화면을 열 수 없습니다. 다른 브라우저로 열어 주세요."); throw new Error("WebGL 없음"); }
renderer.setPixelRatio(clamp0(devicePixelRatio, 1.5, 2)); // 일반 모니터에서도 머리카락이 자글거리지 않게 조금 촘촘히 그린다
renderer.shadowMap.enabled = true;

const BG = new THREE.Color(0.405, 0.404, 0.415);
const scene = new THREE.Scene();
scene.background = BG;
const camera = new THREE.PerspectiveCamera(25.6, 1, 0.1, 40);
const controls = new OrbitControls(camera, canvas);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, enablePan: false, minPolarAngle: 0.95, maxPolarAngle: 1.66, rotateSpeed: 0.7, minDistance: 0.5 });

// 인물 전체를 담는 틀. 걸으면 이 틀이 움직이고 조명과 카메라가 따라간다
const man = new THREE.Group(); scene.add(man);
const rig = new THREE.Group(); scene.add(rig);
function lamp(x, y, z, power, color = 0xffffff) {
  const l = new THREE.DirectionalLight(color, power);
  l.position.set(x, y, z); l.target.position.set(0, 0.36, 0.05); rig.add(l, l.target); return l;
}
const key = lamp(-0.75, 1.05, 1.35, 3.5, new THREE.Color(1, 0.97, 0.93));
key.castShadow = true;
key.shadow.mapSize.setScalar(2048); key.shadow.radius = 4;
lamp(1.1, 0.45, 1.0, 0.15);
lamp(0.5, 1.0, -1.2, 1.5);
scene.add(new THREE.HemisphereLight(new THREE.Color(0.92, 0.95, 1), new THREE.Color(0.55, 0.5, 0.46), 0.62));

/* ---------- 불러오기 ---------- */
const files = {"assets/face.glb.gz": 1054400, "assets/body.glb": 1342028, "assets/hair.glb": 1101132, "assets/motion.bin.gz": 245139};
const got = {}, total = Object.values(files).reduce((a, b) => a + b);
async function grab(url, left = 2) {
  try { return await take(url); } catch (e) { if (!left) throw e; got[url] = 0; await new Promise((k) => setTimeout(k, 500)); return grab(url, left - 1); } // 끊기면 두 번까지 다시 받는다
}
async function take(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  const rd = r.body.getReader(), parts = [];
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    parts.push(value); got[url] = (got[url] || 0) + value.length;
    $("bar").style.transform = `scaleX(${Math.min(1, Object.values(got).reduce((a, b) => a + b) / total)})`;
  }
  let blob = new Blob(parts);
  const h = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  if (h[0] === 0x1f && h[1] === 0x8b) blob = await new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).blob();
  return blob.arrayBuffer();
}
const draco = new DRACOLoader().setDecoderPath("https://cdn.jsdelivr.net/npm/three@0.188.0/examples/jsm/libs/draco/gltf/").preload();
const loader = new GLTFLoader().setDRACOLoader(draco);
const bones = {}, morphs = [], wind = { value: 0 }, sway = { value: new THREE.Vector3() }, weave = { value: null };
const fine = [], strands = [], hairs = [], hairFar = { value: 0 };

// 머리카락은 머리뼈에 통째로 붙인다. 빛을 받는 방향은 머리 가운데에서 바깥쪽으로 잡는다
function comb(o) {
  const g = o.geometry, p = g.attributes.position, n = new Float32Array(p.count * 3); bones.head.add(o); o.position.copy(bones.head.userData.rest).negate(); o.quaternion.identity(); o.scale.set(1, 1, 1); o.frustumCulled = false; o.castShadow = o.receiveShadow = true;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) - 0.004, y = p.getY(i) - 0.42, z = p.getZ(i) - 0.052, l = Math.hypot(x, y, z) || 1; n[i * 3] = x / l; n[i * 3 + 1] = y / l; n[i * 3 + 2] = z / l; }
  g.setAttribute("normal", new THREE.BufferAttribute(n, 3)); if (o.material.map) o.material.map.anisotropy = 8; g.computeBoundingBox(); hair(o.material, g.boundingBox.getCenter(new THREE.Vector3())); hairs.push(o); return o;
}
function add(gltf) {
  const list = []; gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (o.isMesh) list.push(o); });
  // 파일마다 든 뼈대를 하나로 합쳐 한 번만 움직인다
  if (!bones.hips) {
    const root = list[0].skeleton.bones.find((b) => b.name === "hips"); man.attach(root);
    root.traverse((b) => { if (b.isBone) { bones[b.name] = b; b.userData.pos = b.position.clone(); b.userData.rest = b.position.clone().add(b.parent.userData.rest ?? new THREE.Vector3()); } });
  }
  for (const o of list) {
    if (!o.isSkinnedMesh) { strands.push(o); continue; }
    const sk = new THREE.Skeleton(o.skeleton.bones.map((b) => bones[b.name]), o.skeleton.boneInverses);
    man.add(o); o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.set(1, 1, 1); o.updateMatrixWorld(true); o.bind(sk, new THREE.Matrix4());
    o.frustumCulled = false; o.castShadow = o.receiveShadow = true;
    if (o.morphTargetDictionary) morphs.push(o);
    const m = o.material, n = m.name;
    if (m.map) m.map.anisotropy = 8;
    if (n.startsWith("눈동자")) m.color.setScalar(0.72); // 눈꺼풀이 드리우는 그늘 몫
    else if (n.startsWith("각막")) {
      o.material = new THREE.MeshPhysicalMaterial({ color: 0, roughness: 0.12, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, specularIntensity: 1 });
      o.castShadow = o.receiveShadow = false;
    } else if (n.startsWith("속눈썹") || n.startsWith("눈썹")) o.castShadow = false;
    else if (n.startsWith("셔츠")) cloth(m, "b", 28, 28, 0.34);
    else if (n.startsWith("청바지")) cloth(m, "g", 17, 15, 0.62);
    if (n.startsWith("피부") || n.startsWith("가슴") || n.startsWith("손")) { if (n.startsWith("피부")) lids(o); skin(m, n.startsWith("피부")); }
  }
  return list;
}
// 옷감: 가까이에서 보이는 실 결을 덧입히고, 셔츠 아랫단은 움직임을 조금 늦게 따라온다
function cloth(m, ch, u, v, k) {
  m.side = THREE.DoubleSide;
  m.onBeforeCompile = (s) => {
    s.uniforms.uWeave = weave;
    // 팔을 크게 들면 겨드랑이에서 뼈 행렬이 찌그러져 표면 방향이 뒤집힌다. 여인수 행렬로 바르게 돌린다
    s.vertexShader = s.vertexShader.replace("#include <skinnormal_vertex>", `vec3 n0_ = objectNormal;
      #include <skinnormal_vertex>
      mat3 k_ = mat3(skinMatrix); objectNormal = mat3(cross(k_[1], k_[2]), cross(k_[2], k_[0]), cross(k_[0], k_[1])) * n0_ * sign(determinant(k_));`);
    s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("#if defined( USE_NORMALMAP_TANGENTSPACE )", `{ vec3 g_ = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); normal = normalize(mix(g_, normal, smoothstep(-.35, .1, dot(g_, normal)))); } // 실제 면과 너무 어긋난 방향은 면을 따른다
      #if defined( USE_NORMALMAP_TANGENTSPACE )`));
    s.fragmentShader = "uniform sampler2D uWeave;\n" + s.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
      float near_ = 1. / (1. + pow(length(fwidth(vMapUv)) * 700., 2.)); // 멀거나 늘어난 곳에서는 결을 옅게
      diffuseColor.rgb *= 1. + (texture2D(uWeave, vMapUv * vec2(${u}., ${v}.)).${ch} - .5) * ${k} * near_;`).replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
      { float h_ = texture2D(uWeave, vMapUv * vec2(${u}., ${v}.)).${ch} * near_ * .0011; vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float dt = dot(sx, r1);
        normal = normalize(abs(dt) * normal - sign(dt) * (dFdx(h_) * r1 + dFdy(h_) * r2)); } // 실의 올록볼록함`);
  };
}
// 머리카락: 끝으로 갈수록 고개 움직임을 늦게 따라가고 바람에 조금 흔들린다
function hair(m, mid) {
  Object.assign(m, { side: THREE.DoubleSide, transparent: false, alphaTest: 0.4, alphaToCoverage: true, depthWrite: true });
  // 가장자리 투명도가 화면 자체에 남으면 페이지 배경이 흰 점으로 비친다: 색만 쓰고 투명도는 건드리지 않는다
  Object.assign(m, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  m.color.setRGB(0.66, 0.6, 0.55);
  m.onBeforeCompile = (s) => {
    s.uniforms.uT = wind; s.uniforms.uS = sway; s.uniforms.uFar = hairFar;
    s.uniforms.uMid = { value: mid };
    s.vertexShader = "uniform float uT, uFar; uniform vec3 uS, uMid;\n" + s.vertexShader.replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\n objectNormal = normalize(mix(normalize(objectNormal), normalize(position - uMid), uFar * .6));").replace("#include <begin_vertex>", `#include <begin_vertex>
      float tip = uv.y * uv.y;
      transformed += tip * (uS + .0011 * vec3(sin(uT*1.7+position.y*38.+position.z*21.), .35*sin(uT*2.1+position.x*44.), sin(uT*1.3+position.x*29.)));`);
    // 멀어지면 가닥마다 다른 색을 평균 쪽으로 모아 점처럼 튀지 않게 한다
    s.fragmentShader = "uniform float uFar;\n" + s.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n float lum_ = dot(diffuseColor.rgb, vec3(.3, .6, .1)); vec3 mean_ = vec3(.235, .128, .062); diffuseColor.rgb = mix(diffuseColor.rgb, mean_ * mix(1., lum_ / .15, .45), uFar * .5); float top_ = dot(diffuseColor.rgb, vec3(.3, .6, .1)); diffuseColor.rgb *= mix(1., min(1., .19 / max(top_, .001)), uFar);");
    // 가닥 그림도 한 단계 흐린 것을 써서, 멀리서는 가닥이 아니라 머리 뭉치로 보이게 한다
    s.fragmentShader = s.fragmentShader.replace("#include <map_fragment>", "vec4 tex_ = texture2D(map, vMapUv, uFar * 3.); tex_.a = mix(tex_.a, smoothstep(.03, .22, tex_.a), uFar); diffuseColor *= tex_;");
    s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", "outgoingLight = mix(outgoingLight, min(outgoingLight, diffuseColor.rgb * 1.5 + .01), uFar);\n#include <opaque_fragment>");
    // 뒤집힌 가닥도 바깥쪽 법선으로 빛을 받아야 자글거리지 않는다
    s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0"));
  };
}
// 눈을 감으면 접혀 있던 눈꺼풀이 펴지므로, 늘어난 주름 그림 대신 눈꺼풀 색을 쓴다
const lidAmount = { value: new THREE.Vector2() };
function lids(o) {
  const g = o.geometry, n = g.attributes.position.count, a = new Float32Array(n * 2);
  ["blink_l", "blink_r"].forEach((k, c) => {
    const d = g.morphAttributes.position[o.morphTargetDictionary[k]];
    for (let i = 0; i < n; i++) a[i * 2 + c] = clamp((Math.hypot(d.getX(i), d.getY(i), d.getZ(i)) - 0.0006) / 0.0022, 0, 1);
  });
  g.setAttribute("lid", new THREE.BufferAttribute(a, 2));
}
// 피부: 그늘 경계로 붉은 빛이 조금 번지게 한다 (살 속으로 스며든 빛)
function skin(m, lid) {
  m.onBeforeCompile = (s) => {
    if (lid) {
      s.uniforms.uLid = lidAmount;
      s.vertexShader = "attribute vec2 lid; varying vec2 vLid;\n" + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vLid = lid;");
      s.fragmentShader = "uniform vec2 uLid; varying vec2 vLid;\n" + s.fragmentShader.replace("#include <opaque_fragment>", "outgoingLight = min(outgoingLight, diffuseColor.rgb * 1.7 + .10); // 목 옆이 하얗게 타지 않게\n#include <opaque_fragment>").replace("#include <map_fragment>", "#include <map_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.504,0.253,0.189), clamp(dot(vLid, uLid), 0., 1.));");
    }
    s.fragmentShader = s.fragmentShader.replace("#include <lights_physical_pars_fragment>", `#include <lights_physical_pars_fragment>
      void RE_Direct_Skin(const in IncidentLight L, const in vec3 P, const in vec3 N, const in vec3 V, const in vec3 cN, const in PhysicalMaterial M, inout ReflectedLight R){
        RE_Direct_Physical(L, P, N, V, cN, M, R);
        float d = dot(N, L.direction);
        vec3 w = vec3(.22, .07, .04);
        R.directDiffuse += (clamp((d + w) / (1. + w), 0., 1.) - clamp(d, 0., 1.)) * L.color * BRDF_Lambert(M.diffuseColor) * .8;
      }
      #undef RE_Direct
      #define RE_Direct RE_Direct_Skin`);
  };
}

/* ---------- 동작 자료 ---------- */
let M = null; // { joints, clips, data }
function readMotion(buf) {
  const n = new DataView(buf).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  M = h; M.data = new Int16Array(buf, 4 + n); M.B = h.joints.map((j) => ({ left_eye: "eye_l", right_eye: "eye_r" })[j] || j);
}
const NJ = 54, W = 3 + NJ * 4;
const CK = 34, make = () => new Float32Array(W + CK); // 뒤 34칸은 옷 모양(셔츠 20, 바지 14)
// 미리 계산해 둔 옷의 접힘과 당김을 동작에 맞춰 섞는다
const wear = [];
function dress(buf) {
  const n = new DataView(buf).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), at = 4 + n; let first = W;
  for (const [k, mat] of [["shirt", "셔츠 천"], ["pants", "청바지"]]) {
    const c = h[k]; let mesh = null; man.traverse((o) => { if (o.isMesh && o.material.name.startsWith(mat)) mesh = o; }); const g = mesh.geometry, P = g.attributes.position, N = c.n; if (P.count !== N) throw new Error("옷 자료가 맞지 않습니다");
    for (const [name, v] of Object.entries(c.clips)) { const m = M.clips[name]; m.cloth ??= {}; m.cloth[first] = { n: v.n, k: c.k, d: new Float32Array(buf, at + v.at, v.n * c.k) }; }
    // 모양마다 위치 변화와 표면 방향 변화를 푼다 (앞 점과의 차이로 저장돼 있다)
    const open = (from, scale) => { const raw = new Int8Array(buf, at + from, c.k * N * 3); return Array.from({ length: c.k }, (_, j) => { const D = new Float32Array(N * 3), z = scale ? scale[j] : 1; for (let e = 0; e < 3; e++) { let s = 0; const o = (j * 3 + e) * N; for (let i = 0; i < N; i++) { s = ((s + raw[o + i] + 128) & 255) - 128; D[i * 3 + e] = s * z; } } return D; }); };
    const mp = open(c.at), mn = open(c.nat, c.ns);
    g.morphAttributes = { position: mp.map((d) => new THREE.BufferAttribute(d, 3)), normal: mn.map((d) => new THREE.BufferAttribute(d, 3)) }; g.morphTargetsRelative = true; mesh.updateMorphTargets(); mesh.material.needsUpdate = true; wear.push([mesh, first, c.k]); first += c.k;
  }
}
function sample(name, t, out) {
  const c = M.clips[name], base = c.at / 2; let f = t * c.fps;
  if (c.loop) f = ((f % c.n) + c.n) % c.n; else f = clamp(f, 0, c.n - 1);
  const a = Math.floor(f), b = c.loop ? (a + 1) % c.n : Math.min(a + 1, c.n - 1), k = f - a, d = M.data;
  for (let i = 0; i < W; i++) { const o = base + i * c.n; out[i] = (d[o + a] * (1 - k) + d[o + b] * k) / (i < 3 ? 10000 : 32767); }
  out.fill(0, W); if (c.cloth) for (const s in c.cloth) { const q = c.cloth[s], x = Math.min(a, q.n - 1) * q.k, y = Math.min(b, q.n - 1) * q.k; for (let i = 0; i < q.k; i++) out[+s + i] = q.d[x + i] * (1 - k) + q.d[y + i] * k; }
  return out;
}
function mix(a, b, w) {
  if (w <= 0) return a;
  for (let i = 0; i < 3; i++) a[i] += (b[i] - a[i]) * w;
  for (let i = W; i < W + CK; i++) a[i] += (b[i] - a[i]) * w;
  for (let i = 3; i < W; i += 4) {
    const s = a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2] + a[i + 3] * b[i + 3] < 0 ? -w : w;
    for (let j = i; j < i + 4; j++) a[j] = a[j] * (1 - w) + b[j] * s;
  }
  return a;
}

/* ---------- 몸: 걷기와 일상 동작 ---------- */
const pose = make(), tmp = make();
const body = { v: 0, want: 0, yaw: 0, yawV: 0, gait: 0, walk: null, goal: null, act: null, actT: 0, actW: 0, sit: 0, sitT: 0, sitW: 0, idle: 0, queue: null, path: 0 };
const ACT = { "손 인사": ["wave", "미소"], "기지개": ["stretch", "눈 감기"], "머리 넘기기": ["hair", null], "휴대폰 보기": ["phone", null], "마시기": ["drink", null] };
const len = (c) => (M.clips[c].n - 1) / M.clips[c].fps;
const keys = new Set(), fwd = new THREE.Vector3(), V = new THREE.Vector3();
const DUR = 0.28;
function startAct(n) {
  if (body.sit) { body.queue = () => startAct(n); return stopSit(); }
  body.walk = null; body.goal = null; body.act = n; body.actT = 0;
  const f = ACT[n][1]; if (f === "미소") { setFace("미소"); body.faceBack = true; }
}
function startSit() { if (body.sit) return stopSit(); body.walk = null; body.goal = null; body.act = null; if (body.v > 0.05) { body.queue = startSit; return; } body.sit = 1; body.sitT = -0.25; props.place(man); }
function stopSit() { if (body.sit === 1 || body.sit === 2) { body.sitT = body.sit === 2 ? 0 : Math.max(0, len("stand_up") * (1 - Math.max(0, body.sitT) / len("sit_down"))); body.sit = 3; } }
function setWalk(m) { // null | "걷기" | "뛰기"
  if (m && body.sit) { body.queue = () => setWalk(m); return stopSit(); }
  body.walk = m; body.goal = null; body.act = null; body.path = 0;
}
function bodyStep(dt) {
  // 어디로, 얼마나 빨리
  let want = 0, turnTo = null, run = false;
  if (!body.sit && !body.act) {
    const kx = (keys.has("right") ? 1 : 0) - (keys.has("left") ? 1 : 0), kz = (keys.has("up") ? 1 : 0) - (keys.has("down") ? 1 : 0);
    if (kx || kz) {
      camera.getWorldDirection(fwd); const a = Math.atan2(fwd.x, fwd.z); turnTo = a + Math.atan2(-kx, kz); run = keys.has("run"); want = run ? 2.47 : 1.2; body.walk = null; body.goal = null;
    } else if (body.goal) {
      V.copy(body.goal).sub(man.position); const d = Math.hypot(V.x, V.z);
      if (d < 0.12) body.goal = null; else { turnTo = Math.atan2(V.x, V.z); run = d > 4; want = Math.min(run ? 2.47 : 1.2, 0.35 + d * 1.6); }
    } else if (body.walk) { run = body.walk === "뛰기"; want = run ? 2.47 : 1.2; body.path += dt; const c = smoothstep(body.path, 1.2, 2.6); body.yawV = damp(body.yawV, c * (run ? 0.62 : 0.42), 3, dt); }
  }
  if (turnTo !== null) {
    let d = ((turnTo - body.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    body.yawV = damp(body.yawV, clamp(d * 4.5, -2.8, 2.8), 9, dt); if (Math.abs(d) > 1.2) want = Math.min(want, 0.7);
  } else if (!body.walk) body.yawV = damp(body.yawV, 0, 9, dt);
  body.v += clamp(want - body.v, -3.6 * dt, 2.4 * dt); if (want === 0 && body.v < 0.02) body.v = 0;
  body.yaw += body.yawV * dt * Math.min(1, body.v * 2 + (turnTo !== null ? 0.35 : 0));
  man.rotation.y = body.yaw; man.position.x += Math.sin(body.yaw) * body.v * dt; man.position.z += Math.cos(body.yaw) * body.v * dt;

  // 바탕 동작: 서기 <-> 걷기 <-> 뛰기
  body.idle += dt; sample("stand", body.idle, pose);
  const cw = M.clips.walk, cr = M.clips.run;
  if (body.v > 0) {
    const w = smoothstep(body.v, 0, 0.85), r = smoothstep(body.v, 1.25, 2.3), Tw = cw.n / cw.fps, Tr = cr.n / cr.fps;
    body.gait = (body.gait + (dt / lerp(Tw, Tr, r)) * clamp(body.v / lerp(cw.speed, cr.speed, r), 0.72, 1.1)) % 1;
    mix(pose, sample("walk", body.gait * Tw, tmp), w); if (r > 0) mix(pose, sample("run", body.gait * Tr, tmp), r);
  } else body.gait = 0.12;

  // 한 번 하는 동작
  if (body.act) {
    const c = ACT[body.act][0], T = len(c); if (body.v < 0.25) body.actT += dt;
    body.actW = Math.min(smoothstep(body.actT, 0, DUR), 1 - smoothstep(body.actT, T - DUR, T)); mix(pose, sample(c, body.actT, tmp), body.actW);
    if (body.actT >= T) { body.act = null; if (body.faceBack && !auto) setFace("기본"); body.faceBack = false; }
  }
  // 앉기
  if (body.sit) {
    body.sitT += dt; const c = [0, "sit_down", "sit", "stand_up"][body.sit];
    if (body.sit !== 2) body.sitW = body.sit === 1 ? smoothstep(body.sitT, 0, 0.2) : 1 - smoothstep(body.sitT, len(c) - 0.15, len(c) + 0.1); else body.sitW = 1;
    mix(pose, sample(c, body.sitT, tmp), body.sitW);
    if (body.sit === 1 && body.sitT > len(c)) { body.sit = 2; body.sitT = 0; }
    if (body.sit === 3 && body.sitT > len(c) + 0.1) { body.sit = 0; body.sitW = 0; }
  }
  if (!body.sit && !body.act && body.v < 0.05 && body.queue) { const q = body.queue; body.queue = null; q(); }

  const br = calm ? 0 : Math.sin(time * 1.35);
  for (let j = 0; j < NJ; j++) {
    const b = bones[M.B[j]]; if (!b || M.B[j].startsWith("eye")) continue; const i = 3 + j * 4;
    b.quaternion.set(pose[i], pose[i + 1], pose[i + 2], pose[i + 3]).normalize();
  }
  bones.hips.position.copy(bones.hips.userData.pos).add(V.set(pose[0], pose[1], pose[2]));
  bones.spine_3.quaternion.multiply(Q.setFromEuler(E.set(-br * 0.007, 0, 0))); for (const s of ["left_shoulder", "right_shoulder"]) bones[s].position.y = bones[s].userData.pos.y + br * 0.0012;
  if (body.v > 0) bones.hips.quaternion.premultiply(Q.setFromEuler(E.set(0, 0, -body.yawV * body.v * 0.035)));

  for (const [mesh, at, n] of wear) for (let i = 0; i < n; i++) mesh.morphTargetInfluences[i] = pose[at + i];

  props.update(body, dt);
}

/* ---------- 표정과 고개 ---------- */
const FACES = {
  "기본": {},
  "미소": { smile: 0.62, cheek: 0.35, lid_up: 0 },
  "놀람": { brow_up: 0.9, lid_up: 0.55, jaw: 0.3 },
  "찡그림": { brow_down: 0.95, frown: 0.55, cheek: 0.3 },
  "입 내밀기": { pucker: 0.85, brow_up: 0.2 },
  "눈 감기": { blink_l: 1, blink_r: 1 },
};
const MOVES = ["끄덕이기", "가로젓기", "둘러보기", "말하기"];
const names = ["blink_l", "blink_r", "jaw", "smile", "frown", "pucker", "brow_up", "brow_down", "cheek", "lid_up"];
const cur = Object.fromEntries(names.map((n) => [n, 0]));
let face = "기본", move = null, moveT = 0, auto = false, autoT = 0, autoI = 0;
const eye = { x: 0, y: 0 }, head = { x: 0, y: 0, vx: 0, vy: 0, z: 0 }, look = { x: 0, y: 0, t: -99 }, dart = { x: 0, y: 0, next: 1 };
let blink = -1, nextBlink = 1.8, time = 0;

const pressed = (box, f) => { for (const b of $(box).children) b.setAttribute("aria-pressed", String(f(b.textContent))); };
const setFace = (n) => { face = n; pressed("faces", (t) => t === n); };
const setMove = (n) => { move = n; moveT = 0; };
const setAuto = (v) => { auto = v; autoT = 0; autoI = 0; if (!v) { setFace("기본"); setWalk(null); } };
const daily = { "걷기": () => setWalk(body.walk === "걷기" ? null : "걷기"), "뛰기": () => setWalk(body.walk === "뛰기" ? null : "뛰기"), "앉기": startSit };
for (const n of Object.keys(ACT)) daily[n] = () => startAct(n);
daily["자동"] = () => setAuto(!auto);
const button = (box, n, f) => { const b = document.createElement("button"); b.type = "button"; b.textContent = n; b.onclick = f; $(box).append(b); };
for (const n of Object.keys(daily)) button("daily", n, () => { if (n !== "자동" && auto) setAuto(false); body.queue = null; if (dist.want < 2.4) setView("전신"); daily[n](); });
for (const n of Object.keys(FACES)) button("faces", n, () => { if (auto) setAuto(false); setFace(n); });
for (const n of MOVES) button("heads", n, () => { if (auto) setAuto(false); setMove(n); });
const TABS = { "일상": "daily", "표정": "faces", "고개": "heads" };
const setTab = (n) => { pressed("tabs", (t) => t === n); for (const [k, id] of Object.entries(TABS)) $(id).hidden = k !== n; };
for (const n of Object.keys(TABS)) button("tabs", n, () => { setTab(n); if (n !== "일상") setView("얼굴"); });
for (const n of ["전신", "얼굴"]) button("views", n, () => setView(n));
setFace("기본"); setTab("일상");
let shown = "";
function marks() { // 눌린 단추 표시
  const s = [body.walk, body.sit === 1 || body.sit === 2 ? "앉기" : "", body.act, auto ? "자동" : ""].join("|"); if (s === shown) return; shown = s; const on = s.split("|"); pressed("daily", (t) => on.includes(t));
}
const SHOW = [[() => setWalk("걷기"), 9], [() => setWalk(null), 1.2], [() => startAct("손 인사"), 4.2], [() => startAct("머리 넘기기"), 4], [startSit, 6], [() => setMove("둘러보기"), 4.6], [startSit, 2.4], [() => startAct("마시기"), 6.8], [() => startAct("기지개"), 7.2], [() => setWalk("뛰기"), 6], [() => setWalk(null), 1.6], [() => startAct("휴대폰 보기"), 7.6]];
const LEN = { "끄덕이기": 1.7, "가로젓기": 2.0, "둘러보기": 4.6, "말하기": 3.6 };

const KEY = { ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ShiftLeft: "run", ShiftRight: "run" };
addEventListener("keydown", (e) => { const k = KEY[e.code]; if (!k || e.metaKey || e.ctrlKey || e.altKey) return; if (k !== "run") { e.preventDefault(); if (auto) setAuto(false); if (body.sit) stopSit(); if (dist.want < 2.4) setView("전신"); } keys.add(k); });
addEventListener("keyup", (e) => keys.delete(KEY[e.code])); addEventListener("blur", () => keys.clear());

addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch" && e.target !== canvas) return;
  look.x = (e.clientX / innerWidth) * 2 - 1; look.y = 1 - (e.clientY / innerHeight) * 2; look.t = time;
});
let down = null; const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
canvas.addEventListener("pointerdown", (e) => { look.x = (e.clientX / innerWidth) * 2 - 1; look.y = 1 - (e.clientY / innerHeight) * 2; look.t = time; down = e.isPrimary ? [e.clientX, e.clientY, time] : null; });
canvas.addEventListener("pointerup", (e) => { // 바닥을 누르면 그리로 걸어간다
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 8 || time - down[2] > 0.5) return;
  camera.updateMatrixWorld(); ray.setFromCamera(V.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2, 0), camera); ground.constant = -M.floor;
  if (!ray.ray.intersectPlane(ground, hit) || hit.distanceTo(camera.position) > 14 || Math.hypot(hit.x - man.position.x, hit.z - man.position.z) < 0.35) return;
  if (auto) setAuto(false); const g = hit.clone(); const go = () => { body.walk = null; body.act = null; body.goal = g; props.mark(g); }; if (body.sit) { body.queue = go; stopSit(); } else go();
});

const E = new THREE.Euler(), Q = new THREE.Quaternion(), dir = new THREE.Vector3(), headAt = new THREE.Vector3();
const turn = (n, x, y, z = 0) => bones[n].quaternion.multiply(Q.setFromEuler(E.set(x, y, z, "YXZ")));
const env = (t, a, b) => smoothstep(t, 0, a) * (1 - smoothstep(t, b - a, b));

function step(dt) {
  time += dt; wind.value = time;
  if (auto) { autoT -= dt; if (autoT <= 0) { const [f, t] = SHOW[autoI++ % SHOW.length]; f(); autoT = t; } }
  bodyStep(dt); marks();

  // 시선: 포인터가 움직이면 따라가고, 가만히 있으면 카메라 쪽을 보며 조금씩 옮긴다
  headAt.set(0, 0.4, 0).add(man.position); dir.copy(camera.position).sub(headAt);
  const camYaw = ((Math.atan2(dir.x, dir.z) - body.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI, follow = time - look.t < 4 && !auto;
  if (time > dart.next) { dart.x = (Math.random() - 0.5) * 0.16; dart.y = (Math.random() - 0.5) * 0.08; dart.next = time + 0.8 + Math.random() * 2.2; }
  const act = body.act, busy = act && act !== "손 인사" ? body.actW : 0, going = Math.min(1, body.v) * 0.75, free = (1 - busy) * (1 - going);
  let gx = clamp(camYaw, -0.7, 0.7) * smoothstep(1.7 - Math.abs(camYaw), 0, 0.35) * free, gy = 0;
  if (follow) { gx += look.x * 0.55 * free; gy = (look.y - 0.15) * 0.3 * free; }
  let hx = gx * 0.55 + body.yawV * 0.22 * Math.min(1, body.v), hy = gy * 0.5, hz = 0, jaw = 0, ex = 0, ey = 0, shut = 0;
  if (!calm) { hx += Math.sin(time * 0.37) * 0.018 + Math.sin(time * 0.83) * 0.008; hy += Math.sin(time * 0.51) * 0.012; hz = Math.sin(time * 0.29) * 0.014; }
  if (act === "기지개") { const w = env(body.actT - 1.6, 0.9, 3.2) * (body.actT > 1.6 ? 1 : 0); jaw = 0.42 * env(body.actT - 1.9, 0.9, 2.6) * (body.actT > 1.9 ? 1 : 0); shut = w; }
  if (act === "휴대폰 보기") { ey = -0.17 * busy; ex = 0.02 * busy; }
  if (act === "마시기") { const k = env(body.actT - 1.5, 0.7, 2.9) * (body.actT > 1.5 ? 1 : 0); ey = -0.12 * k; shut = 0.35 * k; jaw = 0.10 * k; }
  if (act === "머리 넘기기") shut = 0.35 * env(body.actT, 1, 3);
  jaw += 0.09 * smoothstep(body.v, 1.5, 2.4);
  if (move) {
    moveT += dt; const T = LEN[move], w = env(moveT, 0.3, T);
    if (move === "끄덕이기") hy += w * (-0.05 - 0.15 * Math.sin(moveT * 7.4));
    if (move === "가로젓기") hx += w * 0.3 * Math.sin(moveT * 7);
    if (move === "둘러보기") { const a = Math.sin((moveT / T) * Math.PI * 2) * w; hx += a * 0.5; ex = a * 0.3; }
    if (move === "말하기") { jaw = w * Math.max(0, 0.24 + 0.22 * Math.sin(moveT * 13) + 0.14 * Math.sin(moveT * 21.7 + 1)) * (0.8 + 0.3 * Math.sin(moveT * 3.1)); hy += w * 0.03 * Math.sin(moveT * 5); }
    if (moveT > T) move = null;
  }
  const k = move && move !== "둘러보기" ? 150 : 46, c = 2 * Math.sqrt(k) * 0.92;
  head.vx += ((hx - head.x) * k - head.vx * c) * dt; head.vy += ((hy - head.y) * k - head.vy * c) * dt;
  head.x = clamp(head.x + head.vx * dt, -0.75, 0.75); head.y = clamp(head.y + head.vy * dt, -0.32, 0.32); head.z = lerp(head.z, hz - head.x * 0.06, 1 - Math.exp(-dt * 5));
  turn("neck", -head.y * 0.4, head.x * 0.4, head.z * 0.4); turn("head", -head.y * 0.6, head.x * 0.6, head.z * 0.6);
  sway.value.set(-head.vx * 0.006 - body.yawV * 0.0015, head.vy * 0.004 + Math.sin(body.gait * Math.PI * 4) * 0.0028 * Math.min(1.6, body.v), -body.v * 0.0016).clampLength(0, 0.008);

  const tx = clamp(gx + ex - head.x * free + dart.x * (follow ? 0.25 : 1) * (1 - busy * 0.8), -0.42, 0.42), ty = clamp(gy + ey - head.y + dart.y * (follow ? 0.25 : 1), -0.24, 0.2), ke = 1 - Math.exp(-dt * 26);
  if (Math.abs(tx - eye.x) > 0.3 && blink < 0 && Math.random() < 0.05) blink = 0;
  eye.x += (tx - eye.x) * ke; eye.y += (ty - eye.y) * ke;
  for (const n of ["eye_l", "eye_r"]) bones[n].quaternion.setFromEuler(E.set(-eye.y, eye.x, 0, "YXZ"));

  // 깜빡임과 표정
  if (blink < 0 && time > nextBlink) blink = 0;
  let bl = 0;
  if (blink >= 0) { blink += dt; bl = blink < 0.07 ? blink / 0.07 : 1 - smoothstep(blink, 0.09, 0.24); if (blink > 0.24) { blink = -1; nextBlink = time + (Math.random() < 0.15 ? 0.12 : 1.8 + Math.random() * 3.6); } }
  bl = Math.max(bl, shut);
  const f = FACES[face], kf = 1 - Math.exp(-dt * 9);
  for (const n of names) cur[n] += ((f[n] || 0) - cur[n]) * kf;
  const drop = Math.max(0, -eye.y) * 1.1;
  for (const o of morphs) for (const n of names) {
    let w = cur[n];
    if (n[0] === "b" && n[1] === "l") w = Math.min(1, Math.max(w, bl) + drop * (1 - Math.max(w, bl)));
    if (n === "lid_up") w = Math.max(0, w * (1 - bl) + Math.max(0, eye.y) * 0.8 * (1 - bl));
    if (n === "jaw") w = Math.min(0.7, w + jaw);
    o.morphTargetInfluences[o.morphTargetDictionary[n]] = w;
    if (n === "blink_l") lidAmount.value.x = w * w; else if (n === "blink_r") lidAmount.value.y = w * w;
  }
  follower(dt);
}

/* ---------- 화면 ---------- */
const dist = { want: 0, now: 0, face: 1.15, full: 4.5, shift: 0, auto: false }, aim = new THREE.Vector3(), before = new THREE.Vector3(), off = new THREE.Vector3();
const setView = (n) => { dist.want = n === "얼굴" ? dist.face : dist.full; dist.auto = true; pressed("views", (t) => t === n); };
canvas.addEventListener("wheel", () => { dist.auto = false; }, { passive: true }); canvas.addEventListener("pointerdown", (e) => { if (!e.isPrimary) dist.auto = false; });
function follower(dt) { // 카메라와 조명이 인물을 따라간다. 가까우면 얼굴, 멀면 온몸을 가운데 둔다
  off.copy(camera.position).sub(controls.target); let d = off.length();
  if (dist.auto) { d = damp(d, dist.want, 5, dt); if (Math.abs(d - dist.want) < 0.01) dist.auto = false; } else dist.want = d;
  const far = smoothstep(d, 1.25, 3.4), h = pose[1] * far * 0.6;
  aim.set(man.position.x, lerp(0.35 + pose[1], -0.33 + h, far), man.position.z);
  const s = Math.sin(body.yaw), c = Math.cos(body.yaw), px = pose[0] * (1 - far), pz = 0.05 + pose[2] * (1 - far * 0.5); aim.x += px * c + pz * s; aim.z += -px * s + pz * c;
  off.setLength(d); controls.target.lerp(aim, 1 - Math.exp(-dt * 14)); camera.position.copy(controls.target).add(off);
  if (camera.position.y < M.floor + 0.12) camera.position.y = M.floor + 0.12;
  const sy = dist.shift * lerp(0.45, 1, far); if (Math.abs(camera.view.offsetY - sy) > 0.5) { camera.view.offsetY = sy; camera.updateProjectionMatrix(); }
  rig.position.set(man.position.x, 0, man.position.z);
  // 그림자 범위: 가까우면 얼굴에, 멀면 온몸에 해상도를 몰아준다
  const sc = key.shadow.camera, r = lerp(0.42, 1.2, far); if (Math.abs(sc.right - r) > 0.02) { sc.left = -r; sc.right = r; sc.top = lerp(0.42, 0.72, far); sc.bottom = -lerp(0.42, 1.75, far); sc.near = -1.5; sc.far = 4.2; sc.updateProjectionMatrix(); key.shadow.bias = -0.0004 - 0.0004 * far; key.shadow.normalBias = lerp(0.0015, 0.006, far); }
  for (const o of fine) o.visible = d < 2.3; // 가는 가닥은 멀리서 보이지 않으니 그리지 않는다
  hairFar.value = smoothstep(d, 1.4, 3.6);
  for (const o of hairs) o.receiveShadow = d < 2.2; // 멀리서는 가닥 그림자가 자글거림으로만 보인다
}
function resize() {
  const w = innerWidth, h = innerHeight, narrow = w <= 820; renderer.setSize(w, h, false); camera.aspect = w / h;
  // 제목과 버튼을 뺀 자리에 머리끝부터 발끝까지 들어오게 거리를 정한다
  const bottom = ($("ui").offsetHeight || (h < 480 ? 54 : narrow ? 148 : 114)) + 26, top = narrow && h > 480 ? 62 : 16, k = camera.aspect < 0.62 ? Math.min(1.12, 0.62 / camera.aspect) : 1, was = dist.full;
  dist.face = 1.15 * k; dist.full = Math.max(0.93 * h / (h - bottom - top), 0.42 / camera.aspect) / Math.tan(camera.fov * Math.PI / 360) + 0.12; dist.shift = (bottom - top) / 2; if (dist.want === was) { dist.want = dist.full; dist.auto = true; }
  camera.setViewOffset(w, h, 0, dist.shift, w, h); controls.maxDistance = 8; camera.updateProjectionMatrix();
}
addEventListener("resize", resize); resize();

const props = makeProps({ scene, man, bones, BG, meta: () => M });
let last = 0, slow = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
  step(dt); controls.update(); renderer.render(scene, camera);
  // 느린 기기에서는 해상도를 낮춰 움직임을 지킨다
  slow = lerp(slow, dt, 0.05); if (time > 3 && slow > 0.03 && renderer.getPixelRatio() > 1) { renderer.setPixelRatio(Math.max(1, renderer.getPixelRatio() * 0.75)); resize(); slow = 0.016; }
}
const parse = async (u) => loader.parseAsync(await grab(u), "");
try {
  const [m, tex, ...g] = await Promise.all([grab("assets/motion.bin.gz"), new THREE.TextureLoader().loadAsync("assets/weave.webp"), ...Object.keys(files).filter((u) => u.includes(".glb")).map(parse)]);
  readMotion(m); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 8; weave.value = tex; g.forEach(add); strands.splice(0).forEach(comb); props.ready();
  setView("전신"); dist.auto = false; camera.position.set(-0.9, 0.05, dist.full); controls.target.set(0, -0.33, 0.05); step(0.016); controls.update();
  await Promise.race([renderer.compileAsync(scene, camera), new Promise((k) => setTimeout(k, 6000))]); // 준비가 끝났다는 신호가 안 와도 6초 뒤에는 연다
  load.hidden = true; $("ui").hidden = false; resize(); camera.position.sub(controls.target).setLength(dist.full).add(controls.target); if (touch) hint.textContent = "끌면 돌아가고, 바닥을 누르면 그리로 걸어갑니다.";
  renderer.setAnimationLoop(frame); document.documentElement.dataset.ready = "1"; try { sessionStorage.removeItem("retry"); } catch {}
  grab("assets/cloth.bin.gz").then(dress).catch((e) => console.warn("옷 움직임 없이 보여 줍니다", e)).finally(() => { document.documentElement.dataset.cloth = "1"; });
  for (const u of ["assets/hair_thin.glb", ...(touch ? [] : ["assets/hair_more.glb"])]) parse(u).then((x) => { add(x); const o = comb(strands.pop()); o.castShadow = false; o.visible = false; fine.push(o); }).catch(() => {});
} catch (e) { console.error(e); fail("모델을 불러오지 못했습니다. 연결을 확인하고 새로고침해 주세요."); }

window.__p = { step, setFace, setMove, setAuto, setView, setWalk, startAct, startSit, body, man, props, cur, head, eye, bones, morphs, camera, controls, renderer, scene, look, pose };
