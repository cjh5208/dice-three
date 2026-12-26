/* game.js — 진행 흐름, 입력, 화면 요소. 규칙은 core.js, 그리기는 view.js 가 맡는다. */
(function () {
  'use strict';
  const { Board, COLS, ROWS } = DiceCore;
  const { stage, progress, facesOf } = DiceStages;
  const $ = id => document.getElementById(id);
  const HINT_MS = 7000, BUMPS = 3, REROLLS = 1, FINALE_MAX = 8;

  /* ---------- 저장 ---------- */
  const KEY = 'dice-three-v1';
  const save = Object.assign({ open: 1, stars: {}, muted: false, music: true, run: null, seenHelp: false, seenFaces: 6 }, (() => {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
  })());
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* 저장이 막힌 환경 */ } };

  const view = new DiceView($('board'));
  let board, st, left, moves, score, shown = 0, bumps, rerolls;
  let ready = false, busy = true, playing = false, aiming = false, hintAt = 0, picked = save.run ? save.run.n : save.open;

  /* ---------- 아이콘: 게임과 같은 그림을 작은 캔버스에 그린다 ---------- */
  function icon(v, sp, px) {
    const c = document.createElement('canvas'), d = Math.min(devicePixelRatio || 1, 3);
    c.width = c.height = px * d; c.style.width = c.style.height = px + 'px';
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.scale(px * d / 1.12, px * d / 1.12); g.translate(0.06, 0.06);
    view.drawDie(g, { id: 0, v, sp: sp || null, x: 0, y: 0, scale: 1, sx: 1, rot: 0, alpha: 1, flash: 0, lift: 0, tilt: 0 });
    return c;
  }
  const NAMES = { score: '점수', run: '스트레이트', same: '트리플', special: '특수 주사위 만들기' };
  function goalIcon(g) {
    if (g.type === 'score') return ['점수'];
    if (g.type === 'face') return [icon(g.v, null, 34)];
    if (g.type === 'run') return [3, 4, 5].map(v => icon(v, null, 26));
    if (g.type === 'same') return [4, 4, 4].map(v => icon(v, null, 26));
    return [icon(2, 'row', 32), icon(5, 'bomb', 32)];
  }

  /* ---------- 상태 표시 ---------- */
  function buildHud() {
    $('stageNo').textContent = '스테이지 ' + st.n;
    $('goals').parentNode.classList.toggle('many', st.goals.length > 1);
    $('goals').replaceChildren(...st.goals.map(g => {
      const li = document.createElement('li'), i = document.createElement('div'), n = document.createElement('span');
      i.className = 'icon'; i.append(...goalIcon(g)); n.className = 'left';
      li.title = NAMES[g.type] || g.v + ' 모으기';
      li.setAttribute('aria-label', li.title);
      li.append(i, n);
      return li;
    }));
    drawHud();
  }
  function drawHud() {
    [...$('goals').children].forEach((li, i) => {
      const text = left[i] > 0 ? left[i].toLocaleString() : '완료', n = li.lastChild;
      if (n.textContent !== text) {
        if (n.textContent) { li.classList.remove('tick'); void li.offsetWidth; li.classList.add('tick'); }
        n.textContent = text;
      }
      li.classList.toggle('done', left[i] <= 0);
      li.style.setProperty('--p', 1 - left[i] / st.goals[i].n);
    });
    $('moves').textContent = moves;
    $('moves').parentNode.classList.toggle('low', moves <= 3);
    $('nBump').textContent = bumps; $('nReroll').textContent = rerolls;
    $('btnBump').disabled = !bumps; $('btnReroll').disabled = !rerolls;
    $('btnBump').classList.toggle('on', aiming);
    $('btnBump').setAttribute('aria-pressed', aiming);
    $('board').classList.toggle('aim', aiming);
  }
  (function countUp() {
    if (score !== undefined && shown !== score) {
      shown += Math.ceil((score - shown) / 8);
      $('score').textContent = shown.toLocaleString();
    }
    requestAnimationFrame(countUp);
  })();

  // 목표에 보탬이 된 주사위가 빛이 되어 위쪽 목표로 날아간다
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function goalSources(g, x) {
    if (g.type === 'face') return x.cleared.filter(c => c.die.v === g.v);
    if (g.type === 'special') return x.jackpot ? [...x.created, x.groups.find(k => k.kind === 'run' && k.len >= 6).cells[2]] : x.created;
    if (g.type !== 'score') return x.groups.filter(k => k.kind === g.type).flatMap(k => k.cells);
    // 점수: 매치마다 하나씩, 특수 주사위로 터진 곳에서는 고르게 몇 개
    const matched = new Set(x.groups.flatMap(k => k.cells.map(p => p.r * COLS + p.c)));
    const blown = x.cleared.filter(p => !matched.has(p.r * COLS + p.c)), n = Math.min(blown.length, Math.max(2, 6 - x.groups.length));
    return [...x.groups.slice(0, 4).map(k => k.cells[1]), ...Array.from({ length: n }, (_, i) => blown[Math.floor(i * blown.length / n)])];
  }
  function flyToGoals(x, before) {
    if (still || !document.body.animate) return;
    st.goals.forEach((g, i) => {
      if (before[i] <= 0 || !progress(g, x)) return;
      const li = $('goals').children[i], b = li.getBoundingClientRect(), tx = b.left + b.width / 2, ty = b.top + b.height / 2;
      const from = goalSources(g, x);
      from.slice(0, 6).forEach((p, k) => {
        const o = document.createElement('i'), a = view.clientOf(p), v = g.type === 'score' ? 0 : p.v || (p.die ? p.die.v : 0);
        o.className = 'orb'; o.style.setProperty('--c', view.colorOf(v));
        document.body.append(o);
        const at = (px, py, z) => 'translate(' + px + 'px,' + py + 'px) scale(' + z + ')', side = (k % 2 ? 1 : -1) * (30 + k * 8);
        const fly = o.animate([{ transform: at(a.x, a.y, 0.5) }, { transform: at((a.x + tx) / 2 + side, (a.y + ty) / 2, 1.3), offset: 0.5 }, { transform: at(tx, ty, 0.6) }],
          { duration: 520, delay: k * 45, easing: 'ease-in', fill: 'both' });
        fly.onfinish = () => { o.remove(); li.classList.remove('hit'); void li.offsetWidth; li.classList.add('hit'); };
        fly.oncancel = () => o.remove();
      });
    });
  }
  const tip = t => { $('tip').textContent = t || ''; };

  function idle() { view.hint = null; hintAt = view.now + HINT_MS; }
  setInterval(() => {
    if (playing && !busy && !aiming && !view.hint && view.now > hintAt && !document.querySelector('dialog[open]'))
      view.hint = board.findMove();
  }, 500);

  /* ---------- 진행 ---------- */
  /*
   * 이어서 하기. 수를 둔 순간 연쇄가 끝난 뒤의 상태를 미리 저장하므로,
   * 연출 도중에 앱이 꺼져도 그 수의 결과부터 이어진다.
   */
  function saveRun(steps) {
    const rest = left.slice(); let total = score;
    for (const s of steps || []) {
      total += s.score;
      st.goals.forEach((g, i) => { rest[i] = Math.max(0, rest[i] - progress(g, s)); });
    }
    save.run = { n: st.n, sig: JSON.stringify(st), g: board.dump(), left: rest, moves, score: total, bumps, rerolls };
    store();
  }
  function clearRun() { save.run = null; store(); }
  // 저장된 판을 되살린다. 스테이지 구성이 바뀌었거나 데이터가 깨졌으면 버린다.
  function loadRun() {
    const r = save.run, count = x => Number.isInteger(x) && x >= 0;
    if (!r) return null;
    const s = Number.isInteger(r.n) && r.n >= 1 ? stage(r.n) : null;
    const b = s && r.sig === JSON.stringify(s) && [r.moves, r.score, r.bumps, r.rerolls].every(count) &&
      Array.isArray(r.left) && r.left.length === s.goals.length && r.left.every(count) ? Board.restore(r.g, s.faces) : null;
    if (!b) clearRun();
    return b;
  }

  async function startStage(n, resume) {
    const old = resume ? loadRun() : null, r = old ? save.run : null;
    st = stage(n); left = r ? r.left.slice() : st.goals.map(g => g.n);
    moves = r ? r.moves : st.moves; score = shown = r ? r.score : 0;
    bumps = r ? r.bumps : BUMPS; rerolls = r ? r.rerolls : REROLLS;
    aiming = false; playing = true; busy = true;
    $('score').textContent = score.toLocaleString();
    $('title').hidden = true; $('play').hidden = false;
    board = old || new Board(undefined, st.faces);
    view.selected = view.cursor = view.hint = null;
    view.dice.clear();
    buildHud(); resize(); tip('');
    if (!save.seenHelp) { save.seenHelp = true; store(); await openHelp(); }
    if (st.faces > save.seenFaces) { save.seenFaces = st.faces; store(); await openNewFace(st.faces); }
    const mine = board;
    await view.deal(board);
    if (board !== mine) return;
    $('board').focus({ preventScroll: true });
    if (old) { await settle(); return; }
    busy = false; idle();
    if (n === 1) tip('주사위를 옆으로 밀어 보세요. 3 4 5도 터집니다.');
  }

  // 계산된 단계를 재생하고 목표를 갱신한다. 도중에 판이 바뀌면(처음으로) false.
  async function play(steps, counts) {
    const mine = board;
    for (const s of steps) {
      await view.playStep(s, x => {
        if (board !== mine) return;
        const before = left.slice();
        score += x.score;
        if (counts) flyToGoals(x, before);
        if (counts) st.goals.forEach((g, i) => { left[i] = Math.max(0, left[i] - progress(g, x)); });
        drawHud();
      });
      if (board !== mine) return false;
    }
    return true;
  }

  async function settle() {
    const mine = board;
    if (left.every(x => x <= 0)) return win();
    if (moves <= 0) return lose();
    if (!board.findMove()) {
      tip('둘 곳이 없어서 판을 다시 굴렸습니다.');
      board.rerollAll(); saveRun();
      await view.rerollAll(board);
      if (board !== mine) return;
    }
    busy = false; idle();
  }

  async function trySwap(a, b) {
    if (busy || !playing || !view.dice.size) return;
    if (b.r < 0 || b.c < 0 || b.r >= ROWS || b.c >= COLS) return;
    busy = true; view.selected = null; view.hint = null; tip('');
    const mine = board, steps = board.swap(a, b);
    if (steps) { moves--; saveRun(steps); drawHud(); }
    await view.swap(a, b, !!steps);
    if (board !== mine) return;
    if (!steps) { busy = false; idle(); return; }
    if (await play(steps, true)) await settle();
  }

  async function useBump(p) {
    const d = board.at(p.r, p.c);
    if (d.sp === 'star') { tip('별 주사위에는 쓸 수 없습니다. 다른 주사위를 고르세요.'); Sfx.deny(); return; }
    busy = true; aiming = false; bumps--; view.hint = null; tip(''); drawHud();
    const mine = board, steps = board.bump(p);
    saveRun(steps);
    Sfx.click();
    await view.rollTo(d, 0, 1);
    if (board === mine && await play(steps, true)) await settle();
  }

  async function useReroll() {
    if (busy || !playing || !rerolls) return;
    busy = true; aiming = false; rerolls--; view.hint = view.selected = null; tip(''); drawHud();
    const mine = board;
    board.rerollAll(); saveRun();
    await view.rerollAll(board);
    if (board === mine) { busy = false; idle(); }
  }

  const starText = n => '★'.repeat(n) + (n < 3 ? '☆'.repeat(3 - n) : '');

  async function win() {
    const mine = board, spare = moves;
    const stars = spare >= st.moves * 0.35 ? 3 : spare >= st.moves * 0.15 ? 2 : 1;
    save.stars[st.n] = Math.max(save.stars[st.n] || 0, stars);
    save.open = Math.max(save.open, st.n + 1);
    clearRun();
    Sfx.win();
    view.celebrate('목표 달성!');
    await view.wait(1100);
    if (board !== mine) return;
    // 남은 수는 특수 주사위가 되어 터진다. 넘치는 수는 점수로 준다.
    const n = Math.min(FINALE_MAX, spare);
    score += (spare - n) * 500; moves = 0; drawHud();
    if (!await play(board.finale(n), false)) return;
    await view.wait(400);
    if (board !== mine) return;
    playing = false;
    result('스테이지 ' + st.n + ' 클리어', starText(stars), '점수 ' + score.toLocaleString() + (spare ? '\n남은 수 ' + spare + '개를 보너스로 바꿨습니다.' : ''),
      '다음 스테이지', () => startStage(st.n + 1));
  }

  function lose() {
    playing = false; clearRun();
    Sfx.lose();
    const rest = st.goals.map((g, i) => left[i] > 0 && (g.type === 'face' ? '눈 ' + g.v : NAMES[g.type]) + ' ' + left[i].toLocaleString())
      .filter(Boolean).join(', ');
    result('수를 다 썼습니다', '', '남은 목표: ' + rest, '다시 도전', () => startStage(st.n));
  }

  function result(title, stars, text, button, next) {
    $('resTitle').textContent = title;
    $('resStars').replaceChildren(...[...stars].map(c => { const b = document.createElement('b'); b.textContent = '★'; b.className = c === '★' ? 'got' : ''; return b; }));
    $('resStars').hidden = !stars; $('result').classList.toggle('won', !!stars);
    if (stars) $('resStars').setAttribute('role', 'img');
    if (stars) $('resStars').setAttribute('aria-label', '별 3개 중 ' + (stars.split('★').length - 1) + '개');
    $('resText').textContent = text; $('resText').style.whiteSpace = 'pre-line';
    $('resMain').textContent = button;
    $('resMain').onclick = () => { $('result').close(); next(); };
    $('result').showModal();
  }

  function home() {
    if ($('result').open) $('result').close();
    board = null; playing = false; busy = true; aiming = false;
    document.querySelectorAll('.orb').forEach(o => o.remove());
    view.dice.clear(); view.heat = 0; view.tweens = []; view.timers = []; view.fx = []; view.texts = []; view.particles = [];
    picked = Math.min(save.open, st ? Math.max(st.n, picked) : save.open);
    if (st && save.open === st.n + 1) picked = save.open;
    if (save.run) picked = save.run.n;
    $('play').hidden = true; $('title').hidden = false;
    drawPicker();
  }

  function drawPicker() {
    $('pickNo').textContent = '스테이지 ' + picked;
    $('pickFaces').textContent = '눈 1~' + facesOf(picked);
    $('pickStars').textContent = save.stars[picked] ? starText(save.stars[picked]) : starText(0);
    const run = save.run && save.run.n === picked ? save.run : null;
    if (run) $('pickStars').textContent = '남은 수 ' + run.moves + ', 점수 ' + run.score.toLocaleString();
    $('pickStars').classList.toggle('run', !!run);
    if (ready) $('btnStart').textContent = run ? '이어서 하기' : '시작';
    $('btnRestart').hidden = !run;
    $('prevStage').disabled = picked <= 1;
    $('nextStage').disabled = picked >= save.open;
  }

  function openHelp() {
    const d = $('help');
    d.showModal(); d.scrollTop = 0;
    return new Promise(r => d.addEventListener('close', r, { once: true }));
  }

  // 새 눈이 처음 나오는 스테이지에서 한 번만 보여 준다
  function openNewFace(v) {
    const d = $('newFace');
    $('nfTitle').textContent = '새 주사위 ' + v;
    $('nfDie').replaceChildren(icon(v, null, 104));
    $('nfRun').replaceChildren(...[v - 2, v - 1, v].map(x => icon(x, null, 40)));
    d.showModal();
    return new Promise(r => d.addEventListener('close', r, { once: true }));
  }

  /* ---------- 입력 ---------- */
  const canvas = $('board');
  let drag = null;
  canvas.addEventListener('pointerdown', e => {
    Sfx.unlock();
    if (busy || !playing) return;
    const p = view.cellAt(e.clientX, e.clientY);
    view.cursor = null;
    if (!p) { view.selected = null; return; }
    if (aiming) { useBump(p); return; }
    idle();
    const s = view.selected;
    if (s && Math.abs(s.r - p.r) + Math.abs(s.c - p.c) === 1) { trySwap(s, p); return; }
    drag = { p, x: e.clientX, y: e.clientY, again: s && s.r === p.r && s.c === p.c };
    view.selected = p;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* 이미 떨어진 포인터 */ }
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < view.cssU * 0.35) return;
    const { p } = drag; drag = null;
    trySwap(p, Math.abs(dx) > Math.abs(dy) ? { r: p.r, c: p.c + Math.sign(dx) } : { r: p.r + Math.sign(dy), c: p.c });
    view.selected = null;
  });
  canvas.addEventListener('pointerup', () => { if (drag && drag.again) view.selected = null; drag = null; });
  canvas.addEventListener('pointercancel', () => { drag = null; view.selected = null; });

  canvas.addEventListener('keydown', e => {
    const dir = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (!dir && e.key !== ' ' && e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault(); Sfx.unlock();
    if (busy || !playing) return;
    if (e.key === 'Escape') { view.selected = null; aiming = false; tip(''); drawHud(); return; }
    const cur = view.cursor || (view.cursor = view.selected || { r: ROWS >> 1, c: COLS >> 1 });
    idle();
    if (dir) {
      const to = { r: cur.r + dir[0], c: cur.c + dir[1] };
      if (to.r < 0 || to.c < 0 || to.r >= ROWS || to.c >= COLS) return;
      view.cursor = to;
      if (view.selected) trySwap(cur, to);
    } else if (aiming) useBump(cur);
    else view.selected = view.selected ? null : cur;
  });

  $('btnBump').onclick = () => {
    Sfx.unlock();
    if (busy || !playing || !bumps) return;
    aiming = !aiming; view.selected = view.hint = null; Sfx.click();
    tip(aiming ? '눈을 1 올릴 주사위를 고르세요. ' + st.faces + ' 다음은 1입니다.' : '');
    drawHud(); idle();
    if (aiming) canvas.focus({ preventScroll: true });
  };
  $('btnReroll').onclick = () => { Sfx.unlock(); useReroll(); };
  $('btnHelp').onclick = () => { $('menu').close(); openHelp(); };
  $('btnHelp2').onclick = openHelp;
  $('btnHome').onclick = $('resHome').onclick = home;
  $('btnStart').onclick = () => { Sfx.unlock(); startStage(picked, !!save.run && save.run.n === picked); };
  $('btnRestart').onclick = () => { Sfx.unlock(); clearRun(); startStage(picked); };
  $('prevStage').onclick = () => { picked--; drawPicker(); };
  $('nextStage').onclick = () => { picked++; drawPicker(); };
  document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });
  $('result').addEventListener('cancel', e => e.preventDefault());

  function drawSound() {
    for (const [id, on] of [['swMusic', save.music], ['swSfx', !save.muted]]) {
      $(id).setAttribute('aria-checked', on); $(id).lastElementChild.textContent = on ? '켬' : '끔';
    }
  }
  $('swMusic').onclick = () => { save.music = !save.music; Sfx.unlock(); Sfx.setMusic(save.music); store(); drawSound(); };
  $('swSfx').onclick = () => { save.muted = !save.muted; Sfx.unlock(); Sfx.setMuted(save.muted); store(); drawSound(); Sfx.click(); };
  $('btnMenu').onclick = $('btnMenu2').onclick = () => $('menu').showModal();

  function resize() {
    if ($('play').hidden) return;
    canvas.style.width = canvas.style.height = '0px';
    const b = $('boardWrap').getBoundingClientRect();
    view.fit(b.width, b.height);
  }
  addEventListener('resize', resize);
  // 아이폰은 손을 떼는 순간에만 소리를 켤 수 있다
  addEventListener('pointerup', () => Sfx.unlock());

  /* ---------- 시작 ---------- */
  Sfx.setMuted(save.muted); Sfx.setMusic(save.music); drawSound();
  loadRun(); picked = save.run ? save.run.n : save.open; drawPicker();
  view.load().then(() => {
    document.querySelectorAll('[data-dice]').forEach(el => {
      const list = el.dataset.dice.split(' ');
      el.append(...list.map(x => { const [v, sp] = x.split(':'); return icon(+v, sp, list.length > 3 ? 24 : 40); }));
    });
    view.start();
    ready = true; $('btnStart').disabled = false; drawPicker();
    if (new URLSearchParams(location.search).has('debug'))
      window.dice = { view, save, get board() { return board; }, get busy() { return busy; }, get left() { return left; }, get moves() { return moves; },
        set moves(n) { moves = n; drawHud(); }, set left(x) { left = x; drawHud(); }, trySwap };
  }).catch(err => { $('btnStart').textContent = err.message; });
})();
