// 게임판의 칸 배열과 토큰 규칙. 육각형 한 변의 길이를 1로 둔다.
(function (root, make) {
  const api = make();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HBoard = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const ROW = Math.sqrt(3);

  // 열마다 들어가는 칸 수. 면마다 다르다.
  const LAYOUTS = {
    A: { cols: [5, 4, 5, 4, 5], label: 'A면 (강)', note: '5줄 23칸' },
    B: { cols: [4, 3, 4, 3, 4, 3, 4], label: 'B면 (섬)', note: '7줄 25칸' },
  };

  function cellsOf(side) {
    const { cols } = LAYOUTS[side];
    const out = [];
    cols.forEach((n, c) => {
      for (let r = 0; r < n; r++) {
        out.push({ i: out.length, c, r, x: (c - (cols.length - 1) / 2) * 1.5, z: (r - (n - 1) / 2) * ROW });
      }
    });
    return out;
  }

  // 왼쪽 위, 오른쪽 위, 오른쪽 아래, 왼쪽 아래
  function cornersOf(side) {
    const cells = cellsOf(side), { cols } = LAYOUTS[side], last = cols.length - 1;
    const at = (c, r) => cells.find(o => o.c === c && o.r === r).i;
    return [at(0, 0), at(last, 0), at(last, cols[last] - 1), at(0, cols[0] - 1)];
  }

  // max: 쌓을 수 있는 최대 높이, def: 사진만으로 높이를 알 수 없을 때 넣는 값
  const KINDS = {
    empty: { name: '빈칸', land: '풀밭', color: '#f4f1ec', max: 1, def: 1 },
    water: { name: '파랑', land: '물', color: '#0a7591', max: 1, def: 1 },
    field: { name: '노랑', land: '들판', color: '#fdbe0b', max: 1, def: 1 },
    tree: { name: '초록', land: '나무', color: '#7d991b', max: 3, def: 2 },
    rock: { name: '회색', land: '산', color: '#857e78', max: 3, def: 2 },
    house: { name: '빨강', land: '집', color: '#d61e3e', max: 2, def: 2 },
    dirt: { name: '갈색', land: '흙길', color: '#96482d', max: 2, def: 1 },
  };

  const ANIMALS = {
    deer: '사슴', fox: '여우', rabbit: '토끼', bear: '곰', goat: '산양', bird: '새', duck: '오리', fish: '물고기',
  };
  const LAND = ['deer', 'fox', 'rabbit', 'bear', 'goat', 'bird'];
  const FAVOURITE = {
    water: ['duck', 'fish'], field: ['rabbit', 'deer'], tree: ['deer', 'bear', 'bird'],
    rock: ['goat', 'bird'], house: ['fox', 'rabbit'], dirt: ['fox', 'bear'],
  };

  function animalsFor(k) {
    if (k === 'empty') return [];
    return k === 'water' ? ['duck', 'fish', 'bird'] : LAND;
  }
  const defaultAnimal = (k, seed = 0) => {
    const f = FAVOURITE[k];
    return f ? f[Math.abs(seed) % f.length] : null;
  };

  function normalize(cell) {
    const k = cell && KINDS[cell.k] ? cell.k : 'empty';
    const { max, def } = KINDS[k];
    const h = Number.isFinite(cell && cell.h) ? Math.min(max, Math.max(1, Math.round(cell.h))) : def;
    let a = (cell && cell.a) || null;
    if (a && !animalsFor(k).includes(a)) a = defaultAnimal(k);
    return { k, h, a };
  }

  // 아래에서 위로 쌓인 토큰의 종류. 집의 받침은 사진으로 알 수 없어 갈색으로 둔다.
  function stackOf({ k, h }) {
    if (k === 'empty') return [];
    if (k === 'tree' || k === 'house') return [...Array(h - 1).fill('dirt'), k];
    return Array(h).fill(k);
  }

  function sample() {
    const E = 'empty', W = 'water', F = 'field', T = 'tree', R = 'rock', H = 'house', D = 'dirt';
    const cells = [
      [R, 2], [R, 3, 'goat'], [T, 3], [T, 2, 'deer'], [D, 1],
      [R, 3], [W, 1], [T, 3, 'bird'], [F, 1],
      [T, 1], [W, 1, 'duck'], [W, 1], [H, 2], [F, 1, 'rabbit'],
      [T, 2, 'bear'], [F, 1], [W, 1, 'fish'], [F, 1],
      [H, 1], [F, 1, 'fox'], [T, 1], [W, 1], [E, 1],
    ].map(([k, h, a]) => normalize({ k, h, a }));
    return { side: 'A', cells };
  }

  return { ROW, LAYOUTS, cellsOf, cornersOf, KINDS, ANIMALS, animalsFor, defaultAnimal, normalize, stackOf, sample };
});
