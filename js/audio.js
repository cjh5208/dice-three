/* audio.js — 음원 파일 없이 WebAudio 로 효과음을 합성한다. */
(function (root) {
  'use strict';
  let ctx = null, master = null, noiseBuf = null, muted = false;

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
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    // 아이폰은 전화나 앱 전환 뒤에 'interrupted' 상태가 된다
    if (ctx.state !== 'running') ctx.resume();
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

  const Sfx = {
    unlock,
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
