/**
 * 设置存储层：默认值、读写、合并
 * 使用 chrome.storage.sync 以便多设备同步
 */

export const DEFAULT_SERVER_URL = 'http://192.168.2.100:8081';

/** 画质（与 MeTube format_catalog 保持一致） */
export const VIDEO_QUALITIES = [
  { id: 'best', text: '最高画质 (Best)' },
  { id: '2160', text: '2160p / 4K' },
  { id: '1440', text: '1440p / 2K' },
  { id: '1080', text: '1080p' },
  { id: '720', text: '720p' },
  { id: '480', text: '480p' },
  { id: '360', text: '360p' },
  { id: '240', text: '240p' },
  { id: 'worst', text: '最低画质 (Worst)' }
];

export const VIDEO_FORMATS = [
  { id: 'any', text: '自动 (Auto)' },
  { id: 'mp4', text: 'MP4' },
  { id: 'ios', text: 'iOS 兼容' }
];

export const VIDEO_CODECS = [
  { id: 'auto', text: '自动 (Auto)' },
  { id: 'h264', text: 'H.264' },
  { id: 'h265', text: 'H.265 (HEVC)' },
  { id: 'av1', text: 'AV1' },
  { id: 'vp9', text: 'VP9' }
];

export const AUDIO_FORMATS = [
  { id: 'auto', text: '自动 (Auto)' },
  { id: 'm4a', text: 'M4A' },
  { id: 'mp3', text: 'MP3' },
  { id: 'opus', text: 'OPUS' },
  { id: 'wav', text: 'WAV' },
  { id: 'flac', text: 'FLAC' }
];

export const DOWNLOAD_TYPES = [
  { id: 'video', text: '视频' },
  { id: 'audio', text: '仅音频' }
];

export const DEFAULT_SETTINGS = {
  /** 多服务器配置 */
  servers: [{ id: 'default', name: '我的 MeTube', url: DEFAULT_SERVER_URL }],
  activeServerId: 'default',

  /** 默认下载参数 */
  defaultProfile: {
    downloadType: 'video',
    codec: 'auto',
    format: 'any',
    quality: 'best',
    folder: '',
    playlistItemLimit: 0,
    autoStart: true,
    splitByChapters: false,
    sponsorblock: false
  },

  /** 一键发送时强制使用最高画质 */
  forceBestQuality: true,
  /** 自动去掉播放列表参数，只下载当前视频 */
  stripPlaylistParams: true,
  /** 发送前检查是否已在队列中 */
  duplicateCheck: true,

  /** 界面 */
  showFloatingButton: true,
  floatingButtonPos: null,
  showPageToast: true,
  showSystemNotification: true,
  showBadge: true,
  trackProgress: true
};

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** 递归合并，patch 覆盖 base */
export function deepMerge(base, patch) {
  if (!isPlainObject(patch)) return patch === undefined ? base : patch;
  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (isPlainObject(v) && isPlainObject(out[k])) {
      out[k] = deepMerge(out[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function cloneDefaults() {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
}

export async function getSettings() {
  let raw = {};
  try {
    const got = await chrome.storage.sync.get('settings');
    raw = got.settings || {};
  } catch (e) {
    raw = {};
  }
  return deepMerge(cloneDefaults(), raw);
}

export async function saveSettings(patch) {
  const cur = await getSettings();
  const next = deepMerge(cur, patch);
  await chrome.storage.sync.set({ settings: next });
  return next;
}

export async function getActiveServer(settings) {
  const s = settings || (await getSettings());
  const list = Array.isArray(s.servers) && s.servers.length
    ? s.servers
    : cloneDefaults().servers;
  return list.find((x) => x.id === s.activeServerId) || list[0];
}

/** 生成一个短 id */
export function uid() {
  return 's' + Math.random().toString(36).slice(2, 9);
}
