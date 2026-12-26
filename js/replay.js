/*
 * replay.js — 판 번호(seed)와 둔 수의 목록만으로 한 판을 처음부터 다시 둔다.
 * 서버는 이것으로 점수를 직접 계산해 가짜 기록을 거르고, 게임은 이어서 할 판을 되살린다.
 *
 * 수 하나는 숫자 하나다: 교환 = 칸 * 4 + 방향, 눈 +1 = 300 + 칸, 전체 굴리기 = 400
 * 규칙(core.js, stages.js, 이 파일)을 바꿔 같은 수의 결과가 달라지면 RULES 를 올리고 서버도 다시 올린다.
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const { Board, COLS, ROWS } = node ? require('./core.js') : root.DiceCore;
  const { stage, progress } = node ? require('./stages.js') : root.DiceStages;

  const RULES = 2;
  const BUMPS = 3, REROLLS = 1, FINALE_MAX = 8, SPARE_SCORE = 500;
  const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]], BUMP = 300, REROLL = 400;
  const cell = p => p.r * COLS + p.c, at = i => ({ r: Math.floor(i / COLS), c: i % COLS });

  const code = {
    swap: (a, b) => cell(a) * 4 + DIRS.findIndex(d => a.r + d[0] === b.r && a.c + d[1] === b.c),
    bump: p => BUMP + cell(p),
    reroll: () => REROLL
  };

  // 클리어한 뒤의 보너스까지 더한 최종 점수. 판을 실제로 터트리므로 한 번만 부른다.
  function finish(board, moves, score) {
    const n = Math.min(FINALE_MAX, moves), extra = (moves - n) * SPARE_SCORE, steps = board.finale(n);
    return { steps, extra, total: steps.reduce((sum, s) => sum + s.score, score + extra) };
  }

  /*
   * 다시 두기. 규칙에 어긋난 수가 하나라도 있으면 null.
   * open: 마지막 수를 둔 직후(막힌 판을 굴리기 전)에서 멈춘다. 이어서 하기에 쓴다.
   */
  function replay(n, seed, log, open) {
    if (!Number.isInteger(n) || n < 1 || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff || !Array.isArray(log)) return null;
    const st = stage(n), board = new Board(seed, st.blocks);
    if (log.length > st.moves + BUMPS + REROLLS) return null;
    let left = st.goals.map(g => g.n), moves = st.moves, score = 0, bumps = BUMPS, rerolls = REROLLS, state = 'play';
    for (let i = 0; i < log.length; i++) {
      const x = log[i];
      if (state !== 'play' || !Number.isInteger(x) || x < 0) return null;
      if (x === REROLL) {
        if (!rerolls--) return null;
        board.rerollAll();
        continue;
      }
      let steps;
      if (x >= BUMP) {
        if (x >= BUMP + ROWS * COLS || !bumps--) return null;
        steps = board.bump(at(x - BUMP));
      } else {
        if (x >= ROWS * COLS * 4) return null;
        const a = at(x >> 2), d = DIRS[x & 3];
        steps = board.swap(a, { r: a.r + d[0], c: a.c + d[1] });
        moves--;
      }
      if (!steps) return null;
      for (const s of steps) {
        score += s.score;
        left = left.map((v, k) => Math.max(0, v - progress(st.goals[k], s)));
      }
      if (open && i === log.length - 1) break;
      if (left.every(v => v <= 0)) state = 'won';
      else if (moves <= 0) state = 'lost';
      else if (!board.findMove()) board.rerollAll();
    }
    return { st, board, left, moves, score, bumps, rerolls, state };
  }

  // 클리어한 판이면 최종 점수, 아니면 null
  function finalScore(n, seed, log) {
    const s = replay(n, seed, log);
    return s && s.state === 'won' ? finish(s.board, s.moves, s.score).total : null;
  }

  const api = { RULES, BUMPS, REROLLS, code, finish, replay, finalScore };
  if (node) module.exports = api;
  else root.DiceReplay = api;
})(typeof window !== 'undefined' ? window : globalThis);
