// 칸 목록을 받아 움직이는 풍경을 그린다.
(function () {
  const T = THREE, B = HBoard, M = HModels, { WATER_Y, noise, fbm, smooth, clamp, random } = HTerrain;
  const { lerp } = T.MathUtils;
  const VIEW = 6.5; // 게임판 그림이 덮는 범위(중심에서 한쪽)

  // ---- 모든 재질이 함께 쓰는 값 ----
  const U = {
    uTime: { value: 0 }, uGrow: { value: 1 }, uWind: { value: 1 }, uNight: { value: 0 }, uBoard: { value: null },
    uSunDir: { value: new T.Vector3(0, 1, 0) }, uSunColor: { value: new T.Color() }, uSky: { value: new T.Color() },
    uHorizon: { value: new T.Color() }, uAmbient: { value: new T.Color() }, uPixel: { value: 1 },
    uRain: { value: 0 }, uSnow: { value: 0 }, uWet: { value: 0 }, uCover: { value: 0 }, uGrey: { value: 0 },
    uFogNear: { value: 15 }, uFogFar: { value: 64 },
    uPhoto: { value: null }, uH: { value: new T.Matrix3() }, uHasPhoto: { value: 0 }, uTint: { value: new T.Color(1, 1, 1) }, uBack: { value: new T.Color() }, uBase: { value: new T.Color('#4a2c18') },
  };
  const COMMON = `
    uniform float uTime, uGrow, uWind;
    float growAt(float d){ float t = clamp(uGrow * 2.4 - d, 0., 1.); return t * t * (3. - 2. * t); }
    float gust(vec2 p){ return .6 * sin(dot(p, vec2(.9, .45)) * 1.15 - uTime * 1.7) + .25 * sin(dot(p, vec2(-.35, 1.)) * 2.3 - uTime * 2.6) + .15 * sin(dot(p, vec2(1.7, 1.1)) * 3.1 - uTime * 4.1); }
  `;
  const NOISE = `
    float h21(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
    float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
      return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  `;
  // 게임판 AR: 사진 전체를 탁자 평면에 원근 그대로 되돌려 깐다. 사진이 없으면 나무 탁자에 게임판 그림을 놓는다.
  const TABLE = `
    uniform sampler2D uPhoto; uniform mat3 uH; uniform float uHasPhoto; uniform vec3 uTint, uBase;
    vec3 tableAt(vec2 p){
      if (uHasPhoto > .5) {
        vec3 q = uH * vec3(p, 1.); vec2 uv = q.xy / max(q.z, .02); vec2 cuv = clamp(uv, .02, .98);
        vec2 m = smoothstep(vec2(0.), vec2(.05), uv) * smoothstep(vec2(1.), vec2(.95), uv);
        float seen = m.x * m.y * smoothstep(.05, .2, q.z);
        // 사진 바깥은 가장자리 색이 번지다가 평균색으로 잦아든다
        vec3 far = mix(texture2D(uPhoto, cuv, 7.).rgb, uBase, smoothstep(0., .22, length(uv - cuv)) * step(.02, q.z) + step(q.z, .02));
        return mix(far, texture2D(uPhoto, clamp(uv, 0., 1.)).rgb, seen);
      }
      float plank = floor(p.y / 2.3), line = smoothstep(.03, .0, abs(fract(p.y / 2.3) - .5) * -2.3 + 1.15);
      float g = vnoise(vec2(p.x * .7 + plank * 7., p.y * 9.)) * .6 + vnoise(vec2(p.x * 2. + plank * 3., p.y * 34.)) * .4;
      vec3 wood = mix(vec3(.2, .098, .045), vec3(.37, .2, .1), g) * (.86 + .28 * h21(vec2(plank, 3.))) * (1. - .55 * line);
      vec2 uv = p / VIEWSIZE + .5; uv.y = 1. - uv.y;
      vec4 b = texture2D(uBoard, uv);
      float inside = step(0., uv.x) * step(uv.x, 1.) * step(0., uv.y) * step(uv.y, 1.) * b.a;
      return mix(wood, b.rgb, inside);
    }
  `.replace('VIEWSIZE', (VIEW * 2).toFixed(1));
  // 빗물에 젖으면 색이 짙어지고, 눈은 위를 향한 면부터 쌓인다. 색을 정한 뒤 빛을 계산하기 전에 넣는다.
  const WEATHER = `
    float up = dot(normal, normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz));
    diffuseColor.rgb *= 1. - .3 * uWet * SHOW;
    float lay = smoothstep(.2, .58, up * (.75 + .5 * SPOT) + uCover * .55 - .62) * uCover * SHOW;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .9, .97), lay * FULL);
  `;
  const weather = (show, spot, full) => '#include <normal_fragment_maps>\n' + WEATHER.replace(/SHOW/g, show).replace('SPOT', spot).replace('FULL', full);
  const growJS = d => { const t = clamp(U.uGrow.value * 2.4 - d, 0, 1); return t * t * (3 - 2 * t); };
  const delayAt = (x, z) => Math.min(1.35, Math.hypot(x, z) * 0.2);

  // 기본 재질에 자라남과 바람을 더한다. 그림자 재질에도 똑같이 적용해야 그림자가 어긋나지 않는다.
  function patch(mat, { terrain = false, wall = false, ar = false, bend = 0, flutter = false } = {}) {
    mat.onBeforeCompile = s => {
      Object.assign(s.uniforms, { uTime: U.uTime, uGrow: U.uGrow, uWind: U.uWind, uBoard: U.uBoard, uPhoto: U.uPhoto, uH: U.uH, uHasPhoto: U.uHasPhoto, uBase: U.uBase, uTint: U.uTint, uWet: U.uWet, uCover: U.uCover });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${COMMON}\nattribute float aDelay; varying float vG; varying float vGust; varying vec2 vXZ;`)
        .replace('#include <beginnormal_vertex>', terrain
          ? 'vec3 objectNormal = normalize(mix(vec3(0., 1., 0.), normal, growAt(aDelay)));' : '#include <beginnormal_vertex>')
        .replace('#include <begin_vertex>', `vec3 transformed = position; vG = growAt(aDelay); vGust = 0.;
          ${terrain || wall ? 'transformed.y *= vG;' : 'transformed *= vG * (1. + .35 * sin(vG * 3.1416));'}`)
        .replace('#include <project_vertex>', `
          vec4 wp = vec4(transformed, 1.);
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
            wp.y -= instanceMatrix[3].y * (1. - vG);
          #endif
          ${bend ? `vGust = gust(wp.xz); { float b = pow(max(position.y, 0.), 1.4) * ${bend.toFixed(3)} * uWind; wp.xz += vec2(.9, .45) * (.35 + .65 * vGust) * b; wp.y -= abs(vGust) * b * .25; }` : ''}
          wp = modelMatrix * wp; vXZ = wp.xz;
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;`)
        .replace('#include <worldpos_vertex>', 'vec4 worldPosition = wp;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${NOISE}\nuniform sampler2D uBoard; uniform float uWet, uCover; varying float vG; varying float vGust; varying vec2 vXZ;`)
        .replace('#include <normal_fragment_maps>', weather('smoothstep(.5, 1., vG)', '(.65 * vnoise(vXZ * 3.1) + .35 * vnoise(vXZ * 13.))', flutter ? '.42' : terrain ? '.88' : '.78'));
      if (terrain && ar) {
        // 자라기 전의 땅은 탁자 사진과 이음매 없이 이어져야 하므로 조명을 받지 않은 사진 색을 그대로 낸다
        s.fragmentShader = s.fragmentShader
          .replace('void main() {', `${TABLE}\nvoid main() {`)
          .replace('#include <color_fragment>', `#include <color_fragment>
            diffuseColor.rgb *= .8 + .4 * (.5 * vnoise(vXZ * 7.) + .3 * vnoise(vXZ * 19.) + .2 * vnoise(vXZ * 53.));
            diffuseColor.rgb += vec3(.5, .38, .12) * smoothstep(0., .2, vG) * smoothstep(.75, .2, vG);`)
          .replace('#include <encodings_fragment>', 'gl_FragColor.rgb = mix(tableAt(vXZ) * uTint, gl_FragColor.rgb, smoothstep(0., .55, vG));\n#include <encodings_fragment>');
      } else if (terrain) {
        s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
          float grain = .5 * vnoise(vXZ * 7.) + .3 * vnoise(vXZ * 19.) + .2 * vnoise(vXZ * 53.);
          vec3 land = diffuseColor.rgb * (.8 + .4 * grain);
          vec2 buv = vXZ / ${(VIEW * 2).toFixed(1)} + .5; buv.y = 1. - buv.y;
          vec3 table = vec3(.075, .042, .027) * (.8 + .4 * vnoise(vXZ * vec2(.8, 14.)));
          vec4 board = texture2D(uBoard, buv);
          float inside = step(0., buv.x) * step(buv.x, 1.) * step(0., buv.y) * step(buv.y, 1.) * board.a;
          vec3 paper = mix(table, board.rgb, inside);
          diffuseColor.rgb = mix(paper, land, smoothstep(0., .55, vG));
          diffuseColor.rgb += vec3(.5, .38, .12) * smoothstep(0., .2, vG) * smoothstep(.75, .2, vG);`);
      }
      if (flutter) {
        s.fragmentShader = s.fragmentShader
          .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= 1. + .24 * vGust;')
          .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 geometryNormal = normal;');
      }
    };
    mat.customProgramCacheKey = () => `h${+terrain}${+wall}${+ar}${bend}${+flutter}`;
    return mat;
  }

  // ---- 시간에 따른 하늘과 빛 ----
  const KEYS = [
    // t, 천정, 지평선, 햇빛, 세기, 위쪽 빛, 바닥 빛, 세기, 방위, 고도, 밤
    [0.0, '#4f9fd6', '#d9ecee', '#fff0d2', 0.95, '#d3ebf7', '#94a068', 0.62, 40, 48, 0],
    [0.24, '#549fd2', '#e4eddf', '#ffecc6', 0.95, '#d7eaf0', '#98a068', 0.6, 62, 40, 0],
    [0.4, '#5d74b0', '#ffb981', '#ff9f57', 1.05, '#d7a7ad', '#8d6b4c', 0.52, 104, 13, 0.12],
    [0.49, '#2f3f78', '#d9818a', '#ff7a4a', 0.0, '#8d80ab', '#4e4650', 0.5, 112, 3, 0.55],
    [0.495, '#2c3c74', '#cd7c8b', '#9fbcf2', 0.0, '#8a80ae', '#4c4650', 0.5, -60, 20, 0.6],
    [0.58, '#0f1f48', '#34517f', '#a9c3f5', 0.42, '#5f7fbd', '#26344a', 0.46, -50, 34, 1],
    [0.8, '#0e1d44', '#304c79', '#a9c3f5', 0.42, '#5b7ab8', '#253349', 0.44, -24, 48, 1],
    [0.89, '#3a5590', '#c79aa6', '#a9c3f5', 0.0, '#8f97bd', '#554f56', 0.5, -14, 40, 0.5],
    [0.895, '#405c97', '#d0a0a6', '#ffb27a', 0.0, '#939abd', '#585156', 0.5, 6, 4, 0.45],
    [0.95, '#6d9ed2', '#ffdcbc', '#ffcf96', 0.85, '#d9d6de', '#8e8761', 0.56, 18, 20, 0],
  ].map(k => ({
    t: k[0], zenith: new T.Color(k[1]), horizon: new T.Color(k[2]), sun: new T.Color(k[3]), power: k[4],
    up: new T.Color(k[5]), down: new T.Color(k[6]), fill: k[7], az: k[8], el: k[9], night: k[10],
  }));
  KEYS.push({ ...KEYS[0], t: 1 });
  const HOURS = { day: 0.1, sunset: 0.4, night: 0.68 };

  function createScene(canvas) {
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const small = Math.min(innerWidth, innerHeight) < 560 || matchMedia('(pointer: coarse)').matches;
    let ratio = Math.min(devicePixelRatio || 1, small ? 1.75 : 2);
    renderer.setPixelRatio(ratio);
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;

    const scene = new T.Scene();
    scene.fog = new T.Fog('#d9ecee', U.uFogNear.value, U.uFogFar.value);
    const camera = new T.PerspectiveCamera(40, 1, 0.1, 220);
    const controls = new T.OrbitControls(camera, canvas);
    Object.assign(controls, { enableDamping: true, dampingFactor: 0.06, enablePan: false, minDistance: 3.2, maxDistance: 34, minPolarAngle: 0.05, maxPolarAngle: 1.42, rotateSpeed: 0.7 });
    controls.target.set(0, 0.55, 0);

    const hemi = new T.HemisphereLight('#fff', '#fff', 0.6);
    const sun = new T.DirectionalLight('#fff', 1);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -7.5, right: 7.5, top: 7.5, bottom: -7.5, near: 1, far: 40 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.025;
    sun.shadow.radius = 3;
    scene.add(hemi, sun, sun.target);

    // ---- 하늘 ----
    const sky = new T.Mesh(new T.SphereGeometry(150, 32, 20), new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, uniforms: U,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec3 vDir; uniform vec3 uSunDir, uSunColor, uSky, uHorizon; uniform float uNight, uTime, uGrey; ${NOISE}
        void main(){ vec3 d = normalize(vDir); float y = max(d.y, 0.);
          vec3 c = mix(uHorizon, uSky, pow(y, .5));
          float s = max(dot(d, normalize(uSunDir)), 0.);
          c += uSunColor * (.35 * pow(s, 24.) + .16 * pow(s, 5.)) * (1. - .7 * uNight) * (1. - uGrey);
          c = mix(c, mix(vec3(1., .97, .86), vec3(.93, .95, 1.), uNight), smoothstep(.9988, .9992, s) * step(.02, d.y) * (1. - uGrey));
          vec2 g = vec2(atan(d.z, d.x) * 46., d.y * 74.); vec2 id = floor(g); float r = h21(id);
          float star = step(.93, r) * smoothstep(.16, .02, length(fract(g) - .5 - .3 * (vec2(h21(id + 3.), h21(id + 7.)) - .5)));
          c += star * uNight * (1. - uGrey) * smoothstep(.04, .3, d.y) * (.55 + .45 * sin(uTime * (1. + 3. * r) + r * 90.));
          gl_FragColor = vec4(c, 1.);
          #include <encodings_fragment>
        }`,
    }));
    sky.renderOrder = -1;
    scene.add(sky);

    const cloudMat = new T.MeshLambertMaterial({ vertexColors: true, fog: false, emissive: '#fff', emissiveIntensity: 0.2 });
    const clouds = new T.InstancedMesh(M.cloud(), cloudMat, 11);
    clouds.frustumCulled = false;
    const cloudAt = Array.from({ length: 11 }, (_, i) => {
      const r = random(400 + i);
      return { a: (i / 11) * 6.283 + r() * 0.4, r: 44 + r() * 34, y: 13 + r() * 13, s: 2.2 + r() * 2.6, turn: r() * 6 };
    });
    scene.add(clouds);

    // ---- 게임판에 따라 새로 만드는 것 ----
    let mode = 'wide', given = null, photoView = null;
    let world = null, terrain = null, animals = [], tokens = null, houses = [], lampMat = null;
    const solid = new T.MeshLambertMaterial({ vertexColors: true });
    // 집은 지붕에 눈이 쌓인다
    const roofed = new T.MeshLambertMaterial({ vertexColors: true });
    roofed.onBeforeCompile = s => {
      Object.assign(s.uniforms, { uWet: U.uWet, uCover: U.uCover });
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uWet, uCover;').replace('#include <normal_fragment_maps>', weather('1.', '.4', '.9'));
    };

    function dispose(root) {
      root.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.customDepthMaterial) o.customDepthMaterial.dispose();
        if (o.material && o.material !== solid && o.material !== roofed) o.material.dispose();
        if (o.isInstancedMesh) o.dispose();
      });
      scene.remove(root);
    }

    function makeGround(t) {
      const n = small ? 176 : 240, axis = i => { const u = (i / n) * 2 - 1; return 7.4 * u + 60 * u ** 5; };
      const count = (n + 1) ** 2, pos = new Float32Array(count * 3), delay = new Float32Array(count), infos = new Array(count);
      let k = 0;
      for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++, k++) {
        const x = axis(i), z = axis(j), f = t.info(x, z);
        infos[k] = f;
        pos.set([x, t.heightOf(x, z, f), z], k * 3);
        delay[k] = delayAt(x, z);
      }
      const index = new Uint32Array(n * n * 6);
      k = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
        index.set((i + j) % 2 ? [a, c, b, b, c, d] : [a, c, d, a, d, b], k);
        k += 6;
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('aDelay', new T.BufferAttribute(delay, 1));
      g.setIndex(new T.BufferAttribute(index, 1));
      g.computeVertexNormals();
      paint(g, infos);
      if (t.bounded) return cutGround(g, t);
      const mesh = new T.Mesh(g, patch(new T.MeshLambertMaterial({ vertexColors: true }), { terrain: true }));
      mesh.customDepthMaterial = patch(new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking }), { terrain: true });
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      return mesh;
    }

    // 땅을 게임판 윤곽에서 자른다. 안쪽은 풍경, 바깥쪽은 탁자, 잘린 면은 흙벽이 된다.
    function cutGround(g, t) {
      const P = g.attributes.position, N = g.attributes.normal, K = g.attributes.color, idx = g.index.array;
      const e = new Float32Array(P.count);
      for (let i = 0; i < P.count; i++) e[i] = Math.hypot(P.getX(i), P.getZ(i)) > 9 ? -1 : t.edge(P.getX(i), P.getZ(i));
      const land = { position: [], normal: [], color: [], aDelay: [] }, table = [], wall = { position: [], normal: [], color: [], aDelay: [] };
      const vert = i => ({ p: [P.getX(i), P.getY(i), P.getZ(i)], n: [N.getX(i), N.getY(i), N.getZ(i)], c: [K.getX(i), K.getY(i), K.getZ(i)], e: e[i] });
      const mix = (a, b) => {
        const k = a.e / (a.e - b.e), m = (u, v) => u.map((q, j) => q + (v[j] - q) * k);
        return { p: m(a.p, b.p), n: m(a.n, b.n), c: m(a.c, b.c), e: 0 };
      };
      const put = (o, v, n = v.n, c = v.c, y = v.p[1]) => { o.position.push(v.p[0], y, v.p[2]); o.normal.push(...n); o.color.push(...c); o.aDelay.push(delayAt(v.p[0], v.p[2])); };
      const fan = (list, each) => { for (let i = 2; i < list.length; i++) for (const v of [list[0], list[i - 1], list[i]]) each(v); };
      const soil = new T.Color('#6b4a30'), deep = new T.Color('#3f2a1c');
      for (let i = 0; i < idx.length; i += 3) {
        const tri = [vert(idx[i]), vert(idx[i + 1]), vert(idx[i + 2])], inn = [], out = [], cut = [];
        tri.forEach((a, j) => {
          const b = tri[(j + 1) % 3];
          (a.e > 0 ? inn : out).push(a);
          if (a.e > 0 !== b.e > 0) { const m = mix(a, b); inn.push(m); out.push(m); cut.push({ m, leaving: a.e > 0 }); }
        });
        if (inn.length > 2) fan(inn, v => put(land, v));
        if (out.length > 2) fan(out, v => table.push(v.p[0], 0, v.p[2]));
        if (cut.length === 2) {
          const [a, b] = cut[0].leaving ? [cut[0].m, cut[1].m] : [cut[1].m, cut[0].m];
          const dx = b.p[0] - a.p[0], dz = b.p[2] - a.p[2], l = Math.hypot(dx, dz) || 1, n = [-dz / l, 0, dx / l];
          const top = v => v.c.map((q, j) => q * 0.35 + soil.toArray()[j] * 0.65), low = deep.toArray();
          for (const [v, y, c] of [[a, a.p[1], top(a)], [a, -0.01, low], [b, b.p[1], top(b)], [b, b.p[1], top(b)], [a, -0.01, low], [b, -0.01, low]]) put(wall, v, n, c, y);
        }
      }
      const build = o => {
        const q = new T.BufferGeometry();
        for (const k in o) q.setAttribute(k, new T.Float32BufferAttribute(o[k], k === 'aDelay' ? 1 : 3));
        q.setIndex([...Array(o.position.length / 3).keys()]);
        return q;
      };
      g.dispose();
      const mesh = new T.Mesh(build(land), patch(new T.MeshLambertMaterial({ vertexColors: true }), { terrain: true, ar: true }));
      mesh.customDepthMaterial = patch(new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking }), { terrain: true });
      const side = new T.Mesh(build(wall), patch(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }), { wall: true }));
      side.customDepthMaterial = patch(new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide }), { wall: true });
      // 탁자는 이미 빛을 받은 사진이므로 그림자만 더한다
      const mat = new T.MeshLambertMaterial();
      mat.onBeforeCompile = s => {
        Object.assign(s.uniforms, { uBoard: U.uBoard, uPhoto: U.uPhoto, uH: U.uH, uHasPhoto: U.uHasPhoto, uBase: U.uBase, uTint: U.uTint, uBack: U.uBack });
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vXZ;').replace('#include <begin_vertex>', 'vec3 transformed = position; vXZ = position.xz;');
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', `#include <common>\n${NOISE}\nuniform sampler2D uBoard; uniform vec3 uBack; varying vec2 vXZ;`)
          .replace('void main() {', `#include <shadowmask_pars_fragment>\n${TABLE}\nvoid main() {`)
          .replace('#include <encodings_fragment>', `gl_FragColor.rgb = mix(tableAt(vXZ) * uTint * mix(.52, 1., getShadowMask()), uBack, smoothstep(9., 34., length(vXZ)));
            #include <encodings_fragment>`)
          .replace('#include <fog_fragment>', '');
      };
      mat.customProgramCacheKey = () => 'table';
      const tg = new T.BufferGeometry();
      tg.setAttribute('position', new T.Float32BufferAttribute(table, 3));
      tg.setAttribute('normal', new T.Float32BufferAttribute(table.map((_, i) => +(i % 3 === 1)), 3));
      const top = new T.Mesh(tg, mat);
      for (const m of [mesh, side, top]) { m.receiveShadow = true; m.frustumCulled = false; }
      mesh.castShadow = side.castShadow = true;
      mesh.add(side, top);
      return mesh;
    }

    const C = Object.fromEntries(Object.entries({
      grassA: '#84a648', grassB: '#b4c767', grassC: '#cdc272', field: '#e3b13a', fieldB: '#c98f2e', forest: '#5e7d38', forestB: '#7d9145',
      rockA: '#77726f', rockB: '#b5aca1', snow: '#fbfcfb', dirt: '#b07d50', dirtB: '#8e6140', sand: '#e6d3a0', bed: '#5f8f86', yard: '#c3ab74', farA: '#7f9f52', farB: '#b9b765',
    }).map(([k, v]) => [k, new T.Color(v)]));

    function paint(g, infos) {
      const p = g.attributes.position, nrm = g.attributes.normal, out = new Float32Array(p.count * 3);
      const c = new T.Color(), a = new T.Color();
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), up = nrm.getY(i), { w, out: far } = infos[i];
        const n1 = fbm(x * 0.55, z * 0.55), n2 = noise(x * 2.4 + 5, z * 2.4), n3 = fbm(x * 1.6 + 40, z * 1.6);
        const s = {}; let sum = 0;
        for (const k in w) sum += s[k] = w[k] ** 2.2;
        c.setRGB(0, 0, 0);
        const add = (k, base, other, t) => { if (s[k] > 1e-5) { a.copy(base).lerp(other, clamp(t, 0, 1)); c.r += a.r * s[k] / sum; c.g += a.g * s[k] / sum; c.b += a.b * s[k] / sum; } };
        add('empty', C.grassA, C.grassB, 0.5 + 0.8 * n1 + 0.2 * n2);
        add('field', C.fieldB, C.field, 0.6 + 0.5 * n3);
        add('tree', C.forest, C.forestB, 0.35 + 0.8 * n3);
        add('dirt', C.dirt, C.dirtB, 0.4 + 0.9 * n3);
        add('house', C.yard, C.grassB, 0.45 + 1.2 * n3);
        add('water', C.sand, C.sand, 0);
        add('rock', C.rockA, C.rockB, 0.32 + 0.7 * up + 0.5 * n3 + 0.3 * Math.sin(y * 15 + n2 * 2.4));
        if (w.rock > 0.3) {
          // 완만한 기슭에는 풀이 오르고, 높은 곳에는 눈이 쌓인다
          c.lerp(C.grassA, smooth(0.72, 0.93, up) * smooth(0.75, 0.3, y) * 0.85);
          c.lerp(C.snow, smooth(1.42, 1.62, y + 0.16 * n2 + 0.2 * (up - 0.6)));
        }
        if (w.water > 0.04) {
          c.lerp(C.sand, smooth(WATER_Y + 0.1, WATER_Y + 0.03, y) * (1 - w.rock));
          c.lerp(C.bed, smooth(WATER_Y - 0.02, WATER_Y - 0.2, y));
        }
        if (far > 0) {
          a.copy(C.farA).lerp(C.farB, clamp(0.5 + 1.1 * fbm(x * 0.13 + 7, z * 0.13), 0, 1));
          c.lerp(a, smooth(1, 9, far) * 0.85);
        }
        out.set([c.r, c.g, c.b], i * 3);
      }
      g.setAttribute('color', new T.BufferAttribute(out, 3));
    }

    function makeWater(ground, t) {
      const p = ground.geometry.attributes.position, idx = ground.geometry.index.array;
      const map = new Map(), pos = [], depth = [], delay = [], index = [];
      const use = i => {
        if (!map.has(i)) {
          map.set(i, pos.length / 3);
          pos.push(p.getX(i), WATER_Y, p.getZ(i));
          depth.push(WATER_Y - p.getY(i));
          delay.push(delayAt(p.getX(i), p.getZ(i)));
        }
        return map.get(i);
      };
      for (let i = 0; i < idx.length; i += 3) {
        const tri = [idx[i], idx[i + 1], idx[i + 2]];
        if (tri.some(v => p.getY(v) < WATER_Y) && t.outside(p.getX(tri[0]), p.getZ(tri[0])) < 1.5) index.push(...tri.map(use));
      }
      if (!index.length) return null;
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('aDepth', new T.Float32BufferAttribute(depth, 1));
      g.setAttribute('aDelay', new T.Float32BufferAttribute(delay, 1));
      g.setIndex(index);
      const mesh = new T.Mesh(g, new T.ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: U,
        vertexShader: `${COMMON} attribute float aDepth, aDelay; varying float vDepth, vG, vFog; varying vec3 vPos;
          void main(){ vG = growAt(aDelay); vDepth = aDepth; vec3 q = position; q.y = position.y * vG + .008 * sin(q.x * 5. + uTime * 1.3) * cos(q.z * 4. - uTime);
            vPos = q; vec4 mv = viewMatrix * vec4(q, 1.); vFog = -mv.z; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `${NOISE} uniform float uTime, uRain, uNight, uFogNear, uFogFar; uniform vec3 uSunDir, uSunColor, uSky, uHorizon, uAmbient;
          varying float vDepth, vG, vFog; varying vec3 vPos;
          float waves(vec2 p){ return vnoise(p * 3.2 + vec2(uTime * .32, uTime * .11)) + .6 * vnoise(p * 7.1 - vec2(uTime * .25, -uTime * .37)) + .3 * vnoise(p * 15. + vec2(-uTime * .5, uTime * .4)); }
          // 빗방울이 떨어진 자리마다 동그란 물결이 퍼진다
          float ring(vec2 p, float k){ vec2 g = p * 4.5 + k * 17.3, id = floor(g); float t = uTime * 1.3 + h21(id + k) * 9., n = floor(t), a = t - n;
            vec2 c = .5 + .5 * (vec2(h21(id + n), h21(id + n + 5.)) - .5); float d = length(fract(g) - c);
            return smoothstep(.05, .0, abs(d - a * .26)) * (1. - a) * step(h21(id + n * 1.7), .7); }
          void main(){
            float w = waves(vPos.xz), e = .035;
            vec3 n = normalize(vec3(w - waves(vPos.xz + vec2(e, 0.)), .32, w - waves(vPos.xz + vec2(0., e))));
            vec3 v = normalize(cameraPosition - vPos), l = normalize(uSunDir);
            float fres = .06 + .7 * pow(1. - max(dot(v, n), 0.), 4.);
            vec3 body = mix(vec3(.18, .62, .62), vec3(.012, .2, .3), smoothstep(.0, .25, vDepth));
            // 토큰에 그려진 물결 무늬처럼 밝은 줄이 흐른다
            float band = sin((vPos.x * 1.3 + vPos.z * 2.1 + 1.6 * vnoise(vPos.xz * 1.3 + uTime * .05)) * 7. - uTime * .9);
            body += vec3(.16, .34, .34) * smoothstep(.93, 1., band) * smoothstep(.45, .8, vnoise(vPos.xz * 2.2 - uTime * .12)) * smoothstep(.06, .18, vDepth);
            vec3 lit = uAmbient + uSunColor * max(l.y, .0) * .75;
            vec3 c = body * lit;
            c = mix(c, mix(uHorizon, uSky, .45), fres);
            vec3 soft = normalize(n + vec3(0., 1.2, 0.)); c += uSunColor * (.5 * pow(max(dot(reflect(-v, soft), l), 0.), 60.) + .22 * pow(max(dot(reflect(-v, n), l), 0.), 70.));
            c += (uAmbient + .06) * .55 * uRain * (ring(vPos.xz, 0.) + ring(vPos.xz, 1.));
            float shore = vDepth + .018 * sin(uTime * 1.4 + 9. * vnoise(vPos.xz * 2.));
            float foam = smoothstep(.045, .015, shore) + .7 * smoothstep(.012, .0, abs(shore - .075)) * vnoise(vPos.xz * 11.);
            c = mix(c, lit * vec3(.96, .98, .95), clamp(foam, 0., 1.) * .75);
            c = mix(c, uHorizon, smoothstep(uFogNear, uFogFar, vFog));
            gl_FragColor = vec4(c, smoothstep(-.005, .03, vDepth) * mix(.8, .95, smoothstep(0., .2, vDepth)) * smoothstep(.35, .9, vG));
            #include <encodings_fragment>
          }`,
      }));
      mesh.renderOrder = 2;
      mesh.frustumCulled = false;
      return mesh;
    }

    // items: { x, z, y?, s, sy?, turn, tint? }
    function instances(geo, items, { bend = 0, flutter = false, shadow = true } = {}) {
      if (terrain.bounded) items = items.filter(o => terrain.edge(o.x, o.z) > (bend > 0.2 ? 0.05 : 0.14));
      if (!items.length) { geo.dispose(); return null; }
      const opts = { bend, flutter };
      const mesh = new T.InstancedMesh(geo, patch(new T.MeshLambertMaterial({ vertexColors: true, side: flutter ? T.DoubleSide : T.FrontSide }), opts), items.length);
      const delay = new Float32Array(items.length), m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), tint = new T.Color();
      items.forEach((o, i) => {
        q.setFromEuler(e.set(o.tilt || 0, o.turn || 0, 0));
        m.compose(new T.Vector3(o.x, o.y === undefined ? terrain.at(o.x, o.z) : o.y, o.z), q, new T.Vector3(o.s, o.s * (o.sy || 1), o.s));
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, tint.set(o.tint || '#ffffff'));
        delay[i] = Math.min(1.38, delayAt(o.x, o.z) + (o.late || 0));
      });
      geo.setAttribute('aDelay', new T.InstancedBufferAttribute(delay, 1));
      if (shadow) {
        mesh.castShadow = true;
        mesh.customDepthMaterial = patch(new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking }), opts);
      }
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      world.add(mesh);
      return mesh;
    }

    function plant(t) {
      const rnd = random(20260), pick = a => a[Math.floor(rnd() * a.length)], turn = () => rnd() * 6.283;
      const near = (x, z, list, r) => list.some(o => Math.hypot(o.x - x, o.z - z) < r);
      const out = { leaf: [], pine: [], bush: [], boulder: [], stump: [], log: [], mushroom: [], tuft: [], wheat: [], flower: [], reed: [], lily: [], farLeaf: [], farPine: [] };
      const leafTint = ['#ffffff', '#f4f2cf', '#e6f3d8', '#ffe9c4'], pineTint = ['#ffffff', '#e4f2e8', '#f3f4d6'];
      const clear = []; // 동물이 설 자리에는 아무것도 심지 않는다
      const isTree = c => c.k === 'tree';

      const slope = (x, z, e = 0.09) => Math.hypot(t.at(x + e, z) - t.at(x - e, z), t.at(x, z + e) - t.at(x, z - e)) / (2 * e);
      // 산에 사는 동물은 가장 완만한 자리에 세운다
      const ledge = c => {
        let best = { x: c.x, z: c.z + 0.6 }, low = Infinity;
        for (let a = 0; a < 6.28; a += 0.3) for (const r of [0.3, 0.42, 0.54, 0.66]) {
          const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r, h = t.at(x, z);
          const score = slope(x, z) - 0.55 * Math.min(h, 1.2) - 0.25 * Math.sin(a);
          if (h > WATER_Y + 0.12 && score < low) { low = score; best = { x, z }; }
        }
        return best;
      };

      houses = [];
      animals = [];
      for (const c of t.cells) {
        const front = { x: c.x + (rnd() - 0.5) * 0.24, z: c.z + 0.42 };
        if (c.a && c.k !== 'water') clear.push({ ...(c.k === 'rock' ? ledge(c) : c.k === 'field' || c.k === 'dirt' ? { x: c.x, z: c.z + 0.1 } : front), c });
      }
      for (const c of t.cells) {
        if (isTree(c)) {
          const n = c.h === 1 ? 5 : c.h === 2 ? 5 : 5;
          for (let i = 0; i < n; i++) {
            const a = (i / n) * 6.283 + rnd() * 0.8 + c.i, r = i === 0 && !c.a ? 0.08 : 0.36 + rnd() * 0.24;
            const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
            if (near(x, z, clear, 0.32)) continue;
            if (c.h === 1) out.bush.push({ x, z, s: 0.95 + rnd() * 0.5, turn: turn(), tint: pick(leafTint) });
            else if (c.h === 2) out.leaf.push({ x, z, s: 0.72 + rnd() * 0.26, turn: turn(), tint: pick(leafTint) });
            else (i % 5 === 3 ? out.leaf : out.pine).push({ x, z, s: 1.18 + rnd() * 0.42, sy: 1.1, turn: turn(), tint: pick(i % 5 === 3 ? leafTint : pineTint) });
          }
          if (c.h > 1) for (let i = 0; i < 2; i++) out.mushroom.push({ x: c.x + (rnd() - 0.5) * 0.9, z: c.z + (rnd() - 0.5) * 0.9, s: 0.9 + rnd() * 0.6, turn: turn() });
        } else if (c.k === 'rock') {
          const n = c.h === 1 ? 6 : 4;
          for (let i = 0; i < n; i++) {
            const a = turn(), r = c.h === 1 ? 0.12 + rnd() * 0.45 : 0.55 + rnd() * 0.2, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
            if (t.info(x, z).w.water > 0.4 || slope(x, z) > 0.75 || near(x, z, clear, 0.2)) continue;
            out.boulder.push({ x, z, s: (c.h === 1 ? 0.8 : 0.5) + rnd() * 0.6, turn: turn() });
          }
          for (let i = 0; i < c.h; i++) {
            const a = turn(), x = c.x + Math.cos(a) * 0.68, z = c.z + Math.sin(a) * 0.68, f = t.info(x, z);
            if (f.w.water < 0.25 && f.w.field < 0.4 && slope(x, z) < 0.8 && !near(x, z, clear, 0.25)) out.pine.push({ x, z, s: 0.5 + rnd() * 0.2, turn: turn(), tint: pick(pineTint) });
          }
        } else if (c.k === 'house') {
          houses.push({ c, tall: c.h > 1, turn: -0.35 + rnd() * 0.7 });
          for (const [dx, dz] of [[-0.56, -0.32], [0.52, -0.4]]) out[rnd() < 0.5 ? 'leaf' : 'bush'].push({ x: c.x + dx, z: c.z + dz, s: 0.55 + rnd() * 0.2, turn: turn(), tint: pick(leafTint) });
        } else if (c.k === 'dirt') {
          for (let i = 0; i < 2 + c.h; i++) {
            const a = (i / (2 + c.h)) * 6.283 + rnd(), x = c.x + Math.cos(a) * 0.42, z = c.z + Math.sin(a) * 0.42;
            if (!near(x, z, clear, 0.26)) out.stump.push({ x, z, s: 0.8 + rnd() * 0.5 + 0.25 * (c.h - 1), turn: turn() });
          }
          for (let i = 0; i < c.h; i++) out.log.push({ x: c.x - 0.1 + rnd() * 0.3, z: c.z - 0.35 + i * 0.1, s: 1 + rnd() * 0.2, turn: rnd() * 0.6 });
          for (let i = 0; i < 3; i++) out.mushroom.push({ x: c.x + (rnd() - 0.5), z: c.z + (rnd() - 0.5), s: 1 + rnd() * 0.5, turn: turn() });
        } else if (c.k === 'water') {
          for (let i = 0; i < 2; i++) {
            const x = c.x + (rnd() - 0.5) * 0.9, z = c.z + (rnd() - 0.5) * 0.9;
            if (t.at(x, z) < WATER_Y - 0.1 && rnd() < 0.7) out.lily.push({ x, z, y: WATER_Y + 0.012, s: 0.9 + rnd() * 0.5, turn: turn() });
          }
        }
      }
      // 이웃한 숲은 사이를 채워 한 덩어리로 보이게 한다
      t.cells.filter(isTree).forEach((a, i, list) => list.slice(i + 1).forEach(b => {
        if (Math.hypot(a.x - b.x, a.z - b.z) > 1.8) return;
        const x = (a.x + b.x) / 2 + (rnd() - 0.5) * 0.3, z = (a.z + b.z) / 2 + (rnd() - 0.5) * 0.3, h = (a.h + b.h) / 2;
        if (near(x, z, clear, 0.3)) return;
        if (h < 1.6) out.bush.push({ x, z, s: 1.1, turn: turn(), tint: pick(leafTint) });
        else out.leaf.push({ x, z, s: 0.45 + h * 0.26, turn: turn(), tint: pick(leafTint) });
      }));

      const scatter = (step, reach, fn) => {
        for (let x = -reach; x < reach; x += step) for (let z = -reach; z < reach; z += step) {
          const px = x + (rnd() - 0.5) * step * 1.6, pz = z + (rnd() - 0.5) * step * 1.6;
          fn(px, pz, t.info(px, pz));
        }
      };
      const q = small ? 1.45 : 1;
      scatter(0.066 * q, 5.6, (x, z, f) => {
        if (f.w.field < 0.52 || near(x, z, clear, 0.27) || f.out > 0.5) return;
        out.wheat.push({ x, z, s: 0.85 + rnd() * 0.4, sy: 1 + 0.25 * noise(x * 1.5, z * 1.5), turn: turn(), tint: rnd() < 0.25 ? '#fff0cf' : '#ffffff' });
      });
      scatter(0.125 * q, 8.6, (x, z, f) => {
        const grass = f.w.empty + 0.5 * f.w.tree + 0.35 * f.w.house + 0.25 * f.w.dirt;
        if (rnd() > grass * (1.05 - 0.1 * f.out) || f.w.water > 0.3 || f.w.rock > 0.4 || near(x, z, clear, 0.16)) return;
        out.tuft.push({ x, z, s: 0.7 + rnd() * 0.7, turn: turn(), tint: pick(['#ffffff', '#eef4cf', '#fdf0c0', '#d9ebbd']) });
      });
      scatter(0.36, 8, (x, z, f) => {
        if (f.w.empty + 0.4 * f.w.house < 0.6 || noise(x * 0.7 + 3, z * 0.7) < 0.05 || rnd() < 0.35) return;
        for (let i = 0; i < 3; i++) out.flower.push({ x: x + (rnd() - 0.5) * 0.3, z: z + (rnd() - 0.5) * 0.3, s: 0.9 + rnd() * 0.6, turn: rnd() - 0.5, tint: pick(['#ffffff', '#ffd6de', '#fff0a8', '#d8c9ff']) });
      });
      scatter(0.15, 5.6, (x, z, f) => {
        if (f.w.water < 0.25 || f.w.rock > 0.3) return;
        const h = t.at(x, z);
        if (h > WATER_Y - 0.09 && h < WATER_Y + 0.03 && noise(x * 1.3, z * 1.3) > 0.12) out.reed.push({ x, z, s: 0.75 + rnd() * 0.5, turn: turn() });
      });
      if (!t.bounded) scatter(small ? 1.6 : 1.25, 40, (x, z, f) => {
        if (f.out < 0.7 || rnd() > 0.05 + 0.62 * smooth(0, 0.55, noise(x * 0.16, z * 0.16)) * smooth(2, 9, f.out)) return;
        const s = 0.75 + rnd() * 0.6, o = { x, z, s, turn: turn() }, far = f.out > 3.2;
        if (noise(x * 0.1 + 9, z * 0.1) > 0) (far ? out.farPine : out.pine).push({ ...o, tint: pick(pineTint) });
        else (far ? out.farLeaf : out.leaf).push({ ...o, tint: pick(leafTint) });
      });

      instances(M.leafTree(), out.leaf, { bend: 0.045 });
      instances(M.pine(), out.pine, { bend: 0.035 });
      instances(M.farLeaf(), out.farLeaf, { shadow: false });
      instances(M.farPine(), out.farPine, { shadow: false });
      instances(M.bush(), out.bush, { bend: 0.05 });
      instances(M.boulder(), out.boulder);
      instances(M.stump(), out.stump);
      instances(M.log(), out.log);
      instances(M.mushroom(), out.mushroom);
      instances(M.lily(), out.lily, { shadow: false });
      instances(M.wheat(), out.wheat, { bend: 0.42, flutter: true, shadow: false });
      instances(M.tuft(), out.tuft, { bend: 0.45, flutter: true, shadow: false });
      instances(M.flower(), out.flower, { bend: 0.5, flutter: true, shadow: false });
      instances(M.reed(), out.reed, { bend: 0.22, flutter: true, shadow: false });

      buildHouses(t);
      for (const s of clear) addAnimal(s.c, s.x, s.z);
      for (const c of t.cells) if (c.a && c.k === 'water') addAnimal(c, c.x, c.z);
      addSparks(t, rnd);
    }

    function buildHouses(t) {
      lampMat = new T.MeshBasicMaterial({ color: '#5b6f7c' });
      const smoke = [];
      for (const h of houses) {
        const m = M.house(h.tall), g = new T.Group(), walls = new T.Mesh(m.walls, roofed);
        walls.castShadow = walls.receiveShadow = true;
        g.add(walls, new T.Mesh(m.windows, lampMat));
        h.scale = h.tall ? 1.18 : 1.05;
        h.y = t.at(h.c.x, h.c.z - 0.06) - 0.02;
        g.position.set(h.c.x, h.y, h.c.z - 0.06);
        g.rotation.y = h.turn;
        h.group = g;
        h.delay = delayAt(h.c.x, h.c.z) + 0.15;
        world.add(g);
        const top = new T.Vector3(...m.chimney).multiplyScalar(h.scale).applyEuler(g.rotation).add(g.position);
        for (let i = 0; i < 12; i++) smoke.push([top.x, top.y, top.z, i / 12 + houses.indexOf(h) * 0.37, h.delay]);
      }
      if (smoke.length) world.add(points(smoke, `
          float a = fract(uTime * .11 + aSeed); p.y += a * 1.15; p.x += (a * a * .55 + .05 * sin(a * 9. + aSeed * 30.)) ; p.z += a * a * .25;
          size = .1 + .3 * a; vAlpha = smoothstep(0., .1, a) * smoothstep(1., .35, a) * .5;`,
        'vec3 c = (uAmbient + uSunColor * .45) * .85; float s = smoothstep(.5, .1, length(gl_PointCoord - .5));', false));
      // 밤에 창문에서 새어 나오는 빛
      const glow = houses.map(h => [h.c.x + 0.1, h.y + 0.12, h.c.z + 0.36, 0, h.delay]);
      if (glow.length) world.add(points(glow, 'size = 1.7; vAlpha = uNight * .5;', 'vec3 c = vec3(1., .55, .18); float s = pow(max(1. - 2. * length(gl_PointCoord - .5), 0.), 2.);', true));
    }

    function points(list, move, look, additive) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(list.flatMap(p => p.slice(0, 3)), 3));
      g.setAttribute('aSeed', new T.Float32BufferAttribute(list.map(p => p[3]), 1));
      g.setAttribute('aDelay', new T.Float32BufferAttribute(list.map(p => p[4]), 1));
      const mesh = new T.Points(g, new T.ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: U, blending: additive ? T.AdditiveBlending : T.NormalBlending,
        vertexShader: `${COMMON} uniform float uPixel, uNight, uRain, uSnow; attribute float aSeed, aDelay; varying float vAlpha;
          void main(){ vec3 p = position; float size = .1; vAlpha = 1.; ${move}
            vAlpha *= smoothstep(.8, 1., growAt(aDelay)); vec4 mv = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = size * uPixel / -mv.z; }`,
        fragmentShader: `uniform vec3 uAmbient, uSunColor; uniform float uNight; varying float vAlpha;
          void main(){ ${look} gl_FragColor = vec4(c, s * vAlpha);
            #include <encodings_fragment>
          }`,
      }));
      mesh.renderOrder = 4;
      mesh.frustumCulled = false;
      return mesh;
    }

    // 낮에는 꽃가루, 밤에는 반딧불
    function addSparks(t, rnd) {
      const list = [];
      for (const c of t.cells) {
        if (c.k === 'rock' || c.k === 'water') continue;
        for (let i = 0; i < 5; i++) {
          const x = c.x + (rnd() - 0.5) * 1.3, z = c.z + (rnd() - 0.5) * 1.3;
          list.push([x, t.at(x, z) + 0.15 + rnd() * 0.5, z, rnd(), 1]);
        }
      }
      if (list.length) world.add(points(list, `
          float s = aSeed * 60.; p += vec3(sin(uTime * .5 + s) * .28, sin(uTime * .8 + s * 2.) * .12, cos(uTime * .42 + s * 1.7) * .28);
          float blink = .5 + .5 * sin(uTime * 2.1 + s * 5.); size = mix(.028, .1, uNight); vAlpha = mix(.4, blink, uNight) * (1. - max(uRain, uSnow));`,
        'vec3 c = mix(vec3(1., .95, .75), vec3(.95, 1., .4), uNight); float s = smoothstep(.5, .0, length(gl_PointCoord - .5)); s *= mix(1., s, uNight);', true));
    }

    // ---- 비와 눈 ----
    // 상자 하나를 채운 알갱이를 떨어뜨리고 바닥에 닿으면 위에서 다시 내린다. 게임판 AR에서는 판 위에만 내린다.
    const fall = { uCenter: { value: new T.Vector3() }, uBox: { value: new T.Vector3(1, 1, 1) }, uEdge: { value: new T.Vector2() } };
    function makeFall(count, rain) {
      const g = new T.InstancedBufferGeometry(), rnd = random(rain ? 71 : 72);
      g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      g.setAttribute('aAt', new T.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, rnd), 4));
      g.instanceCount = count;
      const mesh = new T.Mesh(g, new T.ShaderMaterial({
        transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { ...U, ...fall },
        vertexShader: `uniform float uTime, uPixel, uRain, uSnow; uniform vec3 uCenter, uBox; uniform vec2 uEdge; attribute vec4 aAt; varying vec2 vQ; varying float vAlpha;
          void main(){
            vQ = position.xy; float amount = ${rain ? 'uRain' : 'uSnow'};
            vec3 go = ${rain ? 'vec3(1.1, -9.5 - 2.5 * aAt.w, .5)' : 'vec3(.28, -.75 - .5 * aAt.w, .14)'};
            vec3 p = aAt.xyz * uBox + go * uTime;
            ${rain ? '' : 'p.xz += .22 * vec2(sin(uTime * 1.1 + aAt.w * 40.), cos(uTime * .9 + aAt.w * 57.));'}
            vec3 low = uCenter - vec3(.5, 0., .5) * uBox;
            p = low + mod(p - low, uBox);
            vec4 mv = viewMatrix * vec4(p, 1.); float far = max(-mv.z, .1), px = far / uPixel;
            // 알갱이가 한 화소보다 가늘어지면 굵기를 지키고 대신 옅게 그린다
            ${rain ? `float wide = max(.0075, px * .8); vec3 along = normalize((viewMatrix * vec4(go, 0.)).xyz); vec2 side = normalize(vec2(-along.y, along.x) + 1e-5);
            mv.xyz += along * position.y * (.17 + .1 * aAt.w); mv.xy += side * position.x * wide;`
    : 'float wide = max(.022 + .024 * aAt.w, px * 1.1); mv.xy += position.xy * wide;'}
            vAlpha = smoothstep(1.2, 3.5, far) * step(aAt.w * .98, amount) * smoothstep(0., .25, amount) * smoothstep(0., .12, (p.y - low.y) / uBox.y + .06) * smoothstep(1., .8, (p.y - low.y) / uBox.y);
            // 판의 가장자리에서 흩어진다
            if (uEdge.x > 0.) vAlpha *= smoothstep(1.06, .92, length(pow(abs(p.xz) / uEdge, vec2(4.))));
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `uniform vec3 uAmbient, uSunColor; varying vec2 vQ; varying float vAlpha;
          void main(){
            if (vAlpha < .01) discard;
            ${rain ? 'float s = (1. - vQ.x * vQ.x) * smoothstep(1., .3, abs(vQ.y)) * .5; vec3 c = vec3(.8, .9, 1.) * (uAmbient * 1.25 + .1);'
    : 'float s = smoothstep(1., .25, length(vQ)) * .92; vec3 c = vec3(1.) * (uAmbient * 1.35 + uSunColor * .3 + .1);'}
            gl_FragColor = vec4(c, s * vAlpha);
            #include <encodings_fragment>
          }`,
      }));
      mesh.renderOrder = 5;
      mesh.frustumCulled = false;
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    }
    const rainFall = makeFall(small ? 2600 : 4200, true), snowFall = makeFall(small ? 2600 : 4200, false);
    function placeFall() {
      if (mode === 'ar' && terrain) {
        fall.uEdge.value.set(terrain.halfX + 0.1, terrain.halfZ + 0.1);
        fall.uBox.value.set(terrain.halfX * 2 + 0.6, 4.6, terrain.halfZ * 2 + 0.6);
        fall.uCenter.value.set(0, 0, 0);
        rainFall.geometry.instanceCount = 1000; snowFall.geometry.instanceCount = 900;
      } else {
        fall.uEdge.value.set(0, 0);
        fall.uBox.value.set(24, 11, 24);
        // 카메라와 판 사이를 채운다
        fall.uCenter.value.copy(camera.position).lerp(controls.target, 0.55).setY(-0.2);
        rainFall.geometry.instanceCount = snowFall.geometry.instanceCount = small ? 2600 : 4200;
      }
      rainFall.visible = U.uRain.value > 0.01;
      snowFall.visible = U.uSnow.value > 0.01;
    }

    // ---- 동물의 움직임 ----
    const SCALE = { deer: 1.05, fox: 1.15, rabbit: 1.3, bear: 1.15, goat: 1.1, duck: 1.25, fish: 1.35, bird: 1.5 };
    const SPEED = { deer: 0.16, fox: 0.2, rabbit: 0.26, bear: 0.1, goat: 0.12 };
    function addAnimal(c, x, z) {
      const model = M.ANIMAL[c.a](solid), rnd = random(c.i * 97 + 13);
      const roam = c.k === 'field' ? 0.2 : c.k === 'rock' ? 0.05 : 0.22;
      model.root.scale.setScalar(0.001);
      world.add(model.root);
      let top = 0;
      if (c.a === 'bird') for (let a = 0; a < 6.28; a += 0.5) top = Math.max(top, terrain.at(c.x + Math.cos(a) * 0.75, c.z + Math.sin(a) * 0.75));
      if (c.a === 'bird' && c.k === 'tree') top += 0.5 + 0.38 * c.h;
      animals.push({ kind: c.a, model, rnd, roam, home: { x, z }, x, z, tx: x, tz: z, yaw: rnd() * 6, wait: rnd() * 3, walk: 0, step: 0, top, phase: rnd() * 6, delay: delayAt(x, z) + 0.3 });
    }

    function moveAnimal(a, dt, time) {
      const { root, inner, head, feet, flaps, tail } = a.model, g = growJS(Math.min(1.38, a.delay));
      root.visible = g > 0.01;
      if (!root.visible) return;
      const size = SCALE[a.kind] * g * (1 + 0.3 * Math.sin(g * Math.PI));
      if (a.kind === 'bird') {
        const w = time * 0.55 + a.phase, r = 0.78 + 0.12 * Math.sin(time * 0.3 + a.phase);
        const flap = Math.sin(time * 9 + a.phase) * smooth(-0.3, 0.4, Math.sin(time * 0.8 + a.phase));
        root.position.set(a.home.x + Math.cos(w) * r, (a.top + 0.42 + 0.1 * Math.sin(time * 0.9 + a.phase)) * g, a.home.z + Math.sin(w) * r);
        root.rotation.set(0, -w - Math.PI / 2, 0);
        inner.rotation.x = 0.28;
        flaps.forEach((f, i) => { f.rotation.x = (i ? -1 : 1) * (0.15 + 0.65 * flap); });
        root.scale.setScalar(size);
        return;
      }
      if (a.kind === 'fish') {
        const cycle = 5.2, u = ((time + a.phase * 2) % cycle) / 1.15, turn = Math.floor((time + a.phase * 2) / cycle) * 2.4 + a.phase;
        const p = clamp(u, 0, 1), along = (p - 0.5) * 0.62;
        root.position.set(a.home.x + Math.cos(turn) * along, WATER_Y - 0.12 + 0.5 * 4 * p * (1 - p), a.home.z - Math.sin(turn) * along);
        root.rotation.y = turn;
        inner.rotation.z = (0.5 - p) * 2.1;
        tail.rotation.y = Math.sin(time * 16) * 0.45;
        root.scale.setScalar(size);
        root.visible = u < 1.02;
        return;
      }
      if (a.kind === 'duck') {
        const w = time * 0.22 + a.phase, r = 0.3;
        root.position.set(a.home.x + Math.cos(w) * r, WATER_Y * g + 0.008 * Math.sin(time * 2.2), a.home.z + Math.sin(w) * r * 0.8);
        root.rotation.set(0.05 * Math.sin(time * 2), -w - Math.PI / 2, 0);
        head.rotation.z = -1.1 * smooth(0.86, 1, Math.sin(time * 0.6 + a.phase));
        root.scale.setScalar(size);
        return;
      }
      // 걷다가 멈춰 풀을 뜯는다
      const dx = a.tx - a.x, dz = a.tz - a.z, far = Math.hypot(dx, dz);
      if (a.wait > 0) {
        a.wait -= dt;
        if (a.wait <= 0) for (let i = 0; i < 6; i++) {
          const an = a.rnd() * 6.283, r = Math.sqrt(a.rnd()) * a.roam, x = a.home.x + Math.cos(an) * r, z = a.home.z + Math.sin(an) * r;
          if (terrain.at(x, z) > WATER_Y + 0.05) { a.tx = x; a.tz = z; break; }
        }
      } else if (far < 0.02) a.wait = 2 + a.rnd() * 4;
      else {
        const d = Math.min(far, SPEED[a.kind] * dt), want = Math.atan2(-dz, dx);
        a.yaw += Math.atan2(Math.sin(want - a.yaw), Math.cos(want - a.yaw)) * Math.min(1, dt * 6);
        a.x += (dx / far) * d; a.z += (dz / far) * d; a.step += d;
      }
      a.walk = lerp(a.walk, a.wait > 0 ? 0 : 1, Math.min(1, dt * 7));
      const hop = a.kind === 'rabbit' ? Math.abs(Math.sin(a.step * 26)) * 0.06 * a.walk : 0;
      root.position.set(a.x, terrain.at(a.x, a.z) * g + hop, a.z);
      root.rotation.y = a.yaw;
      root.scale.setScalar(size);
      const swing = Math.sin(a.step * (a.kind === 'bear' ? 30 : 42)) * 0.55 * a.walk;
      feet.forEach((f, i) => { f.rotation.z = (i === 0 || i === 3 ? 1 : -1) * swing; });
      const graze = (1 - a.walk) * smooth(-0.1, 0.5, Math.sin(time * 0.7 + a.phase));
      head.rotation.z = (a.kind === 'rabbit' || a.kind === 'fox' ? -0.25 : -1.0) * graze;
      head.rotation.y = 0.4 * Math.sin(time * 0.5 + a.phase * 2) * (1 - graze);
      if (tail) tail.rotation.y = 0.4 * Math.sin(time * 4 + a.phase);
    }

    // ---- 변신 전의 토큰 ----
    function makeTokens(t) {
      const list = [];
      for (const c of t.cells) {
        const stack = B.stackOf(c);
        stack.forEach((k, i) => list.push({ c, i, color: B.KINDS[k].color }));
        if (c.a) list.push({ c, i: stack.length, cube: true });
      }
      const discs = list.filter(o => !o.cube), cubes = list.filter(o => o.cube), group = new T.Group();
      const mk = (geo, mat, arr) => {
        if (!arr.length) return null;
        const m = new T.InstancedMesh(geo, mat, arr.length);
        m.castShadow = m.receiveShadow = true;
        m.frustumCulled = false;
        group.add(m);
        return m;
      };
      const d = mk(new T.CylinderGeometry(0.64, 0.66, 0.27, 28), new T.MeshLambertMaterial(), discs);
      const q = mk(new T.BoxGeometry(0.34, 0.34, 0.34), new T.MeshLambertMaterial({ color: '#f08a1c', transparent: true, opacity: 0.86, emissive: '#7a3300' }), cubes);
      if (d) discs.forEach((o, i) => d.setColorAt(i, new T.Color(o.color)));
      return { group, discs, cubes, d, q };
    }
    const tm = new T.Matrix4(), tq = new T.Quaternion(), tp = new T.Vector3(), ts = new T.Vector3(), up = new T.Vector3(0, 1, 0);
    function moveTokens(clock) {
      if (!tokens) return;
      tokens.group.visible = U.uGrow.value < 0.99;
      if (!tokens.group.visible) return;
      const place = (mesh, arr) => {
        if (!mesh) return;
        arr.forEach((o, i) => {
          const start = 0.25 + ((o.c.i * 7) % 25) * 0.035 + o.i * 0.16, p = clamp((clock - start) / 0.42, 0, 1);
          const bounce = p < 1 ? (1 - p) ** 2 * 3.2 : 0, g = growJS(delayAt(o.c.x, o.c.z)), s = p > 0 ? 1 - smooth(0.05, 0.6, g) : 0;
          const base = o.cube ? o.i * 0.27 + 0.17 : o.i * 0.27 + 0.135;
          tp.set(o.c.x, base * s + bounce + g * 0.2, o.c.z);
          tq.setFromAxisAngle(up, o.cube ? 0.5 + o.c.i : o.c.i);
          tm.compose(tp, tq, ts.setScalar(Math.max(s, 0.0001)));
          mesh.setMatrixAt(i, tm);
        });
        mesh.instanceMatrix.needsUpdate = true;
      };
      place(tokens.d, tokens.discs);
      place(tokens.q, tokens.cubes);
    }

    // 사진이 없을 때 바닥에 깔 게임판 그림
    function drawBoard(side) {
      const c = document.createElement('canvas'), n = c.width = c.height = 1024, x = c.getContext('2d'), k = n / (VIEW * 2);
      const cells = B.cellsOf(side), hx = Math.max(...cells.map(p => p.x)) + 1.5, hz = Math.max(...cells.map(p => p.z)) + 1.4;
      x.translate(n / 2, n / 2); x.scale(k, k);
      x.fillStyle = side === 'A' ? '#b9a27c' : '#5fa3b4';
      x.beginPath();
      if (x.roundRect) x.roundRect(-hx, -hz, hx * 2, hz * 2, [0.3, 0.3, 2.2, 2.2]); else x.rect(-hx, -hz, hx * 2, hz * 2);
      x.fill();
      x.save(); x.clip();
      x.strokeStyle = 'rgba(255,255,255,.45)'; x.lineWidth = 0.05;
      for (let i = 0; i < 5; i++) { x.beginPath(); for (let u = -VIEW; u <= VIEW; u += 0.2) x.lineTo(u, -hz + 0.3 + i * 1.9 + 0.35 * noise(u * 0.7, i * 9)); x.stroke(); }
      x.restore();
      x.fillStyle = '#f7f4ee';
      for (const p of cells) {
        x.beginPath();
        for (let i = 0; i < 6; i++) x.lineTo(p.x + 0.95 * Math.cos(i * Math.PI / 3), p.z + 0.95 * Math.sin(i * Math.PI / 3));
        x.fill();
      }
      return c;
    }

    // ---- 화면과 시간 ----
    const state = { clock: 99, playing: true, hour: 0.1, goal: null, flow: true, wind: 1, from: null, weather: null };
    const view = { az: 0.42, polar: 1.25, dist: 12, az0: 0, polar0: 0.06 };
    let stale = true; // 멈춰 있어도 한 번은 다시 그려야 하는지
    function fit() {
      if (framed) return;
      stale = true;
      const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      U.uPixel.value = h * ratio / (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)));
      // 세로 화면에서 옆으로 긴 B면은 판을 돌려 화면에 맞춘다
      const turned = terrain && camera.aspect < 0.8 && terrain.halfX > terrain.halfZ * 1.2;
      view.az = turned ? 1.92 : 0.42;
      const span = !terrain ? 4 : turned ? terrain.halfZ * 1.2 : Math.max(terrain.halfX, terrain.halfZ * 0.9);
      // 세로로 긴 화면에서는 더 내려다보아 풍경을 크게 보여 준다
      view.polar = lerp(0.92, 1.25, smooth(0.5, 1.2, camera.aspect));
      view.dist = clamp((span * 2.35) / Math.tan(T.MathUtils.degToRad(20)) / 2 / Math.min(1, camera.aspect * 0.92) * 0.9, 9, 28);
      if (mode === 'ar' && terrain) {
        // 찍은 방향에서 시작해, 판과 탁자가 함께 보이는 각도로 내려온다
        view.az0 = photoView ? photoView.az : 0;
        view.polar0 = photoView ? photoView.polar : 0.06;
        view.az = view.az0 + 0.3;
        view.polar = lerp(0.72, 0.95, smooth(0.5, 1.2, camera.aspect));
        const { halfX: hx, halfZ: hz } = terrain, c = Math.abs(Math.cos(view.az)), s = Math.abs(Math.sin(view.az));
        const wide = c * hx + s * hz, deep = (s * hx + c * hz) * Math.cos(view.polar) + 0.8;
        view.dist = clamp(Math.max(wide / Math.min(camera.aspect, 1.6), deep * 1.25) * 1.16 / Math.tan(T.MathUtils.degToRad(20)), 9, 32);
      } else { view.az0 = 0; view.polar0 = 0.06; }
      U.uFogNear.value = scene.fog.near = view.dist + 4;
      U.uFogFar.value = scene.fog.far = view.dist + 52;
    }
    const INTRO = 8.2;
    function introCamera(clock) {
      const k = smooth(1.7, 7.6, clock), e = k * k * (3 - 2 * k);
      const polar = lerp(view.polar0, view.polar, e), az = lerp(view.az0, view.az, e), d = lerp(view.dist * 1.28, view.dist, e);
      camera.position.setFromSphericalCoords(d, polar, az).add(controls.target);
      camera.lookAt(controls.target);
    }

    const backdrop = U.uBase.value;
    const cur = { zenith: new T.Color(), horizon: new T.Color(), sun: new T.Color(), up: new T.Color(), down: new T.Color() };
    const grey = new T.Color();
    const dull = (c, k, dim) => { const v = (0.3 * c.r + 0.55 * c.g + 0.15 * c.b) * dim; return c.lerp(grey.setRGB(v * 0.93, v, v * 1.1), k); };
    function light(h) {
      let i = 0;
      while (i < KEYS.length - 2 && KEYS[i + 1].t <= h) i++;
      const a = KEYS[i], b = KEYS[i + 1], k = smooth(0, 1, (h - a.t) / (b.t - a.t));
      for (const n in cur) cur[n].copy(a[n]).lerp(b[n], k);
      // 비나 눈이 오면 해가 가려지고 하늘빛이 잿빛으로 가라앉는다
      const rain = U.uRain.value, snow = U.uSnow.value, over = U.uGrey.value = Math.max(rain, snow);
      dull(cur.zenith, 0.82 * over, 1.05 - 0.2 * rain + 0.35 * snow); dull(cur.horizon, 0.75 * over, 0.82 - 0.2 * rain + 0.1 * snow);
      dull(cur.sun, 0.6 * over, 1); dull(cur.up, 0.6 * over, 1 - 0.12 * rain);
      const power = lerp(a.power, b.power, k) * (1 - 0.72 * rain) * (1 - 0.55 * snow), fill = lerp(a.fill, b.fill, k) * (1 + 0.12 * snow), az = T.MathUtils.degToRad(lerp(a.az, b.az, k)), el = T.MathUtils.degToRad(lerp(a.el, b.el, k));
      const dir = U.uSunDir.value.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * -Math.cos(az)).normalize();
      // 해가 화면 뒤쪽에서 비치면 물과 들판이 더 반짝인다
      sun.position.copy(dir).multiplyScalar(18);
      sun.color.copy(cur.sun); sun.intensity = power;
      hemi.color.copy(cur.up); hemi.groundColor.copy(cur.down); hemi.intensity = fill;
      U.uSunColor.value.copy(cur.sun).multiplyScalar(power);
      U.uAmbient.value.copy(cur.up).multiplyScalar(fill);
      U.uSky.value.copy(cur.zenith); U.uHorizon.value.copy(cur.horizon);
      U.uNight.value = lerp(a.night, b.night, k);
      // 탁자 사진도 시간에 맞춰 노을빛과 달빛으로 물들인다
      const dusk = smooth(44, 14, T.MathUtils.radToDeg(el)) * (1 - U.uNight.value), n = U.uNight.value;
      U.uTint.value.setRGB(lerp(1, 0.13, n), lerp(1, 0.18, n) * (1 - 0.24 * dusk), lerp(1, 0.36, n) * (1 - 0.42 * dusk));
      dull(U.uTint.value, 0.5 * over, 1).multiplyScalar(1 - 0.3 * rain - 0.12 * snow);
      U.uBack.value.copy(backdrop).multiply(U.uTint.value);
      if (mode === 'ar') scene.background.copy(U.uBack.value);
      scene.fog.color.copy(cur.horizon);
      cloudMat.emissive.copy(cur.horizon);
      cloudMat.color.setScalar(1 - 0.45 * rain - 0.2 * snow);
      const clear = view.dist + 52 - 22 * over;
      U.uFogFar.value = scene.fog.far = clear;
      U.uFogNear.value = scene.fog.near = view.dist + 4 - 7 * rain - 2 * snow;
      if (lampMat) lampMat.color.set('#4f6470').lerp(new T.Color('#ffc866'), smooth(0.05, 0.5, U.uNight.value));
    }

    const cm = new T.Matrix4(), cq = new T.Quaternion();
    function step(dt) {
      const live = state.playing ? dt : 0;
      U.uTime.value += live;
      state.clock += state.playing || state.clock > INTRO ? dt : 0;
      const intro = state.clock < INTRO;
      U.uGrow.value = clamp((state.clock - 2.1) / 5.2, 0, 1);

      if (state.goal !== null) {
        const gap = (state.goal - state.hour + 1) % 1;
        if (gap < 0.004 || gap > 0.996) { state.hour = state.goal; state.goal = null; } else state.hour = (state.hour + Math.min(gap, Math.max(0.03, gap) * dt * 1.8)) % 1;
      } else if (state.flow && !intro) state.hour = (state.hour + live / 80) % 1;
      // 비와 눈은 서서히 시작하고 그친다. 눈은 천천히 쌓이고 더 천천히 녹는다.
      const ease = (u, to, up, down) => { u.value += clamp(to - u.value, -dt / down, dt / up); };
      ease(U.uRain, +(state.weather === 'rain'), 1.6, 1.4);
      ease(U.uSnow, +(state.weather === 'snow'), 1.6, 1.4);
      ease(U.uWet, +(state.weather === 'rain'), 3, 6);
      ease(U.uCover, +(state.weather === 'snow'), 9, 4);
      U.uWind.value = 1 + 0.5 * U.uRain.value;
      light(state.hour);

      moveTokens(state.clock);
      // 사진에는 이미 토큰이 찍혀 있으므로 그 자리에서 바로 자라난다
      if (mode === 'ar' && U.uHasPhoto.value) tokens.group.visible = false;
      for (const h of houses) {
        const g = growJS(h.delay);
        h.group.visible = g > 0.01;
        h.group.scale.setScalar(Math.max(0.001, h.scale * g * (1 + 0.25 * Math.sin(g * Math.PI))));
        h.group.position.y = h.y * g;
      }
      for (const a of animals) moveAnimal(a, live, U.uTime.value);
      cloudAt.forEach((c, i) => {
        const a = c.a + U.uTime.value * 0.004;
        cq.setFromAxisAngle(up, c.turn);
        clouds.setMatrixAt(i, cm.compose(tp.set(Math.cos(a) * c.r, c.y, Math.sin(a) * c.r), cq, ts.setScalar(c.s)));
      });
      clouds.instanceMatrix.needsUpdate = true;

      controls.enabled = !intro;
      controls.autoRotate = state.playing && state.idle > 4;
      // 한 장마다 도는 각도가 정해져 있어, 그리는 횟수가 달라도 같은 빠르기로 돌게 맞춘다
      controls.autoRotateSpeed = (0.35 + (state.spin || 0)) * dt * 60;
      state.idle = (state.idle || 0) + dt;
      if (intro) introCamera(state.clock); else controls.update(dt);
      // 땅속으로 들어가지 않게 한다
      if (terrain && !intro) camera.position.y = Math.max(camera.position.y, terrain.at(camera.position.x, camera.position.z) + 0.35);
      sky.position.copy(camera.position);
      placeFall();
      renderer.render(scene, camera);
    }

    const REST = 120000;
    let touched = performance.now(), resting = false, odd = false;
    const poke = () => { touched = performance.now(); };
    for (const t of ['pointerdown', 'pointermove', 'wheel', 'keydown']) addEventListener(t, poke, { passive: true, capture: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poke(); });
    // 시간과 날씨가 바뀌는 중이 아닌지
    const settled = () => state.goal === null && [[U.uRain, 'rain'], [U.uWet, 'rain'], [U.uSnow, 'snow'], [U.uCover, 'snow']].every(([u, w]) => Math.abs(u.value - +(state.weather === w)) < 0.001);
    let last = 0, slow = 0, seen = 0, visible = true;
    function frame(now) {
      requestAnimationFrame(frame);
      if (!visible) { last = now; if (resting) { resting = false; if (api.onRest) api.onRest(false); } return; }
      // 배터리를 아끼려고 꼭 필요할 때만 그린다. 만지거나 변신하는 동안은 초당 60장, 그 밖에는 30장이고, 오래 만지지 않으면 쉰다.
      const rest = now - touched > REST && state.clock > INTRO;
      if (rest !== resting) { resting = rest; if (api.onRest) api.onRest(rest); }
      if (!stale && (rest || (!state.playing && now - touched > 3000 && settled()))) { last = now; return; }
      const every = state.clock < INTRO || now - touched < 2500 ? 1 / 60 : 1 / 30;
      const gap = (now - last) / 1000 || 0.016, dt = Math.min(0.1, gap);
      if (!stale && gap < every - 0.005) return;
      last = now;
      stale = false;
      // 그림자는 두 장에 한 번만 새로 그린다
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = every > 0.02 || (odd = !odd);
      step(dt);
      renderer.shadowMap.autoUpdate = true;
      // 느린 기기에서는 해상도를 낮춰 움직임을 지킨다
      if (state.clock > INTRO && document.visibilityState === 'visible') {
        // 창이 가려져 생긴 긴 멈춤은 기기가 느린 것이 아니므로 세지 않는다
        if (gap > 0.2) seen = slow = 0; else { seen++; slow += dt / every; }
        if (seen === 50) {
          if (slow / seen > 1.7 && ratio > 0.8) { ratio = Math.max(0.8, ratio * 0.8); renderer.setPixelRatio(ratio); fit(); }
          seen = slow = 0;
        }
      }
    }
    controls.addEventListener('start', () => { state.idle = -1e9; });
    controls.addEventListener('end', () => { state.idle = 0; });
    new ResizeObserver(fit).observe(canvas);

    // photo: { canvas, H, view } 찍은 사진과, 판 좌표를 사진 화소로 옮기는 변환
    function usePhoto(photo) {
      if (U.uPhoto.value) U.uPhoto.value.dispose();
      U.uPhoto.value = null;
      U.uHasPhoto.value = photo ? 1 : 0;
      photoView = photo ? photo.view : null;
      backdrop.set('#4a2c18');
      if (!photo) return;
      const { width: w, height: h } = photo.canvas, H = photo.H;
      const tex = new T.CanvasTexture(photo.canvas);
      tex.encoding = T.sRGBEncoding; tex.flipY = false; tex.anisotropy = 8;
      U.uPhoto.value = tex;
      U.uH.value.set(H[0] / w, H[1] / w, H[2] / w, H[3] / h, H[4] / h, H[5] / h, H[6], H[7], H[8]);
      const one = document.createElement('canvas'), x = one.getContext('2d');
      one.width = one.height = 8;
      x.drawImage(photo.canvas, 0, 0, 8, 8);
      const d = x.getImageData(0, 0, 8, 8).data, sum = [0, 0, 0];
      let n = 0;
      for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) if (i % 7 === 0 || j % 7 === 0) { n++; for (let c = 0; c < 3; c++) sum[c] += d[(j * 8 + i) * 4 + c]; }
      backdrop.setRGB(...sum.map(v => v / n / 255)).convertSRGBToLinear();
    }
    function setMode(name) {
      if (name === mode) return;
      mode = name;
      if (given) setBoard(given, { intro: state.playing });
    }

    function setBoard(input, { intro = true } = {}) {
      const { side, cells, texture, photo } = input;
      if (photo !== (given && given.photo)) usePhoto(photo);
      given = input;
      const ar = mode === 'ar';
      sky.visible = clouds.visible = !ar;
      scene.background = ar ? new T.Color() : null;
      controls.maxPolarAngle = ar ? 1.3 : 1.42;
      if (world) dispose(world);
      world = new T.Group();
      scene.add(world);
      terrain = HTerrain.makeTerrain(side, cells, { bounded: ar });
      const tex = new T.CanvasTexture(texture || drawBoard(side));
      tex.encoding = T.sRGBEncoding;
      tex.anisotropy = 4;
      tex.flipY = true;
      if (U.uBoard.value) U.uBoard.value.dispose();
      U.uBoard.value = tex;
      const ground = makeGround(terrain), water = makeWater(ground, terrain);
      world.add(ground);
      if (water) world.add(water);
      plant(terrain);
      tokens = makeTokens(terrain);
      world.add(tokens.group);
      fit();
      if (intro) replay(); else { state.clock = INTRO; introCamera(INTRO); }
    }
    function replay() { state.clock = 0; state.idle = 0; if (state.flow && state.goal === null && U.uNight.value > 0.3) state.goal = HOURS.day; }
    function setTime(name) {
      state.flow = name === 'flow';
      state.goal = state.flow ? null : HOURS[name];
    }

    // 하루의 어느 때와도 함께 고를 수 있다. null이면 맑다.
    function setWeather(name) { state.weather = name; }

    // 화면을 w×h 그림에 맞춰 바꾸고, 되돌리는 함수를 돌려준다. 화면에서 짧은 쪽으로 보이던 범위를 그림의 짧은 쪽에 맞춘다.
    let framed = false;
    function frameTo(w, h, k) {
      const keep = { aspect: camera.aspect, fov: camera.fov };
      const most = terrain && terrain.halfX > terrain.halfZ * 1.2 ? 1.6 : 1.2;
      const half = Math.tan(T.MathUtils.degToRad(keep.fov / 2)) * Math.min(most, keep.aspect) / Math.min(1, w / h);
      framed = true;
      renderer.setPixelRatio(1);
      renderer.setSize(Math.round(w * k), Math.round(h * k), false);
      camera.aspect = w / h;
      camera.fov = T.MathUtils.radToDeg(2 * Math.atan(half));
      camera.updateProjectionMatrix();
      U.uPixel.value = h * k / (2 * half);
      return () => {
        framed = false;
        Object.assign(camera, keep);
        renderer.setPixelRatio(ratio);
        fit();
        renderer.render(scene, camera);
      };
    }

    // 지금 보는 각도 그대로 정해진 크기의 그림을 그려 돌려준다
    function capture(w, h) {
      const k = Math.min(1.5, renderer.capabilities.maxTextureSize / Math.max(w, h)), out = document.createElement('canvas');
      out.width = w; out.height = h;
      const restore = frameTo(w, h, k);
      try {
        renderer.render(scene, camera);
        const x = out.getContext('2d');
        x.imageSmoothingQuality = 'high';
        x.drawImage(renderer.domElement, 0, 0, w, h);
      } finally { restore(); }
      return out;
    }

    // 변신 과정을 처음부터 한 장면씩 그린다. 실제 시간과 상관없이 진행하므로 느린 기기에서도 영상이 끊기지 않는다.
    // look: { time, weather } 화면에서 보고 있는 것과 따로 정한다. time이 flow이면 낮에서 노을을 지나 밤이 된다.
    const SKY = [U.uRain, U.uSnow, U.uWet, U.uCover];
    function film(w, h, fps, { time, weather }) {
      const kept = { ...state }, air = SKY.map(u => u.value), at = camera.position.clone(), restore = frameTo(w, h, 1);
      const hourAt = clock => (time === 'flow' ? lerp(HOURS.day, HOURS.night, smooth(1, INTRO + 2.2, clock)) : HOURS[time]);
      Object.assign(state, { clock: 0, playing: true, idle: 0, goal: null, flow: false, hour: hourAt(0), weather });
      SKY.forEach((u, i) => { u.value = +(weather === (i % 2 ? 'snow' : 'rain')); });
      return {
        frames: Math.round((INTRO + 3) * fps),
        next() {
          // 다 자란 뒤에는 천천히 돌며 보여 준다
          if (state.clock > INTRO) state.idle = 10;
          state.spin = 1.43 * smooth(INTRO, INTRO + 1.2, state.clock);
          state.hour = hourAt(state.clock);
          step(1 / fps);
          return renderer.domElement;
        },
        // 다 자란 모습 한 장. 고른 시간과 날씨를 미리 보여 줄 때 쓴다.
        still() {
          introCamera(INTRO);
          Object.assign(state, { clock: INTRO, hour: time === 'flow' ? HOURS.sunset : HOURS[time] });
          step(0);
          return renderer.domElement;
        },
        end() {
          Object.assign(state, kept, { spin: 0 });
          SKY.forEach((u, i) => { u.value = air[i]; });
          camera.position.copy(at);
          camera.lookAt(controls.target);
          step(0);
          restore();
        },
      };
    }

    fit();
    const api = {
      setBoard, setMode, capture, film, get mode() { return mode; }, replay, setTime, setWeather, step, state, camera, controls, renderer,
      setPlaying(on) { state.playing = on; if (on) return; if (state.clock < INTRO) state.clock = INTRO; },
      setVisible(on) { visible = on; if (on) { stale = true; poke(); } },
      onRest: null,
      VIEW,
    };
    requestAnimationFrame(frame);
    return api;
  }

  window.HScene = { createScene, VIEW };
})();
