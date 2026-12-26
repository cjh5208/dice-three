/* audio.js — 음원 파일 없이 WebAudio 로 효과음과 배경음악을 합성한다. 곡도 이 게임을 위해 직접 쓴 것이다. */
(function (root) {
  'use strict';
  let ctx = null, master = null, bus = null, noiseBuf = null, muted = false, music = false;

  // 브라우저 정책상 첫 터치 이후에만 소리를 낼 수 있다
  function unlock() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(comp); comp.connect(ctx.destination);
      bus = ctx.createGain(); bus.gain.value = music ? BGM_VOL : 0; bus.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    // 아이폰은 전화나 앱 전환 뒤에 'interrupted' 상태가 된다
    if (ctx.state !== 'running') ctx.resume();
    playMusic();
  }

  function tone(freq, dur, opt) {
    if (!ctx || muted) return;
    const o = opt || {}, t = ctx.currentTime + (o.at || 0);
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = o.type || 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.vol || 0.3, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  function noise(dur, freq, opt) {
    if (!ctx || muted) return;
    const o = opt || {}, t = ctx.currentTime + (o.at || 0);
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuf;
    f.type = o.filter || 'bandpass'; f.Q.value = o.q || 1.2;
    f.frequency.setValueAtTime(freq, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    g.gain.setValueAtTime(o.vol || 0.3, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t, Math.random() * 0.5, dur + 0.02);
  }

  // 펜타토닉 음계: 어떤 순서로 울려도 어울린다
  const SCALE = [0, 2, 4, 7, 9];
  const note = i => 392 * Math.pow(2, (SCALE[((i % 5) + 5) % 5] + 12 * Math.floor(i / 5)) / 12);

  // 주사위가 펠트에 부딪히는 달그락 소리
  function clack(vol, at) {
    noise(0.045, 1900 + Math.random() * 900, { vol: 0.5 * vol, q: 2.5, at });
    tone(210 + Math.random() * 80, 0.06, { type: 'sine', vol: 0.35 * vol, to: 120, at });
  }

  /* ---------- 배경음악 ----------
   * 스트레이트(미파솔 = 3 4 5도)와 트리플(파파파 = 4 4 4도)을 가락의 씨앗으로 삼은 16마디 곡.
   * 한 마디는 8분음표 8칸, 숫자는 MIDI 음높이, 0 은 쉼표. 두 번째 반복은 음색을 바꿔 덜 지루하게 한다.
   */
  const BGM_VOL = 0.55, BPM = 106, EIGHTH = 30 / BPM, SWING = 0.16;
  const TUNE = [
    [76, 77, 79, 0, 0, 79, 0, 76], [72, 74, 76, 0, 0, 76, 0, 0], [77, 0, 77, 0, 77, 0, 81, 0], [79, 77, 76, 0, 74, 0, 0, 0],
    [76, 77, 79, 0, 0, 84, 0, 79], [81, 0, 79, 0, 76, 0, 0, 0], [77, 76, 74, 0, 71, 72, 74, 0], [72, 0, 0, 0, 67, 0, 72, 0],
    [81, 0, 0, 84, 0, 81, 0, 0], [79, 0, 0, 83, 0, 79, 0, 0], [77, 79, 81, 0, 77, 0, 74, 0], [76, 0, 79, 0, 0, 0, 0, 0],
    [81, 0, 81, 0, 81, 0, 84, 0], [83, 81, 79, 0, 76, 0, 0, 0], [74, 76, 77, 0, 81, 0, 77, 0], [79, 0, 77, 0, 74, 0, 71, 0]
  ];
  const C = [48, 64, 67, 72], Am = [45, 64, 69, 72], F = [41, 65, 69, 72], G = [43, 62, 67, 71], Dm = [50, 65, 69, 74], Em = [40, 64, 67, 71];
  const CHORDS = [C, Am, F, G, C, Am, [Dm, G], C, F, Em, Dm, C, F, Em, Dm, G];     // [베이스, 화음...]
  const LOOP = TUNE.length * 8 * 2;
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);

  function pluck(c, out, m, t, dur, vol, type) {
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = hz(m);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function tick(c, out, buf, t, freq, dur, vol) {
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.4;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(out);
    s.start(t, (freq % 7) / 10, dur + 0.02);
  }
  // 8분음표 한 칸을 예약한다
  function step(c, out, buf, i, t) {
    const bar = Math.floor(i / 8) % TUNE.length, k = i % 8, second = i >= LOOP / 2;
    const at = t + (k % 2 ? EIGHTH * SWING : 0);
    const m = TUNE[bar][k];
    if (m) {
      if (second) pluck(c, out, m, at, 0.5, 0.3, 'sine');
      else { pluck(c, out, m, at, 0.42, 0.26, 'triangle'); pluck(c, out, m + 12, at, 0.12, 0.07, 'sine'); }
    }
    const now = Array.isArray(CHORDS[bar][0]) ? CHORDS[bar][k < 4 ? 0 : 1] : CHORDS[bar];
    if (k === 0 || k === 4) pluck(c, out, k === 4 && now === CHORDS[bar] ? now[0] + 7 : now[0], at, 0.42, 0.42, 'triangle');
    if (k === 2 || k === 6 || k === 7) for (const n of now.slice(1)) pluck(c, out, n - 12, at, 0.16, k === 7 ? 0.05 : 0.085, 'triangle');
    tick(c, out, buf, at, 6500, 0.035, k % 2 ? 0.05 : 0.09);
    if (k === 2 || k === 6) tick(c, out, buf, at, 1700, 0.05, 0.28);     // 주사위 부딪히는 소리로 박자를 준다
  }

  let pos = 0, nextAt = 0, timer = 0;
  function playMusic() {
    if (!ctx || !music || timer) return;
    nextAt = ctx.currentTime + 0.12;
    timer = setInterval(() => {
      if (ctx.state !== 'running') return;
      if (nextAt < ctx.currentTime) nextAt = ctx.currentTime + 0.05;
      while (nextAt < ctx.currentTime + 0.5) { step(ctx, bus, noiseBuf, pos, nextAt); pos = (pos + 1) % LOOP; nextAt += EIGHTH; }
    }, 120);
  }
  // 화면을 끄거나 다른 앱으로 가면 음악도 멈춘다
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend(); else ctx.resume();
  });

  const Sfx = {
    unlock,
    setMusic(on) {
      music = on;
      if (!ctx) return;
      bus.gain.setTargetAtTime(on ? BGM_VOL : 0, ctx.currentTime, 0.08);
      if (on) playMusic(); else { clearInterval(timer); timer = 0; pos = 0; }
    },
    // 음량 확인용: 한 바퀴를 실시간보다 빠르게 렌더링한다
    async renderMusic() {
      const c = new OfflineAudioContext(1, Math.ceil(44100 * (LOOP * EIGHTH + 1)), 44100), g = c.createGain();
      const buf = c.createBuffer(1, 44100, 44100), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      g.gain.value = BGM_VOL; g.connect(c.destination);
      for (let i = 0; i < LOOP; i++) step(c, g, buf, i, i * EIGHTH);
      return (await c.startRendering()).getChannelData(0);
    },
    setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.5; },
    swap() { noise(0.09, 900, { vol: 0.14, to: 1600 }); clack(0.35, 0.09); },
    deny() { tone(170, 0.12, { type: 'square', vol: 0.07, to: 120 }); },
    pop(i) { tone(note(i), 0.22, { vol: 0.22 }); tone(note(i) * 2, 0.1, { type: 'sine', vol: 0.08 }); clack(0.25); },
    land(n) { for (let i = 0; i < Math.min(n, 5); i++) clack(0.45, Math.random() * 0.09); },
    line() { noise(0.35, 500, { vol: 0.35, to: 5000 }); tone(300, 0.3, { type: 'sawtooth', vol: 0.08, to: 1200 }); },
    bomb() { noise(0.45, 700, { vol: 0.7, to: 70, filter: 'lowpass' }); tone(120, 0.4, { type: 'sine', vol: 0.55, to: 38 }); },
    star() { for (let i = 0; i < 7; i++) tone(note(i + 3), 0.3, { type: 'sine', vol: 0.14, at: i * 0.045 }); },
    make() { tone(note(4), 0.12, { vol: 0.2 }); tone(note(7), 0.25, { vol: 0.2, at: 0.07 }); },
    roll() { for (let i = 0; i < 12; i++) clack(0.5, i * 0.045 + Math.random() * 0.03); },
    click() { clack(0.5); },
    win() { [0, 2, 4, 5, 7].forEach((n, i) => { tone(note(n), 0.4, { vol: 0.24, at: i * 0.11 }); tone(note(n) / 2, 0.4, { type: 'sine', vol: 0.15, at: i * 0.11 }); }); },
    lose() { [4, 2, 1, 0].forEach((n, i) => tone(note(n) / 2, 0.35, { vol: 0.2, at: i * 0.15 })); }
  };
  root.Sfx = Sfx;
})(window);
