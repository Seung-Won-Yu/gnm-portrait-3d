import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const $ = (id) => document.getElementById(id);
const canvas = $("view"), load = $("load"), hint = $("hint");
const touch = matchMedia("(pointer:coarse)").matches;
const calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
const { clamp, lerp, smoothstep } = THREE.MathUtils;
const fail = (t) => { load.hidden = false; $("loadText").textContent = t; $("bar").parentNode.hidden = true; };

let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" }); }
catch { fail("이 브라우저에서는 3D 화면을 열 수 없습니다. 다른 브라우저로 열어 주세요."); throw new Error("WebGL 없음"); }
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0.405, 0.404, 0.415);
const camera = new THREE.PerspectiveCamera(25.6, 1, 0.1, 10);
const target = new THREE.Vector3(0, 0.35, 0.05);
const controls = new OrbitControls(camera, canvas);
controls.target.copy(target);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, enablePan: false, minPolarAngle: 1.25, maxPolarAngle: 1.72, rotateSpeed: 0.7 });

// 조명: Blender 장면의 주광·보조광·뒤쪽 빛과 같은 자리
function lamp(x, y, z, cd, color = 0xffffff) {
  const l = new THREE.SpotLight(color, cd, 0, 0.32, 0.6, 2);
  l.position.set(x, y, z); l.target.position.set(0, 0.36, 0.05); scene.add(l, l.target); return l;
}
const key = lamp(-0.75, 1.05, 1.35, 9.6, new THREE.Color(1, 0.97, 0.93));
key.castShadow = true;
key.shadow.mapSize.setScalar(2048); key.shadow.camera.near = 0.8; key.shadow.camera.far = 2.8;
key.shadow.bias = -0.0006; key.shadow.normalBias = 0.0015; key.shadow.radius = 5;
lamp(1.1, 0.45, 1.0, 0.32);
lamp(0.5, 1.0, -1.2, 1.1);
scene.add(new THREE.HemisphereLight(new THREE.Color(0.92, 0.95, 1), new THREE.Color(0.55, 0.5, 0.46), 0.62));

/* ---------- 불러오기 ---------- */
const files = { "assets/face.glb.gz": 1351949, "assets/body.glb": 3698916 };
const got = {}, total = Object.values(files).reduce((a, b) => a + b);
async function grab(url) {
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
const draco = new DRACOLoader().setDecoderPath("https://cdn.jsdelivr.net/npm/three@0.188.0/examples/jsm/libs/draco/gltf/");
const loader = new GLTFLoader().setDRACOLoader(draco);
const bones = {}, morphs = [], wind = { value: 0 }, sway = { value: new THREE.Vector3() };

function add(gltf) {
  gltf.scene.traverse((o) => {
    if (o.isBone) {
      const n = o.name.replace(/[._]\d+$/, "");
      (bones[n] ||= []).push(o); o.userData.rest = o.quaternion.clone(); o.userData.pos = o.position.clone();
    }
    if (!o.isMesh) return;
    o.frustumCulled = false; o.castShadow = o.receiveShadow = true;
    if (o.morphTargetDictionary) morphs.push(o);
    const m = o.material, n = m.name;
    if (m.map) m.map.anisotropy = 8;
    if (n.startsWith("머리카락")) hair(m);
    else if (n.startsWith("눈동자")) m.color.setScalar(0.72); // 눈꺼풀이 드리우는 그늘 몫
    else if (n.startsWith("각막")) {
      o.material = new THREE.MeshPhysicalMaterial({ color: 0, roughness: 0.12, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, specularIntensity: 1 });
      o.castShadow = o.receiveShadow = false;
    } else if (n.startsWith("속눈썹") || n.startsWith("눈썹")) o.castShadow = false;
    else if (n.startsWith("리넨")) m.side = THREE.DoubleSide;
    if (n.startsWith("피부") || n.startsWith("가슴")) { if (n.startsWith("피부")) lids(o); skin(m, n.startsWith("피부")); }
  });
  scene.add(gltf.scene);
}
// 머리카락: 끝으로 갈수록 고개 움직임을 늦게 따라가고 바람에 조금 흔들린다
function hair(m) {
  Object.assign(m, { side: THREE.DoubleSide, transparent: false, alphaTest: 0.4, alphaToCoverage: true, depthWrite: true });
  m.color.setRGB(0.66, 0.6, 0.55);
  m.onBeforeCompile = (s) => {
    s.uniforms.uT = wind; s.uniforms.uS = sway;
    s.vertexShader = "uniform float uT; uniform vec3 uS;\n" + s.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      float tip = uv.y * uv.y;
      transformed += tip * (uS + .0011 * vec3(sin(uT*1.7+position.y*38.+position.z*21.), .35*sin(uT*2.1+position.x*44.), sin(uT*1.3+position.x*29.)));`);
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
      s.fragmentShader = "uniform vec2 uLid; varying vec2 vLid;\n" + s.fragmentShader.replace("#include <map_fragment>", "#include <map_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.504,0.253,0.189), clamp(dot(vLid, uLid), 0., 1.));");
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

/* ---------- 표정과 움직임 ---------- */
const FACES = {
  "기본": {},
  "미소": { smile: 0.62, cheek: 0.35, lid_up: 0 },
  "놀람": { brow_up: 0.9, lid_up: 0.55, jaw: 0.3 },
  "찡그림": { brow_down: 0.95, frown: 0.55, cheek: 0.3 },
  "입 내밀기": { pucker: 0.85, brow_up: 0.2 },
  "눈 감기": { blink_l: 1, blink_r: 1 },
};
const MOVES = ["끄덕이기", "가로젓기", "둘러보기", "말하기", "자동"];
const names = ["blink_l", "blink_r", "jaw", "smile", "frown", "pucker", "brow_up", "brow_down", "cheek", "lid_up"];
const cur = Object.fromEntries(names.map((n) => [n, 0]));
let face = "기본", move = null, moveT = 0, auto = false, autoT = 0, autoI = 0;
const eye = { x: 0, y: 0 }, head = { x: 0, y: 0, vx: 0, vy: 0, z: 0 }, look = { x: 0, y: 0, t: -99 }, dart = { x: 0, y: 0, next: 1 };
let blink = -1, nextBlink = 1.8, time = 0;

const setFace = (n) => { face = n; for (const b of $("faces").children) b.setAttribute("aria-pressed", b.textContent === n); };
const setMove = (n) => { move = n; moveT = 0; };
const setAuto = (v) => { auto = v; autoT = 0; autoI = 0; if (!v) setFace("기본"); $("moves").lastChild.setAttribute("aria-pressed", v); };
for (const n of Object.keys(FACES)) { const b = document.createElement("button"); b.type = "button"; b.textContent = n; b.onclick = () => { if (auto) setAuto(false); setFace(n); }; $("faces").append(b); }
for (const n of MOVES) { const b = document.createElement("button"); b.type = "button"; b.textContent = n; b.onclick = () => { if (n === "자동") return setAuto(!auto); if (auto) setAuto(false); setMove(n); }; $("moves").append(b); }
$("faces").firstChild.setAttribute("aria-pressed", true); $("moves").lastChild.setAttribute("aria-pressed", false);
const SHOW = [[null, "미소"], ["끄덕이기", null], ["둘러보기", "기본"], ["말하기", null], [null, "놀람"], ["가로젓기", "찡그림"], [null, "입 내밀기"], [null, "눈 감기"], [null, "기본"]];
const LEN = { "끄덕이기": 1.7, "가로젓기": 2.0, "둘러보기": 4.6, "말하기": 3.6 };

addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch" && e.target !== canvas) return;
  look.x = (e.clientX / innerWidth) * 2 - 1; look.y = 1 - (e.clientY / innerHeight) * 2; look.t = time;
});
canvas.addEventListener("pointerdown", (e) => { look.x = (e.clientX / innerWidth) * 2 - 1; look.y = 1 - (e.clientY / innerHeight) * 2; look.t = time; });

const E = new THREE.Euler(), Q = new THREE.Quaternion(), dir = new THREE.Vector3();
const turn = (n, x, y, z = 0) => { for (const b of bones[n] || []) b.quaternion.copy(b.userData.rest).multiply(Q.setFromEuler(E.set(x, y, z, "YXZ"))); };
const env = (t, a, b) => smoothstep(t, 0, a) * (1 - smoothstep(t, b - a, b));

function step(dt) {
  time += dt; wind.value = time;
  if (auto) { autoT -= dt; if (autoT <= 0) { const [m, f] = SHOW[autoI++ % SHOW.length]; if (f) setFace(f); if (m) setMove(m); autoT = (LEN[m] || 2) + 0.5; } }

  // 시선: 포인터가 움직이면 따라가고, 가만히 있으면 카메라 쪽을 보며 조금씩 옮긴다
  dir.copy(camera.position).sub(target); const camYaw = Math.atan2(dir.x, dir.z), follow = time - look.t < 4 && !auto;
  if (time > dart.next) { dart.x = (Math.random() - 0.5) * 0.16; dart.y = (Math.random() - 0.5) * 0.08; dart.next = time + 0.8 + Math.random() * 2.2; }
  let gx = clamp(camYaw, -0.7, 0.7) * (Math.abs(camYaw) < 1.4 ? 1 : 0), gy = 0;
  if (follow) { gx += look.x * 0.55; gy = (look.y - 0.15) * 0.3; }
  let hx = gx * 0.55, hy = gy * 0.5, hz = 0, jaw = 0, ex = 0;
  if (!calm) { hx += Math.sin(time * 0.37) * 0.018 + Math.sin(time * 0.83) * 0.008; hy += Math.sin(time * 0.51) * 0.012; hz = Math.sin(time * 0.29) * 0.014; }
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
  sway.value.set(-head.vx * 0.006, head.vy * 0.004, 0).clampLength(0, 0.007);

  const tx = clamp(gx + ex - head.x + dart.x * (follow ? 0.25 : 1), -0.42, 0.42), ty = clamp(gy - head.y + dart.y * (follow ? 0.25 : 1), -0.24, 0.2), ke = 1 - Math.exp(-dt * 26);
  if (Math.abs(tx - eye.x) > 0.3 && blink < 0 && Math.random() < 0.05) blink = 0;
  eye.x += (tx - eye.x) * ke; eye.y += (ty - eye.y) * ke;
  turn("eye_l", -eye.y, eye.x); turn("eye_r", -eye.y, eye.x);

  // 숨
  if (!calm) { const br = Math.sin(time * 1.35); for (const b of bones.chest || []) { b.position.y = b.userData.pos.y + br * 0.0011; b.scale.set(1 + br * 0.0022, 1, 1 + br * 0.005); } }

  // 깜빡임과 표정
  if (blink < 0 && time > nextBlink) blink = 0;
  let bl = 0;
  if (blink >= 0) { blink += dt; bl = blink < 0.07 ? blink / 0.07 : 1 - smoothstep(blink, 0.09, 0.24); if (blink > 0.24) { blink = -1; nextBlink = time + (Math.random() < 0.15 ? 0.12 : 1.8 + Math.random() * 3.6); } }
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
}

/* ---------- 화면 ---------- */
let home = 1.15;
function resize() {
  const w = innerWidth, h = innerHeight, narrow = w <= 820; renderer.setSize(w, h, false); camera.aspect = w / h;
  const panel = narrow ? 108 : 40; home = camera.aspect < 0.62 ? 1.15 * Math.min(1.08, 0.62 / camera.aspect) : 1.15;
  camera.setViewOffset(w, h, 0, h < 480 ? -8 : panel * 0.35, w, h); controls.minDistance = 0.5; controls.maxDistance = home; camera.updateProjectionMatrix();
}
addEventListener("resize", resize); resize();
camera.position.set(0, 0.36, 0.05 + home); controls.update();

let last = 0, slow = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
  step(dt); controls.update(); renderer.render(scene, camera);
  // 느린 기기에서는 해상도를 낮춰 움직임을 지킨다
  slow = lerp(slow, dt, 0.05); if (time > 3 && slow > 0.03 && renderer.getPixelRatio() > 1) { renderer.setPixelRatio(Math.max(1, renderer.getPixelRatio() * 0.75)); resize(); slow = 0.016; }
}
const parse = async (u) => add(await loader.parseAsync(await grab(u), ""));
try {
  await Promise.all(Object.keys(files).map(parse));
  await renderer.compileAsync(scene, camera);
  load.hidden = true; $("ui").hidden = false; if (touch) hint.textContent = "끌면 돌아가고, 누른 곳을 바라봅니다.";
  renderer.setAnimationLoop(frame); document.documentElement.dataset.ready = "1";
  if (!touch) parse("assets/hair_more.glb").catch(() => {});
} catch (e) { console.error(e); fail("모델을 불러오지 못했습니다. 연결을 확인하고 새로고침해 주세요."); }

window.__p = { step, setFace, setMove, setAuto, cur, head, eye, bones, morphs, camera, controls, renderer, scene, look };
