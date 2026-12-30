/**
 * MeTube HTTP API 封装
 *
 * 说明：MeTube 的 cross_origin_guard 中间件会拒绝带 Origin 头的跨域请求。
 * 扩展通过 declarativeNetRequest 规则移除发往 MeTube 的 Origin 头（见 background.js），
 * 因此这里可以正常调用。
 */

const DEFAULT_TIMEOUT = 15000;
/** /add 会同步等待 yt-dlp 解析元数据，需要较长超时 */
export const ADD_TIMEOUT = 90000;

export function normalizeBase(url) {
  let u = String(url || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
  return u.replace(/\/+$/, '');
}

export function serverOrigin(url) {
  try {
    return new URL(normalizeBase(url)).origin;
  } catch (e) {
    return '';
  }
}

export function prettyHost(url) {
  try {
    const u = new URL(normalizeBase(url));
    return u.host;
  } catch (e) {
    return url || '';
  }
}

function friendlyNetworkError(err) {
  const m = String(err && err.message ? err.message : err);
  if (/abort/i.test(m)) return '请求超时，服务器没有及时响应';
  if (/failed to fetch|networkerror|load failed/i.test(m)) {
    return '无法连接 MeTube 服务器，请检查地址是否正确、服务是否在运行';
  }
  return m || '网络错误';
}

function friendlyHTTPError(status, text, data) {
  if (data && data.msg) return data.msg;
  if (status === 403) {
    if (/chrome-extension|CORS_ALLOWED_ORIGINS/i.test(text)) {
      return '服务器拒绝了扩展请求。请把扩展的 Origin 加入 MeTube 的 CORS_ALLOWED_ORIGINS（详见设置页）';
    }
    return '服务器拒绝访问（403）';
  }
  if (status === 404) return '接口不存在（404），请检查 MeTube 地址是否填错';
  if (status === 401) return '需要登录鉴权（401），请在 MeTube 中关闭鉴权或配置 Token';
  if (status >= 500) return `MeTube 服务器内部错误（${status}）`;
  return `请求失败（HTTP ${status}）`;
}

async function request(path, { base, method = 'GET', body, timeout = DEFAULT_TIMEOUT } = {}) {
  const url = normalizeBase(base) + path;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  const init = { method, signal: ctrl.signal, cache: 'no-store' };
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  try {
    const res = await fetch(url, init);
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch (e) { /* 非 JSON */ }
    return { ok: res.ok, status: res.status, text, data };
  } finally {
    clearTimeout(timer);
  }
}

/** 连通性检测：返回 { online, version, ytdlp, msg } */
export async function ping(base) {
  if (!normalizeBase(base)) return { online: false, msg: '未配置服务器地址' };
  try {
    const r = await request('/version', { base, timeout: 6000 });
    if (r.ok && r.data) {
      return {
        online: true,
        version: r.data.version || '',
        ytdlp: r.data['yt-dlp'] || r.data.ytdlp || '',
        msg: '在线'
      };
    }
    return { online: false, msg: friendlyHTTPError(r.status, r.text, r.data) };
  } catch (e) {
    return { online: false, msg: friendlyNetworkError(e) };
  }
}

/** 获取服务器支持的下载选项目录 */
export async function getFormats(base) {
  try {
    const r = await request('/formats', { base, timeout: 8000 });
    if (r.ok && r.data && r.data.download_type) return r.data;
  } catch (e) { /* 忽略，使用内置选项 */ }
  return null;
}

/** 获取下载列表 { done:[], queue:[], pending:[] } */
export async function getHistory(base) {
  const r = await request('/history', { base, timeout: 12000 });
  if (!r.ok) {
    return { ok: false, msg: friendlyHTTPError(r.status, r.text, r.data), done: [], queue: [], pending: [] };
  }
  const d = r.data || {};
  return {
    ok: true,
    done: Array.isArray(d.done) ? d.done : [],
    queue: Array.isArray(d.queue) ? d.queue : [],
    pending: Array.isArray(d.pending) ? d.pending : []
  };
}

/**
 * 添加下载
 * @returns {{ok:boolean, msg?:string, timeout?:boolean, data?:object}}
 */
export async function addDownload(base, payload) {
  if (!normalizeBase(base)) return { ok: false, msg: '未配置 MeTube 服务器地址' };
  try {
    const r = await request('/add', { base, method: 'POST', body: payload, timeout: ADD_TIMEOUT });
    if (!r.ok) {
      return { ok: false, msg: friendlyHTTPError(r.status, r.text, r.data), httpStatus: r.status };
    }
    if (r.data && r.data.status === 'error') {
      return { ok: false, msg: r.data.msg || '服务器返回错误' };
    }
    return { ok: true, data: r.data || {}, msg: '已加入下载队列' };
  } catch (e) {
    if (/abort/i.test(String(e && e.message))) {
      return { ok: false, timeout: true, msg: '解析超时，服务器可能仍在处理，请到 MeTube 面板确认' };
    }
    return { ok: false, msg: friendlyNetworkError(e) };
  }
}

/**
 * 批量操作
 * MeTube 的 /delete 需要 {where:'queue'|'done', ids:[...]}；
 * /retry 只接受单个 {id}；/start 接受 {ids:[...]}。
 */
export async function batchAction(base, action, ids, opts = {}) {
  const list = Array.isArray(ids) ? ids.filter(Boolean) : [];
  if (!list.length) return { ok: false, msg: '没有可操作的条目' };
  try {
    if (action === 'delete') {
      const body = { where: opts.where === 'queue' ? 'queue' : 'done', ids: list };
      if (opts.deleteFiles) body.delete_files = true;
      const r = await request('/delete', { base, method: 'POST', body, timeout: 20000 });
      if (!r.ok) return { ok: false, msg: friendlyHTTPError(r.status, r.text, r.data) };
      return { ok: true, data: r.data };
    }

    if (action === 'start') {
      const r = await request('/start', { base, method: 'POST', body: { ids: list }, timeout: 20000 });
      if (!r.ok) return { ok: false, msg: friendlyHTTPError(r.status, r.text, r.data) };
      return { ok: true, data: r.data };
    }

    if (action === 'retry') {
      for (const id of list) {
        const r = await request('/retry', { base, method: 'POST', body: { id }, timeout: 20000 });
        if (!r.ok) return { ok: false, msg: friendlyHTTPError(r.status, r.text, r.data) };
      }
      return { ok: true };
    }

    return { ok: false, msg: '未知操作' };
  } catch (e) {
    return { ok: false, msg: friendlyNetworkError(e) };
  }
}

/** 构造下载文件的公开地址 */
export function buildFileUrl(base, item, publicHost) {
  const root = (publicHost && publicHost.replace(/\/+$/, '')) || normalizeBase(base);
  let prefix = root + '/';
  if (item && item.folder) {
    prefix += String(item.folder).split('/').filter(Boolean).map(encodeURIComponent).join('/') + '/';
  }
  return prefix + encodeURIComponent(item && item.filename ? item.filename : '');
}

/** 人类可读的字节数 */
export function humanSize(bytes) {
  const n = Number(bytes);
  if (!n || n < 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return (v >= 10 || i === 0 ? v.toFixed(0) : v.toFixed(1)) + ' ' + units[i];
}

export function humanSpeed(bps) {
  const s = humanSize(bps);
  return s ? s + '/s' : '';
}

export function humanEta(sec) {
  const n = Number(sec);
  if (!n || n < 0 || !isFinite(n)) return '';
  if (n < 60) return Math.round(n) + ' 秒';
  if (n < 3600) return Math.floor(n / 60) + ' 分 ' + Math.round(n % 60) + ' 秒';
  return Math.floor(n / 3600) + ' 小时 ' + Math.floor((n % 3600) / 60) + ' 分';
}

/** 把 /history 的三段合并成带 stage 的统一列表 */
export function flattenHistory(hist) {
  const out = [];
  (hist.pending || []).forEach((i) => out.push({ ...i, _stage: 'pending' }));
  (hist.queue || []).forEach((i) => out.push({ ...i, _stage: 'queue' }));
  (hist.done || []).forEach((i) => out.push({ ...i, _stage: 'done' }));
  return out;
}

export function statusText(item) {
  if (!item) return '';
  if (item._stage === 'pending') return '排队中';
  if (item._stage === 'queue') {
    if (item.status === 'downloading') return '下载中';
    if (item.status === 'paused') return '已暂停';
    return '处理中';
  }
  switch (item.status) {
    case 'finished': return '已完成';
    case 'error': return '失败';
    case 'downloading': return '下载中';
    case 'paused': return '已暂停';
    default: return item.status || '完成';
  }
}
