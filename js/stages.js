/*
 * stages.js — 스테이지 목표. 번호만 주면 항상 같은 스테이지가 나온다(무한).
 * 수치는 tools/simulate.js 로 클리어율을 재면서 맞춘 값이다.
 *
 * 목표 종류: score 점수 / face 특정 눈금 수집 / run 스트레이트 / same 트리플 / special 특수 주사위 만들기
 *            ice, lock, stone 판에 있는 얼음, 자물쇠, 돌 모두 없애기
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const { COLS, ROWS } = node ? require('./core.js') : root.DiceCore;

  // 20 스테이지마다 방해 주사위가 하나씩 등장한다: 21 부터 얼음, 41 부터 자물쇠, 61 부터 돌. 81 부터는 셋을 섞는다
  const CHAPTER = 20, KINDS = ['ice', 'lock', 'stone'];

  // 보통 실력으로 한 수에 얻는 평균량
  const PER_MOVE = { score: 1000, face: 2.3, run: 1.8, same: 1.4, special: 0.65 };
  // 방해 주사위 하나가 한 수의 수확을 얼마나 깎는지
  const DRAG = { ice: 0.003, lock: 0.003, stone: 0.006 };
  // 얼음을 1 로 보았을 때 놓는 개수. 자물쇠는 직접 맞춰야 하고 돌은 두 번 터트려야 해서 적게 둔다
  const AMOUNT = { ice: 1, lock: 0.6, stone: 0.6 };
  const round = (x, to) => Math.max(to, Math.round(x / to) * to);

  const PATTERNS = [
    ['score'],
    ['run'],
    ['face'],
    ['same', 'score'],
    ['face', 'face'],
    ['run', 'same'],
    ['special'],
    ['face', 'run'],
    ['score', 'special'],
    ['face', 'face', 'same']
  ];
  // 방해 주사위가 있는 스테이지. block 은 판에 있는 방해 주사위를 모두 없애는 목표
  const BLOCKED = [
    ['block'],
    ['run'],
    ['block', 'score'],
    ['face', 'face'],
    ['block', 'same'],
    ['special'],
    ['block', 'run'],
    ['score', 'special'],
    ['block', 'face'],
    ['face', 'run', 'same']
  ];

  // 방해 주사위를 놓는 모양. 값이 작은 칸부터 채우며 모두 좌우 대칭이다.
  const mid = (COLS - 1) / 2, low = (ROWS - 1) / 2;
  const SHAPES = [
    (r, c) => Math.abs(r - low) + Math.abs(c - mid),                                  // 가운데 마름모
    (r, c) => (ROWS - r) * 10 + Math.abs(c - mid),                                    // 바닥
    (r, c) => Math.min(c, COLS - 1 - c) * 10 + Math.abs(r - low),                     // 양쪽 벽
    (r, c) => Math.abs(Math.abs(r - low) - Math.abs(c - mid) - 0.5) * 10 + Math.abs(r - low),   // X
    (r, c) => (r + c) % 2 * 100 + Math.abs(r - low) * 2 + Math.abs(c - mid),          // 바둑판
    (r, c) => Math.min(c, COLS - 1 - c) + Math.min(r, ROWS - 1 - r)                   // 네 귀퉁이
  ];
  // n 개쯤 되는 자리. 좌우 짝은 함께 넣어 대칭을 지킨다.
  function spots(shape, n) {
    const all = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c <= mid; c++) all.push({ r, c, z: SHAPES[shape](r, c) });
    all.sort((a, b) => a.z - b.z || a.r - b.r || a.c - b.c);
    const out = [];
    for (const p of all) {
      if (out.flat().length >= n) break;
      const at = p.r * COLS + p.c;
      out.push(p.c === mid ? [at] : [at, p.r * COLS + COLS - 1 - p.c]);
    }
    return out;
  }

  // 이 스테이지에 나오는 방해 주사위의 종류. 새로 나온 것은 처음 다섯 스테이지 동안 혼자 나온다.
  function kindsOf(n) {
    const ch = Math.floor((n - 1) / CHAPTER), pos = (n - 1) % CHAPTER;
    if (!ch) return [];
    if (ch <= KINDS.length) {
      const now = KINDS[ch - 1], old = KINDS.slice(0, ch - 1);
      return pos < 5 || !old.length || pos % 2 ? [now] : [now, old[(pos >> 1) % old.length]];
    }
    return [['ice', 'lock'], ['stone', 'ice'], ['lock', 'stone'], ['ice', 'lock', 'stone']][n % 4];
  }

  function stage(n) {
    const kinds = kindsOf(n);
    let pattern = (kinds.length ? BLOCKED : PATTERNS)[(n - 1) % PATTERNS.length];
    if (kinds.length === 3 && pattern[0] === 'block') pattern = ['block'];      // 목표가 넷이 되면 점수판이 좁다
    const moves = 20 - Math.min(4, Math.floor((n - 1) / 10)) + (pattern.length > 2 ? 2 : 0);
    // 구간 안에서의 순서(0~). 새 방해 주사위가 나오면 다시 여유롭게 시작해 서서히 어려워진다.
    const pos = n > CHAPTER * (KINDS.length + 1) ? CHAPTER - 1 : (n - 1) % CHAPTER;
    const blocks = [];
    if (kinds.length) {
      // 처음 만나는 스테이지에서는 닿기 쉬운 가운데에 조금만 놓는다
      const first = !pos, shape = first ? 0 : (n * 5 + Math.floor(n / 10)) % SHAPES.length;
      const count = ((pattern.includes('block') && !first ? 10 : 7) + pos * 0.3) * kinds.reduce((s, x) => s + AMOUNT[x], 0) / kinds.length;
      spots(shape, count).forEach((pair, i) => pair.forEach(at => blocks.push([at, kinds[i % kinds.length]])));
    }
    const drag = blocks.reduce((s, b) => s + DRAG[b[1]], 0);
    const k = (0.5 + pos * 0.013) * [1, 0.88, 0.8][pattern.length - 1] * (1 - drag);
    let face = (n * 5 + Math.floor(n / 10)) % 6;
    const goals = pattern.flatMap(type => {
      if (type === 'block') return kinds.map(kind => ({ type: kind, n: blocks.filter(b => b[1] === kind).length }));
      const want = PER_MOVE[type] * moves * k;
      if (type === 'score') return { type, n: round(want, 500) };
      if (type === 'face') { face = (face + 2) % 6; return { type, v: face + 1, n: round(want, 1) }; }
      return { type, n: round(want, 1) };
    });
    return { n, moves, goals, blocks };
  }

  // 단계 하나의 결과를 목표 진행도에 더한다
  function progress(goal, step) {
    switch (goal.type) {
      case 'score': return step.score;
      case 'face': return step.collected[goal.v];
      case 'run': return step.run;
      case 'same': return step.same;
      // 풀 스트레이트는 특수 주사위 대신 판 전체를 터트리므로 하나 만든 것으로 쳐 준다
      case 'special': return step.created.length + (step.jackpot ? 1 : 0);
      default: return step.broken.filter(b => b.kind === goal.type).length;
    }
  }

  const api = { stage, progress, kindsOf, KINDS };
  if (node) module.exports = api;
  else root.DiceStages = api;
})(typeof window !== 'undefined' ? window : globalThis);
