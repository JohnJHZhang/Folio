/* ============================================================
   隐私空间
   - 密码锁定（PBKDF2 存哈希，不存明文）
   - 移入 / 移出：私密条目不出现在书架、收藏、最近阅读
   - 忘记密码：清空隐私空间全部内容并重置密码
   ============================================================ */
(function () {
  'use strict';

  const { t } = I18N;
  const U = window.U;

  const state = {
    mode: 'unlock',     // unlock | set | change
    onDone: null,
    busy: false,
  };

  const el = {};
  function q(id) { return document.getElementById(id); }

  function cache() {
    el.lock = q('privlock');
    el.title = q('plTitle');
    el.desc = q('plDesc');
    el.pass = q('plPass');
    el.pass2 = q('plPass2');
    el.old = q('plOld');
    el.err = q('plErr');
    el.cancel = q('plCancel');
    el.ok = q('plOk');
    el.forgot = q('plForgot');

    el.view = q('view-privacy');
    el.body = q('privBody');
    el.count = q('privCount');
    el.changeBtn = q('privChangePass');
    el.lockBtn = q('privLockNow');
  }

  function showErr(msg) {
    if (!el.err) return;
    el.err.textContent = msg || '';
    el.err.classList.toggle('on', !!msg);
  }

  /* ---------- 弹窗 ---------- */
  function openDialog(mode, onDone) {
    state.mode = mode;
    state.onDone = onDone || null;
    state.busy = false;

    const has = S.privacyHasPassword();
    el.pass.value = '';
    el.pass2.value = '';
    el.old.value = '';

    if (mode === 'set') {
      el.title.textContent = t('privacy.setPass');
      el.desc.textContent = t('privacy.desc');
      el.old.classList.add('hide');
      el.pass2.classList.remove('hide');
      el.forgot.style.display = 'none';
    } else if (mode === 'change') {
      el.title.textContent = t('privacy.changePass');
      el.desc.textContent = t('privacy.oldPass') + ' → ' + t('privacy.newPass');
      el.old.classList.remove('hide');
      el.pass2.classList.remove('hide');
      el.forgot.style.display = 'none';
    } else {
      el.title.textContent = t('privacy.enterPass');
      el.desc.textContent = t('privacy.desc');
      el.old.classList.add('hide');
      el.pass2.classList.add('hide');
      el.forgot.style.display = has ? '' : 'none';
    }
    // 确认按钮文案随模式变化：设密/改密不该显示"解锁"
    if (el.ok) {
      el.ok.textContent = mode === 'set' ? t('privacy.setPassBtn')
        : mode === 'change' ? t('privacy.changePassBtn')
        : t('privacy.unlock');
    }

    showErr('');
    el.lock.classList.add('on');
    el.lock.setAttribute('aria-hidden', 'false');
    setTimeout(() => { (mode === 'change' ? el.old : el.pass).focus(); }, 60);
  }

  function closeDialog() {
    el.lock.classList.remove('on');
    el.lock.setAttribute('aria-hidden', 'true');
    state.onDone = null;
    el.pass.value = '';
    el.pass2.value = '';
    el.old.value = '';
    showErr('');
  }

  async function submit() {
    if (state.busy) return;
    const mode = state.mode;
    const p1 = el.pass.value;
    const p2 = el.pass2.value;

    if (mode === 'unlock') {
      if (!p1) { showErr(t('privacy.passPlaceholder')); return; }
      state.busy = true;
      el.ok.disabled = true;
      const ok = await S.unlockPrivacy(p1);
      state.busy = false;
      el.ok.disabled = false;
      if (!ok) { showErr(t('privacy.passWrong')); el.pass.select(); return; }
      const cb = state.onDone;
      closeDialog();
      UI.toast(t('privacy.unlocked'));
      if (cb) cb(true);
      render();
      return;
    }

    if (p1.length < 4) { showErr(t('privacy.passTooShort')); return; }
    if (p1 !== p2) { showErr(t('privacy.passMismatch')); return; }

    state.busy = true;
    el.ok.disabled = true;

    if (mode === 'change') {
      const ok = await S.changePrivacyPassword(el.old.value, p1);
      state.busy = false;
      el.ok.disabled = false;
      if (!ok) { showErr(t('privacy.passWrong')); el.old.select(); return; }
      closeDialog();
      UI.toast(t('privacy.passChanged'));
      render();
      return;
    }

    await S.setPrivacyPassword(p1);
    state.busy = false;
    el.ok.disabled = false;
    const cb = state.onDone;
    closeDialog();
    UI.toast(t('privacy.passSet'));
    if (cb) cb(true);
    render();
  }

  async function forgot() {
    const yes = await UI.confirm(t('privacy.forgotHint'), {
      title: t('privacy.forgot'),
      ok: t('privacy.forgotConfirm'),
    });
    if (!yes) return;
    const ids = S.resetPrivacy();
    try {
      await Promise.all(ids.map((id) => window.folio.deleteBookText(id).catch(() => {})));
    } catch (_) { /* 文件删除失败不阻塞 */ }
    closeDialog();
    UI.toast(t('privacy.forgotDone'));
    if (window.LIB && LIB.render) LIB.render();
    if (window.App && App.refreshCounts) App.refreshCounts();
    render();
  }

  /* ---------- 视图渲染 ---------- */
  function cardHTML(b) {
    const kind = U.typeKey(b);
    const cover = b.cover
      ? `<img src="folio-file:///${encodeURI(String(b.cover).replace(/\\/g, '/'))}" alt="">`
      : U.genCoverHTML(b, 'sm');
    return `
      <div class="pv-card" data-id="${b.id}" title="${U.esc(b.title || '')}">
        <div class="pv-cover">${cover}<span class="pv-kind">${t('type.' + kind)}</span></div>
        <div class="pv-nm">${U.esc(b.title || '')}</div>
        <div class="pv-au">${U.esc(b.author || '—')}</div>
      </div>`;
  }

  /**
   * v1.8.1：隐私空间自带一套分组。
   * 它不走 LIB 那套渲染（有自己的锁屏和网格），所以分组筛选条要在这里
   * 单独画一份。分组数据仍然来自 S.shelvesOf('privacy')，与其他模块隔离。
   */
  function groupsBarHTML(items) {
    const arr = S.shelvesOf ? S.shelvesOf('privacy') : [];
    if (!arr.length) return '';
    const cur = S.state.shelfId;
    const cnt = (id) => items.filter((b) => b.shelfId === id).length;
    const chips = arr.map((s) => {
      const n = cnt(s.id);
      return `<button class="pv-gchip ${cur === s.id ? 'on' : ''}" data-gshelf="${U.esc(s.id)}">
        ${U.esc(s.name)}${n ? `<i>${n}</i>` : ''}</button>`;
    }).join('');
    const all = `<button class="pv-gchip ${!cur ? 'on' : ''}" data-gshelf="">${t('shelf.all')}</button>`;
    return `<div class="pv-gbar">${all}${chips}</div>`;
  }

  function bindGroupsBar(root) {
    root.querySelectorAll('[data-gshelf]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = b.dataset.gshelf || null;
        S.state.shelfId = id || null;
        render();
        if (window.App && App.renderShelves) App.renderShelves();
      });
    });
  }

  function renderEmpty(root) {
    root.innerHTML = `
      <div class="empty">
        <div class="art">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="4.6" y="10.2" width="14.8" height="9.6" rx="2.2"/><path d="M8.1 10.2V7.6a3.9 3.9 0 0 1 7.8 0v2.6"/><circle cx="12" cy="15" r="1.15"/></svg>
        </div>
        <h3>${t('privacy.empty')}</h3>
        <p>${t('privacy.emptyHint')}</p>
      </div>`;
  }

  function renderLocked(root) {
    root.innerHTML = `
      <div class="empty">
        <div class="art">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="4.6" y="10.2" width="14.8" height="9.6" rx="2.2"/><path d="M8.1 10.2V7.6a3.9 3.9 0 0 1 7.8 0v2.6"/><path d="M12 13.6v2.8"/></svg>
        </div>
        <h3>${t('privacy.locked')}</h3>
        <p>${t('privacy.hidden')}</p>
        <button class="btn primary" id="privUnlockBtn" style="margin-top:14px">${t('privacy.unlock')}</button>
      </div>`;
    const btn = root.querySelector('#privUnlockBtn');
    if (btn) btn.addEventListener('click', () => openDialog('unlock', () => render()));
  }

  function render() {
    if (!el.view) return;
    const has = S.privacyHasPassword();
    const unlocked = S.privacyUnlocked();
    /* v1.8.1：隐私空间有自己的分组——当前选中的分组若不属于本模块则忽略 */
    if (S.state.shelfId && S.shelfBelongsTo && !S.shelfBelongsTo(S.state.shelfId, 'privacy')) {
      S.state.shelfId = null;
    }
    const all = S.privateBooks();
    const items = S.state.shelfId ? all.filter((b) => b.shelfId === S.state.shelfId) : all;

    if (el.count) el.count.textContent = t('privacy.count', { n: all.length });
    if (el.changeBtn) el.changeBtn.style.display = has ? '' : 'none';
    if (el.lockBtn) el.lockBtn.style.display = has && unlocked ? '' : 'none';

    if (!has) {
      // 还没设密码
      el.body.innerHTML = `
        <div class="empty">
          <div class="art">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="4.6" y="10.2" width="14.8" height="9.6" rx="2.2"/><path d="M8.1 10.2V7.6a3.9 3.9 0 0 1 7.8 0v2.6"/><circle cx="12" cy="15" r="1.15"/></svg>
          </div>
          <h3>${t('privacy.setPass')}</h3>
          <p>${t('privacy.desc')}</p>
          <button class="btn primary" id="privSetBtn" style="margin-top:14px">${t('privacy.setPass')}</button>
        </div>`;
      const b = el.body.querySelector('#privSetBtn');
      if (b) b.addEventListener('click', () => openDialog('set', () => render()));
      return;
    }

    if (!unlocked) { renderLocked(el.body); return; }

    const bar = groupsBarHTML(all);
    if (!items.length) {
      if (bar) {
        // 有分组但没有条目时，至少把筛选条画出来，否则用户无法切回「全部」
        el.body.innerHTML = `${bar}<div class="empty">
          <div class="art">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="4.6" y="10.2" width="14.8" height="9.6" rx="2.2"/><path d="M8.1 10.2V7.6a3.9 3.9 0 0 1 7.8 0v2.6"/><circle cx="12" cy="15" r="1.15"/></svg>
          </div>
          <h3>${t('privacy.empty')}</h3>
          <p>${t('privacy.emptyHint')}</p>
        </div>`;
        bindGroupsBar(el.body);
        return;
      }
      renderEmpty(el.body);
      return;
    }

    el.body.innerHTML = `${bar}<div class="pv-grid">${items.map(cardHTML).join('')}</div>`;
    bindGroupsBar(el.body);
  }

  /* ---------- 打开条目 ---------- */
  function openItem(id) {
    const b = S.findBook(id);
    if (!b) return;
    const kind = U.typeKey(b);
    if (kind === 'comic' && window.CM) CM.open(id);
    else if (kind === 'audiobook' && window.AB) AB.open(id);
    else if (window.RD) RD.open(id);
  }

  /* ---------- 初始化 ---------- */
  function init() {
    cache();
    if (!el.lock) return;

    el.ok && el.ok.addEventListener('click', submit);
    el.cancel && el.cancel.addEventListener('click', closeDialog);
    el.forgot && el.forgot.addEventListener('click', forgot);

    el.lock && el.lock.addEventListener('click', (e) => {
      if (e.target === el.lock) closeDialog();
    });

    [el.pass, el.pass2, el.old].forEach((inp) => {
      if (!inp) return;
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submit(); }
        else if (e.key === 'Escape') { e.preventDefault(); closeDialog(); }
      });
    });

    el.changeBtn && el.changeBtn.addEventListener('click', () => openDialog('change', () => render()));
    el.lockBtn && el.lockBtn.addEventListener('click', () => {
      S.lockPrivacy();
      UI.toast(t('privacy.locked'));
      render();
    });

    el.body && el.body.addEventListener('click', (e) => {
      const card = e.target.closest('.pv-card');
      if (!card) return;
      openItem(card.dataset.id);
    });

    el.body && el.body.addEventListener('contextmenu', (e) => {
      const card = e.target.closest('.pv-card');
      if (!card) return;
      e.preventDefault();
      const id = card.dataset.id;
      const b = S.findBook(id);
      UI.menuAt({ x: e.clientX, y: e.clientY }, [
        { label: t('privacy.moveOut'), icon: 'unlock', onClick: () => {
          S.setPrivate([id], false);
          UI.toast(t('privacy.movedOut', { name: b ? b.title : '' }));
          render();
          if (window.LIB && LIB.refresh) LIB.refresh();
        } },
        { sep: true },
        { label: t('detail.remove'), icon: 'trash', danger: true, onClick: () => LIB.deleteBooks([id]) },
      ]);
    });

    render();
  }

  window.PRIV = {
    init, render,
    openDialog,
    isOpen: () => !!(el.lock && el.lock.classList.contains('on')),
    closeDialog,
  };
})();
