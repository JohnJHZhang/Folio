/* Folio — 应用状态与持久化 */
(function () {
  'use strict';

  const DEFAULT_SETTINGS = {
    language: 'zh-CN',
    theme: 'light',
    accent: 'blue',
    density: 'comfy',
    viewMode: 'grid',
    sortKey: 'added',
    sortDir: 'desc',
    filterType: 'all',
    eyeCare: false,
    eyeCareWarmth: 55,
    readerFont: 'serif',
    fontSize: 17,
    lineHeight: 186,
    pageMargin: 34,
    readerTheme: 'light',
    detailOpen: true,
    sidebarOpen: true,
    // 隐私空间：passwordHash 为空表示未设密码
    privacy: { passwordHash: '', salt: '', locked: true },
    // 有声书播放器偏好
    audio: { rate: 1, volume: 0.8 },
    // 壁纸：light/dark 各自一套清晰度参数
    wallpaper: {
      rel: '',            // 相对资料库路径
      name: '',
      dataUrl: '',        // 内存缓存（大图不落盘 base64）
      fit: 'cover',
      light: { clarity: 100, blur: 0, dim: 42 },
      dark: { clarity: 74, blur: 4, dim: 46 },
    },
  };

  const state = {
    index: { version: 3, books: [], shelves: [], sources: [], settings: null },
    settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
    view: 'library',
    shelfId: null,
    query: '',
    selection: new Set(),
    selectMode: false,
    detailId: null,
    activeBook: null,     // 阅读中的项
    chapters: [],
    chapterIndex: 0,
    sys: {},
    ready: false,
  };

  function deepMerge(base, patch) {
    const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    for (const k of Object.keys(patch || {})) {
      const v = patch[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && typeof base[k] === 'object' && base[k] !== null) {
        out[k] = deepMerge(base[k], v);
      } else {
        out[k] = v;
      }
    }
    return out;
  }

  async function load() {
    const r = await window.folio.loadIndex();
    if (r && r.ok && r.data) {
      state.index = r.data;
      if (!Array.isArray(state.index.books)) state.index.books = [];
      if (!Array.isArray(state.index.shelves)) state.index.shelves = [];
      if (!Array.isArray(state.index.sources)) state.index.sources = [];
      state.settings = deepMerge(DEFAULT_SETTINGS, state.index.settings || {});
    }
    sanitizeWallpaper();
    state.ready = true;
    return state;
  }

  /**
   * 壁纸自愈：
   * 历史上曾把 base64 缩略图写进 dataUrl 并落盘，一旦 rel 为空就会用 1×1 的小图
   * 被 cover 拉伸铺满整屏（表现为整片粉红/深红）。此处以"磁盘上真有文件"为唯一判据，
   * 无效条目直接清空，dataUrl 仅作为运行时缓存不再参与持久化。
   */
  function sanitizeWallpaper() {
    const wp = state.settings.wallpaper;
    if (!wp || typeof wp !== 'object') {
      state.settings.wallpaper = JSON.parse(JSON.stringify(DEFAULT_SETTINGS.wallpaper));
      return false;
    }
    // 运行时缓存永不落盘
    delete wp.dataUrl;
    const rel = String(wp.rel || '').trim();
    if (!rel) {
      // 只有 dataUrl 残留 = 无效壁纸
      state.settings.wallpaper = JSON.parse(JSON.stringify(DEFAULT_SETTINGS.wallpaper));
      return true;
    }
    wp.rel = rel;
    if (!wp.light || typeof wp.light !== 'object') wp.light = { clarity: 100, blur: 0, dim: 42 };
    if (!wp.dark || typeof wp.dark !== 'object') wp.dark = { clarity: 74, blur: 4, dim: 46 };
    return false;
  }
  const saveDebounced = (() => {
    let timer = null;
    return () => {
      clearTimeout(timer);
      timer = setTimeout(() => saveNow(), 260);
    };
  })();

  async function saveNow() {
    // 落盘前剔除运行时字段，避免 base64 污染索引
    const settings = JSON.parse(JSON.stringify(state.settings));
    if (settings.wallpaper) delete settings.wallpaper.dataUrl;
    const payload = {
      version: 3,
      books: state.index.books,
      shelves: state.index.shelves,
      sources: state.index.sources,
      settings,
    };
    state.index = payload;
    await window.folio.saveIndex(payload);
  }

  function save() { saveDebounced(); }

  function saveSettings() {
    state.index.settings = state.settings;
    save();
  }

  /* ---- 书库查询 ---- */
  function books() { return state.index.books; }

  function findBook(id) {
    return state.index.books.find((b) => b.id === id) || null;
  }

  function shelves() { return state.index.shelves; }

  function shelfBookCount(shelfId) {
    return state.index.books.filter((b) => b.shelfId === shelfId).length;
  }

  function upsertBook(book) {
    const i = state.index.books.findIndex((b) => b.id === book.id);
    if (i >= 0) state.index.books[i] = Object.assign({}, state.index.books[i], book);
    else state.index.books.unshift(book);
    save();
  }

  function removeBooks(ids) {
    const set = new Set(ids);
    state.index.books = state.index.books.filter((b) => !set.has(b.id));
    save();
  }

  function toggleFavorite(id) {
    const b = findBook(id);
    if (!b) return false;
    b.favorite = !b.favorite;
    save();
    return b.favorite;
  }

  function setProgress(id, progress, chapterIndex) {
    const b = findBook(id);
    if (!b) return;
    b.progress = Math.max(0, Math.min(1, progress));
    if (chapterIndex != null) b.lastChapter = chapterIndex;
    b.lastReadAt = Date.now();
    save();
  }

  function addShelf(name, parentId) {
    const s = {
      id: 'sh-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: String(name).trim(),
      parentId: parentId || null,
      icon: 'folder',
      createdAt: Date.now(),
    };
    state.index.shelves.push(s);
    save();
    return s;
  }

  function renameShelf(id, name) {
    const s = state.index.shelves.find((x) => x.id === id);
    if (!s) return;
    s.name = String(name).trim();
    save();
  }

  function removeShelf(id) {
    state.index.shelves = state.index.shelves.filter((s) => s.id !== id);
    state.index.books.forEach((b) => { if (b.shelfId === id) b.shelfId = null; });
    if (state.shelfId === id) state.shelfId = null;
    save();
  }

  function moveBooks(ids, shelfId) {
    const set = new Set(ids);
    state.index.books.forEach((b) => { if (set.has(b.id)) b.shelfId = shelfId || null; });
    save();
  }

  /* ---- 隐私空间 ---- */
  const PRIV_HASH_ITER = 120000;

  function privCfg() {
    if (!state.settings.privacy || typeof state.settings.privacy !== 'object') {
      state.settings.privacy = { passwordHash: '', salt: '', locked: true };
    }
    return state.settings.privacy;
  }

  /** 隐私空间是否已设密码 */
  function privacyHasPassword() { return !!privCfg().passwordHash; }
  /** 隐私空间当前是否处于解锁状态 */
  function privacyUnlocked() { return !privacyHasPassword() ? false : !privCfg().locked; }

  /** PBKDF2-SHA256（WebCrypto），存 hash 不存明文 */
  async function hashPassword(pass, saltHex) {
    const enc = new TextEncoder();
    const salt = saltHex ? hexToBuf(saltHex) : crypto.getRandomValues(new Uint8Array(16));
    const key = await crypto.subtle.importKey('raw', enc.encode(String(pass)), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations: PRIV_HASH_ITER, hash: 'SHA-256' }, key, 256);
    return { hash: bufToHex(new Uint8Array(bits)), salt: bufToHex(new Uint8Array(salt)) };
  }
  function bufToHex(buf) {
    return Array.from(buf).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  function hexToBuf(hex) {
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }

  async function setPrivacyPassword(pass) {
    const { hash, salt } = await hashPassword(pass);
    const cfg = privCfg();
    cfg.passwordHash = hash;
    cfg.salt = salt;
    cfg.locked = false;      // 刚设置完保持解锁，避免立刻要求再输一次
    saveSettings();
    return true;
  }

  async function checkPrivacyPassword(pass) {
    const cfg = privCfg();
    if (!cfg.passwordHash) return false;
    const { hash } = await hashPassword(pass, cfg.salt);
    return hash === cfg.passwordHash;
  }

  async function unlockPrivacy(pass) {
    const ok = await checkPrivacyPassword(pass);
    if (!ok) return false;
    privCfg().locked = false;
    saveSettings();
    return true;
  }

  function lockPrivacy() {
    if (!privacyHasPassword()) return;
    privCfg().locked = true;
    saveSettings();
  }

  async function changePrivacyPassword(oldPass, newPass) {
    const ok = await checkPrivacyPassword(oldPass);
    if (!ok) return false;
    await setPrivacyPassword(newPass);
    return true;
  }

  /** 忘记密码：清空密码与隐私空间内全部条目（由调用方负责删文件） */
  function resetPrivacy() {
    const ids = state.index.books.filter((b) => b.private).map((b) => b.id);
    state.index.books = state.index.books.filter((b) => !b.private);
    state.settings.privacy = { passwordHash: '', salt: '', locked: true };
    saveSettings();
    return ids;
  }

  function setPrivate(ids, on) {
    const set = new Set(ids);
    state.index.books.forEach((b) => {
      if (!set.has(b.id)) return;
      if (on) { b.private = true; b.favorite = false; }
      else { b.private = false; }
    });
    save();
  }
  function privateBooks() { return state.index.books.filter((b) => b.private); }

  /* ---- 过滤 / 排序 ---- */
  function filtered() {
    const q = state.query.trim().toLowerCase();
    let list = state.index.books.slice();

    // 隐私内容永不进入书架 / 收藏 / 最近阅读
    if (state.view !== 'privacy') list = list.filter((b) => !b.private);

    if (state.view === 'favorites') list = list.filter((b) => b.favorite);
    if (state.view === 'recent') list = list.filter((b) => b.lastReadAt);
    // 有声书模块：有声书（多轨）与单集音频都归入此处
    if (state.view === 'audiobooks') {
      list = list.filter((b) => {
        const k = U.typeKey(b);
        return k === 'audiobook' || k === 'audio';
      });
    }
    if (state.shelfId) list = list.filter((b) => b.shelfId === state.shelfId);

    const ft = state.settings.filterType;
    if (ft === 'book' || ft === 'text' || ft === 'audio' || ft === 'comic' || ft === 'audiobook') {
      list = list.filter((b) => U.typeKey(b) === ft);
    }
    if (ft === 'fav') list = list.filter((b) => b.favorite);
    if (ft === 'unread') list = list.filter((b) => (b.progress || 0) < 0.995);
    if (ft === 'reading') list = list.filter((b) => (b.progress || 0) > 0 && (b.progress || 0) < 0.995);
    if (ft === 'done') list = list.filter((b) => (b.progress || 0) >= 0.995);

    if (q) {
      list = list.filter((b) =>
        (b.title || '').toLowerCase().includes(q) ||
        (b.author || '').toLowerCase().includes(q) ||
        (b.sourceName || '').toLowerCase().includes(q) ||
        (b.format || '').toLowerCase().includes(q) ||
        (b.tags || []).some((x) => String(x).toLowerCase().includes(q)));
    }

    const key = state.settings.sortKey;
    const dir = state.settings.sortDir === 'asc' ? 1 : -1;
    const cmp = (a, b) => {
      let va, vb;
      switch (key) {
        case 'title': va = (a.title || '').toLowerCase(); vb = (b.title || '').toLowerCase(); break;
        case 'author': va = (a.author || '').toLowerCase(); vb = (b.author || '').toLowerCase(); break;
        // 漫画按页数参与"字数"排序，否则整类都排在末尾
        case 'words': va = a.words || (a.comic && a.comic.pageCount) || 0;
          vb = b.words || (b.comic && b.comic.pageCount) || 0; break;
        case 'progress': va = a.progress || 0; vb = b.progress || 0; break;
        case 'size': va = a.bytes || 0; vb = b.bytes || 0; break;
        case 'recent': va = a.lastReadAt || 0; vb = b.lastReadAt || 0; break;
        default: va = a.addedAt || 0; vb = b.addedAt || 0;
      }
      if (typeof va === 'string') {
        const r = va.localeCompare(vb, undefined, { numeric: true, sensitivity: 'base' });
        return r * dir;
      }
      return (va - vb) * dir;
    };
    list.sort(cmp);

    if (state.view === 'recent') list.sort((a, b) => (b.lastReadAt || 0) - (a.lastReadAt || 0));
    return list;
  }

  window.S = {
    state, DEFAULT_SETTINGS, deepMerge,
    load, save, saveNow, saveSettings,
    books, findBook, shelves, shelfBookCount,
    upsertBook, removeBooks, toggleFavorite, setProgress,
    privacyHasPassword, privacyUnlocked, setPrivacyPassword, checkPrivacyPassword,
    unlockPrivacy, lockPrivacy, changePrivacyPassword, resetPrivacy, setPrivate, privateBooks,
    addShelf, renameShelf, removeShelf, moveBooks,
    filtered,
  };
})();
