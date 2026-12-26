/* game.js — 진행 흐름, 입력, 화면 요소. 규칙은 core.js, 그리기는 view.js 가 맡는다. */
(function () {
  'use strict';
  const { Board, COLS, ROWS } = DiceCore;
  const { stage, progress, kindsOf } = DiceStages;
  const Ranks = DiceRanks, Online = DiceOnline, Replay = DiceReplay;
  const $ = id => document.getElementById(id);
  const HINT_MS = 7000, { BUMPS, REROLLS } = Replay;

  /* ---------- 저장 ---------- */
  const KEY = 'dice-three-v1';
  const save = Object.assign({ open: 1, stars: {}, muted: false, music: true, run: null, seenHelp: false, seenBlocks: [], ranks: {}, initials: '' }, (() => {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
  })());
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* 저장이 막힌 환경 */ } };

  const view = new DiceView($('board'));
  let board, st, left, moves, score, shown = 0, bumps, rerolls;
  let seed = 0, log = null;           // 판 번호와 둔 수. 서버가 이것으로 점수를 확인한다. log 가 null 이면 온라인에 올릴 수 없는 판이다.
  let ready = false, busy = true, playing = false, aiming = false, hintAt = 0, picked = save.run ? save.run.n : save.open;

  /* ---------- 아이콘: 게임과 같은 그림을 작은 캔버스에 그린다 ---------- */
  function icon(v, sp, px, ob) {
    const c = document.createElement('canvas'), d = Math.min(devicePixelRatio || 1, 3);
    c.width = c.height = px * d; c.style.width = c.style.height = px + 'px';
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.scale(px * d / 1.12, px * d / 1.12); g.translate(0.06, 0.06);
    view.drawDie(g, { id: 0, v, sp: sp || null, ob: ob || null, x: 0, y: 0, scale: 1, sx: 1, rot: 0, alpha: 1, flash: 0, lift: 0, tilt: 0 });
    return c;
  }
  const NAMES = { score: '점수', run: '스트레이트', same: '트리플', special: '특수 주사위 만들기', ice: '얼음 녹이기', lock: '자물쇠 열기', stone: '돌 깨기' };
  const BLOCKS = {
    ice: { name: '얼음 주사위', v: 3, text: '옮길 수 없고 매치도 안 됩니다. 옆에서 주사위를 터트리면 녹아서 보통 주사위가 됩니다.', tip: '얼음은 못 옮깁니다. 옆에서 터트려 녹이세요.' },
    lock: { name: '자물쇠 주사위', v: 5, text: '옮길 수 없지만 매치는 됩니다. 옆의 주사위를 움직여 같이 터트리세요.', tip: '자물쇠는 못 옮깁니다. 매치에 넣어 터트리세요.' },
    stone: { name: '돌 주사위', v: 0, text: '옮길 수 없고 눈도 없습니다. 옆에서 두 번 터트리면 깨집니다.', tip: '돌은 못 옮깁니다. 옆에서 두 번 터트리세요.' }
  };
  const blockOf = ob => BLOCKS[ob === 'crack' ? 'stone' : ob];
  function goalIcon(g) {
    if (g.type === 'score') return ['점수'];
    if (g.type === 'face') return [icon(g.v, null, 34)];
    if (g.type === 'run') return [3, 4, 5].map(v => icon(v, null, 26));
    if (BLOCKS[g.type]) return [icon(BLOCKS[g.type].v, null, 34, g.type)];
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
    if (BLOCKS[g.type]) return x.broken.filter(b => b.kind === g.type);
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
    save.run = { n: st.n, sig: sigOf(st), g: board.dump(), left: rest, moves, score: total, bumps, rerolls, seed, log: log && log.slice() };
    store();
  }
  // 스테이지 구성이 그대로인지 알아보는 표시. 방해 주사위가 없던 예전 저장(faces 가 있다)도 같은 구성이면 이어진다.
  const sigOf = s => JSON.stringify([s.n, s.faces || 6, s.moves, s.goals, s.blocks || []]);
  const sameSig = (sig, s) => {
    if (sig === sigOf(s)) return true;
    try { return sigOf(JSON.parse(sig)) === sigOf(s); } catch { return false; }
  };
  function clearRun() { save.run = null; store(); }
  // 저장된 판을 되살린다. 스테이지 구성이 바뀌었거나 데이터가 깨졌으면 버린다.
  function loadRun() {
    const r = save.run, count = x => Number.isInteger(x) && x >= 0;
    if (!r) return null;
    const s = Number.isInteger(r.n) && r.n >= 1 ? stage(r.n) : null;
    const b = s && sameSig(r.sig, s) && [r.moves, r.score, r.bumps, r.rerolls].every(count) &&
      Array.isArray(r.left) && r.left.length === s.goals.length && r.left.every(count) ? Board.restore(r.g) : null;
    if (!b) { clearRun(); return null; }
    // 처음부터 다시 두어 똑같은 판이 나오면 난수까지 이어진 그 판을 쓴다. 안 맞으면(이전 버전의 저장 등) 이 기기 랭킹에만 올린다.
    const same = x => x && x.state === 'play' && x.moves === r.moves && x.score === r.score && x.bumps === r.bumps && x.rerolls === r.rerolls &&
      JSON.stringify([x.left, x.board.dump()]) === JSON.stringify([r.left, r.g]);
    for (const open of [true, false]) {
      const x = Replay.replay(r.n, r.seed, r.log, open);
      if (same(x)) return { board: x.board, log: r.log.slice() };
    }
    return { board: b, log: null };
  }

  async function startStage(n, resume) {
    const back = resume ? loadRun() : null, old = back && back.board, r = old ? save.run : null;
    seed = r ? r.seed : crypto.getRandomValues(new Uint32Array(1))[0]; log = r ? back.log : [];
    st = stage(n); left = r ? r.left.slice() : st.goals.map(g => g.n);
    moves = r ? r.moves : st.moves; score = shown = r ? r.score : 0;
    bumps = r ? r.bumps : BUMPS; rerolls = r ? r.rerolls : REROLLS;
    aiming = false; playing = true; busy = true;
    $('score').textContent = score.toLocaleString();
    $('title').hidden = true; $('play').hidden = false; DiceLobby.stop();
    board = old || new Board(seed, st.blocks);
    view.selected = view.cursor = view.hint = null;
    view.dice.clear();
    buildHud(); resize(); tip('');
    if (!save.seenHelp) { save.seenHelp = true; store(); await openHelp(); }
    const fresh = kindsOf(n).filter(k => !save.seenBlocks.includes(k));
    if (fresh.length) { save.seenBlocks = [...save.seenBlocks, ...fresh]; store(); await openNewBlock(fresh); }
    const mine = board;
    await view.deal(board);
    if (board !== mine) return;
    $('board').focus({ preventScroll: true });
    if (old) { await settle(); return; }
    busy = false; idle();
    if (n === 1) tip('주사위를 옆으로 밀어 보세요. 3 4 5도 터집니다.');
  }

  // 계산된 단계를 재생하고 목표를 갱신한다. 도중에 판이 바뀌면(로비로 가기) false.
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
    const stuck = [a, b].find(p => board.at(p.r, p.c).ob);
    if (stuck) {
      view.selected = null; idle(); view.shiver(stuck); Sfx.deny(); tip(blockOf(board.at(stuck.r, stuck.c).ob).tip);
      return;
    }
    busy = true; view.selected = null; view.hint = null; tip('');
    const mine = board, steps = board.swap(a, b);
    if (steps) { moves--; if (log) log.push(Replay.code.swap(a, b)); saveRun(steps); drawHud(); }
    await view.swap(a, b, !!steps);
    if (board !== mine) return;
    if (!steps) { busy = false; idle(); return; }
    if (await play(steps, true)) await settle();
  }

  async function useBump(p) {
    const d = board.at(p.r, p.c);
    if (!board.val(p.r, p.c)) { tip((d.ob ? blockOf(d.ob).name : '별 주사위') + '에는 쓸 수 없습니다. 다른 주사위를 고르세요.'); Sfx.deny(); return; }
    busy = true; aiming = false; bumps--; view.hint = null; tip(''); drawHud();
    const mine = board, steps = board.bump(p);
    if (log) log.push(Replay.code.bump(p));
    saveRun(steps);
    Sfx.click();
    await view.rollTo(d, 0, 1);
    if (board === mine && await play(steps, true)) await settle();
  }

  async function useReroll() {
    if (busy || !playing || !rerolls) return;
    busy = true; aiming = false; rerolls--; view.hint = view.selected = null; tip(''); drawHud();
    const mine = board;
    board.rerollAll(); if (log) log.push(Replay.code.reroll()); saveRun();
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
    // 남은 수는 특수 주사위가 되어 터진다. 넘치는 수는 점수로 준다.
    // 연출을 보다가 나가도 기록이 남도록 최종 점수를 먼저 계산해 랭킹에 올린다.
    const { steps, extra, total } = Replay.finish(board, spare, score);
    const place = addRank(st.n, total), run = log && { stage: st.n, seed, log: log.slice(), score: total };
    const asked = run ? Online.top(st.n) : Promise.resolve(null);
    Sfx.win();
    view.celebrate('목표 달성!');
    await view.wait(1100);
    if (board !== mine) return;
    score += extra; moves = 0; drawHud();
    if (!await play(steps, false)) return;
    const top = await Promise.race([Promise.all([asked, view.wait(400)]).then(x => x[0]), view.wait(1500).then(() => null)]);
    if (board !== mine) return;
    playing = false;
    result('스테이지 ' + st.n + ' 클리어', starText(stars), '점수 ' + score.toLocaleString() + (spare ? '\n남은 수 ' + spare + '개를 보너스로 바꿨습니다.' : ''),
      '다음 스테이지', () => startStage(st.n + 1), { n: st.n, place, total, run, top });
  }

  function lose() {
    playing = false; clearRun();
    Sfx.lose();
    const rest = st.goals.map((g, i) => left[i] > 0 && (g.type === 'face' ? '눈 ' + g.v : NAMES[g.type]) + ' ' + left[i].toLocaleString())
      .filter(Boolean).join(', ');
    result('수를 다 썼습니다', '', '남은 목표: ' + rest, '다시 도전', () => startStage(st.n));
  }

  /* ---------- 랭킹 ---------- */
  const ranksOf = n => Ranks.clean((save.ranks || {})[n]);
  function addRank(n, total) {
    if (!save.ranks || typeof save.ranks !== 'object') save.ranks = {};
    const { list, place } = Ranks.add(save.ranks[n], save.initials, total);
    if (place >= 0) { save.ranks[n] = list; store(); }
    return place;
  }
  function drawRanks(ol, list, mine) {
    ol.replaceChildren(...Array.from({ length: Ranks.PLACES }, (_, i) => {
      const li = document.createElement('li'), r = list[i];
      [i + 1 + '등', r ? r.name : '비어 있음', r ? r.score.toLocaleString() : ''].forEach((t, k) => {
        const e = document.createElement(k === 1 ? 'b' : 'span'); e.textContent = t; li.append(e);
      });
      li.classList.toggle('empty', !r); li.classList.toggle('mine', i === mine);
      return li;
    }));
  }
  let rankAt = 1, rankTab = Online.on ? 'online' : 'local', entry = null, shownRec = null;
  function openRanks(n) {
    rankAt = Math.max(1, Math.min(save.open, n));
    $('rankStage').textContent = '스테이지 ' + rankAt;
    $('rankPrev').disabled = rankAt <= 1; $('rankNext').disabled = rankAt >= save.open;
    $('rankTabs').hidden = !Online.on;
    $('tabOnline').setAttribute('aria-pressed', rankTab === 'online'); $('tabLocal').setAttribute('aria-pressed', rankTab === 'local');
    if (!$('ranks').open) $('ranks').showModal();
    if (rankTab === 'local') {
      drawRanks($('rankList'), ranksOf(rankAt), -1);
      $('rankNote').textContent = '스테이지를 클리어한 점수만 오르고, 이 기기에 저장됩니다.';
      return;
    }
    drawRanks($('rankList'), [], -1); $('rankList').classList.add('loading');
    $('rankNote').textContent = '불러오는 중';
    const at = rankAt;
    Online.top(at).then(list => {
      if (at !== rankAt || rankTab !== 'online') return;      // 그사이 다른 스테이지로 넘겼다
      $('rankList').classList.remove('loading');
      if (list) drawRanks($('rankList'), list, -1);
      $('rankNote').textContent = list ? '모든 사람의 기록입니다. 한 사람은 가장 높은 점수 하나만 오릅니다.' : '지금은 불러올 수 없습니다. 인터넷 연결을 확인하고 다시 열어 주세요.';
    });
  }
  $('tabOnline').onclick = () => { rankTab = 'online'; openRanks(rankAt); };
  $('tabLocal').onclick = () => { rankTab = 'local'; $('rankList').classList.remove('loading'); openRanks(rankAt); };
  // 결과 창의 순위표. 온라인 순위를 알면 그것을, 모르면 이 기기 순위를 보여 준다.
  function drawResult(rec, name) {
    const known = rec.top && Ranks.add(rec.top, name, rec.total);
    $('resRankTitle').textContent = known ? '온라인 랭킹' : '이 기기 랭킹'; $('resRankTitle').hidden = !Online.on;
    if (known) drawRanks($('resRanks'), known.list, known.place); else drawRanks($('resRanks'), ranksOf(rec.n), rec.place);
  }
  // 이 기기 기록은 이미 올려 두었으니 이름만 바꾼다. 치는 대로 저장된다.
  function nameRank() {
    if (!entry) return;
    const name = Ranks.initials($('rankName').value);
    if (entry.place >= 0) { const list = ranksOf(entry.n); list[entry.place].name = name; save.ranks[entry.n] = Ranks.clean(list); }
    if (name) save.initials = name;
    store(); drawResult(entry, name); drawButtons();
  }
  // 입력칸이 열려 있을 때 넘어가면 기록도 함께 올라간다는 것을 버튼에 적어 준다
  function drawButtons() {
    const also = entry && Ranks.initials($('rankName').value) ? '기록하고 ' : '';
    $('resMain').textContent = also + $('resMain').dataset.text; $('resHome').textContent = also + '로비로 가기';
  }
  function commitRank() {
    const rec = entry, name = Ranks.initials($('rankName').value);
    if (!rec) return;
    nameRank(); entry = null; $('rankForm').hidden = true; drawButtons();
    if (!name || !rec.send) return;
    $('resNote').textContent = '온라인 랭킹에 올리는 중';
    Online.submit(rec.run, name).then(r => {
      if (shownRec !== rec) return;             // 이미 다른 판의 결과를 보고 있다
      if (r.state === 'ok') { $('resRankTitle').textContent = '온라인 랭킹'; drawRanks($('resRanks'), r.list, r.place); }
      $('resNote').textContent = r.state === 'wait' ? '지금은 연결되지 않아 나중에 자동으로 올립니다.'
        : r.state === 'no' ? (r.error === 'rules' ? '새 버전이 나와서 온라인에는 올리지 못했습니다. 앱을 닫았다가 다시 열어 주세요.' : '온라인 랭킹에 올리지 못했습니다. 이 기기 랭킹에는 남아 있습니다.')
          : r.kept ? name + '의 더 높은 기록이 이미 있습니다.' : r.place < 0 ? '그사이 다른 기록에 밀려 3등 안에 들지 못했습니다.' : '온라인 ' + (r.place + 1) + '등에 올랐습니다!';
    });
  }
  $('rankName').addEventListener('input', e => {
    // 한글은 조합이 끝난 뒤에 줄여야 글자가 깨지지 않는다
    if (!e.isComposing && $('rankName').value !== Ranks.initials($('rankName').value)) $('rankName').value = Ranks.initials($('rankName').value);
    nameRank();
  });
  $('rankName').addEventListener('compositionend', () => { $('rankName').value = Ranks.initials($('rankName').value); nameRank(); });
  $('rankForm').addEventListener('submit', e => {
    e.preventDefault();
    if (!Ranks.initials($('rankName').value)) { $('rankName').focus(); return; }
    commitRank();
    Sfx.unlock(); Sfx.make(); $('resMain').focus();
  });
  $('btnRanks').onclick = () => openRanks(picked);
  $('btnRanks2').onclick = () => { $('menu').close(); openRanks($('play').hidden ? picked : st.n); };
  $('rankPrev').onclick = () => openRanks(rankAt - 1);
  $('rankNext').onclick = () => openRanks(rankAt + 1);

  function result(title, stars, text, button, next, rec) {
    // 온라인 등수는 순위표를 받아 왔을 때만 안다. 못 받았으면 이 기기 순위에 든 기록만 나중에 올려 본다.
    const online = rec && rec.top ? Ranks.add(rec.top, '', rec.total).place : -1, ranked = !!rec && (rec.place >= 0 || online >= 0);
    if (rec) rec.send = !!rec.run && Online.on && (online >= 0 || !rec.top);
    shownRec = rec || null; entry = ranked ? rec : null;
    $('resNote').textContent = !ranked ? '' : rec.send ? '이니셜과 점수는 온라인 랭킹에서 누구나 볼 수 있습니다.'
      : Online.on && !rec.run ? '이전 버전에서 시작한 판이라 이 기기 랭킹에만 남습니다.' : '';
    $('resRankTitle').hidden = true;
    $('rankForm').hidden = !ranked; $('resRanks').hidden = !stars;
    if (ranked) {
      $('rankPlace').textContent = online >= 0 ? '온라인 ' + (online + 1) + '등!' : (Online.on ? '이 기기 ' : '') + (rec.place + 1) + '등 기록!';
      $('rankName').value = save.initials;
    }
    if (rec) drawResult(rec, save.initials);
    $('resTitle').textContent = title;
    $('resStars').replaceChildren(...[...stars].map(c => { const b = document.createElement('b'); b.textContent = '★'; b.className = c === '★' ? 'got' : ''; return b; }));
    $('resStars').hidden = !stars; $('result').classList.toggle('won', !!stars);
    if (stars) $('resStars').setAttribute('role', 'img');
    if (stars) $('resStars').setAttribute('aria-label', '별 3개 중 ' + (stars.split('★').length - 1) + '개');
    $('resText').textContent = text; $('resText').style.whiteSpace = 'pre-line';
    $('resMain').dataset.text = button; drawButtons();
    $('resMain').onclick = () => { commitRank(); $('result').close(); next(); };
    $('result').showModal(); $('result').scrollTop = 0;
    if (ranked && !save.initials) $('rankName').focus({ preventScroll: true });     // 이름이 있으면 자판을 띄우지 않는다
  }

  function home() {
    if ($('result').open) $('result').close();
    board = null; playing = false; busy = true; aiming = false;
    document.querySelectorAll('.orb').forEach(o => o.remove());
    view.dice.clear(); view.heat = 0; view.tweens = []; view.timers = []; view.fx = []; view.texts = []; view.particles = [];
    picked = Math.min(save.open, st ? Math.max(st.n, picked) : save.open);
    if (st && save.open === st.n + 1) picked = save.open;
    if (save.run) picked = save.run.n;
    $('play').hidden = true; $('title').hidden = false; DiceLobby.start();
    drawPicker();
  }

  function drawPicker() {
    $('pickNo').textContent = '스테이지 ' + picked;
    const kinds = kindsOf(picked);
    $('pickBlocks').replaceChildren(...kinds.map(k => ready ? icon(BLOCKS[k].v, null, 26, k) : ''));
    $('pickBlocks').setAttribute('aria-label', kinds.map(k => BLOCKS[k].name).join(', ')); $('pickBlocks').hidden = !kinds.length;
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

  // 방해 주사위가 처음 나오는 스테이지에서 한 번만 보여 준다
  function openNewBlock(kinds) {
    const d = $('newBlock');
    $('nbList').replaceChildren(...kinds.map(k => {
      const div = document.createElement('div'), h = document.createElement('h2'), p = document.createElement('p');
      h.textContent = BLOCKS[k].name; p.textContent = BLOCKS[k].text;
      div.append(icon(BLOCKS[k].v, null, kinds.length > 1 ? 72 : 104, k), h, p);
      return div;
    }));
    d.showModal(); d.scrollTop = 0;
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
    tip(aiming ? '눈을 1 올릴 주사위를 고르세요. 6 다음은 1입니다.' : '');
    drawHud(); idle();
    if (aiming) canvas.focus({ preventScroll: true });
  };
  $('btnReroll').onclick = () => { Sfx.unlock(); useReroll(); };
  $('btnHelp').onclick = () => { $('menu').close(); openHelp(); };
  $('btnHelp2').onclick = openHelp;
  $('btnHome').onclick = home;
  $('resHome').onclick = () => { commitRank(); home(); };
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
  loadRun(); picked = save.run ? save.run.n : save.open; drawPicker(); DiceLobby.start();
  view.load().then(() => {
    document.querySelectorAll('[data-dice]').forEach(el => {
      const list = el.dataset.dice.split(' ');
      el.append(...list.map(x => { const [v, sp, ob] = x.split(':'); return icon(+v, sp, list.length > 3 ? 24 : 40, ob); }));
    });
    view.start();
    ready = true; $('btnStart').disabled = false; drawPicker();
    if (new URLSearchParams(location.search).has('debug'))
      window.dice = { view, save, get board() { return board; }, get busy() { return busy; }, get left() { return left; }, get moves() { return moves; },
        set moves(n) { moves = n; drawHud(); }, set left(x) { left = x; drawHud(); }, trySwap };
  }).catch(err => { $('btnStart').textContent = err.message; });
})();
