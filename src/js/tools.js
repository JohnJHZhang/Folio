/* ============================================================
   v1.9.0 — 功能管理（原「书源」）
   - 导出书源：把已导入书源导出为 JSON 备份
   - 书签：查看 / 导出 / 清空全部书签
   - 格式转换：MOBI / AZW3 / EPUB / TXT 互转

   本模块只负责这三个新增分区。书源本身的导入与管理仍在 sources.js，
   两者共用 #view-sources 里的 pane 容器（见 srcHubPaneBox）。
   ============================================================ */
(function () {
  'use strict';

  const { $, esc, t } = U;
  const TOOLS = {};

  /* ---------------- 分区切换 ---------------- */

  /**
   * v1.10.0（#2）：一级页的卡片不再就地展开，而是跳转到二级页。
   * 各面板的标题 / 描述统一由二级页头（#srcSubTitle / #srcSubDesc）渲染，
   * 面板内部不再重复写一遍，避免「顶栏标题 + 页头标题 + 卡片标题」三重重复。
   */
  const PANELS = ['zlib', 'platform', 'new', 'export', 'bookmark', 'convert'];
  const CARD_OF = {
    zlib: 'hubZlib', platform: 'hubPlatform', new: 'hubNew',
    export: 'hubExportSources', bookmark: 'hubBookmarks', convert: 'hubConvert',
  };
  const PANEL_SEL = {
    zlib: '#srcPanelZlib', platform: '#srcPanelImport', new: '#srcPanelNew',
    export: '#srcPanelExport', bookmark: '#srcPanelBookmark', convert: '#srcPanelConvert',
  };
  /** 每个模块在二级页上要显示的标题与描述（用 i18n key） */
  const META = {
    zlib: { title: 'zlib.title', desc: 'zlib.desc' },
    platform: { title: 'import.title', desc: 'import.desc' },
    new: { title: 'src.hub.new', desc: 'src.hub.newDesc' },
    export: { title: 'src.export.sources', desc: 'src.export.sourcesDesc' },
    bookmark: { title: 'src.bookmark.title', desc: 'src.bookmark.desc' },
    convert: { title: 'src.convert.title', desc: 'src.convert.desc' },
  };

  function panelEl(name) {
    return $(PANEL_SEL[name]);
  }

  /** 二级页当前展示的模块名（null 表示不在二级页） */
  TOOLS.sub = null;

  /**
   * 打开指定模块的二级页；传 null 返回一级页。
   * 只让目标面板 display:block，其余保持隐藏——二级页里永远只展示一块内容。
   */
  function showPanel(only) {
    const sub = only && PANELS.includes(only) ? only : null;
    TOOLS.sub = sub;

    PANELS.forEach((name) => {
      const p = panelEl(name);
      if (p) p.classList.toggle('on', name === sub);
      const card = CARD_OF[name] && $('#' + CARD_OF[name]);
      if (card) card.classList.toggle('expanded', name === sub);
    });

    const hub = $('#srcHub');
    const subPane = $('#srcPaneSub');
    const listPane = $('#srcPaneList');
    if (hub) hub.classList.toggle('hide', !!sub);
    if (subPane) subPane.classList.toggle('on', !!sub);
    if (sub && listPane) listPane.classList.remove('on');

    /*
     * v1.10.0（#3）：模块名只在顶栏出现一次。
     * 二级页头的 h2 保留给读屏软件（.sr-only），视觉上只显示一句说明，
     * 否则「顶栏 + 页头」两行都是「导入新书源」，正是用户指出的重复。
     */
    const titleEl = $('#srcSubTitle');
    const descEl = $('#srcSubDesc');
    const meta = sub ? META[sub] : null;
    if (titleEl) titleEl.textContent = meta ? t(meta.title) : '';
    if (descEl) descEl.textContent = meta ? t(meta.desc) : '';
    const vt = $('#viewTitle');
    if (vt) vt.textContent = meta ? t(meta.title) : t('src.title');

    if (sub === 'export') renderExport();
    if (sub === 'bookmark') renderBookmarks();
    if (sub === 'convert') renderConvert();
    /* v1.9.0（#6）：导入面板进入时清空上次的残留子面板 */
    if (sub === 'new') {
      ['#srcPanelPreview', '#srcPanelUrl', '#srcPanelPaste'].forEach((s) => {
        const n = $(s);
        if (n) n.classList.remove('on');
      });
    }
    /* 进入二级页时滚回顶部，否则会带着一级页的滚动位置 */
    const host = $('#view-sources');
    if (host && sub) host.scrollTop = 0;
  }
  TOOLS.showPanel = showPanel;
  TOOLS.openSub = (name) => showPanel(name);

  /* ---------------- 导出书源 ---------------- */

  function renderExport() {
    const list = $('#expSrcList');
    const cnt = $('#expSrcCount');
    const all = $('#expSrcAll');
    if (!list) return;
    const sources = (S.state.index.sources || []);
    if (cnt) cnt.textContent = t('src.export.count', { n: sources.length });
    if (all) all.checked = true;
    if (!sources.length) {
      list.innerHTML = `<div class="empty" style="padding:26px 10px">
        <h3>${esc(t('src.export.empty'))}</h3>
        <p>${esc(t('src.export.emptyDesc'))}</p></div>`;
      return;
    }
    list.innerHTML = sources.map((s, i) => `
      <div class="exp-item" data-sid="${esc(s.id || ('i' + i))}">
        <div class="ei-main">
          <div class="ei-t">${esc(s.name || t('src.unnamed'))}</div>
          <div class="ei-d">${esc(s.url || s.searchUrl || '')}</div>
        </div>
        <div class="ei-side">
          <span class="chip">${esc(s.group || s.kind || 'JSON')}</span>
        </div>
      </div>`).join('');
  }

  async function doExportSources() {
    const sources = S.state.index.sources || [];
    if (!sources.length) { UI.toast(t('src.export.empty'), 'err'); return; }
    // 导出成 Legado 兼容的数组结构：用户可直接再导入回来
    const payload = JSON.stringify(sources, null, 2);
    const target = await window.folio.saveFile({
      title: t('src.export.sources'),
      defaultPath: '书源备份-' + new Date().toISOString().slice(0, 10) + '.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (!target) return;
    const w = await window.folio.exportText(target, payload);
    if (w.ok) UI.toast(t('src.export.done', { n: sources.length, path: target.split(/[\\/]/).pop() }));
    else UI.toast(t('msg.err', { msg: w.error }), 'err');
  }

  /* ---------------- 书签 ---------------- */

  /**
   * 书签来自每本书的 bookmarks 数组（阅读器里添加时写入）。
   * 这里聚合成一个可总览、可导出的全局列表。
   */
  function allBookmarks() {
    const out = [];
    for (const b of S.books()) {
      const arr = Array.isArray(b.bookmarks) ? b.bookmarks : [];
      arr.forEach((m, i) => {
        out.push({
          bookId: b.id, bookTitle: b.title || '', index: i,
          chapter: m.chapter != null ? m.chapter : 0,
          chapterTitle: m.chapterTitle || '',
          text: m.text || m.note || '',
          at: m.at || m.createdAt || 0,
        });
      });
    }
    out.sort((a, b) => (b.at || 0) - (a.at || 0));
    return out;
  }
  TOOLS.allBookmarks = allBookmarks;

  function renderBookmarks() {
    const list = $('#bmList');
    if (!list) return;
    const items = allBookmarks();
    const chip = $('#hubBookmarkCount');
    if (chip) chip.textContent = items.length;
    if (!items.length) {
      list.innerHTML = `<div class="empty" style="padding:26px 10px">
        <h3>${esc(t('src.bookmark.empty'))}</h3>
        <p>${esc(t('src.bookmark.emptyDesc'))}</p></div>`;
      return;
    }
    list.innerHTML = items.map((m, i) => `
      <div class="bm-item" data-bid="${esc(m.bookId)}" data-idx="${m.index}">
        <span class="bm-n">${i + 1}</span>
        <div class="bm-main">
          <div class="bm-t">${esc(m.bookTitle)}${m.chapterTitle ? ' · ' + esc(m.chapterTitle) : ''}</div>
          ${m.text ? `<div class="bm-q">${esc(m.text)}</div>` : ''}
          <div class="bm-m">${m.at ? esc(U.fmtDate(m.at).slice(0, 16)) : ''}</div>
        </div>
      </div>`).join('');
  }

  async function exportBookmarks() {
    const items = allBookmarks();
    if (!items.length) { UI.toast(t('src.bookmark.empty'), 'err'); return; }
    const lines = items.map((m, i) => {
      const head = `${i + 1}. ${m.bookTitle}${m.chapterTitle ? ' · ' + m.chapterTitle : ''}`;
      return [head, m.text ? '   ' + m.text : '', ''].join('\n');
    });
    const target = await window.folio.saveFile({
      title: t('src.bookmark.export'),
      defaultPath: '书签-' + new Date().toISOString().slice(0, 10) + '.txt',
      filters: [{ name: 'Text', extensions: ['txt'] }],
    });
    if (!target) return;
    const w = await window.folio.exportText(target, lines.join('\n'));
    if (w.ok) UI.toast(t('src.bookmark.exported', { n: items.length }));
    else UI.toast(t('msg.err', { msg: w.error }), 'err');
  }

  async function clearBookmarks() {
    const items = allBookmarks();
    if (!items.length) { UI.toast(t('src.bookmark.empty'), 'err'); return; }
    const yes = await UI.confirm(t('src.bookmark.clearConfirm', { n: items.length }), {
      title: t('src.bookmark.clear'),
      ok: t('src.bookmark.clear'),
    });
    if (!yes) return;
    for (const b of S.books()) {
      if (Array.isArray(b.bookmarks) && b.bookmarks.length) b.bookmarks = [];
    }
    S.save && S.save();
    renderBookmarks();
    UI.toast(t('src.bookmark.cleared'));
  }

  /* ---------------- 格式转换 ---------------- */

  const cvState = { files: [], busy: false, results: [] };

  const TARGETS = {
    epub: { label: 'EPUB', ext: 'epub' },
    txt: { label: 'TXT', ext: 'txt' },
  };

  function renderConvert() {
    const list = $('#cvList');
    const go = $('#cvGo');
    if (go) go.disabled = cvState.busy || !cvState.files.length;
    if (!list) return;
    if (!cvState.results.length) { list.innerHTML = ''; return; }
    list.innerHTML = cvState.results.map((r) => `
      <div class="exp-item cv-item">
        <div class="ei-main">
          <div class="ei-t">${esc(r.name)}
            <span class="cv-tag ${r.ok ? 'ok' : 'err'}">${r.ok ? esc(TARGETS[r.to].label) : esc(t('src.convert.fail'))}</span>
          </div>
          <div class="ei-d">${esc(r.msg || '')}</div>
        </div>
        <div class="ei-side">
          <span class="chip">${esc(r.from.toUpperCase())} → ${esc((r.to || '').toUpperCase())}</span>
        </div>
      </div>`).join('');
  }

  async function pickConvertFiles() {
    const files = await window.folio.pickFiles({
      title: t('src.convert.pickBtn'),
      filters: [{ name: t('src.convert.filter'), extensions: ['mobi', 'azw3', 'azw', 'epub', 'txt'] }],
    });
    if (!files || !files.length) return;
    cvState.files = files.slice();
    cvState.results = [];
    renderConvert();
    UI.toast(t('src.convert.picked', { n: files.length }));
  }

  async function runConvert() {
    if (cvState.busy || !cvState.files.length) return;
    const to = ($('#cvTarget') && $('#cvTarget').value) || 'epub';
    cvState.busy = true;
    renderConvert();
    cvState.results = [];
    for (const f of cvState.files) {
      const from = (f.split('.').pop() || '').toLowerCase();
      const name = f.split(/[\\/]/).pop();
      try {
        const r = await window.folio.convertBook(f, to);
        if (r.ok) {
          cvState.results.push({
            name, from, to, ok: true,
            msg: t('src.convert.saved', { path: String(r.data.path || '').split(/[\\/]/).pop() }),
          });
        } else {
          cvState.results.push({ name, from, to, ok: false, msg: r.error || '' });
        }
      } catch (e) {
        cvState.results.push({ name, from, to, ok: false, msg: String(e && e.message || e) });
      }
      renderConvert();
    }
    cvState.busy = false;
    cvState.files = [];
    renderConvert();
    const ok = cvState.results.filter((r) => r.ok).length;
    UI.toast(t('src.convert.summary', { ok, n: cvState.results.length }));
  }

  /* ---------------- 初始化 ---------------- */

  TOOLS.init = function () {
    /*
     * v1.10.0（#2）：四张卡片的点击从「就地展开」改为「跳转二级页」。
     * 用户反馈一级页里点开一块内容后，卡片和表单挤在一起，
     * 层级关系看不出来；改成跳转后，一级页始终是干净的功能清单。
     */
    $('#hubExportSources') && $('#hubExportSources').addEventListener('click', () => showPanel('export'));
    $('#hubBookmarks') && $('#hubBookmarks').addEventListener('click', () => showPanel('bookmark'));
    $('#hubConvert') && $('#hubConvert').addEventListener('click', () => showPanel('convert'));

    /* 二级页统一返回按钮 */
    const subBack = $('#srcSubBack');
    if (subBack) subBack.addEventListener('click', () => showPanel(null));

    $('#expSrcGo') && $('#expSrcGo').addEventListener('click', doExportSources);
    $('#bmExport') && $('#bmExport').addEventListener('click', exportBookmarks);
    $('#bmClear') && $('#bmClear').addEventListener('click', clearBookmarks);

    $('#cvPick') && $('#cvPick').addEventListener('click', pickConvertFiles);
    $('#cvGo') && $('#cvGo').addEventListener('click', runConvert);

    // 拖拽文件到虚线框即可转换
    const drop = $('#cvDrop');
    if (drop) {
      const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
      ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => {
        stop(e); drop.classList.add('hot');
      }));
      ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => {
        stop(e); drop.classList.remove('hot');
      }));
      drop.addEventListener('drop', (e) => {
        const files = Array.from((e.dataTransfer && e.dataTransfer.files) || [])
          .map((f) => f.path).filter(Boolean);
        if (!files.length) return;
        cvState.files = files;
        cvState.results = [];
        renderConvert();
        UI.toast(t('src.convert.picked', { n: files.length }));
      });
    }
  };

  window.TOOLS = TOOLS;
})();
