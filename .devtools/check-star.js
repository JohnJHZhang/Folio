'use strict';
/*
 * v1.7.2 真实书源全链路校验（不入包）。
 * 用 .devtools/fixtures/star-legado.json（据用户提供的 星星书源.json 脱敏而来）
 * 走「搜索 → 详情 → 目录 → 正文」，网络层用本地替身，不联网。
 * 输出单行 JSON，供 smoke.js 解析。
 */
const fs = require('fs');
const path = require('path');
const E = require('../lib/source-engine');

const FIX = path.join(__dirname, 'fixtures', 'star-legado.json');

const LIST = '<div id="recent-content" class="content-list">'
  + '<div id="post-1" class="clear post-1"><h2 class="entry-title">'
  + '<a href="/article.php?id=1"> 书名甲\t</a></h2>'
  + '<div class="entry-overview"><div class="entry-summary"><p>作者：张三\n简介甲</p></div>'
  + '<div class="entry-meta"><span class="entry-category"><a href="/c.php?cid=3">玄幻</a></span></div></div></div>'
  + '<div id="post-2" class="clear post-2"><h2 class="entry-title">'
  + '<a href="/article.php?id=2"> 书名乙 </a></h2>'
  + '<div class="entry-overview"><div class="entry-summary"><p>作者：李四\n简介乙</p></div>'
  + '<div class="entry-meta"><span class="entry-category"><a href="/c.php?cid=4">都市</a></span></div></div></div></div>';

const CH = '<html><body><h1 class="entry-title">书名甲</h1>'
  + '<div class="single-breadcrumbs"><a class="article_link" href="/article.php?id=1">书名甲</a></div>'
  + '<div class="entry-content"><p>第一段正文内容，这里需要足够长才能通过长度门槛判断，所以多写几个字。</p>'
  + '<p>第二段正文内容，也要写得够长，避免被当成导航行过滤掉，再多写一些字。</p></div>'
  + '<div class="entry-bottom">底部版权</div><div id="comment">评论区</div></body></html>';

E.setNetFetcher(async (u) => (String(u).includes('app=search')
  ? { status: 200, body: LIST, headers: {} }
  : { status: 200, body: CH, headers: {} }));

(async () => {
  const s = E.normalizeSource(fs.readFileSync(FIX, 'utf8'))[0];
  const items = await E.searchSource(s, '星', 1);
  if (!items.length) throw new Error('搜索无结果');
  const detail = await E.fetchDetail(s, items[0].link);
  const toc = await E.fetchToc(s, items[0].link);
  const ch = await E.fetchChapter(s, items[0].link);
  console.log(JSON.stringify({
    n: items.length,
    name: items[0].name,
    author: items[0].author,
    kind: items[0].kind || '',
    cover: items[0].cover,
    introHasAuthor: /作者：张三/.test(items[0].intro || ''),
    link: items[0].link,
    secondAuthor: items[1] ? items[1].author : '',
    detailName: detail.name || '',
    tocN: toc.length,
    tocTitle: toc.length ? toc[0].title : '',
    tocUrl: toc.length ? toc[0].url : '',
    chLen: (ch.content || '').length,
    chBody: /第一段正文内容/.test(ch.content || ''),
    chNoFooter: !/底部版权|评论区/.test(ch.content || ''),
  }));
})().catch((e) => {
  console.log(JSON.stringify({ err: e.message || String(e) }));
  process.exitCode = 1;
});
