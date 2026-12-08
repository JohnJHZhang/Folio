/* Folio — v1.4.0 平台导入（扫码登录 + 书架同步）与 Kindle SMTP 推送 */
(function () {
  'use strict';
  const { $, $$, esc, t } = U;
  const IMP = {
    platform: '',        // weread | ximalaya
    ticket: '',
    pollTimer: null,
    cookie: '',
    shelf: [],
    picked: new Set(),
  };

  const PLAT_META = [
    { id: 'weread', icon: 'book', nameKey: 'import.weread', descKey: 'import.wereadDesc' },
    { id: 'ximalaya', icon: 'audio', nameKey: 'import.ximalaya', descKey: 'import.ximalayaDesc' },
  ];

  function kdCfg() {
    const st = S.state.settings;
    if (!st.kindle || typeof st.kindle !== 'object') {
      st.kindle = {
        enabled: false, host: '', port: 465, secure: true,
        user: '', pass: '', to: '', fromName: 'Folio',
      };
    }
    return st.kindle;
  }

  /* ================= 平台卡片 ================= */
  IMP.renderPlatforms = function () {
    const box = $('#platGrid');
    if (!box) return;
    box.innerHTML = PLAT_META.map((p) => `
      <div class="plat-card ${IMP.platform === p.id ? 'on' : ''}" data-pid="${p.id}">
        <div class="ic" style="display:grid;place-items:center;margin:0 auto;width:30px;height:30px;opacity:.8">
          ${p.id === 'weread' ? ICON.book : ICON.audio}
        </div>
        <div class="pn">${esc(t(p.nameKey))}</div>
        <div class="pd">${esc(t(p.descKey))}</div>
      </div>`).join('');
    $$('#platGrid .plat-card').forEach((n) => {
      n.addEventListener('click', () => IMP.selectPlatform(n.dataset.pid));
    });
  };

  IMP.selectPlatform = async function (id) {
    IMP.platform = id;
    impStopPoll();
    IMP.renderPlatforms();
    $('#platShelfBox').innerHTML = '';
    $('#cookieBox').classList.add('hide');
    $('#qrBox').classList.remove('hide');
    await impStartQr();
  };

  async function impStartQr() {
    const imgBox = $('#qrImg');
    const state = $('#qrState');
    imgBox.innerHTML = `<span class="spinner"></span>`;
    state.textContent = t('import.waiting');
    state.style.color = '';
    const r = await window.folio.platformQrStart(IMP.platform);
    if (!r.ok) {
      imgBox.innerHTML = '';
      state.textContent = t('import.failed', { msg: r.error || '' });
      state.style.color = '#d93025';
      $('#qrHint').textContent = t('import.cookieHint');
      $('#cookieBox').classList.remove('hide');
      return;
    }
    IMP.ticket = r.data.ticket;
    IMP.cookie = r.data.cookie || '';
    imgBox.innerHTML = `<img src="${esc(r.data.image)}" alt="QR">`;
    state.textContent = t('import.waiting');
    impStartPoll();
  }

  function impStartPoll() {
    impStopPoll();
    let ticks = 0;
    IMP.pollTimer = setInterval(async () => {
      ticks++;
      if (ticks > 150) { impStopPoll(); $('#qrState').textContent = t('import.expired'); return; }
      const r = await window.folio.platformQrPoll(IMP.platform, IMP.ticket);
      if (!r.ok) return;
      const st = r.data.status;
      const n = $('#qrState');
      if (st === 'waiting') { n.textContent = t('import.waiting'); return; }
      if (st === 'scanned') { n.textContent = t('import.scanned'); n.style.color = 'var(--accent)'; return; }
      if (st === 'expired') {
        impStopPoll();
        n.textContent = t('import.expired'); n.style.color = '#d93025';
        return;
      }
      if (st === 'confirmed') {
        impStopPoll();
        IMP.cookie = r.data.cookie || IMP.cookie;
        n.textContent = t('import.confirmed');
        n.style.color = 'var(--accent)';
        UI.toast(t('import.confirmed'));
        loadShelf();
      }
    }, 2000);
  }

  function impStopPoll() {
    if (IMP.pollTimer) { clearInterval(IMP.pollTimer); IMP.pollTimer = null; }
  }

  /* ================= 书架同步 ================= */
  async function loadShelf() {
    const box = $('#platShelfBox');
    if (!IMP.cookie) { UI.toast(t('import.cookieHint'), 'err'); return; }
    box.innerHTML = `<div class="bak-empty"><span class="spinner"></span></div>`;
    const r = await window.folio.platformShelf(IMP.platform, IMP.cookie);
    if (!r.ok) {
      box.innerHTML = `<div class="bak-empty">${esc(t('import.failed', { msg: r.error || '' }))}</div>`;
      return;
    }
    IMP.shelf = r.data || [];
    IMP.picked = new Set(IMP.shelf.map((_, i) => i));
    if (!IMP.shelf.length) {
      box.innerHTML = `<div class="bak-empty">${esc(t('import.shelfEmpty'))}</div>`;
      return;
    }
    box.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;padding:4px 2px 8px">
        <span class="chip accent">${esc(t('import.importedCount', { n: IMP.shelf.length }))}</span>
        <div class="tb-spacer"></div>
        <button class="btn primary sm" id="platImport">${esc(t('import.importSelected'))}</button>
      </div>` + IMP.shelf.map((b, i) => `
      <div class="ps-row" data-i="${i}">
        <div class="checkbox ${IMP.picked.has(i) ? 'on' : ''}" data-pk="1">${ICON.check}</div>
        <div class="ps-cv">${b.cover ? `<img src="${esc(b.cover)}" loading="lazy" onerror="this.remove()">` : esc((b.title || '?').slice(0, 1))}</div>
        <div class="ps-m">
          <div class="ps-t">${esc(b.title)}</div>
          <div class="ps-a">${esc(b.author || '')}${b.tracks ? ' · ' + esc(t('import.tracks', { n: b.tracks })) : ''}</div>
        </div>
      </div>`).join('');

    $$('#platShelfBox .ps-row').forEach((n) => {
      n.addEventListener('click', () => {
        const i = Number(n.dataset.i);
        if (IMP.picked.has(i)) IMP.picked.delete(i); else IMP.picked.add(i);
        n.querySelector('.checkbox').classList.toggle('on', IMP.picked.has(i));
      });
    });
    $('#platImport').addEventListener('click', doImportShelf);
  }

  /** 稳定短哈希：同一平台的同一条目重复导入时用于去重 */
  function stableId(s) {
    let h = 5381;
    const str = String(s);
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  function doImportShelf() {
    const picked = IMP.shelf.filter((_, i) => IMP.picked.has(i));
    if (!picked.length) { UI.toast(t('import.shelfEmpty'), 'err'); return; }
    const isAudio = IMP.platform === 'ximalaya';
    let n = 0;
    for (const b of picked) {
      // 同一平台同一条目只入一次库
      const key = b.platformId || (b.title + '|' + (b.author || ''));
      const id = `plat-${IMP.platform}-${stableId(key)}`;
      if (S.findBook(id)) continue;
      S.upsertBook({
        id,
        type: isAudio ? 'audiobook' : 'book',
        format: IMP.platform === 'weread' ? 'WEREAD' : 'XIMALAYA',
        title: b.title,
        author: b.author || '',
        intro: b.intro || '',
        cover: '',
        coverUrl: b.cover || '',
        chapters: 0,
        words: 0,
        sizeLabel: t('dl.source') + ' · ' + (IMP.platform === 'weread' ? t('import.weread') : t('import.ximalaya')),
        addedAt: Date.now(),
        importedAt: Date.now(),
        origin: b.url || '',
        progress: b.progress || 0,
        lastChapter: 0,
        lastReadAt: b.progress ? Date.now() : 0,
        favorite: false,
        shelfId: null,
        tags: [IMP.platform],
        platform: IMP.platform,
        platformId: b.platformId || '',
        platformUrl: b.url || '',
        tracks: b.tracks || 0,
        // 平台书目只有元数据，正文需在平台内阅读；不伪造本地正文
        remote: true,
      });
      n++;
    }
    S.saveNow();
    App.refreshCounts();
    LIB.render();
    UI.toast(t('import.importedCount', { n }));
  }

  /* ================= Kindle SMTP ================= */
  const PRESETS = [
    { name: 'QQ 邮箱', host: 'smtp.qq.com', port: 465, secure: true },
    { name: '163 邮箱', host: 'smtp.163.com', port: 465, secure: true },
    { name: '126 邮箱', host: 'smtp.126.com', port: 465, secure: true },
    { name: 'Gmail', host: 'smtp.gmail.com', port: 465, secure: true },
    { name: 'Outlook', host: 'smtp-mail.outlook.com', port: 587, secure: false },
    { name: 'iCloud', host: 'smtp.mail.me.com', port: 587, secure: false },
  ];

  IMP.renderKindle = function () {
    const c = kdCfg();
    $('#kdEnabled').classList.toggle('on', !!c.enabled);
    $('#kdHost').value = c.host || '';
    $('#kdPort').value = c.port || 465;
    $('#kdUser').value = c.user || '';
    $('#kdPass').value = c.pass || '';
    $('#kdTo').value = c.to || '';
    $('#kdFromName').value = c.fromName || 'Folio';
    $('#kdSecure').checked = c.secure !== false;

    const box = $('#kdPresets');
    if (box && !box.__bound) {
      box.innerHTML = PRESETS.map((p, i) =>
        `<button class="btn ghost sm" data-preset="${i}">${esc(p.name)}</button>`).join('');
      $$('#kdPresets [data-preset]').forEach((n) => n.addEventListener('click', () => {
        const p = PRESETS[Number(n.dataset.preset)];
        const c2 = kdCfg();
        c2.host = p.host; c2.port = p.port; c2.secure = p.secure;
        S.saveSettings();
        IMP.renderKindle();
        UI.toast(t('msg.saved'));
      }));
      box.__bound = true;
    }
  };

  function kdReadForm() {
    const c = kdCfg();
    c.host = $('#kdHost').value.trim();
    c.port = Number($('#kdPort').value) || 465;
    c.user = $('#kdUser').value.trim();
    c.pass = $('#kdPass').value;
    c.to = $('#kdTo').value.trim();
    c.fromName = $('#kdFromName').value.trim() || 'Folio';
    c.secure = $('#kdSecure').checked;
    S.saveSettings();
    return c;
  }

  function kdState(msg, kind) {
    const n = $('#kdState');
    if (!n) return;
    n.textContent = msg || '—';
    n.style.color = kind === 'err' ? '#d93025' : (kind === 'ok' ? 'var(--accent)' : '');
  }

  /* ================= 初始化 ================= */
  IMP.init = function () {
    if (!$('#platGrid')) return;
    IMP.renderPlatforms();
    IMP.renderKindle();

    // 二维码刷新 / Cookie 兜底
    $('#qrRefresh').addEventListener('click', impStartQr);
    $('#qrCookieMode').addEventListener('click', () => {
      $('#cookieBox').classList.toggle('hide');
    });
    $('#platCookieOk').addEventListener('click', () => {
      const v = $('#platCookie').value.trim();
      if (!v) { UI.toast(t('import.cookieHint'), 'err'); return; }
      IMP.cookie = v;
      impStopPoll();
      $('#qrState').textContent = t('import.confirmed');
      $('#qrState').style.color = 'var(--accent)';
      loadShelf();
    });
    $('#platShelf').addEventListener('click', loadShelf);

    // Kindle 表单
    ['#kdHost', '#kdPort', '#kdUser', '#kdPass', '#kdTo', '#kdFromName'].forEach((sel) => {
      const n = $(sel);
      if (n) n.addEventListener('change', kdReadForm);
    });
    $('#kdSecure').addEventListener('change', kdReadForm);
    $('#kdEnabled').addEventListener('click', () => {
      const c = kdCfg();
      c.enabled = !c.enabled;
      $('#kdEnabled').classList.toggle('on', c.enabled);
      S.saveSettings();
    });

    $('#kdVerify').addEventListener('click', async () => {
      const c = kdReadForm();
      if (!c.host) { UI.toast(t('import.kindleServer'), 'err'); return; }
      const btn = $('#kdVerify');
      btn.disabled = true; btn.innerHTML = `<span class="spinner"></span>`;
      kdState(t('import.verify') + '…');
      const r = await window.folio.smtpVerify(c);
      btn.disabled = false; btn.textContent = t('import.verify');
      if (r.ok) {
        kdState(t('import.verifyOk') + ' · ' + (r.data.tls ? 'TLS' : 'PLAIN') +
          (r.data.auth ? ' · AUTH ' + r.data.auth : ''), 'ok');
        UI.toast(t('import.verifyOk'));
      } else {
        kdState(t('import.verifyFail', { msg: r.error || '' }), 'err');
        UI.toast(t('import.verifyFail', { msg: r.error || '' }), 'err');
      }
    });

    $('#kdSend').addEventListener('click', async () => {
      const c = kdReadForm();
      if (!c.host || !c.to) { UI.toast(t('import.kindleTo'), 'err'); return; }
      const book = S.state.detailId ? S.findBook(S.state.detailId) : S.books()[0];
      if (!book) { UI.toast(t('import.noBook'), 'err'); return; }
      const btn = $('#kdSend');
      btn.disabled = true; btn.innerHTML = `<span class="spinner"></span>`;
      UI.job(t('import.send') + '…', 40);
      const r = await window.folio.smtpSend(Object.assign({}, c, {
        from: c.user, to: c.to,
        subject: 'Folio · ' + book.title,
        text: t('import.sendHint'),
        bookId: book.id,
        bookTitle: book.title,
      }));
      UI.jobEnd();
      btn.disabled = false; btn.textContent = t('import.send');
      if (r.ok) {
        kdState(t('import.sendOk', { to: c.to }), 'ok');
        UI.toast(t('import.sendOk', { to: c.to }));
      } else {
        kdState(t('import.sendFail', { msg: r.error || '' }), 'err');
        UI.toast(t('import.sendFail', { msg: r.error || '' }), 'err');
      }
    });
  };

  window.IMP = IMP;
})();
