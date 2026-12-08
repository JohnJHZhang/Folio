/* Folio — 书源管理：导入、删减、检测、在线搜索与下载 */
(function () {
  'use strict';
  const { $, $$, el, esc, t } = U;
  const SRC = {
    pending: [], picked: new Set(), results: [], scope: 'all', detail: null,
    filterText: '', filterState: 'all', loginId: null,
    /* v1.6.0：书源模块改为两级目录，pane 取值 hub（一级） / list（二级） */
    pane: 'hub',
  };

  /** 一级 / 二级目录切换；书源模块重进时保持用户上次所在层级 */
  function showPane(which) {
    SRC.pane = which === 'list' ? 'list' : 'hub';
    const hub = $('#srcHub');
    const pane = $('#srcPaneList');
    if (hub) hub.classList.toggle('hide', SRC.pane !== 'hub');
    if (pane) pane.classList.toggle('on', SRC.pane === 'list');
    const title = $('#viewTitle');
    if (title) title.textContent = t(SRC.pane === 'hub' ? 'src.title' : 'src.list');
    const meta = $('#viewMeta');
    if (meta) {
      const arr = sources();
      meta.textContent = SRC.pane === 'hub'
        ? t('src.count', { n: arr.length })
        : t('src.count', { n: arr.length }) + ' · ' +
          t('src.enabledCount', { n: arr.filter((s) => s.enabled !== false).length });
    }
    // 进入二级目录时滚动回顶部，避免带着一级的滚动位置
    const host = $('#view-sources');
    if (host && SRC.pane === 'list') host.scrollTop = 0;
  }
  SRC.showPane = showPane;

  function sources() { return S.state.index.sources || []; }

  /** 在线检索的统一出口：默认直连主进程，冒烟测试可替换 SRC._search */
  function runSearch(source, keyword) {
    const fn = SRC._search || ((src, kw) => window.folio.searchSource(src, kw, 1));
    return fn(source, keyword);
  }
  SRC.sources = sources;

  /** 按当前筛选条件过滤书源（名称 / 地址 / 启用状态 / 登录状态） */
  function visibleSources() {
    const q = SRC.filterText.trim().toLowerCase();
    return sources().filter((s) => {
      if (q) {
        const hay = `${s.name || ''} ${s.url || ''} ${s.group || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const st = SRC.filterState;
      if (st === 'on' && s.enabled === false) return false;
      if (st === 'off' && s.enabled !== false) return false;
      if (st === 'auth' && !(s.auth && s.auth.loggedIn)) return false;
      return true;
    });
  }

  SRC.render = function () {
    const list = $('#srcList');
    const arr = sources();
    const shown = visibleSources();
    const cntText = t('src.count', { n: arr.length }) +
      (arr.length ? ' · ' + t('src.enabledCount', { n: arr.filter((s) => s.enabled !== false).length }) : '');
    const cnt = $('#srcPaneCount');
    if (cnt) cnt.textContent = cntText;
    // 一级目录卡片上的启用数量
    const hubCnt = $('#hubSrcCount');
    if (hubCnt) hubCnt.textContent = arr.filter((s) => s.enabled !== false).length;
    const cntSrc = $('#cntSrc');
    if (cntSrc) cntSrc.textContent = arr.length;

    if (!arr.length) {
      list.innerHTML = `<div class="empty" style="padding:34px 20px">
        <div class="art" style="width:56px;height:56px;border-radius:16px">${ICON.globe}</div>
        <p style="font-size:12.5px;color:var(--text-3)">${esc(t('src.empty'))}</p></div>`;
    } else if (!shown.length) {
      list.innerHTML = `<div class="empty" style="padding:30px 20px">
        <p style="font-size:12.5px;color:var(--text-3)">${esc(t('src.filterEmpty'))}</p></div>`;
    } else {
      list.innerHTML = shown.map((s) => {
        const authed = s.auth && s.auth.loggedIn;
        return `
        <div class="src-row ${s.enabled === false ? 'off' : ''}" data-sid="${esc(s.id)}">
          <div class="checkbox ${s.checked ? 'on' : ''}" data-ck="1">${ICON.check}</div>
          <div class="s-mid">
            <div class="s-name">${esc(s.name)}
              ${authed ? `<span class="chip accent" style="margin-left:6px;font-size:9.5px">${esc(t('src.loggedIn'))}</span>` : ''}
            </div>
            <div class="s-url">${esc(s.url)}</div>
          </div>
          <div class="switch ${s.enabled !== false ? 'on' : ''}" data-sw="1" title="${esc(t(s.enabled !== false ? 'src.enabled' : 'src.disabled'))}"></div>
          <button class="btn sm ghost" data-login="1" title="${esc(t('src.login'))}">${esc(t(authed ? 'src.logout' : 'src.login'))}</button>
          <button class="btn sm ghost" data-probe="1">${esc(t('src.probe'))}</button>
          <button class="icon-btn" data-del="1" title="${esc(t('src.delete'))}">${ICON.trash}</button>
        </div>`;
      }).join('');
    }

    // 搜索范围下拉（只列出启用的书源）
    const sel = $('#srcSearchScope');
    if (sel) {
      sel.innerHTML = `<option value="all">${esc(t('filter.all'))}</option>` +
        arr.filter((s) => s.enabled !== false)
          .map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
      sel.value = SRC.scope;
    }
    updateDelBtn();
  };

  function updateDelBtn() {
    const n = sources().filter((s) => s.checked).length;
    const btn = $('#srcDelSelected');
    btn.classList.toggle('hide', n === 0);
    btn.textContent = `${t('src.deleteSelected')} (${n})`;
  }

  SRC.focusImport = function () {
    App.goto('sources');
    showPane('list');
    $('#srcPanelPaste').classList.remove('on');
    $('#srcPanelUrl').classList.add('on');
    setTimeout(() => $('#srcUrlInput').focus(), 60);
  };

  /* ------- 导入预览 ------- */
  function showPreview(list) {
    SRC.pending = list;
    SRC.picked = new Set(list.map((_, i) => i));
    const box = $('#srcPreviewList');
    box.innerHTML = list.map((s, i) => `
      <div class="src-pick" data-i="${i}">
        <div class="checkbox on" data-ck="1">${ICON.check}</div>
        <div style="flex:1 1 auto;min-width:0">
          <div class="p-name">${esc(s.name)}</div>
          <div class="p-url">${esc(s.url)}</div>
        </div>
        <span class="chip">${esc(Object.keys(s.search || {}).length ? t('src.rule') : '—')}</span>
      </div>`).join('');
    $('#srcPanelPreview').classList.add('on');
    box.querySelectorAll('.src-pick').forEach((n) => {
      n.addEventListener('click', (e) => {
        const i = Number(n.dataset.i);
        if (SRC.picked.has(i)) SRC.picked.delete(i);
        else SRC.picked.add(i);
        n.querySelector('.checkbox').classList.toggle('on', SRC.picked.has(i));
      });
    });
  }

  function doImport(list) {
    const exist = new Set(sources().map((s) => s.name + '|' + s.url));
    let added = 0, dup = 0;
    for (const s of list) {
      if (exist.has(s.name + '|' + s.url)) { dup++; continue; }
      S.state.index.sources.push({
        id: 'src-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        name: s.name, url: s.url, group: s.group || '',
        comment: s.comment || '',
        enabled: s.enabled !== false,
        search: s.search || {}, detail: s.detail || {},
        toc: s.toc || {}, chapter: s.chapter || {},
        addedAt: Date.now(),
      });
      added++;
    }
    S.saveNow();
    // 新增书源后旧缓存一律作废，否则同一关键词仍返回导入前的结果
    if (added) clearOnlineCache();
    SRC.render();
    App.refreshCounts();
    $('#srcPanelPreview').classList.remove('on');
    $('#srcPanelUrl').classList.remove('on');
    $('#srcPanelPaste').classList.remove('on');
    if (added) UI.toast(t('src.imported', { n: added }));
    if (dup) UI.toast(t('src.dup'));
  }

  SRC.init = function () {
    /* v1.6.0：一级入口 → 二级「已导入书源」 */
    const hubImported = $('#hubImported');
    if (hubImported) {
      hubImported.addEventListener('click', () => {
        showPane('list');
        SRC.render();
      });
    }
    /* 一级入口 → 二级并直接展开「从文件导入」，省掉一次多余点击 */
    const hubNew = $('#hubNew');
    if (hubNew) {
      hubNew.addEventListener('click', () => {
        showPane('list');
        SRC.render();
        setTimeout(() => $('#impFile').click(), 80);
      });
    }
    const paneBack = $('#srcPaneBack');
    if (paneBack) paneBack.addEventListener('click', () => showPane('hub'));

    $('#impUrl').addEventListener('click', () => {
      $('#srcPanelPaste').classList.remove('on');
      $('#srcPanelUrl').classList.toggle('on');
      setTimeout(() => $('#srcUrlInput').focus(), 60);
    });
    $('#impFile').addEventListener('click', async () => {
      const files = await window.folio.pickFiles({
        title: t('src.add.file'),
        filters: [{ name: 'JSON', extensions: ['json', 'txt'] }],
      });
      if (!files || !files.length) return;
      /* 支持一次选多个书源文件，逐个解析后合并成一份预览 */
      const merged = [];
      const errs = [];
      for (const f of files) {
        const r = await window.folio.parseSourceFile(f);
        if (r && r.ok && Array.isArray(r.data)) merged.push(...r.data);
        else errs.push((r && r.error) || t('src.parseFail'));
      }
      if (!merged.length) {
        const msg = errs.length ? errs[0] : t('src.parseFail');
        UI.toast(t('src.failed', { msg }), 'err');
        return;
      }
      if (errs.length) UI.toast(t('src.partial', { n: merged.length, e: errs.length }));
      showPreview(merged);
    });
    $('#impPaste').addEventListener('click', () => {
      $('#srcPanelUrl').classList.remove('on');
      $('#srcPanelPaste').classList.toggle('on');
      setTimeout(() => $('#srcPasteArea').focus(), 60);
    });

    $('#srcUrlFetch').addEventListener('click', async () => {
      const url = $('#srcUrlInput').value.trim();
      if (!url) return;
      const btn = $('#srcUrlFetch');
      btn.disabled = true; btn.innerHTML = `<span class="spinner"></span>`;
      const r = await window.folio.parseSourceUrl(url);
      btn.disabled = false; btn.textContent = t('src.fetch');
      if (!r.ok) { UI.toast(t('src.failed', { msg: r.error }), 'err'); return; }
      if (!r.data.length) { UI.toast(t('src.failed', { msg: 'no source found' }), 'err'); return; }
      showPreview(r.data);
    });

    $('#srcPasteParse').addEventListener('click', async () => {
      const txt = $('#srcPasteArea').value.trim();
      if (!txt) return;
      const r = await window.folio.parseSourceText(txt);
      if (!r.ok) { UI.toast(t('src.failed', { msg: r.error }), 'err'); return; }
      showPreview(r.data);
    });

    $('#srcPreviewAll').addEventListener('click', () => {
      const all = SRC.picked.size !== SRC.pending.length;
      SRC.picked = all ? new Set(SRC.pending.map((_, i) => i)) : new Set();
      $$('#srcPreviewList .src-pick').forEach((n) => {
        n.querySelector('.checkbox').classList.toggle('on', SRC.picked.has(Number(n.dataset.i)));
      });
    });
    $('#srcPreviewConfirm').addEventListener('click', () => {
      const list = SRC.pending.filter((_, i) => SRC.picked.has(i));
      if (!list.length) { UI.toast(t('src.selectFirst'), 'err'); return; }
      doImport(list);
    });

    $('#srcSelectAll').addEventListener('click', () => {
      const all = sources().every((s) => s.checked);
      sources().forEach((s) => { s.checked = !all; });
      SRC.render();
    });
    $('#srcDelSelected').addEventListener('click', async () => {
      const ids = new Set(sources().filter((s) => s.checked).map((s) => s.id));
      if (!ids.size) return;
      const ok = await UI.confirm(t('msg.confirmRemove', { n: ids.size }));
      if (!ok) return;
      S.state.index.sources = sources().filter((s) => !ids.has(s.id));
      S.saveNow(); SRC.render(); App.refreshCounts();
    });

    // 行内事件（事件委托）
    $('#srcList').addEventListener('click', async (e) => {
      const row = e.target.closest('.src-row');
      if (!row) return;
      const id = row.dataset.sid;
      const s = sources().find((x) => x.id === id);
      if (!s) return;

      if (e.target.closest('[data-ck]')) {
        s.checked = !s.checked;
        row.querySelector('.checkbox').classList.toggle('on', s.checked);
        updateDelBtn();
        return;
      }
      if (e.target.closest('[data-sw]')) {
        s.enabled = s.enabled === false;
        row.querySelector('.switch').classList.toggle('on', s.enabled !== false);
        row.classList.toggle('off', s.enabled === false);
        S.saveNow(); SRC.render(); return;
      }
      if (e.target.closest('[data-del]')) {
        s.checked = false;
        S.state.index.sources = sources().filter((x) => x.id !== id);
        S.saveNow(); SRC.render(); App.refreshCounts(); return;
      }
      if (e.target.closest('[data-login]')) {
        const authed = s.auth && s.auth.loggedIn;
        if (authed) {
          // 已登录时按钮为「退出登录」，直接清理
          delete s.auth;
          S.saveNow(); SRC.render();
          UI.toast(t('src.logoutDone'));
        } else {
          openLogin(id);
        }
        return;
      }
      const probeBtn = e.target.closest('[data-probe]');
      if (probeBtn) {
        probeBtn.disabled = true;
        const old = probeBtn.textContent;
        probeBtn.innerHTML = `<span class="spinner"></span>`;
        const r = await window.folio.probeSource(s);
        probeBtn.disabled = false;
        if (r.ok && r.data.ok) {
          probeBtn.textContent = t('src.probeOk', { n: r.data.count });
          UI.toast(t('src.probeOk', { n: r.data.count }));
        } else {
          probeBtn.textContent = old;
          UI.toast(t('src.probeFail') + ' · ' + (r.data ? r.data.reason : r.error), 'err');
        }
        setTimeout(() => { probeBtn.textContent = t('src.probe'); }, 4000);
      }
    });

    // 搜索
    const doSearch = async () => {
      const kw = $('#srcSearchInput').value.trim();
      if (!kw) return;
      SRC.scope = $('#srcSearchScope').value;
      const pool = sources().filter((s) => s.enabled !== false &&
        (SRC.scope === 'all' || s.id === SRC.scope));
      if (!pool.length) { UI.toast(t('src.selectFirst'), 'err'); return; }
      const box = $('#srcResults');
      box.innerHTML = `<div style="display:flex;align-items:center;gap:9px;padding:10px 0;color:var(--text-3);font-size:12px">
        <span class="spinner"></span>${esc(t('src.searching'))}</div>`;
      const settled = await Promise.all(pool.slice(0, 6).map(async (s) => {
        try {
          const r = await runSearch(s, kw);
          return r.ok ? r.data : [];
        } catch (_) { return []; }
      }));
      SRC.results = settled.flat();
      renderResults(kw);
    };
    $('#srcSearchBtn').addEventListener('click', doSearch);
    $('#srcSearchInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
    $('#srcResults').addEventListener('click', (e) => {
      const dl = e.target.closest('[data-dl]');
      if (dl) {
        const i = Number(dl.dataset.dl);
        download(SRC.results[i], dl);
        return;
      }
      const card = e.target.closest('.result-item');
      if (card && card.dataset.i) showDetail(SRC.results[Number(card.dataset.i)]);
    });

    /* v1.6.0：搜索模块里的在线书源结果 —— 点击进详情，下载按钮直接入架 */
    const onlineBody = $('#onlineBody');
    if (onlineBody) {
      onlineBody.addEventListener('click', (e) => {
        const dl = e.target.closest('[data-osdl]');
        if (dl) {
          const i = Number(dl.dataset.osdl);
          download(ONLINE.items[i], dl);
          return;
        }
        const card = e.target.closest('[data-os]');
        if (card) showDetail(ONLINE.items[Number(card.dataset.os)], { host: onlineBody, from: 'online' });
      });
    }
    const osMore = $('#osMore');
    if (osMore) {
      osMore.addEventListener('click', () => {
        ONLINE.shown += 40;
        renderOnline();
      });
    }

    /* ---- 筛选 ---- */
    const fin = $('#srcFilterInput');
    if (fin) {
      fin.addEventListener('input', () => {
        SRC.filterText = fin.value;
        SRC.render();
      });
    }
    const fsel = $('#srcFilterState');
    if (fsel) {
      fsel.addEventListener('change', () => {
        SRC.filterState = fsel.value;
        SRC.render();
      });
    }
    const fclr = $('#srcFilterClear');
    if (fclr) {
      fclr.addEventListener('click', () => {
        SRC.filterText = '';
        SRC.filterState = 'all';
        if (fin) fin.value = '';
        if (fsel) fsel.value = 'all';
        SRC.render();
      });
    }

    /* ---- 登录面板 ---- */
    const lmSeg = $('#loginModeSeg');
    if (lmSeg) {
      lmSeg.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        $$('button', lmSeg).forEach((x) => x.classList.toggle('on', x === b));
        const mode = b.dataset.lm;
        $$('.src-login-form').forEach((f) => f.classList.toggle('hide', f.dataset.mode !== mode));
      });
    }

    const loginVerify = $('#loginVerify');
    if (loginVerify) {
      loginVerify.addEventListener('click', async () => {
        const s = sources().find((x) => x.id === SRC.loginId);
        if (!s) return;
        const mode = ($('#loginModeSeg .on') || {}).dataset
          ? $('#loginModeSeg .on').dataset.lm : 'cookie';
        const cred = mode === 'cookie'
          ? { mode: 'cookie', cookie: ($('#loginCookie') || {}).value || '' }
          : {
            mode: 'account',
            username: ($('#loginUser') || {}).value || '',
            password: ($('#loginPass') || {}).value || '',
          };
        if (mode === 'cookie' && !cred.cookie.trim()) {
          UI.toast(t('src.cookieHint'), 'err');
          return;
        }
        if (mode === 'account' && (!cred.username.trim() || !cred.password)) {
          UI.toast(t('src.userHint'), 'err');
          return;
        }

        const st = $('#loginState');
        loginVerify.disabled = true;
        loginVerify.innerHTML = `<span class="spinner"></span>`;
        if (st) st.textContent = t('src.loginVerifying');

        const r = await window.folio.loginSource(s, cred);
        loginVerify.disabled = false;
        loginVerify.textContent = t('src.verify');

        if (r.ok && r.data && r.data.ok) {
          s.auth = {
            loggedIn: !!r.data.loggedIn,
            cookie: r.data.cookie || '',
            token: r.data.token || '',
            mode,
            user: mode === 'account' ? cred.username : '',
            at: Date.now(),
          };
          S.saveNow();
          if (st) st.textContent = r.data.loggedIn ? t('src.verifyOk') : t('src.verifyNoAuth');
          UI.toast(r.data.loggedIn ? t('src.verifyOk') : t('src.verifyNoAuth'),
            r.data.loggedIn ? '' : 'err');
          SRC.render();
        } else {
          if (st) st.textContent = '';
          UI.toast(t('src.verifyFail', { msg: (r.data && r.data.reason) || r.error || '—' }), 'err');
        }
      });
    }

    const loginLogout = $('#loginLogout');
    if (loginLogout) {
      loginLogout.addEventListener('click', () => {
        const s = sources().find((x) => x.id === SRC.loginId);
        if (!s) return;
        delete s.auth;
        S.saveNow();
        SRC.render();
        closeLogin();
        UI.toast(t('src.logoutDone'));
      });
    }
    const loginCancel = $('#loginCancel');
    if (loginCancel) loginCancel.addEventListener('click', closeLogin);
  };

  /** 打开某个书源的登录面板 */
  function openLogin(id) {
    const s = sources().find((x) => x.id === id);
    if (!s) return;
    SRC.loginId = id;
    const panel = $('#srcPanelLogin');
    const name = $('#loginSrcName');
    if (name) name.textContent = t('src.loginTitle') + ' · ' + s.name;
    const st = $('#loginState');
    const authed = s.auth && s.auth.loggedIn;
    if (st) st.textContent = authed ? t('src.loggedIn') : t('src.loggedOut');

    // 回填已保存的凭据，避免重复输入
    const ck = $('#loginCookie');
    const us = $('#loginUser');
    const ps = $('#loginPass');
    if (ck) ck.value = (s.auth && s.auth.cookie) || '';
    if (us) us.value = (s.auth && s.auth.user) || '';
    if (ps) ps.value = '';

    const mode = (s.auth && s.auth.mode) || 'cookie';
    $$('#loginModeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.lm === mode));
    $$('.src-login-form').forEach((f) => f.classList.toggle('hide', f.dataset.mode !== mode));

    const lo = $('#loginLogout');
    if (lo) lo.style.display = authed ? '' : 'none';
    panel.classList.add('on');
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function closeLogin() {
    SRC.loginId = null;
    const panel = $('#srcPanelLogin');
    if (panel) panel.classList.remove('on');
  }

  /* ==========================================================================
     v1.6.0：搜索模块里的书源在线检索
     —— 修复「导入书源后在搜索模块搜不到在线书籍」
     本地书架结果走 LIB.render() 落到 #searchBody；
     这里把启用书源的在线结果落到 #onlineSearch，两块并存互不干扰。
     ========================================================================== */
  const ONLINE = {
    kw: '', items: [], busy: false, shown: 40,
    /** 已成功返回过结果的关键词，避免筛选变化时重复打网络 */
    cache: new Map(),
  };
  const ONLINE_MAX_SRC = 6;

  /** 在线检索开关（默认开启），关闭后搜索模块只查本地书架 */
  function onlineOn() {
    const st = S.state.settings;
    if (typeof st.onlineSearch !== 'boolean') st.onlineSearch = true;
    return st.onlineSearch;
  }
  SRC.onlineOn = onlineOn;

  /** 清空在线检索缓存（书源增删后必须丢弃旧结果，否则会命中过期数据） */
  function clearOnlineCache() { ONLINE.cache.clear(); }
  SRC.clearOnlineCache = clearOnlineCache;

  /** 取当前启用的书源池 */
  function onlinePool() {
    return sources().filter((s) => s.enabled !== false);
  }

  function onlineBox() { return $('#onlineSearch'); }

  /** 清空并隐藏在线结果区（关键词为空 / 离开搜索模块时调用） */
  SRC.clearOnline = function () {
    ONLINE.kw = '';
    ONLINE.items = [];
    ONLINE.busy = false;
    ONLINE.shown = 40;
    const box = onlineBox();
    if (box) {
      box.classList.add('hide');
      const body = $('#onlineBody');
      if (body) body.innerHTML = '';
      const cnt = $('#osCount');
      if (cnt) cnt.textContent = '';
      const more = $('#osMore');
      if (more) more.classList.add('hide');
    }
  };

  /** 渲染在线结果列表 */
  function renderOnline() {
    const box = onlineBox();
    const body = $('#onlineBody');
    if (!box || !body) return;
    const kw = ONLINE.kw;
    const cnt = $('#osCount');
    const more = $('#osMore');

    if (ONLINE.busy) {
      box.classList.remove('hide');
      if (cnt) cnt.textContent = '';
      if (more) more.classList.add('hide');
      body.innerHTML = `<div style="display:flex;align-items:center;gap:9px;padding:14px 2px;color:var(--text-3);font-size:12px">
        <span class="spinner"></span>${esc(t('search.onlineSearching', { n: Math.min(onlinePool().length, ONLINE_MAX_SRC) }))}</div>`;
      return;
    }
    if (!ONLINE.items.length) {
      box.classList.remove('hide');
      if (cnt) cnt.textContent = '0';
      if (more) more.classList.add('hide');
      body.innerHTML = `<div style="padding:14px 2px;color:var(--text-3);font-size:12px">${esc(t('search.onlineEmpty'))}</div>`;
      return;
    }

    box.classList.remove('hide');
    if (cnt) cnt.textContent = t('search.onlineCount', { n: ONLINE.items.length });
    const slice = ONLINE.items.slice(0, ONLINE.shown);
    body.innerHTML = `<div class="os-list">${slice.map((r, i) => `
      <div class="result-item" data-os="${i}">
        <div class="ri-cover">${r.cover ? `<img src="${esc(r.cover)}" loading="lazy" onerror="this.remove()">` : U.genCoverHTML(r)}</div>
        <div class="ri-main">
          <div class="ri-t">${U.highlight(r.name, kw)}</div>
          <div class="ri-m">${r.author ? `<span>${esc(r.author)}</span>` : ''}
            ${r.status ? `<span>${esc(r.status)}</span>` : ''}
            ${r.lastChapter ? `<span>${esc(r.lastChapter.slice(0, 22))}</span>` : ''}</div>
          <div class="ri-n">${esc(r.sourceName)}</div>
        </div>
        <button class="btn sm" data-osdl="${i}">${esc(t('src.download'))}</button>
      </div>`).join('')}</div>`;
    if (more) more.classList.toggle('hide', ONLINE.items.length <= ONLINE.shown);
  }

  /** 对全部启用书源发起并发检索；scope 为书源 id 时只查那一个 */
  async function searchOnline(kw, opts) {
    opts = opts || {};
    const key = kw + '|' + (opts.srcId || 'all');
    if (!opts.force && ONLINE.cache.has(key)) {
      ONLINE.kw = kw;
      ONLINE.items = ONLINE.cache.get(key);
      ONLINE.shown = 40;
      renderOnline();
      return ONLINE.items;
    }
    const pool = onlinePool().filter((s) => !opts.srcId || s.id === opts.srcId);
    if (!pool.length) {
      ONLINE.kw = kw;
      ONLINE.items = [];
      ONLINE.busy = false;
      renderOnline();
      return [];
    }
    ONLINE.kw = kw;
    ONLINE.busy = true;
    ONLINE.shown = 40;
    renderOnline();

    const settled = await Promise.all(pool.slice(0, ONLINE_MAX_SRC).map(async (s) => {
      try {
        const r = await runSearch(s, kw);
        return r && r.ok && Array.isArray(r.data) ? r.data : [];
      } catch (_) { return []; }
    }));
    ONLINE.busy = false;
    ONLINE.items = settled.flat();
    ONLINE.cache.set(key, ONLINE.items);
    renderOnline();
    return ONLINE.items;
  }
  SRC.searchOnline = searchOnline;

  /** 关键词变化时由搜索模块调用：空词清空，非空则防抖发起在线检索 */
  const onlineKick = U.debounce((kw) => {
    if (!kw) { SRC.clearOnline(); return; }
    searchOnline(kw);
  }, 420);

  SRC.onQueryChange = function (kw) {
    const q = String(kw || '').trim();
    if (S.state.view !== 'search') return;
    syncOnlineSwitch();
    if (!onlineOn() || !q) { SRC.clearOnline(); return; }
    // 关键词没变就不重复请求
    if (q === ONLINE.kw && (ONLINE.items.length || ONLINE.busy)) return;
    onlineKick(q);
  };

  /** 同步搜索模块顶部的开关与书源计数 */
  function syncOnlineSwitch() {
    const sw = $('#osEnabled');
    if (sw) sw.classList.toggle('on', onlineOn());
    const n = onlinePool().length;
    const cnt = $('#osSrcCount');
    if (cnt) cnt.textContent = t('search.onlineSrcCount', { n });
    const retry = $('#osRetry');
    if (retry) retry.classList.toggle('hide', !onlineOn() || n === 0);
  }

  /** 绑定开关与「重新检索」：开关状态写入 settings，跨会话保留 */
  SRC.bindOnlineSwitch = function () {
    const sw = $('#osEnabled');
    if (sw && !sw.__bound) {
      sw.__bound = true;
      sw.addEventListener('click', () => {
        S.state.settings.onlineSearch = !onlineOn();
        S.saveSettings();
        syncOnlineSwitch();
        const q = ($('#searchInput') || {}).value || '';
        if (onlineOn() && q.trim()) searchOnline(q.trim(), { force: true });
        else SRC.clearOnline();
        UI.toast(t(onlineOn() ? 'search.onlineOnTip' : 'search.onlineOffTip'));
      });
    }
    const retry = $('#osRetry');
    if (retry && !retry.__bound) {
      retry.__bound = true;
      retry.addEventListener('click', () => {
        const q = (($('#searchInput') || {}).value || '').trim();
        if (!q || !onlineOn()) return;
        clearOnlineCache();
        searchOnline(q, { force: true });
      });
    }
    syncOnlineSwitch();
  };

  function renderResults(kw) {
    const box = $('#srcResults');
    if (!SRC.results.length) {
      box.innerHTML = `<div style="padding:16px 0;color:var(--text-3);font-size:12px">${esc(t('src.noResult'))}</div>`;
      return;
    }
    box.innerHTML = SRC.results.slice(0, 60).map((r, i) => `
      <div class="result-item" data-i="${i}">
        <div class="ri-cover">${r.cover ? `<img src="${esc(r.cover)}" loading="lazy" onerror="this.remove()">` : U.genCoverHTML(r)}</div>
        <div class="ri-main">
          <div class="ri-t">${U.highlight(r.name, kw)}</div>
          <div class="ri-m">${r.author ? `<span>${esc(r.author)}</span>` : ''}
            ${r.status ? `<span>${esc(r.status)}</span>` : ''}
            ${r.lastChapter ? `<span>${esc(r.lastChapter.slice(0, 22))}</span>` : ''}</div>
          <div class="ri-n">${esc(r.sourceName)}</div>
        </div>
        <button class="btn sm" data-dl="${i}">${esc(t('src.download'))}</button>
      </div>`).join('');
  }

  /* ---------------- v1.4.0：下载目录 ---------------- */
  function dlCfg() {
    const st = S.state.settings;
    if (!st.download || typeof st.download !== 'object') {
      st.download = { dir: '', concurrency: 4, keepSource: true, autoCover: true };
    }
    return st.download;
  }

  /** 当前生效的保存目录（可由用户在详情页临时覆盖） */
  function saveDir() {
    const c = dlCfg();
    return c.dir || (S.state.sys && S.state.sys.downloads) || '';
  }

  function dirLabel() {
    const d = saveDir();
    return d || t('dl.saveToDefault');
  }

  async function pickDir() {
    const dir = await window.folio.pickDir({ title: t('dl.saveToPick') });
    if (!dir) return false;
    dlCfg().dir = dir;
    S.saveSettings();
    return true;
  }
  async function showDetail(book, opts) {
    opts = opts || {};
    const src = sources().find((s) => s.name === book.sourceName) || {};
    UI.toast(t('src.searching'));
    const [d, toc] = await Promise.all([
      window.folio.sourceDetail(src, book.link),
      window.folio.sourceToc(src, book.link),
    ]);
    const info = d.ok ? d.data : {};
    const chapters = toc.ok ? toc.data : [];
    SRC.detail = { book, src, info, chapters };

    /* 详情渲染到来源容器：书源视图落 #srcResults，搜索模块落 #onlineBody */
    const box = opts.host || $('#srcResults');
    const info2 = Object.assign({}, book, info);
    box.innerHTML = `
      <div style="display:flex;align-items:center;gap:9px;margin-bottom:12px">
        <button class="btn ghost sm" id="dBack">${ICON.arrowLeft}${esc(t('src.back'))}</button>
        <div style="font-size:13px;font-weight:600">${esc(info2.name || book.name)}</div>
      </div>

      <div class="dl-detail">
        <div class="dl-cv">${(info2.cover || book.cover)
          ? `<img src="${esc(info2.cover || book.cover)}" onerror="this.remove()">`
          : U.genCoverHTML(book)}</div>
        <div class="dl-info">
          <div class="dl-t">${esc(info2.name || book.name)}</div>
          <div class="dl-a">${esc(info2.author || book.author || t('dl.author'))}</div>
          <div class="dl-tags">
            ${info2.status ? `<span class="chip">${esc(info2.status)}</span>` : ''}
            ${chapters.length ? `<span class="chip accent">${esc(t('dl.chapters', { n: chapters.length }))}</span>` : ''}
            ${book.sourceName ? `<span class="chip">${esc(t('dl.source'))} · ${esc(book.sourceName)}</span>` : ''}
            ${info2.year ? `<span class="chip">${esc(String(info2.year))}</span>` : ''}
            ${info2.language ? `<span class="chip">${esc(String(info2.language).slice(0, 10))}</span>` : ''}
          </div>
        </div>
      </div>

      <!-- 保存目录选择 -->
      <div class="dl-save-row">
        <span class="n">${esc(t('dl.saveTo'))}</span>
        <div class="dl-dir" id="dDir" title="${esc(dirLabel())}">${esc(dirLabel())}</div>
        <button class="btn ghost sm" id="dDirPick">${esc(t('dl.saveToPick'))}</button>
        <button class="btn primary sm" id="dDlSave">${esc(t('dl.saveHere'))}</button>
      </div>

      <div class="d-intro" style="max-height:132px;margin:12px 0">${esc(info2.intro || book.intro || t('dl.noIntro'))}</div>
      <div style="font-size:10.5px;font-weight:640;text-transform:uppercase;letter-spacing:.06em;color:var(--text-3);margin-bottom:7px">
        ${esc(t('src.toc'))}${chapters.length ? ' · ' + chapters.length : ''}</div>
      <div style="max-height:250px;overflow-y:auto;font-size:12px;line-height:1.9;color:var(--text-2)">
        ${chapters.slice(0, 400).map((c) => `<div>${esc(c.title)}</div>`).join('')}
        ${chapters.length > 400 ? '<div style="opacity:.5">…</div>' : ''}
      </div>
      <div class="dl-hint">${esc(t('src.downloadHint'))}</div>
      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="btn ghost sm" id="dDlShelf">${esc(t('src.download'))}</button>
        <button class="btn ghost sm" id="dExport">${esc(t('dl.exportTxt'))}</button>
      </div>`;

    /* 返回：按来源回到对应的结果列表，避免两处详情互相串台 */
    $('#dBack', box).addEventListener('click', () => {
      if (opts.from === 'online') renderOnline();
      else renderResults($('#srcSearchInput').value.trim());
    });

    $('#dDirPick', box).addEventListener('click', async () => {
      if (await pickDir()) {
        const n = $('#dDir', box);
        if (n) { n.textContent = dirLabel(); n.title = dirLabel(); }
        UI.toast(t('msg.saved'));
      }
    });

    // 下载并保存到指定目录（不加入书架，纯落盘）
    $('#dDlSave', box).addEventListener('click', async () => {
      if (!chapters.length) { UI.toast(t('src.noResult'), 'err'); return; }
      const btn = $('#dDlSave', box);
      await download(info2, btn, chapters, { toDir: true });
    });

    // 下载并入书架（原有行为）
    $('#dDlShelf', box).addEventListener('click', async () => {
      if (!chapters.length) { UI.toast(t('src.noResult'), 'err'); return; }
      const btn = $('#dDlShelf', box);
      await download({ ...book, ...info, link: book.link, sourceName: book.sourceName }, btn, chapters);
    });

    // 导出为 TXT 到指定目录
    $('#dExport', box).addEventListener('click', async () => {
      if (!chapters.length) { UI.toast(t('src.noResult'), 'err'); return; }
      const btn = $('#dExport', box);
      const old = btn.textContent;
      btn.disabled = true; btn.innerHTML = `<span class="spinner"></span>`;
      const r = await window.folio.saveToDir({
        dir: dlCfg().dir,
        filename: safeName(info2.name || book.name) + '.txt',
        text: chapters.map((c) => c.title + '\n').join('\n'),
      });
      btn.disabled = false; btn.textContent = old;
      if (r.ok) UI.toast(t('dl.downloaded', { path: r.data.path }));
      else UI.toast(t('msg.err', { msg: r.error }), 'err');
    });
  }

  function safeName(s) {
    return String(s || 'book').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'book';
  }

  async function download(book, btn, chaptersPre, opts) {
    opts = opts || {};
    const src = sources().find((s) => s.name === book.sourceName) || {};
    const old = btn.textContent;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span>`;

    let chapters = chaptersPre;
    if (!chapters) {
      const toc = await window.folio.sourceToc(src, book.link);
      if (!toc.ok || !toc.data.length) {
        btn.disabled = false; btn.textContent = old;
        UI.toast(t('src.probeFail'), 'err');
        return;
      }
      chapters = toc.data;
    }

    UI.job(t('src.downloading', { done: 0, total: chapters.length }), 0);
    const unsub = window.folio.onDownloadProgress((p) => {
      UI.job(t('src.downloading', { done: p.done, total: p.total }), p.done / p.total * 100);
    });

    const concurrency = dlCfg().concurrency || 4;
    const r = await window.folio.downloadBook({ source: src, book, chapters, concurrency });
    unsub();
    UI.jobEnd();
    btn.disabled = false;
    btn.textContent = old;

    if (!r.ok) { UI.toast(t('msg.err', { msg: r.error }), 'err'); return; }

    if (opts.toDir) {
      // 只落盘：把抓到的正文写入用户选定目录，不进入书架
      const saved = await window.folio.saveToDir({
        dir: dlCfg().dir,
        filename: safeName(r.data.book.title) + '.txt',
        bookId: r.data.book.id,
      });
      if (saved.ok) UI.toast(t('dl.downloaded', { path: saved.data.path }));
      else UI.toast(t('msg.err', { msg: saved.error }), 'err');
      return;
    }

    S.upsertBook(r.data.book);
    App.refreshCounts();
    window.LIB.render();
    UI.toast(t('src.downloaded', { name: r.data.book.title }));
  }

  window.SRC = SRC;
})();
