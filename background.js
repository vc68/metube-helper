/**
 * MeTube 助手 —— background service worker
 *
 * 职责：
 *  1. 维护 declarativeNetRequest 规则：移除发往 MeTube 服务器的 Origin 头
 *     （MeTube 的 cross_origin_guard 会 403 掉带扩展 Origin 的跨域请求）
 *  2. 右键菜单 / 快捷键 / 悬浮球 / 弹窗 的统一发送入口
 *  3. 结果反馈：页内 toast、系统通知、图标角标
 *  4. 代理 content script 的 API 请求（content script 自身无跨域能力）
 */

import {
  getSettings, saveSettings, getActiveServer, DEFAULT_SERVER_URL
} from './lib/store.js';
import {
  addDownload, getHistory, ping, flattenHistory, normalizeBase, serverOrigin, batchAction
} from './lib/api.js';
import { cleanUrl, urlKey, siteName } from './lib/sites.js';

const DNR_RULE_BASE_ID = 100;
const DNR_RULE_MAX = 40;
const ICON128 = 'icons/icon128.png';

/* ------------------------------------------------------------------ *
 * DNR：移除 Origin 头
 * ------------------------------------------------------------------ */

async function syncDnrRules() {
  const settings = await getSettings();
  const bases = (settings.servers || [])
    .map((s) => normalizeBase(s.url))
    .filter(Boolean);
  if (!bases.length) bases.push(normalizeBase(DEFAULT_SERVER_URL));

  const removeRuleIds = [];
  for (let i = 0; i < DNR_RULE_MAX; i++) removeRuleIds.push(DNR_RULE_BASE_ID + i);

  const addRules = [];
  const seen = new Set();
  bases.forEach((base) => {
    const origin = serverOrigin(base);
    if (!origin || seen.has(origin)) return;
    seen.add(origin);
    addRules.push({
      id: DNR_RULE_BASE_ID + addRules.length,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [{ header: 'origin', operation: 'remove' }]
      },
      condition: {
        // | 前缀表示从 URL 开头匹配，origin + '/' 可避免同主机不同端口的误伤
        urlFilter: '|' + base + '/',
        resourceTypes: ['xmlhttprequest', 'other']
      }
    });
  });

  try {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
    return { ok: true, count: addRules.length };
  } catch (e) {
    console.error('[MeTube] 安装 DNR 规则失败', e);
    return { ok: false, msg: String(e && e.message ? e.message : e) };
  }
}

async function dnrStatus() {
  try {
    const rules = await chrome.declarativeNetRequest.getDynamicRules();
    return rules.length;
  } catch (e) {
    return -1;
  }
}

/* ------------------------------------------------------------------ *
 * 反馈：角标 / 通知 / 页内 toast
 * ------------------------------------------------------------------ */

let badgeTimer = null;

async function setBadge(text, color, autoClearMs) {
  try {
    await chrome.action.setBadgeText({ text });
    if (color) await chrome.action.setBadgeBackgroundColor({ color });
  } catch (e) { /* ignore */ }
  if (badgeTimer) clearTimeout(badgeTimer);
  if (autoClearMs) {
    badgeTimer = setTimeout(() => {
      chrome.action.setBadgeText({ text: '' }).catch(() => {});
    }, autoClearMs);
  }
}

async function notify(title, message) {
  try {
    const settings = await getSettings();
    if (!settings.showSystemNotification) return;
    await chrome.notifications.create('metube-' + Date.now(), {
      type: 'basic',
      iconUrl: ICON128,
      title,
      message: message || '',
      priority: 2,
      silent: false
    });
  } catch (e) { /* ignore */ }
}

async function pushToast(tabId, payload) {
  if (typeof tabId !== 'number') return;
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'SHOW_TOAST', payload });
  } catch (e) {
    // content script 未注入（chrome:// 等页面），静默忽略
  }
}

/* ------------------------------------------------------------------ *
 * 发送下载
 * ------------------------------------------------------------------ */

function buildPayload(url, profile) {
  return {
    url,
    download_type: profile.downloadType || 'video',
    codec: profile.codec || 'auto',
    format: profile.format || 'any',
    quality: profile.quality || 'best',
    folder: profile.folder || '',
    playlist_item_limit: Number(profile.playlistItemLimit) || 0,
    auto_start: profile.autoStart !== false,
    split_by_chapters: !!profile.splitByChapters,
    sponsorblock: !!profile.sponsorblock
  };
}

async function findInHistory(base, key) {
  const hist = await getHistory(base);
  if (!hist.ok) return null;
  return flattenHistory(hist).find((i) => urlKey(i.url) === key) || null;
}

/**
 * 主发送流程
 * @param {object} p
 * @param {string} p.url           目标链接
 * @param {object} [p.override]    覆盖默认下载参数
 * @param {boolean} [p.forceBest]  是否强制最高画质
 * @param {number} [p.tabId]       用于推送页内提示
 * @param {string} [p.source]      popup | floating | context-menu | shortcut
 */
async function sendDownload(p) {
  const settings = await getSettings();
  const server = await getActiveServer(settings);
  const base = server.url;
  const key = urlKey(p.url);

  const profile = { ...settings.defaultProfile, ...(p.override || {}) };
  if (p.forceBest || (settings.forceBestQuality && !p.override)) {
    profile.downloadType = profile.downloadType === 'audio' ? 'audio' : 'video';
    profile.quality = 'best';
    if (profile.downloadType === 'video') {
      profile.format = 'any';
      profile.codec = 'auto';
    }
  }

  const cleaned = cleanUrl(p.url, { stripPlaylist: settings.stripPlaylistParams });
  const payload = buildPayload(cleaned, profile);

  const meta = {
    url: cleaned,
    rawUrl: p.url,
    site: siteName(p.url),
    title: '',
    quality: profile.quality,
    downloadType: profile.downloadType,
    serverName: server.name || base,
    source: p.source || 'unknown'
  };

  // 去重检查
  if (settings.duplicateCheck) {
    try {
      const exist = await findInHistory(base, key);
      if (exist) {
        const st = exist._stage === 'done' ? (exist.status === 'finished' ? '已完成' : '已存在') : '已在队列中';
        const res = {
          ok: true, duplicate: true,
          msg: `该视频${st}，未重复添加`,
          title: exist.title || meta.title,
          item: exist
        };
        await report(res, p, meta);
        return res;
      }
    } catch (e) { /* 去重失败不影响主流程 */ }
  }

  const r = await addDownload(base, payload);

  let result;
  if (r.ok) {
    // 尝试从历史里取回标题
    await new Promise((res) => setTimeout(res, 350));
    let item = null;
    try { item = await findInHistory(base, key); } catch (e) { /* ignore */ }
    if (item && item.title) meta.title = item.title;
    result = {
      ok: true,
      msg: '已发送到 MeTube，开始下载',
      title: meta.title,
      item
    };
  } else if (r.timeout) {
    // 超时兜底：可能其实已经加进去了
    let item = null;
    try { item = await findInHistory(base, key); } catch (e) { /* ignore */ }
    if (item) {
      if (item.title) meta.title = item.title;
      result = { ok: true, msg: '服务器仍在解析，已加入队列', title: meta.title, item };
    } else {
      result = { ok: false, msg: r.msg, title: meta.title };
    }
  } else {
    result = { ok: false, msg: r.msg, title: meta.title };
  }

  await report(result, p, meta);
  return result;
}

async function report(result, p, meta) {
  const settings = await getSettings();
  const tabId = typeof p.tabId === 'number' ? p.tabId : null;

  if (settings.showPageToast && tabId !== null) {
    await pushToast(tabId, {
      ok: result.ok,
      duplicate: !!result.duplicate,
      title: result.title || meta.title || meta.url,
      msg: result.msg,
      url: meta.url,
      site: meta.site,
      quality: meta.quality,
      downloadType: meta.downloadType,
      serverName: meta.serverName,
      track: settings.trackProgress && result.ok && !result.duplicate
    });
  }

  if (settings.showSystemNotification && tabId === null) {
    // 无页面上下文（如快捷键在 chrome:// 页面）时用系统通知
    await notify(
      result.ok ? 'MeTube 已接收' : 'MeTube 发送失败',
      (result.title ? result.title + '\n' : '') + (result.msg || '')
    );
  }

  if (settings.showBadge) {
    await setBadge(result.ok ? '✓' : '!', result.ok ? '#16a34a' : '#dc2626', 4000);
  }
}

/* ------------------------------------------------------------------ *
 * 右键菜单
 * ------------------------------------------------------------------ */

function createMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'metube-root',
      title: '发送到 MeTube',
      contexts: ['page', 'link', 'video', 'audio', 'frame', 'selection']
    });
    chrome.contextMenus.create({
      id: 'metube-page',
      parentId: 'metube-root',
      title: '发送当前页面',
      contexts: ['page', 'frame', 'video', 'audio', 'selection']
    });
    chrome.contextMenus.create({
      id: 'metube-link',
      parentId: 'metube-root',
      title: '发送此链接',
      contexts: ['link']
    });
    chrome.contextMenus.create({
      id: 'metube-media',
      parentId: 'metube-root',
      title: '发送此媒体文件',
      contexts: ['video', 'audio']
    });
    chrome.contextMenus.create({
      id: 'metube-sep',
      parentId: 'metube-root',
      type: 'separator',
      contexts: ['page', 'link', 'video', 'audio', 'frame', 'selection']
    });
    chrome.contextMenus.create({
      id: 'metube-panel',
      parentId: 'metube-root',
      title: '打开 MeTube 下载面板',
      contexts: ['page', 'link', 'video', 'audio', 'frame', 'selection']
    });
  });
}

async function openPanel() {
  const settings = await getSettings();
  const server = await getActiveServer(settings);
  await chrome.tabs.create({ url: normalizeBase(server.url) + '/' });
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'metube-panel') return openPanel();

  const tabId = tab && tab.id;
  let url = null;
  if (info.menuItemId === 'metube-link') url = info.linkUrl;
  else if (info.menuItemId === 'metube-media') url = info.srcUrl || (tab && tab.url);
  else url = (tab && tab.url) || info.pageUrl;

  if (!url) return;
  await sendDownload({ url, forceBest: true, tabId, source: 'context-menu' });
});

/* ------------------------------------------------------------------ *
 * 快捷键
 * ------------------------------------------------------------------ */

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'send-to-metube') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url || /^(chrome|edge|about|devtools|chrome-extension):/i.test(tab.url)) {
    await notify('无法发送', '当前页面不支持发送（浏览器内置页面）');
    return;
  }
  await sendDownload({ url: tab.url, forceBest: true, tabId: tab.id, source: 'shortcut' });
});

/* ------------------------------------------------------------------ *
 * 消息路由
 * ------------------------------------------------------------------ */

async function handleMessage(msg, sender) {
  switch (msg && msg.type) {
    case 'CONTENT_INIT': {
      const settings = await getSettings();
      const server = await getActiveServer(settings);
      return {
        ok: true,
        settings: {
          showFloatingButton: settings.showFloatingButton,
          floatingButtonPos: settings.floatingButtonPos,
          showPageToast: settings.showPageToast
        },
        server: { name: server.name, url: server.url }
      };
    }

    case 'ADD_DOWNLOAD': {
      const tabId = sender && sender.tab ? sender.tab.id : msg.tabId;
      return sendDownload({
        url: msg.url,
        override: msg.override,
        forceBest: msg.forceBest,
        tabId,
        source: msg.source || 'unknown'
      });
    }

    case 'GET_HISTORY': {
      const settings = await getSettings();
      const server = await getActiveServer(settings);
      const hist = await getHistory(server.url);
      return { ok: hist.ok, msg: hist.msg, hist, server: { name: server.name, url: server.url } };
    }

    case 'PING': {
      const settings = await getSettings();
      const server = await getActiveServer(settings);
      const r = await ping(msg.serverUrl || server.url);
      return r;
    }

    case 'GET_SETTINGS':
      return { ok: true, settings: await getSettings() };

    case 'SAVE_SETTINGS': {
      const next = await saveSettings(msg.patch || {});
      await syncDnrRules();
      return { ok: true, settings: next };
    }

    case 'SYNC_DNR':
      return syncDnrRules();

    case 'DNR_STATUS':
      return { ok: true, count: await dnrStatus() };

    case 'OPEN_OPTIONS':
      chrome.runtime.openOptionsPage();
      return { ok: true };

    case 'OPEN_PANEL':
      await openPanel();
      return { ok: true };

    case 'OPEN_URL':
      if (msg.url) await chrome.tabs.create({ url: msg.url });
      return { ok: true };

    case 'SAVE_FLOAT_POS': {
      await saveSettings({ floatingButtonPos: msg.pos });
      return { ok: true };
    }

    case 'BATCH_ACTION': {
      const settings = await getSettings();
      const server = await getActiveServer(settings);
      return batchAction(server.url, msg.action, msg.ids, {
        where: msg.where,
        deleteFiles: msg.deleteFiles
      });
    }

    default:
      return { ok: false, msg: '未知消息类型: ' + (msg && msg.type) };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handleMessage(msg, sender)
    .then((r) => sendResponse(r || { ok: true }))
    .catch((e) => sendResponse({ ok: false, msg: String(e && e.message ? e.message : e) }));
  return true; // 异步响应
});

/* ------------------------------------------------------------------ *
 * 生命周期
 * ------------------------------------------------------------------ */

chrome.runtime.onInstalled.addListener(async (details) => {
  createMenus();
  await syncDnrRules();
  await setBadge('', '#16a34a', 0);
  if (details.reason === 'install') {
    chrome.runtime.openOptionsPage();
  }
});

chrome.runtime.onStartup.addListener(async () => {
  createMenus();
  await syncDnrRules();
});

// service worker 每次被唤醒都确保规则存在
syncDnrRules();
