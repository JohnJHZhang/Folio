/* Folio — 阅读器：章节、进度、字体、配色、护眼 */
(function () {
  'use strict';
  const { $, el, esc, t, clamp } = U;
  const RD = {};

  const FONTS = {
    serif: 'var(--font-read)',
    sans: 'var(--font-sans-read)',
    kai: '"Kaiti SC", "STKaiti", "KaiTi", "Hiragino Mincho ProN", var(--font-read)',
  };

  /* 自定义字体：由 settings.js 注入 @font-face 后登记到这里，供阅读器按字体族使用 */
  RD.customFonts = [];
  RD.setFontList = function (list) {
    RD.customFonts = Array.isArray(list) ? list : [];
  };
  function resolveFont(key) {
    if (FONTS[key]) return FONTS[key];
    const hit = RD.customFonts.find((f) => f.family === key);
    if (hit) return `"${hit.family}", var(--font-read)`;
    return FONTS.serif;
  }

  let audioURL = null;

  function applyStyle() {
    const st = S.state.settings;
    const root = $('#reader');
    root.dataset.rd = st.readerTheme || 'light';
    const page = $('#rdPage');
    page.style.setProperty('--rd-fs', st.fontSize + 'px');
    page.style.setProperty('--rd-lh', (st.lineHeight / 100).toString());
    page.style.setProperty('--rd-pad', st.pageMargin + 'px');
    page.style.setProperty('--rd-font', resolveFont(st.readerFont));
    page.style.setProperty('--rd-w', st.readerWide ? '100%' : '680px');

    $('#rdFs').value = st.fontSize;
    $('#rdFsV').textContent = st.fontSize;
    $('#rdLh').value = st.lineHeight;
    $('#rdLhV').textContent = (st.lineHeight / 100).toFixed(2);
    $('#rdPad').value = st.pageMargin;
    $('#rdPadV').textContent = st.pageMargin;
    U.$$('#rdFontSeg button').forEach((b) => b.classList.toggle('on', b.dataset.f === st.readerFont));
    U.$$('#rdFontCustom button').forEach((b) => b.classList.toggle('on', b.dataset.f === st.readerFont));
    U.$$('#rdThemes .rd-theme-sw').forEach((b) => b.classList.toggle('on', b.dataset.rd === st.readerTheme));
  }

  function updateProgress() {
    const b = S.state.activeBook;
    if (!b) return;
    const total = S.state.chapters.length || 1;
    const sc = $('#rdScroll');
    const inChap = sc && sc.scrollHeight > sc.clientHeight
      ? sc.scrollTop / Math.max(1, sc.scrollHeight - sc.clientHeight)
      : 0;
    const frac = clamp((S.state.chapterIndex + inChap) / total, 0, 1);
    const pct = Math.round(frac * 100);
    $('#rdPct').textContent = pct + '%';
    $('#rdBarFill').style.width = pct + '%';
    $('#rdPos').textContent = total > 1
      ? `${S.state.chapterIndex + 1} / ${total}`
      : `${Math.round(inChap * 100)}%`;
    S.setProgress(b.id, frac, S.state.chapterIndex);
  }

  RD.open = async function (id) {
    const b = S.findBook(id);
    if (!b) return;
    S.state.activeBook = b;
    audioURL = null;

    const root = $('#reader');
    root.classList.add('on');
    document.body.style.overflow = 'hidden';
    $('#rdTitle').textContent = b.title;
    applyStyle();

    // 音频
    if (b.type === 'audio') {
      $('#rdToc').classList.remove('on');
      $('#rdTocBtn').classList.add('hide');
      $('#rdChTitle').textContent = '';
      $('#rdText').innerHTML = '';
      $('#rdText').style.fontFamily = 'var(--font-ui)';
      const wrap = el('div', 'rd-audio');
      wrap.innerHTML = `<div class="big-ic">${ICON.audio}</div>
        <div style="font-size:14px;font-weight:560">${esc(b.title)}</div>
        <div style="font-size:11.5px;opacity:.55">${esc(b.format || '')} · ${esc(b.sizeLabel || '')}</div>
        <div style="font-size:11.5px;opacity:.5;margin-top:-6px">${esc(t('reader.audioHint'))}</div>`;
      const a = document.createElement('audio');
      a.controls = true;
      a.src = 'folio-file:///' + encodeURI(String(b.relPath || b.rel || '').split('\\').join('/'));
      a.style.width = 'min(460px,100%)';
      wrap.appendChild(a);
      $('#rdText').appendChild(wrap);
      $('#rdFoot').classList.remove('hide');
      $('#rdPos').textContent = b.format || '';
      $('#rdPct').textContent = '—';
      $('#rdBarFill').style.width = '0%';
      S.setProgress(b.id, b.progress || 0, b.lastChapter || 0);
      return;
    }

    // 文本素材：直接展示原文
    if (b.type === 'text') {
      $('#rdToc').classList.remove('on');
      $('#rdTocBtn').classList.add('hide');
      $('#rdText').style.fontFamily = '';
      $('#rdChTitle').textContent = t('reader.textHint');
      const r = await window.folio.bookChaptersText(b.id);
      const txt = r.ok && r.data && r.data.length ? r.data[0].text : (b.preview || '');
      $('#rdText').textContent = txt;
      $('#rdFoot').classList.remove('hide');
      $('#rdPos').textContent = `${U.fmtNum(b.words || 0)}`;
      $('#rdPct').textContent = '—';
      $('#rdScroll').scrollTop = 0;
      return;
    }

    // 书籍
    $('#rdTocBtn').classList.remove('hide');
    $('#rdText').style.fontFamily = '';
    $('#rdFoot').classList.remove('hide');
    const r = await window.folio.bookChapters(b.id);
    if (!r.ok) { UI.toast(t('msg.err', { msg: r.error }), 'err'); return; }
    S.state.chapters = r.data.chapters || [];
    S.state.chapterIndex = clamp(b.lastChapter || 0, 0, Math.max(0, S.state.chapters.length - 1));
    renderToc();
    await RD.goChapter(S.state.chapterIndex, false);
  };

  function renderToc() {
    const list = $('#rdTocList');
    const chapters = S.state.chapters;
    $('#rdTocCnt').textContent = chapters.length ? chapters.length + '' : '';
    list.innerHTML = '';
    chapters.forEach((c, i) => {
      const n = el('div', 'rd-toc-item' + (i === S.state.chapterIndex ? ' on' : ''));
      n.textContent = c.title || t('reader.chapterN', { n: i + 1 });
      n.addEventListener('click', () => RD.goChapter(i, true));
      list.appendChild(n);
    });
    const cur = list.querySelector('.on');
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  }

  RD.goChapter = async function (index, scroll) {
    const b = S.state.activeBook;
    if (!b) return;
    index = clamp(index, 0, Math.max(0, S.state.chapters.length - 1));
    S.state.chapterIndex = index;
    const r = await window.folio.bookChapter(b.id, index);
    if (!r.ok || !r.data) return;
    $('#rdChTitle').textContent = r.data.title || (S.state.chapters.length > 1 ? t('reader.chapterN', { n: index + 1 }) : '');
    $('#rdText').textContent = r.data.text;
    $('#rdScroll').scrollTop = 0;
    // 更新目录高亮
    U.$$('#rdTocList .rd-toc-item').forEach((n, i) => n.classList.toggle('on', i === index));
    const cur = $('#rdTocList .on');
    if (cur) cur.scrollIntoView({ block: 'nearest' });
    updateProgress();
  };

  RD.close = function () {
    $('#reader').classList.remove('on');
    $('#rdPop').classList.remove('on');
    $('#rdToc').classList.remove('on');
    document.body.style.overflow = '';
    S.state.activeBook = null;
    S.state.chapters = [];
    LIB.render();
    LIB.renderDetail();
  };

  RD.init = function () {
    $('#rdClose').addEventListener('click', RD.close);
    $('#rdTocBtn').addEventListener('click', () => {
      $('#rdToc').classList.toggle('on');
      $('#rdTocBtn').classList.toggle('on', $('#rdToc').classList.contains('on'));
    });
    $('#rdPrev').addEventListener('click', () => RD.goChapter(S.state.chapterIndex - 1, true));
    $('#rdNext').addEventListener('click', () => RD.goChapter(S.state.chapterIndex + 1, true));
    $('#rdFull').addEventListener('click', async () => {
      const r = await window.folio.isFullScreen();
      const cur = r && r.ok ? r.data : false;
      window.folio.setFullScreen(!cur);
    });

    $('#rdSet').addEventListener('click', (e) => {
      const pop = $('#rdPop');
      const on = pop.classList.toggle('on');
      if (!on) return;
      const r = e.currentTarget.getBoundingClientRect();
      pop.style.left = Math.min(window.innerWidth - 306, r.right - 292) + 'px';
      pop.style.top = (r.bottom + 8) + 'px';
    });

    const st = () => S.state.settings;
    const bind = (id, key, fmt) => {
      const inp = $('#' + id);
      inp.addEventListener('input', () => {
        const v = Number(inp.value);
        st()[key] = v;
        const lab = $('#' + id + 'V');
        if (lab) lab.textContent = fmt ? fmt(v) : v;
        applyStyle();
        S.saveSettings();
      });
    };
    bind('rdFs', 'fontSize');
    bind('rdLh', 'lineHeight', (v) => (v / 100).toFixed(2));
    bind('rdPad', 'pageMargin');

    U.$$('#rdFontSeg button').forEach((b) => b.addEventListener('click', () => {
      st().readerFont = b.dataset.f;
      U.$$('#rdFontSeg button').forEach((x) => x.classList.toggle('on', x === b));
      U.$$('#rdFontCustom button').forEach((x) => x.classList.remove('on'));
      applyStyle(); S.saveSettings();
    }));

    U.$$('#rdThemes .rd-theme-sw').forEach((b) => b.addEventListener('click', () => {
      st().readerTheme = b.dataset.rd;
      U.$$('#rdThemes .rd-theme-sw').forEach((x) => x.classList.toggle('on', x === b));
      applyStyle(); S.saveSettings();
    }));

    // 滚动进度
    let raf = null;
    $('#rdScroll').addEventListener('scroll', () => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = null; updateProgress(); });
    }, { passive: true });

    // 键盘
    document.addEventListener('keydown', (e) => {
      if (!$('#reader').classList.contains('on')) return;
      if (e.key === 'Escape') {
        if ($('#rdPop').classList.contains('on')) { $('#rdPop').classList.remove('on'); return; }
        RD.close();
      }
      if (e.key === 'ArrowLeft') RD.goChapter(S.state.chapterIndex - 1, true);
      if (e.key === 'ArrowRight') RD.goChapter(S.state.chapterIndex + 1, true);
    });

    // 自动隐藏工具栏
    let hideTimer = null;
    const showBars = () => {
      $('#rdBar').classList.remove('hide');
      $('#rdFoot').classList.remove('hide');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        if ($('#rdPop').classList.contains('on')) return;
        $('#rdBar').classList.add('hide');
        $('#rdFoot').classList.add('hide');
      }, 3200);
    };
    $('#reader').addEventListener('mousemove', showBars);
    $('#reader').addEventListener('wheel', showBars, { passive: true });
  };

  RD.applyStyle = applyStyle;
  // 字体列表变化后，重渲染浮层里的自定义字体按钮
  RD.refreshFonts = function () {
    if (window.SETTINGS && window.SETTINGS.renderFontOptions) window.SETTINGS.renderFontOptions();
    applyStyle();
  };

  window.RD = RD;
})();
