// 풍경에 쓰는 작은 모형들. 면마다 색을 입힌 저다각형 도형으로 만든다.
(function () {
  const T = THREE, { random } = HTerrain;
  T.ColorManagement.legacyMode = false;
  const col = h => new T.Color(h);

  // 여러 도형을 하나로 합친다. color는 색 하나 또는 [아래색, 위색, 아래높이, 위높이].
  function build(parts) {
    const P = [], N = [], C = [], c = new T.Color(), v = new T.Vector3(), nm = new T.Matrix3();
    for (const { g, at = [0, 0, 0], rot = [0, 0, 0], size = [1, 1, 1], color, up } of parts) {
      const m = new T.Matrix4().compose(
        new T.Vector3(...at), new T.Quaternion().setFromEuler(new T.Euler(...rot)), new T.Vector3(...size));
      const geo = g.index ? g.toNonIndexed() : g.clone();
      geo.applyMatrix4(m);
      geo.computeVertexNormals();
      nm.getNormalMatrix(m);
      const p = geo.attributes.position, n = geo.attributes.normal;
      const lo = col(Array.isArray(color) ? color[0] : color), hi = Array.isArray(color) ? col(color[1]) : lo;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        P.push(v.x, v.y, v.z);
        if (up) N.push(0, 1, 0); else N.push(n.getX(i), n.getY(i), n.getZ(i));
        const t = Array.isArray(color) ? T.MathUtils.smoothstep(v.y, color[2], color[3]) : 0;
        c.copy(lo).lerp(hi, t);
        C.push(c.r, c.g, c.b);
      }
    }
    const out = new T.BufferGeometry();
    out.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    out.setAttribute('normal', new T.Float32BufferAttribute(N, 3));
    out.setAttribute('color', new T.Float32BufferAttribute(C, 3));
    return out;
  }

  // 울퉁불퉁한 공. 같은 자리의 꼭짓점은 같은 만큼 움직여 틈이 생기지 않는다.
  function blob(r, detail, rough, seed) {
    const g = new T.IcosahedronGeometry(r, detail), p = g.attributes.position, seen = new Map(), rnd = random(seed);
    for (let i = 0; i < p.count; i++) {
      const key = [p.getX(i), p.getY(i), p.getZ(i)].map(v => v.toFixed(3)).join();
      if (!seen.has(key)) seen.set(key, 1 + (rnd() - 0.5) * rough);
      const s = seen.get(key);
      p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
    }
    return g;
  }
  const cyl = (a, b, h, n = 7) => new T.CylinderGeometry(a, b, h, n);
  const box = (x, y, z) => new T.BoxGeometry(x, y, z);

  const leafTree = () => build([
    { g: cyl(0.03, 0.055, 0.5), at: [0, 0.24, 0], color: '#7d5438' },
    ...[[0, 0.6, 0, 0.25], [0.17, 0.52, 0.07, 0.18], [-0.16, 0.55, -0.06, 0.19], [0.03, 0.8, -0.03, 0.18], [-0.03, 0.5, 0.16, 0.16]]
      .map(([x, y, z, r], i) => ({ g: blob(r, 1, 0.22, 31 + i), at: [x, y, z], color: ['#4d7a2b', '#b6cb56', 0.34, 0.98] })),
  ]);
  // 멀리 있는 나무는 면을 크게 줄인다
  const farLeaf = () => build([
    { g: cyl(0.03, 0.055, 0.5, 4), at: [0, 0.24, 0], color: '#7d5438' },
    ...[[0, 0.62, 0, 0.29], [0.16, 0.54, 0.05, 0.2], [-0.15, 0.56, -0.04, 0.21]]
      .map(([x, y, z, r], i) => ({ g: blob(r, 0, 0.2, 41 + i), at: [x, y, z], rot: [i, i * 2, 0], color: ['#4d7a2b', '#b6cb56', 0.34, 0.95] })),
  ]);
  const farPine = () => build([[0.4, 0.27, 0.5], [0.68, 0.19, 0.45], [0.9, 0.11, 0.3]]
    .map(([y, r, h], i) => ({ g: new T.ConeGeometry(r, h, 6, 1, true), at: [0, y, 0], rot: [0, i * 0.5, 0], color: ['#2c5a41', '#7fa863', 0.18 + i * 0.16, 0.6 + i * 0.15] })));
  const pine = () => build([
    { g: cyl(0.03, 0.05, 0.3), at: [0, 0.13, 0], color: '#6b4630' },
    ...[[0.32, 0.27, 0.36], [0.5, 0.215, 0.33], [0.68, 0.16, 0.3], [0.85, 0.1, 0.27]]
      .map(([y, r, h], i) => ({ g: new T.ConeGeometry(r, h, 8), at: [0, y, 0], rot: [0.04 * (i % 2 ? 1 : -1), i * 0.5, 0], color: ['#2c5a41', '#7fa863', 0.18 + i * 0.16, 0.55 + i * 0.15] })),
  ]);
  const bush = () => build([
    ...[[0, 0.13, 0, 0.17], [0.15, 0.1, 0.05, 0.13], [-0.14, 0.1, 0.04, 0.14], [0.02, 0.1, -0.14, 0.13]]
      .map(([x, y, z, r], i) => ({ g: blob(r, 1, 0.25, 51 + i), at: [x, y, z], size: [1, 0.85, 1], color: ['#54802e', '#a6c24d', 0, 0.28] })),
    ...[[0.06, 0.27, 0.06], [-0.1, 0.22, 0.1], [0.19, 0.19, 0.09], [-0.17, 0.2, -0.02], [0.05, 0.2, 0.15], [-0.02, 0.27, -0.08]]
      .map(p => ({ g: blob(0.022, 0, 0, 1), at: p, color: '#f7d9dc' })),
  ]);
  const boulder = () => build([
    { g: blob(0.16, 1, 0.35, 71), at: [0, 0.06, 0], size: [1.15, 0.8, 1], color: ['#7b7672', '#bcb4a9', -0.05, 0.2] },
    { g: blob(0.09, 1, 0.35, 72), at: [0.17, 0.03, 0.07], size: [1, 0.8, 1.1], color: ['#75716e', '#aea69c', -0.03, 0.12] },
  ]);
  const stump = () => build([
    { g: cyl(0.1, 0.13, 0.16, 9), at: [0, 0.07, 0], color: '#80543a' },
    { g: cyl(0.085, 0.085, 0.01, 9), at: [0, 0.155, 0], color: '#dcb584' },
    { g: cyl(0.04, 0.04, 0.012, 9), at: [0, 0.158, 0], color: '#c39461' },
    ...[0.4, 2.3, 4.4].map(a => ({ g: cyl(0.018, 0.035, 0.12, 5), at: [Math.cos(a) * 0.14, 0.02, Math.sin(a) * 0.14], rot: [Math.sin(a) * 1.1, 0, -Math.cos(a) * -1.1], color: '#74492f' })),
  ]);
  const log = () => build([
    { g: cyl(0.06, 0.065, 0.46, 8), at: [0, 0.06, 0], rot: [0, 0, Math.PI / 2], color: '#7c5137' },
    { g: cyl(0.05, 0.05, 0.012, 8), at: [0.232, 0.06, 0], rot: [0, 0, Math.PI / 2], color: '#dcb584' },
    { g: cyl(0.054, 0.054, 0.012, 8), at: [-0.232, 0.06, 0], rot: [0, 0, Math.PI / 2], color: '#dcb584' },
    { g: cyl(0.014, 0.018, 0.1, 5), at: [0.06, 0.14, 0.01], rot: [0.3, 0, -0.3], color: '#74492f' },
  ]);
  const mushroom = () => build([
    { g: cyl(0.012, 0.016, 0.06, 6), at: [0, 0.03, 0], color: '#f3ead9' },
    { g: new T.SphereGeometry(0.036, 8, 4, 0, 6.3, 0, 1.57), at: [0, 0.052, 0], color: '#cf4a34' },
  ]);

  // 바람에 흔들리는 얇은 풀잎. 땅과 같은 밝기로 보이도록 법선을 위로 둔다.
  function blade(h, w, lean, turn) {
    const g = new T.BufferGeometry(), c = Math.cos(turn), s = Math.sin(turn);
    g.setAttribute('position', new T.Float32BufferAttribute(
      [-w * c, 0, -w * s, w * c, 0, w * s, lean * s, h, -lean * c], 3));
    return g;
  }
  const tuft = () => build([[0.15, 0.3], [0.12, 1.7], [0.17, 2.8], [0.11, 4.2]].map(([h, a], i) => (
    { g: blade(h, 0.013, 0.05, a), at: [Math.cos(a) * 0.02, 0, Math.sin(a) * 0.02], color: ['#8fae4b', '#d8e08a', 0, 0.17], up: true })));
  const wheat = () => build([
    { g: blade(0.25, 0.008, 0.02, 0.2), color: ['#b98a2b', '#edc654', 0, 0.22], up: true },
    { g: blade(0.2, 0.012, 0.07, 2.2), color: ['#b0862c', '#e2b843', 0, 0.2], up: true },
    { g: new T.ConeGeometry(0.02, 0.11, 4, 1, true), at: [0.006, 0.27, -0.012], rot: [0.14, 0.5, 0], color: ['#e5ab2d', '#ffe08a', 0.2, 0.32], up: true },
  ]);
  const flower = () => build([
    { g: blade(0.11, 0.005, 0.01, 0.4), color: '#7f9f42', up: true },
    { g: new T.CircleGeometry(0.026, 6), at: [0, 0.115, 0], rot: [-1.25, 0, 0], color: '#ffffff', up: true },
    { g: new T.CircleGeometry(0.01, 5), at: [0, 0.119, 0.002], rot: [-1.25, 0, 0], color: '#f6c93c', up: true },
  ]);
  const reed = () => build([
    ...[[0.34, 0.2], [0.27, 1.9], [0.3, 3.4]].map(([h, a]) => ({ g: blade(h, 0.011, 0.06, a), at: [Math.cos(a) * 0.03, 0, Math.sin(a) * 0.03], color: ['#5f8a3e', '#b3c768', 0, 0.3], up: true })),
    { g: cyl(0.004, 0.004, 0.3, 4), at: [0, 0.15, 0], color: '#8a9a4d', up: true },
    { g: cyl(0.014, 0.014, 0.07, 6), at: [0, 0.31, 0], color: '#7a4a2c' },
  ]);
  const lily = () => build([
    { g: new T.CircleGeometry(0.085, 10, 0.3, 5.7), rot: [-Math.PI / 2, 0, 0], color: '#6fa04a', up: true },
    { g: new T.CircleGeometry(0.055, 10, 2, 5.7), at: [0.13, 0.001, 0.05], rot: [-Math.PI / 2, 0, 0], color: '#83b257', up: true },
    { g: new T.ConeGeometry(0.03, 0.04, 6), at: [0.02, 0.02, 0.01], rot: [Math.PI, 0, 0], color: ['#f8c6d0', '#fff3f4', 0, 0.04] },
  ]);
  const cloud = () => build([[0, 0, 0, 1], [0.95, -0.12, 0.1, 0.72], [-0.95, -0.15, -0.1, 0.7], [0.4, 0.38, -0.15, 0.7], [-0.42, 0.3, 0.2, 0.66], [1.6, -0.28, 0, 0.42], [-1.55, -0.3, 0.05, 0.4]]
    .map(([x, y, z, r], i) => ({ g: blob(r, 2, 0.1, 90 + i), at: [x, y, z], size: [1, 0.72, 0.85], color: ['#d9dfe8', '#ffffff', -0.6, 0.35] })));

  // 지붕은 빨간 토큰과 같은 색
  function house(tall) {
    const w = 0.5, d = 0.38, h = tall ? 0.46 : 0.27, wall = '#f6ead3', beam = '#7b5138', roof = ['#a81f36', '#de3a50', h, h + 0.3];
    const gable = new T.Shape([new T.Vector2(-d / 2, 0), new T.Vector2(d / 2, 0), new T.Vector2(0, 0.24)]);
    const parts = [
      { g: box(w + 0.05, 0.12, d + 0.05), at: [0, 0, 0], color: '#a39a8f' },
      { g: box(w, h, d), at: [0, h / 2 + 0.03, 0], color: ['#e6d3b4', wall, 0, h] },
      { g: new T.ExtrudeGeometry(gable, { depth: w, bevelEnabled: false }), at: [-w / 2, h + 0.03, 0], rot: [0, Math.PI / 2, 0], color: wall },
      { g: box(w + 0.14, 0.035, 0.36), at: [0, h + 0.14, 0.125], rot: [0.9, 0, 0], color: roof },
      { g: box(w + 0.14, 0.035, 0.36), at: [0, h + 0.14, -0.125], rot: [-0.9, 0, 0], color: roof },
      { g: box(0.08, 0.26, 0.08), at: [0.15, h + 0.28, -0.07], color: ['#8d6a58', '#b08a74', h, h + 0.4] },
      { g: box(0.1, 0.03, 0.1), at: [0.15, h + 0.41, -0.07], color: '#6f5346' },
      { g: box(0.11, 0.19, 0.02), at: [-0.08, 0.14, d / 2 + 0.005], color: '#8a4b2b' },
      { g: box(0.17, 0.03, 0.09), at: [-0.08, 0.05, d / 2 + 0.05], color: '#b5aca0' },
      ...[-1, 1].map(s => ({ g: box(0.03, h, 0.03), at: [s * w / 2, h / 2 + 0.03, d / 2], color: beam })),
      ...(tall ? [{ g: box(w + 0.02, 0.03, d + 0.02), at: [0, 0.27, 0], color: beam }] : []),
      ...[0, 1, 2, 3, 4].map(i => ({ g: box(0.025, 0.12, 0.025), at: [0.12 + i * 0.09, 0.06, 0.36 - i * 0.012], color: '#d9c3a0' })),
      { g: box(0.42, 0.02, 0.015), at: [0.3, 0.085, 0.34], rot: [0, 0.13, 0], color: '#d9c3a0' },
    ];
    const panes = [[0.12, 0.18, d / 2 + 0.008, 0], [w / 2 + 0.008, 0.18, 0, 1], [-w / 2 - 0.008, 0.18, 0, 1]];
    if (tall) panes.push([-0.12, 0.38, d / 2 + 0.008, 0], [0.12, 0.38, d / 2 + 0.008, 0], [w / 2 + 0.008, 0.38, 0, 1]);
    const windows = build(panes.map(([x, y, z, side]) => ({ g: box(side ? 0.012 : 0.09, 0.09, side ? 0.09 : 0.012), at: [x, y, z], color: '#ffffff' })));
    return { walls: build(parts), windows, top: h + 0.45, chimney: [0.15, h + 0.44, -0.07] };
  }

  // ---- 동물 ----
  const ball = (r, size, at, color, rot) => ({ g: new T.IcosahedronGeometry(r, 2), size, at, color, rot });
  const eyes = (x, y, z, r = 0.009) => [-1, 1].map(s => ({ g: new T.IcosahedronGeometry(r, 1), at: [x, y, s * z], color: '#1d1714' }));

  // 앞은 +x 방향. legs는 [x, z] 자리.
  function creature(material, { body, head, neck = [0, 0, 0], legs = [], leg, tail, wings }) {
    const root = new T.Group(), inner = new T.Group();
    root.add(inner);
    const add = (parts, parent = inner) => {
      const m = new T.Mesh(build(parts), material);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    add(body);
    const joint = new T.Group();
    joint.position.set(...neck);
    inner.add(joint);
    if (head) add(head, joint);
    const feet = legs.map(([x, z]) => {
      const m = add([{ g: cyl(leg.r, leg.r * 0.7, leg.h, 6), at: [0, -leg.h / 2, 0], color: leg.color }]);
      m.position.set(x, leg.y, z);
      return m;
    });
    const flaps = (wings || []).map(({ parts, at }) => {
      const m = add(parts);
      m.position.set(...at);
      return m;
    });
    const t = tail ? add(tail.parts) : null;
    if (t) t.position.set(...tail.at);
    return { root, inner, head: joint, feet, flaps, tail: t };
  }
  const square = (x, z) => [[x, z], [x, -z], [-x, z], [-x, -z]];

  const ANIMAL = {
    deer: m => creature(m, {
      body: [ball(0.1, [1.6, 0.85, 0.75], [0, 0.29, 0], ['#e8cfa6', '#b87843', 0.2, 0.31]), ball(0.06, [0.9, 1.7, 0.8], [0.15, 0.37, 0], '#b87843', [0, 0, -0.5])],
      neck: [0.19, 0.44, 0],
      head: [ball(0.05, [1.35, 0.85, 0.8], [0.03, 0.02, 0], '#b87843'), ball(0.022, [1, 0.9, 1], [0.095, 0.005, 0], '#3b2a20'), ...eyes(0.05, 0.035, 0.036),
        ...[-1, 1].flatMap(s => [
          { g: new T.ConeGeometry(0.018, 0.06, 5), at: [-0.02, 0.05, s * 0.05], rot: [s * 1.1, 0, 0.3], color: '#a5683a' },
          { g: cyl(0.006, 0.009, 0.15, 5), at: [-0.02, 0.12, s * 0.035], rot: [s * 0.35, 0, 0.25], color: '#7c5c3e' },
          { g: cyl(0.004, 0.006, 0.08, 5), at: [0.0, 0.15, s * 0.05], rot: [s * 0.3, 0, -0.8], color: '#7c5c3e' },
          { g: cyl(0.004, 0.006, 0.07, 5), at: [-0.045, 0.19, s * 0.075], rot: [s * 1.1, 0, 0.4], color: '#7c5c3e' }])],
      legs: square(0.1, 0.04), leg: { r: 0.016, h: 0.24, y: 0.25, color: ['#6d4528', '#b87843', -0.2, -0.05] },
      tail: { at: [-0.16, 0.32, 0], parts: [ball(0.025, [0.9, 1.3, 0.8], [0, 0, 0], '#fff6e8')] },
    }),
    fox: m => creature(m, {
      body: [ball(0.075, [1.65, 0.85, 0.8], [0, 0.15, 0], ['#f7e4cf', '#e0752c', 0.09, 0.15])],
      neck: [0.12, 0.19, 0],
      head: [ball(0.05, [1, 0.85, 0.95], [0.02, 0.015, 0], '#e0752c'), { g: new T.ConeGeometry(0.025, 0.07, 6), at: [0.075, 0, 0], rot: [0, 0, -1.57], color: '#fbeedd' }, ball(0.009, [1, 1, 1], [0.112, 0.002, 0], '#211713'), ...eyes(0.056, 0.027, 0.028),
        ...[-1, 1].map(s => ({ g: new T.ConeGeometry(0.02, 0.055, 4), at: [0.0, 0.068, s * 0.03], rot: [s * 0.2, 0, 0], color: ['#e0752c', '#3a2019', 0.06, 0.095] }))],
      legs: square(0.08, 0.035), leg: { r: 0.014, h: 0.12, y: 0.12, color: ['#3a2019', '#e0752c', -0.09, -0.04] },
      tail: { at: [-0.12, 0.17, 0], parts: [ball(0.045, [2, 0.85, 0.85], [-0.08, 0.02, 0], '#e0752c', [0, 0, -0.35]), ball(0.03, [1.3, 0.9, 0.9], [-0.155, 0.05, 0], '#fff3e4')] },
    }),
    rabbit: m => creature(m, {
      body: [ball(0.07, [1.25, 0.95, 0.85], [0, 0.075, 0], ['#f5ece0', '#c9ad8d', 0.02, 0.1])],
      neck: [0.075, 0.12, 0],
      head: [ball(0.045, [1.05, 0.95, 0.9], [0.01, 0.01, 0], '#c9ad8d'), ball(0.007, [1, 1, 1], [0.057, 0.012, 0], '#d98a86'), ...eyes(0.035, 0.022, 0.032),
        ...[-1, 1].map(s => ball(0.018, [0.6, 2.9, 0.9], [-0.015, 0.085, s * 0.02], '#d3b89a', [s * 0.12, 0, 0.2]))],
      legs: [[-0.04, 0.045], [-0.04, -0.045], [0.06, 0.025], [0.06, -0.025]], leg: { r: 0.016, h: 0.04, y: 0.04, color: '#bfa283' },
      tail: { at: [-0.09, 0.08, 0], parts: [ball(0.024, [1, 1, 1], [0, 0, 0], '#ffffff')] },
    }),
    bear: m => creature(m, {
      body: [ball(0.13, [1.5, 1, 0.95], [0, 0.22, 0], ['#5a3a28', '#86593b', 0.1, 0.32])],
      neck: [0.18, 0.27, 0],
      head: [ball(0.078, [1, 0.95, 1], [0.03, 0.01, 0], '#7d5337'), ball(0.036, [1.1, 0.8, 1], [0.1, -0.01, 0], '#c79b6d'), ball(0.012, [1, 1, 1], [0.138, 0.002, 0], '#1d1714'), ...eyes(0.085, 0.035, 0.036, 0.01),
        ...[-1, 1].map(s => ball(0.026, [0.7, 1, 1], [0.01, 0.075, s * 0.05], '#6a4530'))],
      legs: square(0.115, 0.07), leg: { r: 0.038, h: 0.14, y: 0.14, color: '#5f3e2a' },
      tail: { at: [-0.19, 0.25, 0], parts: [ball(0.028, [1, 1, 1], [0, 0, 0], '#6a4530')] },
    }),
    goat: m => creature(m, {
      body: [ball(0.1, [1.45, 0.95, 0.8], [0, 0.23, 0], ['#d6cab8', '#fbf6ec', 0.14, 0.28])],
      neck: [0.13, 0.33, 0],
      head: [ball(0.047, [1.3, 0.9, 0.85], [0.03, 0, 0], '#fbf6ec'), { g: new T.ConeGeometry(0.014, 0.06, 5), at: [0.06, -0.055, 0], rot: [Math.PI, 0, 0], color: '#e6dccb' }, ball(0.014, [1, 0.8, 1], [0.088, -0.003, 0], '#8a7468'), ...eyes(0.05, 0.016, 0.036),
        ...[-1, 1].flatMap(s => [
          { g: cyl(0.008, 0.014, 0.09, 6), at: [-0.01, 0.075, s * 0.024], rot: [0, 0, 0.35], color: '#7a6652' },
          { g: cyl(0.003, 0.008, 0.075, 6), at: [-0.05, 0.135, s * 0.026], rot: [0, 0, 1.0], color: '#8d7860' }])],
      legs: square(0.09, 0.045), leg: { r: 0.018, h: 0.17, y: 0.17, color: ['#6b5a4c', '#efe6d8', -0.15, -0.1] },
      tail: { at: [-0.145, 0.27, 0], parts: [ball(0.022, [1, 1.2, 0.8], [0, 0, 0], '#ffffff')] },
    }),
    duck: m => creature(m, {
      body: [ball(0.075, [1.5, 0.8, 0.95], [0, 0.03, 0], ['#8d6a4c', '#efe6d6', 0.0, 0.07]), { g: new T.ConeGeometry(0.035, 0.08, 5), at: [-0.12, 0.065, 0], rot: [0, 0, 1.1], color: '#efe6d6' }],
      neck: [0.075, 0.09, 0],
      head: [ball(0.024, [1, 1.6, 1], [0, 0.01, 0], '#ffffff'), ball(0.04, [1.05, 1, 0.95], [0.01, 0.055, 0], '#2f7d5a'), { g: box(0.045, 0.012, 0.03), at: [0.06, 0.048, 0], color: '#f3ab2a' }, ...eyes(0.025, 0.065, 0.034, 0.007)],
    }),
    fish: m => creature(m, {
      body: [ball(0.06, [1.7, 0.85, 0.55], [0, 0, 0], ['#ffe3bd', '#ef6a2e', -0.04, 0.02]), ...eyes(0.075, 0.012, 0.024, 0.007), { g: new T.ConeGeometry(0.03, 0.05, 4), at: [0, 0.055, 0], rot: [0, 0, 0.4], size: [1.2, 1, 0.25], color: '#f58b4a' }],
      tail: { at: [-0.095, 0, 0], parts: [{ g: new T.ConeGeometry(0.05, 0.08, 4), at: [-0.025, 0, 0], rot: [0, 0, -1.57], size: [1, 1, 0.25], color: '#f58b4a' }] },
    }),
    bird: m => creature(m, {
      body: [ball(0.05, [1.7, 0.8, 0.8], [0, 0, 0], ['#ffffff', '#3d86b8', -0.02, 0.03]), { g: new T.ConeGeometry(0.035, 0.1, 4), at: [-0.105, 0.005, 0], rot: [0, 0, 1.5], size: [1, 1, 0.9], color: '#2f6f9c' }],
      neck: [0.08, 0.02, 0],
      head: [ball(0.032, [1.05, 0.95, 0.9], [0.005, 0.01, 0], '#3d86b8'), { g: new T.ConeGeometry(0.01, 0.04, 5), at: [0.048, 0.006, 0], rot: [0, 0, -1.57], color: '#f3ab2a' }, ...eyes(0.02, 0.018, 0.024, 0.006)],
      wings: [-1, 1].map(s => ({ at: [0.01, 0.02, s * 0.03], parts: [{ g: wing(s), color: '#57a0cf' }] })),
    }),
  };
  function wing(s) {
    const g = new T.BufferGeometry(), a = [0.05, 0, 0], b = [-0.05, 0, 0], c = [0.02, 0.012, s * 0.12], d = [-0.07, 0, s * 0.21];
    g.setAttribute('position', new T.Float32BufferAttribute([...a, ...b, ...c, ...c, ...b, ...d], 3));
    return g;
  }

  window.HModels = { build, leafTree, pine, farLeaf, farPine, bush, boulder, stump, log, mushroom, tuft, wheat, flower, reed, lily, cloud, house, ANIMAL };
})();
