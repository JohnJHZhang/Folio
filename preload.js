'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (ch, ...args) => ipcRenderer.invoke(ch, ...args);
const on = (ch, cb) => {
  const h = (_e, p) => cb(p);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};

contextBridge.exposeInMainWorld('folio', {
  // 索引
  loadIndex: () => invoke('index:load'),
  saveIndex: (idx) => invoke('index:save', idx),
  patchIndex: (patch) => invoke('index:patch', patch),

  // 系统
  sysInfo: () => invoke('sys:info'),
  setTheme: (mode) => invoke('sys:theme', mode),
  openPath: (p) => invoke('sys:openPath', p),
  openExternal: (u) => invoke('sys:openExternal', u),
  showItem: (p) => invoke('sys:showItem', p),
  diskUsage: () => invoke('sys:disk'),
  clearTmp: () => invoke('sys:clearTmp'),
  setTitle: (t) => invoke('sys:setTitle', t),
  setFullScreen: (v) => invoke('sys:setFullScreen', v),
  isFullScreen: () => invoke('sys:isFullScreen'),

  // 对话框
  pickFiles: (opts) => invoke('dialog:pickFiles', opts),
  pickDir: (opts) => invoke('dialog:pickDir', opts),
  saveFile: (opts) => invoke('dialog:saveFile', opts),

  // 书籍
  importBook: (p) => invoke('book:import', p),
  bookChapters: (id) => invoke('book:chapters', id),
  bookChapter: (id, i) => invoke('book:chapter', id, i),
  bookChaptersText: (id) => invoke('book:chaptersText', id),
  deleteBookText: (id) => invoke('book:deleteText', id),

  // 素材
  importText: (p) => invoke('media:importText', p),
  importAudio: (p) => invoke('media:importAudio', p),
  importAudiobook: (p) => invoke('audio:importBook', p),
  deleteAudiobook: (id) => invoke('audio:deleteBook', id),

  // 自定义字体
  importFont: (p) => invoke('font:import', p),
  deleteFont: (rel) => invoke('font:delete', rel),
  listFonts: () => invoke('font:list'),

  // 漫画
  importComic: (p) => invoke('comic:import', p),
  deleteComic: (id) => invoke('comic:delete', id),
  comicPages: (id) => invoke('comic:pages', id),

  // 书源
  parseSourceFile: (p) => invoke('source:parseFile', p),
  parseSourceUrl: (u) => invoke('source:parseUrl', u),
  parseSourceText: (t) => invoke('source:parseText', t),
  searchSource: (s, k, page) => invoke('source:search', s, k, page),
  sourceDetail: (s, u) => invoke('source:detail', s, u),
  sourceToc: (s, u) => invoke('source:toc', s ? s : null, u),
  sourceChapter: (s, u) => invoke('source:chapter', s, u),
  probeSource: (s) => invoke('source:probe', s),
  loginSource: (s, cred) => invoke('source:login', s, cred),
  downloadBook: (payload) => invoke('net:downloadBook', payload),

  // 壁纸
  importWallpaper: (p) => invoke('wallpaper:import', p),
  readWallpaper: (p) => invoke('wallpaper:read', p),

  // 导出
  exportText: (p, c) => invoke('export:text', p, c),
  exportJson: (p, o) => invoke('export:json', p, o),
  exportCopy: (p, b64) => invoke('export:copyBuffer', p, b64),

  // 菜单 / 事件
  setMenuLabels: (l) => invoke('i18n:menu', l),
  onMenu: (cb) => on('menu:action', cb),
  onDownloadProgress: (cb) => on('net:progress', cb),
});
