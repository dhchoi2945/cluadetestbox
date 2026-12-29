// 게임판 사진에서 칸마다 맨 위 토큰의 색을 읽는다. 모든 계산은 기기 안에서 한다.
(function (root, make) {
  const api = make();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HVision = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const LIN = Float64Array.from({ length: 256 }, (_, i) => {
    const v = i / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });

  // 토큰 색. 첫 값은 바탕, 둘째 값은 윗면에 인쇄된 연한 무늬.
  const PALETTE = {
    empty: [[242, 238, 231]],
    water: [[10, 117, 145], [110, 215, 225]],
    field: [[250, 190, 15], [255, 215, 95]],
    tree: [[125, 153, 27], [185, 215, 90]],
    rock: [[133, 126, 120], [140, 175, 195]],
    house: [[214, 30, 62], [225, 140, 110]],
    dirt: [[150, 72, 45]],
  };
  const CUBE = [[222, 120, 24], [190, 90, 25], [240, 165, 70]];
  const KINDS = Object.keys(PALETTE);

  // 밝기 차이는 그림자 때문에 생기기 쉬워 색조 차이보다 덜 중요하게 본다
  const L_WEIGHT = 0.6;
  function lab(r, g, b) {
    const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
    return [L_WEIGHT * (116 * y - 16), 500 * (x - y), 200 * (y - z)];
  }
  const labOf = c => lab(LIN[c[0]], LIN[c[1]], LIN[c[2]]);
  const PAL = KINDS.map(k => PALETTE[k].map(labOf));
  const CUBE_LAB = CUBE.map(labOf);
  const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

  // 네 점의 짝으로 평면 사이의 원근 변환을 구한다
  function homography(src, dst) {
    const m = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
    }
    for (let c = 0; c < 8; c++) {
      let p = c;
      for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
      [m[c], m[p]] = [m[p], m[c]];
      const d = m[c][c] || 1e-12;
      for (let r = 0; r < 8; r++) {
        if (r === c) continue;
        const f = m[r][c] / d;
        for (let k = c; k < 9; k++) m[r][k] -= f * m[c][k];
      }
    }
    return [...m.map((row, i) => row[8] / (row[i] || 1e-12)), 1];
  }
  function apply(H, x, y) {
    const w = H[6] * x + H[7] * y + H[8];
    return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
  }

  // 칸 가운데 원 안의 화소를 모아 비슷한 색끼리 묶는다
  const RADIUS = 0.54, STEPS = 11;
  function sampleCells(img, H, cells) {
    return cells.map(cell => {
      const px = [];
      let total = 0;
      for (let j = -STEPS; j <= STEPS; j++) for (let i = -STEPS; i <= STEPS; i++) {
        const dx = (i / STEPS) * RADIUS, dz = (j / STEPS) * RADIUS, r = Math.hypot(dx, dz);
        if (r > RADIUS) continue;
        total++;
        const [u, v] = apply(H, cell.x + dx, cell.z + dz);
        const x = Math.round(u), y = Math.round(v);
        if (!(x >= 0 && y >= 0 && x < img.width && y < img.height)) continue;
        // 어두운 사진의 잡음을 줄이려고 둘레 화소와 평균을 낸다
        const p = [0, 0, 0, r];
        let n = 0;
        for (let yy = Math.max(0, y - 1); yy <= Math.min(img.height - 1, y + 1); yy++) {
          for (let xx = Math.max(0, x - 1); xx <= Math.min(img.width - 1, x + 1); xx++) {
            const o = (yy * img.width + xx) * 4;
            for (let c = 0; c < 3; c++) p[c] += LIN[img.data[o + c]];
            n++;
          }
        }
        for (let c = 0; c < 3; c++) p[c] /= n;
        px.push(p);
      }
      return { px, seen: px.length / total, clusters: cluster(px, 5) };
    });
  }

  function cluster(px, k) {
    if (!px.length) return [];
    const pts = px.map(p => [Math.cbrt(p[0]), Math.cbrt(p[1]), Math.cbrt(p[2])]);
    const centers = [pts[0]];
    while (centers.length < k) {
      let far = pts[0], fd = -1;
      for (const p of pts) {
        const d = Math.min(...centers.map(c => dist2(p, c)));
        if (d > fd) { fd = d; far = p; }
      }
      centers.push(far);
    }
    let sums;
    for (let it = 0; it < 7; it++) {
      sums = centers.map(() => [0, 0, 0, 0, 0, 0, 0]);
      pts.forEach((p, n) => {
        let b = 0, bd = Infinity;
        centers.forEach((c, i) => { const d = dist2(p, c); if (d < bd) { bd = d; b = i; } });
        const s = sums[b];
        s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
        s[4] += px[n][0]; s[5] += px[n][1]; s[6] += px[n][2];
      });
      sums.forEach((s, i) => { if (s[3]) centers[i] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
    }
    return sums.filter(s => s[3]).map(s => ({ c: [s[4] / s[3], s[5] / s[3], s[6] / s[3]], w: s[3] / pts.length }));
  }

  const near = (d2, sigma) => Math.exp(-d2 / (2 * sigma * sigma));

  function scores(feature, gain) {
    const out = new Float64Array(KINDS.length);
    for (const { c, w } of feature.clusters) {
      const v = lab(c[0] * gain[0], c[1] * gain[1], c[2] * gain[2]);
      PAL.forEach((pal, k) => {
        let s = near(dist2(v, pal[0]), 15);
        // 무늬 색만 보이고 바탕이 없으면 그 토큰으로 보기 어려우므로 낮춰 센다
        if (pal[1]) s = Math.max(s, 0.7 * near(dist2(v, pal[1]), 12));
        out[k] += w * s;
      });
    }
    return out;
  }

  // 조명의 색과 밝기를 여러 값으로 바꿔 보며, 모든 칸이 실제 토큰 색과 가장 잘 맞는 조명을 고른다
  function findLight(features, fixed) {
    const cost = (r, e, b) => {
      const gain = [Math.exp(e + r), Math.exp(e), Math.exp(e + b)];
      let sum = 0;
      features.forEach((f, i) => {
        if (!f.clusters.length) return;
        const s = scores(f, gain);
        sum += fixed[i] ? 2 * s[KINDS.indexOf(fixed[i])] : Math.max(...s);
      });
      return sum - 0.9 * (r / 0.5) ** 2 - 0.9 * (b / 0.6) ** 2 - 0.5 * (e / 0.7) ** 2;
    };
    let best = [0, 0, 0], top = -Infinity;
    const search = (c, span, n) => {
      const from = [...c];
      for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (let k = -n; k <= n; k++) {
        const p = [from[0] + (i / n) * span[0], from[1] + (j / n) * span[1], from[2] + (k / n) * span[2]];
        const s = cost(...p);
        if (s > top) { top = s; best = p; }
      }
    };
    search([0, 0.2, 0.1], [0.6, 1.1, 0.8], 4);
    search(best, [0.12, 0.2, 0.16], 2);
    search(best, [0.05, 0.08, 0.06], 2);
    const [r, e, b] = best;
    return [Math.exp(e + r), Math.exp(e), Math.exp(e + b)];
  }

  // 큐브는 주황색 반투명이라 노란 토큰과 헷갈리기 쉽다. 정해진 색이 아니라 그 칸에서 실제로 보이는 토큰 색과 견준다.
  function hasCube(feature, gain, kind) {
    if (kind === 'empty') return false;
    const own = PAL[KINDS.indexOf(kind)][0];
    let token = own, best = -1;
    for (const { c, w } of feature.clusters) {
      const v = lab(c[0] * gain[0], c[1] * gain[1], c[2] * gain[2]);
      const s = w * near(dist2(v, own), 18);
      if (s > best) { best = s; token = v; }
    }
    let hit = 0, n = 0;
    for (const p of feature.px) {
      if (p[3] > 0.46) continue;
      n++;
      const v = lab(p[0] * gain[0], p[1] * gain[1], p[2] * gain[2]);
      const cube = Math.min(...CUBE_LAB.map(c => dist2(v, c))), diff = dist2(v, token);
      // 노란 토큰의 그늘진 옆면은 어두운 주황처럼 보인다. 밝으면서 확실히 붉은 쪽만 큐브로 센다.
      if (kind === 'field' && (p[0] * gain[0] < 0.5 || p[1] * gain[1] > 0.37 * p[0] * gain[0])) continue;
      if (cube < 24 * 24 && diff > 17 * 17 && cube < diff) hit++;
    }
    return n > 0 && hit / n > 0.12;
  }

  // fixed: 사용자가 직접 정한 칸 { 번호: 종류 }. 나머지 칸의 조명을 짐작하는 기준이 된다.
  function classify(features, fixed = {}) {
    const gain = findLight(features, fixed);
    return features.map((f, i) => {
      if (fixed[i]) return { k: fixed[i], conf: 1, cube: hasCube(f, gain, fixed[i]) };
      if (f.seen < 0.5) return { k: 'empty', conf: 0, cube: false };
      const s = scores(f, gain);
      const order = [...s.keys()].sort((a, b) => s[b] - s[a]);
      const [a, b] = [s[order[0]], s[order[1]]];
      const k = KINDS[order[0]];
      return { k, conf: Math.min(1, ((a - b) / (a + 1e-6)) * Math.min(1, a / 0.35)), cube: hasCube(f, gain, k) };
    });
  }

  // 사진의 판 영역을 위에서 내려다본 모양으로 편다
  function rectify(img, H, rect, w, h) {
    const out = new Uint8ClampedArray(w * h * 4), { data, width, height } = img;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [u, v] = apply(H, rect.x0 + ((x + 0.5) / w) * (rect.x1 - rect.x0), rect.z0 + ((y + 0.5) / h) * (rect.z1 - rect.z0));
      const o = (y * w + x) * 4;
      if (!(u >= 0 && v >= 0 && u < width - 1 && v < height - 1)) continue;
      const xi = u | 0, yi = v | 0, fx = u - xi, fy = v - yi, p = (yi * width + xi) * 4, q = p + width * 4;
      for (let c = 0; c < 3; c++) {
        out[o + c] = (data[p + c] * (1 - fx) + data[p + 4 + c] * fx) * (1 - fy) + (data[q + c] * (1 - fx) + data[q + 4 + c] * fx) * fy;
      }
      out[o + 3] = 255;
    }
    return out;
  }

  return { KINDS, homography, apply, sampleCells, classify, findLight, rectify };
});
