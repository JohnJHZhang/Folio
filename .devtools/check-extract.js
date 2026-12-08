'use strict';
/* 临时验证脚本（不入包）：四种抽取引擎 + 匹配度/聚合 */
const X = require('../lib/extract');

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

console.log(`\nTOTAL ${pass + fail} · PASS ${pass} · FAIL ${fail}`);
process.exit(fail ? 1 : 0);
