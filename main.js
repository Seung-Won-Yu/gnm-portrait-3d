import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { makeProps } from "./props.js";
import { makeHair } from "./hair.js";
import { makeLife, limb } from "./life.js";
import { makeSwing } from "./swing.js";
import { studio, makePost, checkShadow } from "./post.js";

const $ = (id) => document.getElementById(id);
const canvas = $("view"), load = $("load"), hint = $("hint");
const touch = matchMedia("(pointer:coarse)").matches;
const calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
const { clamp, lerp, smoothstep, damp } = THREE.MathUtils;
const fail = (t) => { load.hidden = false; $("loadText").textContent = t; $("bar").parentNode.hidden = true; };

const clamp0 = (x, a, b) => Math.min(b, Math.max(a, x));
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" }); }
catch { fail("이 브라우저에서는 3D 화면을 열 수 없습니다. 다른 브라우저로 열어 주세요."); throw new Error("WebGL 없음"); }
renderer.setPixelRatio(clamp0(devicePixelRatio, 1.5, 2)); // 일반 모니터에서도 머리카락이 자글거리지 않게 조금 촘촘히 그린다
renderer.shadowMap.enabled = true; checkShadow(renderer);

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
scene.environment = studio(renderer); scene.environmentIntensity = 0.55;
const post = makePost(renderer, { light: touch });

/* ---------- 불러오기 ---------- */
const files = {"assets/face.glb.gz": 1055426, "assets/body.glb": 1201424, "assets/strands_a.bin.gz": 986203, "assets/motion.bin.gz": 280050};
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
const bones = {}, morphs = [], wind = { value: 0 }, sway = { value: new THREE.Vector3() }, weave = { value: null }, crinkle = { value: null }, pores = { value: null };
const mane = makeHair({ renderer, uniforms: { wind, sway } });

function add(gltf) {
  const list = []; gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (o.isMesh) list.push(o); });
  // 파일마다 든 뼈대를 하나로 합쳐 한 번만 움직인다
  if (!bones.hips) {
    const root = list[0].skeleton.bones.find((b) => b.name === "hips"); man.attach(root);
    root.traverse((b) => { if (b.isBone) { bones[b.name] = b; b.userData.pos = b.position.clone(); b.userData.rest = b.position.clone().add(b.parent.userData.rest ?? new THREE.Vector3()); } });
  }
  for (const o of list) {
    if (!o.isSkinnedMesh) continue;
    const sk = new THREE.Skeleton(o.skeleton.bones.map((b) => bones[b.name]), o.skeleton.boneInverses);
    man.add(o); o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.set(1, 1, 1); o.updateMatrixWorld(true); o.bind(sk, new THREE.Matrix4());
    o.frustumCulled = false; o.castShadow = o.receiveShadow = true;
    if (o.morphTargetDictionary) morphs.push(o);
    const m = o.material, n = m.name;
    if (m.map) m.map.anisotropy = 8;
    if (n === "치아") { m.color.setRGB(1.42, 1.44, 1.46); m.roughness = 0.22; } if (n.startsWith("눈동자")) iris(m);
    else if (n.startsWith("각막")) {
      o.material = new THREE.MeshPhysicalMaterial({ color: 0, roughness: 0.05, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, specularIntensity: 1, envMapIntensity: 1.6 });
      // 눈에 맺히는 소프트박스 빛점: 사진처럼 동공 왼쪽 위에 생기고, 고개를 돌리면 따라 움직인다
      o.material.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", `#if NUM_DIR_LIGHTS > 0
        { vec3 R_ = reflect(-normalize(vViewPosition), normal), L_ = normalize(directionalLights[0].direction + vec3(.10, -.24, 0.)); float k_ = dot(R_, L_); outgoingLight += vec3(1., .98, .95) * .85 * smoothstep(.966, .984, k_) + vec3(.05) * smoothstep(.80, .97, k_); }
        #endif
        #include <opaque_fragment>`); };
      o.castShadow = o.receiveShadow = false;
    } else if (n.startsWith("속눈썹") || n.startsWith("눈썹")) { o.castShadow = false; if (n.startsWith("속")) { m.color.set(0x4a3222); m.transparent = true; m.opacity = 0.72; m.roughness = 0.8; m.envMapIntensity = 0.3; } }
    else if (n.startsWith("셔츠")) { cloth(m, "b", 28, 28, 0.34); pockets(o.geometry); }
    else if (n.startsWith("청바지")) cloth(m, "g", 17, 15, 0.62);
    if (n.startsWith("피부") || n.startsWith("가슴") || n.startsWith("손")) { if (n.startsWith("피부")) lids(o); skin(m, n.startsWith("피부"), n.startsWith("손") ? 10 : 24); }
  }
  return list;
}
// 옷감: 가까이에서 보이는 실 결을 덧입히고, 셔츠 아랫단은 움직임을 조금 늦게 따라온다
// 그림자 가장자리를 넓게 여러 번 재어 부드럽게 푼다. c 는 색마다 번지는 정도
const softShadow = (c) => THREE.ShaderChunk.lights_fragment_begin.replace(/directLight\.color \*= (\( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap[^;]*;)/, (_, e) => {
  const at = [0.4, 1, 1.7].map((k) => "(" + e.slice(0, -1).replace("directionalLightShadow.shadowRadius", `directionalLightShadow.shadowRadius * ${k.toFixed(1)}`) + ")").join(" + ");
  return `{ float s_ = (${at}) / 3.; directLight.color *= pow(vec3(s_), ${c}); }`;
});
// 얇은 살과 천은 빛이 옆으로 돌아 들어온다. w 는 색마다 도는 정도
const wrapLight = (w, k) => `#include <lights_physical_pars_fragment>
      void RE_Direct_Wrap(const in IncidentLight L, const in vec3 P, const in vec3 N, const in vec3 V, const in vec3 cN, const in PhysicalMaterial M, inout ReflectedLight R){
        RE_Direct_Physical(L, P, N, V, cN, M, R); float d = dot(N, L.direction); vec3 w = ${w};
        R.directDiffuse += (clamp((d + w) / (1. + w), 0., 1.) - clamp(d, 0., 1.)) * L.color * BRDF_Lambert(M.diffuseColor) * ${k}; }
      #undef RE_Direct
      #define RE_Direct RE_Direct_Wrap`;
// 겨드랑이처럼 좁게 접힌 자리를 찾아 둘레로 번지게 표시한다(aCalm). 그 자리에서는 결이 면마다 어긋나 찢긴 것처럼 보이므로 옅게 그린다
function pockets(g) {
  const p = g.attributes.position, q = g.attributes.normal, ix = g.index.array, n = p.count, id = new Int32Array(n), seen = new Map(), v = [0, 1, 2].map(() => new THREE.Vector3()), e = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < n; i++) { const k = `${Math.round(p.getX(i) * 5e4)},${Math.round(p.getY(i) * 5e4)},${Math.round(p.getZ(i) * 5e4)}`; if (!seen.has(k)) seen.set(k, i); id[i] = seen.get(k); }
  let w = new Float32Array(n);
  for (let f = 0; f < ix.length; f += 3) {
    v.forEach((x, j) => x.fromBufferAttribute(p, ix[f + j])); const mx = (v[0].x + v[1].x + v[2].x) / 3, my = (v[0].y + v[1].y + v[2].y) / 3;
    if (Math.abs(mx) < 0.11 || Math.abs(mx) > 0.21 || my < -0.06 || my > 0.2) continue;
    c.subVectors(v[1], v[0]).cross(e.subVectors(v[2], v[0])).normalize();
    for (let j = 0; j < 3; j++) { const i = ix[f + j], bent = 1 - c.dot(e.fromBufferAttribute(q, i).normalize()); w[id[i]] = Math.max(w[id[i]], smoothstep(bent, 0.1, 0.32)); }
  }
  for (let r = 0; r < 7; r++) { const t = w.slice(); for (let f = 0; f < ix.length; f += 3) { const a = id[ix[f]], b = id[ix[f + 1]], d = id[ix[f + 2]], m = Math.max(w[a], w[b], w[d]) * (r < 2 ? 1 : 0.8); if (m > 0) for (const i of [a, b, d]) t[i] = Math.max(t[i], m); } w = t; }
  g.setAttribute("aCalm", new THREE.BufferAttribute(Float32Array.from(id, (i) => w[i]), 1));
}
const armDown = { value: new THREE.Vector2(1, 1) }; // 왼팔·오른팔이 내려온 정도 (겨드랑이 그늘)
function cloth(m, ch, u, v, k) {
  m.side = THREE.DoubleSide; m.customProgramCacheKey = () => "옷감" + ch; // 셔츠와 바지의 모양 개수가 같으면 한 재질로 묶여 버리므로 이름을 따로 준다
  m.onBeforeCompile = (s) => {
    s.uniforms.uWeave = weave; s.uniforms.uArm = armDown; s.uniforms.uCrinkle = crinkle;
    // 팔을 크게 들면 겨드랑이에서 뼈 행렬이 찌그러져 표면 방향이 뒤집힌다. 여인수 행렬로 바르게 돌린다
    s.vertexShader = s.vertexShader.replace("#include <skinnormal_vertex>", `vec3 n0_ = objectNormal;
      #include <skinnormal_vertex>
      mat3 k_ = mat3(skinMatrix); objectNormal = mat3(cross(k_[1], k_[2]), cross(k_[2], k_[0]), cross(k_[0], k_[1])) * n0_ * sign(determinant(k_));`);
    s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("#if defined( USE_NORMALMAP_TANGENTSPACE )", `{ vec3 g_ = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); normal = normalize(normal - 2. * min(0., dot(g_, normal)) * g_ * ${ch === "b" ? "(1. - smoothstep(.15, .8, vCalm))" : "1."}); } // 뒤집힌 방향만 면에 비춰 되돌린다. 면 방향으로 갈아 끼우면 겨드랑이가 각져 보인다
      #if defined( USE_NORMALMAP_TANGENTSPACE )`));
    if (ch === "b") { // 셔츠: 그림 좌표는 어깨와 겨드랑이에서 뭉개지므로, 결은 옷의 원래 위치에서 앞·옆·위 가운데 면이 향한 쪽으로 입힌다
      s.vertexShader = "attribute float aCalm; varying float vCalm; varying vec3 vRest, vRestN;\n" + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vRest = position * 25.; vRestN = normal; vCalm = aCalm;");
      s.fragmentShader = `uniform sampler2D uWeave, uCrinkle; uniform vec2 uArm; varying float vCalm; varying vec3 vRest, vRestN;
      ` + s.fragmentShader.replace("#include <map_fragment>", `
      float near_ = 1. / (1. + pow(length(fwidth(vViewPosition)) * 5200., 3.)), bad_, pit_; // 멀면 결을 옅게
      { vec2 a_ = dFdx(vMapUv) * 28., b_ = dFdy(vMapUv) * 28.; vec3 p_ = dFdx(vViewPosition), q_ = dFdy(vViewPosition); // 그림이 한쪽으로 눌리거나 밀도가 벗어난 정도
        float E = dot(p_, p_), F = dot(p_, q_), G = dot(q_, q_), e = dot(a_, a_), f = dot(a_, b_), g = dot(b_, b_), d_ = E * G - F * F, m_ = e * g - f * f, n_ = sqrt(max(m_, 0.) / max(d_, 1e-30));
        bad_ = 1. - (1. - smoothstep(1.6, 2.8, .5 * (G * e - 2. * F * f + E * g) / sqrt(max(d_ * m_, 1e-30)))) * smoothstep(120., 330., n_) * (1. - smoothstep(1000., 1700., n_)); }
      vec3 rx_ = dFdx(vRest), ry_ = dFdy(vRest), rn_ = abs(vRestN); bool side_ = rn_.x > max(rn_.y, rn_.z), top_ = rn_.y > rn_.z; // 방향을 섞으면 결이 겹쳐 물결무늬가 생기므로 하나만 고른다
      vec2 kp_ = side_ ? vRest.zy : top_ ? vRest.xz : vRest.xy, kx_ = side_ ? rx_.zy : top_ ? rx_.xz : rx_.xy, ky_ = side_ ? ry_.zy : top_ ? ry_.xz : ry_.xy;
      vec3 fr_ = cross(rx_, ry_); fr_ /= length(fr_) + 1e-20; float even_ = smoothstep(.30, .55, side_ ? abs(fr_.x) : top_ ? abs(fr_.y) : abs(fr_.z)) * smoothstep(.45, .85, abs(dot(fr_, normalize(vRestN)))) * (1. - smoothstep(.15, .8, vCalm)); // 겨드랑이처럼 좁게 접힌 면에서는 무늬가 조각나므로 지운다
      near_ *= even_; bad_ = max(bad_, 1. - even_);
      diffuseColor *= mix(texture2D(map, vMapUv), mix(textureLod(map, vMapUv, 5.), textureLod(map, vec2(.5, .6), 8.), smoothstep(.15, .8, vCalm)), bad_); // 뭉개진 자리는 둘레 색으로, 접힌 자리는 천의 평균색으로
      { vec3 o_ = vRest / 25.; float in_ = mix(smoothstep(.35, .75, abs(vRestN.x)), .55, smoothstep(.15, .8, vCalm)) * smoothstep(.032, .010, abs(abs(o_.x) - .164 + .1 * o_.y)) * smoothstep(.046, .022, abs(o_.z)) * smoothstep(-.24, -.10, o_.y) * smoothstep(.13, .06, o_.y); // 팔과 몸통 사이 틈: 빛이 들지 않는 안쪽
        diffuseColor.rgb *= 1. - vec3(.68, .73, .78) * (pit_ = in_ * (o_.x > 0. ? uArm.x : uArm.y)); }
      float knit_ = textureGrad(uWeave, kp_, kx_ * 1.7, ky_ * 1.7).r; diffuseColor.rgb *= 1. + (knit_ - .5) * ${k} * near_;
      // 리넨의 세로 잔구김: 앞과 옆 그림을 부드럽게 섞는다
      vec2 cw_ = pow(rn_.zx + .001, vec2(5.)); cw_ /= cw_.x + cw_.y; vec3 c1_ = texture2D(uCrinkle, vRest.xy * .154).rgb - .5, c2_ = texture2D(uCrinkle, vRest.zy * .154 + .37).rgb - .5; float still_ = (1. - pit_) * even_;
      float crk_ = c1_.r * cw_.x + c2_.r * cw_.y; diffuseColor.rgb *= 1. + crk_ * vec3(.19, .21, .24) * still_; // 골은 조금 어둡고 누렇다`).replace("#include <normal_fragment_maps>", `vec3 ng_ = normal;
      #include <normal_fragment_maps>
      normal = normalize(mix(mix(normal, ng_, bad_), normalize(vViewPosition), .9 * smoothstep(.1, .7, pit_))); // 그늘진 틈에서는 성긴 면의 경계가 보이지 않게 방향을 하나로 모은다
      { vec2 g1_ = c1_.gb * cw_.x, g2_ = c2_.gb * cw_.y; float z_ = .0062 * still_, hx_ = (g1_.x * rx_.x + g1_.y * rx_.y + g2_.x * rx_.z + g2_.y * rx_.y) * z_, hy_ = (g1_.x * ry_.x + g1_.y * ry_.y + g2_.x * ry_.z + g2_.y * ry_.y) * z_; vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float dt = dot(sx, r1);
        normal = normalize(abs(dt) * normal - sign(dt) * (hx_ * r1 + hy_ * r2)); }
      { float z_ = near_ * .0008, hx_ = (textureGrad(uWeave, kp_ + kx_, kx_ * 1.7, ky_ * 1.7).r - knit_) * z_, hy_ = (textureGrad(uWeave, kp_ + ky_, kx_ * 1.7, ky_ * 1.7).r - knit_) * z_; vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float dt = dot(sx, r1);
        normal = normalize(abs(dt) * normal - sign(dt) * (hx_ * r1 + hy_ * r2)); } // 실의 올록볼록함`);
    } else { // 청바지: 세로 실의 줄은 옷의 원래 위치로 입혀 골반에서 휘지 않게 한다
      s.vertexShader = "varying vec3 vRest, vRestN;\n" + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vRest = position * 25.; vRestN = normal;");
      s.fragmentShader = "uniform sampler2D uWeave; varying vec3 vRest, vRestN;\n" + s.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
      float near_ = 1. / (1. + pow(max(length(fwidth(vMapUv)), length(fwidth(vViewPosition))) * 5200., 3.)); // 멀거나 늘어난 곳에서는 결을 옅게. 그림이 성긴 조각은 실제 거리로 정해 빗금이 남지 않게
      { vec2 a_ = dFdx(vMapUv) * vec2(${u}., ${v}.), b_ = dFdy(vMapUv) * vec2(${u}., ${v}.); vec3 p_ = dFdx(vViewPosition), q_ = dFdy(vViewPosition); // 결이 한쪽으로 눌린 정도(1 이면 고름). 심하면 지운다
        float E = dot(p_, p_), F = dot(p_, q_), G = dot(q_, q_), e = dot(a_, a_), f = dot(a_, b_), g = dot(b_, b_), d_ = E * G - F * F, m_ = e * g - f * f;
        near_ *= 1. - smoothstep(1.6, 2.8, .5 * (G * e - 2. * F * f + E * g) / sqrt(max(d_ * m_, 1e-30))); }
      diffuseColor.rgb *= 1. + (texture2D(uWeave, vMapUv * vec2(${u}., ${v}.), .7).${ch} - .5) * ${k} * near_;
      { vec2 dw_ = pow(abs(vRestN.zx) + .001, vec2(6.)); dw_ /= dw_.x + dw_.y; float s_ = dot(dw_, vec2(texture2D(uWeave, vRest.xy * vec2(.32, .22)).b, texture2D(uWeave, vRest.zy * vec2(.32, .22) + .4).b)) - .5, t_ = dot(dw_, vec2(texture2D(uWeave, vRest.xy * vec2(.13, .08) + .31).b, texture2D(uWeave, vRest.zy * vec2(.13, .08) + .7).b)) - .5, l_ = dot(diffuseColor.rgb, vec3(.3, .5, .2)); { float leg_ = mix(.2, 1., smoothstep(-.36, -.54, vRest.y / 25.)); s_ *= leg_; t_ *= leg_; } /* 골반에서는 천이 옆으로 당겨져 줄이 물결치므로 옅게 */ diffuseColor.rgb = diffuseColor.rgb * (1. + s_ * .34 + t_ * .18) + vec3(.030, .036, .042) * max(0., s_ * 1.1 + (texture2D(uWeave, vMapUv * vec2(${u}., ${v}.)).${ch} - .5)) * smoothstep(.0, .06, l_); }`).replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
      { vec2 w_ = vMapUv * vec2(${u}., ${v}.); float z_ = near_ * .0011, h_ = texture2D(uWeave, w_, .9).${ch}, hx_ = (texture2D(uWeave, w_ + dFdx(w_), .9).${ch} - h_) * z_, hy_ = (texture2D(uWeave, w_ + dFdy(w_), .9).${ch} - h_) * z_; vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float dt = dot(sx, r1);
        normal = normalize(abs(dt) * normal - sign(dt) * (hx_ * r1 + hy_ * r2)); } // 실의 올록볼록함`);
    }
    s.fragmentShader = s.fragmentShader
      .replace("#include <opaque_fragment>", `{ float e_ = pow(1. - saturate(abs(dot(normal, normalize(vViewPosition)))), 3.); outgoingLight += (reflectedLight.directDiffuse * .5 + reflectedLight.indirectDiffuse * .4) * e_ * ${ch === "b" ? "vec3(.55, .52, .46)" : "vec3(.75, .85, 1.)"}; }\n#include <opaque_fragment>`)
      .replace("#include <lights_fragment_begin>", softShadow("vec3(1.)")).replace("#include <lights_physical_pars_fragment>", wrapLight(ch === "b" ? "vec3(.34, .32, .30)" : "vec3(.10)", ".9"));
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
// 눈동자: 홍채 결·고리·동공을 그리고, 각막 뒤로 들어간 깊이만큼 어긋나 보이게 한다
function iris(m) {
  m.color.setScalar(1.55); m.roughness = 0.55;
  m.onBeforeCompile = (s) => {
    s.fragmentShader = `float h1_(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n_(vec2 p, float w){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); float a = mod(i.x, w), b = mod(i.x + 1., w); return mix(mix(h1_(vec2(a, i.y)), h1_(vec2(b, i.y)), f.x), mix(h1_(vec2(a, i.y + 1.)), h1_(vec2(b, i.y + 1.)), f.x), f.y); }
      ` + s.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
      { vec3 P_ = -vViewPosition, dx = dFdx(P_), dy = dFdy(P_), N_ = normalize(vNormal), V_ = normalize(vViewPosition); vec2 ux = dFdx(vMapUv), uy = dFdy(vMapUv);
        vec3 px_ = cross(dy, N_), py_ = cross(N_, dx), T_ = px_ * ux.x + py_ * uy.x, B_ = px_ * ux.y + py_ * uy.y; float k_ = inversesqrt(max(dot(T_, T_), dot(B_, B_)));
        vec2 v_ = vec2(dot(T_, V_), dot(B_, V_)) * k_, q_ = (vMapUv - .5) / .2; float r0 = length(q_); q_ -= v_ * .16 * smoothstep(1., .55, r0); float r = length(q_), a = atan(q_.y, q_.x) / 6.28318 + .5;
        if (r0 < 1.12) {
          float f1 = n_(vec2(a * 96., r * 2.2), 96.), f2 = n_(vec2(a * 210. + r * 3., r * 4.), 210.), f3 = n_(vec2(a * 28., r * 3.), 28.), c_ = smoothstep(.43 + f3 * .07, .52 + f3 * .10, r);
          vec3 in_ = vec3(.082, .070, .052), out_ = vec3(.066, .069, .065), col = mix(in_, out_, c_) * (.52 + .62 * f1 + .42 * f2 * f2) * (.86 + .28 * f3);
          col *= mix(1., 1.28, smoothstep(.50, .56, r) * smoothstep(.70, .58, r)); // 동공 둘레의 밝은 띠
          col *= 1. - .62 * smoothstep(.72, 1.0, r); // 바깥 고리
          float pu = smoothstep(.335, .425, r + (f1 - .5) * .012); col = mix(vec3(.004), col, pu);
          float lid_ = smoothstep(.95, .15, vMapUv.y > .5 ? (vMapUv.y - .5) / .2 : 0.); col *= mix(.55, 1., lid_); // 위 눈꺼풀 그늘
          diffuseColor.rgb = mix(col * .78, diffuseColor.rgb, smoothstep(.93, 1.10, r0)); } }`);
  };
}
function skin(m, lid, rep) {
  const pored = !!m.map;
  m.onBeforeCompile = (s) => {
    if (lid) {
      s.uniforms.uLid = lidAmount;
      s.vertexShader = "attribute vec2 lid; varying vec2 vLid; varying float vTop;\n" + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vLid = lid; vTop = smoothstep(.470, .492, position.y + position.z * -.10); // 머리카락에 덮이는 두피");
      s.fragmentShader = "uniform vec2 uLid; varying vec2 vLid; varying float vTop;\n" + s.fragmentShader.replace("#include <opaque_fragment>", "outgoingLight = min(outgoingLight, diffuseColor.rgb * 1.7 + .10); // 목 옆이 하얗게 타지 않게\n#include <opaque_fragment>").replace("#include <map_fragment>", "#include <map_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.504,0.253,0.189), clamp(dot(vLid, uLid), 0., 1.));\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.045, .025, .013), vTop);").replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 1., vTop);");
    }
    s.uniforms.uPore = pores;
    s.fragmentShader = "uniform sampler2D uPore;\n" + s.fragmentShader
      // 살결과 모공의 요철. 멀어지면 사라지고, 그만큼 표면이 거칠어 보이게 바꾼다
      .replace("#include <normal_fragment_maps>", !pored ? "#include <normal_fragment_maps>" : `#include <normal_fragment_maps>
      { vec2 w_ = vMapUv * ${rep}.; float fw_ = length(fwidth(w_)), z_ = .000052 / (1. + pow(fw_ * 60., 3.)), h_ = texture2D(uPore, w_, .4).r; vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float dt = dot(sx, r1);
        normal = normalize(abs(dt) * normal - sign(dt) * ((texture2D(uPore, w_ + dFdx(w_), .4).r - h_) * r1 + (texture2D(uPore, w_ + dFdy(w_), .4).r - h_) * r2) * z_); }`)
      .replace("#include <roughnessmap_fragment>", !pored ? "#include <roughnessmap_fragment>" : `#include <roughnessmap_fragment>
      { float p_ = texture2D(uPore, vMapUv * ${rep}.).r, big_ = texture2D(uPore, vMapUv * 1.7).r; roughnessFactor = .50 + (.5 - p_) * .16 + (big_ - .5) * .14;
        ${lid ? "vec2 n_ = (vMapUv - vec2(.505, .565)) / vec2(.030, .070), l_ = (vMapUv - vec2(.501, .472)) / vec2(.052, .016), f_ = (vMapUv - vec2(.505, .72)) / vec2(.13, .06); roughnessFactor -= .07 * exp(-dot(n_, n_)) + .05 * exp(-dot(f_, f_)) + .20 * exp(-dot(l_, l_) * 1.2);" : ""} }`)
      // 볼과 턱선의 솜털이 옆에서 빛을 머금는다
      .replace("#include <opaque_fragment>", `{ float e_ = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 3.5); outgoingLight += (reflectedLight.directDiffuse * .55 + reflectedLight.indirectDiffuse * .35) * e_ * vec3(1., .86, .74); }
      #include <opaque_fragment>`)
      // 그림자 가장자리에서 붉은 빛이 먼저 새어 나온다 (살 속 산란)
      .replace("#include <lights_fragment_begin>", softShadow("vec3(.50, .95, 1.15)"));
    s.fragmentShader = s.fragmentShader.replace("#include <lights_physical_pars_fragment>", wrapLight(lid ? "vec3(.22, .07, .04)" : "vec3(.20, .16, .14)", ".8"));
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
const wear = [], swing = makeSwing(calm);
function dress(buf) {
  const n = new DataView(buf).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), at = 4 + n; let first = W;
  for (const [k, mat] of [["shirt", "셔츠 천"], ["pants", "청바지"]]) {
    const c = h[k]; let mesh = null; man.traverse((o) => { if (o.isMesh && o.material.name.startsWith(mat)) mesh = o; }); const g = mesh.geometry, P = g.attributes.position, N = c.n; if (P.count !== N) throw new Error("옷 자료가 맞지 않습니다");
    for (const [name, v] of Object.entries(c.clips)) { const m = M.clips[name]; m.cloth ??= {}; m.cloth[first] = { n: v.n, k: c.k, d: new Float32Array(buf, at + v.at, v.n * c.k) }; }
    // 모양마다 위치 변화와 표면 방향 변화를 푼다 (앞 점과의 차이로 저장돼 있다)
    const open = (from, scale) => { const raw = new Int8Array(buf, at + from, c.k * N * 3); return Array.from({ length: c.k }, (_, j) => { const D = new Float32Array(N * 3), z = scale ? scale[j] : 1; for (let e = 0; e < 3; e++) { let s = 0; const o = (j * 3 + e) * N; for (let i = 0; i < N; i++) { s = ((s + raw[o + i] + 128) & 255) - 128; D[i * 3 + e] = s * z; } } return D; }); };
    const mp = open(c.at), mn = open(c.nat, c.ns);
    // 모델 파일의 표면 방향이 옷 자료의 기준과 다른 점을 맞춘다
    const [fa, fn] = c.fix, G = g.attributes.normal, F = new Float32Array(N * 3), id = new Uint8Array(buf, at + fa, fn * 2), nv = new Int8Array(buf, at + fa + fn * 2, fn * 3);
    for (let i = 0; i < N; i++) for (let e = 0; e < 3; e++) F[i * 3 + e] = G.getComponent(i, e);
    for (let q = 0; q < fn; q++) for (let e = 0; e < 3; e++) F[(id[q * 2] | (id[q * 2 + 1] << 8)) * 3 + e] = nv[q * 3 + e] / 127;
    g.setAttribute("normal", new THREE.BufferAttribute(F, 3));
    swing.add(k, mesh, mp, mn);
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
const body = { v: 0, want: 0, yaw: 0, yawV: 0, gait: 0, walk: null, goal: null, act: null, actT: 0, actW: 0, sit: 0, sitT: 0, sitW: 0, idle: 0, queue: null, path: 0, route: null, face: null, doing: "", reach: null, real: false, actIn: 9, hold: 0, step: 0, scroll: 0 };
const bend = { p: new THREE.Vector3(), on: false, dt: 0 };
const held = new Float32Array(3 + 54 * 4 + 34), grab3 = new THREE.Vector3(), grabQ = new THREE.Quaternion(), side3 = new THREE.Vector3();
const ACT = { "손 인사": ["wave", "미소"], "기지개": ["stretch", "눈 감기"], "머리 넘기기": ["hair", null], "휴대폰 보기": ["phone", null], "마시기": ["drink", null] };
const len = (c) => (M.clips[c].n - 1) / M.clips[c].fps;
const keys = new Set(), fwd = new THREE.Vector3(), V = new THREE.Vector3();
const DUR = 0.28;
// 하던 동작을 끊을 때는 그 자세에서 부드럽게 풀린다
function drop() { if (body.act && body.actW > 0.05 || body.reach) { held.set(pose); body.hold = 1; } body.act = null; body.reach = null; body.real = false; }
function calmDown() { body.walk = null; body.goal = null; body.route = null; body.face = null; body.doing = ""; drop(); }
function startAct(n, real = false, at = 0) {
  if (body.sit) { body.queue = () => startAct(n); return stopSit(); }
  if (!real) calmDown(); body.act = n; body.actT = at; body.actIn = 0; body.real = real;
  const f = ACT[n][1]; if (f === "미소") { setFace("미소"); body.faceBack = true; }
}
function startSit() { if (body.sit) return stopSit(); calmDown(); if (body.v > 0.05) { body.queue = startSit; return; } body.sit = 1; body.sitT = -0.25; props.place(man); }
function stopSit() { if (body.sit === 1 || body.sit === 2) { body.sitT = body.sit === 2 ? 0 : Math.max(0, len("stand_up") * (1 - Math.max(0, body.sitT) / len("sit_down"))); body.sit = 3; } }
function setWalk(m) { // null | "걷기" | "뛰기"
  if (m && body.sit) { body.queue = () => setWalk(m); return stopSit(); }
  calmDown(); body.walk = m; body.path = 0;
}
// 물건 있는 곳까지 걸어가 몸을 돌린 뒤 할 일을 한다. 가구에 막히면 옆으로 돌아간다
function goTo(name, spot, then) {
  calmDown(); if (Math.hypot(spot.p.x - man.position.x, spot.p.z - man.position.z) > 7) { props.set(man.position.x + Math.sin(body.yaw) * 1.5, man.position.z + Math.cos(body.yaw) * 1.5, body.yaw); spot = name === "앉기" ? props.seat() : props.stand(); }
  body.doing = name; const a = man.position, way = [];
  for (const o of [props.chair, props.table]) { V.copy(spot.p).sub(a).setY(0); const L = V.length(); if (L < 0.3) break; V.divideScalar(L); const t = clamp((o.position.x - a.x) * V.x + (o.position.z - a.z) * V.z, 0, L), dx = a.x + V.x * t - o.position.x, dz = a.z + V.z * t - o.position.z, d = Math.hypot(dx, dz); if (d < 0.40 && t > 0.15 && t < L - 0.05) { const f = Math.sin(spot.yaw), g = Math.cos(spot.yaw), k = (a.x - o.position.x) * g - (a.z - o.position.z) * f > 0 ? 1 : -1; way.push(new THREE.Vector3(o.position.x + g * k * 0.62, 0, o.position.z - f * k * 0.62)); } }
  way.push(spot.p); body.route = way; body.goal = way.shift(); body.stuck = 0; body.end = spot; body.then = then;
}
const doing = (n) => { const on = body.doing === n; if (on) calmDown(); return on; };
function sitDown() { if (doing("앉기")) return; if (body.sit) return stopSit(); goTo("앉기", props.seat(), () => { startSit(); }); }
function drink() { if (doing("마시기")) return; if (body.sit) { body.queue = drink; return stopSit(); } goTo("마시기", props.stand(), () => { body.reach = { kind: "마시기", t: 0 }; }); }
function phone() { if (doing("휴대폰 보기")) return; if (body.sit) { body.queue = phone; return stopSit(); } calmDown(); body.doing = "휴대폰 보기"; body.reach = { kind: "휴대폰 보기", t: 0 }; }
// 손이 물건에 가 있는 정도
function reachStep(dt) {
  const r = body.reach; if (!r) return 0; const cup = r.kind === "마시기", N1 = cup ? 0.75 : 0.5;
  if (!body.act && !r.done) { if (body.v > 0.05) return 0; r.t += dt; if (r.t >= N1 + 0.12) { if (cup) props.take(); startAct(r.kind, true, cup ? 0.35 : 0.15); } return smoothstep(r.t, 0, N1); }
  if (body.act) { const T = len(ACT[r.kind][0]), a = 1 - smoothstep(body.actIn, 0.12, cup ? 0.85 : 0.6), b = smoothstep(body.actT, T - (cup ? 1.25 : 0.95), T - 0.35); if (cup && props.held && body.actT > T - 0.22) { props.rest(); r.done = 1; r.t = 0; } if (!cup && body.actT > T - 0.12) { r.done = 1; r.t = 0; } return Math.max(a, b); }
  r.t += dt; const w = 1 - smoothstep(r.t, 0.05, 0.6); if (w <= 0) { body.reach = null; body.doing = ""; } return w;
}
// 누르면 반응한다. 누른 곳을 보고, 머리·손·몸마다 다르게 움직인다
function touched(h, ray) {
  life.push(h.n, ray.direction); const free = !body.act && !body.reach && !body.doing && body.v < 0.05;
  if (h.n === "head") { head.vx += ray.direction.x * 1.2; head.vy += 1.4; blink = 0; ray.at(h.at, side3); bones.head.worldToLocal(side3).add(bones.head.userData.rest); V.copy(ray.direction).transformDirection(grabM.copy(bones.head.matrixWorld).invert()); mane.rub(side3, V.multiplyScalar(0.8)); }
  if (life.pokes >= 4) { life.mood("찡그림", 1.6); if (!move) setMove("가로젓기"); life.pokes = 0; return; }
  if (h.n.endsWith("_hand") && free && !body.sit) return startAct("손 인사");
  if (h.n.includes("foot") || h.n.includes("knee") || h.n.includes("leg")) { life.mood("놀람", 0.5, ["미소", 1.4]); glance.y = -0.5; glance.x = h.n.startsWith("left") ? 0.12 : -0.12; glance.t = 1.3; return; }
  if (h.n !== "head") { glance.x = h.n.startsWith("left") ? 0.5 : h.n.startsWith("right") ? -0.5 : 0; glance.y = h.n.includes("arm") || h.n.includes("elbow") ? -0.16 : -0.28; glance.t = 1.0; }
  life.mood("놀람", 0.32, ["미소", 1.8]);
}
const was3 = new THREE.Vector3(), rubbed = new THREE.Vector3(0, 0, 9), glance = { x: 0, y: 0, t: 0, w: 0 }, grabM = new THREE.Matrix4();
function bodyStep(dt) {
  // 어디로, 얼마나 빨리
  let want = 0, turnTo = null, run = false, face = false;
  if (!body.sit && !body.act && !body.reach) {
    const kx = (keys.has("right") ? 1 : 0) - (keys.has("left") ? 1 : 0), kz = (keys.has("up") ? 1 : 0) - (keys.has("down") ? 1 : 0);
    if (kx || kz) {
      camera.getWorldDirection(fwd); const a = Math.atan2(fwd.x, fwd.z); turnTo = a + Math.atan2(-kx, kz); run = keys.has("run"); want = run ? 2.62 : 1.28; if (body.walk || body.goal || body.face) calmDown();
    } else if (body.goal) {
      body.stuck = body.v > 0.3 && man.position.distanceTo(was3) < 0.12 * dt ? (body.stuck || 0) + dt : 0; was3.copy(man.position); if (body.stuck > 0.8 && body.route?.length) { body.goal = body.route.shift(); body.stuck = 0; }
      V.copy(body.goal).sub(man.position); const d = Math.hypot(V.x, V.z);
      if (d < (body.route?.length ? 0.35 : body.doing ? 0.07 : 0.12)) { if (body.route?.length) body.goal = body.route.shift(); else { body.goal = null; if (body.doing) body.face = body.end; } } else { turnTo = Math.atan2(V.x, V.z); run = d > 4; want = Math.min(run ? 2.62 : 1.28, body.route?.length ? 1.1 : (body.doing ? 0.24 : 0.35) + d * 1.6); }
    } else if (body.face) { // 자리에 서서 몸을 돌리고, 다 돌면 할 일을 시작한다
      turnTo = body.face.yaw; face = true; man.position.x = damp(man.position.x, body.face.p.x, 4, dt); man.position.z = damp(man.position.z, body.face.p.z, 4, dt);
      if (Math.abs(Math.sin((turnTo - body.yaw) / 2)) < 0.012 && Math.abs(body.yawV) < 0.12 && body.v === 0 && Math.hypot(man.position.x - body.face.p.x, man.position.z - body.face.p.z) < 0.012) { body.yaw = turnTo; body.yawV = 0; body.face = null; const f = body.then; body.then = null; turnTo = null; const n = body.doing; f(); if (body.reach) body.doing = n; }
    } else if (body.walk) { run = body.walk === "뛰기"; want = run ? 2.62 : 1.28; body.path += dt; const c = smoothstep(body.path, 1.2, 2.6); body.yawV = damp(body.yawV, c * (run ? 0.62 : 0.42), 3, dt); }
  }
  if (turnTo !== null) {
    let d = ((turnTo - body.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    body.yawV = damp(body.yawV, clamp(d * 4.5, -2.8, 2.8), 9, dt); if (Math.abs(d) > 1.2) want = Math.min(want, body.doing ? 0.45 : 0.7);
  } else if (!body.walk) body.yawV = damp(body.yawV, 0, 9, dt);
  body.v += clamp(want - body.v, -(body.v > 1.4 ? 3.4 : 2.3) * dt, 2.4 * dt); if (want === 0 && body.v < 0.02) body.v = 0;
  body.yaw += body.yawV * dt * Math.min(1, body.v * 2 + (turnTo !== null ? (face ? 0.85 : 0.35) : 0));
  man.rotation.y = body.yaw; man.position.x += Math.sin(body.yaw) * body.v * dt; man.position.z += Math.cos(body.yaw) * body.v * dt; if (body.v > 0.05 && !(body.doing && !body.route?.length)) { // 가구 옆에서 출발하면 한 번에 밀려나지 않고 걸으며 비켜난다
    V.copy(man.position); props.block(V); V.sub(man.position); const o = V.length(), k = body.v * dt * 1.1 + 0.25 * dt; if (o > k) V.multiplyScalar(k / o); man.position.add(V); }

  // 바탕 동작: 서기 <-> 걷기 <-> 뛰기
  body.idle += dt; sample("stand", body.idle, pose);
  const cw = M.clips.walk, cr = M.clips.run;
  if (body.v > 0) {
    const w = smoothstep(body.v, 0, 0.85), r = smoothstep(body.v, 1.25, 2.3), Tw = cw.n / cw.fps, Tr = cr.n / cr.fps;
    body.gait = (body.gait + (dt / lerp(Tw, Tr, r)) * clamp(body.v / lerp(cw.speed, cr.speed, r), 0.72, 1.1)) % 1;
    mix(pose, sample("walk", body.gait * Tw, tmp), w); if (r > 0) mix(pose, sample("run", body.gait * Tr, tmp), r);
  } else {
    // 제자리에서 돌 때는 발을 번갈아 뗀다
    body.step = damp(body.step, face || turnTo !== null ? Math.min(0.16, Math.abs(body.yawV) * 0.2) : 0, 8, dt);
    if (body.step > 0.02) { body.gait = (body.gait + dt * 0.85) % 1; mix(pose, sample("walk", body.gait * cw.n / cw.fps, tmp), body.step); } else body.gait = 0.12;
  }

  // 한 번 하는 동작
  if (body.act) {
    const c = ACT[body.act][0], T = len(c); if (body.v < 0.25) body.actT += dt; body.actIn += dt;
    body.actW = Math.min(body.real ? smoothstep(body.actIn, 0, 0.5) : smoothstep(body.actT, 0, DUR), 1 - smoothstep(body.actT, T - DUR, T)); mix(pose, sample(c, body.actT, tmp), body.actW);
    if (body.actT >= T) { body.act = null; body.real = false; if (body.faceBack && !auto) setFace("기본"); body.faceBack = false; }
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

  if (body.hold > 0) { body.hold = Math.max(0, body.hold - dt * 3.2); mix(pose, held, smoothstep(body.hold, 0, 1)); }
  const rw = reachStep(dt); if (!(rw > 0)) bend.on = false; if (rw > 0) { // 손을 뻗는 동안 손가락 모양도 미리 잡는다
    sample(ACT[body.reach.kind][0], body.reach.kind === "마시기" ? 1.5 : 0.9, tmp); for (let j = 0; j < NJ; j++) if (M.B[j].startsWith("right_hand_")) { const i = 3 + j * 4, k = body.reach.kind === "마시기" && !props.held ? rw * smoothstep(body.reach.done ? 0.6 - body.reach.t : body.reach.t, 0.45, 0.8) : rw * 0.6; let dot = 0; for (let c = 0; c < 4; c++) dot += pose[i + c] * tmp[i + c]; for (let c = 0; c < 4; c++) pose[i + c] = lerp(pose[i + c], dot < 0 ? -tmp[i + c] : tmp[i + c], k); }
  }
  for (let j = 0; j < NJ; j++) {
    const b = bones[M.B[j]]; if (!b || M.B[j].startsWith("eye")) continue; const i = 3 + j * 4;
    b.quaternion.set(pose[i], pose[i + 1], pose[i + 2], pose[i + 3]).normalize();
  }
  bones.hips.position.copy(bones.hips.userData.pos).add(V.set(pose[0], pose[1], pose[2]));
  if (body.v > 0) bones.hips.quaternion.premultiply(Q.setFromEuler(E.set(0, 0, -body.yawV * body.v * 0.035)));

  man.rotation.y = body.yaw; life.over(dt, body.v < 0.02 && body.step < 0.03 && !body.sit);
  if (rw > 0) {
    if (body.reach.kind === "마시기") { props.grip(grab3, grabQ); const u = 1 - smoothstep(rw, 0.45, 1); if (!body.act || body.actT > 2) { side3.set(0, 0, -0.27 * u).applyAxisAngle(THREE.Object3D.DEFAULT_UP, body.yaw); grab3.add(side3); grab3.y += 0.13 * u; } } // 탁자 위로 들었다가 내려놓는다
    else { side3.set(-0.088, 0.03, 0.045).applyAxisAngle(THREE.Object3D.DEFAULT_UP, body.yaw); bones.right_leg.getWorldPosition(grab3).add(side3); }
    side3.set(-0.35, -0.5, -0.8).applyAxisAngle(THREE.Object3D.DEFAULT_UP, body.yaw); limb(bones.right_arm, bones.right_elbow, bones.right_hand, grab3, body.reach.kind === "마시기" ? smoothstep(rw, 0, 0.55) : rw, side3, body.reach.kind === "마시기" ? grabQ : null, 0.015, (bend.dt = dt, bend));
  }
  // 휴대폰을 엄지로 넘긴다
  if (body.act === "휴대폰 보기") { const c = (body.actT * 0.62) % 1, sw = smoothstep(c, 0.1, 0.24) * (1 - smoothstep(c, 0.24, 0.55)), b = bones.right_hand_thumb_2; body.scroll += dt * 1.1 * smoothstep(c, 0.12, 0.2) * (1 - smoothstep(c, 0.2, 0.75)); if (b) b.quaternion.multiply(Q.setFromEuler(E.set(-0.22 * sw * body.actW, 0, 0.10 * sw * body.actW))); }
  // 머리를 넘기면 손이 지나간 자리의 머리카락이 따라 눕는다
  if (body.act === "머리 넘기기" && body.actT > 0.7 && body.actT < 2.9) { const b = bones.right_hand_middle_2 || bones.right_hand; b.getWorldPosition(side3); bones.head.worldToLocal(side3).add(bones.head.userData.rest); if (rubbed.z < 5) { V.copy(side3).sub(rubbed); mane.rub(side3, V.multiplyScalar(5)); } rubbed.copy(side3); } else rubbed.set(0, 0, 9);
  mane.step(dt);

  const worn = 1 - 0.8 * (rw > 0 ? (body.reach.kind === "마시기" ? smoothstep(rw, 0, 0.55) : rw) : 0); // 손이 물건을 따라가는 동안은 계산해 둔 주름과 팔 모양이 달라 옅게 쓴다
  for (const [mesh, at, n] of wear) for (let i = 0; i < n; i++) mesh.morphTargetInfluences[i] = pose[at + i] * worn;
  swing.step(dt);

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
// 하는 일에 따라 얼굴이 따라 움직인다: [시작, 끝, 드러나는 데 걸리는 시간, 표정값]
const PLAY = {
  "손 인사": [[0.15, 0.95, 0.22, { brow_up: 0.55, lid_up: 0.22 }], [0.35, 3.6, 0.5, { smile: 0.66, cheek: 0.42 }]],
  "기지개": [[1.5, 5.0, 0.7, { brow_down: 0.42, cheek: 0.55 }], [5.0, 6.6, 0.5, { smile: 0.30, cheek: 0.12 }]],
  "머리 넘기기": [[0.5, 2.4, 0.5, { brow_up: 0.16 }], [2.4, 4.0, 0.5, { smile: 0.20 }]],
  "휴대폰 보기": [[1.2, 2.6, 0.4, { brow_down: 0.16 }], [2.9, 3.5, 0.2, { brow_up: 0.34, lid_up: 0.10 }], [3.2, 6.2, 0.5, { smile: 0.44, cheek: 0.26 }]],
  "마시기": [[1.7, 2.5, 0.35, { pucker: 0.34 }], [2.3, 3.9, 0.3, { pucker: 0.52, brow_up: 0.12 }], [4.3, 5.0, 0.2, { pucker: 0.16, frown: 0.14 }], [4.9, 6.2, 0.5, { smile: 0.30, cheek: 0.16 }]],
};
const played = {}, talk = { p: 0, s: 0 };
function acting(dt) { // 지금 얼굴에 더할 값
  for (const n of names) played[n] = 0;
  for (const [a, b, r, f] of PLAY[body.act] || []) { const w = smoothstep(body.actT, a, a + r) * (1 - smoothstep(body.actT, b - r, b)); for (const n in f) played[n] = Math.max(played[n], f[n] * w); }
  const run = smoothstep(body.v, 1.6, 2.4), tired = life.tired; played.brow_down += 0.22 * run; played.cheek += 0.16 * run + 0.10 * tired * run; if (body.v < 1) { played.brow_up += 0.20 * tired; played.frown += 0.10 * tired; }
  if (move === "말하기") { const w = env(moveT, 0.3, LEN["말하기"]); played.pucker += w * 0.42 * Math.max(0, Math.sin(moveT * 9.3 + 0.8)) * Math.max(0, Math.sin(moveT * 3.7)); played.smile += w * 0.26 * Math.max(0, Math.sin(moveT * 6.1 + 2)); played.brow_up += w * 0.34 * Math.max(0, Math.sin(moveT * 2.3)) ** 3; }
  // 눈이 마주치면 입꼬리가 아주 조금 풀린다
  played.smile += 0.07 * (0.5 + 0.5 * Math.sin(time * 0.31)) * (1 - tired); played.brow_up += 0.05 * Math.max(0, Math.sin(time * 0.43 + 1)) ** 4;
}
// 아무도 건드리지 않으면 스스로 딴짓을 한다
const alone = { t: 0, next: 13, i: Math.floor(Math.random() * 3), walk: 4 };
function idling(dt) {
  if (calm || auto || keys.size || body.v > 0.05 || body.act || body.sit || body.reach || body.goal || body.face || move || time - look.t < 1) alone.t = 0; else alone.t += dt;
  if (alone.t > alone.next) { alone.t = 0; alone.next = 11 + Math.random() * 9; const k = alone.i++ % 4; if (k === 0) setMove("둘러보기"); else if (k === 1) startAct("머리 넘기기"); else if (k === 2) { glance.x = 0.45; glance.y = -0.22; glance.t = 1.8; } else startAct("기지개"); }
  // 걸을 때 이따금 옆을 본다
  if (body.v > 0.6 && !body.doing && !keys.size) { alone.walk -= dt; if (alone.walk < 0) { alone.walk = 4 + Math.random() * 5; glance.x = (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 0.3); glance.y = 0.05; glance.t = 1.1 + Math.random() * 0.8; } }
}
let face = "기본", move = null, moveT = 0, auto = false, autoT = 0, autoI = 0;
const eye = { x: 0, y: 0 }, head = { x: 0, y: 0, vx: 0, vy: 0, z: 0 }, look = { x: 0, y: 0, t: -99 }, dart = { x: 0, y: 0, next: 1 };
let lastTurn = 0, behind = 0, aimW = 0, aimX = 0, aimY = 0, blink = -1, nextBlink = 1.8, time = 0;

const pressed = (box, f) => { for (const b of $(box).children) b.setAttribute("aria-pressed", String(f(b.textContent))); };
const setFace = (n) => { face = n; pressed("faces", (t) => t === n); };
const setMove = (n) => { move = n; moveT = 0; };
const setAuto = (v) => { auto = v; autoT = 0; autoI = 0; if (!v) { setFace("기본"); setWalk(null); } };
const daily = { // 물건을 쓰는 동작은 그 자리까지 걸어가서 한다
  "걷기": () => setWalk(body.walk === "걷기" ? null : "걷기"), "뛰기": () => setWalk(body.walk === "뛰기" ? null : "뛰기"), "앉기": sitDown };
for (const n of Object.keys(ACT)) daily[n] = { "마시기": drink, "휴대폰 보기": phone }[n] || (() => startAct(n));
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
  const s = [body.walk, body.sit === 1 || body.sit === 2 ? "앉기" : "", body.act || body.doing, auto ? "자동" : ""].join("|"); if (s === shown) return; shown = s; const on = s.split("|"); pressed("daily", (t) => on.includes(t));
}
const SHOW = [[() => setWalk("걷기"), 9], [() => setWalk(null), 1.2], [() => startAct("손 인사"), 4.2], [() => startAct("머리 넘기기"), 4], [sitDown, 6], [() => setMove("둘러보기"), 4.6], [() => stopSit(), 2.4], [drink, 8.4], [() => startAct("기지개"), 7.2], [() => setWalk("뛰기"), 6], [() => setWalk(null), 1.6], [phone, 8.4]];
const LEN = { "끄덕이기": 1.7, "가로젓기": 2.0, "둘러보기": 4.6, "말하기": 3.6 };

const KEY = { ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ShiftLeft: "run", ShiftRight: "run" };
addEventListener("keydown", (e) => { const k = KEY[e.code]; if (!k || e.metaKey || e.ctrlKey || e.altKey) return; if (k !== "run") { e.preventDefault(); if (auto) setAuto(false); if (body.sit) stopSit(); else if (body.act || body.reach) calmDown(); if (dist.want < 2.4) setView("전신"); } keys.add(k); });
addEventListener("keyup", (e) => keys.delete(KEY[e.code])); addEventListener("blur", () => keys.clear());

addEventListener("pointermove", (e) => {
  if (e.target !== canvas) { look.t = -99; return; } // 단추 위에서는 단추가 아니라 보는 사람을 본다
  look.x = (e.clientX / innerWidth) * 2 - 1; look.y = 1 - (e.clientY / innerHeight) * 2; look.t = time;
});
let down = null; const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
canvas.addEventListener("pointerdown", (e) => { look.x = (e.clientX / innerWidth) * 2 - 1; look.y = 1 - (e.clientY / innerHeight) * 2; look.t = time; down = e.isPrimary ? [e.clientX, e.clientY, time] : null; });
const point = (e) => { camera.updateMatrixWorld(); ray.setFromCamera(V.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2, 0), camera); };
const things = () => { const h = ray.intersectObjects([props.chair, props.table, props.mug], true)[0]; if (!h) return null; let o = h.object; while (o.parent && ![props.chair, props.table, props.mug].includes(o)) o = o.parent; return { at: h.distance, act: o === props.chair ? sitDown : drink }; };
// 커서가 머리카락을 스치면 그 방향으로 흐트러진다. 누를 수 있는 곳에서는 손가락 모양이 된다
const sweep = { x: 0, y: 0, t: 0 }, ball = new THREE.Sphere(new THREE.Vector3(), 0.125);
canvas.addEventListener("pointermove", (e) => {
  if (!document.documentElement.dataset.ready) return; const now = performance.now(), dx = e.clientX - sweep.x, dy = e.clientY - sweep.y, gap = now - sweep.t; sweep.x = e.clientX; sweep.y = e.clientY; sweep.t = now; if (e.buttons && e.pointerType !== "touch") return; point(e);
  bones.head.getWorldPosition(ball.center); ball.center.y += 0.10; if (gap < 120 && ray.ray.intersectSphere(ball, side3) && side3.y > ball.center.y - 0.02) { bones.head.worldToLocal(side3).add(bones.head.userData.rest); V.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(dx).addScaledVector(side3b.setFromMatrixColumn(camera.matrixWorld, 1), -dy); V.transformDirection(grabM.copy(bones.head.matrixWorld).invert()); mane.rub(side3, V.multiplyScalar(Math.min(0.16, Math.hypot(dx, dy) * 0.006))); }
  if (e.pointerType === "mouse") canvas.style.cursor = life.hit(ray.ray) || things() ? "pointer" : "";
});
const side3b = new THREE.Vector3();
canvas.addEventListener("pointerup", (e) => { // 인물을 누르면 반응하고, 물건을 누르면 쓰고, 바닥을 누르면 그리로 걸어간다
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 8 || time - down[2] > 0.5) return;
  point(e); ground.constant = -M.floor;
  const h = life.hit(ray.ray), o = things(); if (h && !(o && o.at < h.at)) return touched(h, ray.ray); if (o) { if (auto) setAuto(false); return o.act(); }
  if (!ray.ray.intersectPlane(ground, hit) || hit.distanceTo(camera.position) > 14 || Math.hypot(hit.x - man.position.x, hit.z - man.position.z) < 0.35) return;
  if (auto) setAuto(false); const g = hit.clone(); props.block(g, 0.42); const go = () => { calmDown(); body.goal = g; props.mark(g); }; if (body.sit) { body.queue = go; stopSit(); } else go();
});

const E = new THREE.Euler(), Q = new THREE.Quaternion(), dir = new THREE.Vector3(), headAt = new THREE.Vector3();
const turn = (n, x, y, z = 0) => bones[n].quaternion.multiply(Q.setFromEuler(E.set(x, y, z, "YXZ")));
const env = (t, a, b) => smoothstep(t, 0, a) * (1 - smoothstep(t, b - a, b));

function step(dt) {
  time += dt; wind.value = time;
  if (auto) { if (!body.goal && !body.face) autoT -= dt; if (autoT <= 0) { const [f, t] = SHOW[autoI++ % SHOW.length]; f(); autoT = t; } }
  idling(dt); bodyStep(dt); marks(); acting(dt);

  // 시선: 포인터가 움직이면 따라가고, 가만히 있으면 카메라 쪽을 보며 조금씩 옮긴다
  headAt.set(0, 0.4, 0).add(man.position); dir.copy(camera.position).sub(headAt);
  const camYaw = ((Math.atan2(dir.x, dir.z) - body.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI, follow = time - look.t < 4 && !auto;
  if (time > dart.next) { dart.x = (Math.random() - 0.5) * 0.16; dart.y = (Math.random() - 0.5) * 0.08; dart.next = time + 0.8 + Math.random() * 2.2; }
  document.body.classList.toggle("reach", body.act === "기지개");
  const act = body.act, busy = act && act !== "손 인사" ? body.actW : 0, going = Math.min(1, body.v) * 0.75, free = (1 - busy) * (1 - going);
  let gx = clamp(camYaw, -0.7, 0.7) * smoothstep(1.7 - Math.abs(camYaw), 0, 0.35) * free, gy = 0;
  if (follow) { gx += look.x * 0.55 * free; gy = (look.y - 0.15) * 0.3 * free; }
  // 뒤에서 보고 있으면 가끔 어깨 너머로 돌아본다
  if (Math.abs(camYaw) > 1.9 && !busy && body.v < 0.05 && !calm) { behind += dt; const k = env(behind % 7 - 2.2, 0.7, 2.6) * (behind % 7 > 2.2 ? 1 : 0); gx += Math.sign(camYaw) * 0.85 * k; } else behind = 0;
  glance.t -= dt; glance.w = damp(glance.w, glance.t > 0 ? 1 : 0, 9, dt); gx = lerp(gx, glance.x, glance.w); gy = lerp(gy, glance.y, glance.w);
  // 집을 물건, 가고 있는 자리를 본다
  if (body.doing && (body.goal || body.face || body.reach)) { const cup = body.doing === "마시기", w = body.reach ? (body.act ? 0 : cup ? 1 : 0.5) : 0.7; if (body.doing !== "휴대폰 보기") V.copy(cup ? props.table.position : props.chair.position); else V.copy(man.position).add(side3.set(-0.2, 0, 0.35).applyAxisAngle(THREE.Object3D.DEFAULT_UP, body.yaw)); const a = ((Math.atan2(V.x - man.position.x, V.z - man.position.z) - body.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI; aimW = damp(aimW, w, 6, dt); if (Math.abs(a) < 2) aimX = damp(aimX, clamp(a, -0.7, 0.7), 6, dt); aimY = damp(aimY, body.reach ? -0.62 : -0.22, 6, dt); } else aimW = damp(aimW, 0, 6, dt);
  gx = lerp(gx, aimX, aimW); gy = lerp(gy, aimY, aimW);
  let hx = gx * 0.55 + body.yawV * 0.22 * Math.min(1, body.v), hy = gy * 0.5, hz = 0, jaw = 0, ex = 0, ey = 0, shut = 0;
  if (!calm) { hx += Math.sin(time * 0.37) * 0.018 + Math.sin(time * 0.83) * 0.008; hy += Math.sin(time * 0.51) * 0.012; hz = Math.sin(time * 0.29) * 0.014; }
  if (act === "기지개") { const w = env(body.actT - 1.6, 0.9, 3.2) * (body.actT > 1.6 ? 1 : 0); jaw = 0.42 * env(body.actT - 1.9, 0.9, 2.6) * (body.actT > 1.9 ? 1 : 0); shut = w; }
  if (act === "휴대폰 보기") { ey = -0.17 * busy; ex = 0.02 * busy; }
  if (act === "마시기") { const k = env(body.actT - 1.5, 0.7, 2.9) * (body.actT > 1.5 ? 1 : 0); ey = -0.12 * k; shut = 0.35 * k; jaw = 0.10 * k; }
  if (act === "머리 넘기기") shut = 0.35 * env(body.actT, 1, 3);
  jaw += 0.09 * smoothstep(body.v, 1.5, 2.4) + life.tired * (0.05 + 0.03 * Math.sign(life.breath)) * (body.v < 1.5 ? 1 : 0);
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
  if (blink < 0 && time > lastTurn + 1.2 && (Math.abs(tx - eye.x) > 0.26 || Math.abs(head.vx) > 1.1)) { blink = 0; lastTurn = time; } // 시선을 크게 옮길 때는 눈을 깜빡인다
  eye.x += (tx - eye.x) * ke; eye.y += (ty - eye.y) * ke;
  for (const n of ["eye_l", "eye_r"]) bones[n].quaternion.setFromEuler(E.set(-eye.y, eye.x, 0, "YXZ"));

  // 깜빡임과 표정
  if (blink < 0 && time > nextBlink) blink = 0;
  let bl = 0;
  if (blink >= 0) { blink += dt; bl = blink < 0.07 ? blink / 0.07 : 1 - smoothstep(blink, 0.09, 0.24); if (blink > 0.24) { blink = -1; nextBlink = time + (Math.random() < 0.15 ? 0.12 : 1.8 + Math.random() * 3.6); } }
  bl = Math.max(bl, shut);
  const f = FACES[(face === "기본" && life.feel) || face], kf = 1 - Math.exp(-dt * 9);
  for (const n of names) cur[n] += (Math.min(1, Math.max(f[n] || 0, played[n]) + (f[n] ? played[n] * 0.2 : 0)) - cur[n]) * kf;
  const drop = Math.max(0, -eye.y) * 1.1;
  for (const o of morphs) for (const n of names) {
    let w = cur[n];
    if (n[0] === "b" && n[1] === "l") w = Math.min(1, Math.max(w, bl) + drop * (1 - Math.max(w, bl)));
    if (n === "lid_up") w = Math.max(0, w * (1 - bl) + Math.max(0, eye.y) * 0.8 * (1 - bl));
    if (n === "jaw") w = Math.min(0.7, w + jaw);
    o.morphTargetInfluences[o.morphTargetDictionary[n]] = w;
    if (n === "blink_l") lidAmount.value.x = w * w; else if (n === "blink_r") lidAmount.value.y = w * w;
  }
  ["left", "right"].forEach((n, i) => { const a = bones[`${n}_arm`].matrixWorld.elements, b = bones[`${n}_elbow`].matrixWorld.elements; armDown.value.setComponent(i, smoothstep((a[13] - b[13]) / Math.hypot(a[12] - b[12], a[13] - b[13], a[14] - b[14]), 0.6, 0.9)); });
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
  document.body.classList.toggle("near", d < dist.full * 0.86);
  const face = 0.35 + pose[1], half = d * Math.tan(camera.fov * Math.PI / 360), lift = dist.shift * lerp(0.45, 1, far) * 2 / innerHeight;
  aim.set(man.position.x, Math.min(face, Math.max(lerp(face, -0.33 + h, far), face + 0.19 - half * (0.98 - 0.1 * (1 - far) - 0.1 * smoothstep(dist.full - d, 0, 0.8) - lift))), man.position.z); // 확대하는 중간에도 정수리가 화면 안에 남게
  const s = Math.sin(body.yaw), c = Math.cos(body.yaw), px = pose[0] * (1 - far), pz = 0.05 + pose[2] * (1 - far * 0.5); aim.x += px * c + pz * s; aim.z += -px * s + pz * c;
  off.setLength(d); controls.target.lerp(aim, 1 - Math.exp(-dt * 14)); camera.position.copy(controls.target).add(off);
  if (camera.position.y < M.floor + 0.12) camera.position.y = M.floor + 0.12;
  const sy = dist.shift * lerp(0.45, 1, far); if (Math.abs(camera.view.offsetY - sy) > 0.5) { camera.view.offsetY = sy; camera.updateProjectionMatrix(); }
  rig.position.set(man.position.x, 0, man.position.z);
  // 그림자 범위: 가까우면 얼굴에, 멀면 온몸에 해상도를 몰아준다
  const sc = key.shadow.camera, r = lerp(0.42, 1.2, far); if (Math.abs(sc.right - r) > 0.02) { sc.left = -r; sc.right = r; sc.top = lerp(0.42, 0.72, far); sc.bottom = -lerp(0.42, 1.75, far); sc.near = -1.5; sc.far = 4.2; sc.updateProjectionMatrix(); key.shadow.bias = -0.0004 - 0.0004 * far; key.shadow.normalBias = lerp(0.0015, 0.006, far); }
  mane.lod(d, camera, smoothstep(d, 1.4, 3.6));
}
function resize() {
  const w = innerWidth, h = innerHeight, narrow = w <= 820; renderer.setSize(w, h, false); camera.aspect = w / h;
  // 제목과 버튼을 뺀 자리에 머리끝부터 발끝까지 들어오게 거리를 정한다
  const bottom = ($("ui").offsetHeight || (h < 480 ? 54 : narrow ? 148 : 114)) + 26, top = narrow && h > 480 ? 62 : 16, k = camera.aspect < 0.62 ? Math.min(1.12, 0.62 / camera.aspect) : 1, was = dist.full;
  dist.face = 1.15 * k; dist.full = Math.max(0.93 * h / (h - bottom - top), 0.42 / camera.aspect) / Math.tan(camera.fov * Math.PI / 360) + 0.12; dist.shift = (bottom - top) / 2; if (dist.want === was) { dist.want = dist.full; dist.auto = true; }
  camera.setViewOffset(w, h, 0, dist.shift, w, h); controls.maxDistance = 8; camera.updateProjectionMatrix();
}
addEventListener("resize", resize); resize();

const life = makeLife({ man, bones, body, calm });
const props = makeProps({ scene, man, bones, BG, meta: () => M });
let last = 0, slow = 0, greeted = false;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
  if (!greeted && time > 1.6) { greeted = true; if (!calm && !body.walk && !body.act && !body.sit && !body.doing && !auto && !body.goal) startAct("손 인사"); } // 처음 열면 먼저 인사한다
  step(dt); controls.update(); post.render(scene, camera, time);
  // 느린 기기에서는 해상도를 낮춰 움직임을 지킨다
  slow = lerp(slow, dt, 0.05); if (time > 3 && slow > 0.03 && renderer.getPixelRatio() > 1) { renderer.setPixelRatio(Math.max(1, renderer.getPixelRatio() * 0.75)); resize(); slow = 0.016; }
}
const parse = async (u) => loader.parseAsync(await grab(u), "");
try {
  const [m, hairs, tex, por, cri, ...g] = await Promise.all([grab("assets/motion.bin.gz"), grab("assets/strands_a.bin.gz"), new THREE.TextureLoader().loadAsync("assets/weave.webp"), new THREE.TextureLoader().loadAsync("assets/pores.webp"), new THREE.TextureLoader().loadAsync("assets/crinkle.webp"), ...Object.keys(files).filter((u) => u.includes(".glb")).map(parse)]);
  readMotion(m); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 8; weave.value = tex; por.wrapS = por.wrapT = THREE.RepeatWrapping; por.anisotropy = 8; pores.value = por; cri.wrapS = cri.wrapT = THREE.RepeatWrapping; cri.anisotropy = 8; crinkle.value = cri; g.forEach(add); mane.add(hairs, bones.head); props.ready();
  setView("전신"); dist.auto = false; camera.position.set(-0.9, 0.05, dist.full); controls.target.set(0, -0.33, 0.05); step(0.016); controls.update();
  await Promise.race([renderer.compileAsync(scene, camera), new Promise((k) => setTimeout(k, 6000))]); // 준비가 끝났다는 신호가 안 와도 6초 뒤에는 연다
  load.hidden = true; $("ui").hidden = false; resize(); camera.position.sub(controls.target).setLength(dist.full).add(controls.target);
  renderer.setAnimationLoop(frame); document.documentElement.dataset.ready = "1"; try { sessionStorage.removeItem("retry"); } catch {}
  grab("assets/cloth.bin.gz").then(dress).catch((e) => console.warn("옷 움직임 없이 보여 줍니다", e)).finally(() => { document.documentElement.dataset.cloth = "1"; });
  if (!touch) grab("assets/strands_b.bin.gz").then((b) => mane.add(b, bones.head)).catch(() => {}); // 휴대폰은 앞 파일의 가닥만으로 그린다
} catch (e) { console.error(e); fail("모델을 불러오지 못했습니다. 연결을 확인하고 새로고침해 주세요."); }

window.__p = { draw: () => post.render(scene, camera, time), post, life, sitDown, drink, phone, goTo, touched, ray, mane, step, setFace, setMove, setAuto, setView, setWalk, startAct, startSit, body, man, props, cur, head, eye, bones, morphs, camera, controls, renderer, scene, look, pose };
