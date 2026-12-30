// 화면 뒷처리: 틈새 그늘(깊이로 구함), 필름식 명암, 가장자리 어두움, 잔 입자
import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

// 촬영 스튜디오: 소프트박스와 벽이 눈·피부·천에 비친다
export function studio(renderer) {
  const s = new THREE.Scene(), box = (w, h, x, y, z, c, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c[0] * k, c[1] * k, c[2] * k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  const g = new THREE.SphereGeometry(20, 32, 24), p = g.attributes.position, col = new Float32Array(p.count * 3), a = new THREE.Color(0.40, 0.42, 0.46), b = new THREE.Color(0.22, 0.20, 0.185), t = new THREE.Color();
  for (let i = 0; i < p.count; i++) { t.copy(b).lerp(a, THREE.MathUtils.smoothstep(p.getY(i) / 20, -0.35, 0.6)); t.toArray(col, i * 3); }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3)); s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  box(5, 6, -6, 6.5, 8, [1, 0.965, 0.92], 6); // 주광 소프트박스
  box(3, 8, 10, 2, 4, [0.9, 0.95, 1], 0.9); // 반대편 약한 반사판
  box(2, 8, 6, 5, -9, [1, 0.98, 0.95], 5); box(2, 7, -8, 4, -8, [0.92, 0.96, 1], 2.2); // 윤곽을 살리는 뒤쪽 띠 조명
  const pm = new THREE.PMREMGenerator(renderer), e = pm.fromScene(s, 0.02).texture; pm.dispose(); s.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); return e;
}

// 일부 사파리는 그림자 비교를 늘 '그늘'로 돌려준다. 작은 판을 그려 빛 받은 쪽이 밝은지 보고, 아니면 깊이를 직접 견주는 계산으로 바꾼다
export function checkShadow(renderer) {
  const s = new THREE.Scene(), c = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10), l = new THREE.DirectionalLight(0xffffff, 3), m = new THREE.MeshLambertMaterial(), g = new THREE.PlaneGeometry(4, 4), t = new THREE.WebGLRenderTarget(4, 4), px = new Uint8Array(4);
  const p = new THREE.Mesh(g, m); p.receiveShadow = true; c.position.z = 5; l.position.set(0, 0, 2); l.castShadow = true; l.shadow.mapSize.setScalar(16); s.add(p, l);
  const b = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), m); b.position.set(3, 3, 0.5); b.castShadow = true; s.add(b);
  renderer.setRenderTarget(t); renderer.render(s, c); renderer.readRenderTargetPixels(t, 1, 1, 1, 1, px); renderer.setRenderTarget(null);
  [g, b.geometry, m, t, l].forEach((o) => o.dispose()); if (px[0] > 40 && !window.ownShadow) return;
  renderer.shadowMap.type = THREE.BasicShadowMap;
  const k = "shadowmap_pars_fragment", was = THREE.ShaderChunk[k];
  THREE.ShaderChunk[k] = was.replace(/float depth = textureLod\( ?shadowMap, ?shadowCoord\.xy, ?0\.0 ?\)\.r;[\s\S]*?#endif/, `
    float a_ = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2832; shadow = 0.;
    for (int i = 0; i < 9; i++) { float th_ = a_ + float(i) * 2.39996; shadow += step(shadowCoord.z, textureLod(shadowMap, shadowCoord.xy + vec2(cos(th_), sin(th_)) * sqrt((float(i) + .5) / 9.) * (shadowRadius + .6) / shadowMapSize, 0.).r); }
    shadow /= 9.;`);
  if (THREE.ShaderChunk[k] === was) console.warn("그림자 계산을 바꾸지 못했습니다");
}

export function makePost(renderer, { light = false } = {}) {
  const size = new THREE.Vector2(), v = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }";
  const main = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
  const o = { depthBuffer: false, type: THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }, ra = new THREE.WebGLRenderTarget(4, 4, o), rb = new THREE.WebGLRenderTarget(4, 4, o);
  const inv = { value: new THREE.Matrix4() }, proj = { value: new THREE.Matrix4() }, px = { value: new THREE.Vector2() }, depth = { value: main.depthTexture };
  const pos = `uniform sampler2D tD; uniform mat4 uInv, uProj; uniform vec2 uPx; varying vec2 vUv;
    vec3 at(vec2 u){ vec4 p = uInv * vec4(vec3(u, texture2D(tD, u).r) * 2. - 1., 1.); return p.xyz / p.w; }`;
  const ao = new THREE.ShaderMaterial({ uniforms: { tD: depth, uInv: inv, uProj: proj, uPx: px }, vertexShader: v, depthTest: false, depthWrite: false, fragmentShader: `${pos}
    void main(){
      float d = texture2D(tD, vUv).r; if (d > .99999 || -at(vUv).z > 9.) { gl_FragColor = vec4(1.); return; }
      vec3 p = at(vUv), l = p - at(vUv - vec2(uPx.x, 0.)), r = at(vUv + vec2(uPx.x, 0.)) - p, b = p - at(vUv - vec2(0., uPx.y)), t = at(vUv + vec2(0., uPx.y)) - p;
      vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));
      float a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2832, big = 0., small = 0.;
      // 크게(몸 사이)와 작게(옷 주름, 콧방울) 두 번 잰다
      for (int i = 0; i < ${light ? 8 : 14}; i++) { float f = (float(i) + .5) / ${light ? 8 : 14}., th = a + float(i) * 2.39996, wide = mod(float(i), 2.), R = mix(.022, .11, wide); vec2 q = vec2(cos(th), sin(th)) * sqrt(f) * R;
        vec4 c = uProj * vec4(p + vec3(q, 0.), 1.); vec3 e = at(c.xy / c.w * .5 + .5) - p; float g = length(e), o = max(0., dot(n, e) / (g + 1e-5) - .16) * smoothstep(R * 1.6, R * .5, g); if (wide > .5) big += o; else small += o; }
      float k = ${light ? "4." : "7."}; gl_FragColor = vec4(clamp(1. - big / k * 1.7, 0., 1.), clamp(1. - small / k * 1.5, 0., 1.), 0., 1.); }` });
  const blur = new THREE.ShaderMaterial({ uniforms: { tA: { value: null }, tD: depth, uInv: inv, uPx: px, uDir: { value: new THREE.Vector2() } }, vertexShader: v, depthTest: false, depthWrite: false, fragmentShader: `uniform sampler2D tA; uniform vec2 uDir; ${pos.replace("uProj", "uUnused")}
    void main(){ float z = at(vUv).z; vec3 s = vec3(texture2D(tA, vUv).rg, 1.); for (int i = -3; i <= 3; i++) { if (i == 0) continue; vec2 u = vUv + uDir * float(i); float w = exp(-float(i * i) * .16) * exp(-abs(at(u).z - z) * 90.); s += vec3(texture2D(tA, u).rg, 1.) * w; } gl_FragColor = vec4(s.xy / s.z, 0., 1.); }` });
  const out = new THREE.ShaderMaterial({ uniforms: { tC: { value: main.texture }, tA: { value: rb.texture }, uT: { value: 0 }, uAsp: { value: 1 }, uAO: { value: 1 } }, vertexShader: v, depthTest: false, depthWrite: false, fragmentShader: `uniform sampler2D tC, tA; uniform float uT, uAsp, uAO; varying vec2 vUv;
    // 밝은 곳만 눌러 하얗게 타지 않게 한다. 중간 밝기는 사진과 같게 그대로 둔다
    vec3 film(vec3 c){ vec3 k = vec3(.62), x = max(c - k, 0.); return min(c, k) + x / (1. + x / .40); }
    void main(){ vec3 c = texture2D(tC, vUv).rgb; vec2 a = mix(vec2(1.), texture2D(tA, vUv).rg, uAO); float o = a.x * a.y, y = dot(c, vec3(.2126, .7152, .0722)); o = mix(o, 1., .55 * smoothstep(.12, .75, y)); // 밝은 천은 틈에서도 빛이 되튀어 덜 어둡다
      c *= mix(vec3(o), pow(vec3(o), vec3(.72, 1.04, 1.10)), .6) * 1.; // 살과 천의 틈은 검정이 아니라 따뜻하게 어두워진다
      c = film(c); vec2 q = (vUv - vec2(.5, .52)) * vec2(min(uAsp, 1.5), 1.); c *= 1. - .30 * smoothstep(.25, 1.05, length(q));
      gl_FragColor = vec4(c, 1.); 
      #include <colorspace_fragment>
      float g = fract(sin(dot(gl_FragCoord.xy + fract(uT) * 91.7, vec2(12.9898, 78.233))) * 43758.5453) - .5; gl_FragColor.rgb += g * .011; }` });
  const quad = new FullScreenQuad(ao), run = (m, t) => { quad.material = m; renderer.setRenderTarget(t); quad.render(renderer); };
  let w = 0, h = 0;
  return {
    main, out,
    render(scene, camera, t) {
      renderer.getDrawingBufferSize(size); if (size.x !== w || size.y !== h) { w = size.x; h = size.y; main.setSize(w, h); const k = light ? 0.4 : 0.5; ra.setSize(Math.ceil(w * k), Math.ceil(h * k)); rb.setSize(ra.width, ra.height); px.value.set(1 / ra.width, 1 / ra.height); out.uniforms.uAsp.value = w / h; }
      renderer.setRenderTarget(main); renderer.render(scene, camera); inv.value.copy(camera.projectionMatrixInverse); proj.value.copy(camera.projectionMatrix);
      run(ao, ra); blur.uniforms.tA.value = ra.texture; blur.uniforms.uDir.value.set(px.value.x, 0); run(blur, rb); blur.uniforms.tA.value = rb.texture; blur.uniforms.uDir.value.set(0, px.value.y); run(blur, ra); out.uniforms.tA.value = ra.texture;
      out.uniforms.uT.value = t; run(out, null);
    },
  };
}
