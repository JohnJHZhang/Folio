'use strict';
/**
 * 书源引擎：JSON 规则书源的 搜索 → 详情 → 目录 → 正文 全链路。
 *
 * 与 1.6.0 的差别（本轮重写的核心）：
 *  1. 抽取规则不再写死 CSS —— 全部交给 lib/extract.js，可混用 CSS / XPath / 正则 / JSONPath；
 *  2. 搜索请求支持 GET / POST、自定义 headers、body 模板、指定 charset；
 *  3. 新增 searchMany()：多源并发池 + 去重聚合 + 匹配度排序 + 换源候选；
 *  4. 新增 probeMany()：批量校验书源，供「书源管理」清理失效条目；
 *  5. 新增 fetchChapterByLink()：详情页换源时按 sourceName 复用对应源的正文规则。
 *
 * 规则形如（`ruleSearch` / `ruleBookInfo` / `ruleToc` / `ruleContent` 是阅读类 App 的通用写法）：
 * {
 *   "name": "示例书源", "url": "https://example.com",
 *   "search": { "url": "/search?q={{key}}&page={{page}}", "method": "GET",
 *               "charset": "gbk", "headers": { "Referer": "..." },
 *               "list": ".result-item", "name": ".title@text", "author": ".author@text",
 *               "cover": "img@src", "intro": ".intro@text", "link": "a@href" },
 *   "detail": { "name": "h1@text", "author": ".author@text", "cover": "#cover@src",
 *               "intro": "#intro@text", "status": ".status@text" },
 *   "toc":    { "list": ".chapter-list a", "name": "@text", "link": "@href" },
 *   "chapter":{ "content": "#content@html" }
 * }
 */
const { textOf } = require('./html');
const X = require('./extract');

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/126.0 Safari/537.36';

/** 并发线程数硬上限：再高容易被站点判定为爬虫 */
const MAX_CONCURRENCY = 12;

let net = null;
function setNetFetcher(fn) { net = fn; }

/* ============================== 请求层 ============================== */

async function fetchText(url, opts = {}) {
  if (!net) throw new Error('网络模块未初始化');
  const res = await net(url, {
    method: opts.method || 'GET',
    headers: Object.assign({ 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' }, opts.headers),
    body: opts.body,
    timeout: opts.timeout || 20000,
    // 书源显式声明的编码优先于 content-type 里的 charset——
    // 不少老站点 content-type 写 utf-8，页面实际是 gbk
    charset: opts.charset,
  });
  if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
  return res.body;
}

function joinUrl(base, p) {
  try { return new URL(p, base).toString(); } catch (_) { return p; }
}

/** 模板占位替换。值走 encodeURIComponent，`{{raw:key}}` 保留原值 */
function fillTpl(tpl, vars) {
  return String(tpl || '').replace(/\{\{\s*(raw:)?(\w+)\s*\}\}/g, (_, raw, k) => {
    const v = vars[k] == null ? '' : String(vars[k]);
    return raw ? v : encodeURIComponent(v);
  });
}

/**
 * 按书源声明发起一次请求，返回正文。
 * GET 走 URL 模板，POST 走 body 模板（contentType 缺省表单）。
 */
async function request(source, rule, vars, fallbackUrl) {
  const tpl = rule.url || fallbackUrl;
  if (!tpl) throw new Error('该书源未配置请求地址');
  const method = String(rule.method || 'GET').toUpperCase();
  const target = joinUrl(source.url, fillTpl(tpl, vars));
  const opts = {
    method,
    headers: Object.assign({}, rule.headers || {}),
    timeout: rule.timeout || 20000,
  };
  if (method === 'POST') {
    const ct = rule.contentType || 'application/x-www-form-urlencoded';
    opts.headers['Content-Type'] = ct;
    // 只有声明了 body 模板才发 body；否则 POST 一个空体（详情/目录页偶见这种写法）
    opts.body = rule.body ? fillTpl(rule.body, vars) : '';
  }
  if (rule.charset) opts.charset = rule.charset;
  else if (source.charset) opts.charset = source.charset;   // 书源级 charset 兜底
  if (rule.cookie) opts.headers.Cookie = rule.cookie;
  return fetchText(target, opts);
}

/* ============================== 书源规范化 ============================== */

/** 规则段合并：`ruleSearch` → `search`，并把 bookList/chapterList 等别名归一到 list */
function pickRule(raw, ...keys) {
  for (const k of keys) {
    if (raw && raw[k] && typeof raw[k] === 'object') return raw[k];
  }
  return {};
}

function aliases(rule, map) {
  const out = Object.assign({}, rule);
  for (const [from, to] of Object.entries(map)) {
    if (out[to] == null && out[from] != null) out[to] = out[from];
  }
  return out;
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
    .map((s) => {
      const search = aliases(pickRule(s, 'search', 'ruleSearch'), {
        bookList: 'list', bookName: 'name', bookUrl: 'link',
        coverUrl: 'cover', bookIntro: 'intro',
        searchUrl: 'url', searchMethod: 'method',
      });
      const detail = aliases(pickRule(s, 'detail', 'ruleBookInfo'), {
        bookName: 'name', bookUrl: 'link', coverUrl: 'cover', bookIntro: 'intro',
      });
      const toc = aliases(pickRule(s, 'toc', 'ruleToc'), {
        chapterList: 'list', chapterName: 'name', chapterUrl: 'link',
      });
      const chapter = aliases(pickRule(s, 'chapter', 'ruleContent'), {
        content: 'content',
      });
      return {
        name: s.name || s.bookSourceName || '未命名书源',
        url: s.url || s.bookSourceUrl,
        enabled: s.enabled !== false,
        group: s.group || s.bookSourceGroup || '',
        comment: s.comment || s.bookSourceComment || '',
        charset: s.charset || s.bookSourceCharset || '',
        search, detail, toc, chapter,
        login: s.login || {},
      };
    });
}

/* ============================== 搜索 ============================== */

/** 相对链接补全（CSS/XPath 引擎内部会补，JSONPath 与正则引擎不会，这里统一兜一道） */
function abs(v, base) {
  if (!v || !base) return v || '';
  if (/^(https?:|data:|mailto:)/i.test(v)) return v;
  try { return new URL(v, base).toString(); } catch (_) { return v; }
}

/** 归一化一条搜索结果 */
function makeItem(source, node, baseUrl, kw, mode) {
  const rule = source.search || {};
  const name = X.pick(node, rule.name || 'a@text', baseUrl).trim();
  if (!name) return null;
  const link = abs(X.pick(node, rule.link || 'a@href', baseUrl), baseUrl);
  const item = {
    name,
    author: X.pick(node, rule.author || '', baseUrl).trim(),
    cover: abs(X.pick(node, rule.cover || 'img@src', baseUrl), baseUrl),
    intro: X.pick(node, rule.intro || '', baseUrl).trim(),
    lastChapter: X.pick(node, rule.lastChapter || '', baseUrl).trim(),
    status: X.pick(node, rule.status || '', baseUrl).trim(),
    link: link || baseUrl,
    sourceName: source.name,
    sourceUrl: source.url,
  };
  X.scoreItem(item, kw, mode);
  return item;
}

/**
 * 单源搜索。
 * @param {object} source 规范化后的书源
 * @param {string} keyword
 * @param {number} page
 * @param {{mode?:'exact'|'fuzzy'}} opts
 * @returns {Promise<Array>} 每条含 matchScore / exact
 */
async function searchSource(source, keyword, page = 1, opts = {}) {
  const rule = source.search || {};
  if (!rule.url) throw new Error('该书源未配置搜索规则');
  const mode = opts.mode === 'exact' ? 'exact' : 'fuzzy';
  const vars = { key: keyword, keyword, page: page || 1 };

  const body = await request(source, rule, vars);
  const listRule = rule.list || '';
  if (!listRule) throw new Error('该书源未配置列表规则');

  const { nodes, json } = X.nodesOf(body, listRule);
  const out = [];

  if (json) {
    // JSON 接口：列表项是对象，字段规则按 JSONPath/正则抽取
    for (const obj of json) {
      const txt = typeof obj === 'object' ? JSON.stringify(obj) : String(obj);
      const item = makeItem(source, txt, source.url, keyword, mode);
      if (item) out.push(item);
    }
  } else {
    for (const node of nodes) {
      const item = makeItem(source, node, source.url, keyword, mode);
      if (item) out.push(item);
    }
  }
  return out;
}

/**
 * 多源并发搜索：线程池 → 聚合去重 → 匹配度排序。
 * @param {Array} sources
 * @param {string} keyword
 * @param {{mode?:string, concurrency?:number, page?:number, onProgress?:Function}} opts
 * @returns {Promise<{items:Array, failed:Array, total:number, thread:number}>}
 */
async function searchMany(sources, keyword, opts = {}) {
  const list = (sources || []).filter((s) => s && s.enabled !== false);
  const thread = Math.max(1, Math.min(MAX_CONCURRENCY, Number(opts.concurrency) || 6));
  const mode = opts.mode === 'exact' ? 'exact' : 'fuzzy';
  const page = opts.page || 1;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;

  const queue = list.map((s, i) => ({ s, i }));
  const items = [];
  const failed = [];
  let done = 0;

  async function worker() {
    while (queue.length) {
      const { s, i } = queue.shift();
      try {
        const part = await searchSource(s, keyword, page, { mode });
        items.push(...part);
      } catch (e) {
        failed.push({ sourceName: s.name, sourceUrl: s.url, reason: e.message || String(e) });
      }
      done += 1;
      if (onProgress) {
        try { onProgress({ done, total: list.length, sourceName: s.name, index: i }); } catch (_) { /* 忽略回调异常 */ }
      }
    }
  }

  const workers = [];
  for (let k = 0; k < Math.min(thread, Math.max(1, list.length)); k += 1) workers.push(worker());
  await Promise.all(workers);

  const ranked = X.rank(items.slice(), keyword, mode);
  const merged = X.aggregate(ranked);
  return { items: merged, failed, total: items.length, thread };
}

/* ============================== 详情 / 目录 / 正文 ============================== */

async function fetchDetail(source, bookUrl) {
  const rule = source.detail || {};
  const body = await request(source, rule, {}, bookUrl);
  const base = bookUrl;
  return {
    name: X.pick(body, rule.name || 'h1@text', base).trim(),
    author: X.pick(body, rule.author || '', base).trim(),
    cover: X.pick(body, rule.cover || 'img@src', base),
    intro: X.pick(body, rule.intro || '', base).trim(),
    status: X.pick(body, rule.status || '', base).trim(),
    wordCount: X.pick(body, rule.wordCount || '', base).trim(),
    updateTime: X.pick(body, rule.updateTime || '', base).trim(),
  };
}

async function fetchToc(source, bookUrl) {
  const rule = source.toc || {};
  const listRule = rule.list || '';
  if (!listRule) throw new Error('该书源未配置目录规则');
  const body = await request(source, rule, {}, bookUrl);
  const { nodes, json } = X.nodesOf(body, listRule);
  const chapters = [];

  const push = (title, url) => {
    const t = String(title || '').trim();
    const u = String(url || '').trim();
    if (!t || !u) return;
    chapters.push({ title: t, url: u });
  };

  if (json) {
    for (const obj of json) {
      const txt = typeof obj === 'object' ? JSON.stringify(obj) : String(obj);
      push(X.pick(txt, rule.name || 'a@text', bookUrl), X.pick(txt, rule.link || 'a@href', bookUrl));
    }
  } else {
    for (const n of nodes) {
      push(X.pick(n, rule.name || '@text', bookUrl), X.pick(n, rule.link || 'a@href', bookUrl));
    }
  }
  return chapters;
}

/** 正文 HTML → 纯文本（保留段落换行） */
function htmlToText(html) {
  return String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 默认正文规则兜底：书源没写 content 时猜常见的容器 */
const CONTENT_FALLBACKS = ['#content@html', '.content@html', '#chaptercontent@html',
  '.read-content@html', 'article@html', '#booktext@html'];

async function fetchChapter(source, chapterUrl, opts = {}) {
  const rule = source.chapter || {};
  const body = await request(source, rule, {}, chapterUrl);

  const rules = X.splitAlternatives(rule.content || '');
  for (const r of CONTENT_FALLBACKS) rules.push(r);

  let raw = '';
  for (const r of rules) {
    const v = X.pick(body, r, chapterUrl);
    if (!v) continue;
    const plain = htmlToText(v);
    // 太短的多半是抽到了导航/版权行，留着但继续找更长的
    if (plain.length > 40 || !raw) raw = v;
    if (plain.length > 40) break;
  }

  const content = htmlToText(raw);
  const title = X.pick(body, rule.title || 'h1@text', chapterUrl).trim();
  return { title: title || opts.title || '', content };
}

/**
 * 换源取正文：拿到的是「另一条 sourceName 的结果」，按名字找回对应书源再抓。
 * @param {Array} sources 已导入书源
 * @param {{sourceName:string, link:string}} target
 */
async function fetchChapterByLink(sources, target, opts = {}) {
  const name = target && target.sourceName;
  const src = (sources || []).find((s) => s && s.name === name);
  if (!src) throw new Error(`未找到书源「${name || '?'}」，可能已被删除`);
  return fetchChapter(src, target.link, opts);
}

/* ============================== 校验 ============================== */

/** 探测单源：用书名前 4 字当关键词，命中即视为可用 */
async function probeSource(source, opts = {}) {
  if (!source.search || !source.search.url) {
    return { ok: false, reason: '缺少搜索规则', sourceName: source.name };
  }
  const kw = opts.keyword || (source.name || '').slice(0, 4) || '小说';
  try {
    const list = await searchSource(source, kw, 1, { mode: 'fuzzy' });
    return {
      ok: list.length > 0,
      sourceName: source.name,
      sourceUrl: source.url,
      count: list.length,
      keyword: kw,
      sample: list.slice(0, 3).map((x) => ({ name: x.name, author: x.author, link: x.link })),
      reason: list.length ? '' : `搜索「${kw}」无结果，规则可能已失效`,
    };
  } catch (e) {
    return { ok: false, sourceName: source.name, sourceUrl: source.url, keyword: kw, reason: e.message };
  }
}

/**
 * 批量校验：并发池跑 probeSource，返回每源结论。
 * 用于「书源管理」里清理失效条目。
 * @returns {Promise<Array<{ok, sourceName, reason?, count?}>>}
 */
async function probeMany(sources, opts = {}) {
  const list = (sources || []).filter(Boolean);
  const thread = Math.max(1, Math.min(MAX_CONCURRENCY, Number(opts.concurrency) || 4));
  const queue = list.slice();
  const out = [];
  let done = 0;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;

  async function worker() {
    while (queue.length) {
      const s = queue.shift();
      const r = await probeSource(s, opts);
      out.push(r);
      done += 1;
      if (onProgress) {
        try { onProgress({ done, total: list.length, sourceName: s.name }); } catch (_) { /* 忽略 */ }
      }
    }
  }
  const workers = [];
  for (let k = 0; k < Math.min(thread, Math.max(1, list.length)); k += 1) workers.push(worker());
  await Promise.all(workers);
  return out;
}

/* ============================== 登录验证 ============================== */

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

  let token = cred.token || '';
  if (cred.mode === 'account' && source.login && source.login.url) {
    const rule = source.login;
    try {
      const res = await net(joinUrl(source.url, rule.url), {
        method: rule.method || 'POST',
        headers: Object.assign({
          'User-Agent': UA,
          'Content-Type': rule.contentType || 'application/x-www-form-urlencoded',
        }, headers),
        body: fillTpl(rule.body || '', {
          username: cred.username || '',
          password: cred.password || '',
        }),
        timeout: 20000,
      });
      if (res.status >= 400) return { ok: false, reason: `登录接口返回 HTTP ${res.status}` };
      const setCookie = res.headers && (res.headers['set-cookie'] || res.headers['Set-Cookie']);
      if (setCookie) {
        headers.Cookie = Array.isArray(setCookie)
          ? setCookie.map((c) => c.split(';')[0]).join('; ')
          : String(setCookie).split(';')[0];
      }
      if (rule.tokenPath) {
        try {
          const j = JSON.parse(res.body);
          token = String(rule.tokenPath.split('.').reduce((o, k) => (o == null ? o : o[k]), j) || '');
        } catch (_) { /* 非 JSON 响应，忽略 */ }
      }
    } catch (e) {
      return { ok: false, reason: '登录请求失败：' + e.message };
    }
  }

  try {
    const html = await fetchText(home, { headers });
    const hasLoginHint = /(登录|登陆|sign\s*in|log\s*in)/i.test(html);
    const hasUserHint = /(退出|logout|我的书架|个人中心|账户|账号)/i.test(html);
    return {
      ok: true,
      loggedIn: hasUserHint && !(hasLoginHint && !hasUserHint),
      cookie: headers.Cookie || '',
      token,
      reason: hasUserHint ? '' : '首页未检测到登录态标识，可能仍需手动确认',
    };
  } catch (e) {
    return { ok: false, reason: '无法访问书源首页：' + e.message };
  }
}

module.exports = {
  setNetFetcher, fetchText, request, joinUrl, fillTpl,
  normalizeSource,
  searchSource, searchMany,
  fetchDetail, fetchToc, fetchChapter, fetchChapterByLink,
  probeSource, probeMany,
  verifyLogin, htmlToText,
  MAX_CONCURRENCY,
};
