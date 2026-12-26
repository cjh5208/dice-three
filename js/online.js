/*
 * online.js — 온라인 랭킹과 주고받는 부분. 서버는 server/worker.mjs.
 * API 가 비어 있으면 온라인 기능이 꺼지고 이 기기 랭킹만 쓴다.
 * 인터넷이 없을 때 세운 기록은 기기에 모아 두었다가 연결되면 보낸다.
 */
(function (root) {
  'use strict';
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const API = (local && new URLSearchParams(location.search).get('api')) || '';
  const KEY = 'dice-three-online-v1', KEEP = 20, WAIT = 6000;

  const box = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
  if (!Array.isArray(box.queue)) box.queue = [];
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(box)); } catch { /* 저장이 막힌 환경 */ } };
  // 같은 사람의 기록을 묶기 위한 무작위 번호. 기기 정보나 개인정보로 만들지 않는다.
  function device() {
    if (!/^[0-9a-f]{32}$/.test(box.device)) {
      box.device = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
      store();
    }
    return box.device;
  }

  async function call(path, body) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), WAIT);
    try {
      const r = await fetch(API + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: stop.signal } : { signal: stop.signal });
      return { status: r.status, data: await r.json() };
    } catch { return { status: 0, data: null }; }
    finally { clearTimeout(timer); }
  }

  // 그 스테이지의 1~3등. 연결이 안 되면 null.
  async function top(n) {
    if (!API) return null;
    const { status, data } = await call('/ranks?stage=' + n);
    return status === 200 && Array.isArray(data.list) ? root.DiceRanks.clean(data.list) : null;
  }

  // 한 건 보내기. 연결 문제면 'wait'(나중에 다시), 서버가 거절하면 'no'.
  async function send(item) {
    const { status, data } = await call('/ranks', Object.assign({ device: device() }, item));
    if (status === 200) return { state: 'ok', list: root.DiceRanks.clean(data.list), place: data.place, kept: !!data.kept };
    // 서버가 아직 옛 규칙이면 기다리고, 우리가 옛 규칙이면 보내도 소용없다
    if (status === 409 && data && data.error === 'rules') return { state: data.rules < item.rules ? 'wait' : 'no', error: 'rules' };
    if (status === 0 || status === 429 || status >= 500) return { state: 'wait' };
    return { state: 'no', error: data && data.error };
  }

  let line = Promise.resolve();       // 한 번에 하나씩 보낸다
  function flush() {
    return line = line.then(async () => {
      while (API && box.queue.length) {
        const item = box.queue[0], r = await send(item);
        if (r.state === 'wait') return;
        box.queue = box.queue.filter(x => x !== item); store();
        if (item === watch.item) watch.result = r;
      }
    });
  }
  const watch = { item: null, result: null };
  async function submit(run, name) {
    const item = { rules: root.DiceReplay.RULES, stage: run.stage, seed: run.seed, log: run.log, score: run.score, name };
    box.queue.push(item); box.queue = box.queue.slice(-KEEP); store();      // 보내다가 꺼져도 남도록 먼저 적어 둔다
    watch.item = item; watch.result = null;
    await flush();
    return watch.item === item && watch.result ? watch.result : { state: 'wait' };
  }

  addEventListener('online', flush);
  if (API) setTimeout(flush, 1500);

  root.DiceOnline = { on: !!API, top, submit, flush };
})(window);
