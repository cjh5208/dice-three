/*
 * stages.js — 스테이지 목표. 번호만 주면 항상 같은 스테이지가 나온다(무한).
 * 수치는 tools/simulate.js 로 클리어율을 재면서 맞춘 값이다.
 *
 * 목표 종류: score 점수 / face 특정 눈금 수집 / run 스트레이트 / same 트리플 / special 특수 주사위 만들기
 */
(function (root) {
  'use strict';

  // 20 스테이지마다 가장 큰 눈이 하나씩 늘어난다: 1~20 은 6, 21~40 은 7, 41~60 은 8, 61 부터 9
  const CHAPTER = 20, MIN_FACES = 6, MAX_FACES = 9;
  const facesOf = n => Math.min(MAX_FACES, MIN_FACES + Math.floor((n - 1) / CHAPTER));

  // 보통 실력으로 한 수에 얻는 평균량. 눈이 많을수록 매치가 드물어 크게 줄어든다.
  const PER_MOVE = {
    6: { score: 1000, face: 2.3, run: 1.8, same: 1.4, special: 0.65 },
    7: { score: 710, face: 1.4, run: 1.4, same: 0.92, special: 0.5 },
    8: { score: 540, face: 0.96, run: 1.14, same: 0.71, special: 0.37 },
    9: { score: 515, face: 0.76, run: 1.07, same: 0.62, special: 0.31 }
  };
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

  function stage(n) {
    const pattern = PATTERNS[(n - 1) % PATTERNS.length];
    const moves = 20 - Math.min(4, Math.floor((n - 1) / 10)) + (pattern.length > 2 ? 2 : 0);
    const faces = facesOf(n);
    // 구간 안에서의 순서(0~). 새 눈이 나오면 다시 여유롭게 시작해 서서히 어려워진다.
    const pos = n - 1 - (faces - MIN_FACES) * CHAPTER;
    const k = (faces === MIN_FACES ? 0.5 + pos * 0.013 : 0.58 + Math.min(pos, 19) * 0.018) * [1, 0.88, 0.8][pattern.length - 1];
    let face = (n * 5 + Math.floor(n / 10)) % faces;
    // 새 눈이 나온 직후에는 그 눈을 모으는 목표부터 준다
    if (faces > MIN_FACES && pos < 5) face = faces - 3;
    const goals = pattern.map(type => {
      const want = PER_MOVE[faces][type] * moves * k;
      if (type === 'score') return { type, n: round(want, 500) };
      if (type === 'face') { face = (face + 2) % faces; return { type, v: face + 1, n: round(want, 1) }; }
      return { type, n: round(want, 1) };
    });
    return { n, faces, first: faces > MIN_FACES && pos === 0, moves, goals };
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
    }
    return 0;
  }

  const api = { stage, progress, facesOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DiceStages = api;
})(typeof window !== 'undefined' ? window : globalThis);
