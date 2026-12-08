/* Folio — 设置：语言、外观、阅读、壁纸、存储、关于 */
(function () {
  'use strict';
  const { $, $$, el, esc, t } = U;
  const SET = {};

  const ACCENTS = ['blue', 'graphite', 'teal', 'indigo', 'rose', 'amber'];
  const ACCENT_COLOR = {
    blue: '#0071e3', graphite: '#636366', teal: '#0f9b8e',
    indigo: '#5a54d6', rose: '#d05070', amber: '#b8801a',
  };

  /* ================= 自定义字体 ================= */
  // 已导入字体以 @font-face 注入页面，登记到 RD.customFonts 供阅读器使用
  let fontsCache = [];

  function fontFaceStyle() {
    let node = $('#fontFaces');
    if (!node) {
      node = document.createElement('style');
      node.id = 'fontFaces';
      document.head.appendChild(node);
    }
    return node;
  }

  function applyFontFaces(list) {
    const css = list.map((f) => `@font-face{
  font-family:"${f.family}";
  src:url("${f.url}");
  font-display:swap;
}`).join('\n');
    fontFaceStyle().textContent = css;
    if (window.RD && window.RD.setFontList) window.RD.setFontList(list);
  }

  async function loadFonts() {
    const r = await window.folio.listFonts();
    const list = (r && r.ok ? r.data : []).map((f) => ({
      rel: f.rel,
      url: f.url,
      // 主进程已记录原始文件名与稳定族名，直接沿用
      name: f.name || f.rel.split('/').pop(),
      family: f.family || 'FolioFont_' + String(f.rel).replace(/[^a-z0-9]/gi, ''),
      size: f.size || 0,
    }));
    fontsCache = list;
    applyFontFaces(list);
    // 族名漂移时把已选字体映射回来，避免导入后阅读器字体静默失效
    const st = S.state.settings;
    if (st.readerFont && st.readerFont.indexOf('FolioFont_') === 0 && !list.some((f) => f.family === st.readerFont)) {
      st.readerFont = 'serif';
    }
    if (window.RD && window.RD.setFontList) window.RD.setFontList(list);
    return list;
  }

  function renderFontOptions() {
    const st = S.state.settings;
    const sel = $('#fontSel');
    if (!sel) return;
    const builtin = [
      ['serif', 'Serif'], ['sans', 'Sans'], ['kai', 'Kai'],
    ];
    sel.innerHTML = builtin.map(([v, l]) => `<option value="${v}">${l}</option>`).join('') +
      fontsCache.map((f) => `<option value="${f.family}">${esc(f.name)}</option>`).join('');
    // 已选字体若已不存在，回退到衬线体
    const ok = builtin.some(([v]) => v === st.readerFont) || fontsCache.some((f) => f.family === st.readerFont);
    if (!ok) st.readerFont = 'serif';
    sel.value = st.readerFont;

    // 字体列表
    const box = $('#fontList');
    if (box) {
      box.innerHTML = fontsCache.length ? fontsCache.map((f) => `
        <div class="font-item" data-rel="${esc(f.rel)}">
          <span class="fi-name" style="font-family:'${esc(f.family)}'">${esc(f.name)}</span>
          <span class="fi-sample" style="font-family:'${esc(f.family)}'">Aa 你好 123</span>
          <button class="icon-btn fi-del" data-del="${esc(f.rel)}" title="${esc(t('shelf.menu.delete'))}">${ICON.trash}</button>
        </div>`).join('') : `<div class="font-empty">${esc(t('set.font.empty'))}</div>`;

      $$('#fontList [data-del]').forEach((b) => b.addEventListener('click', async (e) => {
        e.stopPropagation();
        const okDel = await UI.confirm(t('set.font.confirmDelete'));
        if (!okDel) return;
        const r = await window.folio.deleteFont(b.dataset.del);
        if (!r.ok) { UI.toast(t('msg.err', { msg: r.error }), 'err'); return; }
        await loadFonts();
        renderFontOptions();
        if (window.RD && window.RD.refreshFonts) window.RD.refreshFonts();
        UI.toast(t('set.font.deleted'));
      }));
    }

    // 阅读器浮层里的自定义字体按钮
    const seg = $('#rdFontCustom');
    if (seg) {
      seg.innerHTML = fontsCache.map((f) => `
        <button data-f="${esc(f.family)}" style="flex:1;font-family:'${esc(f.family)}'">${esc(f.name).slice(0, 8)}</button>`).join('');
      seg.classList.toggle('hide', !fontsCache.length);
      U.$$('#rdFontCustom button').forEach((b) => b.addEventListener('click', () => {
        S.state.settings.readerFont = b.dataset.f;
        S.saveSettings();
        U.$$('#rdFontCustom button').forEach((x) => x.classList.toggle('on', x === b));
        U.$$('#rdFontSeg button').forEach((x) => x.classList.remove('on'));
        if (window.RD) window.RD.applyStyle && window.RD.applyStyle();
      }));
    }
  }

  SET.loadFonts = loadFonts;
  SET.renderFontOptions = renderFontOptions;
  SET.fonts = () => fontsCache;

  SET.applyTheme = function () {
    const st = S.state.settings;
    const dark = st.theme === 'dark' ||
      (st.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.accent = st.accent || 'blue';
    $('#app').classList.toggle('dense', st.density === 'compact');
    window.folio.setTheme(st.theme === 'system' ? 'system' : st.theme);
    applyWallpaper(dark);
    applyEyeCare();
  };

  /* ---------------- 护眼模式 ---------------- */
  function applyEyeCare() {
    const st = S.state.settings;
    let layer = document.getElementById('eyeLayer');
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'eyeLayer';
      layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9990;opacity:0;transition:opacity .35s ease;mix-blend-mode:multiply';
      document.body.appendChild(layer);
    }
    if (st.eyeCare) {
      const w = st.eyeCareWarmth || 55;
      const alpha = 0.04 + (w / 100) * 0.14;
      layer.style.background = `linear-gradient(180deg, rgba(255,186,96,${alpha}), rgba(255,164,60,${alpha * 1.1}))`;
      layer.style.opacity = '1';
    } else {
      layer.style.opacity = '0';
    }
  }

  /* ---------------- 壁纸 ---------------- */
  /** 壁纸是否有效：只认磁盘上真实存在的文件，避免 1×1 base64 残留被拉伸成整屏色块 */
  function wallpaperSrc(wp) {
    const rel = String((wp && wp.rel) || '').trim().replace(/\\/g, '/');
    if (!rel) return '';
    return 'folio-file:///' + encodeURI(rel);
  }

  function applyWallpaper(dark) {
    const st = S.state.settings;
    const wp = st.wallpaper || {};
    const box = $('#wallpaper');
    const img = $('#wpImg');
    const scrim = $('#wpScrim');

    const src = wallpaperSrc(wp);
    if (!src) {
      box.classList.remove('on');
      img.style.backgroundImage = 'none';
      scrim.style.opacity = '0';
      document.body.classList.remove('has-wp');
      const root = document.documentElement.style;
      root.removeProperty('--sidebar');
      root.removeProperty('--toolbar');
      root.removeProperty('--panel');
      root.removeProperty('--card-veil');
      return;
    }
    box.classList.add('on');
    document.body.classList.add('has-wp');
    const cfg = dark ? (wp.dark || {}) : (wp.light || {});
    const clarity = cfg.clarity == null ? 100 : cfg.clarity;
    const blur = cfg.blur || 0;
    const dim = cfg.dim == null ? 40 : cfg.dim;

    img.style.backgroundImage = `url("${src}")`;
    const fit = wp.fit || 'cover';
    img.style.backgroundSize = fit === 'cover' ? 'cover' : fit === 'contain' ? 'contain' : 'auto';
    // 清晰度：低清晰度 → 降低对比/提升模糊 + 轻微降饱和
    const clarityBlur = (100 - clarity) / 100 * 2.2;
    const sat = 0.55 + clarity / 100 * 0.45;
    img.style.filter = `blur(${(blur + clarityBlur).toFixed(2)}px) saturate(${sat.toFixed(2)})`;
    scrim.style.background = dark ? '#0e0e10' : '#f2f2f4';
    scrim.style.opacity = String(dim / 100);
    // 面板半透明让壁纸透出来：遮罩越浓，面板越不透明以保住文字可读性
    const d = dim / 100;
    document.documentElement.style.setProperty('--sidebar', dark
      ? `rgba(28,28,30,${(0.34 + d * 0.46).toFixed(2)})`
      : `rgba(255,255,255,${(0.42 + d * 0.42).toFixed(2)})`);
    document.documentElement.style.setProperty('--toolbar', dark
      ? `rgba(22,22,24,${(0.36 + d * 0.42).toFixed(2)})`
      : `rgba(255,255,255,${(0.45 + d * 0.4).toFixed(2)})`);
    document.documentElement.style.setProperty('--panel', dark
      ? `rgba(30,30,33,${(0.46 + d * 0.42).toFixed(2)})`
      : `rgba(255,255,255,${(0.62 + d * 0.3).toFixed(2)})`);
    // 卡片文字衬底：随遮罩浓度一起加深，保证任何壁纸下文字都能读清
    document.documentElement.style.setProperty('--card-veil', dark
      ? `rgba(20,20,23,${(0.58 + d * 0.24).toFixed(2)})`
      : `rgba(255,255,255,${(0.72 + d * 0.16).toFixed(2)})`);
  }
  SET.applyWallpaper = applyWallpaper;

  function refreshWallpaperUI() {
    const st = S.state.settings;
    const wp = st.wallpaper || {};
    const dark = document.documentElement.dataset.theme === 'dark';
    const src = wallpaperSrc(wp);
    const has = !!src;

    $('#wpThumb').classList.toggle('has-img', has);
    $('#wpThumbLabel').textContent = has ? '' : t('set.wallpaper.none');
    $('#wpThumbInner').style.backgroundImage = has ? `url("${src}")` : 'none';
    $('#wpName').textContent = has ? t('set.wallpaper.active', { name: wp.name || '—' }) : t('set.wallpaper.none');

    // 未设置壁纸时，"移除壁纸"与适配/清晰度控件都没有意义，统一禁用
    $('#wpClear').disabled = !has;
    $('#wpCard').classList.toggle('no-wp', !has);
    $$('#wpCard input[type="range"], #wpFitSeg button').forEach((n) => { n.disabled = !has; });

    $$('#wpFitSeg button').forEach((b) => b.classList.toggle('on', b.dataset.fit === (wp.fit || 'cover')));
    const cfg = dark ? (wp.dark || {}) : (wp.light || {});
    const c = dark ? $('#wpDarkClarity') : $('#wpLightClarity');
    c.value = cfg.clarity == null ? 100 : cfg.clarity;
    $(dark ? '#wpDarkClarityVal' : '#wpLightClarityVal').textContent = c.value;
    const b = dark ? $('#wpDarkBlur') : $('#wpLightBlur');
    b.value = cfg.blur || 0;
    $(dark ? '#wpDarkBlurVal' : '#wpLightBlurVal').textContent = b.value;
    const d = dark ? $('#wpDarkDim') : $('#wpLightDim');
    d.value = cfg.dim == null ? 40 : cfg.dim;
    $(dark ? '#wpDarkDimVal' : '#wpLightDimVal').textContent = d.value;

    // 同时把另一模式的值也刷上（便于切换前后都准确）
    $$('#wpLightClarity, #wpDarkClarity, #wpLightBlur, #wpDarkBlur, #wpLightDim, #wpDarkDim').forEach((inp) => {
      const mode = inp.id.includes('Light') ? 'light' : 'dark';
      const field = inp.id.includes('Clarity') ? 'clarity' : inp.id.includes('Blur') ? 'blur' : 'dim';
      const v = (wp[mode] || {})[field];
      if (v != null) inp.value = v;
      const lab = document.getElementById(inp.id + 'Val');
      if (lab) lab.textContent = inp.value;
    });
  }

  /* ---------------- 渲染 ---------------- */
  SET.render = function () {
    const st = S.state.settings;

    // 语言
    const lg = $('#langGrid');
    lg.innerHTML = window.I18N.LANGS.map((l) => `
      <div class="lang-cell ${l.code === st.language ? 'on' : ''}" data-lang="${l.code}">
        <div class="gl">${esc(l.short)}</div>
        <div class="nm">${esc(l.label)}</div>
      </div>`).join('');
    $$('#langGrid .lang-cell').forEach((n) => n.addEventListener('click', () => {
      App.setLanguage(n.dataset.lang);
    }));
    $('#curLang').textContent = t('lang.' + st.language);

    // 主题 / 密度
    $('#themeSel').value = st.theme;
    $('#densitySel').value = st.density;
    renderFontOptions();

    // accent
    const row = $('#accentRow');
    row.innerHTML = ACCENTS.map((a) => `<div class="sw ${a === st.accent ? 'on' : ''}" data-accent="${a}"
      style="background:${ACCENT_COLOR[a]};color:${ACCENT_COLOR[a]}" title="${a}"></div>`).join('');
    $$('#accentRow .sw').forEach((n) => n.addEventListener('click', () => {
      st.accent = n.dataset.accent;
      $$('#accentRow .sw').forEach((x) => x.classList.toggle('on', x === n));
      SET.applyTheme(); S.saveSettings();
    }));

    // 护眼
    $('#eyeCareSw').classList.toggle('on', st.eyeCare);
    $('#eyeCareWarm').value = st.eyeCareWarmth;
    $('#eyeCareWarmVal').textContent = st.eyeCareWarmth;

    // 阅读
    $('#fontSizeRng').value = st.fontSize;
    $('#fontSizeVal').textContent = st.fontSize;
    $('#lineHeightRng').value = st.lineHeight;
    $('#lineHeightVal').textContent = (st.lineHeight / 100).toFixed(2);
    $('#marginRng').value = st.pageMargin;
    $('#marginVal').textContent = st.pageMargin;

    refreshWallpaperUI();
    refreshStorage();
    refreshAbout();
  };

  async function refreshStorage() {
    const r = await window.folio.diskUsage();
    if (r.ok) {
      $('#usageText').textContent = `${U.fmtBytes(r.data.total)} · ${t('set.files', { n: r.data.files })}`;
      const gb = r.data.total / 1073741824;
      $('#storageText').textContent = U.fmtBytes(r.data.total);
      $('#storageBar').style.width = Math.min(100, Math.max(2, gb * 100)) + '%';
    }
  }

  async function refreshAbout() {
    const sys = S.state.sys;
    $('#dataRoot').textContent = sys.dataRoot || '—';
    $('#aboutVer').textContent = 'v' + (sys.version || '1.3.0');
    const rows = [
      ['set.version', 'v' + (sys.version || '1.3.0')],
      ['set.platform', `${sys.platform === 'darwin' ? 'macOS' : 'Windows'} · ${sys.arch}`],
      ['set.backend', t('set.backend.local')],
      ['set.engine', `Electron ${sys.electron || '—'}`],
      ['set.channel', t('set.channel.stable')],
      ['set.cores', String(sys.cpus || '—')],
    ];
    $('#aboutMeta').innerHTML = rows.map(([k, v], i) => `
      <div class="am-cell">
        <div class="k">${esc(t(k))}</div>
        <div class="v ${i === 2 ? 'mono' : ''}">${esc(v)}</div>
      </div>`).join('') + `
      <div class="am-cell" style="grid-column:1 / -1">
        <div class="k">Chromium</div>
        <div class="v mono">${esc(sys.chrome || '—')} · Node ${esc(sys.node || '—')}</div>
      </div>`;
  }

  /* ---------------- 事件绑定 ---------------- */
  SET.init = function () {
    const st = () => S.state.settings;

    $('#themeSel').addEventListener('change', (e) => {
      st().theme = e.target.value;
      SET.applyTheme(); S.saveSettings(); refreshWallpaperUI();
    });
    $('#densitySel').addEventListener('change', (e) => {
      st().density = e.target.value;
      SET.applyTheme(); S.saveSettings();
    });
    $('#fontSel').addEventListener('change', (e) => {
      st().readerFont = e.target.value; S.saveSettings();
      if (window.RD && window.RD.applyStyle) window.RD.applyStyle();
    });

    $('#fontImport').addEventListener('click', async () => {
      const files = await window.folio.pickFiles({
        title: t('set.font.import'), multiple: true,
        filters: [{ name: 'Fonts', extensions: ['ttf', 'otf', 'ttc', 'woff', 'woff2'] }],
      });
      if (!files.length) return;
      const added = [];
      for (const f of files) {
        const r = await window.folio.importFont(f);
        if (r.ok) added.push(r.data.name);
        else UI.toast(t('msg.err', { msg: r.error }), 'err');
      }
      if (added.length) {
        await loadFonts();
        renderFontOptions();
        UI.toast(t('set.font.imported', { n: added.length }));
      }
    });

    $('#eyeCareSw').addEventListener('click', () => {
      st().eyeCare = !st().eyeCare;
      $('#eyeCareSw').classList.toggle('on', st().eyeCare);
      applyEyeCare(); S.saveSettings();
    });
    $('#eyeCareWarm').addEventListener('input', (e) => {
      st().eyeCareWarmth = Number(e.target.value);
      $('#eyeCareWarmVal').textContent = e.target.value;
      applyEyeCare(); S.saveSettings();
    });

    $('#fontSizeRng').addEventListener('input', (e) => {
      st().fontSize = Number(e.target.value);
      $('#fontSizeVal').textContent = e.target.value;
      S.saveSettings();
    });
    $('#lineHeightRng').addEventListener('input', (e) => {
      st().lineHeight = Number(e.target.value);
      $('#lineHeightVal').textContent = (e.target.value / 100).toFixed(2);
      S.saveSettings();
    });
    $('#marginRng').addEventListener('input', (e) => {
      st().pageMargin = Number(e.target.value);
      $('#marginVal').textContent = e.target.value;
      S.saveSettings();
    });

    /* 壁纸 */
    $('#wpPick').addEventListener('click', async () => {
      const files = await window.folio.pickFiles({
        title: t('set.wallpaper.pick'), multiple: false,
        filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'heic'] }],
      });
      if (!files.length) return;
      const r = await window.folio.importWallpaper(files[0]);
      if (!r.ok) { UI.toast(t('msg.err', { msg: r.error }), 'err'); return; }
      st().wallpaper.rel = r.data.rel;
      st().wallpaper.name = r.data.name;
      st().wallpaper.dataUrl = '';
      S.saveSettings();
      SET.applyTheme();
      refreshWallpaperUI();
      UI.toast(t('set.wallpaper.active', { name: r.data.name }));
    });

    $('#wpClear').addEventListener('click', () => {
      st().wallpaper = Object.assign({}, window.S.DEFAULT_SETTINGS.wallpaper);
      S.saveSettings();
      SET.applyTheme();
      refreshWallpaperUI();
    });

    $$('#wpFitSeg button').forEach((b) => b.addEventListener('click', () => {
      st().wallpaper.fit = b.dataset.fit;
      $$('#wpFitSeg button').forEach((x) => x.classList.toggle('on', x === b));
      SET.applyTheme(); S.saveSettings(); refreshWallpaperUI();
    }));

    const bindWp = (id, mode, field) => {
      const inp = $('#' + id);
      inp.addEventListener('input', () => {
        if (!st().wallpaper[mode]) st().wallpaper[mode] = {};
        st().wallpaper[mode][field] = Number(inp.value);
        $('#' + id + 'Val').textContent = inp.value;
        SET.applyTheme(); S.saveSettings();
      });
    };
    bindWp('wpLightClarity', 'light', 'clarity');
    bindWp('wpLightBlur', 'light', 'blur');
    bindWp('wpLightDim', 'light', 'dim');
    bindWp('wpDarkClarity', 'dark', 'clarity');
    bindWp('wpDarkBlur', 'dark', 'blur');
    bindWp('wpDarkDim', 'dark', 'dim');

    /* 存储 */
    $('#btnRevealRoot').addEventListener('click', () => window.folio.openPath(S.state.sys.dataRoot || ''));
    $('#btnClearTmp').addEventListener('click', async () => {
      const r = await window.folio.clearTmp();
      if (r.ok) { UI.toast(t('msg.saved')); refreshStorage(); }
    });
    $('#btnBackup').addEventListener('click', async () => {
      const target = await window.folio.saveFile({
        title: t('set.backup'),
        defaultPath: 'folio-index-' + new Date().toISOString().slice(0, 10) + '.json',
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (!target) return;
      const r = await window.folio.exportJson(target, {
        version: 3, books: S.books(), shelves: S.shelves(),
        sources: S.sources(), settings: S.state.settings,
      });
      if (r.ok) UI.toast(t('msg.exported', { path: target.split(/[\\/]/).pop() }));
    });
  };

  SET.refreshStorage = refreshStorage;
  SET.refreshAbout = refreshAbout;
  SET.refreshWallpaperUI = refreshWallpaperUI;

  /* 系统主题变化 */
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (S.state.settings.theme === 'system') { SET.applyTheme(); refreshWallpaperUI(); }
  });

  window.SETTINGS = SET;
})();
