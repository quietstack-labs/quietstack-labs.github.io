/* replay-consent v1: shows the visitor notice and loads the Umami recorder only after consent.
   Copy this file into the site and serve it from the site's own origin. Fails closed: when in doubt, no recording.
   <script defer src="/replay-consent.js" data-website-id="ID" data-contact="EMAIL_OR_URL"
           data-exclude="^/w/" data-host="https://analytics.ratingplay.cc"></script> */
(function () {
  'use strict';
  var me = document.currentScript;
  if (!me) return;
  var id = me.getAttribute('data-website-id');
  var contact = me.getAttribute('data-contact');
  var host = (me.getAttribute('data-host') || 'https://analytics.ratingplay.cc').replace(/\/+$/, '');
  var exclude = me.getAttribute('data-exclude');
  var KEY = 'replay_consent_v1';
  if (!id || !contact) return;

  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };
  if (store.get('umami.disabled') || navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;

  // EVM and BTC addresses and e-mail addresses (not "@2x.png"), checked in URLs and in outgoing chunks.
  var SECRET = /0x[0-9a-fA-F]{40}|bc1[0-9a-z]{25,90}|[A-Za-z0-9._%+-]{1,64}(@|%40)(?!\dx\.)[A-Za-z0-9-]{1,63}(\.[A-Za-z0-9-]{1,63}){0,8}\.[A-Za-z]{2,24}/;
  // Long base58 path or query parts (Solana addresses); checked in the URL only, as file hashes look alike.
  var URL_KEY = /[\/=][1-9A-HJ-NP-Za-km-z]{32,44}(?=$|[\/?&#])/;
  var SAFE_QUERY = /^(utm_[a-z]+|ref|src|gclid|fbclid)$/;

  function decode(s) { return s.replace(/%[0-7][0-9a-fA-F]/g, function (m) { return String.fromCharCode(parseInt(m.slice(1), 16)); }); }
  function secret(s) { return SECRET.test(s) || SECRET.test(decode(s)); }

  function urlAllowed() {
    if (exclude && new RegExp(exclude).test(location.pathname)) return false;
    if (location.hash.indexOf('=') > -1 || secret(location.href) || URL_KEY.test(location.pathname)) return false;
    var query = new URLSearchParams(location.search), keys = query.keys(), k;
    if (query.get('src') === 'internal') return false; // our own visits
    while (!(k = keys.next()).done) if (!SAFE_QUERY.test(k.value)) return false;
    return true;
  }

  // Umami "strict" misses attributes, some inputs and shadow-DOM text, so the payload is cleaned again here.
  // Allow list: only what the player needs to draw the page survives.
  var KEEP = /^(class|id|type|role|style|_cssText|width|height|size|rows|cols|colspan|rowspan|span|align|dir|lang|open|hidden|disabled|tabindex|media|rel|as|data-theme|aria-(hidden|expanded|selected|pressed|current)|rr_(width|height|scrollLeft|scrollTop)|href|src|srcset|poster|xlink:href|xmlns(:xlink)?|viewbox|preserveaspectratio|version|d|points|transform|fill|fill-(rule|opacity)|stroke|stroke-(width|linecap|linejoin|dasharray|dashoffset|opacity)|opacity|offset|stop-(color|opacity)|clip-(path|rule)|mask|x|y|x1|y1|x2|y2|cx|cy|r|rx|ry|text-anchor|dominant-baseline|font-(size|family|weight))$/i;
  var URLS = /^(href|xlink:href|src|srcset|poster)$/i;
  var CSS_QUERY = /url\((\s*['"]?)(?!data:)([^'")?#]*)[?#][^'")]*?(['"]?\s*)\)/gi;
  function css(v) { return v.replace(CSS_QUERY, 'url($1$2$3)'); }
  function stars(v) { return v.replace(/\S/g, '*'); }
  // Inline styles: custom properties and generated content can hold typed text.
  function inline(v) {
    if (typeof v === 'string') return css(v).replace(/\/\*[\s\S]*?(\*\/|$)/g, '').replace(/(^|;)\s*(--[^:;]*|content)\s*:(\s*("[^"]*"|'[^']*'|[^;"']))*/gi, '$1');
    if (v && typeof v === 'object') Object.keys(v).forEach(function (p) {
      if (/^(--|content$)/i.test(p)) delete v[p];
      else if (typeof v[p] === 'string') v[p] = css(v[p]);
      else if (Array.isArray(v[p]) && typeof v[p][0] === 'string') v[p][0] = css(v[p][0]);
    });
    return v;
  }
  function bare(u) { return u.split('?')[0].split('#')[0]; }
  function scrub(o) {
    if (!o || typeof o !== 'object') return;
    var at = o.attributes;
    // Mutation records keep a list under the same key.
    if (Array.isArray(at)) at.forEach(scrub);
    else if (at && typeof at === 'object') {
      Object.keys(at).forEach(function (k) {
        var v = at[k];
        if (!KEEP.test(k)) delete at[k];
        else if (URLS.test(k)) {
          // Links become "#" (a change record has no tag name); only SVG "#icon" references stay.
          if (typeof v === 'string') at[k] = v.charAt(0) === '#' && (k === 'xlink:href' || o.tagName === 'use') ? v : k === 'href' && o.tagName !== 'link' ? '#' : bare(v);
        } else if (k.toLowerCase() === 'style') at[k] = inline(v);
        else if (typeof v === 'string') at[k] = css(v);
      });
    }
    if (typeof o.textContent === 'string') o.textContent = o.isStyle ? css(o.textContent) : stars(o.textContent);
    if (Array.isArray(o.texts)) o.texts.forEach(function (t) { if (typeof t.value === 'string') t.value = stars(t.value); });
    if (o.source === 5) { // input change, including hidden, radio, checkbox and file inputs
      if (typeof o.text === 'string') o.text = stars(o.text);
      o.isChecked = false;
    }
    // Single CSS declaration changes can carry typed text (custom properties, generated content, URLs).
    if (o.set && typeof o.set.value === 'string' && (/^(--|content$)/.test(o.set.property) || /["']|url\(/i.test(o.set.value))) o.set.value = '';
    ['rule', 'replace', 'replaceSync'].forEach(function (k) { if (typeof o[k] === 'string') o[k] = css(o[k]); });
    if (typeof o.href === 'string') o.href = bare(o.href);
    if (typeof o.url === 'string') o.url = bare(o.url);
    Object.keys(o).forEach(function (k) { if (k !== 'attributes') scrub(o[k]); });
  }
  // Returns the cleaned request body, or null when it must not be sent.
  function clean(body) {
    try {
      var data = JSON.parse(body);
      var events = data.payload.events;
      // Oversized events arrive as string fragments that cannot be checked.
      if (events.some(function (e) { return e.type === 'umami:rrweb-event-fragment'; })) return null;
      scrub(events);
      var out = JSON.stringify(data);
      return secret(out) ? null : out;
    } catch (e) { return null; }
  }

  var loaded = false, recorderSrc; // the recorder's address as the browser writes it in a stack
  // Set on withdrawal (this tab or another); nothing more is uploaded until the page is reloaded.
  var withdrawn = false;
  // Stops the running recorder in place, in case the reload is cancelled. Umami has no stop call, so this uses
  // two things it does itself: it sends only while the tracker hands out a session, and it removes its own page
  // observers on the first event after its maximum duration. An unknown recorder version is still upload-blocked.
  var halted = false;
  function halt() {
    if (halted) return;
    halted = true;
    var now = Date.now, probe;
    // Only the recorder sees the later clock; the page's own code keeps the real one.
    function late() {
      var time = now.call(Date);
      return String(new Error().stack).indexOf(recorderSrc) > -1 ? time + 1e12 : time;
    }
    function restore() { try { if (Date.now === late) Date.now = now; probe.remove(); } catch (e) {} }
    // Also covers a recorder still waiting to start: it never gets a session.
    function none() { return {}; }
    function mute(u) { try { if (u) u.getSession = none; } catch (e) {} }
    try {
      if (window.umami) mute(window.umami);
      else Object.defineProperty(window, 'umami', { // tracker not there yet: mute it when it arrives
        configurable: true,
        get: function () {},
        set: function (u) { mute(u); Object.defineProperty(window, 'umami', { configurable: true, enumerable: true, writable: true, value: u }); }
      });
    } catch (e) {}
    try {
      probe = document.createElement('span');
      probe.hidden = true;
      Date.now = late;
      // The recorder's mutation observer runs as a microtask queued by this append, ahead of the one below.
      document.documentElement.appendChild(probe);
      Promise.resolve().then(restore);
    } catch (e) { restore(); }
  }
  // The reload also removes the click and scroll listeners. The browser asks first on a page the visitor
  // has interacted with, so typed work is not lost silently.
  var stopping = false;
  function stop() {
    withdrawn = true;
    if (!loaded || stopping) return;
    stopping = true;
    halt();
    window.addEventListener('beforeunload', function (e) { e.preventDefault(); e.returnValue = ''; }, { once: true });
    location.reload();
  }
  window.addEventListener('storage', function (e) {
    var local; try { local = e.storageArea === localStorage; } catch (x) { return; }
    if (local && (e.key === null || (e.key === KEY && e.newValue !== 'yes'))) stop();
  });
  // A page restored from the back/forward cache got no storage event.
  window.addEventListener('pageshow', function (e) { if (e.persisted && loaded && store.get(KEY) !== 'yes') stop(); });
  function record() {
    if (loaded || withdrawn || !urlAllowed()) return;
    loaded = true;
    // After any visit to a disallowed address, nothing more is uploaded until the page is reloaded:
    // events captured there may still be waiting in the recorder's buffer.
    var blocked = false;
    function check() { if (!urlAllowed()) blocked = true; }
    ['pushState', 'replaceState'].forEach(function (name) {
      var original = history[name];
      history[name] = function () { var result = original.apply(this, arguments); check(); return result; };
    });
    window.addEventListener('popstate', check);
    window.addEventListener('hashchange', check);
    var send = window.fetch;
    // Every recorder upload passes through here: wrong URL or an address inside means it is dropped.
    window.fetch = function (input, init) {
      if (String(input && input.url || input).indexOf(host + '/api/record') === 0) {
        check();
        var body = !blocked && !withdrawn && store.get(KEY) === 'yes' ? clean(init && init.body) : null;
        if (body === null) return Promise.resolve(new Response('{}'));
        init = Object.assign({}, init, { body: body });
      }
      return send.call(this, input, init);
    };
    var s = document.createElement('script');
    s.defer = true;
    s.src = host + '/recorder.js';
    recorderSrc = s.src;
    s.setAttribute('data-website-id', id);
    s.setAttribute('data-host-url', host);
    document.head.appendChild(s);
  }

  var ko = (document.documentElement.lang || navigator.language || '').toLowerCase().indexOf('ko') === 0;
  var T = ko ? {
    ask: '사이트를 고치는 데 쓰려고, 동의하시면 화면 사용 모습(클릭·스크롤·화면 이동)을 녹화합니다. 화면의 글자와 입력 내용은 가린 뒤 보냅니다. 거부해도 이용에는 차이가 없습니다.',
    yes: '동의', no: '거부', more: '자세히',
    detail: [
      '수집: 마우스·터치 움직임, 클릭 위치, 스크롤, 화면 구조와 크기, 방문 주소. 글자와 입력값은 별표로 가립니다.',
      '목적: 사용하기 어려운 부분을 찾아 고치기. 광고에 쓰거나 팔지 않습니다.',
      '보관: 운영자가 직접 관리하는 한국의 서버에 보관합니다. 화면 녹화는 30일 후 삭제하고, 클릭·스크롤 위치와 방문 통계는 이름·연락처 없이 분석자료로 서비스 운영 기간 동안 보관합니다(백업 포함). 전송은 Cloudflare망을 거칩니다.',
      '방문 통계(페이지, 유입 경로, 기기 종류, 국가)는 쿠키 없이 별도로 집계합니다.',
      '언제든 이 안내의 "거부"로 철회할 수 있습니다. 문의·삭제 요청: '
    ],
    settings: '녹화 설정'
  } : {
    ask: 'To improve this site, we would like to record how it is used (clicks, scrolling, navigation) if you agree. Text and inputs are masked before anything is sent. Declining changes nothing.',
    yes: 'Allow', no: 'Decline', more: 'Details',
    detail: [
      'Collected: pointer movement, clicks, scrolling, page structure and size, page address. Text and input values are replaced with asterisks.',
      'Purpose: finding and fixing usability problems. Not used for advertising and not sold.',
      'Storage: on a server we run ourselves in South Korea. Screen recordings are deleted after 30 days. Click and scroll positions and visit statistics are kept as analysis data, without your name or contact details, for as long as we run the service (including backups). Traffic passes through Cloudflare.',
      'Visit statistics (page, referrer, device type, country) are counted separately without cookies.',
      'You can withdraw at any time by choosing "Decline" here. Questions or deletion requests: '
    ],
    settings: 'Recording settings'
  };

  function el(tag, css, text) {
    var n = document.createElement(tag);
    n.style.cssText = css;
    if (text) n.textContent = text;
    return n;
  }

  var box;
  function choose(v) {
    var was = store.get(KEY);
    if (v !== 'yes' && loaded) withdrawn = true; // before storage, which may fail
    store.set(KEY, v);
    if (withdrawn) halt();
    box.remove(); box = null;
    if (v === 'yes') record();
    // Reload stops a running recorder. Not if the choice could not be saved: "yes" would start it again.
    else if (was === 'yes' && store.get(KEY) !== 'yes') location.reload();
    link();
  }

  function banner() {
    if (box) return;
    box = el('div', 'position:fixed;left:12px;right:12px;bottom:12px;max-width:560px;margin:0 auto;max-height:70vh;overflow:auto;z-index:2147483647;background:Canvas;color:CanvasText;border:1px solid GrayText;border-radius:8px;padding:14px;font:14px/1.55 system-ui,sans-serif;box-sizing:border-box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', T.settings);
    box.appendChild(el('p', 'margin:0 0 10px', T.ask));
    var d = el('details', 'margin:0 0 10px');
    d.appendChild(el('summary', 'cursor:pointer', T.more));
    T.detail.forEach(function (line, i) {
      d.appendChild(el('p', 'margin:8px 0 0', i === T.detail.length - 1 ? line + contact : line));
    });
    box.appendChild(d);
    var row = el('div', 'display:flex;gap:8px');
    [['no', T.no], ['yes', T.yes]].forEach(function (b) {
      var btn = el('button', 'flex:1;min-height:44px;font:inherit;border:1px solid GrayText;border-radius:6px;background:ButtonFace;color:ButtonText;cursor:pointer', b[1]);
      btn.type = 'button';
      btn.onclick = function () { choose(b[0]); };
      row.appendChild(btn);
    });
    box.appendChild(row);
    document.body.appendChild(box);
  }

  var opener;
  function link() {
    if (opener) return;
    opener = el('button', 'display:block;margin:16px auto;padding:8px 12px;font:12px system-ui,sans-serif;background:none;border:0;color:inherit;text-decoration:underline;cursor:pointer', T.settings);
    opener.type = 'button';
    opener.onclick = banner;
    document.body.appendChild(opener);
  }

  function start() {
    window.replayConsent = { open: banner };
    if (!urlAllowed()) return;
    var choice = store.get(KEY);
    if (choice === 'yes') { record(); link(); }
    else if (choice === 'no') link();
    else banner();
  }
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
})();
