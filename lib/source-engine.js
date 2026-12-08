'use strict';
/**
 * 书源引擎：JSON 规则书源的搜索 → 详情 → 目录 → 正文 全链路。
 * 规则形如：
 * {
 *   "name": "示例书源", "url": "https://example.com",
 *   "search": { "url": "/search?q={{key}}&page={{page}}",
 *               "list": ".result-item", "name": ".title@text", "author": ".author@text",
 *               "cover": "img@src", "intro": ".intro@text", "link": "a@href" },
 *   "detail": { "name": "h1@text", "author": ".author@text", "cover": "#cover@src",
 *               "intro": "#intro@text", "status": ".status@text" },
 *   "toc":    { "list": ".chapter-list a", "name": "@text", "link": "@href" },
 *   "chapter":{ "content": "#content@html" }
 * }
 */
const { parse, select, extract, extractAll, textOf, htmlOf } = require('./html');

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/126.0 Safari/537.36';

let net = null;
function setNetFetcher(fn) { net = fn; }

async function fetchText(url, opts = {}) {
  if (!net) throw new Error('网络模块未初始化');
  const res = await net(url, {
    method: opts.method || 'GET',
    headers: Object.assign({ 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' }, opts.headers),
    body: opts.body,
    timeout: opts.timeout || 20000,
  });
  if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
  return res.body;
}

function joinUrl(base, p) {
  try { return new URL(p, base).toString(); } catch (_) { return p; }
}

function fillTpl(tpl, vars) {
  return String(tpl || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => encodeURIComponent(vars[k] ?? ''));
}

function normalizeSource(raw) {
  if (!raw) throw new Error('书源内容为空');
  let obj = raw;
  if (typeof raw === 'string') {
    const t = raw.trim();
    try {
      obj = JSON.parse(t);
    } catch (_) {
      throw new Error('书源文件不是合法 JSON');
    }
  }
  const list = Array.isArray(obj) ? obj : (obj.sources || obj.bookSources || obj.data || [obj]);
  return list.filter((s) => s && (s.name || s.bookSourceName) && (s.url || s.bookSourceUrl))
    .map((s) => ({
      name: s.name || s.bookSourceName || '未命名书源',
      url: s.url || s.bookSourceUrl,
      enabled: s.enabled !== false,
      group: s.group || s.bookSourceGroup || '',
      comment: s.comment || s.bookSourceComment || '',
      search: s.search || s.ruleSearch || {},
      detail: s.detail || s.ruleBookInfo || {},
      toc: s.toc || s.ruleToc || {},
      chapter: s.chapter || s.ruleContent || {},
    }));
}

async function searchSource(source, keyword, page = 1) {
  const rule = source.search || {};
  if (!rule.url) throw new Error('该书源未配置搜索规则');
  const target = joinUrl(source.url, fillTpl(rule.url, { key: keyword, page, keyword }));
  const html = await fetchText(target);
  const root = parse(html);

  const listSel = rule.list || rule.bookList;
  if (!listSel) throw new Error('该书源未配置列表规则');
  const items = select(root, listSel);

  const out = [];
  for (const item of items) {
    const name = extract(item, rule.name || rule.bookName || 'a@text', target);
    if (!name) continue;
    const link = extract(item, rule.link || rule.bookUrl || 'a@href', target);
    out.push({
      name,
      author: extract(item, rule.author || ''),
      cover: extract(item, rule.cover || rule.coverUrl || 'img@src', target),
      intro: extract(item, rule.intro || rule.bookIntro || ''),
      lastChapter: extract(item, rule.lastChapter || ''),
      status: extract(item, rule.status || ''),
      link: link || target,
      sourceName: source.name,
      sourceUrl: source.url,
    });
  }
  return out;
}

async function fetchDetail(source, bookUrl) {
  const html = await fetchText(bookUrl);
  const root = parse(html);
  const r = source.detail || {};
  return {
    name: extract(root, r.name || 'h1@text') || '',
    author: extract(root, r.author || ''),
    cover: extract(root, r.cover || 'img@src', bookUrl),
    intro: extract(root, r.intro || ''),
    status: extract(root, r.status || ''),
    wordCount: extract(root, r.wordCount || ''),
    updateTime: extract(root, r.updateTime || ''),
  };
}

async function fetchToc(source, bookUrl) {
  const html = await fetchText(bookUrl);
  const root = parse(html);
  const r = source.toc || {};
  const listSel = r.list || r.chapterList;
  if (!listSel) throw new Error('该书源未配置目录规则');
  const nodes = select(root, listSel);
  const chapters = [];
  for (const n of nodes) {
    const name = extract(n, r.name || '@text');
    const link = extract(n, r.link || 'a@href', bookUrl);
    if (!name || !link) continue;
    chapters.push({ title: name, url: link });
  }
  return chapters;
}

async function fetchChapter(source, chapterUrl) {
  const html = await fetchText(chapterUrl);
  const root = parse(html);
  const r = source.chapter || {};
  let content = '';
  for (const alt of String(r.content || '|#content@html|.content@html|article@html').split('|')) {
    const t = alt.trim();
    if (!t) continue;
    const v = extract(root, t);
    if (v && textOf({ children: [], tag: '#text', text: v }).length > 20) { content = v; break; }
    if (v) content = content || v;
  }
  const plain = String(content)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/(p|div|br)[^>]*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title: extract(root, r.title || 'h1@text'), content: plain || (content ? content.replace(/<[^>]+>/g, '') : '') };
}

/** 探测书源是否可用：搜索一个关键词，返回命中条数 */
async function probeSource(source) {
  if (!source.search || !source.search.url) return { ok: false, reason: '缺少搜索规则' };
  try {
    const list = await searchSource(source, source.name.slice(0, 4) || '小说', 1);
    return { ok: list.length > 0, count: list.length, sample: list.slice(0, 3) };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

/* ---------- 登录验证 ---------- */
/**
 * 验证书源登录态。
 * - cred.mode = 'cookie'：直接把 Cookie 头带上，探测首页是否可访问
 * - cred.mode = 'account'：按 source.login 规则 POST 账号密码，取回 Set-Cookie / token
 * 只读探测：不发任何写请求，仅访问书源首页与搜索页。
 */
async function verifyLogin(source, cred = {}) {
  const home = joinUrl(source.url, '/');
  const headers = {};
  if (cred.cookie) headers.Cookie = String(cred.cookie).trim();

  // 账号密码登录：需书源提供 login 规则
  let token = cred.token || '';
  if (cred.mode === 'account' && source.login && source.login.url) {
    const rule = source.login;
    const body = fillTpl(rule.body || '', {
      username: cred.username || '',
      password: cred.password || '',
    });
    try {
      const res = await net(joinUrl(source.url, rule.url), {
        method: rule.method || 'POST',
        headers: Object.assign({ 'User-Agent': UA, 'Content-Type': rule.contentType || 'application/x-www-form-urlencoded' }, headers),
        body,
        timeout: 20000,
      });
      if (res.status >= 400) return { ok: false, reason: `登录接口返回 HTTP ${res.status}` };
      const setCookie = res.headers && (res.headers['set-cookie'] || res.headers['Set-Cookie']);
      if (setCookie) headers.Cookie = Array.isArray(setCookie) ? setCookie.map((c) => c.split(';')[0]).join('; ') : String(setCookie).split(';')[0];
      // 规则里若声明了 token 提取位置，尝试从响应体提取
      if (rule.token && rule.tokenPath) {
        try {
          const j = JSON.parse(res.body);
          token = String(rule.tokenPath.split('.').reduce((o, k) => (o == null ? o : o[k]), j) || '');
        } catch (_) { /* 非 JSON 响应，忽略 */ }
      }
    } catch (e) {
      return { ok: false, reason: '登录请求失败：' + e.message };
    }
  }

  // 探测首页，确认会话有效
  try {
    const html = await fetchText(home, { headers });
    const hasLoginHint = /(登录|登陆|sign\s*in|log\s*in)/i.test(html);
    const hasUserHint = /(退出|logout|我的书架|个人中心|账户|账号)/i.test(html);
    const cookie = headers.Cookie || '';
    return {
      ok: true,
      loggedIn: hasUserHint && !(hasLoginHint && !hasUserHint),
      cookie,
      token,
      reason: hasUserHint ? '' : '首页未检测到登录态标识，可能仍需手动确认',
    };
  } catch (e) {
    return { ok: false, reason: '无法访问书源首页：' + e.message };
  }
}

module.exports = { setNetFetcher, fetchText, normalizeSource, searchSource, fetchDetail,
  fetchToc, fetchChapter, probeSource, verifyLogin, joinUrl };
