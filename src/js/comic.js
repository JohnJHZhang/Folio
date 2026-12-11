/* Folio — 漫画阅读器：无缝竖向滚动（webtoon 模式） */
(function () {
  'use strict';
  const { $, esc, t, clamp } = U;
  const CM = {};

  const state = {
    open: false,
    bookId: null,
    pages: [],
    index: 0,
    fit: 'width',     // width | original
    _raf: 0,
  };

  function pageUrl(rel) {
    return 'folio-file:///' + encodeURI(String(rel).split('\\').join('/'));
  }

  function saveProgress() {
    if (!state.bookId || !state.pages.length) return;
    const p = state.pages.length <= 1 ? 1 : state.index / (state.pages.length - 1);
    const b = S.findBook(state.bookId);
    if (b) { b.lastPage = state.index; b.lastReadAt = Date.now(); }
    S.setProgress(state.bookId, Math.min(1, Math.max(0, p)), state.index);
  }

  /** 把所有页一次性叠进滚动容器；图片懒加载，长条漫画也不会一次解码完 */
  function render() {
    const stage = $('#cmStage');
    const total = state.pages.length;
    if (!total) {
      stage.innerHTML = `<div class="cm-empty">${esc(t('comic.noPages'))}</div>`;
      return;
    }
    stage.className = 'cm-stage flow fit-' + state.fit;
    stage.innerHTML = state.pages.map((p, i) =>
      `<img class="cm-page" data-i="${i}" src="${pageUrl(p.rel)}" alt="" loading="lazy" decoding="async">`
    ).join('');
    updateHud();
  }

  /** 当前页 = 视口垂直中心落在哪一页，与滚动位置天然对齐 */
  function currentIndex() {
    const stage = $('#cmStage');
    if (!stage) return 0;
    const imgs = stage.querySelectorAll('.cm-page');
    const n = imgs.length;
    if (!n) return 0;

    const stageRect = stage.getBoundingClientRect();
    const mid = stageRect.top + stage.clientHeight / 2;

    // 顶到最上面时直接返回 0，避免首屏因图片高度问题误判
    if (stage.scrollTop <= 1) return 0;

    for (let i = 0; i < n; i++) {
      const r = imgs[i].getBoundingClientRect();
      if (r.bottom > mid && r.top <= mid) return i;
      // 视口中心落在页与页的接缝上：取靠后的那页
      if (r.top > mid) return Math.max(0, i - 1);
    }
    return n - 1;
  }

  function updateHud() {
    const total = state.pages.length;
    const i = state.index;
    $('#cmPageNum').textContent = `${i + 1} / ${total}`;
    const pct = total <= 1 ? 100 : Math.round((i / (total - 1)) * 100);
    $('#cmBarFill').style.width = pct + '%';
    $('#cmPct').textContent = pct + '%';
    syncThumbActive();
  }

  function syncThumbActive() {
    const strip = $('#cmStrip');
    if (!strip) return;
    const on = strip.querySelector('.cm-thumb.on');
    if (on) on.classList.remove('on');
    const el = strip.querySelector(`.cm-thumb[data-i="${state.index}"]`);
    if (el) {
      el.classList.add('on');
      if (strip.classList.contains('show')) el.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
  }

  function renderStrip() {
    const strip = $('#cmStrip');
    if (!strip) return;
    if (!state.open) { strip.innerHTML = ''; return; }
    const total = state.pages.length;
    /*
     * v1.9.0（#9）：取消「超过 400 页就不给缩略图」的限制。
     * 长漫画恰恰最需要索引，直接砍掉等于把功能关死。
     * 改成窗口化渲染：只挂当前页附近的一段，其余用占位撑出滚动高度，
     * 页码与位置都不变，几千页也不会卡。
     */
    if (!total) { strip.innerHTML = ''; return; }
    renderStripWindow(true);
  }

  /* 窗口化缩略图的锚点：当前渲染的起止页 */
  const STRIP_WIN = 80;

  function renderStripWindow(reset) {
    const strip = $('#cmStrip');
    if (!strip || !state.open) return;
    const total = state.pages.length;
    if (!total) return;
    if (total <= STRIP_WIN * 2) {
      strip.innerHTML = state.pages.map((p, i) =>
        `<div class="cm-thumb ${i === state.index ? 'on' : ''}" data-i="${i}">
          <img src="${pageUrl(p.rel)}" alt="" loading="lazy">
          <span>${i + 1}</span>
        </div>`).join('');
      bindThumbs(strip);
      syncThumbActive();
      return;
    }
    /* 大图集：以当前页为中心开一个窗口，上下各留 30 页 */
    const half = Math.floor(STRIP_WIN / 2);
    const from = Math.max(0, Math.min(state.index - half, total - STRIP_WIN));
    const to = Math.min(total, from + STRIP_WIN);
    if (!reset && from === strip.dataset.from && to === strip.dataset.to) return;
    strip.dataset.from = from;
    strip.dataset.to = to;
    const topPad = from * 84;              // 缩略图高 78 + 间距 6
    const botPad = (total - to) * 84;
    strip.innerHTML =
      `<div class="cm-strip-pad" style="height:${topPad}px"></div>` +
      state.pages.slice(from, to).map((p, k) => {
        const i = from + k;
        return `<div class="cm-thumb ${i === state.index ? 'on' : ''}" data-i="${i}">
          <img src="${pageUrl(p.rel)}" alt="" loading="lazy">
          <span>${i + 1}</span>
        </div>`;
      }).join('') +
      `<div class="cm-strip-pad" style="height:${botPad}px"></div>`;
    bindThumbs(strip);
    syncThumbActive();
  }

  function bindThumbs(strip) {
    U.$$('.cm-thumb', strip).forEach((n) => {
      if (n.dataset.bound) return;
      n.dataset.bound = '1';
      n.addEventListener('click', () => go(Number(n.dataset.i), true));
    });
  }

  /** 跳到第 i 页：滚动到该页顶部 */
  function go(i, smooth) {
    const stage = $('#cmStage');
    const total = state.pages.length;
    if (!total || !stage) return;
    const idx = clamp(i, 0, total - 1);
    const img = stage.querySelector(`.cm-page[data-i="${idx}"]`);
    if (!img) return;
    state.index = idx;
    // 用当前渲染位置换算绝对滚动量，避免懒加载后 offsetTop 失效
    const delta = img.getBoundingClientRect().top - stage.getBoundingClientRect().top;
    stage.scrollTo({ top: stage.scrollTop + delta, behavior: smooth ? 'smooth' : 'auto' });
    updateHud();
    saveProgress();
  }
  CM.go = (i) => go(i, true);
  CM.next = () => go(state.index + 1, true);
  CM.prev = () => go(state.index - 1, true);

  /** 监听滚动：更新当前页与进度条（rAF 节流） */
  function onScroll() {
    if (state._raf) return;
    state._raf = requestAnimationFrame(() => {
      state._raf = 0;
      if (!state.open) return;
      const i = currentIndex();
      if (i !== state.index) {
        state.index = i;
        updateHud();
        saveProgress();
        /* v1.9.0（#9）：翻到窗口外时把缩略图窗口挪过去 */
        renderStripWindow(false);
      }
    });
  }

  /* v1.8.0：漫画阅读时长统计 */
  let cmSessionStart = 0;
  function cmFlush() {
    if (cmSessionStart) {
      S.addReadingTime('comic', Date.now() - cmSessionStart);
      cmSessionStart = 0;
    }
  }

  CM.open = async function (id) {
    const b = S.findBook(id);
    if (!b) return;
    S.state.activeBook = b;
    state.bookId = id;
    state.open = true;
    cmSessionStart = Date.now();
    if (window.REST) REST.setActive('comic', true);

    const root = $('#comic');
    root.classList.add('on');
    document.body.style.overflow = 'hidden';
    $('#cmTitle').textContent = b.title;
    $('#cmMeta').textContent = `${b.format || 'CBZ'} · ${b.comic && b.comic.pageCount ? b.comic.pageCount + ' ' + t('comic.pages') : ''}`;

    let pages = (b.comic && Array.isArray(b.comic.pages)) ? b.comic.pages : null;
    if (!pages || !pages.length) {
      const r = await window.folio.comicPages(id);
      pages = r.ok ? r.data.pages : [];
    }
    state.pages = pages || [];
    state.index = clamp(b.lastPage || 0, 0, Math.max(0, state.pages.length - 1));

    // 恢复上次阅读时选过的宽度模式
    state.fit = b.comicFit || 'width';
    U.$$('#cmFitSeg button').forEach((x) => x.classList.toggle('on', x.dataset.fit === state.fit));

    render();
    renderStrip();
    // 等首屏图片布局完成再定位，否则 offsetTop 全是 0
    requestAnimationFrame(() => {
      const stage = $('#cmStage');
      const img = stage.querySelector(`.cm-page[data-i="${state.index}"]`);
      if (img) stage.scrollTop = img.offsetTop;
      updateHud();
    });
  };

  CM.close = function () {
    cmFlush();
    if (window.REST) REST.setActive('comic', false);
    state.open = false;
    state.bookId = null;
    $('#comic').classList.remove('on');
    $('#cmStrip').classList.remove('show');
    document.body.style.overflow = '';
    if (window.LIB) { window.LIB.render(); window.LIB.renderDetail(); }
    if (window.App && window.App.refreshCounts) window.App.refreshCounts();
  };

  CM.init = function () {
    const stage = $('#cmStage');
    stage.addEventListener('scroll', onScroll, { passive: true });

    $('#cmClose').addEventListener('click', () => CM.close());
    const topBtn = $('#cmTopBtn');
    if (topBtn) topBtn.addEventListener('click', () => {
      stage.scrollTo({ top: 0, behavior: 'smooth' });
    });
    $('#cmStripBtn').addEventListener('click', () => {
      $('#cmStrip').classList.toggle('show');
      syncThumbActive();
    });

    // 宽度模式（竖滑场景下"适高"没有意义，只保留适宽与原尺寸）
    U.$$('#cmFitSeg button').forEach((b) => b.addEventListener('click', () => {
      state.fit = b.dataset.fit;
      U.$$('#cmFitSeg button').forEach((x) => x.classList.toggle('on', x === b));
      const keep = state.index;
      render();
      renderStrip();
      requestAnimationFrame(() => {
        const img = stage.querySelector(`.cm-page[data-i="${keep}"]`);
        if (img) stage.scrollTop = img.offsetTop;
      });
    }));

    // 上下翻页按钮 = 整屏滚动
    const pageStep = (dir) => {
      stage.scrollBy({ top: dir * (stage.clientHeight * 0.9), behavior: 'smooth' });
    };
    $('#cmPrev').addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.shiftKey) { CM.prev(); return; }
      pageStep(-1);
    });
    $('#cmNext').addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.shiftKey) { CM.next(); return; }
      pageStep(1);
    });

    // 键盘：↑↓/空格 整屏滚动，←→ 换页，Esc 退出
    document.addEventListener('keydown', (e) => {
      if (!state.open) return;
      if (e.key === 'Escape') { CM.close(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); CM.prev(); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); CM.next(); return; }
      if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault(); pageStep(1); return;
      }
      if (e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); pageStep(-1); }
    });

    // 滚轮交给浏览器原生滚动（无缝竖滑的核心），这里只兜底处理横向滚轮
    stage.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        stage.scrollBy({ top: e.deltaX, behavior: 'auto' });
      }
    }, { passive: false });
  };

  CM.state = state;
  /* v1.9.0（#9）：缩略图窗口渲染供调试与冒烟测试触发 */
  CM._renderStrip = () => renderStripWindow(true);
  window.CM = CM;
})();
