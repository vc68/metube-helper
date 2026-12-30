/**
 * 设置页逻辑
 */
import {
  VIDEO_QUALITIES, VIDEO_FORMATS, VIDEO_CODECS, AUDIO_FORMATS, DOWNLOAD_TYPES,
  DEFAULT_SERVER_URL, uid
} from './lib/store.js';

const AUDIO_QUALITIES = [
  { id: 'best', text: '最高音质 (Best)' },
  { id: '320', text: '320 kbps' },
  { id: '192', text: '192 kbps' },
  { id: '128', text: '128 kbps' }
];

const $ = (id) => document.getElementById(id);

const state = { settings: null, saveTimer: null };

function bg(msg) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (r) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, msg: chrome.runtime.lastError.message });
          return;
        }
        resolve(r || { ok: false });
      });
    } catch (e) {
      resolve({ ok: false, msg: String(e && e.message ? e.message : e) });
    }
  });
}

/* ------------------------------------------------------------------ *
 * 保存
 * ------------------------------------------------------------------ */

async function save(patch, immediate) {
  if (!patch) return;
  clearTimeout(state.saveTimer);
  const run = async () => {
    const r = await bg({ type: 'SAVE_SETTINGS', patch });
    if (r && r.settings) state.settings = r.settings;
    flashSaved();
  };
  if (immediate) return run();
  state.saveTimer = setTimeout(run, 260);
}

function flashSaved() {
  const el = $('saveHint');
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 1100);
}

/* ------------------------------------------------------------------ *
 * 服务器列表
 * ------------------------------------------------------------------ */

function renderServers() {
  const box = $('serverList');
  box.innerHTML = '';
  const servers = state.settings.servers || [];

  servers.forEach((srv) => {
    const row = document.createElement('div');
    row.className = 'server-row' + (srv.id === state.settings.activeServerId ? ' active' : '');

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'activeServer';
    radio.checked = srv.id === state.settings.activeServerId;
    radio.title = '设为当前使用';
    radio.addEventListener('change', async () => {
      await save({ activeServerId: srv.id }, true);
      renderServers();
    });

    const name = document.createElement('input');
    name.type = 'text';
    name.className = 'sname';
    name.value = srv.name || '';
    name.placeholder = '名称';
    name.addEventListener('input', () => {
      srv.name = name.value;
      save({ servers });
    });

    const url = document.createElement('input');
    url.type = 'text';
    url.className = 'surl';
    url.value = srv.url || '';
    url.placeholder = 'http://192.168.1.10:8081';
    url.spellcheck = false;
    url.addEventListener('input', () => {
      srv.url = url.value;
      save({ servers });
    });

    const stat = document.createElement('span');
    stat.className = 'stat pending';
    stat.textContent = '未测试';

    const testBtn = document.createElement('button');
    testBtn.className = 'btn tiny';
    testBtn.textContent = '测试';
    testBtn.addEventListener('click', () => testServer(srv, stat, testBtn));

    const delBtn = document.createElement('button');
    delBtn.className = 'btn tiny danger';
    delBtn.textContent = '删除';
    delBtn.disabled = servers.length <= 1;
    delBtn.title = servers.length <= 1 ? '至少保留一台服务器' : '删除';
    delBtn.addEventListener('click', async () => {
      const next = servers.filter((x) => x.id !== srv.id);
      const patch = { servers: next };
      if (state.settings.activeServerId === srv.id) patch.activeServerId = next[0].id;
      await save(patch, true);
      renderServers();
    });

    row.appendChild(radio);
    row.appendChild(name);
    row.appendChild(url);
    row.appendChild(stat);
    row.appendChild(testBtn);
    row.appendChild(delBtn);
    box.appendChild(row);
  });
}

async function testServer(srv, statEl, btn) {
  statEl.className = 'stat pending';
  statEl.textContent = '测试中…';
  btn.disabled = true;
  const r = await bg({ type: 'PING', serverUrl: srv.url });
  btn.disabled = false;
  if (r && r.online) {
    statEl.className = 'stat ok';
    statEl.textContent = '在线' + (r.version ? ' v' + r.version : '');
  } else {
    statEl.className = 'stat err';
    statEl.textContent = '离线';
    statEl.title = (r && r.msg) || '';
  }
}

async function testAll() {
  const note = $('testResult');
  note.hidden = false;
  note.className = 'note info';
  note.textContent = '正在测试…';
  const servers = state.settings.servers || [];
  const results = [];
  for (const srv of servers) {
    const r = await bg({ type: 'PING', serverUrl: srv.url });
    results.push((srv.name || srv.url) + '：' + (r && r.online ? '在线 ' + (r.version || '') : '离线（' + ((r && r.msg) || '') + '）'));
  }
  const okAll = results.every((x) => x.includes('在线'));
  note.className = 'note ' + (okAll ? 'ok' : 'err');
  note.textContent = results.join('\n');
  note.style.whiteSpace = 'pre-line';
  renderServers();
}

/* ------------------------------------------------------------------ *
 * 下载参数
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

function renderProfile() {
  const p = state.settings.defaultProfile;
  fillSelect($('oType'), DOWNLOAD_TYPES, p.downloadType);
  refreshProfileOptions();
  $('oFolder').value = p.folder || '';
  $('oPlaylistLimit').value = p.playlistItemLimit || 0;
  $('oAutoStart').checked = p.autoStart !== false;
}

function refreshProfileOptions() {
  const p = state.settings.defaultProfile;
  const isAudio = $('oType').value === 'audio';
  fillSelect($('oQuality'), isAudio ? AUDIO_QUALITIES : VIDEO_QUALITIES, p.quality || 'best');
  fillSelect($('oFormat'), isAudio ? AUDIO_FORMATS : VIDEO_FORMATS, p.format || (isAudio ? 'm4a' : 'any'));
  $('fCodec').classList.toggle('hidden', isAudio);
  if (!isAudio) fillSelect($('oCodec'), VIDEO_CODECS, p.codec || 'auto');
}

function bindProfile() {
  $('oType').addEventListener('change', () => {
    const isAudio = $('oType').value === 'audio';
    const patch = {
      defaultProfile: {
        downloadType: $('oType').value,
        quality: 'best',
        format: isAudio ? 'm4a' : 'any',
        codec: 'auto'
      }
    };
    state.settings.defaultProfile = Object.assign({}, state.settings.defaultProfile, patch.defaultProfile);
    refreshProfileOptions();
    save(patch);
  });
  $('oQuality').addEventListener('change', () => save({ defaultProfile: { quality: $('oQuality').value } }));
  $('oFormat').addEventListener('change', () => save({ defaultProfile: { format: $('oFormat').value } }));
  $('oCodec').addEventListener('change', () => save({ defaultProfile: { codec: $('oCodec').value } }));
  $('oFolder').addEventListener('input', () => save({ defaultProfile: { folder: $('oFolder').value.trim() } }));
  $('oPlaylistLimit').addEventListener('input', () => save({ defaultProfile: { playlistItemLimit: Number($('oPlaylistLimit').value) || 0 } }));
  $('oAutoStart').addEventListener('change', () => save({ defaultProfile: { autoStart: $('oAutoStart').checked } }));
}

/* ------------------------------------------------------------------ *
 * 开关
 * ------------------------------------------------------------------ */

function bindSwitch(id, key) {
  const el = $(id);
  el.checked = !!state.settings[key];
  el.addEventListener('change', () => save({ [key]: el.checked }));
}

/* ------------------------------------------------------------------ *
 * 高级
 * ------------------------------------------------------------------ */

async function renderAdvanced() {
  const id = chrome.runtime.id;
  $('extId').textContent = id;
  $('extOrigin').textContent = 'chrome-extension://' + id;

  const r = await bg({ type: 'DNR_STATUS' });
  $('dnrStatus').textContent = r && r.ok
    ? (r.count > 0 ? '已启用（' + r.count + ' 条规则）' : '未生效（0 条规则）')
    : '读取失败';
}

function copyText(text, btn) {
  const done = () => {
    const old = btn.textContent;
    btn.textContent = '已复制';
    setTimeout(() => { btn.textContent = old; }, 1200);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
  } else {
    fallbackCopy(text, done);
  }
}

function fallbackCopy(text, done) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); done(); } catch (e) { /* ignore */ }
  document.body.removeChild(ta);
}

/* ------------------------------------------------------------------ *
 * 初始化
 * ------------------------------------------------------------------ */

async function init() {
  const r = await bg({ type: 'GET_SETTINGS' });
  state.settings = (r && r.settings) || null;
  if (!state.settings) {
    document.body.innerHTML = '<p style="padding:40px;text-align:center">无法读取设置，请重新打开本页。</p>';
    return;
  }

  renderServers();
  renderProfile();

  bindProfile();
  bindSwitch('oForceBest', 'forceBestQuality');
  bindSwitch('oStripPlaylist', 'stripPlaylistParams');
  bindSwitch('oDedupe', 'duplicateCheck');
  bindSwitch('oFloatBtn', 'showFloatingButton');
  bindSwitch('oPageToast', 'showPageToast');
  bindSwitch('oTrack', 'trackProgress');
  bindSwitch('oNotify', 'showSystemNotification');
  bindSwitch('oBadge', 'showBadge');

  $('btnAddServer').addEventListener('click', async () => {
    const servers = (state.settings.servers || []).concat([{
      id: uid(),
      name: 'MeTube ' + ((state.settings.servers || []).length + 1),
      url: DEFAULT_SERVER_URL
    }]);
    await save({ servers }, true);
    renderServers();
  });
  $('btnTestAll').addEventListener('click', testAll);
  $('btnCopyId').addEventListener('click', (e) => copyText(chrome.runtime.id, e.currentTarget));
  $('btnCopyOrigin').addEventListener('click', (e) => copyText('chrome-extension://' + chrome.runtime.id, e.currentTarget));
  $('btnSyncDnr').addEventListener('click', async () => {
    await bg({ type: 'SYNC_DNR' });
    renderAdvanced();
  });

  renderAdvanced();
}

init();
