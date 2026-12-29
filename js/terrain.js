// 칸 목록을 이어진 지형으로 바꾼다. 육각형 경계는 잡음으로 흐트러뜨려 자연스럽게 섞는다.
(function (root, make) {
  const node = typeof module !== 'undefined' && module.exports;
  const api = make(node ? require('./board.js') : root.HBoard);
  if (node) module.exports = api;
  else root.HTerrain = api;
})(typeof self !== 'undefined' ? self : this, function (B) {
  const WATER_Y = -0.07;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  function hash(x, y) {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }
  // -1에서 1 사이의 부드러운 잡음
  function noise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return 2 * (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) - 1;
  }
  const fbm = (x, y) => 0.55 * noise(x, y) + 0.3 * noise(x * 2.1 + 9, y * 2.1 - 4) + 0.15 * noise(x * 4.3 - 7, y * 4.3 + 2);

  function random(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const FLOOR = { empty: 0.07, field: 0.1, tree: 0.15, house: 0.12, dirt: 0.08, water: -0.34, rock: 0.2 };
  const PEAK = [0, 0.3, 1.0, 1.95];

  // bounded: 풍경을 게임판의 칸 안으로 한정한다(게임판 AR)
  function makeTerrain(side, cells, { bounded = false } = {}) {
    const pos = B.cellsOf(side).map((p, i) => ({ ...p, ...cells[i] }));
    const halfX = Math.max(...pos.map(p => p.x)) + 1, halfZ = Math.max(...pos.map(p => p.z)) + 0.87;
    // 판을 둘러싼 풀밭 칸. 가장자리의 물이 판 밖으로 번지지 않게 막는다.
    const ring = [];
    for (const p of pos) for (let a = 0; a < 6; a++) {
      const t = (a + 0.5) * Math.PI / 3, x = p.x + Math.cos(t) * B.ROW, z = p.z + Math.sin(t) * B.ROW;
      if ([...pos, ...ring].every(o => Math.hypot(o.x - x, o.z - z) > 0.5)) ring.push({ x, z, k: 'empty', h: 1, i: -1 });
    }
    const all = [...pos, ...ring];

    // 판 가장자리에서 바깥으로 얼마나 떨어졌는지
    function outside(x, z) {
      const dx = Math.max(0, Math.abs(x) - halfX), dz = Math.max(0, Math.abs(z) - halfZ);
      return Math.hypot(dx, dz);
    }

    function info(x, z) {
      const wx = x + 0.2 * noise(x * 0.95 + 11, z * 0.95) + 0.07 * noise(x * 2.7, z * 2.7 + 5);
      const wz = z + 0.2 * noise(x * 0.95 - 3, z * 0.95 + 21) + 0.07 * noise(x * 2.7 + 8, z * 2.7);
      const w = { empty: 0, water: 0, field: 0, tree: 0, rock: 0, house: 0, dirt: 0 };
      let sum = 1e-9, floor = 1e-9 * FLOOR.empty, peak = 0, best = null, bd = Infinity;
      w.empty = 1e-9;
      for (const c of all) {
        const d2 = (wx - c.x) ** 2 + (wz - c.z) ** 2;
        if (d2 > 9) continue;
        const e = Math.exp(-4 * d2);
        sum += e; w[c.k] += e; floor += e * FLOOR[c.k];
        if (c.k === 'rock') {
          const cone = Math.max(0, 1 - Math.sqrt(d2) / 1.25);
          const p = PEAK[c.h] * cone ** 1.25;
          peak = Math.max(peak, p) + 0.35 * Math.min(peak, p);
        }
        if (d2 < bd) { bd = d2; best = c; }
      }
      for (const k in w) w[k] /= sum;
      return { w, floor: floor / sum, peak, cell: best, d: Math.sqrt(bd), out: outside(x, z) };
    }

    // 칸들의 바깥 윤곽까지 남은 거리. 안쪽이 양수이고, 윤곽은 살짝 흐트러뜨린다.
    function edge(x, z) {
      const inside = list => {
        let best = -Infinity;
        for (const c of list) {
          const dx = Math.abs(x - c.x), dz = Math.abs(z - c.z);
          best = Math.max(best, B.ROW / 2 - Math.max(dz, dx * B.ROW / 2 + dz / 2));
        }
        return best;
      };
      // 이웃한 칸 사이의 선은 윤곽이 아니므로 판을 둘러싼 칸까지의 거리로 잰다
      const own = inside(pos);
      return (own < 0 ? own : -inside(ring)) + 0.02 + 0.03 * noise(x * 2.3 + 4, z * 2.3);
    }

    function heightOf(x, z, n) {
      const land = 1 - n.w.water;
      let h = n.floor + land * (0.035 * noise(x * 1.1, z * 1.1) + 0.015 * noise(x * 3.1, z * 3.1));
      if (n.peak > 0) {
        const hold = smooth(0.12, 0.75, n.w.rock);
        const ridge = 1 - Math.abs(fbm(x * 1.7 + 3, z * 1.7));
        const crag = 1 - Math.abs(noise(x * 3.7 + 1.3 * noise(x * 1.9, z * 1.9), z * 3.7 + 6));
        const rough = 0.56 + 0.4 * ridge + 0.3 * crag * crag + 0.09 * noise(x * 8.5, z * 8.5);
        h += hold * n.peak * rough;
      }
      if (n.out > 0) {
        h += smooth(0.6, 9, n.out) * 0.55 * (0.5 + 0.5 * noise(x * 0.23, z * 0.23));
        h += smooth(9, 46, n.out) * (1.5 + 3.2 * fbm(x * 0.055 + 4, z * 0.055));
      }
      if (bounded) {
        // 가장자리에 둑을 둘러 강물이 판 밖으로 새지 않게 한다
        const e = Math.max(0, edge(x, z));
        if (e < 0.5) h = Math.max(h, 0.07 + 0.02 * noise(x * 3, z * 3) - e * 1.5);
      }
      return h;
    }

    return { bounded, edge, side, cells: pos, ring, halfX, halfZ, info, outside, heightOf, at: (x, z) => heightOf(x, z, info(x, z)) };
  }

  return { WATER_Y, makeTerrain, noise, fbm, smooth, clamp, random };
});
