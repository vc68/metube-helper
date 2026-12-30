/**
 * 站点识别与 URL 规范化
 */

/** 已知视频站点。hostRe 用 hostname 判断。 */
export const KNOWN_SITES = [
  { id: 'youtube', name: 'YouTube', color: '#ff0033', hostRe: /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i },
  { id: 'bilibili', name: '哔哩哔哩', color: '#00a1d6', hostRe: /(^|\.)(bilibili\.com|b23\.tv|acg\.tv)$/i },
  { id: 'twitter', name: 'X / Twitter', color: '#111111', hostRe: /(^|\.)(twitter\.com|x\.com|t\.co)$/i },
  { id: 'tiktok', name: 'TikTok', color: '#010101', hostRe: /(^|\.)tiktok\.com$/i },
  { id: 'douyin', name: '抖音', color: '#161823', hostRe: /(^|\.)(douyin\.com|iesdouyin\.com)$/i },
  { id: 'kuaishou', name: '快手', color: '#ff5000', hostRe: /(^|\.)(kuaishou\.com|gifshow\.com)$/i },
  { id: 'weibo', name: '微博', color: '#e6162d', hostRe: /(^|\.)(weibo\.com|weibo\.cn)$/i },
  { id: 'xiaohongshu', name: '小红书', color: '#ff2442', hostRe: /(^|\.)xiaohongshu\.com$/i },
  { id: 'vimeo', name: 'Vimeo', color: '#1ab7ea', hostRe: /(^|\.)vimeo\.com$/i },
  { id: 'twitch', name: 'Twitch', color: '#9146ff', hostRe: /(^|\.)twitch\.tv$/i },
  { id: 'instagram', name: 'Instagram', color: '#e1306c', hostRe: /(^|\.)instagram\.com$/i },
  { id: 'facebook', name: 'Facebook', color: '#1877f2', hostRe: /(^|\.)(facebook\.com|fb\.watch)$/i },
  { id: 'reddit', name: 'Reddit', color: '#ff4500', hostRe: /(^|\.)reddit\.com$/i },
  { id: 'nicovideo', name: 'niconico', color: '#252525', hostRe: /(^|\.)nicovideo\.jp$/i },
  { id: 'youku', name: '优酷', color: '#1a9eff', hostRe: /(^|\.)youku\.com$/i },
  { id: 'qqvideo', name: '腾讯视频', color: '#ff6d00', hostRe: /(^|\.)(v\.qq\.com|film\.qq\.com)$/i },
  { id: 'iqiyi', name: '爱奇艺', color: '#00be06', hostRe: /(^|\.)iqiyi\.com$/i },
  { id: 'mgtv', name: '芒果TV', color: '#ff6c00', hostRe: /(^|\.)mgtv\.com$/i },
  { id: 'ixigua', name: '西瓜视频', color: '#ff2d55', hostRe: /(^|\.)ixigua\.com$/i },
  { id: 'soundcloud', name: 'SoundCloud', color: '#ff5500', hostRe: /(^|\.)soundcloud\.com$/i },
  { id: 'xiaoyuzhou', name: '小宇宙', color: '#fa5a4b', hostRe: /(^|\.)xiaoyuzhoufm\.com$/i },
  { id: 'music163', name: '网易云音乐', color: '#c20c0c', hostRe: /(^|\.)(music\.163\.com|163cn\.tv)$/i },
  { id: 'qqmusic', name: 'QQ音乐', color: '#31c27c', hostRe: /(^|\.)(y\.qq\.com|c6\.y\.qq\.com)$/i }
];

/** 需要剔除的追踪参数 */
const TRACKING_PARAMS = [
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id',
  'fbclid', 'gclid', 'gclsrc', 'dclid', 'msclkid', 'yclid', 'twclid', 'igshid', 'mc_eid',
  'si', 'feature', 'pp', 'ab_channel', 'spm_id_from', 'spm_id_from_', 'vd_source',
  'share_source', 'share_medium', 'share_plat', 'share_tag', 'share_session_id',
  'share_times', 'share_origin', 'unique_k', 'from_source', 'from_spmid', 'from',
  'seid', 'buvid', 'bbid', 'msource', 'tab', 'broadcast_type', 'is_room_feed',
  'refer', 'referer', 'ref', 'source', 'share_token', 'weibo_id', 'wxshare',
  '_ga', '_gl', 's', 't', 'pp', 'start_radio', 'index'
];

/** YouTube 播放列表相关参数 */
const PLAYLIST_PARAMS = ['list', 'index', 'start_radio', 'playnext', 'pp'];

export function getSite(url) {
  try {
    const host = new URL(url).hostname;
    return KNOWN_SITES.find((s) => s.hostRe.test(host)) || null;
  } catch (e) {
    return null;
  }
}

export function siteName(url) {
  const s = getSite(url);
  if (s) return s.name;
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
}

/** 判断当前页面是否像「可下载的视频页」 */
export function looksLikeVideoPage(url, doc) {
  let u;
  try { u = new URL(url); } catch (e) { return false; }
  const site = getSite(url);
  const path = u.pathname;

  if (site && site.id === 'youtube') {
    return /^\/(watch|shorts|live|playlist)/.test(path) || u.hostname.includes('youtu.be');
  }
  if (site && site.id === 'bilibili') {
    if (u.hostname.includes('b23.tv')) return true;
    return /^\/(video|bangumi\/play|medialist|list|festival|read\/cv)/.test(path);
  }
  if (site && site.id === 'twitter') {
    return /\/status(es)?\//.test(path);
  }
  if (site && (site.id === 'douyin' || site.id === 'kuaishou')) {
    return /(video|note|share|short-video|photo)/.test(path) || !!u.search;
  }
  if (site && site.id === 'weibo') {
    return /(status|detail|tv\/show)/.test(path);
  }
  if (site && site.id === 'xiaohongshu') {
    return /(explore|discovery\/item)/.test(path);
  }
  if (site && ['vimeo', 'twitch', 'instagram', 'facebook', 'reddit', 'nicovideo'].includes(site.id)) {
    return path.length > 1;
  }
  if (site && ['youku', 'qqvideo', 'iqiyi', 'mgtv', 'ixigua'].includes(site.id)) {
    return /(v_show|cover|x\/(cover|page)|detail|play|\/video)/.test(path) || !!u.search;
  }
  if (site && ['soundcloud', 'xiaoyuzhou', 'music163', 'qqmusic'].includes(site.id)) {
    return path.length > 1;
  }

  // 通用兜底：页面存在时长 > 0 的视频元素
  if (doc) {
    const v = doc.querySelector('video');
    if (v && (v.duration > 0 || v.currentSrc || v.src)) return true;
    const og = doc.querySelector('meta[property="og:video"], meta[property="og:video:url"], meta[name="twitter:player"]');
    if (og) return true;
  }
  return false;
}

/**
 * 规范化 URL：去掉追踪参数、可选去掉播放列表参数
 * @param {string} raw
 * @param {{stripPlaylist?:boolean}} opts
 */
export function cleanUrl(raw, opts = {}) {
  let u;
  try { u = new URL(raw); } catch (e) { return raw; }
  const site = getSite(raw);
  const drop = new Set(TRACKING_PARAMS);
  if (opts.stripPlaylist) PLAYLIST_PARAMS.forEach((p) => drop.add(p));

  // YouTube 的 t 参数（时间戳）保留意义不大，但保留 start 也无害 —— 这里统一去掉 t/s
  const keep = [];
  for (const [k, v] of u.searchParams.entries()) {
    if (drop.has(k)) continue;
    keep.push([k, v]);
  }
  u.search = '';
  for (const [k, v] of keep) u.searchParams.append(k, v);

  // B 站去掉路径里的多余斜杠
  if (site && site.id === 'bilibili') {
    u.pathname = u.pathname.replace(/\/{2,}/g, '/');
  }
  u.hash = '';
  return u.toString();
}

/** 从 URL 提取用于匹配的稳定 key（去参数，用于去重） */
export function urlKey(raw) {
  try {
    const u = new URL(raw);
    if (/youtube\.com$/i.test(u.hostname) || /youtu\.be$/i.test(u.hostname)) {
      const v = u.searchParams.get('v');
      if (v) return 'yt:' + v;
      const m = u.pathname.match(/\/(shorts|live|embed)\/([\w-]+)/);
      if (m) return 'yt:' + m[2];
      if (u.hostname.includes('youtu.be')) return 'yt:' + u.pathname.slice(1);
    }
    if (/bilibili\.com$/i.test(u.hostname)) {
      const m = u.pathname.match(/\/(BV[\w]+|av\d+)/i);
      if (m) return 'bili:' + m[1].toLowerCase() + ':' + (u.searchParams.get('p') || '1');
    }
    u.search = '';
    u.hash = '';
    return u.toString();
  } catch (e) {
    return raw;
  }
}
