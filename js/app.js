// 화면 흐름: 사진 넣기 → 귀퉁이 맞추기 → 칸 고치기 → 풍경 보기
{
  const $ = id => document.getElementById(id);
  const B = HBoard, V = HVision, KEY = 'harmonies.v1', PHOTO = 'harmonies.photo', MODE = 'harmonies.mode', UNSURE = 0.25;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let scene = null, playing = true;

  let board = B.sample();       // 지금 보고 있는 풍경
  let draft = null;             // 고치는 중인 판 { side, cells, conf, fixed }
  let photo = null;             // { canvas, data, corners, at, flat }
  let picked = 0, history = [], shown = null;
  let snap = null;              // 풍경의 바탕이 된 사진 { canvas, H, view, flat }

  let toastTimer = 0;
  function toast(text) {
    $('toast').textContent = text;
    $('toast').classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.remove('on'), 4200);
  }
  function show(id) {
    for (const s of ['watch', 'camera', 'align', 'edit', 'shot']) $(s).hidden = s !== id;
    if (scene) scene.setVisible(id === 'watch');
  }
  const press = (root, test) => root.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(test(b))));

  const NS = 'http://www.w3.org/2000/svg';
  const el = (name, attrs, parent) => {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.append(e);
    return e;
  };
  const hexPath = (p, r) => 'M' + [0, 1, 2, 3, 4, 5].map(i => `${(p.x + r * Math.cos(i * Math.PI / 3)).toFixed(3)} ${(p.z + r * Math.sin(i * Math.PI / 3)).toFixed(3)}`).join('L') + 'Z';

  // ---- 풍경 보기 ----
  const showBoard = opts => scene.setBoard({ ...board, texture: snap && snap.flat, photo: snap }, opts);

  // 다시 열어도 게임판 AR을 볼 수 있게 사진을 이 기기에만 남겨 둔다
  function keepPhoto() {
    try {
      if (!snap) { localStorage.removeItem(PHOTO); return; }
      const k = Math.min(1, 1400 / Math.max(snap.canvas.width, snap.canvas.height)), c = document.createElement('canvas');
      c.width = Math.round(snap.canvas.width * k); c.height = Math.round(snap.canvas.height * k);
      c.getContext('2d').drawImage(snap.canvas, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', 0.82);
      localStorage.setItem(PHOTO, JSON.stringify({ url, side: snap.side, corners: snap.corners.map(p => [p[0] * c.width / snap.canvas.width, p[1] * c.height / snap.canvas.height]) }));
    } catch { try { localStorage.removeItem(PHOTO); } catch { /* 저장소를 쓸 수 없는 환경 */ } }
  }
  async function loadPhoto() {
    try {
      const o = JSON.parse(localStorage.getItem(PHOTO));
      if (!o || o.side !== board.side) return null;
      const img = new Image();
      img.src = o.url;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
      const x = canvas.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0);
      return makeSnap({ canvas, data: x.getImageData(0, 0, canvas.width, canvas.height), side: o.side, corners: o.corners });
    } catch { return null; }
  }
  // 찍은 방향과 기울기를 원근 변환에서 어림해 게임판 AR의 첫 시점으로 쓴다
  function makeSnap(p) {
    const H = V.homography(cornerCells(p.side), p.corners), o = V.apply(H, 0, 0), a = V.apply(H, 0.01, 0), b = V.apply(H, 0, 0.01);
    const J = [(a[0] - o[0]) * 100, (b[0] - o[0]) * 100, (a[1] - o[1]) * 100, (b[1] - o[1]) * 100], det = J[0] * J[3] - J[1] * J[2] || 1e-9;
    const sum = J.reduce((s, v) => s + v * v, 0), gap = Math.sqrt(Math.max(0, sum * sum - 4 * det * det));
    const lean = Math.acos(Math.min(1, Math.sqrt((sum - gap) / (sum + gap))));
    return { canvas: p.canvas, side: p.side, corners: p.corners, H, flat: p.flat || flatten(H, p), view: { az: Math.atan2(-J[1] / det, J[0] / det), polar: Math.min(1, Math.max(0.06, lean)) } };
  }

  async function start(saved) {
    let kept = saved && saved.board;
    if (!kept) try { kept = JSON.parse(localStorage.getItem(KEY)); } catch { /* 저장소를 쓸 수 없는 환경 */ }
    const good = kept && B.LAYOUTS[kept.side] && Array.isArray(kept.cells) && kept.cells.length === B.cellsOf(kept.side).length;
    if (good) board = { side: kept.side, cells: kept.cells.map(B.normalize) };
    try {
      scene = HScene.createScene($('view'));
    } catch (e) {
      console.error(e);
      $('load').textContent = '이 브라우저에서는 3D 화면(WebGL)을 열 수 없습니다. 다른 브라우저에서 열어 주세요.';
      return;
    }
    if (still) setPlaying(false);
    snap = good ? await loadPhoto() : null;
    let last = saved && saved.mode;
    if (!last) try { last = localStorage.getItem(MODE); } catch { /* 저장소를 쓸 수 없는 환경 */ }
    if (last === 'ar') useMode('ar');
    showBoard({ intro: !still });
    toast(lostShot() ? '카메라를 쓰는 동안 페이지가 새로 열려 사진을 받지 못했습니다. 사진 고르기를 눌러 방금 찍은 사진을 골라 주세요.' : still ? '기기의 움직임 줄이기 설정에 따라 멈춰 두었습니다. 움직이기를 누르면 살아납니다.'
      : good ? '지난번에 만든 풍경입니다.' : '예시 게임판으로 만든 풍경입니다. 완성한 판을 찍어 바꿔 보세요.');
    $('load').hidden = true;
    $('dock').hidden = false;
    scene.onRest = on => { $('rest').hidden = !on; };
    self.harmonies = { scene, get state() { return { board, draft, photo }; }, openPhoto };
  }
  function setPlaying(on) {
    playing = on;
    scene.setPlaying(on);
    $('play').textContent = on ? '멈추기' : '움직이기';
  }
  document.querySelectorAll('[data-hour]').forEach(b => b.addEventListener('click', () => {
    scene.setTime(b.dataset.hour);
    press(b.parentElement, o => o === b);
  }));
  document.querySelectorAll('[data-weather]').forEach(b => b.addEventListener('click', () => {
    scene.setWeather(b.dataset.weather === 'clear' ? null : b.dataset.weather);
    press(b.parentElement, o => o === b);
  }));

  // ---- 눌러서 고르는 목록 ----
  const drops = [...document.querySelectorAll('.drop')];
  function openDrop(which) {
    for (const d of drops) {
      const on = d === which;
      d.querySelector('.menu').hidden = !on;
      d.querySelector('.open').setAttribute('aria-expanded', String(on));
    }
  }
  for (const d of drops) {
    const head = d.querySelector('.open'), menu = d.querySelector('.menu');
    head.addEventListener('click', () => {
      openDrop(menu.hidden ? d : null);
      if (!menu.hidden) (menu.querySelector('[aria-pressed=true]') || menu.querySelector('button')).focus({ preventScroll: true });
    });
    menu.addEventListener('click', e => { if (e.target.closest('button')) { openDrop(null); head.focus({ preventScroll: true }); } });
    // 고른 것이 바뀌면 줄에도 그 이름을 보여 준다
    if (menu.querySelector('[aria-pressed]')) new MutationObserver(() => {
      const now = menu.querySelector('[aria-pressed=true]');
      if (now) head.querySelector('span').textContent = now.textContent;
    }).observe(menu, { subtree: true, attributeFilter: ['aria-pressed'] });
  }
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.drop')) openDrop(null); });
  document.addEventListener('keydown', e => {
    const d = e.key === 'Escape' && drops.find(o => !o.querySelector('.menu').hidden);
    if (d) { openDrop(null); d.querySelector('.open').focus(); }
  });

  function useMode(name) {
    scene.setMode(name);
    document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === name)));
  }
  document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
    if (scene.mode === b.dataset.mode) return;
    useMode(b.dataset.mode);
    try { localStorage.setItem(MODE, scene.mode); } catch { /* 저장소를 쓸 수 없는 환경 */ }
    if (scene.mode === 'ar') toast(snap ? '찍은 사진 속 게임판 위에서만 자연이 자랍니다.' : '게임판을 찍으면 실제 탁자 사진 위에서 자연이 자랍니다. 지금은 예시 탁자입니다.');
  }));

  // ---- 공유용 사진 ----
  const SIZES = { feed: [1080, 1350], story: [1080, 1920] };
  let shots = {}, size = 'feed', downloads = null;
  const logo = new Image();
  logo.src = $('logo').src = HLogo.url;
  if (self.claude && self.claude.use) self.claude.use('downloads').then(d => { downloads = d; }).catch(() => {});
  else downloads = {
    // 보통의 웹 페이지로 열렸을 때는 브라우저의 내려받기를 쓴다
    async save({ filename, data }) {
      const a = document.createElement('a'), url = URL.createObjectURL(data);
      a.href = url; a.download = filename;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    },
  };
  const nameOf = () => `${HBrand.file}-${size}.${kind === 'film' ? 'mp4' : 'jpg'}`;
  // 휴대폰의 공유 창을 쓸 수 있으면 인스타그램으로 바로 보낼 수 있다
  function shareFile() {
    const shot = shots[keyOf()];
    if (!shot || self.claude || !navigator.canShare) return null;
    const file = new File([shot.blob], nameOf(), { type: shot.blob.type });
    return navigator.canShare({ files: [file] }) ? file : null;
  }

  let scenery = { time: 'flow', weather: null }; // 영상의 시간과 날씨
  const keyOf = () => kind + size + (kind === 'film' ? scenery.time + scenery.weather : '');
  let idle = Promise.resolve();
  let kind = 'photo', job = null; // job: 만들고 있는 영상. stop을 켜면 다음 장면에서 멈춘다.
  const WORDS = {
    photo: { title: '인스타에 올릴 사진', save: '사진 저장', done: '사진을 저장했습니다. 인스타그램에서 골라 올리세요.',
      hint: '사진을 저장한 뒤 인스타그램에서 골라 올리세요. 사진을 길게 눌러 저장할 수도 있습니다.',
      alone: '사진을 길게 눌러 저장한 뒤 인스타그램에서 골라 올리세요. PC에서는 오른쪽 버튼으로 저장합니다.',
      fail: '이 앱에서는 바로 저장할 수 없습니다. 사진을 길게 눌러 저장하거나, 휴대폰 브라우저에서 이 페이지를 열어 저장해 주세요.' },
    film: { title: '인스타에 올릴 변신 영상', save: '영상 저장', done: '영상을 저장했습니다. 인스타그램에서 골라 올리세요.',
      hint: '소리 없는 11초 영상입니다. 저장한 뒤 인스타그램에서 음악을 넣어 올리세요.',
      alone: '이 화면에서는 영상을 저장할 수 없습니다. 휴대폰 브라우저에서 이 페이지를 열어 주세요.',
      fail: '이 앱에서는 영상을 저장할 수 없습니다. 휴대폰 브라우저에서 이 페이지를 열어 저장해 주세요.' },
  };

  // 풍경이 주인공이도록 왼쪽 위에 작게 넣는다
  function drawLogo(x, w, h, tall) {
    // 스토리는 위쪽 250px가 계정 이름에 가려진다
    const u = w / 1080, left = 44 * u, top = (tall ? 262 : 40) * u, lh = 76 * u;
    x.save();
    x.shadowColor = '#0e222a99'; x.shadowBlur = 14 * u; x.shadowOffsetY = 2 * u;
    x.drawImage(logo, left, top, lh * HLogo.ratio, lh);
    x.restore();
  }
  async function takePhoto(name) {
    const [w, h] = SIZES[name], c = scene.capture(w, h);
    await logo.decode().catch(() => {});
    drawLogo(c.getContext('2d'), w, h, name === 'story');
    return new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('blob'))), 'image/jpeg', 0.94));
  }

  // ---- 변신 영상 ----
  const FPS = 30, MUXER = 'https://cdn.jsdelivr.net/npm/mp4-muxer@5.2.2/build/mp4-muxer.js';
  let muxer = null;
  const loadMuxer = () => (muxer = muxer || new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = MUXER; s.onload = () => ok(self.Mp4Muxer); s.onerror = () => { muxer = null; s.remove(); no(new Error('muxer')); };
    document.head.append(s);
  }));
  // 인스타그램이 받는 H.264로, 기기가 만들 수 있는 가장 큰 크기를 고른다
  async function encoderFor([w, h]) {
    if (!self.VideoEncoder) return [];
    const out = [];
    for (const k of [1, 2 / 3]) for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028']) {
      const width = Math.round(w * k / 2) * 2, height = Math.round(h * k / 2) * 2;
      const config = { codec, width, height, framerate: FPS, bitrate: Math.round(12e6 * k * k), avc: { format: 'avc' } };
      try { if ((await VideoEncoder.isConfigSupported(config)).supported) out.push(config); } catch { /* 모르는 형식 */ }
    }
    return out;
  }
  async function encode(config, tall, me) {
    const { Muxer, ArrayBufferTarget } = await loadMuxer(), { width: w, height: h } = config;
    const mux = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: w, height: h, frameRate: FPS }, fastStart: 'in-memory' });
    let broken = null;
    const enc = new VideoEncoder({ output: (chunk, meta) => mux.addVideoChunk(chunk, meta), error: e => { broken = e; } });
    const live = $('shotLive'), x = live.getContext('2d', { alpha: false });
    live.width = w; live.height = h;
    enc.configure(config);
    const reel = scene.film(w, h, FPS, scenery);
    try {
      for (let i = 0; i < reel.frames; i++) {
        // 다른 앱을 보는 동안에는 영상 만들기도 쉰다
        while (document.hidden && !me.stop) await new Promise(ok => document.addEventListener('visibilitychange', ok, { once: true }));
        if (me.stop) return null;
        x.drawImage(reel.next(), 0, 0, w, h);
        drawLogo(x, w, h, tall);
        const f = new VideoFrame(live, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
        try { enc.encode(f, { keyFrame: i % (FPS * 2) === 0 }); } finally { f.close(); }
        $('makingBar').value = (i + 1) / reel.frames;
        $('makingText').textContent = `영상을 만드는 중입니다. ${Math.floor((i + 1) / reel.frames * 10) * 10}%`;
        do await new Promise(ok => setTimeout(ok, 0)); while (enc.encodeQueueSize > 4 && !broken && !me.stop);
        if (broken) throw broken;
      }
      await enc.flush();
      if (broken) throw broken;
      mux.finalize();
      return new Blob([mux.target.buffer], { type: 'video/mp4' });
    } finally {
      if (enc.state !== 'closed') enc.close();
      reel.end();
    }
  }
  async function takeFilm(name, me) {
    await logo.decode().catch(() => {});
    const list = await encoderFor(SIZES[name]);
    if (!list.length) throw Object.assign(new Error('encoder'), { say: '이 브라우저에서는 영상을 만들 수 없습니다. 최신 크롬에서 열어 주세요.' });
    let last = null;
    for (const config of list) {
      if (me.stop) return null;
      // 지원한다고 하고도 실패하는 기기가 있어 다음 설정으로 다시 해 본다
      try { return await encode(config, name === 'story', me); } catch (e) { console.warn(config.codec, config.width, e); last = e; if (e.message === 'muxer') break; }
    }
    throw last;
  }

  // 고른 크기, 시간, 날씨를 버튼에 보이고, 영상을 만드는 동안에는 바꾸지 못하게 한다
  function markPicks(busy) {
    const mark = (name, now) => document.querySelectorAll(`[data-${name}]`).forEach(b => { b.setAttribute('aria-pressed', String(b.getAttribute('data-' + name) === now)); b.disabled = busy; });
    mark('size', size); mark('film-time', scenery.time); mark('film-weather', scenery.weather || 'clear');
  }
  // 이미 만든 영상이면 보여 주고, 아니면 고른 시간과 날씨의 모습을 미리 보여 준다
  async function pickFilm() {
    markPicks(false);
    if (shots[keyOf()]) { showShot(size); return; }
    const key = keyOf(), live = $('shotLive'), [w, h] = SIZES[size];
    $('shotVideo').pause();
    $('shotVideo').hidden = $('share').hidden = $('save').hidden = $('making').hidden = true;
    live.hidden = $('filmGo').hidden = $('shotHint').hidden = false;
    $('shotBack').textContent = '닫기';
    $('shotHint').textContent = '미리보기입니다. 시간과 날씨를 고르고 영상 만들기를 누르세요.';
    await Promise.all([idle, logo.decode().catch(() => {})]);
    if (key !== keyOf() || job || $('shot').hidden) return;
    live.width = w / 2; live.height = h / 2;
    const x = live.getContext('2d', { alpha: false }), reel = scene.film(w / 2, h / 2, FPS, scenery);
    try { x.drawImage(reel.still(), 0, 0, w / 2, h / 2); } finally { reel.end(); }
    drawLogo(x, w / 2, h / 2, size === 'story');
  }

  async function showShot(name) {
    size = name;
    const key = keyOf(), me = { stop: false }, film = kind === 'film';
    markPicks(film && !shots[key]);
    $('filmGo').hidden = true;
    try {
      if (!shots[key]) {
        job = me;
        if (film) {
          $('shotVideo').pause();
          $('shotVideo').hidden = $('share').hidden = $('save').hidden = $('shotHint').hidden = true;
          $('shotLive').hidden = $('making').hidden = false;
          $('makingBar').value = 0; $('makingText').textContent = '영상을 준비하고 있습니다.';
          $('shotBack').textContent = '취소';
        }
        await idle; // 취소한 영상이 화면을 되돌려 놓을 때까지 기다린다
        if (me.stop) return;
        const work = film ? takeFilm(name, me) : takePhoto(name);
        idle = work.catch(() => {});
        const blob = await work;
        if (me.stop || !blob) return;
        shots[key] = { blob, url: URL.createObjectURL(blob) };
      }
      const url = shots[key].url;
      if (key !== keyOf()) return;
      if (film) {
        $('shotVideo').src = url;
        $('shotVideo').hidden = false;
        $('shotVideo').play().catch(() => {});
      } else $('shotImg').src = url;
      ready();
    } catch (e) {
      if (me.stop) return;
      console.warn(e);
      closeShot();
      toast(e.say || (film ? '영상을 만들지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.' : '사진을 만들지 못했습니다. 다시 눌러 주세요.'));
    }
  }
  function ready() {
    job = null;
    $('shotLive').hidden = $('making').hidden = true;
    $('shotHint').hidden = false;
    $('shotHint').textContent = downloads ? WORDS[kind].hint : WORDS[kind].alone;
    $('save').hidden = !downloads;
    $('share').hidden = !shareFile();
    $('shotBack').textContent = '닫기';
    markPicks(false);
  }
  function closeShot() {
    if (job) job.stop = true;
    job = null;
    show('watch');
    $('shotImg').removeAttribute('src');
    $('shotVideo').pause(); $('shotVideo').removeAttribute('src'); $('shotVideo').load();
    for (const s of Object.values(shots)) URL.revokeObjectURL(s.url);
    shots = {};
    $(kind === 'film' ? 'film' : 'capture').focus({ preventScroll: true });
  }
  function openShot(what) {
    kind = what;
    if (what === 'photo') { $('flash').classList.remove('on'); void $('flash').offsetWidth; $('flash').classList.add('on'); }
    show('shot');
    $('toast').classList.remove('on');
    $('shotT').textContent = WORDS[what].title;
    $('save').textContent = WORDS[what].save;
    $('shotImg').hidden = what === 'film';
    $('shotVideo').hidden = true;
    $('look').hidden = what === 'photo';
    ready();
    $('shotBack').focus({ preventScroll: true });
    if (what === 'photo') { $('filmGo').hidden = true; showShot(size); return; }
    // 지금 보고 있는 시간과 날씨에서 시작한다
    scenery = { time: document.querySelector('[data-hour][aria-pressed=true]').dataset.hour, weather: scene.state.weather };
    pickFilm();
  }
  $('capture').addEventListener('click', () => openShot('photo'));
  $('film').addEventListener('click', () => openShot('film'));
  document.querySelectorAll('[data-size]').forEach(b => b.addEventListener('click', () => {
    if (kind === 'photo') { showShot(b.dataset.size); return; }
    size = b.dataset.size; pickFilm();
  }));
  document.querySelectorAll('[data-film-time]').forEach(b => b.addEventListener('click', () => { scenery = { ...scenery, time: b.dataset.filmTime }; pickFilm(); }));
  document.querySelectorAll('[data-film-weather]').forEach(b => b.addEventListener('click', () => { scenery = { ...scenery, weather: b.dataset.filmWeather === 'clear' ? null : b.dataset.filmWeather }; pickFilm(); }));
  $('filmGo').addEventListener('click', () => showShot(size));
  $('shotBack').addEventListener('click', closeShot);
  addEventListener('keydown', e => { if (e.key === 'Escape' && !$('shot').hidden) closeShot(); });
  $('share').addEventListener('click', async () => {
    const file = shareFile();
    if (!file) return;
    try { await navigator.share({ files: [file] }); } catch (e) {
      if (e && e.name === 'AbortError') return;
      console.warn(e);
      toast('공유 창을 열지 못했습니다. 저장한 뒤 올려 주세요.');
    }
  });

  // ---- 앱 정보 ----
  $('version').textContent = 'v' + HBrand.version;
  $('feedback').href = HBrand.feedback;
  $('info').addEventListener('click', () => $('about').showModal());
  $('aboutClose').addEventListener('click', () => $('about').close());
  $('about').addEventListener('click', e => { if (e.target === $('about')) $('about').close(); });
  $('forget').addEventListener('click', () => {
    try { localStorage.removeItem(PHOTO); } catch { /* 저장소를 쓸 수 없는 환경 */ }
    snap = null;
    if (scene) showBoard({ intro: false });
    $('about').close();
    toast('이 브라우저에 남은 사진을 지웠습니다.');
  });
  $('save').addEventListener('click', async () => {
    const shot = shots[keyOf()], words = WORDS[kind];
    if (!shot) return;
    try {
      await downloads.save({ filename: nameOf(), data: shot.blob });
      toast(words.done);
    } catch (e) {
      const code = e && e.code;
      if (code === 'declined') return;
      if (code === 'rate_limited') { toast('저장 창이 이미 열려 있습니다. 잠시 뒤 다시 눌러 주세요.'); return; }
      $('save').hidden = true;
      $('shotHint').textContent = words.fail;
    }
  });

  $('play').addEventListener('click', () => setPlaying(!playing));
  $('again').addEventListener('click', () => { if (!playing) setPlaying(true); scene.replay(); });
  $('fix').addEventListener('click', () => {
    draft = { side: board.side, cells: board.cells.map(c => ({ ...c })), conf: board.cells.map(() => 1), fixed: {} };
    openEdit();
  });

  // ---- 사진 넣기 ----
  function usePicture(source, w, h, side) {
    const k = Math.min(1, 1800 / Math.max(w, h)), canvas = document.createElement('canvas');
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    const x = canvas.getContext('2d', { willReadFrequently: true });
    x.drawImage(source, 0, 0, canvas.width, canvas.height);
    photo = { canvas, data: x.getImageData(0, 0, canvas.width, canvas.height), side };
    resetCorners();
    resetLook();
    openAlign();
  }
  async function openPhoto(file) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      usePicture(img, img.naturalWidth, img.naturalHeight, photo ? photo.side : 'A');
    } catch (e) {
      console.warn(e);
      toast('이 파일은 사진으로 열 수 없습니다. JPG나 PNG 사진을 넣어 주세요.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  for (const id of ['shoot', 'pick']) $(id).addEventListener('change', e => { waitShot(false); openPhoto(e.target.files[0]); e.target.value = ''; });

  // ---- 이 화면에서 바로 찍기 ----
  // 휴대폰의 카메라 앱으로 넘어가면 메모리가 모자랄 때 이 페이지가 닫혀 찍은 사진을 받지 못한다. 그래서 되도록 페이지 안에서 찍는다.
  const SHOOTING = 'harmonies.shooting';
  let stream = null, cameraSide = 'A', opening = 0;
  // 카메라 앱으로 넘어간 동안 페이지가 새로 열렸는지 알 수 있게 표시해 둔다
  function waitShot(on) { try { if (on) sessionStorage.setItem(SHOOTING, '1'); else sessionStorage.removeItem(SHOOTING); } catch { /* 저장소를 쓸 수 없는 환경 */ } }
  function lostShot() { try { const lost = sessionStorage.getItem(SHOOTING); sessionStorage.removeItem(SHOOTING); return !!lost; } catch { return false; } }
  function phoneCamera() { waitShot(true); $('shoot').click(); }
  $('shoot').addEventListener('cancel', () => waitShot(false));
  function stopCamera() {
    opening++;
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = $('finder').srcObject = null;
  }
  async function openCamera() {
    const policy = document.permissionsPolicy || document.featurePolicy;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || (policy && !policy.allowsFeature('camera'))) { phoneCamera(); return; }
    stopCamera();
    const me = opening;
    cameraSide = photo ? photo.side : board.side;
    press($('sidesCamera'), b => b.dataset.side === cameraSide);
    $('toast').classList.remove('on');
    $('snapGo').hidden = false; $('snapGo').disabled = true; $('phoneCamera').hidden = true;
    $('cameraHint').textContent = '카메라를 켜고 있습니다. 사용을 묻는 창이 나오면 허용해 주세요.';
    show('camera');
    drawGuide();
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 2560 }, height: { ideal: 1920 } } });
      if (me !== opening) { s.getTracks().forEach(t => t.stop()); return; }
      stream = s;
      $('finder').srcObject = s;
      await $('finder').play();
      if (me !== opening) return;
      drawGuide();
      $('snapGo').disabled = false;
      $('cameraHint').textContent = '판에 그려진 육각형이 흰 칸과 겹치게 놓고 찍으세요. 조금 어긋나도 다음 화면에서 맞출 수 있습니다.';
    } catch (e) {
      if (me !== opening) return;
      console.warn(e);
      stopCamera();
      $('snapGo').hidden = true; $('phoneCamera').hidden = false;
      $('cameraHint').textContent = e.name === 'NotAllowedError' ? '카메라 사용이 허용되지 않았습니다. 브라우저의 사이트 설정에서 카메라를 허용하거나, 휴대폰 카메라로 찍어 주세요.' : '이 화면에서 카메라를 켤 수 없습니다. 휴대폰 카메라로 찍어 주세요.';
    }
  }
  function drawGuide() {
    if ($('camera').hidden) return;
    const c = $('guide'), v = $('finder'), box = c.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), w = v.videoWidth, h = v.videoHeight;
    c.width = box.width * dpr; c.height = box.height * dpr;
    if (!w || !stream) return;
    const k = Math.min(box.width / w, box.height / h), x = c.getContext('2d');
    x.setTransform(dpr * k, 0, 0, dpr * k, (box.width - w * k) / 2 * dpr, (box.height - h * k) / 2 * dpr);
    drawGrid(x, 1 / k, cameraSide, cornersIn(w, h, cameraSide));
  }
  $('finder').addEventListener('resize', drawGuide);
  new ResizeObserver(drawGuide).observe($('guide'));
  $('shootGo').addEventListener('click', openCamera);
  $('phoneCamera').addEventListener('click', phoneCamera);
  $('cameraBack').addEventListener('click', () => { stopCamera(); show('watch'); });
  $('snapGo').addEventListener('click', () => {
    const v = $('finder');
    if (!stream || !v.videoWidth) return;
    $('flash').classList.remove('on'); void $('flash').offsetWidth; $('flash').classList.add('on');
    usePicture(v, v.videoWidth, v.videoHeight, cameraSide);
    stopCamera();
  });
  // 다른 앱으로 넘어가면 카메라를 끄고, 돌아오면 다시 켠다
  document.addEventListener('visibilitychange', () => {
    if ($('camera').hidden || !$('phoneCamera').hidden) return;
    if (document.visibilityState === 'hidden') stopCamera(); else if (!stream) openCamera();
  });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); openPhoto(e.dataTransfer.files[0]); });
  addEventListener('paste', e => { const f = [...(e.clipboardData ? e.clipboardData.files : [])][0]; if (f) openPhoto(f); });

  // ---- 귀퉁이 맞추기 ----
  function cornerCells(side) {
    const cells = B.cellsOf(side);
    return B.cornersOf(side).map(i => [cells[i].x, cells[i].z]);
  }
  // 사진 한가운데에 판을 놓았을 때의 귀퉁이 칸
  function cornersIn(w, h, side) {
    const src = cornerCells(side), bw = src[1][0] * 2, bh = src[2][1] * 2, k = 0.66 * Math.min(w / bw, h / bh);
    return src.map(([x, z]) => [w / 2 + x * k, h / 2 + z * k]);
  }
  function resetCorners() { photo.corners = cornersIn(photo.canvas.width, photo.canvas.height, photo.side); }
  const homography = () => V.homography(cornerCells(photo.side), photo.corners);

  const ZOOM = 6;
  let look = { z: 1, x: 0, y: 0 }; // 사진을 몇 배로, 어느 화소를 가운데에 두고 보는지
  let place = null; // 화면에 놓인 사진의 위치 { x, y, k }
  function resetLook() { look = { z: 1, x: photo.canvas.width / 2, y: photo.canvas.height / 2 }; }
  function drawAlign() {
    if ($('align').hidden) return;
    const box = $('stage').getBoundingClientRect(), c = $('photo'), dpr = Math.min(2, devicePixelRatio || 1);
    const { width: w, height: h } = photo.canvas, k = look.z * Math.min((box.width - 24) / w, (box.height - 24) / h);
    look.x = clampTo(look.x, w); look.y = clampTo(look.y, h);
    place = { x: box.width / 2 - look.x * k, y: box.height / 2 - look.y * k, k };
    $('zoomIn').disabled = look.z >= ZOOM; $('zoomOut').disabled = look.z <= 1;
    Object.assign(c.style, { left: '0', top: '0', width: box.width + 'px', height: box.height + 'px' });
    c.width = box.width * dpr; c.height = box.height * dpr;
    const x = c.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.drawImage(photo.canvas, place.x, place.y, w * k, h * k);
    x.translate(place.x, place.y); x.scale(k, k);
    drawGrid(x, 1 / k);
    [...$('dots').children].forEach((d, i) => {
      d.style.left = place.x + photo.corners[i][0] * k + 'px';
      d.style.top = place.y + photo.corners[i][1] * k + 'px';
    });
  }
  // 마주 보는 변의 길이가 많이 다르면 비스듬히 찍은 사진이다. 맞추는 중에 알리면 화면이 밀리므로 읽은 뒤에 알린다.
  function isTilted(c4) {
    const len = (a, b) => Math.hypot(c4[a][0] - c4[b][0], c4[a][1] - c4[b][1]) + 1, lean = (a, b) => Math.min(a, b) / Math.max(a, b);
    return Math.min(lean(len(0, 1), len(3, 2)), lean(len(0, 3), len(1, 2))) <= 0.8;
  }
  function drawGrid(x, unit, side = photo.side, corners = photo.corners) {
    const H = V.homography(cornerCells(side), corners);
    x.lineJoin = 'round';
    for (const [style, width] of [['#000a', 4.5], ['#fff', 2]]) {
      x.strokeStyle = style; x.lineWidth = width * unit;
      for (const p of B.cellsOf(side)) {
        x.beginPath();
        for (let i = 0; i < 6; i++) x.lineTo(...V.apply(H, p.x + 0.94 * Math.cos(i * Math.PI / 3), p.z + 0.94 * Math.sin(i * Math.PI / 3)));
        x.closePath(); x.stroke();
      }
    }
  }
  // 손가락에 가려지는 곳을 크게 보여 준다
  function drawLoupe(i) {
    const l = $('loupe'), x = l.getContext('2d'), n = l.width, [px, py] = photo.corners[i], zoom = Math.max(1.25, 2.2 / look.z) * place.k;
    l.hidden = false;
    const [sx, sy] = [place.x + px * place.k, place.y + py * place.k], near = sx < 190 && sy < 190;
    l.style.left = near ? 'auto' : '12px'; l.style.right = near ? '12px' : 'auto';
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.fillStyle = '#2c1d15'; x.fillRect(0, 0, n, n);
    x.translate(n / 2, n / 2); x.scale(zoom, zoom); x.translate(-px, -py);
    x.drawImage(photo.canvas, 0, 0);
    drawGrid(x, 1 / zoom);
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.fillStyle = '#fdbe0b'; x.beginPath(); x.arc(n / 2, n / 2, 4, 0, 7); x.fill();
  }
  // 사진 확대와 이동. 점을 끄는 중에 둘째 손가락이 닿으면 점은 제자리로 돌리고 확대로 바꾼다.
  const fingers = new Map();
  let dropDot = null, pinch = null;
  const local = e => { const b = $('stage').getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  // 화면의 점 at에 있던 사진 화소가 to로 오도록 옮기며 z배로 맞춘다
  function lookAt(z, at, to = at) {
    const box = $('stage').getBoundingClientRect(), px = (at[0] - place.x) / place.k, py = (at[1] - place.y) / place.k;
    const next = clampTo(z - 1, ZOOM - 1) + 1, k = place.k * next / look.z;
    // 끝까지 줄이면 사진 전체가 가운데로 돌아온다
    if (z < 1 || (next === 1 && look.z > 1)) { resetLook(); drawAlign(); return; }
    look = { z: next, x: px - (to[0] - box.width / 2) / k, y: py - (to[1] - box.height / 2) / k };
    drawAlign();
  }
  const spread = () => { const [a, b] = [...fingers.values()]; return { mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], gap: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 }; };
  $('stage').addEventListener('pointerdown', e => {
    if (e.target.closest('.zoom') || e.button > 0 || fingers.size > 1) return;
    if (!e.target.closest('#dots')) $('stage').setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, local(e));
    if (fingers.size === 2) { if (dropDot) dropDot(); pinch = spread(); }
  });
  $('stage').addEventListener('pointermove', e => {
    const old = fingers.get(e.pointerId);
    if (!old) return;
    const now = local(e);
    fingers.set(e.pointerId, now);
    if (fingers.size === 2) {
      const s = spread();
      lookAt(look.z * s.gap / pinch.gap, pinch.mid, s.mid);
      pinch = s;
    } else if (!dropDot) lookAt(look.z, old, now);
  });
  for (const t of ['pointerup', 'pointercancel']) $('stage').addEventListener(t, e => { fingers.delete(e.pointerId); });
  $('stage').addEventListener('wheel', e => {
    e.preventDefault();
    lookAt(look.z * Math.exp(-clampTo(e.deltaY * (e.deltaMode ? 30 : 1) + 200, 400) * 0.002 + 0.4), local(e));
  }, { passive: false });
  const zoomBy = f => { const b = $('stage').getBoundingClientRect(); lookAt(look.z * f, [b.width / 2, b.height / 2]); };
  $('zoomIn').addEventListener('click', () => zoomBy(1.5));
  $('zoomOut').addEventListener('click', () => zoomBy(1 / 1.5));

  const clampTo = (v, max) => Math.min(max, Math.max(0, v));
  ['왼쪽 위', '오른쪽 위', '오른쪽 아래', '왼쪽 아래'].forEach((name, i) => {
    const d = document.createElement('button');
    d.setAttribute('aria-label', name + ' 귀퉁이 칸');
    let grab = null, from = null;
    const move = (x, y) => {
      photo.corners[i] = [clampTo(x, photo.canvas.width), clampTo(y, photo.canvas.height)];
      photo.moved = true;
      drawAlign();
    };
    d.addEventListener('pointerdown', e => {
      if (fingers.size) return;
      d.setPointerCapture(e.pointerId);
      from = photo.corners[i];
      dropDot = () => { photo.corners[i] = from; letGo(); drawAlign(); };
      grab = [photo.corners[i][0] - e.clientX / place.k, photo.corners[i][1] - e.clientY / place.k];
      drawLoupe(i);
    });
    d.addEventListener('pointermove', e => { if (grab) { move(grab[0] + e.clientX / place.k, grab[1] + e.clientY / place.k); drawLoupe(i); } });
    const letGo = () => { grab = dropDot = null; $('loupe').hidden = true; };
    for (const t of ['pointerup', 'pointercancel']) d.addEventListener(t, () => { if (grab) letGo(); });
    d.addEventListener('keydown', e => {
      const s = (e.shiftKey ? 10 : 2) / place.k, v = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key];
      if (v) { e.preventDefault(); move(photo.corners[i][0] + v[0], photo.corners[i][1] + v[1]); }
    });
    $('dots').append(d);
  });
  const alignSize = new ResizeObserver(drawAlign);
  alignSize.observe($('stage'));

  function sideButtons(root, onPick) {
    for (const [id, l] of Object.entries(B.LAYOUTS)) {
      const b = document.createElement('button');
      b.dataset.side = id; b.title = l.note;
      const icon = el('svg', { viewBox: '-5.6 -5 11.2 10', 'aria-hidden': 'true' });
      for (const p of B.cellsOf(id)) el('path', { d: hexPath(p, 0.86) }, icon);
      b.append(icon, l.label);
      b.addEventListener('click', () => onPick(id));
      root.append(b);
    }
  }
  sideButtons($('sides'), side => { photo.side = side; resetCorners(); press($('sides'), b => b.dataset.side === side); drawAlign(); });
  sideButtons($('sidesCamera'), side => { cameraSide = side; press($('sidesCamera'), b => b.dataset.side === side); drawGuide(); });
  function openAlign() {
    fingers.clear(); dropDot = null;
    $('toast').classList.remove('on');
    show('align');
    press($('sides'), b => b.dataset.side === photo.side);
    drawAlign();
  }
  $('turn').addEventListener('click', () => { const c = photo.corners; photo.corners = [c[1], c[2], c[3], c[0]]; drawAlign(); });
  $('alignBack').addEventListener('click', () => { photo = null; show('watch'); });
  $('read').addEventListener('click', () => {
    const cells = B.cellsOf(photo.side), H = homography();
    const read = V.readBoard(photo.data, H, cells), got = read.cells;
    photo.at = read.at;
    photo.tall = got.some(g => g.h);
    draft = {
      side: photo.side, fixed: {}, conf: got.map(g => g.conf),
      cells: got.map((g, i) => B.normalize({ k: g.k, h: g.h || undefined, a: g.cube ? B.defaultAnimal(g.k, i) : null })),
    };
    photo.flat = flatten(H, photo);
    openEdit();
  });

  // 사진 속 게임판을 위에서 본 모양으로 펴서 수정 화면과 변신 장면의 바닥에 쓴다
  function flatten(H, photo) {
    const n = 1024, R = HScene.VIEW, c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = c.height = n;
    x.putImageData(new ImageData(V.rectify(photo.data, H, { x0: -R, z0: -R, x1: R, z1: R }, n, n), n, n), 0, 0);
    const cells = B.cellsOf(photo.side), k = n / (2 * R);
    const w = (Math.max(...cells.map(p => p.x)) + 1.5) * k, h = (Math.max(...cells.map(p => p.z)) + 1.4) * k;
    x.globalCompositeOperation = 'destination-in';
    x.filter = 'blur(14px)';
    x.fillRect(n / 2 - w, n / 2 - h, w * 2, h * 2);
    return c;
  }

  // ---- 칸 고치기 ----
  const label = c => (B.KINDS[c.k].max > 1 ? `${B.KINDS[c.k].land} ${c.h}단` : B.KINDS[c.k].land);

  function openEdit() {
    history = [];
    picked = Math.max(0, draft.conf.findIndex(c => c < UNSURE));
    show('edit');
    drawBoard();
    drawPanel();
  }
  function drawBoard() {
    const svg = $('board'), cells = B.cellsOf(draft.side), flat = photo && photo.flat;
    const hx = Math.max(...cells.map(p => p.x)) + 1.25, hz = Math.max(...cells.map(p => p.z)) + 1.15;
    svg.replaceChildren();
    svg.setAttribute('viewBox', `${-hx} ${-hz} ${hx * 2} ${hz * 2}`);
    if (flat) {
      const R = HScene.VIEW;
      shown = shown && shown.of === flat ? shown : { of: flat, url: flat.toDataURL('image/png') };
      el('image', { href: shown.url, x: -R, y: -R, width: R * 2, height: R * 2 }, svg);
    }
    cells.forEach((p, i) => {
      const c = draft.cells[i], unsure = draft.conf[i] < UNSURE, color = B.KINDS[c.k].color;
      const g = el('g', { tabindex: 0, role: 'button', 'data-i': i, 'aria-label': `${p.c + 1}번째 줄 ${p.r + 1}번째 칸, ${label(c)}${c.a ? ', ' + B.ANIMALS[c.a] : ''}${unsure ? ', 확인 필요' : ''}`, 'aria-pressed': i === picked }, svg);
      g.setAttribute('class', (unsure ? 'unsure ' : '') + (i === picked ? 'picked' : ''));
      el('path', { d: hexPath(p, 0.96), fill: flat ? '#0000' : color }, g);
      el('path', { d: hexPath(p, 0.86), class: 'edge' }, g);
      el('path', { d: hexPath(p, 0.86), class: 'ring', stroke: color }, g);
      const text = label(c) + (unsure ? '?' : ''), w = 0.24 * text.replace(/[ ?\d]/g, '').length + 0.14 * (text.match(/[ ?\d]/g) || []).length + 0.2;
      const y = p.z + (c.a ? 0.18 : 0.36);
      el('rect', { x: p.x - w / 2, y: y - 0.17, width: w, height: 0.34, rx: 0.11, class: 'tag' }, g);
      el('text', { x: p.x, y: y + 0.085 }, g).textContent = text;
      if (c.a) {
        const name = B.ANIMALS[c.a], aw = 0.24 * name.length + 0.2;
        el('rect', { x: p.x - aw / 2, y: y + 0.2, width: aw, height: 0.33, rx: 0.11, fill: '#f08a1c' }, g);
        el('text', { x: p.x, y: y + 0.45, style: 'fill:#2b1500' }, g).textContent = name;
      }
    });
  }
  function drawPanel() {
    const c = draft.cells[picked], p = B.cellsOf(draft.side)[picked], unsure = draft.conf.filter(v => v < UNSURE).length;
    const stacked = draft.cells.some(o => B.KINDS[o.k].max > 1);
    $('editT').textContent = photo ? '읽은 결과를 확인해 주세요' : '칸을 눌러 판을 꾸며 보세요';
    $('hint').textContent = !photo ? '칸을 고르고 지형을 정합니다. 고른 칸을 다시 누르면 높이가 바뀝니다.'
      : (unsure ? `${draft.cells.length}칸 중 ${unsure}칸은 확실하지 않아 노란색으로 표시했습니다. ` : '')
        + (stacked ? (photo.tall ? '높이는 보이는 옆면으로 짐작했습니다.' : '바로 위에서 찍어 높이를 알 수 없어 기본값을 넣었습니다.') + ' 고른 칸을 다시 누르면 높이가 바뀝니다.' : '틀린 칸을 눌러 고쳐 주세요.');
    $('tilt').hidden = !(photo && isTilted(photo.corners));
    $('cellName').textContent = `${p.c + 1}번째 줄 ${p.r + 1}번째 칸`;
    press($('kinds'), b => b.dataset.k === c.k);
    const { max } = B.KINDS[c.k], options = B.animalsFor(c.k);
    $('heightLine').hidden = max < 2;
    $('heights').replaceChildren(...Array.from({ length: max }, (_, i) => {
      const b = document.createElement('button');
      b.textContent = `${i + 1}단`;
      b.setAttribute('aria-pressed', String(c.h === i + 1));
      b.addEventListener('click', () => change({ h: i + 1 }));
      return b;
    }));
    $('animalLine').hidden = !options.length;
    $('animals').replaceChildren(...[null, ...options].map(a => {
      const b = document.createElement('button');
      b.textContent = a ? B.ANIMALS[a] : '없음';
      b.setAttribute('aria-pressed', String(c.a === a));
      b.addEventListener('click', () => change({ a }));
      return b;
    }));
    $('undo').disabled = !history.length;
    $('realign').hidden = !photo;
    $('sidesEdit').hidden = !!photo;
    press($('sidesEdit'), b => b.dataset.side === draft.side);
  }
  const copy = d => ({ side: d.side, cells: d.cells.map(c => ({ ...c })), conf: [...d.conf], fixed: { ...d.fixed } });
  function remember() { history.push(copy(draft)); if (history.length > 60) history.shift(); }
  function refresh(focus) {
    drawBoard(); drawPanel();
    if (focus) { const g = $('board').querySelector(`[data-i="${picked}"]`); if (g) g.focus({ preventScroll: true }); }
  }
  function change(part) {
    remember();
    const old = draft.cells[picked], newKind = part.k && part.k !== old.k;
    draft.cells[picked] = B.normalize(newKind ? { k: part.k, a: old.a } : { ...old, ...part });
    draft.conf[picked] = 1;
    draft.fixed[picked] = draft.cells[picked].k;
    if (newKind && photo) relearn();
    refresh();
  }
  // 고친 칸의 실제 색을 기준으로 손대지 않은 칸을 다시 읽는다
  function relearn() {
    let n = 0;
    V.readBoard(photo.data, null, B.cellsOf(draft.side), draft.fixed, photo.at).cells.forEach((g, i) => {
      if (draft.fixed[i]) return;
      draft.conf[i] = g.conf;
      if (g.k !== draft.cells[i].k) { n++; draft.cells[i] = B.normalize({ k: g.k, h: g.h || undefined, a: draft.cells[i].a }); }
    });
    if (n) toast(`고친 색에 맞춰 다른 ${n}칸도 다시 읽었습니다. 되돌리기로 취소할 수 있습니다.`);
  }
  function tap(i, focus) {
    if (i !== picked) { picked = i; refresh(focus); return; }
    const c = draft.cells[i], { max } = B.KINDS[c.k];
    if (max > 1) { change({ h: (c.h % max) + 1 }); if (focus) refresh(true); }
  }
  $('board').addEventListener('click', e => { const g = e.target.closest('[data-i]'); if (g) tap(+g.dataset.i); });
  $('board').addEventListener('keydown', e => {
    const g = e.target.closest('[data-i]');
    if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tap(+g.dataset.i, true); }
  });
  for (const [k, v] of Object.entries(B.KINDS)) {
    const b = document.createElement('button'), i = document.createElement('i');
    b.dataset.k = k; i.style.background = v.color;
    b.append(i, v.land);
    b.addEventListener('click', () => change({ k }));
    $('kinds').append(b);
  }
  const blank = side => ({ side, cells: B.cellsOf(side).map(() => B.normalize({ k: 'empty' })), conf: B.cellsOf(side).map(() => 1), fixed: {} });
  sideButtons($('sidesEdit'), side => { if (side === draft.side) return; remember(); draft = blank(side); picked = 0; refresh(); });
  $('undo').addEventListener('click', () => { draft = history.pop(); picked = Math.min(picked, draft.cells.length - 1); refresh(); });
  $('clear').addEventListener('click', () => { remember(); draft = blank(draft.side); draft.cells.forEach((c, i) => { draft.fixed[i] = c.k; }); refresh(); });
  $('realign').addEventListener('click', openAlign);
  $('editBack').addEventListener('click', () => { draft = null; photo = null; show('watch'); });
  $('make').addEventListener('click', () => {
    board = { side: draft.side, cells: draft.cells.map(B.normalize) };
    try { localStorage.setItem(KEY, JSON.stringify(board)); } catch { /* 저장하지 못해도 풍경은 보여 준다 */ }
    show('watch');
    // 사용자가 직접 눌러 시작했으므로 움직임 줄이기 설정이어도 변신을 보여 준다
    if (!playing) setPlaying(true);
    // 사진 없이 칸만 고쳤으면 같은 면의 지난 사진을 그대로 쓴다
    if (photo) snap = makeSnap(photo);
    else if (snap && snap.side !== board.side) snap = null;
    keepPhoto();
    showBoard();
    toast('우리가 만든 땅입니다. 끌어서 돌려 보세요.');
    draft = photo = null;
  });

  const hot = self.claude && self.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ board, mode: scene && scene.mode }));
  if (hot && hot.ready) hot.ready(start); else start(hot && hot.data);
}
