/*
 * lobby.js — 첫 화면에서 굴러다니는 주사위. WebGL 을 직접 써서 그리고, 구르는 움직임도 직접 계산한다.
 *
 * 화면을 위에서 내려다본 탁자로 본다. x 는 오른쪽, y 는 위쪽, z 는 보는 사람 쪽이고 단위는 CSS 픽셀.
 * 제목과 버튼은 벽이라서 주사위가 튕겨 나가고 글자를 가리지 않는다.
 * WebGL 이 없거나 움직임 줄이기를 켠 기기에서는 원래의 주사위 그림을 그대로 보여 준다.
 */
(function (root) {
  'use strict';
  const box = document.getElementById('title'), canvas = document.getElementById('lobby');
  const ROUND = 0.17;                      // 모서리 둥글기 (한 변 = 1). tools/render_dice.py 와 같다
  const BODY = [[0.17, 0.14, 0.32], [0.89, 0.13, 0.23], [0.95, 0.34, 0.07], [0.95, 0.65, 0.02], [0.13, 0.67, 0.30], [0.13, 0.49, 0.93], [0.55, 0.26, 0.89]];     // 0 은 별
  const o = 0.25;
  const PIPS = [[], [0, 0], [-o, o, o, -o], [-o, o, 0, 0, o, -o], [-o, -o, o, o, -o, o, o, -o], [-o, -o, o, o, -o, o, o, -o, 0, 0], [-o, -o, -o, 0, -o, o, o, -o, o, 0, o, o]];

  const VERT = `
    attribute vec3 pos; attribute vec3 nor;
    uniform mat3 turn; uniform vec3 at; uniform vec2 view; uniform float size;
    varying vec3 p; varying vec3 n;
    void main() {
      p = pos; n = nor;
      vec3 w = turn * pos * size + at;
      gl_Position = vec4(w.x / view.x * 2.0 - 1.0, (w.y + w.z * 0.19) / view.y * 2.0 - 1.0, -w.z / 1000.0, 1.0);
    }`;
  const FRAG = `
    precision highp float;
    uniform mat3 turn; uniform vec3 body; uniform vec2 pips[6]; uniform float count, rad, soft;
    varying vec3 p; varying vec3 n;
    float fill(float d) { return clamp(0.5 - 0.5 * d / soft, 0.0, 1.0); }      // 안쪽(음수)이면 1
    float star(vec2 q) {                   // 별 모양까지의 거리
      const vec2 k1 = vec2(0.809017, -0.587785), k2 = vec2(-0.809017, -0.587785);
      q.x = abs(q.x); q -= 2.0 * max(dot(k1, q), 0.0) * k1; q -= 2.0 * max(dot(k2, q), 0.0) * k2; q.x = abs(q.x); q.y -= 0.35;
      vec2 ba = 0.46 * vec2(0.587785, 0.809017) - vec2(0.0, 1.0);
      float h = clamp(dot(q, ba) / dot(ba, ba), 0.0, 0.35);
      return length(q - ba * h) * sign(q.y * ba.x - q.x * ba.y);
    }
    vec3 sky(vec3 r, vec3 dir, float inner, float outer, vec3 c) { return c * smoothstep(outer, inner, dot(r, normalize(dir))); }
    void main() {
      // 여섯 면에 모두 같은 눈을 그린다. 게임에서 색이 곧 숫자라서, 어느 면으로 멈춰도 색과 숫자가 맞아야 한다.
      vec3 a = abs(p), nn = normalize(n), ux, uy; vec2 q;
      if (a.z > a.x && a.z > a.y) { q = vec2(p.x * sign(p.z), p.y); ux = vec3(sign(p.z), 0.0, 0.0); uy = vec3(0.0, 1.0, 0.0); }
      else if (a.x > a.y) { q = vec2(-p.z * sign(p.x), p.y); ux = vec3(0.0, 0.0, -sign(p.x)); uy = vec3(0.0, 1.0, 0.0); }
      else { q = vec2(p.x, -p.z * sign(p.y)); ux = vec3(1.0, 0.0, 0.0); uy = vec3(0.0, 0.0, -sign(p.y)); }
      vec3 base = body; float mark = 0.0;
      if (count < 0.5) { mark = fill(star(q)); base = mix(base, vec3(1.0, 0.80, 0.27), mark); }
      else for (int i = 0; i < 6; i++) if (float(i) < count) {
        vec2 d = q - pips[i]; float l = length(d), m = fill(l - rad);
        if (m > 0.0) { base = mix(base, vec3(0.97), m); nn = normalize(nn - (ux * d.x + uy * d.y) / rad * 0.55 * m); mark = max(mark, m); }      // 오목하게 파인 눈
      }
      vec3 N = normalize(turn * nn), V = normalize(vec3(0.0, -0.19, 1.0)), R = reflect(-V, N);
      float key = max(dot(N, normalize(vec3(-0.6, 0.75, 1.0))), 0.0);
      vec3 c = base * (0.50 + 0.16 * N.z + 0.52 * key);
      float f = 0.05 + 0.75 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
      vec3 s = sky(R, vec3(-0.75, 0.75, 0.75), 0.96, 0.90, vec3(7.0, 6.9, 6.6)) + sky(R, vec3(0.9, 0.2, 0.5), 0.98, 0.76, vec3(1.3, 1.4, 1.6)) + sky(R, vec3(0.0, -1.0, 0.35), 0.98, 0.64, vec3(0.9, 0.85, 0.8)) + 0.35;
      c += s * f * (1.0 - mark * 0.7);
      gl_FragColor = vec4(c, 1.0);
    }`;
  const VERT_SHADOW = `
    attribute vec2 pos; uniform vec2 view; uniform vec4 at; varying vec2 q;
    void main() { q = pos; gl_Position = vec4((at.xy + pos * at.z) / view * 2.0 - 1.0, 0.99, 1.0); }`;
  const FRAG_SHADOW = `
    precision highp float; varying vec2 q; uniform vec4 at;
    void main() { vec2 a = q * q; float d = pow(dot(a, a), 0.25), k = at.w * (1.0 - smoothstep(0.35, 1.0, d)); gl_FragColor = vec4(vec3(0.30, 0.17, 0.05) * k, k); }`;

  /* ---------- 준비 ---------- */
  let gl = null, die, shade, meshSize = 0;
  function program(vs, fs, names) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'pos'); gl.bindAttribLocation(p, 1, 'nor');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = { p }; for (const n of names) u[n] = gl.getUniformLocation(p, n);
    return u;
  }
  // 둥근 정육면체. 휘는 모서리에만 점을 촘촘히 둔다.
  function mesh() {
    const line = [], K = 7, flat = 0.5 - ROUND, out = [];
    for (let i = 0; i <= K; i++) line.push(-flat - ROUND * Math.tan((1 - i / K) * Math.PI / 4));
    for (let i = K; i >= 0; i--) line.push(-line[i]);
    const point = (axis, side, a, b) => {
      const v = [0, 0, 0]; v[axis] = side * 0.5; v[(axis + 1) % 3] = a; v[(axis + 2) % 3] = b;
      const core = v.map(x => Math.max(-flat, Math.min(flat, x))), d = v.map((x, i) => x - core[i]), l = Math.hypot(...d);
      out.push(...core.map((x, i) => x + d[i] / l * ROUND), ...d.map(x => x / l));
    };
    for (let axis = 0; axis < 3; axis++) for (const side of [1, -1]) for (let i = 0; i + 1 < line.length; i++) for (let j = 0; j + 1 < line.length; j++)
      for (const [x, y] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]]) point(axis, side, line[x], line[y]);
    return new Float32Array(out);
  }
  function init() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    try {
      gl = canvas.getContext('webgl', { antialias: true, alpha: true });
      if (!gl) return false;
      die = program(VERT, FRAG, ['turn', 'at', 'view', 'size', 'body', 'pips', 'count', 'rad', 'soft']);
      shade = program(VERT_SHADOW, FRAG_SHADOW, ['view', 'at']);
      const data = mesh(); meshSize = data.length / 6;
      for (const [u, arr] of [[die, data], [shade, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])]]) {
        u.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, u.buf); gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      }
    } catch (err) { console.warn('로비 주사위를 그릴 수 없어 그림으로 대신합니다', err); return false; }
    box.classList.add('live');
    return true;
  }

  /* ---------- 움직임 ---------- */
  let W = 0, H = 0, S = 56, walls = [], dice = [], looking = 0;
  const rnd = (a, b) => a + Math.random() * (b - a);

  // 제목과 버튼의 자리. 서로의 틈이나 화면 가장자리와의 틈이 주사위보다 좁으면 끼지 않게 막는다.
  function look() {
    const gap = S * 1.35;
    walls = [...box.querySelectorAll(':scope > :not(.hero):not(canvas)')].map(e => e.getBoundingClientRect()).filter(r => r.width).map(r => {
      const w = { l: r.left, r: r.right, b: H - r.bottom, t: H - r.top };
      if (w.l < gap) w.l = -S * 2;
      if (W - w.r < gap) w.r = W + S * 2;
      if (w.b < gap) w.b = -S * 2;
      return w;
    }).sort((a, b) => b.t - a.t);
    walls.forEach((w, i) => { const next = walls[i + 1]; if (next && w.b - next.t < gap) w.b = Math.min(w.b, next.t); });
  }
  function fit() {
    const w = box.clientWidth, h = box.clientHeight, d = Math.min(devicePixelRatio || 1, 2);
    if (w === W && h === H && canvas.width === Math.round(w * d)) return;
    W = w; H = h; S = Math.max(42, Math.min(84, Math.min(W, H) * 0.138));
    canvas.width = Math.round(W * d); canvas.height = Math.round(H * d);
    look();
  }
  const blocked = (x, y, r) => walls.some(w => x > w.l - r && x < w.r + r && y > w.b - r && y < w.t + r);
  function scatter() {
    dice = [];
    const n = Math.max(6, Math.min(14, Math.round(W * H / 42000)));
    for (let i = 0; i < n; i++) {
      let x, y, tries = 0;
      do { x = rnd(S, W - S); y = rnd(S, H - S); } while (++tries < 300 && (blocked(x, y, S * 0.6) || dice.some(d => Math.hypot(d.x - x, d.y - y) < S * 1.2)));
      if (tries >= 300) continue;                // 빈자리가 없는 작은 화면
      const a = rnd(0, 7), d = { v: i % 7 === 6 ? 0 : i % 7 + 1, x, y, h: rnd(1, 5) * S, vx: Math.cos(a) * S * 5, vy: Math.sin(a) * S * 5, vh: 0, spin: rnd(-4, 4), rest: 0, m: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
      rotate(d.m, 1, 0, 0, rnd(0, 6)); rotate(d.m, 0, 1, 0, rnd(0, 6)); rotate(d.m, 0, 0, 1, rnd(0, 6));
      dice.push(d);
    }
  }

  // m(행 우선 3x3)을 축 (x, y, z) 둘레로 a 만큼 돌린다
  function rotate(m, x, y, z, a) {
    const l = Math.hypot(x, y, z); if (!l || !a) return;
    x /= l; y /= l; z /= l;
    const c = Math.cos(a), s = Math.sin(a), k = 1 - c;
    const r = [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
    const t = m.slice();
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i * 3 + j] = r[i * 3] * t[j] + r[i * 3 + 1] * t[3 + j] + r[i * 3 + 2] * t[6 + j];
  }
  // 오래 돌려도 모양이 찌그러지지 않게 다시 직각으로 맞춘다
  function square(m) {
    let l = Math.hypot(m[0], m[1], m[2]); for (let i = 0; i < 3; i++) m[i] /= l;
    const d = m[0] * m[3] + m[1] * m[4] + m[2] * m[5]; for (let i = 0; i < 3; i++) m[3 + i] -= d * m[i];
    l = Math.hypot(m[3], m[4], m[5]); for (let i = 3; i < 6; i++) m[i] /= l;
    m[6] = m[1] * m[5] - m[2] * m[4]; m[7] = m[2] * m[3] - m[0] * m[5]; m[8] = m[0] * m[4] - m[1] * m[3];
  }

  function kick(d) {
    // 가운데로 치우친 아무 방향. 가끔은 튀어 오른다.
    const a = Math.random() < 0.35 ? Math.atan2(H / 2 - d.y, W / 2 - d.x) + rnd(-0.8, 0.8) : rnd(0, Math.PI * 2), v = rnd(3.5, 8) * S;
    d.vx = Math.cos(a) * v; d.vy = Math.sin(a) * v; d.spin = rnd(-3, 3); d.rest = 0;
    if (Math.random() < 0.5) d.vh = rnd(3, 6.5) * S;
  }

  function step(dt) {
    const R = S * 0.56;
    for (const d of dice) {
      if (d.rest) { if ((d.rest -= dt) <= 0) kick(d); continue; }
      const m = d.m, air = d.h > 0.5;
      if (d.h > 0 || d.vh > 0) {
        d.vh -= S * 26 * dt; d.h += d.vh * dt;
        if (d.h <= 0) { d.h = 0; d.vh = d.vh < -S * 2.5 ? -d.vh * 0.42 : 0; }
      }
      // 지금 위를 보는 면이 얼마나 기울었는지
      let k = 0; for (let i = 1; i < 3; i++) if (Math.abs(m[6 + i]) > Math.abs(m[6 + k])) k = i;
      const g = Math.sign(m[6 + k]), ax = m[k] * g, ay = m[3 + k] * g, tilt = Math.acos(Math.min(1, Math.abs(m[6 + k]))), l = Math.hypot(ax, ay);
      if (!air) {
        // 기운 주사위는 가까운 면으로 넘어지려 한다. 그래서 모서리를 넘을 때 느려졌다가 빨라진다.
        if (l > 1e-4) { const f = S * 34 * Math.max(0.12, Math.sin(Math.min(Math.PI, tilt * 4))) * Math.min(1, tilt * 12); d.vx -= ax / l * f * dt; d.vy -= ay / l * f * dt; }
        const v = Math.hypot(d.vx, d.vy), drag = Math.exp(-(0.75 + 5 * Math.max(0, 1 - v / (S * 2.6))) * dt);
        d.vx *= drag; d.vy *= drag; d.spin *= Math.exp(-2.2 * dt);
        if (v < S * 0.12 && tilt < 0.03 && !d.vh) { rotate(m, ay, -ax, 0, tilt); d.vx = d.vy = d.spin = 0; d.rest = rnd(0.25, 2.2); continue; }
      }
      d.x += d.vx * dt; d.y += d.vy * dt;
      rotate(m, -d.vy / R, d.vx / R, d.spin, Math.hypot(d.vx / R, d.vy / R, d.spin) * dt);
      square(m);
    }
    const r = S * 0.62;
    for (let i = 0; i < dice.length; i++) for (let j = i + 1; j < dice.length; j++) {
      const a = dice[i], b = dice[j], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
      if (l > r * 2 || Math.abs(a.h - b.h) > S) continue;
      const nx = dx / l, ny = dy / l, over = (r * 2 - l) / 2, hit = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      a.x -= nx * over; a.y -= ny * over; b.x += nx * over; b.y += ny * over;
      if (hit <= 0) continue;
      const p = hit * 0.88; a.vx -= p * nx; a.vy -= p * ny; b.vx += p * nx; b.vy += p * ny;
      if (hit > S * 0.3) { a.rest = b.rest = 0; const t = rnd(-2, 2); a.spin += t; b.spin -= t; }
    }
    for (const d of dice) {
      for (const w of walls) {
        const cx = Math.max(w.l, Math.min(w.r, d.x)), cy = Math.max(w.b, Math.min(w.t, d.y)), dx = d.x - cx, dy = d.y - cy, l = Math.hypot(dx, dy);
        if (l >= r) continue;
        if (l > 0.01) { bounce(d, dx / l, dy / l); d.x = cx + dx / l * r; d.y = cy + dy / l * r; continue; }
        // 화면을 돌리거나 버튼이 새로 생겨 그 안에 갇힌 경우: 제목 위로 튀어나온다
        d.y = walls[0].t + r; d.h = S * 2; d.vh = 0; d.rest = 0; d.vy = Math.abs(d.vy) + S * 2;
      }
      if (d.x < r) { d.x = r; bounce(d, 1, 0); } else if (d.x > W - r) { d.x = W - r; bounce(d, -1, 0); }
      if (d.y < r) { d.y = r; bounce(d, 0, 1); } else if (d.y > H - r) { d.y = H - r; bounce(d, 0, -1); }
    }
  }
  function bounce(d, nx, ny) {
    const v = d.vx * nx + d.vy * ny;
    if (v < 0) { d.vx -= v * 1.75 * nx; d.vy -= v * 1.75 * ny; if (v < -S) d.spin += rnd(-3, 3); }
  }

  /* ---------- 그리기 ---------- */
  function draw() {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(shade.p); gl.bindBuffer(gl.ARRAY_BUFFER, shade.buf);
    gl.enableVertexAttribArray(0); gl.disableVertexAttribArray(1); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(shade.view, W, H);
    for (const d of dice) { const up = d.h / S; gl.uniform4f(shade.at, d.x + S * (0.07 + up * 0.18), d.y - S * (0.10 + up * 0.22), S * (0.76 + up * 0.12), 0.5 / (1 + up * 0.9)); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST);
    gl.useProgram(die.p); gl.bindBuffer(gl.ARRAY_BUFFER, die.buf);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.uniform2f(die.view, W, H); gl.uniform1f(die.size, S); gl.uniform1f(die.soft, 0.9 * W / canvas.width / S);
    for (const d of dice) {
      const m = d.m, stand = (Math.abs(m[6]) + Math.abs(m[7]) + Math.abs(m[8])) * (0.5 - ROUND) + ROUND;     // 바닥에 닿게 하는 높이
      gl.uniformMatrix3fv(die.turn, false, [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
      gl.uniform3f(die.at, d.x, d.y - S * 0.095, stand * S + d.h);
      gl.uniform3fv(die.body, BODY[d.v]); gl.uniform1f(die.count, PIPS[d.v].length / 2); gl.uniform1f(die.rad, d.v === 1 ? 0.155 : 0.105);
      if (d.v) gl.uniform2fv(die.pips, PIPS[d.v]);
      gl.drawArrays(gl.TRIANGLES, 0, meshSize);
    }
  }

  let on = false, last = 0, tried = false;
  function frame(t) {
    if (!on || !gl) return;
    const dt = Math.min(0.05, Math.max(0, (t - last) / 1000)); last = t;
    fit();
    if (t - looking > 400) { looking = t; look(); }        // 버튼 글자가 바뀌거나 새 버튼이 생겨도 따라간다
    for (let i = 0; i < 4; i++) step(dt / 4);
    draw();
    requestAnimationFrame(frame);
  }
  // 폰에서 앱을 오래 내려 두면 그래픽 연결이 끊길 수 있다. 그동안은 그림을 보여 주고, 돌아오면 다시 굴린다.
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); gl = null; on = false; box.classList.remove('live'); });
  canvas.addEventListener('webglcontextrestored', () => { if (init() && !box.hidden) root.DiceLobby.start(); });

  root.DiceLobby = {
    start() {
      if (!tried) { tried = true; init(); }
      if (!gl || on) return;
      on = true; W = 0; fit(); scatter();
      requestAnimationFrame(t => { last = t; frame(t); });
    },
    stop() { on = false; },
    get state() { return { on, live: !!gl, dice, walls, W, H, S }; }
  };
})(window);
