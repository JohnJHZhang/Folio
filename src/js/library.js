/* Folio — 书架渲染、视图切换、详情面板 */
(function () {
  'use strict';
  const { $, el, esc, t, fmtNum, fmtBytes, fmtDate, genCoverHTML, typeKey, statusKey, readTime } = U;

  const LIB = {};

  function metaLine(item) {
    const bits = [];
    if (item.author) bits.push(esc(item.author));
    if (item.type === 'comic') {
      // 漫画优先展示页数，比字数/大小更有意义
      const n = item.comic && item.comic.pageCount;
      if (n) bits.push(`${fmtNum(n)} ${t('comic.pages')}`);
    } else if (item.type === 'audiobook') {
      const n = (item.tracks || []).length;
      if (n) bits.push(t('ab.trackCount', { n }));
    } else if (item.chapters > 1) bits.push(t('card.chapters', { n: item.chapters }));
    else if (item.words) bits.push(t('card.words', { n: fmtNum(item.words) }));
    // 副标题只保留两项，避免单行截断
    if (item.sizeLabel && bits.length < 2) bits.push(item.sizeLabel);
    else if (item.format && bits.length < 2) bits.push(item.format);
    if (!bits.length) bits.push(esc(t('type.' + typeKey(item))));
    return bits.join(' · ');
  }

  function coverInner(item) {
    if (item.coverUrl) {
      return `<img src="${esc(item.coverUrl)}" alt="" loading="lazy"
        onerror="this.style.display='none';this.parentNode.classList.add('noimg')">`;
    }
    return genCoverHTML(item);
  }

  function typeBadge(item) {
    const k = typeKey(item);
    return `<span class="badge-type">${esc(item.format || t('type.' + k)).slice(0, 6)}</span>`;
  }

  /* ---------------- 网格 ---------------- */
  function renderGrid(list) {
    const wrap = el('div', 'grid');
    for (const b of list) {
      const c = el('div', 'card' + (S.state.selection.has(b.id) ? ' picked' : ''));
      c.dataset.id = b.id;
      const prog = Math.round((b.progress || 0) * 100);
      c.innerHTML = `
        <div class="cover-wrap">
          ${coverInner(b)}
          ${typeBadge(b)}
          ${b.favorite ? `<span class="badge-fav">${ICON.star}</span>` : ''}
          <span class="badge-check">${ICON.check}</span>
          ${prog > 0 ? `<div class="badge-progress"><i style="width:${prog}%"></i></div>` : ''}
        </div>
        <div class="c-text">
          <div class="c-title">${esc(b.title)}</div>
          <div class="c-sub">${metaLine(b) || '&nbsp;'}</div>
        </div>`;
      wrap.appendChild(c);
    }
    return wrap;
  }

  /* ---------------- 列表 ---------------- */
  function renderList(list) {
    const wrap = el('div', 'list');
    for (const b of list) {
      const prog = Math.round((b.progress || 0) * 100);
      const r = el('div', 'list-row' + (S.state.selection.has(b.id) ? ' picked' : ''));
      r.dataset.id = b.id;
      r.innerHTML = `
        <div class="thumb">${coverInner(b)}</div>
        <div class="col-main">
          <div class="r-title">${esc(b.title)}</div>
          <div class="r-meta">${b.author ? `<span>${esc(b.author)}</span>` : ''}
            ${b.type === 'comic' && b.comic && b.comic.pageCount ? `<span>${fmtNum(b.comic.pageCount)} ${esc(t('comic.pages'))}</span>` : ''}
            ${b.chapters ? `<span>${t('card.chapters', { n: b.chapters })}</span>` : ''}
            ${b.words ? `<span>${t('card.words', { n: fmtNum(b.words) })}</span>` : ''}
            ${b.sizeLabel ? `<span>${esc(b.sizeLabel)}</span>` : ''}
            <span>${esc(b.format || '')}</span></div>
        </div>
        <div class="col-prog"><div class="prog-ring">${prog > 0 ? prog + '%' : '—'}</div></div>
        <div class="col-act">
          <button class="icon-btn sm-act" data-act="fav" title="${t(b.favorite ? 'detail.unfavorite' : 'detail.favorite')}">
            ${b.favorite ? ICON.star : ICON.starOutline}</button>
          <button class="icon-btn sm-act" data-act="more" title="更多">${ICON.more}</button>
        </div>`;
      wrap.appendChild(r);
    }
    return wrap;
  }

  /* ---------------- 紧凑 ---------------- */
  function renderCompact(list) {
    const wrap = el('div', 'compact');
    for (const b of list) {
      const prog = Math.round((b.progress || 0) * 100);
      const r = el('div', 'crow' + (S.state.selection.has(b.id) ? ' picked' : ''));
      r.dataset.id = b.id;
      r.innerHTML = `
        ${prog > 0 ? '<span class="cdot"></span>' : '<span class="cdot" style="opacity:0"></span>'}
        <span class="ct">${esc(b.title)}</span>
        <span class="ca">${esc(b.author || '—')}</span>
        <span class="cs">${b.type === 'comic' && b.comic && b.comic.pageCount ? fmtNum(b.comic.pageCount) : b.words ? fmtNum(b.words) : '—'}</span>
        <span class="cs">${prog > 0 ? prog + '%' : '—'}</span>`;
      wrap.appendChild(r);
    }
    return wrap;
  }

  /* ---------------- 表格 ---------------- */
  function renderTable(list) {
    const wrap = el('div', 'table-wrap');
    const sk = S.state.settings.sortKey;
    const sd = S.state.settings.sortDir;
    const th = (key, label, align) => {
      const sorted = sk === key;
      return `<th data-sort="${key}" class="${sorted ? 'sorted' : ''}" ${align ? 'style="text-align:right"' : ''}>
        ${esc(label)}${sorted ? `<span class="arw">${sd === 'asc' ? '▲' : '▼'}</span>` : ''}</th>`;
    };
    wrap.innerHTML = `<table class="tbl"><thead><tr>
      ${th('title', t('tool.sort.title'))}
      ${th('author', t('tool.sort.author'))}
      ${th('words', t('tool.sort.words'), 1)}
      ${th('progress', t('tool.sort.progress'), 1)}
      ${th('size', t('tool.sort.size'), 1)}
      ${th('added', t('tool.sort.added'))}
    </tr></thead><tbody></tbody></table>`;
    const tb = wrap.querySelector('tbody');
    for (const b of list) {
      const prog = Math.round((b.progress || 0) * 100);
      const tr = el('tr', S.state.selection.has(b.id) ? 'picked' : '');
      tr.dataset.id = b.id;
      tr.innerHTML = `
        <td><div class="t-flex"><div class="t-mini">${coverInner(b)}</div>
          <div><div class="t-title">${esc(b.title)}</div>
          <div style="font-size:10.5px;color:var(--text-3);margin-top:1px">${esc(b.format || '')}${b.favorite ? ' · ★' : ''}</div></div></div></td>
        <td style="color:var(--text-2)">${esc(b.author || '—')}</td>
        <td class="t-num">${b.words ? fmtNum(b.words) : '—'}</td>
        <td class="t-num">${prog > 0 ? prog + '%' : '—'}</td>
        <td class="t-num">${esc(b.sizeLabel || '—')}</td>
        <td style="color:var(--text-3);font-size:11px">${fmtDate(b.addedAt).slice(0, 16)}</td>`;
      tb.appendChild(tr);
    }
    return wrap;
  }

  function renderEmpty(filtered) {
    const wrap = el('div', 'empty');
    const view = S.state.view;
    // 有声书模块自身为空时用专属文案，避免"空空如也"的文不对题
    if (view === 'audiobooks' && moduleIsEmpty(view)) {
      wrap.innerHTML = `
        <div class="art">${ICON.headphone || ICON.book}</div>
        <h3>${esc(t('ab.empty'))}</h3>
        <p>${esc(t('ab.emptyDesc'))}</p>
        <button class="btn primary lg" id="emptyImport">${ICON.down}${esc(t('tool.import'))}</button>`;
      const b0 = wrap.querySelector('#emptyImport');
      if (b0) b0.addEventListener('click', () => LIB.importFiles('audiobook'));
      return wrap;
    }
    // 搜索模块未输入关键词时给出引导，而不是"筛选无结果"
    if (view === 'search' && !S.state.query) {
      wrap.innerHTML = `
        <div class="art">${ICON.search}</div>
        <h3>${esc(t('nav.search'))}</h3>
        <p>${esc(t('search.hint'))}</p>`;
      return wrap;
    }
    const hasQuery = !!S.state.query || filtered;
    wrap.innerHTML = `
      <div class="art">${hasQuery ? ICON.search : ICON.book}</div>
      <h3>${esc(t(hasQuery ? 'empty.filtered' : 'empty.title'))}</h3>
      <p>${esc(t(hasQuery ? 'empty.filteredDesc' : 'empty.desc'))}</p>
      ${hasQuery ? '' : `<button class="btn primary lg" id="emptyImport">${ICON.down}${esc(t('tool.import'))}</button>`}`;
    const btn = wrap.querySelector('#emptyImport');
    if (btn) btn.addEventListener('click', () => LIB.importDialog());
    return wrap;
  }

  /** 该模块自身是否一条内容都没有（与筛选条件无关） */
  function moduleIsEmpty(view) {
    const pool = S.books().filter((b) => !b.private);
    if (view === 'audiobooks') {
      return !pool.some((b) => {
        const k = U.typeKey(b);
        return k === 'audiobook' || k === 'audio';
      });
    }
    return false;
  }

  LIB.render = function () {
    const list = S.filtered();
    const view = S.state.view;
    // 三个书架类视图共用一套渲染逻辑，只换落点容器
    const body = view === 'search' ? $('#searchBody') : $('#libBody');
    if (!body) return;
    body.innerHTML = '';

    // 视图标题
    let title = t('nav.library');
    if (view === 'favorites') title = t('nav.favorites');
    else if (view === 'recent') title = t('nav.recent');
    else if (view === 'audiobooks') title = t('nav.audiobooks');
    else if (view === 'search') title = t('nav.search');
    if (S.state.shelfId) {
      const sh = S.shelves().find((s) => s.id === S.state.shelfId);
      if (sh) title = sh.name;
    }
    $('#viewTitle').textContent = title;
    $('#viewMeta').textContent = `${list.length} / ${S.books().length}`;

    if (!list.length) {
      const filtering = !!(S.state.query || S.state.settings.filterType !== 'all' || S.state.shelfId);
      body.appendChild(renderEmpty(filtering));
      return;
    }

    const mode = S.state.settings.viewMode;
    if (mode === 'list') body.appendChild(renderList(list));
    else if (mode === 'compact') body.appendChild(renderCompact(list));
    else if (mode === 'table') body.appendChild(renderTable(list));
    else body.appendChild(renderGrid(list));

    bindRows(body);
  };

  function rowId(target) {
    const host = target.closest('[data-id]');
    return host ? host.dataset.id : null;
  }

  function bindRows(root) {
    if (root.__bound) return;
    root.__bound = true;
    root.addEventListener('click', (e) => {
      const actBtn = e.target.closest('[data-act]');
      const host = e.target.closest('[data-id]');
      const th = e.target.closest('th[data-sort]');

      if (th) {
        const key = th.dataset.sort;
        if (S.state.settings.sortKey === key) {
          S.state.settings.sortDir = S.state.settings.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          S.state.settings.sortKey = key;
          S.state.settings.sortDir = key === 'title' || key === 'author' ? 'asc' : 'desc';
        }
        S.saveSettings();
        LIB.render();
        return;
      }
      if (!host) return;
      const id = host.dataset.id;

      if (S.state.selectMode) {
        if (S.state.selection.has(id)) S.state.selection.delete(id);
        else S.state.selection.add(id);
        LIB.syncSelection();
        return;
      }
      if (actBtn) {
        const act = actBtn.dataset.act;
        if (act === 'fav') { S.toggleFavorite(id); LIB.render(); }
        if (act === 'more') { e.stopPropagation(); openRowMenu(e, id); }
        return;
      }
      // 单击选中 → 详情；双击 → 阅读
      LIB.select(id, false);
    });

    root.addEventListener('dblclick', (e) => {
      const id = rowId(e.target);
      if (id) LIB.openItem(id);
    });

    root.addEventListener('contextmenu', (e) => {
      const id = rowId(e.target);
      if (!id) return;
      e.preventDefault();
      if (!S.state.selection.has(id)) LIB.select(id, false);
      openRowMenu(e, id);
    });
  }

  /** 当前列表容器：搜索模块用 #searchBody，其余书架类视图用 #libBody */
  function listBody() {
    return S.state.view === 'search' ? $('#searchBody') : $('#libBody');
  }

  LIB.syncSelection = function () {
    const body = listBody();
    if (!body) return;
    U.$$('.card, .list-row, .crow, tr', body).forEach((n) => {
      const on = S.state.selection.has(n.dataset.id);
      n.classList.toggle('picked', on);
    });
    const n = S.state.selection.size;
    const bar = $('#selBar');
    if (n > 0) {
      if (!bar) {
        const b = el('div', '');
        b.id = 'selBar';
        b.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:22px;z-index:700;display:flex;align-items:center;gap:10px;padding:8px 8px 8px 16px;border-radius:22px;background:var(--panel);backdrop-filter:blur(24px) saturate(180%);border:1px solid var(--line);box-shadow:var(--shadow-lg);font-size:12.5px';
        b.innerHTML = `<span id="selCount"></span>
          <button class="btn sm" id="selMove">${ICON.folder}<span>${esc(t('shelf.moveTo'))}</span></button>
          <button class="btn sm danger" id="selDel">${ICON.trash}<span>${esc(t('tool.batchDelete'))}</span></button>
          <button class="icon-btn" id="selCancel">${ICON.close}</button>`;
        document.body.appendChild(b);
        $('#selCancel', b).addEventListener('click', () => LIB.exitSelect());
        $('#selDel', b).addEventListener('click', () => LIB.deleteSelected());
        $('#selMove', b).addEventListener('click', (ev) => LIB.moveMenu(ev));
      }
      $('#selCount').textContent = t('tool.selected', { n });
    } else if (bar) {
      bar.remove();
    }
  };

  LIB.select = function (id, scroll) {
    S.state.detailId = id;
    LIB.renderDetail();
    const body = listBody();
    if (body) {
      U.$$('[data-id]', body).forEach((n) => n.classList.toggle('sel', n.dataset.id === id));
      U.$$('.card', body).forEach((n) => {
        const cw = n.querySelector('.cover-wrap');
        if (cw) cw.style.boxShadow = n.classList.contains('sel')
          ? '0 0 0 2px var(--accent), 0 10px 26px rgba(0,0,0,.16)' : '';
      });
    }
    if (!S.state.settings.detailOpen) LIB.toggleDetail(true);
  };

  LIB.enterSelect = function () {
    S.state.selectMode = true;
    S.state.selection.clear();
    document.body.classList.add('selecting');
    $('#btnImport').classList.add('hide');
    if (!$('#btnExitSelect')) {
      const b = el('button', 'btn sm');
      b.id = 'btnExitSelect';
      b.innerHTML = `${ICON.close}<span>${esc(t('tool.selectionMode'))}</span>`;
      b.addEventListener('click', () => LIB.exitSelect());
      $('#btnImport').parentNode.insertBefore(b, $('#btnImport'));
    }
  };

  LIB.exitSelect = function () {
    S.state.selectMode = false;
    S.state.selection.clear();
    document.body.classList.remove('selecting');
    $('#btnImport').classList.remove('hide');
    const b = $('#btnExitSelect');
    if (b) b.remove();
    LIB.syncSelection();
    LIB.render();
  };

  /* 统一删除：按类型清磁盘文件，音频条目会逐个删掉所有音轨 */
  function purgeFiles(ids) {
    const jobs = [];
    for (const id of ids) {
      const b = S.findBook(id);
      if (!b) continue;
      if (b.type === 'book') jobs.push(window.folio.deleteBookText(id));
      else if (b.type === 'comic') jobs.push(window.folio.deleteComic(id));
      else if (b.type === 'audiobook') jobs.push(window.folio.deleteAudiobook(id));
      else if (b.type === 'text' || b.type === 'audio') jobs.push(window.folio.deleteBookText(id));
    }
    return Promise.all(jobs.map((p) => Promise.resolve(p).catch(() => {})));
  }

  LIB.deleteSelected = async function () {
    const ids = [...S.state.selection];
    if (!ids.length) return;
    const ok = await UI.confirm(t('msg.confirmRemove', { n: ids.length }));
    if (!ok) return;
    await purgeFiles(ids);
    S.removeBooks(ids);
    S.state.selection.clear();
    LIB.exitSelect();
    LIB.render();
    // 侧栏徽标（全部 / 收藏 / 最近 / 分组书架）必须同步重算，否则删完数字还是旧的
    if (App.refreshCounts) App.refreshCounts();
    UI.toast(t('msg.removed', { n: ids.length }));
  };

  /** 供隐私空间等外部视图复用 */
  LIB.deleteBooks = async function (ids) {
    if (!ids || !ids.length) return;
    const ok = await UI.confirm(t('msg.confirmRemove', { n: ids.length }));
    if (!ok) return;
    await purgeFiles(ids);
    S.removeBooks(ids);
    LIB.render();
    if (App.refreshCounts) App.refreshCounts();
    if (window.PRIV) PRIV.render();
    UI.toast(t('msg.removed', { n: ids.length }));
  };

  LIB.moveMenu = function (ev) {
    const items = [{ id: null, name: t('shelf.none') }].concat(S.shelves());
    UI.menu(ev, items.map((s) => ({
      label: s.name,
      icon: s.id ? 'folder' : 'book',
      onClick: () => {
        S.moveBooks([...S.state.selection], s.id);
        LIB.exitSelect();
        LIB.render();
        // 换组后各分组书架的计数随之变化
        if (App.refreshCounts) App.refreshCounts();
        UI.toast(t('msg.moved', { name: s.name }));
      },
    })));
  };

  function openRowMenu(e, id) {
    const b = S.findBook(id);
    if (!b) return;
    const multi = S.state.selection.size > 1;
    const items = [
      { label: t('detail.continue'), icon: 'play', onClick: () => LIB.openItem(id) },
      {
        label: b.favorite ? t('detail.unfavorite') : t('detail.favorite'),
        icon: b.favorite ? 'star' : 'starOutline',
        onClick: () => { S.toggleFavorite(id); LIB.render(); },
      },
      { sep: true },
      {
        label: t('shelf.moveTo'), icon: 'folder',
        onClick: () => {
          const targets = multi ? [...S.state.selection] : [id];
          UI.menu(e, [{ label: t('shelf.none'), onClick: () => { S.moveBooks(targets, null); LIB.render(); if (App.refreshCounts) App.refreshCounts(); } }]
            .concat(S.shelves().map((s) => ({
              label: s.name,
              onClick: () => { S.moveBooks(targets, s.id); LIB.render(); if (App.refreshCounts) App.refreshCounts(); UI.toast(t('msg.moved', { name: s.name })); },
            }))));
        },
      },
      { label: t('tool.select'), icon: 'check', onClick: () => { LIB.enterSelect(); S.state.selection.add(id); LIB.syncSelection(); } },
      { sep: true },
      {
        label: b.private ? t('privacy.moveOut') : t('privacy.moveIn'),
        icon: b.private ? 'unlock' : 'lock',
        onClick: () => {
          const targets = multi ? [...S.state.selection] : [id];
          S.setPrivate(targets, !b.private);
          LIB.render();
          App.refreshCounts();
          if (window.PRIV) PRIV.render();
          UI.toast(t(b.private ? 'privacy.movedOut' : 'privacy.movedIn', { name: b.title }));
        },
      },
      { sep: true },
      { label: t('detail.remove'), icon: 'trash', danger: true, onClick: () => LIB.removeOne(id) },
    ];
    UI.menu(e, items);
  }

  LIB.removeOne = async function (id) {
    const b = S.findBook(id);
    if (!b) return;
    const isComic = b.type === 'comic';
    const ok = await UI.confirm(
      isComic ? `${t('comic.deleteHint')}\n\n${b.title}` : t('msg.confirmRemove', { n: 1 })
    );
    if (!ok) return;
    await purgeFiles([id]);
    S.removeBooks([id]);
    if (S.state.detailId === id) S.state.detailId = null;
    LIB.render();
    LIB.renderDetail();
    if (App.refreshCounts) App.refreshCounts();
    if (window.PRIV) PRIV.render();
    UI.toast(t('msg.removed', { n: 1 }));
  };

  /* ---------------- 详情面板 ---------------- */
  LIB.renderDetail = function () {
    const box = $('#detailBody');
    const b = S.state.detailId ? S.findBook(S.state.detailId) : null;
    if (!b) {
      box.innerHTML = '';
      const d = el('div', 'd-empty');
      d.innerHTML = `${ICON.panel}<div>${esc(t('detail.emptyHint'))}</div>`;
      box.appendChild(d);
      return;
    }
    const prog = Math.round((b.progress || 0) * 100);
    const sh = b.shelfId ? S.shelves().find((s) => s.id === b.shelfId) : null;
    const k = typeKey(b);
    const st = statusKey(b);

    const rows = [];
    const addRow = (key, val, cls) => {
      if (val === undefined || val === null || val === '') return;
      rows.push(`<div class="meta-row"><span class="k">${esc(t(key))}</span><span class="v ${cls || ''}">${val}</span></div>`);
    };

    addRow('detail.format', `<span class="chip">${esc(b.format || '—')}</span>`);
    addRow('detail.size', esc(b.sizeLabel || fmtBytes(b.bytes) || '—'));
    if (b.chapters) addRow('detail.chapters', esc(String(b.chapters)));
    if (b.type === 'comic' && b.comic && b.comic.pageCount) {
      addRow('detail.pages', `${fmtNum(b.comic.pageCount)} ${esc(t('comic.pages'))}`);
      if (b.lastPage) addRow('detail.readTo', esc(String(b.lastPage)));
    }
    if (b.words) addRow('detail.words', `${fmtNum(b.words)} · ${esc(readTime(b.words))}`);
    if (b.encoding) addRow('detail.encoding', esc(b.encoding));
    addRow('detail.added', esc(fmtDate(b.addedAt)));
    if (b.sourceName) addRow('detail.source', esc(b.sourceName));
    addRow('detail.shelf', esc(sh ? sh.name : t('shelf.none')));
    if (b.origin) {
      const short = String(b.origin).split(/[\\/]/).slice(-2).join('/');
      rows.push(`<div class="meta-row"><span class="k">${esc(t('detail.origin'))}</span>
        <span class="v mono" style="font-size:10px" title="${esc(b.origin)}">${esc(short)}</span></div>`);
    }

    box.innerHTML = `
      <div class="d-cover">${coverInner(b)}</div>
      <div class="d-title">${esc(b.title)}</div>
      <div class="d-author">${esc(b.author || (b.type === 'text' ? t('type.text') : b.type === 'audio' ? t('type.audio') : b.type === 'comic' ? t('type.comic') : t('card.unknown')))}</div>
      <div class="d-chiprow">
        <span class="chip accent">${ICON.book}${esc(t('type.' + k))}</span>
        <span class="chip">${esc(t('status.' + st))}</span>
        ${b.favorite ? `<span class="chip" style="color:#c99700">${ICON.star}${esc(t('nav.favorites'))}</span>` : ''}
        ${b.type === 'book' && b.format === 'NET' ? `<span class="chip">${esc(t('src.title'))}</span>` : ''}
      </div>
      <div class="d-actions">
        <button class="btn primary" id="dOpen">${ICON.play}${esc(t('detail.continue'))}</button>
        <button class="icon-btn" id="dFav" style="width:34px;height:34px" title="${esc(t(b.favorite ? 'detail.unfavorite' : 'detail.favorite'))}">
          ${b.favorite ? ICON.star : ICON.starOutline}</button>
      </div>
      <div class="d-progress">
        <div class="lab"><span data-i18n="detail.progress">${esc(t('detail.progress'))}</span><span>${prog}%</span></div>
        <div class="bar"><i style="width:${prog}%"></i></div>
      </div>
      ${b.intro ? `<div class="d-section"><h4>${esc(t('detail.note'))} / ${esc(t('src.intro'))}</h4>
        <div class="d-intro">${esc(b.intro)}</div></div>` : ''}
      <div class="d-section"><h4>${esc(t('detail.more'))}</h4>${rows.join('')}</div>
      <div class="d-section"><h4>${esc(t('detail.identify'))}</h4>
        <div class="meta-row"><span class="k">ID</span><span class="v mono" style="font-size:10px">${esc(b.id)}</span></div>
        <div class="meta-row" style="border:none"><span class="k">URL</span>
          <span class="v mono" style="font-size:10px">${esc(b.link || b.sourceUrl || b.origin || 'folio://local')}</span></div>
      </div>
      <div class="d-section" style="display:flex;gap:7px;flex-wrap:wrap">
        ${b.origin ? `<button class="btn ghost sm" id="dReveal">${esc(t('detail.reveal'))}</button>` : ''}
        ${b.type === 'book' ? `<button class="btn ghost sm" id="dExport">${esc(t('detail.export'))}</button>` : ''}
        <button class="btn ghost sm danger" id="dRemove">${esc(t('detail.remove'))}</button>
      </div>`;

    $('#dOpen', box).addEventListener('click', () => LIB.openItem(b.id));
    $('#dFav', box).addEventListener('click', () => { S.toggleFavorite(b.id); LIB.render(); LIB.renderDetail(); });
    $('#dRemove', box).addEventListener('click', () => LIB.removeOne(b.id));
    const rv = $('#dReveal', box);
    if (rv) rv.addEventListener('click', () => window.folio.showItem(b.origin));
    const ex = $('#dExport', box);
    if (ex) ex.addEventListener('click', () => LIB.exportBook(b));
  };

  LIB.toggleDetail = function (force) {
    const open = force != null ? force : !S.state.settings.detailOpen;
    S.state.settings.detailOpen = open;
    $('#detail').classList.toggle('hidden', !open);
    $('#btnDetail').classList.toggle('on', open);
    S.saveSettings();
  };

  LIB.exportBook = async function (b) {
    const r = await window.folio.bookChaptersText(b.id);
    if (!r.ok) { UI.toast(t('msg.err', { msg: r.error }), 'err'); return; }
    const txt = r.data.map((c, i) => `${c.title || t('reader.chapterN', { n: i + 1 })}\n\n${c.text}`).join('\n\n\n');
    const target = await window.folio.saveFile({
      title: t('detail.export'),
      defaultPath: b.title + '.txt',
      filters: [{ name: 'Text', extensions: ['txt'] }],
    });
    if (!target) return;
    const w = await window.folio.exportText(target, txt);
    if (w.ok) UI.toast(t('msg.exported', { path: target.split(/[\\/]/).pop() }));
    else UI.toast(t('msg.err', { msg: w.error }), 'err');
  };

  /* ---------------- 搜索模块 ---------------- */
  /** 搜索框所在模块的标题行 + 结果计数，随输入实时更新 */
  LIB.renderSearchMeta = function () {
    if (S.state.view !== 'search') return;
    const n = S.filtered().length;
    $('#viewMeta').textContent = S.state.query
      ? t('search.resultCount', { n })
      : t('search.hint');
    const clr = $('#searchClear');
    if (clr) clr.classList.toggle('hide', !S.state.query);
  };

  /** 清空搜索词，回到未输入状态 */
  LIB.clearSearch = function () {
    S.state.query = '';
    const inp = $('#searchInput');
    if (inp) inp.value = '';
    LIB.render();
    LIB.renderSearchMeta();
    if (SRC.clearOnline) SRC.clearOnline();
    if (inp) inp.focus();
  };

  /* ---- 搜索筛选器：年份 / 语言 / 格式 / 排序 ---- */

  const LANG_LABEL = {
    zh: '中文', en: 'English', ja: '日本語', ko: '한국어', other: '其他',
  };
  const SORT_OPTIONS = [
    ['relevance', 'search.sort.relevance'],
    ['title', 'tool.sort.title'],
    ['author', 'tool.sort.author'],
    ['year', 'search.year'],
    ['format', 'search.format'],
    ['added', 'tool.sort.added'],
    ['size', 'tool.sort.size'],
    ['progress', 'tool.sort.progress'],
  ];

  /** 重建下拉项（书库变化后年份/格式清单可能变） */
  LIB.renderSearchFilters = function () {
    if (!$('#sfYear')) return;
    const cfg = S.state.settings.search;
    const facets = S.searchFacets();

    const yearSel = $('#sfYear');
    yearSel.innerHTML = `<option value="all">${esc(t('search.allYears'))}</option>`
      + facets.years.map((y) => `<option value="${y}">${y}</option>`).join('')
      + (facets.unknownYear ? `<option value="unknown">${esc(t('search.unknownYear'))}</option>` : '');

    const langSel = $('#sfLang');
    langSel.innerHTML = `<option value="all">${esc(t('search.allLangs'))}</option>`
      + facets.langs.map((l) => `<option value="${l}">${esc(LANG_LABEL[l] || l)}</option>`).join('');

    const fmtSel = $('#sfFormat');
    fmtSel.innerHTML = `<option value="all">${esc(t('search.allFormats'))}</option>`
      + facets.formats.map((f) => `<option value="${esc(f)}">${esc(f)}</option>`).join('');

    const sortSel = $('#sfSort');
    sortSel.innerHTML = SORT_OPTIONS.map(([k, lk]) =>
      `<option value="${k}">${esc(t(lk))}</option>`).join('');

    // 回填当前值，值已不存在时回落到 all
    const keep = (sel, val) => {
      const ok = Array.from(sel.options).some((o) => o.value === String(val));
      sel.value = ok ? String(val) : 'all';
      return sel.value;
    };
    cfg.year = keep(yearSel, cfg.year);
    cfg.lang = keep(langSel, cfg.lang);
    cfg.format = keep(fmtSel, cfg.format);
    sortSel.value = cfg.sortKey;
    $('#sfDir').classList.toggle('flip', cfg.sortDir === 'asc');
    LIB.renderFacetLine();
  };

  /** 顶部一行提示：当前生效的筛选条件摘要 */
  LIB.renderFacetLine = function () {
    const box = $('#searchFacets');
    if (!box) return;
    const cfg = S.state.settings.search;
    const bits = [];
    if (cfg.year !== 'all') bits.push(`${t('search.year')}: ${cfg.year === 'unknown' ? t('search.unknownYear') : cfg.year}`);
    if (cfg.lang !== 'all') bits.push(`${t('search.lang')}: ${LANG_LABEL[cfg.lang] || cfg.lang}`);
    if (cfg.format !== 'all') bits.push(`${t('search.format')}: ${cfg.format}`);
    box.innerHTML = bits.length
      ? `<span class="chip accent">${ICON.filter || ''}${esc(bits.join(' · '))}</span>`
      : `<span class="sf-hint">${esc(t('search.facetHint'))}</span>`;
  };

  LIB.bindSearchFilters = function () {
    const onChange = (id, key) => {
      const n = $(id);
      if (!n) return;
      n.addEventListener('change', () => {
        S.state.settings.search[key] = n.value;
        S.saveSettings();
        LIB.renderFacetLine();
        LIB.render();
        LIB.renderSearchMeta();
      });
    };
    onChange('#sfYear', 'year');
    onChange('#sfLang', 'lang');
    onChange('#sfFormat', 'format');
    onChange('#sfSort', 'sortKey');

    const dir = $('#sfDir');
    if (dir) {
      dir.addEventListener('click', () => {
        const cfg = S.state.settings.search;
        cfg.sortDir = cfg.sortDir === 'asc' ? 'desc' : 'asc';
        dir.classList.toggle('flip', cfg.sortDir === 'asc');
        S.saveSettings();
        LIB.render();
      });
    }

    const reset = $('#sfReset');
    if (reset) {
      reset.addEventListener('click', () => {
        const cfg = S.state.settings.search;
        cfg.year = 'all'; cfg.lang = 'all'; cfg.format = 'all';
        cfg.sortKey = 'relevance'; cfg.sortDir = 'desc';
        S.saveSettings();
        LIB.renderSearchFilters();
        LIB.render();
        LIB.renderSearchMeta();
      });
    }
  };

  /* ---------------- 导入 ---------------- */
  LIB.importDialog = function () {
    const items = [
      {
        label: t('menu.importBook'), icon: 'book', hint: 'EPUB · TXT · MD',
        onClick: () => LIB.importFiles('book'),
      },
      {
        label: t('menu.importText'), icon: 'text', hint: 'TXT · MD · HTML',
        onClick: () => LIB.importFiles('text'),
      },
      { label: t('menu.importComic'), icon: 'image', hint: 'CBZ · PDF', onClick: () => LIB.importFiles('comic') },
      { sep: true },
      {
        label: t('type.audiobook'), icon: 'headphone', hint: 'MP3 · M4A · FLAC',
        onClick: () => LIB.importFiles('audiobook'),
      },
      { label: t('menu.importAudio'), icon: 'audio', hint: 'MP3 · M4A · WAV', onClick: () => LIB.importFiles('audio') },
      { sep: true },
      { label: t('menu.importSource'), icon: 'globe', onClick: () => { window.SRC && window.SRC.focusImport(); } },
    ];
    const r = $('#btnImport').getBoundingClientRect();
    UI.menuAt({ x: r.right - 170, y: r.bottom + 7 }, items);
  };

  LIB.importFiles = async function (kind) {
    const filters = kind === 'audio'
      ? [{ name: '音频', extensions: ['mp3', 'm4a', 'wav', 'aac', 'flac', 'ogg', 'opus', 'wma'] }]
      : kind === 'audiobook'
        ? [{ name: '有声书音频', extensions: ['mp3', 'm4a', 'm4b', 'wav', 'aac', 'flac', 'ogg', 'opus', 'wma', 'aiff'] }]
        : kind === 'comic'
          ? [{ name: '漫画', extensions: ['cbz', 'zip', 'pdf', 'cbt'] }]
          : [{ name: '文本与电子书', extensions: ['epub', 'txt', 'md', 'markdown', 'text', 'log', 'htm', 'html', 'rtf'] }];
    const files = await window.folio.pickFiles({ title: t('tool.import'), filters });
    if (!files || !files.length) return;
    await LIB.importPaths(files, kind);
  };

  const COMIC_EXT = ['cbz', 'pdf', 'cbt', 'zip'];
  const BOOK_EXT = ['epub', 'txt', 'md', 'markdown', 'text', 'log', 'htm', 'html'];
  const AUDIO_EXT = ['mp3', 'm4a', 'wav', 'aac', 'flac', 'ogg', 'opus'];
  const ABOOK_EXT = ['mp3', 'm4a', 'm4b', 'wav', 'aac', 'flac', 'ogg', 'opus', 'wma', 'aiff'];

  LIB.importPaths = async function (files, forced) {
    const books = [], texts = [], audios = [], comics = [], abooks = [], errors = [];
    for (const f of files) {
      const ext = (f.split('.').pop() || '').toLowerCase();
      const kind = forced || (BOOK_EXT.includes(ext) ? 'book'
        : COMIC_EXT.includes(ext) ? 'comic'
        : AUDIO_EXT.includes(ext) ? 'audio' : '');
      if (!kind) { errors.push(f); continue; }
      const r = kind === 'book' ? await window.folio.importBook(f)
        : kind === 'comic' ? await window.folio.importComic(f)
        : kind === 'text' ? await window.folio.importText(f)
        : kind === 'audiobook' ? await window.folio.importAudiobook({ paths: [f] })
        : await window.folio.importAudio(f);
      if (r.ok) {
        if (r.data.book) books.push(r.data.book);
        else if (kind === 'comic') comics.push(r.data);
        else if (kind === 'audio') audios.push(r.data);
        else if (kind === 'audiobook') abooks.push(r.data.book || r.data);        else texts.push(r.data);
      } else errors.push(r.error || f);
    }
    const all = books.concat(texts, audios, comics, abooks);
    for (const b of all) S.upsertBook(b);
    if (books.length) UI.toast(t('msg.imported', { n: books.length }));
    if (texts.length) UI.toast(t('msg.importedText', { n: texts.length }));
    if (audios.length) UI.toast(t('msg.importedAudio', { n: audios.length }));
    if (comics.length) UI.toast(t('msg.importedComic', { n: comics.length }));
    if (abooks.length) UI.toast(t('msg.importedAudio', { n: abooks.length }));
    if (errors.length) UI.toast(t('msg.importFail', { msg: String(errors[0]).slice(0, 60) }), 'err');
    LIB.render();
    LIB.renderShelves();
    App.refreshCounts();
    if (all.length === 1) LIB.select(all[0].id);
  };

  /** 按类型打开：漫画走竖滑阅读器，有声书走播放器，其余走文本/音频阅读器 */
  LIB.openItem = function (id) {
    const b = S.findBook(id);
    if (!b) return;
    const k = typeKey(b);
    if (k === 'comic') window.CM.open(id);
    else if (k === 'audiobook') window.AB.open(id);
    else window.RD.open(id);
  };
  window.LIB = LIB;
})();
