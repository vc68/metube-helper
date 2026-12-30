/**
 * MeTube 助手 —— content script
 * 在视频页面注入悬浮按钮，并负责页内结果提示（含下载进度跟踪）
 */
(() => {
  'use strict';
  if (window.__METUBE_HELPER__) return;
  window.__METUBE_HELPER__ = true;

  const BTN_SIZE = 52;
  const MARGIN = 22;

  const state = {
    settings: null,
    host: null,
    shadow: null,
    btn: null,
    toastBox: null,
    toast: null,
    pollTimer: null,
    hideTimer: null,
    trackId: null,
    lastHref: location.href,
    dismissed: false,
    pos: null,
    drag: null
  };

  /* ---------------------------------------------------------------- *
   * 站点判断（精简内联版，与 lib/sites.js 保持一致）
   * ---------------------------------------------------------------- */

  const SITE_RULES = [
    { id: 'youtube', host: /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i, path: /^\/(watch|shorts|live|playlist)/i },
    { id: 'bilibili', host: /(^|\.)(bilibili\.com|b23\.tv|acg\.tv)$/i, path: /^\/(video|bangumi\/play|medialist|list|festival)/i },
    { id: 'twitter', host: /(^|\.)(twitter\.com|x\.com)$/i, path: /\/status(es)?\//i },
    { id: 'tiktok', host: /(^|\.)tiktok\.com$/i, path: /\/@.+\/video\//i },
    { id: 'douyin', host: /(^|\.)(douyin\.com|iesdouyin\.com)$/i, path: /(video|note|share|short-video)/i },
    { id: 'kuaishou', host: /(^|\.)(kuaishou\.com|gifshow\.com)$/i, path: /(short-video|photo|fw\/photo)/i },
    { id: 'weibo', host: /(^|\.)(weibo\.com|weibo\.cn)$/i, path: /(status|detail|tv\/show)/i },
    { id: 'xiaohongshu', host: /(^|\.)xiaohongshu\.com$/i, path: /(explore|discovery\/item)/i },
    { id: 'vimeo', host: /(^|\.)vimeo\.com$/i, path: /\/\d+/ },
    { id: 'twitch', host: /(^|\.)twitch\.tv$/i, path: /\/videos\/|\/.+/ },
    { id: 'instagram', host: /(^|\.)instagram\.com$/i, path: /\/(p|reel|tv)\//i },
    { id: 'facebook', host: /(^|\.)(facebook\.com|fb\.watch)$/i, path: /./ },
    { id: 'reddit', host: /(^|\.)reddit\.com$/i, path: /\/comments\//i },
    { id: 'nicovideo', host: /(^|\.)nicovideo\.jp$/i, path: /\/watch\//i },
    { id: 'youku', host: /(^|\.)youku\.com$/i, path: /(v_show|cover)/i },
    { id: 'qqvideo', host: /(^|\.)(v\.qq\.com|film\.qq\.com)$/i, path: /(cover|x\/(cover|page)|detail)/i },
    { id: 'iqiyi', host: /(^|\.)iqiyi\.com$/i, path: /(v_|a_)/i },
    { id: 'mgtv', host: /(^|\.)mgtv\.com$/i, path: /\/b\//i },
    { id: 'ixigua', host: /(^|\.)ixigua\.com$/i, path: /\d+/ },
    { id: 'soundcloud', host: /(^|\.)soundcloud\.com$/i, path: /\/.+\/.+/ },
    { id: 'xiaoyuzhou', host: /(^|\.)xiaoyuzhoufm\.com$/i, path: /\/episode\//i },
    { id: 'music163', host: /(^|\.)(music\.163\.com|163cn\.tv)$/i, path: /(song|mv|dj)/i },
    { id: 'qqmusic', host: /(^|\.)(y\.qq\.com|c6\.y\.qq\.com)$/i, path: /(songDetail|mv|playlist)/i }
  ];

  function isVideoPage() {
    let u;
    try { u = new URL(location.href); } catch (e) { return false; }
    const host = u.hostname;
    const rule = SITE_RULES.find((r) => r.host.test(host));
    if (rule) {
      if (rule.id === 'youtube' && host.includes('youtu.be')) return true;
      if (rule.path.test(u.pathname)) return true;
      if (rule.id === 'twitter' || rule.id === 'reddit' || rule.id === 'xiaohongshu') return rule.path.test(u.pathname);
    }
    const v = document.querySelector('video');
    if (v && (v.duration > 0 || v.currentSrc || v.src)) return true;
    if (document.querySelector('meta[property="og:video"], meta[property="og:video:url"], meta[name="twitter:player"]')) return true;
    return false;
  }

  /* ---------------------------------------------------------------- *
   * 样式
   * ---------------------------------------------------------------- */

  const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.mt-btn {
  position: fixed; width: ${BTN_SIZE}px; height: ${BTN_SIZE}px; border-radius: 50%;
  border: none; padding: 0; margin: 0; cursor: pointer; pointer-events: auto;
  background: linear-gradient(140deg, #3b82f6 0%, #1d4ed8 100%);
  color: #fff; display: flex; align-items: center; justify-content: center;
  box-shadow: 0 6px 18px rgba(29,78,216,.42), 0 2px 6px rgba(0,0,0,.18);
  transition: transform .18s cubic-bezier(.2,.9,.3,1.4), box-shadow .18s ease, opacity .2s ease;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  -webkit-user-select: none; user-select: none; touch-action: none;
  opacity: .92;
}
.mt-btn:hover { transform: scale(1.09); opacity: 1; box-shadow: 0 8px 24px rgba(29,78,216,.5), 0 3px 8px rgba(0,0,0,.2); }
.mt-btn:active { transform: scale(.96); }
.mt-btn svg { width: 24px; height: 24px; display: block; }
.mt-btn.mt-busy { opacity: 1; cursor: progress; }
.mt-btn.mt-busy svg { animation: mt-spin 1s linear infinite; }
.mt-btn.mt-ok { background: linear-gradient(140deg,#22c55e,#15803d); box-shadow: 0 6px 18px rgba(21,128,61,.45); }
.mt-btn.mt-err { background: linear-gradient(140deg,#ef4444,#b91c1c); box-shadow: 0 6px 18px rgba(185,28,28,.45); }
@keyframes mt-spin { to { transform: rotate(360deg); } }

.mt-toastbox {
  position: fixed; right: ${MARGIN}px; bottom: ${MARGIN + BTN_SIZE + 14}px;
  display: flex; flex-direction: column; gap: 10px; align-items: flex-end;
  pointer-events: none; z-index: 2147483647;
}
.mt-toast {
  pointer-events: auto; width: 340px; max-width: calc(100vw - 44px);
  background: #ffffff; color: #111827;
  border-radius: 14px; overflow: hidden;
  box-shadow: 0 12px 36px rgba(15,23,42,.22), 0 3px 10px rgba(15,23,42,.12);
  border: 1px solid rgba(15,23,42,.07);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 13px; line-height: 1.45;
  animation: mt-in .28s cubic-bezier(.2,.9,.3,1.15);
  transform-origin: bottom right;
}
@keyframes mt-in { from { opacity: 0; transform: translateY(14px) scale(.94); } to { opacity: 1; transform: none; } }
.mt-toast.mt-out { animation: mt-out .22s ease forwards; }
@keyframes mt-out { to { opacity: 0; transform: translateY(8px) scale(.96); } }

.mt-head { display: flex; align-items: flex-start; gap: 10px; padding: 13px 14px 11px; }
.mt-ico {
  flex: 0 0 26px; width: 26px; height: 26px; border-radius: 8px;
  display: flex; align-items: center; justify-content: center; color: #fff;
  background: #2563eb; margin-top: 1px;
}
.mt-ico svg { width: 15px; height: 15px; }
.mt-ico.ok { background: #16a34a; }
.mt-ico.err { background: #dc2626; }
.mt-ico.warn { background: #d97706; }
.mt-ico.busy svg { animation: mt-spin 1s linear infinite; }
.mt-body { flex: 1 1 auto; min-width: 0; }
.mt-title { font-weight: 650; font-size: 13.5px; letter-spacing: .1px; }
.mt-sub {
  margin-top: 3px; color: #4b5563; font-size: 12.5px;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  word-break: break-word;
}
.mt-close {
  flex: 0 0 auto; border: none; background: transparent; cursor: pointer; padding: 2px;
  color: #9ca3af; line-height: 0; border-radius: 6px;
}
.mt-close:hover { color: #4b5563; background: rgba(15,23,42,.06); }
.mt-close svg { width: 14px; height: 14px; }

.mt-bar { height: 4px; background: rgba(37,99,235,.14); overflow: hidden; }
.mt-bar > i { display: block; height: 100%; width: 0%; background: linear-gradient(90deg,#3b82f6,#2563eb); transition: width .5s ease; }
.mt-bar.ok > i { background: linear-gradient(90deg,#22c55e,#15803d); }
.mt-bar.err > i { background: #dc2626; }

.mt-foot {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 14px 11px; color: #6b7280; font-size: 12px;
}
.mt-tags { display: flex; gap: 6px; flex-wrap: wrap; min-width: 0; }
.mt-tag {
  background: rgba(37,99,235,.09); color: #1d4ed8; border-radius: 5px;
  padding: 1.5px 6px; font-size: 11px; font-weight: 600; white-space: nowrap;
}
.mt-link {
  color: #2563eb; cursor: pointer; text-decoration: none; font-weight: 600;
  background: none; border: none; padding: 0; font-size: 12px; white-space: nowrap;
  font-family: inherit;
}
.mt-link:hover { text-decoration: underline; }

@media (prefers-color-scheme: dark) {
  .mt-toast { background: #1f2430; color: #f3f4f6; border-color: rgba(255,255,255,.09); box-shadow: 0 12px 36px rgba(0,0,0,.55), 0 3px 10px rgba(0,0,0,.4); }
  .mt-sub { color: #b6bcc8; }
  .mt-close { color: #6b7280; }
  .mt-close:hover { color: #d1d5db; background: rgba(255,255,255,.08); }
  .mt-foot { color: #9aa1ad; }
  .mt-bar { background: rgba(255,255,255,.1); }
  .mt-tag { background: rgba(96,165,250,.16); color: #93c5fd; }
  .mt-link { color: #7dabfb; }
}
`;

  /* ---------------------------------------------------------------- *
   * SVG 图标
   * ---------------------------------------------------------------- */

  const SVG = {
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/></svg>',
    spinner: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 3a9 9 0 1 0 9 9" /></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 13 4 4L19 7"/></svg>',
    cross: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8v5"/><circle cx="12" cy="16.5" r=".6" fill="currentColor"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
  };

  /* ---------------------------------------------------------------- *
   * 发送消息给 background
   * ---------------------------------------------------------------- */

  function sendBg(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (resp) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, msg: '扩展已更新，请刷新页面后重试' });
            return;
          }
          resolve(resp || { ok: false, msg: '没有响应' });
        });
      } catch (e) {
        resolve({ ok: false, msg: '扩展上下文已失效，请刷新页面' });
      }
    });
  }

  /* ---------------------------------------------------------------- *
   * 悬浮按钮
   * ---------------------------------------------------------------- */

  function ensureRoot() {
    if (state.host && document.documentElement.contains(state.host)) return;
    const host = document.createElement('div');
    host.id = '__metube_helper_root__';
    host.setAttribute('style', [
      'all: initial',
      'position: fixed', 'inset: 0', 'z-index: 2147483647',
      'pointer-events: none', 'display: block'
    ].join(' !important;') + ' !important');
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    shadow.appendChild(style);

    const toastBox = document.createElement('div');
    toastBox.className = 'mt-toastbox';
    shadow.appendChild(toastBox);

    document.documentElement.appendChild(host);
    state.host = host;
    state.shadow = shadow;
    state.toastBox = toastBox;
    state.btn = null;
  }

  function clampPos(pos) {
    const maxLeft = Math.max(MARGIN, window.innerWidth - BTN_SIZE - MARGIN);
    const maxTop = Math.max(MARGIN, window.innerHeight - BTN_SIZE - MARGIN);
    return {
      left: Math.min(Math.max(MARGIN, pos.left), maxLeft),
      top: Math.min(Math.max(MARGIN, pos.top), maxTop)
    };
  }

  function defaultPos() {
    return {
      left: window.innerWidth - BTN_SIZE - MARGIN,
      top: window.innerHeight - BTN_SIZE - MARGIN
    };
  }

  function showButton() {
    ensureRoot();
    if (state.btn) return;
    const btn = document.createElement('button');
    btn.className = 'mt-btn';
    btn.title = '发送到 MeTube（Alt+Shift+M）';
    btn.innerHTML = SVG.download;

    const pos = clampPos(state.pos || (state.settings && state.settings.floatingButtonPos) || defaultPos());
    state.pos = pos;
    btn.style.left = pos.left + 'px';
    btn.style.top = pos.top + 'px';
    btn.style.right = 'auto';
    btn.style.bottom = 'auto';

    btn.addEventListener('mousedown', onDragStart);
    btn.addEventListener('click', (e) => {
      if (state.drag && state.drag.moved) { e.preventDefault(); return; }
      e.preventDefault();
      triggerSend();
    });

    state.shadow.appendChild(btn);
    state.btn = btn;
  }

  function hideButton() {
    if (state.btn && state.btn.parentNode) state.btn.parentNode.removeChild(state.btn);
    state.btn = null;
  }

  function setBtnState(cls) {
    if (!state.btn) return;
    state.btn.classList.remove('mt-busy', 'mt-ok', 'mt-err');
    if (cls) state.btn.classList.add(cls);
    state.btn.innerHTML = cls === 'mt-busy' ? SVG.spinner
      : cls === 'mt-ok' ? SVG.check
        : cls === 'mt-err' ? SVG.cross
          : SVG.download;
  }

  function onDragStart(e) {
    if (e.button !== 0) return;
    const btn = state.btn;
    const rect = btn.getBoundingClientRect();
    state.drag = {
      startX: e.clientX, startY: e.clientY,
      offX: e.clientX - rect.left, offY: e.clientY - rect.top,
      moved: false
    };
    btn.style.transition = 'none';
    window.addEventListener('mousemove', onDragMove, true);
    window.addEventListener('mouseup', onDragEnd, true);
    e.preventDefault();
  }

  function onDragMove(e) {
    if (!state.drag || !state.btn) return;
    const dx = e.clientX - state.drag.startX;
    const dy = e.clientY - state.drag.startY;
    if (!state.drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    state.drag.moved = true;
    const pos = clampPos({
      left: e.clientX - state.drag.offX,
      top: e.clientY - state.drag.offY
    });
    state.pos = pos;
    state.btn.style.left = pos.left + 'px';
    state.btn.style.top = pos.top + 'px';
  }

  function onDragEnd() {
    window.removeEventListener('mousemove', onDragMove, true);
    window.removeEventListener('mouseup', onDragEnd, true);
    if (state.btn) state.btn.style.transition = '';
    const moved = state.drag && state.drag.moved;
    state.drag = null;
    if (moved && state.pos) sendBg({ type: 'SAVE_FLOAT_POS', pos: state.pos });
  }

  /* ---------------------------------------------------------------- *
   * 页内提示
   * ---------------------------------------------------------------- */

  function clearHideTimer() {
    if (state.hideTimer) { clearTimeout(state.hideTimer); state.hideTimer = null; }
  }

  function removeToast() {
    clearHideTimer();
    stopTrack();
    const el = state.toast;
    state.toast = null;
    if (!el) return;
    el.classList.add('mt-out');
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 240);
  }

  function scheduleHide(ms) {
    clearHideTimer();
    state.hideTimer = setTimeout(removeToast, ms);
  }

  /**
   * @param {object} p
   * ok / duplicate / loading / title / msg / url / site / quality / downloadType / serverName / track / id
   */
  function renderToast(p) {
    ensureRoot();
    clearHideTimer();
    stopTrack();

    if (state.toast && state.toast.parentNode) state.toast.parentNode.removeChild(state.toast);

    const toast = document.createElement('div');
    toast.className = 'mt-toast';

    let icoClass = 'busy';
    let ico = SVG.spinner;
    let title = '正在发送到 MeTube…';
    let sub = p.title || p.url || '';

    if (!p.loading) {
      if (p.ok && p.duplicate) {
        icoClass = 'warn'; ico = SVG.warn;
        title = '该视频已在 MeTube 中';
        sub = p.msg || p.title || '';
      } else if (p.ok) {
        icoClass = 'ok'; ico = SVG.check;
        title = '已发送到 MeTube';
        sub = p.title || p.msg || '';
      } else {
        icoClass = 'err'; ico = SVG.cross;
        title = '发送失败';
        sub = p.msg || '未知错误';
      }
    } else if (p.title) {
      sub = p.title;
    }

    const tags = [];
    if (!p.loading && p.ok && !p.duplicate) {
      if (p.downloadType) tags.push(p.downloadType === 'audio' ? '仅音频' : '视频');
      if (p.quality) tags.push(p.quality === 'best' ? '最高画质' : p.quality + 'p');
      if (p.site) tags.push(p.site);
    }

    toast.innerHTML = `
      <div class="mt-head">
        <div class="mt-ico ${icoClass}">${ico}</div>
        <div class="mt-body">
          <div class="mt-title"></div>
          <div class="mt-sub"></div>
        </div>
        <button class="mt-close" title="关闭">${SVG.close}</button>
      </div>
      <div class="mt-bar" hidden><i></i></div>
      <div class="mt-foot">
        <div class="mt-tags"></div>
        <button class="mt-link" data-act="panel">打开面板</button>
      </div>
    `;
    toast.querySelector('.mt-title').textContent = title;
    toast.querySelector('.mt-sub').textContent = sub;
    toast.querySelector('.mt-close').addEventListener('click', removeToast);
    toast.querySelector('[data-act="panel"]').addEventListener('click', () => {
      sendBg({ type: 'OPEN_PANEL' });
    });
    const tagBox = toast.querySelector('.mt-tags');
    tags.forEach((t) => {
      const s = document.createElement('span');
      s.className = 'mt-tag';
      s.textContent = t;
      tagBox.appendChild(s);
    });

    state.toastBox.appendChild(toast);
    state.toast = toast;

    if (p.loading) return;

    if (p.ok && !p.duplicate && p.track && p.id) {
      startTrack(p.id, toast);
    } else if (p.ok) {
      scheduleHide(4500);
    } else {
      scheduleHide(11000);
    }
  }

  /* ---------------------------------------------------------------- *
   * 进度跟踪
   * ---------------------------------------------------------------- */

  function stopTrack() {
    if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
    state.trackId = null;
  }

  function startTrack(id, toast) {
    state.trackId = id;
    const bar = toast.querySelector('.mt-bar');
    const fill = bar.querySelector('i');
    const foot = toast.querySelector('.mt-foot');
    bar.hidden = false;

    let ticks = 0;
    const tick = async () => {
      ticks++;
      if (ticks > 160) { stopTrack(); scheduleHide(3000); return; } // 最多约 6.5 分钟
      const r = await sendBg({ type: 'GET_HISTORY' });
      if (!state.toast || state.toast !== toast) { stopTrack(); return; }
      if (!r || !r.ok || !r.hist) return;

      const all = [].concat(r.hist.pending || [], r.hist.queue || [], r.hist.done || []);
      const item = all.find((x) => x.id === id);
      if (!item) return;

      const pct = typeof item.percent === 'number' ? Math.max(0, Math.min(100, item.percent)) : null;
      if (pct !== null) fill.style.width = pct + '%';

      const subEl = toast.querySelector('.mt-sub');
      if (item.title) subEl.textContent = item.title;

      const bits = [];
      if (item._stage !== 'done' && item.status !== 'finished') {
        bits.push(pct !== null ? pct.toFixed(1) + '%' : '处理中');
        if (item.speed) bits.push(humanSpeed(item.speed));
        if (item.eta) bits.push('剩余 ' + humanEta(item.eta));
      }

      let statusLine = foot.querySelector('.mt-link');
      if (item.status === 'finished') {
        bar.classList.add('ok');
        fill.style.width = '100%';
        toast.querySelector('.mt-title').textContent = '下载完成';
        toast.querySelector('.mt-ico').className = 'mt-ico ok';
        toast.querySelector('.mt-ico').innerHTML = SVG.check;
        foot.querySelector('.mt-tags').textContent = item.size ? humanSize(item.size) : '';
        stopTrack();
        scheduleHide(7000);
        return;
      }
      if (item.status === 'error') {
        bar.classList.add('err');
        toast.querySelector('.mt-title').textContent = '下载失败';
        toast.querySelector('.mt-ico').className = 'mt-ico err';
        toast.querySelector('.mt-ico').innerHTML = SVG.cross;
        toast.querySelector('.mt-sub').textContent = item.msg || item.error || '下载出错';
        stopTrack();
        scheduleHide(14000);
        return;
      }
      foot.querySelector('.mt-tags').textContent = bits.join(' · ');
      void statusLine;
    };

    state.pollTimer = setInterval(tick, 2500);
    tick();
  }

  function humanSize(bytes) {
    const n = Number(bytes);
    if (!n || n < 0) return '';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0; let v = n;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return (v >= 10 || i === 0 ? v.toFixed(0) : v.toFixed(1)) + ' ' + units[i];
  }
  function humanSpeed(bps) {
    const s = humanSize(bps);
    return s ? s + '/s' : '';
  }
  function humanEta(sec) {
    const n = Number(sec);
    if (!n || n < 0 || !isFinite(n)) return '';
    if (n < 60) return Math.round(n) + ' 秒';
    if (n < 3600) return Math.floor(n / 60) + ' 分 ' + Math.round(n % 60) + ' 秒';
    return Math.floor(n / 3600) + ' 小时 ' + Math.floor((n % 3600) / 60) + ' 分';
  }

  /* ---------------------------------------------------------------- *
   * 触发发送
   * ---------------------------------------------------------------- */

  let sending = false;

  async function triggerSend() {
    if (sending) return;
    sending = true;
    setBtnState('mt-busy');
    renderToast({ loading: true, url: location.href });

    const r = await sendBg({
      type: 'ADD_DOWNLOAD',
      url: location.href,
      forceBest: true,
      source: 'floating'
    });

    sending = false;
    // background 会推送正式的 SHOW_TOAST；若因故没收到，这里兜底
    setBtnState(r && r.ok ? 'mt-ok' : 'mt-err');
    setTimeout(() => setBtnState(null), 2600);
    if (!r || typeof r.ok !== 'boolean') {
      renderToast({ ok: false, msg: (r && r.msg) || '没有收到服务器响应' });
    }
  }

  /* ---------------------------------------------------------------- *
   * 来自 background 的消息
   * ---------------------------------------------------------------- */

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === 'SHOW_TOAST') {
      renderToast(msg.payload || {});
      if (state.btn) {
        setBtnState(msg.payload && msg.payload.ok ? 'mt-ok' : 'mt-err');
        setTimeout(() => setBtnState(null), 2600);
      }
      sendResponse({ ok: true });
    }
    return true;
  });

  /* ---------------------------------------------------------------- *
   * 初始化 + SPA 路由监听
   * ---------------------------------------------------------------- */

  async function init() {
    const r = await sendBg({ type: 'CONTENT_INIT' });
    if (r && r.ok && r.settings) state.settings = r.settings;
    syncVisibility();

    setInterval(() => {
      if (location.href !== state.lastHref) {
        state.lastHref = location.href;
        state.dismissed = false;
        removeToast();
        setTimeout(syncVisibility, 400);
      }
    }, 1200);

    window.addEventListener('resize', () => {
      if (!state.pos) return;
      state.pos = clampPos(state.pos);
      if (state.btn) {
        state.btn.style.left = state.pos.left + 'px';
        state.btn.style.top = state.pos.top + 'px';
      }
    });
  }

  function syncVisibility() {
    if (!state.settings) return;
    if (!state.settings.showFloatingButton || state.dismissed) { hideButton(); return; }
    if (isVideoPage()) showButton();
    else hideButton();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
