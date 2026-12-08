'use strict';
/**
 * Z-Library 客户端：域名探测 → 登录 → 搜索 → 下载。
 *
 * 说明：本机未安装官方 `zlib` CLI，因此这里用等价的原生实现完成同一件事：
 *  1) `doctor` 等价 → 并发探测常用镜像域名，按响应延迟排序，只保留可用的；
 *  2) `login` 等价 → 用邮箱 + 密码调用镜像站登录接口，成功后保存 token/cookie；
 *  3) `tui`   等价 → 在书源界面提供搜索与下载入口。
 * 全部请求走 Electron net.fetch + 统一 UA，失败时把真实错误抛给界面。
 */
const { net } = require('electron');

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/126.0 Safari/537.36';

/** 已知镜像候选（顺序即优先级，探测后按可用性与延迟重排） */
const DOMAIN_CANDIDATES = [
  'https://z-lib.gd',
  'https://z-lib.fm',
  'https://z-lib.io',
  'https://z-lib.id',
  'https://z-library.sk',
  'https://zh.z-lib.gd',
  'https://zh.z-lib.fm',
  'https://zh.z-lib.io',
  'https://1lib.sk',
  'https://singlelogin.rs',
  'https://singlelogin.se',
  'https://z-lib.gl',
  'https://z-lib.click',
  'https://zlibrary.to',
  'https://zbook.lol',
  'https://booksc.org',
  'https://libgen.is',
];

const TIMEOUT = 9000;

async function probeOne(domain) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  try {
    const res = await net.fetch(domain, {
      method: 'GET',
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
      signal: controller.signal,
      redirect: 'follow',
    });
    const ms = Date.now() - started;
    // 只要不是 TLS/DNS 级失败就算可达；403/503 多为 Cloudflare 挑战，仍视为「域名在线」
    const ok = res.status < 500 || res.status === 503;
    let title = '';
    let finalUrl = res.url || domain;
    if (res.status < 400) {
      const html = await res.text().catch(() => '');
      const m = /<title[^>]*>([\s\S]{0,120}?)<\/title>/i.exec(html);
      title = m ? m[1].replace(/\s+/g, ' ').trim() : '';
    }
    return {
      domain, url: domain, ms, status: res.status, ok,
      title, finalUrl,
      zlib: /z-?library|z-lib|1lib/i.test(title + ' ' + finalUrl),
    };
  } catch (e) {
    return {
      domain, url: domain, ms: Date.now() - started, status: 0, ok: false,
      error: e.name === 'AbortError' ? '超时' : (e.message || String(e)),
      zlib: false,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** 等价于 `zlib doctor`：并发探测所有候选域名，返回可用列表（按延迟升序） */
async function doctor(extra) {
  const list = [...new Set([...(extra || []), ...DOMAIN_CANDIDATES].map((d) => String(d).trim()).filter(Boolean))];
  const results = await Promise.all(list.map(probeOne));
  const alive = results.filter((r) => r.ok).sort((a, b) => a.ms - b.ms);
  const dead = results.filter((r) => !r.ok);
  return { alive, dead, checkedAt: Date.now(), total: results.length };
}

/** 归一化域名输入：允许用户只填 z-lib.gd */
function normalizeDomain(domain) {
  let d = String(domain || '').trim().replace(/\/+$/, '');
  if (!d) return '';
  if (!/^https?:\/\//i.test(d)) d = 'https://' + d;
  return d;
}

async function api(domain, pathname, opts = {}) {
  const base = normalizeDomain(domain);
  if (!base) throw new Error('请先选择可用域名');
  const url = base + pathname;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeout || 25000);
  try {
    const headers = Object.assign({
      'User-Agent': UA,
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      Referer: base + '/',
    }, opts.headers || {});
    if (opts.cookie) headers.Cookie = opts.cookie;
    const res = await net.fetch(url, {
      method: opts.method || 'GET',
      headers,
      body: opts.body,
      signal: controller.signal,
      redirect: 'follow',
    });
    const setCookie = typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers.get('set-cookie')].filter(Boolean);
    const text = await res.text().catch(() => '');
    let json = null;
    try { json = JSON.parse(text); } catch (_) {}
    return { status: res.status, text, json, setCookie, url: res.url || url };
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? '请求超时' : (e.message || String(e)));
  } finally {
    clearTimeout(timer);
  }
}

function cookieOf(arr) {
  const kv = {};
  for (const line of arr || []) {
    const head = String(line).split(';')[0];
    const i = head.indexOf('=');
    if (i > 0) kv[head.slice(0, i).trim()] = head.slice(i + 1).trim();
  }
  return Object.keys(kv).map((k) => k + '=' + kv[k]).join('; ');
}

/**
 * 等价于 `zlib login --domain <d>`：
 * 尝试镜像站的登录端点，成功后返回 { cookie, user, token }
 */
async function login(domain, email, password) {
  const base = normalizeDomain(domain);
  if (!base) throw new Error('请先选择可用域名');
  if (!email || !password) throw new Error('请填写邮箱与密码');

  // 先取一次首页，拿到 remix_userid / remix_userkey 之类的初始 cookie
  let seedCookie = '';
  try {
    const seed = await api(base, '/', { timeout: 12000 });
    seedCookie = cookieOf(seed.setCookie);
  } catch (_) {}

  const body = new URLSearchParams({ email: String(email), password: String(password) }).toString();
  const endpoints = ['/eapi/login', '/api/login', '/rpc.php?action=login'];
  let lastErr = null;

  for (const ep of endpoints) {
    try {
      const r = await api(base, ep, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body, cookie: seedCookie,
      });
      if (r.status === 404) { lastErr = new Error('登录接口不存在'); continue; }
      const j = r.json || {};
      const okFlag = j.success === 1 || j.success === true || j.logged === true ||
        (j.user && (j.user.id || j.user.email)) || j.token;
      if (!okFlag) {
        const msg = j.message || j.error || (r.status === 401 ? '邮箱或密码错误' : '');
        lastErr = new Error(msg || ('登录失败（HTTP ' + r.status + '）'));
        continue;
      }
      const u = j.user || {};
      const cookie = cookieOf(r.setCookie) || seedCookie;
      return {
        ok: true, cookie,
        token: j.token || u.token || u.remix_userkey || '',
        userId: u.id || u.remix_userid || '',
        userKey: u.remix_userkey || u.userkey || '',
        email: u.email || String(email),
        name: u.name || u.username || String(email).split('@')[0],
        via: ep,
      };
    } catch (e) { lastErr = e; }
  }
  throw new Error('登录失败：' + (lastErr ? lastErr.message : '未知错误') +
    '。若域名被 Cloudflare 拦截，请更换域名后重试。');
}

/** 搜索书籍（等价于 tui 里的搜索） */
async function search(domain, keyword, opts = {}) {
  const base = normalizeDomain(domain);
  if (!base) throw new Error('请先选择可用域名');
  const kw = String(keyword || '').trim();
  if (!kw) throw new Error('请输入书名或作者');

  const qs = new URLSearchParams({
    message: kw,
    limit: String(opts.limit || 20),
    page: String(opts.page || 1),
  }).toString();

  const endpoints = ['/eapi/book/search?' + qs, '/api/book/search?' + qs, '/search?' + qs];
  let lastErr = null;
  for (const ep of endpoints) {
    try {
      const r = await api(base, ep, { cookie: opts.cookie, timeout: 25000 });
      if (r.status === 404) { lastErr = new Error('搜索接口不存在'); continue; }
      const j = r.json;
      if (!j) {
        // 返回 HTML：多为 Cloudflare 挑战页
        lastErr = new Error(r.status === 503 || /challenge|cloudflare/i.test(r.text)
          ? '域名被 Cloudflare 验证拦截，请更换域名'
          : '搜索接口返回了网页而非数据（HTTP ' + r.status + '）');
        continue;
      }
      const raw = j.books || j.results || (j.data && (j.data.books || j.data.results)) || [];
      if (!Array.isArray(raw)) { lastErr = new Error('搜索响应结构异常'); continue; }
      return raw.map((b) => ({
        id: String(b.id || b.bookId || ''),
        title: b.title || b.name || '未命名',
        author: b.author || b.authors || '',
        year: String(b.year || '').match(/\d{4}/) ? Number(String(b.year).match(/\d{4}/)[0]) : 0,
        language: b.language || b.lang || '',
        format: String(b.extension || b.format || '').toUpperCase(),
        size: b.filesizeString || b.size || '',
        cover: b.cover || b.image || '',
        intro: b.description || b.intro || '',
        publisher: b.publisher || '',
        isbn: b.isbn || '',
        hash: b.hash || '',
        downloadUrl: b.download || b.downloadUrl ||
          (b.hash ? base + '/dl/' + b.hash : ''),
        detailUrl: b.url || (b.id ? base + '/book/' + b.id : ''),
        zlib: true,
      }));
    } catch (e) { lastErr = e; }
  }
  throw new Error('搜索失败：' + (lastErr ? lastErr.message : '未知错误'));
}

/** 取书籍详情（补充简介与可下载格式） */
async function detail(domain, book) {
  const base = normalizeDomain(domain);
  const url = book && book.detailUrl;
  if (!base || !url) return book || {};
  try {
    const r = await api(base, url.replace(base, ''), { timeout: 20000 });
    const j = r.json;
    if (j && (j.book || j.data)) {
      const b = j.book || j.data;
      return Object.assign({}, book, {
        intro: b.description || book.intro || '',
        publisher: b.publisher || book.publisher || '',
        year: Number(String(b.year || book.year || '').match(/\d{4}/) || 0) || book.year || 0,
        language: b.language || book.language || '',
        pages: b.pages || '',
        isbn: b.isbn || book.isbn || '',
        formats: (b.availableFormats || b.formats || []).map((f) =>
          typeof f === 'string' ? f.toUpperCase() : String(f.extension || f.format || '').toUpperCase()),
      });
    }
  } catch (_) {}
  return book;
}

/** 下载一本书的字节（先试 downloadUrl，失败回落到 hash 下载端点） */
async function download(domain, book, opts = {}) {
  const base = normalizeDomain(domain);
  if (!base) throw new Error('请先选择可用域名');
  const candidates = [];
  if (book && book.downloadUrl) candidates.push(book.downloadUrl);
  if (book && book.hash) candidates.push(base + '/dl/' + book.hash);
  if (!candidates.length) throw new Error('该条目没有可用下载地址');

  let lastErr = null;
  for (const u of candidates) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), opts.timeout || 120000);
      const res = await net.fetch(u, {
        headers: Object.assign({ 'User-Agent': UA, Referer: base + '/' },
          opts.cookie ? { Cookie: opts.cookie } : {}),
        signal: controller.signal,
        redirect: 'follow',
      }).finally(() => clearTimeout(timer));
      if (res.status >= 400) { lastErr = new Error('HTTP ' + res.status); continue; }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 512) { lastErr = new Error('下载内容过小，可能被拦截'); continue; }
      const ct = res.headers.get('content-type') || '';
      if (/text\/html/i.test(ct) && buf.length < 200000) {
        lastErr = new Error('返回了网页而非文件（可能需要登录或该域名受限）');
        continue;
      }
      // 文件名优先取 Content-Disposition
      let filename = '';
      const cd = res.headers.get('content-disposition') || '';
      const m1 = /filename\*=UTF-8''([^;]+)/i.exec(cd) || /filename="?([^";]+)"?/i.exec(cd);
      if (m1) { try { filename = decodeURIComponent(m1[1]); } catch (_) { filename = m1[1]; } }
      return { buffer: buf, filename, contentType: ct, via: u };
    } catch (e) { lastErr = e; }
  }
  throw new Error('下载失败：' + (lastErr ? lastErr.message : '未知错误'));
}

module.exports = {
  DOMAIN_CANDIDATES, doctor, probeOne, login, search, detail, download,
  normalizeDomain, cookieOf,
};
