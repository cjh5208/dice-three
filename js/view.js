/*
 * view.js — 그리기 전담. 트윈, 파티클, 스프라이트를 직접 구현한 작은 렌더러.
 * 내부 좌표는 "칸" 단위이고, 화면 픽셀로는 그릴 때 한 번만 바꾼다.
 */
(function (root) {
  'use strict';
  const { COLS, ROWS } = root.DiceCore;
  const Sfx = root.Sfx;

  // tools/render_dice.py 의 트레이 치수와 같아야 한다
  const PAD = 0.12, RIM = 0.40, EDGE = PAD + RIM;
  const W = COLS + EDGE * 2, H = ROWS + EDGE * 2;
  const CELL = 192, FRAMES = 16;      // 스프라이트 시트 규격: 1~9 다음 줄이 별
  const STAR_ROW = 9;
  const DIE = 1.18;                   // 스프라이트 한 칸을 그릴 크기(칸 단위). 주사위 몸통은 약 0.83칸
  const COLORS = ['#ffd65c', '#ff3350', '#ff6a2a', '#ffb51f', '#2fce5b', '#3391ff', '#a452ff', '#ff7cc8', '#22c7c9', '#f4efe6'];
  const FONT = '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const Ease = {
    lin: t => t,
    out: t => 1 - (1 - t) ** 3,
    inOut: t => t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2,
    back: t => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2,
    // 떨어져서 한 번 살짝 튀는 움직임
    drop: t => {
      if (t < 0.72) return (t / 0.72) ** 2;
      const u = (t - 0.72) / 0.28;
      return 1 - 0.07 * 4 * u * (1 - u);
    }
  };

  // iOS 15 이하에는 roundRect 가 없다
  if (!CanvasRenderingContext2D.prototype.roundRect) CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    this.moveTo(x + r, y);
    this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r);
    this.closePath();
  };

  class View {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.now = 0; this.last = 0;
      this.tweens = []; this.timers = [];
      this.dice = new Map();
      this.particles = []; this.fx = []; this.texts = [];
      this.shake = 0;
      this.selected = null; this.cursor = null; this.hint = null; this.aiming = false;
      this.u = 60;
      this.img = {};
      this.frame = this.frame.bind(this);
    }

    load() {
      const get = (key, src) => new Promise((ok, no) => {
        const im = new Image();
        im.onload = () => { this.img[key] = im; ok(); };
        im.onerror = () => no(new Error(src + ' 을 불러오지 못했습니다'));
        im.src = src;
      });
      this.glow = this.makeGlow();
      this.shadow = this.makeShadow();
      return Promise.all([get('dice', 'assets/dice.webp'), get('tray', 'assets/tray.webp')]);
    }

    start() { requestAnimationFrame(t => { this.last = t; this.frame(t); }); }

    fit(maxW, maxH) {
      const w = Math.floor(Math.min(maxW, maxH * W / H)), h = Math.floor(w * H / W);
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
      this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
      this.u = this.canvas.width / W;
      this.cssU = w / W;
      this.ctx.imageSmoothingQuality = 'high';
    }

    // 화면 좌표 → 칸
    cellAt(clientX, clientY) {
      const b = this.canvas.getBoundingClientRect();
      const c = Math.floor((clientX - b.left) / this.cssU - EDGE);
      const r = Math.floor((clientY - b.top) / this.cssU - EDGE);
      return r >= 0 && r < ROWS && c >= 0 && c < COLS ? { r, c } : null;
    }

    makeGlow() {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,240,200,.55)'); gr.addColorStop(1, 'rgba(255,220,150,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      return c;
    }
    makeShadow() {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const g = c.getContext('2d');
      // ctx.filter 는 사파리에서 안 될 수 있어 shadowBlur 로 흐린다. 본체는 화면 밖에 그리고 그림자만 남긴다.
      g.shadowColor = 'rgba(4,8,20,.75)'; g.shadowBlur = 18; g.shadowOffsetX = 256; g.fillStyle = '#000';
      g.beginPath(); g.roundRect(24 - 256, 24, 80, 80, 18); g.fill();
      return c;
    }

    /* ---------- 시간 ---------- */

    tween(obj, to, ms, opt) {
      const o = opt || {};
      return new Promise(res => this.tweens.push({
        obj, to, from: null, t0: this.now + (o.delay || 0), ms: Math.max(1, ms), ease: o.ease || Ease.out, res, each: o.each
      }));
    }
    after(ms, fn) { this.timers.push({ at: this.now + ms, fn }); }
    wait(ms) { return new Promise(r => this.after(ms, r)); }

    update(dt) {
      this.now += dt;
      const due = this.timers.filter(t => t.at <= this.now);
      if (due.length) { this.timers = this.timers.filter(t => t.at > this.now); due.forEach(t => t.fn()); }
      const live = this.tweens; this.tweens = [];
      const done = [];
      for (const tw of live) {
        if (this.now < tw.t0) { this.tweens.push(tw); continue; }
        if (!tw.from) { tw.from = {}; for (const k in tw.to) tw.from[k] = tw.obj[k]; }
        const p = Math.min(1, (this.now - tw.t0) / tw.ms), e = tw.ease(p);
        for (const k in tw.to) tw.obj[k] = tw.from[k] + (tw.to[k] - tw.from[k]) * e;
        if (tw.each) tw.each(p);
        if (p < 1) this.tweens.push(tw); else done.push(tw);
      }
      done.forEach(tw => tw.res());
      const s = dt / 1000;
      for (const p of this.particles) {
        p.life -= s; p.vy += p.g * s; p.x += p.vx * s; p.y += p.vy * s; p.rot += p.vr * s;
      }
      this.particles = this.particles.filter(p => p.life > 0);
      this.fx = this.fx.filter(f => this.now < f.t0 + f.ms);
      this.texts = this.texts.filter(f => this.now < f.t0 + f.ms);
      this.shake = Math.max(0, this.shake - dt / 260);
    }

    frame(t) {
      const dt = Math.min(50, Math.max(0, t - this.last));
      this.last = t;
      this.update(dt);
      this.draw();
      requestAnimationFrame(this.frame);
    }

    /* ---------- 주사위 ---------- */

    addDie(die, r, c) {
      const s = { id: die.id, v: die.v, sp: die.sp, x: c, y: r, scale: 1, sx: 1, rot: 0, alpha: 1, flash: 0, lift: 0, tilt: 0 };
      this.dice.set(die.id, s);
      return s;
    }

    // 판 전체를 새로 굴려 넣는다
    async deal(board) {
      this.dice.clear();
      const all = [];
      Sfx.roll();
      board.g.forEach((row, r) => row.forEach((d, c) => {
        const s = this.addDie(d, r, c);
        all.push(this.dropIn(s, r - ROWS - 1, r, (ROWS - 1 - r) * 28 + c * 14, 460));
      }));
      await Promise.all(all);
    }

    dropIn(s, from, to, delay, ms) {
      s.y = from;
      s.rot = 16 * Math.max(1, Math.round((to - from) / 4));
      this.tween(s, { rot: 0 }, ms * 0.78, { delay, ease: Ease.lin });
      return this.tween(s, { y: to }, ms, { delay, ease: Ease.drop }).then(() => this.squash(s));
    }
    squash(s) {
      s.sx = 1.07;
      this.tween(s, { sx: 1 }, 140, { ease: Ease.back });
    }

    async swap(a, b, ok) {
      const find = p => [...this.dice.values()].find(s => Math.round(s.x) === p.c && Math.round(s.y) === p.r);
      const A = find(a), B = find(b);
      if (!A || !B) return;
      A.lift = 1;
      Sfx.swap();
      const go = (s, p, ms) => this.tween(s, { x: p.c, y: p.r }, ms, { ease: Ease.inOut });
      await Promise.all([go(A, b, 170), go(B, a, 170)]);
      if (!ok) {
        Sfx.deny();
        await Promise.all([go(A, a, 170), go(B, b, 170)]);
      }
      A.lift = 0;
    }

    // 제자리에서 굴려 눈을 바꾼다
    async rollTo(die, delay, turns) {
      const s = this.dice.get(die.id);
      if (!s) return;
      await this.wait(delay || 0);
      s.v = die.v; s.sp = die.sp;
      s.rot = 16 * (turns || 1);
      this.tween(s, { scale: 1.18 }, 170).then(() => this.tween(s, { scale: 1 }, 190, { ease: Ease.back }));
      await this.tween(s, { rot: 0 }, 330 * (turns || 1), { ease: Ease.out });
      this.squash(s);
    }

    async rerollAll(board) {
      Sfx.roll();
      this.shake = 0.6;
      const all = [];
      board.g.forEach((row, r) => row.forEach((d, c) => {
        if (d.sp !== 'star') all.push(this.rollTo(d, (r + c) * 22, 1));
      }));
      await Promise.all(all);
    }

    /* ---------- 단계 재생 ---------- */

    async playStep(st, onScore) {
      const fast = Math.max(0.7, 1 - (st.chain - 1) * 0.06);
      const pitch = (st.chain - 1) * 2;
      const at = new Map();                       // 칸별 터지는 시각(ms)
      const key = p => p.r * COLS + p.c;

      // 매치 표시. 스트레이트는 숫자 순서대로 하나씩, 트리플은 한꺼번에 터진다.
      const lead = st.groups.length ? 170 * fast : 0;
      for (const g of st.groups) {
        const run = g.kind === 'run';
        this.fx.push({ kind: 'link', g, t0: this.now, ms: lead + (run ? 90 * g.len : 90) });
        const order = run ? g.cells.slice().sort((a, b) => a.v - b.v) : g.cells;
        order.forEach((p, i) => {
          const t = lead + (run ? i * 75 * fast : 0);
          at.set(key(p), Math.max(at.get(key(p)) || 0, t));
          if (run) this.after(t, () => Sfx.pop(pitch + i));
          else if (i === 0) this.after(t, () => { Sfx.pop(pitch); Sfx.pop(pitch + 2); });
        });
        const mid = g.cells.reduce((m, p) => ({ x: m.x + p.c / g.len, y: m.y + p.r / g.len }), { x: 0, y: 0 });
        this.after(lead + 60, () => this.text('+' + g.score.toLocaleString(), mid.x, mid.y, COLORS[run ? 0 : g.cells[0].v], 0.42 + Math.min(0.3, g.score / 3000)));
      }

      if (st.chain >= 2) this.after(lead * 0.5, () => this.text(st.chain + '연쇄!', (COLS - 1) / 2, 1.2, '#fff', 0.72 + Math.min(0.5, st.chain * 0.06), 900));
      if (st.jackpot) this.after(lead, () => { this.text('풀 스트레이트!', (COLS - 1) / 2, 3.2, COLORS[0], 0.95, 1500); this.shake = 1; });
      this.after(lead + 60, () => onScore(st));

      for (const x of st.transforms) this.after(x.t * 1000, () => {
        const s = this.dice.get(x.die.id);
        if (!s) return;
        s.sp = x.sp; s.flash = 1; this.tween(s, { flash: 0 }, 260); Sfx.pop(Math.round(x.t * 14));
      });
      for (const f of st.fires) this.after(lead + f.t * 1000, () => this.fire(f));

      let end = lead;
      for (const x of st.cleared) {
        const t = Math.max(at.get(key(x)) || 0, lead + x.t * 1000);
        end = Math.max(end, t);
        const s = this.dice.get(x.die.id);
        if (s) this.after(t, () => this.pop(s));
      }
      for (const x of st.created) {
        const s = this.addDie(x.die, x.r, x.c);
        s.scale = 0; s.flash = 1;
        const t = (at.get(key(x)) || lead) + 90;
        end = Math.max(end, t);
        this.after(t, () => Sfx.make());
        this.tween(s, { scale: 1 }, 240, { delay: t, ease: Ease.back });
        this.tween(s, { flash: 0 }, 380, { delay: t });
      }
      await this.wait(end + 130 * fast);

      const moves = [];
      const drop = (s, from, to, tumble) => {
        const ms = (190 + 105 * Math.sqrt(to - from)) * fast;
        const delay = s.x * 9;
        if (tumble) moves.push(this.dropIn(s, from, to, delay, ms));
        else moves.push(this.tween(s, { y: to }, ms, { delay, ease: Ease.drop }).then(() => this.squash(s)));
        return ms * 0.72 + delay;
      };
      let first = 1e9;
      for (const f of st.falls) { const s = this.dice.get(f.die.id); if (s) first = Math.min(first, drop(s, f.from, f.to, false)); }
      for (const f of st.spawns) {
        const s = this.addDie(f.die, f.from, f.c);
        first = Math.min(first, drop(s, f.from, f.to, true));
      }
      if (moves.length) this.after(first, () => Sfx.land(moves.length));
      await Promise.all(moves);
    }

    pop(s) {
      this.burst(s.x, s.y, COLORS[s.v], s.sp ? 16 : 9);
      s.flash = 1;
      this.tween(s, { scale: 1.16 }, 60).then(() => this.tween(s, { scale: 0, alpha: 0.2 }, 120, { ease: Ease.lin }))
        .then(() => this.dice.delete(s.id));
    }

    burst(x, y, color, n) {
      if (calm) n = Math.ceil(n / 3);
      this.fx.push({ kind: 'puff', x, y, t0: this.now, ms: 260 });
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, v = 1.5 + Math.random() * 4.5;
        this.particles.push({
          x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, g: 13, rot: a, vr: (Math.random() - 0.5) * 14,
          size: 0.05 + Math.random() * 0.09, color: i % 3 ? color : '#fff', pip: i % 3 === 0,
          life: 0.4 + Math.random() * 0.35, max: 0.75
        });
      }
    }

    fire(f) {
      const add = (kind, ms, extra) => this.fx.push(Object.assign({ kind, x: f.c, y: f.r, t0: this.now, ms }, extra));
      if (f.type === 'row' || f.type === 'col') { add('beam', 380, { dir: f.type }); Sfx.line(); this.bump(0.3); }
      else if (f.type === 'bomb') { add('ring', 420, { R: (f.radius || 1) + 0.9 }); Sfx.bomb(); this.bump(f.radius ? 0.9 : 0.55); }
      else if (f.type === 'all') { add('ring', 900, { R: 9 }); Sfx.bomb(); Sfx.star(); this.bump(1.1); }
      else if (f.type === 'star') {
        Sfx.star(); this.bump(0.3);
        for (const p of f.targets) add('bolt', (p.t - f.t) * 1000 + 160, { tx: p.c, ty: p.r, v: f.v, hit: (p.t - f.t) * 1000 });
      }
    }
    bump(n) { if (!calm) this.shake = Math.min(1.2, Math.max(this.shake, n)); }

    text(str, x, y, color, size, ms) { this.texts.push({ str, x, y, color, size, t0: this.now, ms: ms || 800 }); }

    /* ---------- 그리기 ---------- */

    draw() {
      const g = this.ctx, u = this.u;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, this.canvas.width, this.canvas.height);
      if (!this.img.tray) return;
      const k = this.shake * this.shake * 0.07;
      const ox = Math.sin(this.now * 0.09) * k, oy = Math.cos(this.now * 0.113) * k;
      g.setTransform(u, 0, 0, u, ox * u, oy * u);
      g.drawImage(this.img.tray, 0, 0, W, H);

      g.save();
      g.beginPath(); g.rect(RIM, RIM, W - RIM * 2, H - RIM * 2); g.clip();
      g.translate(EDGE, EDGE);
      g.fillStyle = 'rgba(150,185,255,.055)';
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        g.beginPath(); g.roundRect(c + 0.035, r + 0.035, 0.93, 0.93, 0.16); g.fill();
      }
      if (this.cursor) this.frameCell(g, this.cursor, 'rgba(255,255,255,.55)', 0.035);
      if (this.selected) this.frameCell(g, this.selected, '#ffd65c', 0.06);

      const list = [...this.dice.values()].sort((a, b) => a.lift - b.lift || a.y - b.y);
      for (const s of list) if (s.scale > 0.05 && s.y > -1.2) {
        const d = 0.06 + (s.scale > 1 ? (s.scale - 1) * 0.8 : 0) + s.lift * 0.05, z = 1.38 * Math.min(1, s.scale);
        g.globalAlpha = s.alpha * 0.8;
        g.drawImage(this.shadow, s.x + 0.5 - z / 2 + d * 0.6, s.y + 0.5 - z / 2 + d * 1.5, z, z);
      }
      g.globalAlpha = 1;
      for (const s of list) if (s.scale > 0.02 && s.y > -1.2) this.drawDie(g, s);
      for (const f of this.fx) if (f.kind === 'link') this.drawLink(g, f);
      g.restore();

      g.translate(EDGE, EDGE);
      for (const f of this.fx) if (f.kind !== 'link') this.drawFx(g, f);
      this.drawParticles(g);
      for (const t of this.texts) this.drawText(g, t);
    }

    frameCell(g, p, color, w) {
      const k = 1 + Math.sin(this.now / 160) * 0.015;
      g.save(); g.translate(p.c + 0.5, p.r + 0.5); g.scale(k, k);
      g.strokeStyle = color; g.lineWidth = w;
      g.beginPath(); g.roundRect(-0.48, -0.48, 0.96, 0.96, 0.2); g.stroke(); g.restore();
    }

    drawDie(g, s) {
      let scale = s.scale * (1 + s.lift * 0.08), tilt = s.tilt;
      const cell = p => p && p.c === Math.round(s.x) && p.r === Math.round(s.y);
      if (cell(this.selected)) scale *= 1.05;
      if (this.hint && (cell(this.hint[0]) || cell(this.hint[1]))) {
        const w = this.now / 1000 % 1.4;
        if (w < 0.6) { tilt += Math.sin(w * Math.PI * 6.6) * 0.11; scale *= 1 + Math.sin(w / 0.6 * Math.PI) * 0.07; }
      }
      g.save();
      g.translate(s.x + 0.5, s.y + 0.5);
      if (tilt) g.rotate(tilt);
      g.scale(scale * s.sx, scale * (2 - s.sx));
      g.globalAlpha = s.alpha;
      const pulse = 0.5 + 0.5 * Math.sin(this.now / 260 + s.id);
      if (s.sp) {
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = s.alpha * (0.45 + pulse * 0.4);
        g.drawImage(this.glow, -0.85, -0.85, 1.7, 1.7);
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = s.alpha;
      }
      const row = s.v ? s.v - 1 : STAR_ROW, fr = ((Math.round(s.rot) % FRAMES) + FRAMES) % FRAMES;
      g.drawImage(this.img.dice, fr * CELL, row * CELL, CELL, CELL, -DIE / 2, -DIE / 2, DIE, DIE);
      if (s.sp && s.sp !== 'star' && fr === 0) this.drawBadge(g, s.sp, pulse);
      if (s.flash > 0.01) {
        g.globalAlpha = s.flash * 0.75 * s.alpha;
        g.fillStyle = '#fff';
        g.beginPath(); g.roundRect(-0.41, -0.44, 0.82, 0.88, 0.14); g.fill();
      }
      g.restore();
    }

    // 특수 주사위 표시: 금색 테두리 + 터지는 방향 화살표
    drawBadge(g, sp, pulse) {
      g.lineJoin = 'round';
      g.strokeStyle = '#ffe9a3'; g.lineWidth = 0.05;
      g.beginPath(); g.roundRect(-0.41, -0.44, 0.82, 0.87, 0.14); g.stroke();
      const angles = sp === 'row' ? [0, 2] : sp === 'col' ? [1, 3] : [0.5, 1.5, 2.5, 3.5];
      const dist = (sp === 'bomb' ? 0.54 : 0.4) + pulse * 0.03;
      for (const a of angles) {
        g.save(); g.rotate(a * Math.PI / 2); g.translate(dist, 0);
        if (sp === 'bomb') g.scale(0.8, 0.8);
        g.beginPath(); g.moveTo(0.11, 0); g.lineTo(-0.05, -0.14); g.lineTo(-0.05, 0.14); g.closePath();
        g.strokeStyle = '#3a2408'; g.lineWidth = 0.06; g.stroke();
        g.fillStyle = '#ffd65c'; g.fill();
        g.restore();
      }
    }

    drawLink(g, f) {
      const p = (this.now - f.t0) / f.ms, a = f.g.cells[0], b = f.g.cells[f.g.len - 1];
      const run = f.g.kind === 'run';
      g.save();
      g.globalAlpha = Math.min(1, (1 - p) * 2.5);
      g.lineWidth = 0.075; g.strokeStyle = run ? '#ffd65c' : '#fff';
      g.beginPath(); g.roundRect(a.c + 0.01, a.r + 0.01, b.c - a.c + 0.98, b.r - a.r + 0.98, 0.22); g.stroke();
      g.restore();
    }

    drawFx(g, f) {
      const p = (this.now - f.t0) / f.ms, x = f.x + 0.5, y = f.y + 0.5;
      g.save();
      g.globalCompositeOperation = 'lighter';
      if (f.kind === 'puff') {
        g.globalAlpha = (1 - p) * 0.8;
        const z = 0.8 + p * 1.1;
        g.drawImage(this.glow, x - z / 2, y - z / 2, z, z);
      } else if (f.kind === 'beam') {
        g.translate(x, y); if (f.dir === 'col') g.rotate(Math.PI / 2);
        const reach = Ease.out(Math.min(1, p * 1.8)) * 8, thick = 0.75 * (1 - p);
        g.globalAlpha = 1 - p * p;
        g.drawImage(this.glow, 0, 0, 128, 128, -reach, -thick, reach * 2, thick * 2);
        g.fillStyle = '#fff7dc'; g.fillRect(-reach, -thick * 0.16, reach * 2, thick * 0.32);
      } else if (f.kind === 'ring') {
        const R = f.R * Ease.out(p);
        g.globalAlpha = 1 - p;
        g.drawImage(this.glow, x - R, y - R, R * 2, R * 2);
        g.strokeStyle = '#ffe2a0'; g.lineWidth = 0.28 * (1 - p) + 0.01;
        g.beginPath(); g.arc(x, y, R, 0, 7); g.stroke();
      } else if (f.kind === 'bolt') {
        const q = Math.min(1, (this.now - f.t0) / f.hit), e = Ease.out(q);
        const tx = x + (f.tx + 0.5 - x) * e, ty = y + (f.ty + 0.5 - y) * e;
        g.globalAlpha = (1 - p) * 0.9; g.strokeStyle = COLORS[f.v || 0]; g.lineWidth = 0.09; g.lineCap = 'round';
        g.beginPath(); g.moveTo(x + (tx - x) * 0.35, y + (ty - y) * 0.35); g.lineTo(tx, ty); g.stroke();
        g.globalAlpha = 1 - p; g.drawImage(this.glow, tx - 0.35, ty - 0.35, 0.7, 0.7);
      }
      g.restore();
    }

    drawParticles(g) {
      for (const p of this.particles) {
        g.globalAlpha = Math.min(1, p.life / p.max * 1.8);
        g.fillStyle = p.color;
        const x = p.x + 0.5, y = p.y + 0.5;
        if (p.pip) { g.beginPath(); g.arc(x, y, p.size * 0.6, 0, 7); g.fill(); }
        else { g.save(); g.translate(x, y); g.rotate(p.rot); g.fillRect(-p.size / 2, -p.size / 2, p.size, p.size); g.restore(); }
      }
      g.globalAlpha = 1;
    }

    drawText(g, t) {
      const p = (this.now - t.t0) / t.ms, pop = p < 0.18 ? Ease.back(p / 0.18) : 1;
      g.save();
      // 글자가 트레이 밖으로 잘리지 않게 폭을 재서 안쪽으로 민다. 작은 폰트 크기는 부정확해 100px 로 그려 축소한다.
      g.font = `800 100px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const half = g.measureText(t.str).width * t.size / 200;
      const x = Math.max(half - 0.1, Math.min(COLS - half + 0.1, t.x + 0.5));
      g.translate(x, t.y + 0.5 - Ease.out(p) * 0.6);
      g.scale(t.size / 100 * pop, t.size / 100 * pop);
      g.globalAlpha = Math.min(1, (1 - p) * 3);
      g.lineJoin = 'round'; g.lineWidth = 22; g.strokeStyle = '#141c30'; g.strokeText(t.str, 0, 0);
      g.fillStyle = t.color; g.fillText(t.str, 0, 0);
      g.restore();
    }
  }

  root.DiceView = View;
})(window);
