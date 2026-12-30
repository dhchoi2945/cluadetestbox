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
    house: [[214, 30, 62], [225, 140, 110], [200, 72, 94]],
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
        // 셋째 값은 실제 사진에서 렌즈의 뿌연 빛이 섞여 보이는 바탕색
        if (pal[2]) s = Math.max(s, near(dist2(v, pal[2]), 15));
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

  // ---- 비스듬한 사진 읽기 ----
  // 토큰은 두께가 있어 비스듬히 찍으면 윗면이 칸 가운데에서 밀려나고 옆면이 드러난다.
  // 원근에서 카메라의 자세를 되찾아, 쌓인 높이마다 윗면과 옆면이 놓일 자리를 견준다.
  const DISC = 0.71, THICK = 0.48; // 토큰의 반지름과 두께(육각형 한 변이 1)
  const LIMIT = { empty: 0, water: 1, field: 1, tree: 3, rock: 3, house: 2, dirt: 2 };

  // 판 위 (x, z)에서 높이 y인 점이 사진의 어디에 찍히는지 알려 주는 함수
  function poseOf(H, w, h) {
    const cx = w / 2, cy = h / 2, side = Math.max(w, h);
    const col = j => [H[j] - cx * H[6 + j], H[3 + j] - cy * H[6 + j], H[6 + j]];
    const a = col(0), b = col(1), t = col(2);
    // 두 축이 직각이고 길이가 같아지는 초점거리를 찾되, 휴대폰 카메라의 보통 값에서 크게 벗어나지 않게 한다
    let f = side * 0.85, low = Infinity;
    for (let k = 0.55; k < 2.6; k *= 1.03) {
      const g = k * side, dot = (a[0] * b[0] + a[1] * b[1]) / g / g + a[2] * b[2];
      const na = (a[0] ** 2 + a[1] ** 2) / g / g + a[2] ** 2, nb = (b[0] ** 2 + b[1] ** 2) / g / g + b[2] ** 2;
      const cost = (dot * dot / (na * nb)) * 4 + Math.log(na / nb) ** 2 + 0.004 * Math.log(k / 0.85) ** 2;
      if (cost < low) { low = cost; f = g; }
    }
    const A = [a[0] / f, a[1] / f, a[2]], C = [b[0] / f, b[1] / f, b[2]];
    const size = Math.sqrt(Math.hypot(...A) * Math.hypot(...C));
    let n = [A[1] * C[2] - A[2] * C[1], A[2] * C[0] - A[0] * C[2], A[0] * C[1] - A[1] * C[0]].map(v => v / size);
    // 위로 갈수록 카메라에 가까워진다
    if (n[2] * Math.sign(t[2] || 1) > 0) n = n.map(v => -v);
    const N = [n[0] * f + cx * n[2], n[1] * f + cy * n[2], n[2]];
    return (x, y, z) => {
      const d = H[6] * x + H[7] * z + H[8] + N[2] * y;
      return [(H[0] * x + H[1] * z + H[2] + N[0] * y) / d, (H[3] * x + H[4] * z + H[5] + N[1] * y) / d];
    };
  }

  const SHADES = [0.75, 0.45, 0.24, 0.12];
  // 토큰마다 그늘진 옆면으로 보일 수 있는 색
  const SIDES = Object.fromEntries(KINDS.map(k => [k, PALETTE[k].filter((_, i) => i !== 1).flatMap(c => SHADES.map(s => lab(LIN[c[0]] * s, LIN[c[1]] * s, LIN[c[2]] * s)))]));

  // 판이 찍힌 부분을 작게 줄여 화소마다 색을 재어 둔다
  function shrink(img, pose, cells) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of cells) for (const [dx, dz] of [[-1.3, 0], [1.3, 0], [0, -1.3], [0, 1.3]]) for (const y of [0, 3 * THICK]) {
      const [u, v] = pose(c.x + dx, y, c.z + dz);
      x0 = Math.min(x0, u); y0 = Math.min(y0, v); x1 = Math.max(x1, u); y1 = Math.max(y1, v);
    }
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(img.width, Math.ceil(x1)); y1 = Math.min(img.height, Math.ceil(y1));
    const step = Math.max(1, Math.max(x1 - x0, y1 - y0) / 330), w = Math.max(1, Math.floor((x1 - x0) / step)), h = Math.max(1, Math.floor((y1 - y0) / step));
    const rgb = new Float32Array(w * h * 3), r = Math.ceil(step);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = x0 + Math.floor(x * step), py = y0 + Math.floor(y * step);
      let n = 0;
      const s = [0, 0, 0];
      for (let j = 0; j < r; j++) for (let i = 0; i < r; i++) {
        if (px + i >= img.width || py + j >= img.height) continue;
        const o = ((py + j) * img.width + px + i) * 4;
        for (let c = 0; c < 3; c++) s[c] += LIN[img.data[o + c]];
        n++;
      }
      for (let c = 0; c < 3; c++) rgb[(y * w + x) * 3 + c] = s[c] / n;
    }
    return { w, h, rgb, at: (u, v) => { const x = Math.floor((u - x0) / step), y = Math.floor((v - y0) / step); return x >= 0 && y >= 0 && x < w && y < h ? y * w + x : -1; } };
  }

  const DOTS = [];
  for (const [r, n] of [[0, 1], [0.24, 6], [0.46, 10], [0.66, 14]]) for (let i = 0; i < n; i++) DOTS.push([r * Math.cos(i / n * 6.2832 + r), r * Math.sin(i / n * 6.2832 + r)]);

  // fixed: 사용자가 직접 정한 칸 { 번호: 종류 }. 나머지 칸의 조명을 짐작하는 기준이 된다.
  // h는 옆면이 보이지 않아 높이를 알 수 없으면 null이다.
  // 모서리 점은 조금 어긋나거나 토큰 윗면에 찍히기 쉽다. 찾은 토큰들이 칸 가운데에 모이도록 판의 자리를 고쳐 가며 다시 읽는다.
  // 한 번 고친 자리(at)를 다시 넘기면 그대로 쓴다.
  function readBoard(img, H, cells, fixed = {}, at = null) {
    if (at) return { cells: scan(img, at, cells, fixed, true).out, at };
    at = H;
    for (let it = 0; it < 3; it++) {
      const A = settle(scan(img, at, cells, fixed, false).spots);
      if (!A) break;
      at = compose(at, A);
      if (Math.max(...cells.map(c => Math.hypot(A[0] + A[1] * c.x + A[2] * c.z, A[3] + A[4] * c.x + A[5] * c.z))) < 0.03) break;
    }
    return { cells: scan(img, at, cells, fixed, true).out, at };
  }

  // 판 위의 점 p를 p + A(p)로 옮긴 뒤 H를 적용한다
  const compose = (H, [tx, a, b, tz, c, d]) => {
    const M = [1 + a, b, tx, c, 1 + d, tz, 0, 0, 1], out = [];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out.push(H[i * 3] * M[j] + H[i * 3 + 1] * M[3 + j] + H[i * 3 + 2] * M[6 + j]);
    return out.map(v => v / out[8]);
  };

  // 토큰이 칸에서 벗어난 정도를 평행이동과 약한 기울기로 맞춘다. 쌓을 수 있는 토큰은 지금 맞춤에 가장 가까운 높이를 쓴다.
  function settle(spots) {
    if (spots.length < 5) return null;
    let A = [0, 0, 0, 0, 0, 0];
    const single = spots.filter(s => s.at.length === 1), mid = a => a.sort((p, q) => p - q)[a.length >> 1];
    if (single.length > 3) { A[0] = mid(single.map(s => s.at[0][0])); A[3] = mid(single.map(s => s.at[0][1])); }
    for (let it = 0; it < 8; it++) {
      const rows = spots.map(s => {
        const px = A[0] + A[1] * s.x + A[2] * s.z, pz = A[3] + A[4] * s.x + A[5] * s.z;
        let best = null, low = Infinity;
        for (const p of s.at) { const d = Math.hypot(p[0] - px, p[1] - pz); if (d < low) { low = d; best = p; } }
        return { s, p: best, w: (s.at.length === 1 ? 1 : 0.5) / (1 + (low / 0.15) ** 2) };
      });
      for (const [o, c] of [[0, 0], [3, 1]]) {
        const M = [[0.3, 0, 0, 0], [0, 25, 0, 0], [0, 0, 25, 0]];
        for (const { s, p, w } of rows) {
          const v = [1, s.x, s.z];
          for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) M[i][j] += w * v[i] * v[j]; M[i][3] += w * v[i] * p[c]; }
        }
        for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) if (k !== i) { const f = M[k][i] / M[i][i]; for (let j = i; j < 4; j++) M[k][j] -= f * M[i][j]; }
        for (let i = 0; i < 3; i++) A[o + i] = M[i][3] / M[i][i];
      }
    }
    return A;
  }

  function scan(img, H, cells, fixed, full) {
    const pose = poseOf(H, img.width, img.height), feats = sampleCells(img, H, cells), gain = findLight(feats, fixed);
    const small = shrink(img, pose, cells), count = small.w * small.h;
    const Lab = new Array(count), top = KINDS.map(() => new Float32Array(count)), side = KINDS.map(() => new Float32Array(count));
    for (let i = 0; i < count; i++) {
      const r = small.rgb[i * 3] * gain[0], g = small.rgb[i * 3 + 1] * gain[1], b = small.rgb[i * 3 + 2] * gain[2], v = Lab[i] = lab(r, g, b);
      PAL.forEach((pal, k) => {
        let s = near(dist2(v, pal[0]), 15);
        if (pal[1]) s = Math.max(s, 0.7 * near(dist2(v, pal[1]), 12));
        if (pal[2]) s = Math.max(s, near(dist2(v, pal[2]), 15));
        top[k][i] = s;
        let d = Infinity;
        for (const q of SIDES[KINDS[k]]) d = Math.min(d, dist2(v, q));
        side[k][i] = near(d, 9);
      });
    }

    // 높이가 y인 원판이 (x, z)에 있을 때 종류마다 얼마나 맞는지
    const disc = (x, y, z, out) => {
      out.fill(0);
      let n = 0;
      for (const [dx, dz] of DOTS) {
        const i = small.at(...pose(x + dx, y, z + dz));
        if (i < 0) continue;
        n++;
        for (let k = 0; k < KINDS.length; k++) out[k] += top[k][i];
      }
      for (let k = 0; k < KINDS.length; k++) out[k] /= DOTS.length;
      return n / DOTS.length;
    };
    const EMPTY = KINDS.indexOf('empty'), tmp = new Float64Array(KINDS.length);
    const wide = full ? 0.4 : 0.6;
    const found = cells.map((cell, ci) => {
      const best = KINDS.map(() => ({ s: 0, x: 0, z: 0, y: 0 }));
      let seen = 0;
      for (let n = 0; n <= 3; n++) for (let dx = -wide; dx <= wide + 0.01; dx += 0.1) for (let dz = -wide; dz <= wide + 0.01; dz += 0.1) {
        const off = Math.hypot(dx, dz);
        if (off > wide + 0.1 || (n === 0 && off > 0.1)) continue;
        seen = Math.max(seen, disc(cell.x + dx, n * THICK, cell.z + dz, tmp));
        for (let k = 0; k < KINDS.length; k++) {
          if (n > LIMIT[KINDS[k]] || (n === 0) !== (k === EMPTY)) continue;
          // 회색은 그늘진 판이나 옆면과 비슷해 조금 낮춰 본다
          const s = tmp[k] * (KINDS[k] === 'rock' ? 0.8 : 1) * (1 - 0.9 * off * off);
          if (s > best[k].s) best[k] = { s, x: cell.x + dx, z: cell.z + dz, y: n * THICK };
        }
      }
      const order = [...best.keys()].sort((p, q) => best[q].s - best[p].s), a = best[order[0]].s, b = best[order[1]].s;
      const k = fixed[ci] ? KINDS.indexOf(fixed[ci]) : seen < 0.5 ? EMPTY : order[0];
      // 윗면의 자리를 더 곱게 맞춘다. 원판 안은 그 색이고 바로 바깥은 아니어야 한다.
      if (k !== EMPTY && best[k].s) {
        const c = best[k], from = [c.x, c.z];
        let top1 = -Infinity;
        for (let dx = -0.12; dx <= 0.121; dx += 0.03) for (let dz = -0.12; dz <= 0.121; dz += 0.03) {
          const x = from[0] + dx, z = from[1] + dz;
          let inn = 0, out = 0;
          for (let a = 0; a < 24; a++) {
            const cs = Math.cos(a * 0.2618), sn = Math.sin(a * 0.2618);
            for (const [r, w] of [[0.9, 1], [0.7, 0.6]]) { const i = small.at(...pose(x + DISC * r * cs, c.y, z + DISC * r * sn)); if (i >= 0) inn += w * top[k][i]; }
            const i = small.at(...pose(x + DISC * 1.12 * cs, c.y, z + DISC * 1.12 * sn));
            if (i >= 0) out += top[k][i];
          }
          const s = inn - out;
          if (s > top1) { top1 = s; c.x = x; c.z = z; }
        }
      }
      return { k, ...best[k], conf: fixed[ci] ? 1 : seen < 0.5 ? 0 : Math.min(1, ((a - b) / (a + 1e-6)) * Math.min(1, a / 0.35)) };
    });
    // 사진에서 가까운 쪽(카메라를 향한 쪽)의 옆면만 보인다
    const up = pose(0, 0.1, 0), ex = pose(0.1, 0, 0), ez = pose(0, 0, 0.1), o0 = pose(0, 0, 0);
    const m = [ex[0] - o0[0], ez[0] - o0[0], ex[1] - o0[1], ez[1] - o0[1]], det = m[0] * m[3] - m[1] * m[2], q = [up[0] - o0[0], up[1] - o0[1]];
    // 높이 1이 판 위에서 얼마나 밀려 보이는지. 바로 위에서 찍으면 0에 가깝다.
    const push = [(m[3] * q[0] - m[1] * q[1]) / det, (m[0] * q[1] - m[2] * q[0]) / det];
    const under = (u, v, y, x, z) => {
      for (let it = 0; it < 5; it++) {
        const p = pose(x, y, z), a = pose(x + 0.01, y, z), b = pose(x, y, z + 0.01);
        const J = [(a[0] - p[0]) * 100, (b[0] - p[0]) * 100, (a[1] - p[1]) * 100, (b[1] - p[1]) * 100], d = J[0] * J[3] - J[1] * J[2] || 1e-9, e = [u - p[0], v - p[1]];
        x += (J[3] * e[0] - J[1] * e[1]) / d; z += (J[0] * e[1] - J[2] * e[0]) / d;
      }
      return [x, z];
    };
    const tops = found.map(f => pose(f.x, f.y, f.z).concat(Math.hypot(pose(f.x + DISC, f.y, f.z)[0] - pose(f.x - DISC, f.y, f.z)[0], pose(f.x + DISC, f.y, f.z)[1] - pose(f.x - DISC, f.y, f.z)[1]) / 2));
    if (!full) {
      return { spots: cells.flatMap((c, i) => {
        const f = found[i], at = [];
        if (f.k === EMPTY || f.conf < 0.2) return [];
        for (let n = 1; n <= LIMIT[KINDS[f.k]]; n++) { const [x, z] = under(tops[i][0], tops[i][1], n * THICK, f.x, f.z); at.push([x - c.x, z - c.z]); }
        return [{ x: c.x, z: c.z, at }];
      }) };
    }
    const idx = k => KINDS.indexOf(k), BELOW = { tree: ['dirt'], rock: ['rock'], house: ['dirt', 'rock', 'house'], dirt: ['dirt'] };
    const mean = a => { const b = a.filter(t => t !== null); return b.length ? b.reduce((s, t) => s + t, 0) / b.length : null; };
    const lean = Math.atan2(-push[1], -push[0]);

    // 높이마다 옆면이 보여야 할 자리의 색과, 바닥에 닿는 자리가 칸에서 벗어난 정도를 함께 본다
    function heightOf(f, ci) {
      const kind = KINDS[f.k], max = LIMIT[kind], [u, v] = tops[ci];
      if (max < 2 || Math.hypot(...push) < 0.2) return null;
      const score = [];
      for (let n = 1; n <= max; n++) {
        const [x, z] = under(u, v, n * THICK, f.x, f.z);
        const take = (y, r, fn) => {
          let sum = 0, cnt = 0;
          for (let a = -5; a <= 5; a++) {
            const w = lean + a * 0.21, p = pose(x + r * Math.cos(w), y, z + r * Math.sin(w));
            // 앞쪽 이웃 토큰에 가린 자리는 세지 않는다
            if (tops.some((t, j) => j !== ci && found[j].k !== EMPTY && Math.hypot(p[0] - t[0], p[1] - t[1]) < t[2] * 0.97)) continue;
            const i = small.at(...p);
            if (i >= 0) { sum += fn(i); cnt++; }
          }
          return cnt > 2 ? sum / cnt : null;
        };
        const own = [];
        for (let j = 1; j <= n; j++) {
          const want = (j === n ? [kind] : BELOW[kind]).map(idx);
          for (const h of [0.25, 0.5, 0.75]) own.push(take((j - 1 + h) * THICK, DISC, i => Math.max(...want.map(k => side[k][i]))));
        }
        const base = [0.1, 0.2].map(d => take(0, DISC + d, i => 1 - Math.max(...KINDS.map((_, k) => (k === EMPTY ? 0 : side[k][i])))));
        const a = mean(own), b = mean(base);
        score.push((a === null ? 0.5 : a) + (b === null ? 0.55 : b) - 1.1 * Math.hypot(x - cells[ci].x, z - cells[ci].z));
      }
      // 빨강 하나만 놓는 일은 드물다
      if (kind === 'house') score[1] += 0.2;
      return score.indexOf(Math.max(...score)) + 1;
    }

    // 동물 큐브는 주황색 반투명이다. 토큰의 색조에서 주황 쪽으로 벗어난 화소의 비율로 찾는다.
    function cubeOn(f, ci) {
      const kind = KINDS[f.k], hue = [];
      if (kind === 'empty') return false;
      if (kind === 'dirt') return hasCube(feats[ci], gain, kind);
      let n = 0;
      for (let dx = -0.7; dx <= 0.701; dx += 0.05) for (let dz = -0.7; dz <= 0.701; dz += 0.05) {
        if (Math.hypot(dx, dz) > (kind === 'field' ? 0.64 : 0.7)) continue;
        const i = small.at(...pose(f.x + dx, f.y, f.z + dz));
        if (i < 0) continue;
        n++;
        const v = Lab[i], c = Math.hypot(v[1], v[2]);
        if (c > 20) hue.push(Math.atan2(v[2], v[1]) * 180 / Math.PI);
      }
      if (!hue.length) return false;
      if (kind === 'field') {
        const mid = [...hue].sort((a, b) => a - b)[hue.length >> 1];
        return hue.filter(h => h < mid - 9).length / n > 0.08;
      }
      const [from, to, least] = { house: [35, 80, 0.16], water: [20, 105, 0.1], tree: [20, 85, 0.08], rock: [20, 80, 0.1] }[kind];
      return hue.filter(h => h > from && h < to).length / n > least;
    }
    const out = found.map((f, i) => ({ k: KINDS[f.k], h: heightOf(f, i), conf: f.conf, cube: cubeOn(f, i) }));
    return { out };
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

  return { KINDS, homography, apply, rectify, readBoard };
});
