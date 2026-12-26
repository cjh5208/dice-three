/*
 * ranks.js — 스테이지별 랭킹 규칙. 기록은 { name, score } 이고 점수가 높은 순으로 3개까지 남긴다.
 * 저장은 game.js 가 이 기기 안에 한다. 화면과 무관해서 Node 에서도 돈다.
 */
(function (root) {
  'use strict';
  const PLACES = 3, LETTERS = 3, NOBODY = '???';

  // 글자와 숫자만 남겨 세 글자로 줄인다. 영문은 대문자로, 한글은 초성도 그대로 받는다.
  const initials = s => [...String(s || '').normalize('NFC')].filter(ch => /[\p{L}\p{N}]/u.test(ch)).join('').toUpperCase().slice(0, LETTERS);

  // 저장된 값을 믿지 않고 형식에 맞는 기록만 돌려준다
  function clean(list) {
    return (Array.isArray(list) ? list : [])
      .filter(r => r && Number.isSafeInteger(r.score) && r.score >= 0)
      .map(r => ({ name: initials(r.name) || NOBODY, score: r.score }))
      .sort((a, b) => b.score - a.score).slice(0, PLACES);
  }

  // 새 점수를 끼워 넣는다. 등수는 0 부터, 3등 밖이면 -1. 점수가 같으면 먼저 세운 사람이 위다.
  function add(list, name, score) {
    const out = clean(list), at = out.filter(r => r.score >= score).length;
    if (at >= PLACES) return { list: out, place: -1 };
    out.splice(at, 0, { name: initials(name) || NOBODY, score });
    return { list: out.slice(0, PLACES), place: at };
  }

  const api = { PLACES, initials, clean, add };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DiceRanks = api;
})(typeof window !== 'undefined' ? window : globalThis);
