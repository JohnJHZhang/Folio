/* 竹卷 · Volumen — 首页数据看板
 *
 * v1.9.0（#14）：改为 IT 科技展示风格。
 *   - 顶栏由「问好」换成带版本号的状态面板（数据规模 / 今日时长 / 存储占用）
 *   - 三个模块卡改为「遥测」式读数，带扫描线与进度环
 *   - 存储占用于此展示（原来在侧栏左下角，已移除）
 *   - 隐私空间内容一律不参与计算：不展示即不泄露
 */
(function () {
  'use strict';
  const { $, esc, t, fmtNum } = U;

  const HOME = {};

  /** 把毫秒格式化成「X 小时 Y 分 / Y 分钟」 */
  function dur(ms) {
    const min = Math.floor((Number(ms) || 0) / 60000);
    if (!min) return '0 ' + t('home.min');
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (!h) return `${m} ${t('home.min')}`;
    return m ? `${h} ${t('home.hour')} ${m} ${t('home.min')}` : `${h} ${t('home.hour')}`;
  }

  /** 当天 0 点的时间戳（本地时区） */
  function startOfDay(ts) {
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  /** 本周一 0 点 */
  function startOfWeek(ts) {
    const d = new Date(startOfDay(ts));
    const wd = (d.getDay() + 6) % 7;   // 周一为 0
    d.setDate(d.getDate() - wd);
    return d.getTime();
  }

  /** 本月 1 日 0 点 */
  function startOfMonth(ts) {
    const d = new Date(ts);
    return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  }

  /**
   * 汇总公开（非隐私）条目。
   * book / audio-book / comic 分别统计，隐私空间内容完全排除。
   */
  function collect() {
    const list = S.books().filter((b) => !b.private);
    const isAudio = (b) => U.typeKey(b) === 'audiobook' || U.typeKey(b) === 'audio';
    const isComic = (b) => U.typeKey(b) === 'comic';
    const isBook = (b) => !isAudio(b) && !isComic(b);

    const group = (pick) => {
      const arr = list.filter(pick);
      const reading = arr.filter((b) => (b.progress || 0) > 0 && (b.progress || 0) < 0.995).length;
      const done = arr.filter((b) => (b.progress || 0) >= 0.995).length;
      const words = arr.reduce((a, b) => a + (b.words || 0), 0);
      const bytes = arr.reduce((a, b) => a + (b.bytes || 0), 0);
      return { total: arr.length, reading, done, unread: arr.length - reading - done, words, bytes };
    };

    return {
      all: { total: list.length, bytes: list.reduce((a, b) => a + (b.bytes || 0), 0) },
      book: group(isBook),
      audio: group(isAudio),
      comic: group(isComic),
    };
  }

  /** v1.9.0：进度环 —— 用 conic-gradient 画，不依赖 SVG 计算周长 */
  function ring(pct, size) {
    const v = Math.max(0, Math.min(100, Math.round(pct)));
    return `background:conic-gradient(var(--hm-acc) ${v * 3.6}deg, var(--hm-ring) 0deg);
      width:${size}px;height:${size}px`;
  }

  /** 一张模块卡：科技感读数 + 进度环 */
  function moduleCard(icon, title, g, key) {
    const pct = g.total ? (g.reading / g.total) * 100 : 0;
    return `
      <div class="hm-card" data-mod="${key}">
        <div class="hm-scan"></div>
        <div class="hm-head">
          <span class="hm-ic">${icon}</span>
          <span class="hm-t">${esc(title)}</span>
          <span class="hm-code">${esc(key.toUpperCase().slice(0, 4))}</span>
        </div>
        <div class="hm-main">
          <div class="hm-left">
            <div class="hm-big">${fmtNum ? fmtNum(g.reading) : g.reading}<span class="hm-unit">${esc(t('home.reading'))}</span></div>
            <div class="hm-sub">${esc(t('home.doneN', { n: g.done }))} · ${esc(t('home.totalN', { n: g.total }))}</div>
          </div>
          <div class="hm-ring-wrap">
            <div class="hm-ring" style="${ring(pct, 52)}">
              <div class="hm-ring-in">${Math.round(pct)}<i>%</i></div>
            </div>
          </div>
        </div>
        <div class="hm-bar"><i style="width:${pct}%"></i></div>
      </div>`;
  }

  /** 顶部状态条里的一组读数 */
  function statCell(k, v, d) {
    return `
      <div class="hm-cell">
        <div class="hm-cell-k">${esc(k)}</div>
        <div class="hm-cell-v">${esc(v)}</div>
        ${d ? `<div class="hm-cell-d">${esc(d)}</div>` : ''}
      </div>`;
  }

  /** 时长小卡 */
  function timeCard(label, ms, key) {
    return `
      <div class="hm-tcard" data-t="${esc(key || '')}">
        <div class="k">${esc(label)}</div>
        <div class="v">${esc(dur(ms))}</div>
      </div>`;
  }

  /* 存储数据由设置页统计后广播过来，避免首页自己去算两遍 */
  let storage = { total: 0, files: 0 };
  let storageParts = null;

  HOME.setStorage = function (s) {
    if (s) storage = s;
    const el = $('#hmStorageV');
    if (el) el.textContent = U.fmtBytes(storage.total);
    const bar = $('#hmStorageBar');
    if (bar) {
      const gb = storage.total / 1073741824;
      bar.style.width = Math.min(100, Math.max(2, gb * 100)) + '%';
    }
    const files = $('#hmStorageF');
    if (files) files.textContent = t('set.files', { n: storage.files });
  };

  HOME.render = function () {
    const body = $('#homeBody');
    if (!body) return;

    const g = collect();
    const now = Date.now();
    const today = S.sumReadingTime(startOfDay(now), now);
    const week = S.sumReadingTime(startOfWeek(now), now);
    const month = S.sumReadingTime(startOfMonth(now), now);
    const allKeys = Object.keys((S.state.settings.stats && S.state.settings.stats.days) || {}).sort();
    const total = allKeys.length
      ? S.sumReadingTime(allKeys[0], now)
      : { read: 0, listen: 0, comic: 0, total: 0 };

    const readingSum = g.book.reading + g.audio.reading + g.comic.reading;
    const ver = (S.state.sys && S.state.sys.version) || '1.9.0';
    const words = g.book.words || 0;

    body.innerHTML = `
      <div class="hm-wrap">
        <!-- 顶部遥测条 -->
        <section class="hm-panel">
          <div class="hm-panel-head">
            <div class="hm-brand">
              <span class="hm-dot-live"></span>
              <span class="hm-brand-t">VOLUMEN</span>
              <span class="hm-brand-v">v${esc(ver)}</span>
            </div>
            <div class="hm-brand-r">${esc(t('home.hello'))}</div>
          </div>
          <div class="hm-cells">
            ${statCell(t('home.stLibrary'), String(g.all.total), esc(t('home.summary', { n: readingSum })))}
            ${statCell(t('home.today'), dur(today.total), esc(t('home.week')) + ' ' + dur(week.total))}
            ${statCell(t('home.tWords'), words ? U.fmtNum ? U.fmtNum(words) : String(words) : '0', esc(t('nav.library')))}
            ${statCell(t('home.stStorage'), U.fmtBytes(storage.total), t('set.files', { n: storage.files }))}
          </div>
        </section>

        <div class="hm-sec-t">${esc(t('home.modules'))}</div>
        <div class="hm-grid">
          ${moduleCard(ICON.book, t('nav.library'), g.book, 'book')}
          ${moduleCard(ICON.headphone, t('nav.audiobooks'), g.audio, 'audio')}
          ${moduleCard(ICON.comic, t('nav.comics'), g.comic, 'comic')}
        </div>

        <div class="hm-2col">
          <section class="hm-panel hm-time">
            <div class="hm-ph">
              <span class="hm-ph-t">${esc(t('home.time'))}</span>
            </div>
            <div class="hm-tgrid">
              ${timeCard(t('home.today'), today.total, 'today')}
              ${timeCard(t('home.week'), week.total, 'week')}
              ${timeCard(t('home.month'), month.total, 'month')}
              ${timeCard(t('home.total'), total.total, 'all')}
            </div>
            <div class="hm-split">
              <div class="hm-split-row">
                <span class="hm-dot" style="background:var(--accent)"></span>
                <span class="hm-split-k">${esc(t('home.read'))}</span>
                <span class="hm-split-v">${esc(dur(total.read))}</span>
              </div>
              <div class="hm-split-row">
                <span class="hm-dot" style="background:#2ea36b"></span>
                <span class="hm-split-k">${esc(t('home.listen'))}</span>
                <span class="hm-split-v">${esc(dur(total.listen))}</span>
              </div>
              <div class="hm-split-row">
                <span class="hm-dot" style="background:#c98a2e"></span>
                <span class="hm-split-k">${esc(t('home.comicTime'))}</span>
                <span class="hm-split-v">${esc(dur(total.comic))}</span>
              </div>
            </div>
          </section>

          <!-- v1.9.0（#14）：本地存储展示从侧栏左下移到首页 -->
          <section class="hm-panel hm-store">
            <div class="hm-ph">
              <span class="hm-ph-t">${esc(t('nav.storage'))}</span>
              <div class="tb-spacer"></div>
              <span class="hm-store-v" id="hmStorageV">${esc(U.fmtBytes(storage.total))}</span>
            </div>
            <div class="hm-store-bar"><i id="hmStorageBar" style="width:0%"></i></div>
            <div class="hm-store-f" id="hmStorageF">${esc(t('set.files', { n: storage.files }))}</div>
            <div class="hm-store-grid" id="hmStorageGrid"></div>
            <button class="btn ghost sm" id="hmStoreClear" data-i18n="home.stManage">${esc(t('home.stManage'))}</button>
          </section>
        </div>

        <p class="hm-note">${esc(t('home.privacyNote'))}</p>
      </div>`;

    // 点卡片跳到对应模块
    const cards = U.$$('.hm-card', body);
    const views = ['library', 'audiobooks', 'comics'];
    cards.forEach((c, i) => {
      c.addEventListener('click', () => { if (window.App) App.goto(views[i]); });
    });

    // 存储细分与清缓存入口
    const clearBtn = $('#hmStoreClear');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        /*
         * v1.10.0（#7）：原来只 App.goto('settings')，落在设置的第一类「通用」上，
         * 用户以为按钮没生效。这里要直接切到「存储与缓存」分类。
         * 设置页可能还没渲染过，所以等一帧再切分类。
         */
        if (!window.App) return;
        App.goto('settings');
        setTimeout(() => {
          if (window.SETTINGS && SETTINGS.showSetCat) {
            SETTINGS.showSetCat('storage');
            SETTINGS.render();
          }
        }, 60);
      });
    }
    HOME.renderStorageParts();
    HOME.refresh();
  };

  /** 存储分区占用：数据来自 cache:stats */
  HOME.renderStorageParts = async function () {
    const grid = $('#hmStorageGrid');
    if (!grid) return;
    try {
      const r = await window.folio.cacheStats();
      if (!r.ok) { grid.innerHTML = ''; return; }
      storageParts = r.data.parts || {};
      const LABEL = {
        books: t('home.stBooks'), text: t('home.stBooks'),
        covers: t('home.stCovers'), comics: t('home.stComics'),
        audio: t('home.stAudio'), fonts: t('home.stFonts'),
        tmp: t('home.stTmp'), wallpapers: t('home.stWallpapers'),
        avatars: t('home.stAvatars'),
      };
      const rows = Object.keys(storageParts)
        .filter((k) => LABEL[k])
        .map((k) => {
          const v = storageParts[k] || {};
          return `<div class="hm-sp"><span class="hm-sp-k">${esc(LABEL[k])}</span>
            <span class="hm-sp-v">${esc(U.fmtBytes(v.bytes || 0))}</span></div>`;
        }).join('');
      grid.innerHTML = rows;
    } catch (_) { grid.innerHTML = ''; }
  };

  /** 拉一次磁盘占用并回填 */
  HOME.refresh = async function () {
    try {
      const r = await window.folio.diskUsage();
      if (r.ok) {
        storage = { total: r.data.total, files: r.data.files };
        HOME.setStorage(storage);
      }
    } catch (_) {}
  };

  window.HOME = HOME;
})();