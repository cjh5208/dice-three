/* pwa.js — 홈 화면 설치 안내와 오프라인 저장. 없어도 게임은 그대로 동작한다. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  // iPadOS 는 자신을 맥이라고 소개하므로 터치 지원으로 구분한다
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const btn = $('btnInstall');

  let offer = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); offer = e; btn.hidden = false; });
  addEventListener('appinstalled', () => { offer = null; btn.hidden = true; });
  if (ios && !installed) btn.hidden = false;
  btn.onclick = async () => {
    if (!offer) { $('iosInstall').showModal(); return; }
    const o = offer; offer = null; btn.hidden = true;
    o.prompt();
  };

  // 빌드한 파일(tools/build.js)에서만 켠다
  if (!('serviceWorker' in navigator) || !document.querySelector('meta[name=build]')) return;
  const hadOld = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // 새 버전을 받았을 때, 판을 하는 중이 아니면 바로 바꾼다. 하는 중이면 다음에 열 때 적용된다.
    if (hadOld && !$('title').hidden && !document.querySelector('dialog[open]')) location.reload();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(err => console.warn('오프라인 저장을 켜지 못했습니다', err));
})();
