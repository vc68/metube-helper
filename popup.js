/**
 * popup 主界面逻辑
 */
import {
  VIDEO_QUALITIES, VIDEO_FORMATS, VIDEO_CODECS, AUDIO_FORMATS, DOWNLOAD_TYPES
} from './lib/store.js';
import { getSite, cleanUrl, siteName } from './lib/sites.js';
import {
  statusText, humanSize, humanSpeed, humanEta, normalizeBase
} from './lib/api.js';

const AUDIO_QUALITIES = [
  { id: 'best', text: '最高音质 (Best)' },
  { id: '320', text: '320 kbps' },
  { id: '192', text: '192 kbps' },
  { id: '128', text: '128 kbps' }
];

const $ = (id) => document.getElementById(id);

const state = {
  settings: null,
  server: null,
  tab: null,
  tabKey: 'queue',
  hist: null,
  pollTimer: null,
  histOk: false,
  edited: false
};

function bg(msg) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (r) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, msg: chrome.runtime.lastError.message });
          return;
        }
        resolve(r || { ok: false, msg: '无响应' });
      });
    } catch (e) {
      resolve({ ok: false, msg: String(e && e.message ? e.message : e) });
    }
  });
}

/* ------------------------------------------------------------------ *
 * 渲染：页面信息
 * ------------------------------------------------------------------ */

function renderPage() {
  const tab = state.tab;
  const raw = (tab && tab.url) || '';
  const title = (tab && tab.title) || '';

  const site = getSite(raw);
  $('siteDot').style.background = site ? site.color : '#9ca3af';

  let host = '';
  try { host = new URL(raw).hostname.replace(/^www\./, ''); } catch (e) { host = ''; }
  const name = site ? site.name : host;
  $('pageTitle').textContent = title ? title : (name || '当前标签页');
  $('pageTitle').title = title || raw;

  const cleaned = raw ? cleanUrl(raw, { stripPlaylist: state.settings && state.settings.stripPlaylistParams }) : '';
  $('urlInput').value = cleaned;

  const hint = $('pageHint');
  if (!raw || /^(chrome|edge|about|devtools|chrome-extension|moz-extension):/i.test(raw)) {
    hint.className = 'page-hint warn';
    hint.textContent = '当前是浏览器内置页面，请手动粘贴视频链接后发送。';
  } else if (cleaned && cleaned !== raw) {
    hint.className = 'page-hint';
    hint.textContent = '已自动清理追踪参数' + (state.settings && state.settings.stripPlaylistParams ? '，并去除播放列表参数' : '') + '。';
  } else {
    hint.className = 'page-hint';
    hint.textContent = name ? '来源：' + name : '';
  }
}

/* ------------------------------------------------------------------ *
 * 渲染：下载参数
 * ------------------------------------------------------------------ */

function fillSelect(el, options, value) {
  el.innerHTML = '';
  options.forEach((o) => {
    const opt = document.createElement('option');
    opt.value = o.id;
    opt.textContent = o.text;
    el.appendChild(opt);
  });
  if (value && options.some((o) => o.id === value)) el.value = value;
}

function renderOptions(preserve) {
  const p = (state.settings && state.settings.defaultProfile) || {};
  const type = preserve && $('selType').value ? $('selType').value : (p.downloadType || 'video');
  const isAudio = type === 'audio';

  if (!preserve) fillSelect($('selType'), DOWNLOAD_TYPES, type);

  const qualities = isAudio ? AUDIO_QUALITIES : VIDEO_QUALITIES;
  fillSelect($('selQuality'), qualities, preserve ? $('selQuality').value : (p.quality || 'best'));

  fillSelect(
    $('selFormat'),
    isAudio ? AUDIO_FORMATS : VIDEO_FORMATS,
    preserve ? $('selFormat').value : (p.format || (isAudio ? 'm4a' : 'any'))
  );

  $('codecWrap').classList.toggle('hidden', isAudio);
  if (!isAudio) {
    fillSelect($('selCodec'), VIDEO_CODECS, preserve ? $('selCodec').value : (p.codec || 'auto'));
  }
}

/* ------------------------------------------------------------------ *
 * 服务器状态
 * ------------------------------------------------------------------ */

async function refreshStatus(silent) {
  const dot = $('statusDot');
  const txt = $('statusText');
  const sub = $('brandSub');
  if (!silent) {
    dot.className = 'dot';
    txt.textContent = '检测中…';
  }
  const r = await bg({ type: 'PING' });
  const srv = state.server;
  if (r && r.online) {
    dot.className = 'dot online';
    txt.innerHTML = '';
    const b = document.createElement('b');
    b.textContent = srv ? srv.name : 'MeTube';
    txt.appendChild(b);
    txt.appendChild(document.createTextNode(
      ' · 在线' + (r.version ? ' · v' + r.version : '') + (r.ytdlp ? ' · yt-dlp ' + r.ytdlp : '')
    ));
    sub.textContent = (srv ? srv.name : 'MeTube') + ' · 已连接';
  } else {
    dot.className = 'dot offline';
    txt.textContent = (srv ? srv.name + ' · ' : '') + ((r && r.msg) || '离线');
    txt.title = (r && r.msg) || '';
    sub.textContent = '服务器未连接，点击齿轮检查设置';
  }
}

/* ------------------------------------------------------------------ *
 * 发送
 * ------------------------------------------------------------------ */

async function doSend() {
  const url = $('urlInput').value.trim();
  if (!url) {
    showBanner('err', '请先填写视频链接');
    $('urlInput').focus();
    return;
  }

  const btn = $('btnSend');
  const label = $('sendLabel');
  btn.disabled = true;
  btn.className = 'send busy';
  label.textContent = '正在发送…';
  $('banner').hidden = true;

  const override = {
    downloadType: $('selType').value,
    quality: $('selQuality').value,
    format: $('selFormat').value,
    codec: $('codecWrap').classList.contains('hidden') ? 'auto' : $('selCodec').value
  };

  const r = await bg({
    type: 'ADD_DOWNLOAD',
    url,
    override,
    forceBest: false,
    tabId: state.tab ? state.tab.id : undefined,
    source: 'popup'
  });

  btn.disabled = false;
  if (r && r.ok && r.duplicate) {
    btn.className = 'send';
    label.textContent = '发送到 MeTube';
    showBanner('warn', '该视频已在 MeTube 中，未重复添加。');
  } else if (r && r.ok) {
    btn.className = 'send ok';
    label.textContent = '发送成功';
    showBanner('ok', '已发送到 MeTube，开始下载。' + (r.title ? '\n' + r.title : ''));
    setTimeout(() => { btn.className = 'send'; label.textContent = '发送到 MeTube'; }, 2600);
    refreshList();
  } else {
    btn.className = 'send err';
    label.textContent = '发送失败';
    showBanner('err', (r && r.msg) || '未知错误');
    setTimeout(() => { btn.className = 'send'; label.textContent = '发送到 MeTube'; }, 3200);
  }
}

function showBanner(kind, text) {
  const b = $('banner');
  b.hidden = false;
  b.className = 'banner ' + kind;
  b.textContent = text;
}

/* ------------------------------------------------------------------ *
 * 下载列表
 * ------------------------------------------------------------------ */

function badgeClass(item) {
  if (item._stage === 'pending') return 'pending';
  if (item._stage === 'queue') {
    if (item.status === 'paused') return 'paused';
    if (item.status === 'downloading') return 'downloading';
    return 'pending';
  }
  if (item.status === 'finished') return 'finished';
  if (item.status === 'error') return 'error';
  return 'pending';
}

function renderList() {
  const list = $('list');
  const hist = state.hist;
  const key = state.tabKey;

  let items;
  if (!hist || !hist.ok) {
    items = [];
  } else if (key === 'queue') {
    items = [].concat(
      (hist.pending || []).map((x) => ({ ...x, _stage: 'pending' })),
      (hist.queue || []).map((x) => ({ ...x, _stage: 'queue' }))
    );
  } else {
    items = (hist.done || [])
      .map((x) => ({ ...x, _stage: 'done' }))
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
      .slice(0, 40);
  }

  $('cntQueue').textContent = hist && hist.ok ? (hist.pending || []).length + (hist.queue || []).length : '0';
  $('cntDone').textContent = hist && hist.ok ? (hist.done || []).length : '0';

  list.innerHTML = '';

  if (!hist || !hist.ok) {
    list.appendChild(emptyEl('无法获取下载列表\n' + ((hist && hist.msg) || '请检查服务器连接')));
    return;
  }
  if (!items.length) {
    list.appendChild(emptyEl(key === 'queue' ? '当前没有进行中的任务' : '还没有已完成的任务'));
    return;
  }

  items.forEach((item) => list.appendChild(itemEl(item)));
}

function emptyEl(text) {
  const d = document.createElement('div');
  d.className = 'empty';
  d.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/></svg>';
  const span = document.createElement('div');
  span.style.whiteSpace = 'pre-line';
  span.textContent = text;
  d.appendChild(span);
  return d;
}

function itemEl(item) {
  const el = document.createElement('div');
  el.className = 'item';

  const top = document.createElement('div');
  top.className = 'item-top';
  const title = document.createElement('div');
  title.className = 'item-title';
  title.textContent = item.title || item.url || '(无标题)';
  title.title = item.title || item.url || '';
  const badge = document.createElement('span');
  badge.className = 'item-badge ' + badgeClass(item);
  badge.textContent = statusText(item);
  top.appendChild(title);
  top.appendChild(badge);
  el.appendChild(top);

  const isActive = item._stage !== 'done' || item.status === 'downloading';
  const bar = document.createElement('div');
  bar.className = 'item-bar';
  const fill = document.createElement('i');
  bar.appendChild(fill);
  if (item.status === 'finished') {
    bar.classList.add('ok');
    fill.style.width = '100%';
  } else if (item.status === 'error') {
    bar.classList.add('err');
    fill.style.width = '100%';
  } else if (typeof item.percent === 'number') {
    fill.style.width = Math.max(0, Math.min(100, item.percent)) + '%';
  }
  if (isActive || item.status === 'error') el.appendChild(bar);

  if (item.status === 'error' && (item.msg || item.error)) {
    const err = document.createElement('div');
    err.className = 'item-err';
    err.textContent = item.msg || item.error;
    err.title = item.msg || item.error;
    el.appendChild(err);
  }

  const meta = document.createElement('div');
  meta.className = 'item-meta';
  const bits = [];
  if (typeof item.percent === 'number' && item._stage !== 'done') bits.push(item.percent.toFixed(1) + '%');
  if (item.speed) bits.push(humanSpeed(item.speed));
  if (item.eta) bits.push('剩余 ' + humanEta(item.eta));
  if (item.size) bits.push(humanSize(item.size));
  if (item.download_type === 'audio') bits.push('音频');
  if (item.quality) bits.push(item.quality === 'best' ? '最高' : item.quality + 'p');
  const info = document.createElement('span');
  info.textContent = bits.join(' · ');
  meta.appendChild(info);

  const sp = document.createElement('span');
  sp.className = 'sp';
  meta.appendChild(sp);

  if (item.status === 'finished') {
    meta.appendChild(mkAct('打开', () => openFile(item)));
  }
  if (item.status === 'error') {
    meta.appendChild(mkAct('重试', () => doAction('retry', item)));
  }
  if (item._stage !== 'done' && item.status !== 'downloading') {
    meta.appendChild(mkAct('开始', () => doAction('start', item)));
  }
  meta.appendChild(mkAct('删除', () => doAction('delete', item), true));

  el.appendChild(meta);
  return el;
}

function mkAct(label, fn, danger) {
  const b = document.createElement('button');
  b.className = 'item-act' + (danger ? ' danger' : '');
  b.textContent = label;
  b.addEventListener('click', fn);
  return b;
}

async function doAction(action, item) {
  const where = item._stage === 'done' ? 'done' : 'queue';

  // 乐观更新：删除时先从本地列表移除，避免 MeTube 持久化写入延迟导致的“点了没反应”
  if (action === 'delete' && state.hist) {
    ['pending', 'queue', 'done'].forEach((k) => {
      if (Array.isArray(state.hist[k])) {
        state.hist[k] = state.hist[k].filter((x) => x.id !== item.id);
      }
    });
    renderList();
  }

  const r = await bg({ type: 'BATCH_ACTION', action, ids: [item.id], where });
  if (!r || !r.ok) {
    showBanner('err', (r && r.msg) || '操作失败');
    refreshList();
    return;
  }
  setTimeout(refreshList, 1400);
}

function openFile(item) {
  if (!state.server) return;
  const base = normalizeBase(state.server.url);
  let url = base + '/';
  if (item.folder) {
    url += String(item.folder).split('/').filter(Boolean).map(encodeURIComponent).join('/') + '/';
  }
  url += encodeURIComponent(item.filename || '');
  bg({ type: 'OPEN_URL', url });
}

async function refreshList() {
  const r = await bg({ type: 'GET_HISTORY' });
  state.hist = r && r.hist ? r.hist : { ok: false, msg: (r && r.msg) || '' };
  if (r && r.server) state.server = r.server;
  renderList();
}

/* ------------------------------------------------------------------ *
 * 初始化
 * ------------------------------------------------------------------ */

function bindEvents() {
  $('btnOptions').addEventListener('click', () => { bg({ type: 'OPEN_OPTIONS' }); window.close(); });
  $('btnPanel').addEventListener('click', () => { bg({ type: 'OPEN_PANEL' }); window.close(); });
  $('btnRefresh').addEventListener('click', () => { refreshStatus(); refreshList(); });
  $('btnListRefresh').addEventListener('click', refreshList);
  $('btnSend').addEventListener('click', doSend);

  $('urlInput').addEventListener('input', () => { state.edited = true; });
  $('urlInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) doSend();
  });

  $('selType').addEventListener('change', () => renderOptions(false));

  document.querySelectorAll('.tab').forEach((t) => {
    t.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((x) => x.classList.remove('active'));
      t.classList.add('active');
      state.tabKey = t.dataset.key;
      renderList();
    });
  });
}

async function init() {
  bindEvents();

  const [sRes, tabs] = await Promise.all([
    bg({ type: 'GET_SETTINGS' }),
    chrome.tabs.query({ active: true, currentWindow: true })
  ]);

  state.settings = (sRes && sRes.settings) || null;
  state.tab = tabs && tabs[0] ? tabs[0] : null;

  const hRes = await bg({ type: 'GET_HISTORY' });
  if (hRes && hRes.server) state.server = hRes.server;

  renderPage();
  renderOptions(false);
  refreshStatus(true);
  await refreshList();

  state.pollTimer = setInterval(refreshList, 1800);
}

window.addEventListener('unload', () => {
  if (state.pollTimer) clearInterval(state.pollTimer);
});

init();
