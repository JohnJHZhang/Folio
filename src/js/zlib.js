/* Folio — v1.4.0 Z-Library：域名探测 → 登录 → 检索 → 下载
 *
 * 设计说明：本机没有官方 `zlib` CLI，这里用等价的原生实现完成同样三步：
 *   1) 后台并发探测镜像域名（等价 `zlib doctor`），把可用域名按延迟排序后让用户选；
 *   2) 选定域名后填邮箱与密码登录（等价 `zlib login --domain <d>`）；
 *   3) 检索与下载（等价 `zlib tui`）——下载落到设置里的下载目录。
 */
(function () {
  'use strict';
  const { $, $$, esc, t } = U;
  const ZL = {
    domains: [],
    picked: '',
    cookie: '',
    token: '',
    user: '',
    books: [],
    busy: false,
  };

  function zlCfg() {
    const st = S.state.settings;
    if (!st.zlib || typeof st.zlib !== 'object') {
      st.zlib = { domain: '', email: '', domainCache: [], checkedAt: 0 };
    }
    return st.zlib;
  }

  function setState(msg, kind) {
    const n = $('#zlibState');
    if (!n) return;
    n.textContent = msg || '';
    n.style.color = kind === 'err' ? '#d93025' : (kind === 'ok' ? 'var(--accent)' : '');
  }

  function renderDomainChip() {
    const n = $('#zlibDomainChip');
    if (!n) return;
    if (!ZL.picked) {
      n.textContent = t('zlib.domain') + ' —';
      n.classList.remove('accent');
    } else {
      n.textContent = ZL.picked.replace(/^https?:\/\//, '');
      n.classList.add('accent');
    }
    // 同步「等效命令」里的示例域名，使命令与所选域名一致
    const cmd = $('#zlibCmd');
    if (cmd) {
      const d = ZL.picked || '<检测结果>';
      cmd.textContent = 'zlib doctor\nzlib login --domain ' + d + '\nzlib tui';
    }
  }

  /* ================= 域名探测（zlib doctor） ================= */
  async function doctor() {
    const btn = $('#zlibDoctor');
    if (ZL.busy) return;
    ZL.busy = true;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span><span>${esc(t('zlib.detecting'))}</span>`;
    setState(t('zlib.detecting'));
    const box = $('#zlibDomains');
    box.innerHTML = `<div class="bak-empty">${esc(t('zlib.detecting'))}</div>`;

    const r = await window.folio.zlibDoctor(zlCfg().domainCache || []);
    ZL.busy = false;
    btn.disabled = false;
    btn.textContent = t('zlib.doctor');

    if (!r.ok) {
      box.innerHTML = `<div class="bak-empty">${esc(r.error || '')}</div>`;
      setState(t('zlib.none'), 'err');
      return;
    }
    ZL.domains = r.data.alive || [];
    const cfg = zlCfg();
    cfg.domainCache = ZL.domains.map((x) => x.url);
    cfg.checkedAt = Date.now();
    S.saveSettings();

    if (!ZL.domains.length) {
      box.innerHTML = `<div class="bak-empty">${esc(t('zlib.none'))}</div>`;
      setState(t('zlib.none'), 'err');
      return;
    }
    setState(t('zlib.alive', { n: ZL.domains.length }), 'ok');

    // 保留上次选择；没有则取最快的一个
    if (!ZL.picked || !ZL.domains.some((d) => d.url === ZL.picked)) {
      ZL.picked = ZL.domains[0].url;
    }
    cfg.domain = ZL.picked;

    box.innerHTML = ZL.domains.map((d) => `
      <div class="zb-dom ${d.url === ZL.picked ? 'on' : ''}" data-url="${esc(d.url)}">
        <div class="dd">
          <div class="dn">${esc(d.url.replace(/^https?:\/\//, ''))}</div>
          <div class="dm">${esc(d.title ? d.title.slice(0, 40) : ('HTTP ' + d.status))}</div>
        </div>
        <div class="dt ${d.ms < 900 ? 'fast' : ''}">${d.ms} ms</div>
      </div>`).join('');

    $$('#zlibDomains .zb-dom').forEach((n) => {
      n.addEventListener('click', () => {
        ZL.picked = n.dataset.url;
        zlCfg().domain = ZL.picked;
        S.saveSettings();
        $$('#zlibDomains .zb-dom').forEach((x) => x.classList.toggle('on', x.dataset.url === ZL.picked));
        renderDomainChip();
        UI.toast(t('zlib.useDomain') + ' · ' + ZL.picked.replace(/^https?:\/\//, ''));
      });
    });
    renderDomainChip();
  }

  /* ================= 登录（zlib login） ================= */
  async function login() {
    if (!ZL.picked) { UI.toast(t('zlib.detectFirst'), 'err'); return; }
    const email = $('#zlibEmail').value.trim();
    const pass = $('#zlibPass').value;
    if (!email || !pass) { UI.toast(t('zlib.loginFirst'), 'err'); return; }

    const btn = $('#zlibLogin');
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span>`;
    setState(t('zlib.login') + '…');

    const r = await window.folio.zlibLogin(ZL.picked, email, pass);
    btn.disabled = false;
    btn.textContent = t('zlib.login');

    if (!r.ok) {
      setState(t('zlib.loginFail', { msg: r.error || '' }), 'err');
      UI.toast(t('zlib.loginFail', { msg: r.error || '' }), 'err');
      return;
    }
    ZL.cookie = r.data.cookie || '';
    ZL.token = r.data.token || '';
    ZL.user = r.data.name || email;
    const cfg = zlCfg();
    cfg.email = email;
    cfg.domain = ZL.picked;
    S.saveSettings();

    setState(t('zlib.loggedIn', { name: ZL.user }), 'ok');
    UI.toast(t('zlib.loggedIn', { name: ZL.user }));
    $('#zlibLogout').classList.remove('hide');
  }

  function logout() {
    ZL.cookie = '';
    ZL.token = '';
    ZL.user = '';
    $('#zlibPass').value = '';
    $('#zlibLogout').classList.add('hide');
    $('#zlibResults').innerHTML = '';
    setState('', '');
  }

  /* ================= 检索与下载（zlib tui） ================= */
  async function search() {
    const kw = $('#zlibKw').value.trim();
    if (!kw) return;
    if (!ZL.picked) { UI.toast(t('zlib.detectFirst'), 'err'); return; }
    if (!ZL.cookie) { UI.toast(t('zlib.loginFirst'), 'err'); return; }

    const box = $('#zlibResults');
    box.innerHTML = `<div style="display:flex;align-items:center;gap:9px;padding:10px 0;color:var(--text-3);font-size:12px">
      <span class="spinner"></span>${esc(t('zlib.searching'))}</div>`;

    const r = await window.folio.zlibSearch(ZL.picked, kw, {
      cookie: ZL.cookie, limit: 20, page: 1,
    });
    if (!r.ok) {
      box.innerHTML = `<div style="padding:14px 0;color:var(--text-3);font-size:12px">${esc(r.error || '')}</div>`;
      return;
    }
    ZL.books = r.data || [];
    if (!ZL.books.length) {
      box.innerHTML = `<div style="padding:14px 0;color:var(--text-3);font-size:12px">${esc(t('zlib.noResult'))}</div>`;
      return;
    }
    box.innerHTML = ZL.books.map((b, i) => `
      <div class="result-item" data-zi="${i}">
        <div class="ri-cover">${b.cover
          ? `<img src="${esc(b.cover)}" loading="lazy" onerror="this.remove()">`
          : U.genCoverHTML({ title: b.title, format: b.format })}</div>
        <div class="ri-main">
          <div class="ri-t">${U.highlight(b.title, kw)}</div>
          <div class="ri-m">
            ${b.author ? `<span>${esc(b.author)}</span>` : ''}
            ${b.year ? `<span>${esc(String(b.year))}</span>` : ''}
            ${b.format ? `<span>${esc(b.format)}</span>` : ''}
            ${b.size ? `<span>${esc(b.size)}</span>` : ''}
          </div>
          <div class="ri-n">${esc(b.publisher || 'Z-Library')}</div>
        </div>
        <button class="btn sm" data-zdl="${i}">${esc(t('zlib.download'))}</button>
      </div>`).join('');

    $$('#zlibResults [data-zdl]').forEach((n) => n.addEventListener('click', async (e) => {
      e.stopPropagation();
      await downloadBook(Number(n.dataset.zdl), n);
    }));
  }

  async function downloadBook(i, btn) {
    const book = ZL.books[i];
    if (!book) return;
    const old = btn.textContent;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span>`;
    UI.job(t('zlib.downloading'), 35);
    const r = await window.folio.zlibDownload({
      domain: ZL.picked,
      book,
      cookie: ZL.cookie,
      dir: (S.state.settings.download && S.state.settings.download.dir) || '',
    });
    UI.jobEnd();
    btn.disabled = false;
    btn.textContent = old;
    if (r.ok) {
      UI.toast(t('zlib.downloadOk', { name: r.data.filename }));
      // 下载后的文件可再手动导入书库；这里只保证落盘成功
    } else {
      UI.toast(t('msg.err', { msg: r.error }), 'err');
    }
  }

  /* ================= 初始化 ================= */
  ZL.init = function () {
    if (!$('#srcPanelZlib')) return;
    const cfg = zlCfg();
    $('#zlibEmail').value = cfg.email || '';
    ZL.picked = cfg.domain || '';
    renderDomainChip();

    $('#zlibDoctor').addEventListener('click', doctor);
    $('#zlibLogin').addEventListener('click', login);
    $('#zlibLogout').addEventListener('click', logout);
    $('#zlibSearchBtn').addEventListener('click', search);
    $('#zlibKw').addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });

    // 有缓存域名时先渲染出来，避免每次打开都重新探测
    if (Array.isArray(cfg.domainCache) && cfg.domainCache.length) {
      ZL.domains = cfg.domainCache.map((u) => ({ url: u, ms: 0, status: 0, title: '' }));
      const box = $('#zlibDomains');
      box.innerHTML = ZL.domains.map((d) => `
        <div class="zb-dom ${d.url === ZL.picked ? 'on' : ''}" data-url="${esc(d.url)}">
          <div class="dd"><div class="dn">${esc(d.url.replace(/^https?:\/\//, ''))}</div>
            <div class="dm">${esc(t('zlib.domain'))}</div></div>
          <div class="dt">—</div>
        </div>`).join('');
      $$('#zlibDomains .zb-dom').forEach((n) => {
        n.addEventListener('click', () => {
          ZL.picked = n.dataset.url;
          zlCfg().domain = ZL.picked;
          S.saveSettings();
          $$('#zlibDomains .zb-dom').forEach((x) => x.classList.toggle('on', x.dataset.url === ZL.picked));
          renderDomainChip();
        });
      });
    } else {
      $('#zlibDomains').innerHTML =
        `<div class="bak-empty">${esc(t('zlib.doctor'))} · ${esc(t('zlib.desc'))}</div>`;
    }
  };

  window.ZL = ZL;
})();
