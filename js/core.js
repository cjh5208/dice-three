/*
 * core.js — 게임 규칙 (화면과 무관한 순수 로직)
 *
 * 좌표는 (r, c), r=0 이 맨 윗줄. 칸에는 주사위 객체가 들어간다.
 *   die = { id, v: 1~6 (별과 돌은 0), sp: null | 'row' | 'col' | 'bomb' | 'star', ob: null | 'ice' | 'lock' | 'stone' | 'crack' }
 *
 * 방해 주사위(ob)는 손으로 옮길 수 없지만 다른 주사위처럼 아래로 떨어진다.
 *   ice  : 얼어 있어 매치에 끼지 못한다. 옆에서 주사위가 터지면 녹아서 보통 주사위가 된다
 *   lock : 매치에는 낀다. 터질 때 자물쇠도 함께 사라진다
 *   stone: 눈이 없다. 옆에서 터지면 금이 가고(crack), 한 번 더 터지면 깨진다
 * 특수 주사위의 폭발에 직접 맞아도 한 번 맞은 것으로 치고, 한 단계에 한 번만 맞는다. 판 전체 폭발은 한 번에 없앤다.
 *
 * 한 번의 조작은 결과를 끝까지 미리 계산해 "단계(step)" 배열로 돌려주고,
 * 화면(game.js)은 그 배열을 순서대로 재생만 한다.
 */
(function (root) {
  'use strict';

  const COLS = 7, ROWS = 8;
  const FACES = 6;
  const BLOCKS = ['ice', 'lock', 'stone', 'crack'];
  // 새로 떨어지는 주사위가 "공짜 매치"를 만들 때 다시 뽑을 확률. 낮추면 연쇄가 많아진다.
  const REFILL_AVOID = 0.75;

  // 시드 고정이 가능한 난수 (mulberry32)
  function makeRng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /*
   * 한 줄의 숫자 배열에서 매치 구간을 모두 찾는다.
   *   same: 같은 숫자 3개 이상        (4 4 4)
   *   run : 1씩 커지거나 작아지는 3개 이상 (3 4 5 / 5 4 3)
   * 0(별 주사위)과 null 은 매치에 끼지 못한다.
   */
  function scanLine(vals) {
    const out = [];
    const n = vals.length;
    for (const step of [0, 1, -1]) {
      let start = 0;
      for (let i = 1; i <= n; i++) {
        const linked = i < n && vals[i] > 0 && vals[i - 1] > 0 && vals[i] - vals[i - 1] === step;
        if (linked) continue;
        if (i - start >= 3) out.push({ kind: step === 0 ? 'same' : 'run', start, len: i - start });
        start = i;
      }
    }
    return out;
  }

  const LEN_MULT = { 3: 1, 4: 1.5, 5: 2.5, 6: 5, 7: 5, 8: 5 };

  class Board {
    // blocks: 방해 주사위의 자리 [[칸 번호, 종류], ...]
    constructor(seed, blocks) {
      if (seed === undefined) seed = Math.random() * 2 ** 32;
      this.rng = makeRng(seed);
      // 힌트용 난수는 따로 둔다. 힌트를 몇 번 보든 판의 흐름이 같아야 서버가 기록을 다시 두어 볼 수 있다.
      this.pickRng = makeRng(seed ^ 0x5bd1e995);
      this.nextId = 1;
      this.g = [];
      this.fillFresh(blocks || []);
    }

    make(v, sp, ob) { return { id: this.nextId++, v, sp: sp || null, ob: ob || null }; }
    roll() { return 1 + Math.floor(this.rng() * FACES); }
    at(r, c) { return r >= 0 && r < ROWS && c >= 0 && c < COLS ? this.g[r][c] : null; }
    // 매치에 쓰는 눈. 얼어 있으면 없는 셈 친다
    val(r, c) { const d = this.at(r, c); return d && d.ob !== 'ice' ? d.v : 0; }

    // 숫자 2차원 배열로 판을 만든다 (테스트용)
    static from(rows, seed) {
      const b = new Board(seed === undefined ? 1 : seed);
      b.g = rows.map(row => row.map(v => b.make(v, v === 0 ? 'star' : null)));
      return b;
    }

    // 저장용: 칸마다 [눈, 능력], 방해 주사위는 [눈, 능력, 종류]
    dump() { return this.g.map(row => row.map(d => d.ob ? [d.v, d.sp, d.ob] : [d.v, d.sp])); }

    // 저장한 판을 되살린다. 형식이 조금이라도 이상하면 null.
    static restore(rows) {
      const kinds = [null, 'row', 'col', 'bomb'];
      const ok = Array.isArray(rows) && rows.length === ROWS && rows.every(row => Array.isArray(row) && row.length === COLS &&
        row.every(x => {
          if (!Array.isArray(x)) return false;
          const [v, sp, ob] = x;
          if (ob !== undefined && (!BLOCKS.includes(ob) || sp !== null)) return false;
          return sp === 'star' || ob === 'stone' || ob === 'crack' ? v === 0 : Number.isInteger(v) && v >= 1 && v <= FACES && kinds.includes(sp);
        }));
      if (!ok) return null;
      const b = new Board();
      b.g = rows.map(row => row.map(([v, sp, ob]) => b.make(v, sp, ob)));
      return b.findGroups().length ? null : b;
    }

    fillFresh(blocks) {
      do {
        this.g = Array.from({ length: ROWS }, () => new Array(COLS).fill(null));
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            do { this.g[r][c] = this.make(this.roll()); } while (this.matchesAt(r, c));
          }
        }
        for (const [i, ob] of blocks) {
          const d = this.g[Math.floor(i / COLS)][i % COLS];
          d.ob = ob; if (ob === 'stone') d.v = 0;
        }
      } while (!this.findMove());
    }

    /* ---------- 매치 찾기 ---------- */

    // (r,c) 를 지나는 매치가 있는가
    matchesAt(r, c) {
      const row = [], col = [];
      for (let i = 0; i < COLS; i++) row.push(this.val(r, i));
      for (let i = 0; i < ROWS; i++) col.push(this.val(i, c));
      return scanLine(row).some(s => c >= s.start && c < s.start + s.len) ||
             scanLine(col).some(s => r >= s.start && r < s.start + s.len);
    }

    findGroups() {
      const groups = [];
      const add = (dir, line, s, get) => {
        const cells = [];
        for (let i = s.start; i < s.start + s.len; i++) {
          const [r, c] = get(i);
          cells.push({ r, c, v: this.g[r][c].v });
        }
        groups.push({ kind: s.kind, dir, line, start: s.start, len: s.len, cells });
      };
      for (let r = 0; r < ROWS; r++) {
        const vals = []; for (let c = 0; c < COLS; c++) vals.push(this.val(r, c));
        for (const s of scanLine(vals)) add('h', r, s, i => [r, i]);
      }
      for (let c = 0; c < COLS; c++) {
        const vals = []; for (let r = 0; r < ROWS; r++) vals.push(this.val(r, c));
        for (const s of scanLine(vals)) add('v', c, s, i => [i, c]);
      }
      return groups;
    }

    // 같은 줄에서 겹치는 구간을 하나로 합친다: 3 3 3 4 5 는 길이 5 짜리 한 줄
    static strips(groups) {
      const sorted = groups.slice().sort((a, b) =>
        a.dir < b.dir ? -1 : a.dir > b.dir ? 1 : a.line - b.line || a.start - b.start);
      const out = [];
      for (const g of sorted) {
        const last = out[out.length - 1];
        if (last && last.dir === g.dir && last.line === g.line && g.start < last.start + last.len) {
          last.len = Math.max(last.len, g.start + g.len - last.start);
        } else out.push({ dir: g.dir, line: g.line, start: g.start, len: g.len });
      }
      for (const s of out) {
        s.cells = [];
        for (let i = s.start; i < s.start + s.len; i++)
          s.cells.push(s.dir === 'h' ? { r: s.line, c: i } : { r: i, c: s.line });
      }
      return out;
    }

    swapCells(a, b) {
      const t = this.g[a.r][a.c];
      this.g[a.r][a.c] = this.g[b.r][b.c];
      this.g[b.r][b.c] = t;
    }

    isValidSwap(a, b) {
      if (Math.abs(a.r - b.r) + Math.abs(a.c - b.c) !== 1) return false;
      const da = this.at(a.r, a.c), db = this.at(b.r, b.c);
      if (!da || !db || da.ob || db.ob) return false;
      if (da.sp === 'star' || db.sp === 'star' || (da.sp && db.sp)) return true;
      this.swapCells(a, b);
      const ok = this.matchesAt(a.r, a.c) || this.matchesAt(b.r, b.c);
      this.swapCells(a, b);
      return ok;
    }

    allMoves() {
      const out = [];
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        const a = { r, c };
        for (const b of [{ r, c: c + 1 }, { r: r + 1, c }])
          if (this.at(b.r, b.c) && this.isValidSwap(a, b)) out.push([a, b]);
      }
      return out;
    }

    findMove() {
      const m = this.allMoves();
      return m.length ? m[Math.floor(this.pickRng() * m.length)] : null;
    }

    /* ---------- 조작 ---------- */

    // 두 칸 교환. 매치가 안 되면 null, 되면 단계 배열.
    swap(a, b) {
      if (!this.isValidSwap(a, b)) return null;
      const da = this.at(a.r, a.c), db = this.at(b.r, b.c);
      this.swapCells(a, b);
      // 교환 후: da 는 b 칸, db 는 a 칸
      if (da.sp === 'star' || db.sp === 'star' || (da.sp && db.sp))
        return this.resolve({ combo: this.comboFires(da, db, b, a), at: b });
      return this.resolve({ prefer: [b, a] });
    }

    // 특수 주사위끼리, 또는 별 + 아무 주사위
    comboFires(da, db, pa, pb) {
      const used = [pa, pb];
      const at = pa;                       // 손가락이 향한 칸이 중심
      const sps = [da.sp, db.sp];
      const isLine = s => s === 'row' || s === 'col';
      if (da.sp === 'star' && db.sp === 'star') return { used, fires: [{ type: 'all', ...at, t: 0 }] };
      if (sps.includes('star')) {
        const starPos = da.sp === 'star' ? pa : pb;
        const other = da.sp === 'star' ? db : da;
        return { used: [starPos], fires: [{ type: 'star', ...starPos, v: other.v, turn: other.sp, t: 0 }] };
      }
      if (isLine(da.sp) && isLine(db.sp))
        return { used, fires: [{ type: 'row', ...at, t: 0 }, { type: 'col', ...at, t: 0 }] };
      if (sps.includes('bomb') && sps.some(isLine)) {
        const fires = [];
        for (let d = -1; d <= 1; d++) {
          if (at.r + d >= 0 && at.r + d < ROWS) fires.push({ type: 'row', r: at.r + d, c: at.c, t: 0 });
          if (at.c + d >= 0 && at.c + d < COLS) fires.push({ type: 'col', r: at.r, c: at.c + d, t: 0 });
        }
        return { used, fires };
      }
      return { used, fires: [{ type: 'bomb', ...at, radius: 2, t: 0 }] };
    }

    // 아이템: 눈금 +1 (가장 큰 눈 다음은 1)
    bump(p) {
      const d = this.at(p.r, p.c);
      if (!d || !this.val(p.r, p.c)) return null;
      d.v = d.v % FACES + 1;
      return this.resolve({ prefer: [p] });
    }

    // 클리어 보너스: 남은 수만큼 주사위를 특수 주사위로 바꿔 판 위의 특수 주사위를 모두 터트린다
    finale(n) {
      const normal = [], hits = [], transforms = [];
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        const d = this.g[r][c];
        if (d.sp) hits.push({ r, c }); else if (!d.ob) normal.push({ r, c, die: d });
      }
      for (let i = 0; i < n && normal.length; i++) {
        const p = normal.splice(Math.floor(this.rng() * normal.length), 1)[0];
        p.die.sp = ['row', 'col', 'bomb'][Math.floor(this.rng() * 3)];
        transforms.push({ r: p.r, c: p.c, die: p.die, sp: p.die.sp, t: i * 0.07 });
        hits.push({ r: p.r, c: p.c });
      }
      if (!hits.length) return [];
      const start = transforms.length * 0.07 + 0.3;
      hits.forEach((h, i) => { h.t = start + i * 0.09; });
      return this.resolve({ combo: { used: [], fires: [], hits, transforms } });
    }

    // 전체 다시 굴리기. 특수 주사위의 능력은 유지되고, 결과는 항상 둘 수 있는 판이 된다.
    rerollAll() {
      let tries = 0;
      do {
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
          const d = this.g[r][c];
          if (this.val(r, c)) d.v = this.roll();
        }
        if (this.findGroups().length) this.breakMatches();
      } while ((this.findGroups().length || !this.findMove()) && ++tries < 500);
    }

    breakMatches() {
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        const d = this.g[r][c];
        for (let i = 0; i < 20 && this.val(r, c) && this.matchesAt(r, c); i++) d.v = this.roll();
      }
    }

    /* ---------- 연쇄 계산 ---------- */

    resolve(opt) {
      const steps = [];
      let chain = 1;
      if (opt.combo) steps.push(this.clearStep([], opt.combo, chain++, null));
      for (;;) {
        const groups = this.findGroups();
        if (!groups.length) break;
        steps.push(this.clearStep(groups, null, chain, chain === 1 ? opt.prefer : null));
        chain++;
      }
      return steps;
    }

    mostCommon() {
      const n = new Array(FACES + 1).fill(0);
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) n[this.val(r, c)]++;
      let best = 1;
      for (let v = 2; v <= FACES; v++) if (n[v] > n[best]) best = v;
      return best;
    }

    clearStep(groups, combo, chain, prefer) {
      const cleared = new Map();
      const fires = [], transforms = [];
      const queue = [];
      const spent = new Set();
      const key = (r, c) => r * COLS + c;

      // 얼음과 돌은 터지는 대신 한 겹 벗겨진다. by: 옆에서 터져 이것을 건드린 칸
      const hurt = new Map();
      const hit = (r, c, t, full, by) => {
        const d = this.at(r, c), k = key(r, c);
        if (!d || cleared.has(k) || (hurt.has(k) && !full)) return;
        if (!full && (d.ob === 'ice' || d.ob === 'stone')) { hurt.set(k, { r, c, die: d, t, by, to: d.ob === 'ice' ? null : 'crack' }); return; }
        hurt.delete(k);
        cleared.set(k, { r, c, die: d, t, by });
        if (d.sp && !spent.has(d.id)) queue.push({ type: d.sp, r, c, t, v: d.v });
      };

      const jackpot = groups.some(g => g.kind === 'run' && g.len >= 6);
      const inGroup = new Set();
      for (const g of groups) for (const p of g.cells) { inGroup.add(key(p.r, p.c)); hit(p.r, p.c, 0); }
      if (jackpot) {
        const p = groups.find(g => g.kind === 'run' && g.len >= 6).cells[2];
        queue.push({ type: 'all', r: p.r, c: p.c, t: 0.1 });
      }
      if (combo) {
        for (const p of combo.used) spent.add(this.g[p.r][p.c].id);
        for (const p of combo.used) hit(p.r, p.c, 0);
        queue.push(...combo.fires);
        for (const x of combo.transforms || []) transforms.push(x);
        for (const h of combo.hits || []) hit(h.r, h.c, h.t);
      }

      while (queue.length) {
        queue.sort((x, y) => x.t - y.t);
        const f = queue.shift();
        fires.push(f);
        if (f.type === 'row') {
          for (let c = 0; c < COLS; c++) hit(f.r, c, f.t + Math.abs(c - f.c) * 0.035);
        } else if (f.type === 'col') {
          for (let r = 0; r < ROWS; r++) hit(r, f.c, f.t + Math.abs(r - f.r) * 0.035);
        } else if (f.type === 'bomb') {
          const R = f.radius || 1;
          for (let r = f.r - R; r <= f.r + R; r++) for (let c = f.c - R; c <= f.c + R; c++)
            hit(r, c, f.t + 0.05 * Math.max(Math.abs(r - f.r), Math.abs(c - f.c)));
        } else if (f.type === 'all') {
          for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++)
            hit(r, c, f.t + 0.05 * Math.sqrt((r - f.r) ** 2 + (c - f.c) ** 2), true);     // hypot 은 브라우저마다 끝자리가 다를 수 있다
        } else if (f.type === 'star') {
          // 다른 폭발에 휘말린 별은 가장 많은 숫자를 고른다
          const v = f.v || this.mostCommon();
          f.v = v;
          f.targets = [];
          let i = 0;
          for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
            const d = this.g[r][c];
            if (!d || d.v !== v || cleared.has(key(r, c))) continue;
            const t = f.t + 0.22 + i * 0.03;
            f.targets.push({ r, c, t });
            if (f.turn && !d.sp && d.ob !== 'ice') {
              d.sp = f.turn === 'bomb' ? 'bomb' : (i % 2 ? 'row' : 'col');
              transforms.push({ r, c, die: d, sp: d.sp, t: t - 0.05 });
            }
            hit(r, c, f.turn ? t + 0.25 : t);
            i++;
          }
        }
      }

      // 주사위가 터진 자리의 상하좌우에 있는 얼음과 돌도 맞는다. 돌이 깨지는 것은 옆에 영향을 주지 않는다.
      for (const x of [...cleared.values()]) {
        if (x.die.ob === 'crack' || x.die.ob === 'stone') continue;
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const d = this.at(x.r + dr, x.c + dc);
          if (d && d.ob && d.ob !== 'lock') hit(x.r + dr, x.c + dc, x.t + 0.04, false, { r: x.r, c: x.c });
        }
      }
      const broken = [];
      for (const x of hurt.values()) if (!x.to) broken.push({ r: x.r, c: x.c, v: x.die.v, kind: 'ice' });
      for (const x of cleared.values()) if (x.die.ob) broken.push({ r: x.r, c: x.c, v: x.die.v, kind: x.die.ob === 'crack' ? 'stone' : x.die.ob });

      /* 특수 주사위 생성 */
      const created = [];
      if (!jackpot) {
        const strips = Board.strips(groups);
        const count = new Map();
        for (const s of strips) for (const p of s.cells) count.set(key(p.r, p.c), (count.get(key(p.r, p.c)) || 0) + 1);
        const taken = new Set();
        const pick = cells => {
          const free = cells.filter(p => !taken.has(key(p.r, p.c)));
          if (!free.length) return null;
          for (const w of prefer || []) {
            const f = free.find(p => p.r === w.r && p.c === w.c);
            if (f) return f;
          }
          return free[Math.floor(free.length / 2)];
        };
        const put = (p, sp) => {
          if (!p) return;
          taken.add(key(p.r, p.c));
          const v = sp === 'star' ? 0 : this.g[p.r][p.c].v;
          created.push({ r: p.r, c: p.c, die: this.make(v, sp) });
        };
        const done = new Set();
        for (const s of strips) if (s.len >= 5) { put(pick(s.cells), 'star'); done.add(s); }
        for (const s of strips) {
          if (done.has(s)) continue;
          const x = s.cells.find(p => count.get(key(p.r, p.c)) > 1);
          if (!x) continue;
          const other = strips.find(o => o !== s && o.cells.some(p => p.r === x.r && p.c === x.c));
          if (done.has(other)) continue;
          put(taken.has(key(x.r, x.c)) ? null : x, 'bomb');
          done.add(s); done.add(other);
        }
        for (const s of strips) if (!done.has(s) && s.len === 4) put(pick(s.cells), s.dir === 'h' ? 'row' : 'col');
      }

      /* 점수: 지운 눈금의 합 × 10 × 길이 배율 × 연쇄 */
      let score = 0;
      for (const g of groups) {
        const pips = g.cells.reduce((s, p) => s + p.v, 0);
        g.score = Math.round(pips * 10 * LEN_MULT[g.len] * chain);
        score += g.score;
      }
      const collected = new Array(FACES + 1).fill(0);
      for (const x of cleared.values()) {
        collected[x.die.v]++;
        if (!inGroup.has(key(x.r, x.c))) score += (x.die.v || 10) * 10 * chain;
      }

      for (const x of hurt.values()) x.die.ob = x.to;
      for (const x of cleared.values()) this.g[x.r][x.c] = null;
      for (const x of created) this.g[x.r][x.c] = x.die;
      const { falls, spawns } = this.collapse();

      return {
        chain, groups, fires, transforms, created, falls, spawns, score, collected, jackpot, broken,
        cleared: [...cleared.values()], hurt: [...hurt.values()],
        same: groups.filter(g => g.kind === 'same').length,
        run: groups.filter(g => g.kind === 'run').length
      };
    }

    collapse() {
      const falls = [], spawns = [];
      for (let c = 0; c < COLS; c++) {
        let w = ROWS - 1;
        for (let r = ROWS - 1; r >= 0; r--) {
          const d = this.g[r][c];
          if (!d) continue;
          if (r !== w) {
            this.g[w][c] = d; this.g[r][c] = null;
            falls.push({ die: d, c, from: r, to: w });
          }
          w--;
        }
        for (let r = w, i = 1; r >= 0; r--, i++) spawns.push({ c, from: -i, to: r });
      }
      // 모든 칸이 내려온 뒤에 채워야 옆 줄과의 매치를 제대로 피할 수 있다
      for (const s of spawns) {
        const d = this.make(this.roll());
        this.g[s.to][s.c] = d;
        for (let i = 0; i < 6 && this.matchesAt(s.to, s.c) && this.rng() < REFILL_AVOID; i++) d.v = this.roll();
        s.die = d;
      }
      return { falls, spawns };
    }
  }

  const api = { COLS, ROWS, FACES, Board, scanLine, makeRng };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DiceCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
