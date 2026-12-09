'use strict';
/* 临时验证脚本（不入包）：四种抽取引擎 + 匹配度/聚合 */
const X = require('../lib/extract');
const H = require('../lib/html');

let pass = 0, fail = 0;
function eq(label, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  const ok = g === w;
  if (ok) pass += 1; else fail += 1;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}  got=${g}${ok ? '' : ' want=' + w}`);
}

const html = [
  '<div class="list">',
  '<div class="item"><a href="/b/1"><h3>夜航西飞</h3></a><span class="au">柏瑞尔</span><img src="/c1.jpg"></div>',
  '<div class="item"><a href="/b/2"><h3>夜的命名术</h3></a><span class="au">肘子</span></div>',
  '</div>',
].join('');

const json = JSON.stringify({
  code: 0,
  data: { total: 2, list: [{ title: '夜航西飞', author: '柏瑞尔' }, { title: '人类简史', author: '赫拉利' }] },
});

/* ---- 引擎判定 ---- */
eq('engine css', X.engineOf('.item h3@text'), 'css');
eq('engine xpath //', X.engineOf('//div[@class="item"]'), 'xpath');
eq('engine xpath prefix', X.engineOf('xpath://h1/text()'), 'xpath');
eq('engine jsonpath', X.engineOf('$.data.list[*].title'), 'jsonpath');
eq('engine regex', X.engineOf('re:/书名：(.*?)</'), 'regex');
eq('engine bare text', X.engineOf('a@href'), 'css');

/* ---- CSS ---- */
eq('css pick', X.pick(html, '.item h3@text'), '夜航西飞');
eq('css pickAll', X.pickAll(html, '.item h3@text'), ['夜航西飞', '夜的命名术']);
eq('css href + base', X.pick(html, '.item a@href', 'https://e.com'), 'https://e.com/b/1');
eq('css src + base', X.pick(html, '.item img@src', 'https://e.com'), 'https://e.com/c1.jpg');
eq('css no match', X.pick(html, '.nope@text'), '');

/* ---- XPath ---- */
eq('xpath descendant', X.pick(html, 'xpath://div[@class="item"]//h3/text()'), '夜航西飞');
eq('xpath direct a/h3', X.pickAll(html, '//div[@class="item"]/a/h3/text()'), ['夜航西飞', '夜的命名术']);
eq('xpath index 2', X.pick(html, '//div[@class="item"][2]/a/h3/text()'), '夜的命名术');
eq('xpath last()', X.pick(html, '//div[@class="item"][last()]/a/h3/text()'), '夜的命名术');
eq('xpath @attr', X.pick(html, '//div[@class="item"][1]/a/@href', 'https://e.com'), 'https://e.com/b/1');
eq('xpath contains', X.pick(html, '//div[contains(@class,"ite")][1]/a/h3/text()'), '夜航西飞');
eq('xpath @attr-exists', X.pick(html, '//a[@href]/h3/text()'), '夜航西飞');
eq('xpath wildcard tag', X.pick(html, '//div[@class="item"][1]/a/*/text()'), '夜航西飞');
eq('xpath @class=', X.pick(html, '//span[@class="au"]/text()'), '柏瑞尔');
eq('xpath img src', X.pick(html, '//div/img/@src', 'https://e.com'), 'https://e.com/c1.jpg');
eq('xpath no match', X.pick(html, '//div[@class="zzz"]/text()'), '');

/* ---- JSONPath ---- */
eq('json index', X.pick(json, '$.data.list[0].title'), '夜航西飞');
eq('json all', X.pickAll(json, '$.data.list[*].title'), ['夜航西飞', '人类简史']);
eq('json dot-wildcard', X.pickAll(json, '$.data.list.*.author'), ['柏瑞尔', '赫拉利']);
eq('json descend', X.pickAll(json, '$..title'), ['夜航西飞', '人类简史']);
eq('json bracket key', X.pick(json, "$['data']['total']"), '2');
eq('json negative index', X.pick(json, '$.data.list[-1].title'), '人类简史');
eq('json slice', X.pickAll(json, '$.data.list[0:1].title'), ['夜航西飞']);
eq('json explicit prefix', X.pick(json, 'jsonpath:$.data.list[1].title'), '人类简史');
eq('json bad body', X.pick('<html>no json</html>', '$.a.b'), '');
eq('json no match', X.pick(json, '$.data.nope.deep'), '');

/* ---- 正则 ---- */
eq('re basic', X.pick('<h1>书名：夜航西飞</h1>', 're:/书名：(.*?)</'), '夜航西飞');
eq('re flag i', X.pick('<H1>ABC</H1>', String.raw`re|/<h1>(.+?)<\/h1>/i`), 'ABC');
eq('re escaped slash', X.pick('<h1>T</h1>', String.raw`re:/<h1>(.+?)<\/h1>/`), 'T');
eq('re inner branch', X.pick('no=7', String.raw`re:/(?:id|no)=(\d+)/`), '7');
eq('re global all', X.pickAll('id=1 id=2 id=3', String.raw`re:/id=(\d+)/g`), ['1', '2', '3']);
eq('re no match', X.pick('abc', String.raw`re:/xyz(.*)/`), '');
eq('re fallback after miss', X.pick('<b>X</b>', String.raw`re:/nomatch(.*)/|b@text`), 'X');
eq('re literal pipe', X.pick('a|b', String.raw`re:/a\|(b)/`), 'b');

/* ---- 混合备用规则 ---- */
eq('alt xpath->css', X.pick(html, '//div[@class="none"]/text()|.item h3@text'), '夜航西飞');
eq('alt css->xpath', X.pick(html, '.none@text|//span[@class="au"]/text()'), '柏瑞尔');

/* ---- 匹配度 ---- */
eq('sim identical', X.similarity('夜航西飞', '夜航西飞'), 1);
eq('sim partial>0', X.similarity('夜航西飞', '夜航') > 0.5, true);
eq('sim unrelated low', X.similarity('夜航西飞', '人类简史') < 0.2, true);

const items = [
  { name: '夜航西飞全集精校版', author: '柏瑞尔', sourceName: 'A', link: 'a1' },
  { name: '夜航西飞', author: '柏瑞尔·马卡姆', sourceName: 'B', link: 'b1' },
  { name: '人类简史', author: '赫拉利', sourceName: 'C', link: 'c1' },
];
const ranked = X.rank(items.map((x) => Object.assign({}, x)), '夜航西飞', 'fuzzy');
eq('rank top is exact title', ranked[0].name, '夜航西飞');
eq('rank exact flag set', ranked[0].exact, true);
const exactOnly = X.rank(items.map((x) => Object.assign({}, x)), '夜航西飞', 'exact');
eq('exact mode filters unrelated', exactOnly.every((x) => x.name.includes('夜航西飞')), true);
eq('exact mode count', exactOnly.length, 2);
eq('exact mode keeps shorter first', exactOnly[0].name, '夜航西飞');

const agg = X.aggregate(X.rank(items.map((x) => Object.assign({}, x)), '夜航西飞', 'fuzzy'));
eq('aggregate merged same book', agg.length, 2);
eq('aggregate source list', agg[0].sourceCount >= 1, true);

/* ================================================================
 * v1.7.1：Legado 规则语法（真实书源大量使用，1.7.0 全都不认）
 *   class.x@tag.li   选择器简写：class.x → .x，tag.li → li
 *   A@B@C            链式子选择器，等价 "A B C"
 *   .N / !N          索引 / 排除索引
 *   ##正则##替换      取值后正则替换（含 ### 只替换第一个）
 *   -规则            列表倒序
 *   @css: @xpath: @json:   前缀带 @ 的写法
 *   :正则            AllInOne 正则
 * ================================================================ */
const LH = `<div class="update_con"><ul>
  <li><a href="/b/1"><h3>夜航西飞</h3></a><span class="auth">柏瑞尔</span></li>
  <li><a href="/b/2"><h3>人类简史</h3></a><span class="auth">赫拉利</span></li>
</ul></div>`;

eq('legado class.x@tag.li nodes', X.pickAll(LH, 'class.update_con@tag.li', null).length, 2);
eq('legado class.x@tag.li@tag.a@href',
  X.pickAll(LH, 'class.update_con@tag.li@tag.a@href', 'https://a.test')[0], 'https://a.test/b/1');
eq('legado chain .update_con@ul@li',
  X.pickAll(LH, '.update_con@ul@li', null).length, 2);
eq('legado chain h3 text', X.pick(LH, '.update_con@ul@li@h3@text'), '夜航西飞');
eq('legado id. shorthand',
  X.pick('<div id="cc"><a href="/x">t</a></div>', 'id.cc@a@href', 'https://a.test'), 'https://a.test/x');
eq('legado .N index', X.pick(LH, '.update_con ul li.1 h3@text'), '人类简史');
eq('legado !N excludes', X.pickAll(LH, 'li!0', null).length, 1);

eq('legado ##replace prefix', X.pick('<b class="t">【完结】夜航西飞</b>', '.t@text##^【.*?】'), '夜航西飞');
eq('legado ##replace group', X.pick('<b>作者：柏瑞尔</b>', 'b@text##作者[:：](.+)##$1'), '柏瑞尔');
eq('legado ##replace once',
  X.pick('<b>aa bb aa</b>', 'b@text##aa##X###'), 'X bb aa');
eq('legado ##replace keeps pipe',
  X.pickAll('<i>a</i><i>b</i>', 'i@text##x|y##Z', null).length, 2);
eq('legado ##replace strips html', X.pick('<i id="c">a<b>B</b></i>', 'id.c@html##<[^>]+>'), 'aB');

eq('legado @css: prefix', X.pick(LH, '@css:.auth@text'), '柏瑞尔');
eq('legado @xpath: prefix', X.pick(LH, '@xpath://h3/text()'), '夜航西飞');
eq('legado @json: prefix', X.pick('{"d":{"n":"夜"}}', '@json:$.d.n'), '夜');
eq('legado AllInOne regex', X.pick('id=42', String.raw`:id=(\d+)`), '42');

const lNodes = X.nodesOf(LH, '-class.update_con@tag.li');
eq('legado reversed list length', lNodes.nodes.length, 2);
eq('legado reversed list order',
  X.pick(lNodes.nodes[0], 'h3@text', null), '人类简史');
eq('legado nodesOf plain', X.nodesOf(LH, 'class.update_con@tag.li').nodes.length, 2);

eq('legado bare field href', X.pick('<a href="/z">t</a>', 'a@href', 'https://a.test'), 'https://a.test/z');
eq('legado owntext', X.pick('<p>own<b>child</b></p>', 'p@owntext'), 'own');

/* ================================================================
 * v1.7.2：真实书源（星星小说）暴露的四个根因
 *   ① nodesOf 不剥 @css: 前缀 → 列表规则变成无效选择器 → 0 节点
 *   ② <js> / @js: 规则完全不执行
 *   ③ 分切规则时把 JS 里的 | 与 ## 当分隔符
 *   ④ @text / @href 裸字段被当 *@field（从子节点找），应为取自身
 * ================================================================ */
const SH = `<div id="recent-content" class="content-list"><div id="post-1" class="clear post-1"><h2 class="entry-title"><a href="/article.php?id=1"> 书名甲	</a></h2>
    <div class="entry-overview"><div class="entry-summary"><p>作者：张三
简介第一行</p></div><div class="entry-meta"><span class="entry-category"><a href='/c.php?cid=3'>玄幻</a></span></div></div>
</div><div id="post-2" class="clear post-2"><h2 class="entry-title"><a href="/article.php?id=2"> 书名乙 </a></h2>
    <div class="entry-overview"><div class="entry-summary"><p>作者：李四</p></div><div class="entry-meta"><span class="entry-category"><a href='/c.php?cid=4'>都市</a></span></div></div>
</div></div>`;

const shNodes = X.nodesOf(SH, '@css:div#recent-content > div[id^="post-"]');
eq('v1.7.2 @css: list rule keeps selector', shNodes.nodes.length, 2);
eq('v1.7.2 css: list rule keeps selector',
  X.nodesOf(SH, 'css:div#recent-content > div[id^="post-"]').nodes.length, 2);
eq('v1.7.2 list item name via @css:',
  X.pick(shNodes.nodes[0], '@css:h2.entry-title a@text', null), '书名甲');
eq('v1.7.2 list item link absolute',
  X.pick(shNodes.nodes[0], '@css:h2.entry-title a@href', 'https://a.1006sd.com'),
  'https://a.1006sd.com/article.php?id=1');

eq('v1.7.2 js: engine detect', X.engineOf('<js>result</js>'), 'js');
eq('v1.7.2 js: @js: engine detect', X.engineOf('@js: result'), 'js');
eq('v1.7.2 js: plain echo', X.pick('<b>x</b>', '<js>result</js>'), '<b>x</b>');
eq('v1.7.2 js: transform result',
  X.pick('<b class="t">【完结】夜航西飞</b>', '<js>String(result).replace(/[\\s\\S]*?>/, "").replace(/<\\/b>/, "")</js>'),
  '【完结】夜航西飞');
eq('v1.7.2 js: result is outerHTML of node',
  X.pick(shNodes.nodes[0], '<js>String(result)</js>') === '' ? 'empty' : 'html',
  X.pick(shNodes.nodes[0], '<js>String(result)</js>').indexOf('entry-summary') > -1 ? 'html' : 'text');
eq('v1.7.2 js: author regex on outerHTML',
  X.pick(shNodes.nodes[0],
    '<js>\nvar t = String(result || "");\nvar m = t.match(/作者[:：]\\s*([^<\\n]{1,24})/);\nvar a = m ? m[1].replace(/^\\s+|\\s+$/g, "") : "";\nif (!a || /^\\[db:作者\\]$/.test(a)) a = "佚名";\na\n</js>'),
  '张三');
eq('v1.7.2 js: intro extracts entry-summary',
  X.pick(shNodes.nodes[0],
    '<js>\nvar t = String(result || "");\nvar m = t.match(/<div class="entry-summary">([\\s\\S]*?)<\\/div>/);\nvar s = m ? m[1].replace(/<[^>]+>/g, " ") : "";\ns.replace(/\\s+/g, " ").replace(/^\\s+|\\s+$/g, "")\n</js>')
    .indexOf('作者：张三') > -1 ? 'ok' : 'miss', 'ok');
eq('v1.7.2 js: constant string',
  X.pick('<b>x</b>', "<js>'https://a.1006sd.com/logo.png'</js>"),
  'https://a.1006sd.com/logo.png');
eq('v1.7.2 js: @js: prefix form', X.pick('<b> 7 </b>', '@js: String(result).trim()'), '<b> 7 </b>');
eq('v1.7.2 js: bad js returns empty', X.pick('<b>x</b>', '<js>throw new Error("x")</js>'), '');
eq('v1.7.2 js: pipe inside js not split',
  X.splitAlternatives('<js>body.search(/a|b|c/i)</js>').length, 1);
eq('v1.7.2 js: ## inside js not split as replace',
  X.splitReplace('<js>var s = "a##b"; s</js>').rep, null);
eq('v1.7.2 js: ## survives evaluation',
  X.pick('<b>x</b>', '<js>var s = "a##b"; s</js>'), 'a##b');
eq('v1.7.2 js: no fs access',
  X.pick('<b>x</b>', '<js>typeof require</js>'), 'undefined');

/* ④ 裸字段取自身 */
eq('v1.7.2 bare @text takes node itself',
  X.pick(shNodes.nodes[0], '@text', null).indexOf('书名甲') > -1 ? 'full' : 'partial', 'full');
const shAnchor = H.select(H.parse(SH), 'h2.entry-title a')[0];
eq('v1.7.2 bare @href on anchor', X.pick(shAnchor, '@href', 'https://e.com'),
  'https://e.com/article.php?id=1');
eq('v1.7.2 bare @text on anchor', X.pick(shAnchor, '@text', null), '书名甲');
eq('v1.7.2 selector @text still selects child',
  X.pick('<div><h3>标题</h3></div>', 'div@text'), '标题');

console.log(`\nTOTAL ${pass + fail} · PASS ${pass} · FAIL ${fail}`);
process.exit(fail ? 1 : 0);
