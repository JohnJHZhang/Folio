'use strict';
/* 临时验证脚本（不入包）：source-engine 的请求/抽取/并发/聚合全链路 ── 用假 net 层，不联网 */
const E = require('../lib/source-engine');

let pass = 0, fail = 0;
function eq(label, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  const ok = g === w;
  if (ok) pass += 1; else fail += 1;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}  got=${g}${ok ? '' : ' want=' + w}`);
}

/* ---- 假站点数据 ---- */
const HTML_A = `<html><body>
  <div class="result">
    <div class="item"><a href="/b/1"><h3>夜航西飞</h3></a><span class="au">柏瑞尔</span><img src="/c1.jpg"><p class="in">飞行手记</p></div>
    <div class="item"><a href="/b/2"><h3>夜航西飞 全文</h3></a><span class="au">柏瑞尔</span></div>
    <div class="item"><a href="/b/3"><h3>人类简史</h3></a><span class="au">赫拉利</span></div>
  </div></body></html>`;

const HTML_B = `<div class="res">
  <div class="r"><a href="https://b.test/book/9">夜航西飞</a><i>柏瑞尔·马卡姆</i></div>
</div>`;

const HTML_DETAIL = `<div class="top"><h1>夜航西飞</h1><span class="a">柏瑞尔</span>
  <img id="cov" src="/img/x.jpg"><em class="st">完结</em><b class="wc">12万字</b></div>
  <div id="intro">一本关于飞行的回忆录。</div>`;

const HTML_TOC = `<ul class="ch"><li><a href="/c/1">第 1 章</a></li><li><a href="/c/2">第 2 章</a></li></ul>`;

const HTML_CH = `<h1 class="ct">第 1 章</h1><div id="content"><p>第一段的正文内容，这里需要足够长才能通过长度门槛判断。</p>
  <p>&nbsp;第二段，也写长一点，避免被当成导航行过滤掉。</p><script>bad()</script></div>`;

/* v1.7.1：标准 Legado 书源用的夹具 —— 选择器是 Legado 简写（class.x@tag.li） */
const HTML_LEGADO = `<div class="result"><ul>
  <li><a href="/book/1"><h3>夜航西飞</h3></a><span class="auth">柏瑞尔</span>
      <img src="/c/1.jpg"><span class="intro">飞行手记</span></li>
  <li><a href="/book/2"><h3>人类简史</h3></a><span class="auth">赫拉利</span></li>
</ul></div>`;

const HTML_LEGADO_DETAIL = `<h1>夜航西飞</h1><span class="auth">柏瑞尔</span>
  <div id="intro">一本关于飞行的回忆录。</div>`;

const calls = [];
E.setNetFetcher(async (url, opts) => {
  calls.push({ url, opts });
  const u = String(url);
  if (u.includes('/search')) return { status: 200, body: HTML_A, headers: {} };
  if (u.includes('b.test/search')) return { status: 200, body: HTML_B, headers: {} };
  if (u.endsWith('/b/1')) return { status: 200, body: HTML_DETAIL, headers: {} };
  if (u.endsWith('/b/1/toc')) return { status: 200, body: HTML_TOC, headers: {} };
  if (u.endsWith('/c/1')) return { status: 200, body: HTML_CH, headers: {} };
  if (u.includes('/down.search')) return { status: 500, body: '', headers: {} };
  return { status: 404, body: '', headers: {} };
});

/* ---- 规范化 ---- */
const parsed = E.normalizeSource(JSON.stringify([
  {
    bookSourceName: '甲源', bookSourceUrl: 'https://a.test', charset: 'gbk',
    ruleSearch: {
      searchUrl: '/search?q={{key}}&p={{page}}', bookList: '.item',
      name: 'h3@text', author: '.au@text', cover: 'img@src', intro: '.in@text', bookUrl: 'a@href',
    },
    ruleBookInfo: {
      name: 'h1@text', author: '.a@text', cover: '#cov@src',
      intro: '#intro@text', status: '.st@text', wordCount: '.wc@text',
    },
    ruleToc: { chapterList: '.ch li', chapterName: 'a@text', chapterUrl: 'a@href' },
    ruleContent: { content: '#content@html' },
  },
  { name: '乙源', url: 'https://b.test', search: { url: '/search?k={{keyword}}', list: '.r', name: 'a@text', author: 'i@text', link: 'a@href' } },
  { name: '坏源', url: 'https://down.test', search: { url: '/down.search?q={{key}}', list: '.x', name: 'a@text' } },
]));
eq('normalize count', parsed.length, 3);
eq('normalize name alias', parsed[0].name, '甲源');
eq('normalize searchUrl->url', parsed[0].search.url, '/search?q={{key}}&p={{page}}');
eq('normalize bookList->list', parsed[0].search.list, '.item');
eq('normalize bookUrl->link', parsed[0].search.link, 'a@href');
eq('normalize chapterList->list', parsed[0].toc.list, '.ch li');
eq('normalize charset', parsed[0].charset, 'gbk');
eq('normalize plain format', parsed[1].search.list, '.r');

/* ---- 单源搜索 ---- */
(async () => {
  const a = parsed[0];
  const list = await E.searchSource(a, '夜航西飞', 1);
  eq('search count', list.length, 3);
  eq('search name', list[0].name, '夜航西飞');
  eq('search author', list[0].author, '柏瑞尔');
  eq('search cover absolute', list[0].cover, 'https://a.test/c1.jpg');
  eq('search link absolute', list[0].link, 'https://a.test/b/1');
  eq('search intro', list[0].intro, '飞行手记');
  eq('search matchScore set', typeof list[0].matchScore, 'number');
  eq('search exact flag', list[0].exact, true);

  // 请求细节：GET + 模板占位 + charset 透传
  const c0 = calls[0];
  eq('req url filled', c0.url, 'https://a.test/search?q=%E5%A4%9C%E8%88%AA%E8%A5%BF%E9%A3%9E&p=1');
  eq('req method GET', c0.opts.method, 'GET');
  eq('req charset passed', c0.opts.charset, 'gbk');
  eq('req UA present', /Chrome/.test(c0.opts.headers['User-Agent']), true);

  /* ---- POST 源 ---- */
  const postSrc = {
    name: '丙源', url: 'https://c.test', search: {
      url: '/api/search', method: 'POST', contentType: 'application/x-www-form-urlencoded',
      body: 'kw={{key}}&page={{page}}', list: '$.data.list[*]',
      name: '$.title', author: '$.author', link: '$.url',
    },
  };
  const before = calls.length;
  E.setNetFetcher(async (url, opts) => {
    calls.push({ url, opts });
    return {
      status: 200,
      body: JSON.stringify({ data: { list: [
        { title: '夜航西飞', author: '柏瑞尔', url: '/b/1' },
        { title: '无关书', author: '某人', url: '/b/9' },
      ] } }),
      headers: {},
    };
  });
  const postList = await E.searchSource(postSrc, '夜航西飞', 2);
  const pc = calls[before];
  eq('post method', pc.opts.method, 'POST');
  eq('post body filled', pc.opts.body, 'kw=%E5%A4%9C%E8%88%AA%E8%A5%BF%E9%A3%9E&page=2');
  eq('post contentType', pc.opts.headers['Content-Type'], 'application/x-www-form-urlencoded');
  eq('post json list count', postList.length, 2);
  eq('post json field name', postList[0].name, '夜航西飞');
  eq('post json link rel', postList[0].link, 'https://c.test/b/1');

  /* ---- 详情 / 目录 / 正文 ---- */
  E.setNetFetcher(async (url, opts) => {
    calls.push({ url, opts });
    const u = String(url);
    if (u.endsWith('/b/1/toc')) return { status: 200, body: HTML_TOC, headers: {} };
    if (u.endsWith('/c/1')) return { status: 200, body: HTML_CH, headers: {} };
    return { status: 200, body: HTML_DETAIL, headers: {} };
  });
  const d = await E.fetchDetail(a, 'https://a.test/b/1');
  eq('detail name', d.name, '夜航西飞');
  eq('detail cover absolute', d.cover, 'https://a.test/img/x.jpg');
  eq('detail intro', d.intro, '一本关于飞行的回忆录。');

  const toc = await E.fetchToc(a, 'https://a.test/b/1/toc');
  eq('toc count', toc.length, 2);
  eq('toc title', toc[0].title, '第 1 章');
  eq('toc url absolute', toc[0].url, 'https://a.test/c/1');

  const ch = await E.fetchChapter(a, 'https://a.test/c/1');
  eq('chapter title', ch.title, '第 1 章');
  eq('chapter strips script', /bad\(\)/.test(ch.content), false);
  eq('chapter keeps para break', ch.content.split('\n').filter(Boolean).length >= 2, true);
  eq('chapter no tags left', /<[a-z/]/i.test(ch.content), false);

  /* ---- 多源并发 + 聚合 + 排序 ---- */
  E.setNetFetcher(async () => ({ status: 200, body: HTML_A, headers: {} }));
  const many = await E.searchMany([parsed[0], parsed[1]], '夜航西飞', { concurrency: 2, mode: 'fuzzy' });
  eq('searchMany has items', many.items.length > 0, true);
  eq('searchMany thread echo', many.thread, 2);
  eq('searchMany merged same book', many.items[0].sourceCount >= 1, true);
  eq('searchMany top is exact', many.items[0].name, '夜航西飞');
  eq('searchMany failed empty', many.failed.length, 0);

  /* ---- 失败源进 failed 而不抛 ---- */
  E.setNetFetcher(async () => ({ status: 500, body: '', headers: {} }));
  const bad = await E.searchMany([parsed[2]], '夜航西飞', { concurrency: 1 });
  eq('failed source recorded', bad.failed.length, 1);
  eq('failed reason has HTTP', /HTTP 500/.test(bad.failed[0].reason), true);
  eq('failed source name', bad.failed[0].sourceName, '坏源');

  /* ---- 精准模式过滤 ---- */
  E.setNetFetcher(async () => ({ status: 200, body: HTML_A, headers: {} }));
  const exact = await E.searchMany([parsed[0]], '夜航西飞', { mode: 'exact' });
  eq('exact filters unrelated', exact.items.every((x) => x.name.includes('夜航西飞')), true);

  /* ---- 批量校验 ---- */
  E.setNetFetcher(async () => ({ status: 200, body: HTML_A, headers: {} }));
  const probes = await E.probeMany([parsed[0]], { concurrency: 2 });
  eq('probe ok', probes[0].ok, true);
  eq('probe count', probes[0].count, 3);

  E.setNetFetcher(async () => ({ status: 500, body: '', headers: {} }));
  const probes2 = await E.probeMany([parsed[2]], { concurrency: 1 });
  eq('probe fail flagged', probes2[0].ok, false);
  eq('probe fail reason', /HTTP 500/.test(probes2[0].reason), true);

  /* ---- 换源取正文 ---- */
  E.setNetFetcher(async () => ({ status: 200, body: HTML_CH, headers: {} }));
  const byLink = await E.fetchChapterByLink([parsed[0]], { sourceName: '甲源', link: 'https://a.test/c/1' });
  eq('change-source content', byLink.content.length > 20, true);
  let err = '';
  try { await E.fetchChapterByLink([parsed[0]], { sourceName: '不存在', link: 'x' }); } catch (e) { err = e.message; }
  eq('change-source missing throws', /未找到书源/.test(err), true);

  /* ---- 缺规则报错：文案要指向具体缺哪个字段，而不是笼统的「缺少搜索规则」 ---- */
  let e1 = '';
  try { await E.searchSource({ name: 'x', url: 'https://x.test', search: {} }, 'k'); } catch (e) { e1 = e.message; }
  eq('missing search url throws', /缺少搜索地址/.test(e1) && /searchUrl/.test(e1), true);

  let e1b = '';
  try { await E.searchSource({ name: 'y', url: 'https://y.test', search: { url: '/s?q={{key}}' } }, 'k'); }
  catch (e) { e1b = e.message; }
  eq('missing list rule throws', /未配置列表规则/.test(e1b), true);

  let e2 = '';
  try { await E.fetchToc({ name: 'x', url: 'https://x.test', toc: {} }, 'https://x.test/b'); } catch (e) { e2 = e.message; }
  eq('missing toc list throws', /未配置目录规则/.test(e2), true);

  /* ---- fillTpl / joinUrl ---- */
  eq('fillTpl encodes', E.fillTpl('q={{key}}', { key: '中文' }), 'q=%E4%B8%AD%E6%96%87');
  eq('fillTpl raw', E.fillTpl('q={{raw:key}}', { key: 'a b' }), 'q=a b');
  eq('fillTpl missing', E.fillTpl('q={{nope}}', {}), 'q=');
  eq('joinUrl relative', E.joinUrl('https://a.test/x/', 'y'), 'https://a.test/x/y');
  eq('joinUrl absolute', E.joinUrl('https://a.test/', 'https://b.test/z'), 'https://b.test/z');

  /* ================================================================
   * v1.7.1 回归：标准 Legado 书源（顶层 searchUrl + ruleSearch 字段规则）
   *
   * 这一组是上一版漏掉的场景。1.7.0 只读 search.url / ruleSearch.searchUrl，
   * 而真实书源把搜索地址放在书源对象顶层的 searchUrl 里，ruleSearch 只有
   * bookList/name/bookUrl 这些字段规则 —— 结果 search.url 恒为 undefined，
   * 每本书都报「该书源未配置搜索规则」。
   * ================================================================ */
  E.setNetFetcher(async (url, opts) => {
    calls.push({ url, opts });
    const u = String(url);
    if (u.includes('/legado/search.php')) return { status: 200, body: HTML_LEGADO, headers: {} };
    if (u.includes('/legado/book/1')) return { status: 200, body: HTML_LEGADO_DETAIL, headers: {} };
    return { status: 404, body: '', headers: {} };
  });

  const legado = E.normalizeSource(JSON.stringify([{
    bookSourceName: '标准书源',
    bookSourceUrl: 'https://lg.test',
    bookSourceGroup: '小说',
    searchUrl: '/legado/search.php?keyword={{key}}&page={{page}}',
    header: '{"Referer":"https://lg.test/","User-Agent":"Mozilla/5.0 (Legado)"}',
    ruleSearch: {
      bookList: 'class.result@tag.li',
      name: 'h3@text',
      author: 'class.auth@text',
      coverUrl: 'img@src',
      intro: 'class.intro@text',
      bookUrl: 'a@href',
    },
    ruleBookInfo: { name: 'h1@text', author: 'class.auth@text', intro: 'id.intro@text' },
    ruleToc: { chapterList: 'id.list@tag.dd', chapterName: 'a@text', chapterUrl: 'a@href' },
    ruleContent: { content: 'id.content@html' },
  }]))[0];

  eq('legado top-level searchUrl picked up', legado.search.url,
    '/legado/search.php?keyword={{key}}&page={{page}}');
  eq('legado no leftover searchUrl key', Object.keys(legado.search).includes('searchUrl'), false);
  eq('legado bookList->list', legado.search.list, 'class.result@tag.li');
  eq('legado bookUrl->link', legado.search.link, 'a@href');
  eq('legado search inherits header', legado.search.headers.Referer, 'https://lg.test/');
  eq('legado detail inherits header', legado.detail.headers.Referer, 'https://lg.test/');
  eq('legado toc chapterList->list', legado.toc.list, 'id.list@tag.dd');

  const lgList = await E.searchSource(legado, '夜航西飞', 1, { mode: 'fuzzy' });
  eq('legado search returns rows', lgList.length, 2);
  eq('legado search name', lgList[0].name, '夜航西飞');
  eq('legado search author', lgList[0].author, '柏瑞尔');
  eq('legado search link absolute', lgList[0].link, 'https://lg.test/book/1');
  eq('legado search cover absolute', lgList[0].cover, 'https://lg.test/c/1.jpg');
  eq('legado search intro', lgList[0].intro, '飞行手记');

  const lgCall = calls[calls.length - 1];
  eq('legado req url built from top-level searchUrl',
    lgCall.url, 'https://lg.test/legado/search.php?keyword=%E5%A4%9C%E8%88%AA%E8%A5%BF%E9%A3%9E&page=1');
  eq('legado req carries source header', lgCall.opts.headers.Referer, 'https://lg.test/');

  /* 批量校验：标准书源不能再说「缺少搜索规则」 */
  const lgProbe = await E.probeSource(legado, { keyword: '夜航西飞' });
  eq('legado probe ok', lgProbe.ok, true);
  eq('legado probe has no rule-missing reason', /搜索规则|搜索地址/.test(lgProbe.reason || ''), false);

  /* 裸字符串规则段（Legado 容错写法） */
  const rawSeg = E.normalizeSource(JSON.stringify([{
    bookSourceName: '裸串源', bookSourceUrl: 'https://raw.test',
    searchUrl: '/s?q={{key}}', ruleSearch: '.list li', ruleToc: '#toc a',
  }]))[0];
  eq('legado bare-string ruleSearch->list', rawSeg.search.list, '.list li');
  eq('legado bare-string ruleToc->list', rawSeg.toc.list, '#toc a');

  /* 顶层 searchUrl 带 ,{options}：method/body/charset 要落到 search 段 */
  const optSrc = E.normalizeSource(JSON.stringify([{
    bookSourceName: '选项源', bookSourceUrl: 'https://opt.test',
    searchUrl: '/s.php?kw={{key}},{"method":"POST","body":"kw={{key}}&p=1","charset":"gbk"}',
    ruleSearch: { bookList: '.r', name: 'a@text' },
  }]))[0];
  eq('legado url options: url split out', optSrc.search.url, '/s.php?kw={{key}}');
  eq('legado url options: method', optSrc.search.method, 'POST');
  eq('legado url options: body', optSrc.search.body, 'kw={{key}}&p=1');
  eq('legado url options: charset', optSrc.search.charset, 'gbk');

  /* 顶层 header 的 Key: Value 逐行写法 */
  const lineHdr = E.normalizeSource(JSON.stringify([{
    bookSourceName: '逐行头', bookSourceUrl: 'https://line.test',
    searchUrl: '/s?q={{key}}', header: 'Referer: https://line.test/\nX-Token: abc',
    ruleSearch: { bookList: '.r', name: 'a@text' },
  }]))[0];
  eq('legado header line format', lineHdr.search.headers['X-Token'], 'abc');

  /* 只缺 searchUrl 的书源，报错要指名 searchUrl，别再说「缺少搜索规则」 */
  let e3 = '';
  try { await E.searchSource({ name: '空源', url: 'https://none.test', search: {} }, 'k'); }
  catch (e) { e3 = e.message; }
  eq('v1.7.1 empty source names searchUrl', /缺少搜索地址/.test(e3), true);

  /* ================================================================
   * v1.7.2：星星小说书源 —— 全字段 JS 规则 + @css: 列表规则 + 裸字段
   * 这份书源是用户实测「导入后搜索无结果」的原件，
   * 它同时踩中四个根因，作为固化的端到端回归用例。
   * ================================================================ */
  const HTML_STAR = `<div id="recent-content" class="content-list"><div id="post-51356" class="clear post-51356"><h2 class="entry-title"><a href="/article.php?id=51356"> 书名甲	</a></h2>
    <div class="entry-overview "><div class="entry-summary">
            <p>本贴共获得感谢 X

作者：张三
简介正文第一行</p>
        </div><div class="entry-meta">
            <span class="entry-category"><a href='/category.php?cid=3'>玄幻</a><span class="sep">&bullet;</span></span>
        </div>
    </div>
</div><div id="post-51319" class="clear post-51319"><h2 class="entry-title"><a href="/article.php?id=51319"> 书名乙 </a></h2>
    <div class="entry-overview "><div class="entry-summary"><p>作者：李四
简介乙</p></div><div class="entry-meta"><span class="entry-category"><a href='/category.php?cid=4'>都市</a></span></div></div>
</div></div>`;

  const HTML_STAR_CH = `<html><body><h1 class="entry-title">书名甲</h1>
  <div class="single-breadcrumbs"><a class="article_link" href="/article.php?id=51356">书名甲</a></div>
  <div class="entry-content"><p>第一段正文内容，这里需要足够长才能通过长度门槛判断，所以多写几个字。</p>
  <p>第二段正文内容，也要写得够长，避免被当成导航行过滤掉，再多写一些。</p></div>
  <div class="entry-bottom">底部版权</div><div id="comment">评论区</div></body></html>`;

  const STAR_JS_AUTHOR = '<js>\nvar t = String(result || "");\nvar m = t.match(/作者[:：]\\s*([^<\\n]{1,24})/);\nvar a = m ? m[1].replace(/^\\s+|\\s+$/g, "") : "";\nif (!a || /^\\[db:作者\\]$/.test(a)) a = "佚名";\na\n</js>';
  const STAR_JS_INTRO = '<js>\nvar t = String(result || "");\nvar m = t.match(/<div class="entry-summary">([\\s\\S]*?)<\\/div>/);\nvar s = m ? m[1].replace(/<[^>]+>/g, " ") : "";\ns.replace(/\\s+/g, " ").replace(/^\\s+|\\s+$/g, "")\n</js>';
  const STAR_JS_COVER = "<js>'https://star.test/logo.png'</js>";
  const STAR_JS_CONTENT = '<js>\nvar t = String(result || "");\nvar i = t.indexOf(\'class="entry-content"\');\nif (i < 0) { result; } else {\n  var s = t.slice(i);\n  var cut = s.indexOf(\'class="entry-bottom"\');\n  if (cut > 0) s = s.slice(0, cut);\n  cut = s.indexOf(\'id="comment"\');\n  if (cut > 0) s = s.slice(0, cut);\n  s.replace(/<script[\\s\\S]*?<\\/script>/gi, "").replace(/<[^>]+>/g, "\\n").replace(/[ \\t]+/g, " ").replace(/\\n{2,}/g, "\\n").trim()\n}\n</js>';

  const starRaw = [{
    bookSourceName: '星星小说', bookSourceUrl: 'https://star.test',
    header: '{"User-Agent":"Mozilla/5.0 (Linux; Android 13; Pixel 7)","Accept-Language":"zh-CN,zh;q=0.9"}',
    searchUrl: '/public/api.php?app=search&q={{key}}&page={{page}}',
    ruleSearch: {
      bookList: '@css:div#recent-content > div[id^="post-"]',
      name: '@css:h2.entry-title a@text',
      author: STAR_JS_AUTHOR, intro: STAR_JS_INTRO, coverUrl: STAR_JS_COVER,
      kind: '@css:.entry-category a@text',
      bookUrl: '@css:h2.entry-title a@href',
    },
    ruleBookInfo: { name: '@css:h1.entry-title@text', author: STAR_JS_AUTHOR, coverUrl: STAR_JS_COVER },
    ruleToc: {
      chapterList: '@css:.single-breadcrumbs a.article_link',
      chapterName: '@text', chapterUrl: '@href',
    },
    ruleContent: { content: STAR_JS_CONTENT },
  }];
  const star = E.normalizeSource(starRaw)[0];

  eq('v1.7.2 star: @css: list rule survives normalize',
    star.search.list, '@css:div#recent-content > div[id^="post-"]');
  eq('v1.7.2 star: js rules kept verbatim',
    star.search.author.indexOf('<js>') === 0, true);
  eq('v1.7.2 star: toc bare @text kept', star.toc.name, '@text');
  eq('v1.7.2 star: toc bare @href kept', star.toc.link, '@href');

  /* 换一份 net 层替身，只回星星站点 */
  E.setNetFetcher(async (url) => {
    const u = String(url);
    if (u.includes('app=search')) return { status: 200, body: HTML_STAR, headers: {} };
    if (u.includes('article.php')) return { status: 200, body: HTML_STAR_CH, headers: {} };
    return { status: 404, body: '', headers: {} };
  });

  const starItems = await E.searchSource(star, '星', 1);
  eq('v1.7.2 star: search returns rows', starItems.length, 2);
  eq('v1.7.2 star: searched name', starItems[0].name, '书名甲');
  eq('v1.7.2 star: js author', starItems[0].author, '张三');
  eq('v1.7.2 star: js intro survives', /作者：张三/.test(starItems[0].intro), true);
  eq('v1.7.2 star: js constant cover', starItems[0].cover, 'https://star.test/logo.png');
  eq('v1.7.2 star: css kind', starItems[0].kind || '', '玄幻');
  eq('v1.7.2 star: link absolute',
    starItems[0].link, 'https://star.test/article.php?id=51356');
  eq('v1.7.2 star: second row author', starItems[1].author, '李四');

  const starProbe = await E.probeSource(star, { keyword: '星' });
  eq('v1.7.2 star: probe ok', starProbe.ok, true);

  const starToc = await E.fetchToc(star, starItems[0].link);
  eq('v1.7.2 star: toc count', starToc.length, 1);
  eq('v1.7.2 star: toc bare @text full title',
    starToc[0].title, '书名甲');
  eq('v1.7.2 star: toc bare @href absolute',
    starToc[0].url, 'https://star.test/article.php?id=51356');

  const starCh = await E.fetchChapter(star, starItems[0].link);
  eq('v1.7.2 star: js content extracted',
    /第一段正文内容/.test(starCh.content), true);
  eq('v1.7.2 star: js content drops footer',
    /底部版权|评论区/.test(starCh.content), false);

  console.log(`\nTOTAL ${pass + fail} · PASS ${pass} · FAIL ${fail}`);
  process.exit(fail ? 1 : 0);
})();
