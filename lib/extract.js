'use strict';
/**
 * 统一字段抽取器 —— 一本书源规则里可以混用四种引擎。
 *
 * 语法总览（`|` 分隔备用规则，从左到右取第一个非空结果）：
 *
 *   CSS        .item .title@text      →  CSS 选择器 + @text/@html/@href/@src/@attrs
 *   XPath      //div[@class="item"]/a/text()
 *              //h1/text()  ·  //img/@src  ·  //div[1]/span[last()]/text()
 *   JSONPath   $.data.list[*].title   ·  $.books[0].name  ·  $..author
 *   Regex      re:/书名：(.*?)</  ·  re:/<h1>(.+?)<\/h1>/s
 *
 * CSS 走 lib/html.js 的既有实现（成熟且被大量断言覆盖），
 * XPath / JSONPath / Regex 在本文件内自实现，只为书源这一场景服务。
 */
const { parse, select, textOf, htmlOf } = require('./html');

/* ============================== 判定与分发 ============================== */

/** 规则引擎判定：显式前缀优先，其次按特征嗅探 */
function engineOf(rule) {
  const s = String(rule || '').trim();
  if (!s) return 'css';
  // 正则前缀：书源里 re: 与 re| 两种写法都出现过，都归一到正则引擎。
  // （`re` 单独出现不是合法规则，所以这里的 `|` 不会被误当成备用分隔符）
  if (/^re\s*[:|]/i.test(s)) return 'regex';
  if (/^xpath:/i.test(s)) return 'xpath';
  if (/^css:/i.test(s)) return 'css';
  if (/^jsonpath:/i.test(s)) return 'jsonpath';
  // 裸 XPath：以 // 或 / 开头（排除 URL 的 "/path" 会被 joinUrl 处理的场景——
  // 抽取表达式不会是 http(s) 开头，这里只认 // 与 /tagname）
  if (/^\/{1,2}[A-Za-z*@\[]/.test(s)) return 'xpath';
  // 裸 JSONPath：$. 或 $[
  if (/^\$[.[]/.test(s)) return 'jsonpath';
  return 'css';
}

/** 去掉显式引擎前缀 */
function stripPrefix(rule, engine) {
  const s = String(rule || '').trim();
  if (engine === 'regex') return s.replace(/^re\s*[:|]\s*/i, '');
  if (engine === 'xpath') return s.replace(/^xpath:/i, '');
  if (engine === 'css') return s.replace(/^css:/i, '');
  if (engine === 'jsonpath') return s.replace(/^jsonpath:/i, '');
  return s;
}

/**
 * 拆分备用规则。
 * 书源里 `|` 是「取第一个非空」的备用分隔符，但正则表达式里也常有 `|`（或分支）
 * 和 `\|`（字面量）。所以正则规则的拆分要跳到收尾分隔符之后再切：
 *   re:/id=(\d+)|name=(\w+)/        → 一条规则，内部的 | 属于正则
 *   re:/<h1>(.+?)<\/h1>/i|.title    → 两条规则
 * 前缀写法同时认 `re:` 与 `re|`（后者把 | 当写法分隔符，不是备用分隔符）。
 */
function splitAlternatives(rule) {
  const s = String(rule || '');
  const out = [];
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    const m = /^\s*re\s*[:|]\s*([/#~])/.exec(rest);
    if (m) {
      const delim = m[1];
      // 从分隔符后开始找未转义的收尾分隔符
      let j = i + m[0].length;
      let end = -1;
      while (j < s.length) {
        if (s[j] === '\\') { j += 2; continue; }
        if (s[j] === delim) { end = j; break; }
        j += 1;
      }
      if (end > -1) {
        // 吃掉尾随 flags
        let k = end + 1;
        while (k < s.length && /[gimsuy]/.test(s[k])) k += 1;
        out.push(s.slice(i, k).trim());
        i = k;
        // 跳过紧随的 |
        while (i < s.length && /[\s|]/.test(s[i])) i += 1;
        continue;
      }
      // 没有配对分隔符：整段当一条（交给 byRegex 兜底）
      out.push(rest.trim());
      break;
    }
    // 非 re: 规则：普通按 | 拆
    const bar = s.indexOf('|', i);
    if (bar < 0) { out.push(s.slice(i).trim()); break; }
    out.push(s.slice(i, bar).trim());
    i = bar + 1;
  }
  return out.filter(Boolean);
}

/**
 * 从任意响应体（HTML 或 JSON）中抽取单个值。
 * @param {string} body   响应正文
 * @param {string} rule   抽取规则（可含 | 备用）
 * @param {string} baseUrl 相对链接补全基准
 * @returns {string}
 */
function pick(body, rule, baseUrl) {
  for (const alt of splitAlternatives(rule)) {
    const v = pickOne(body, alt, baseUrl);
    if (v) return v;
  }
  return '';
}

/** 抽取全部（用于列表类字段） */
function pickAll(body, rule, baseUrl) {
  for (const alt of splitAlternatives(rule)) {
    const v = pickAllOne(body, alt, baseUrl);
    if (v.length) return v;
  }
  return [];
}

function pickOne(body, rule, baseUrl) {
  const engine = engineOf(rule);
  const expr = stripPrefix(rule, engine);
  try {
    if (engine === 'regex') return byRegex(asText(body), expr);
    if (engine === 'xpath') return byXPath(body, expr, baseUrl);
    if (engine === 'jsonpath') return byJsonPath(asJsonText(body), expr);
    return byCss(body, expr, baseUrl);
  } catch (_) {
    return '';
  }
}

function pickAllOne(body, rule, baseUrl) {
  const engine = engineOf(rule);
  const expr = stripPrefix(rule, engine);
  try {
    if (engine === 'regex') return byRegexAll(asText(body), expr);
    if (engine === 'xpath') return byXPathAll(body, expr, baseUrl);
    if (engine === 'jsonpath') return byJsonPathAll(asJsonText(body), expr);
    return byCssAll(body, expr, baseUrl);
  } catch (_) {
    return [];
  }
}

/* 入参可以是「HTML 字符串」也可以是「已解析的节点」——
   书源搜索是「先选列表节点、再在节点内抽字段」，节点先解析好能省掉 N 次重复解析。 */
function asRoot(input) {
  if (input && typeof input === 'object' && input.tag) return input;
  return parse(input);
}

/** 抽成纯文本：节点取 textOf，字符串原样 */
function asText(input) {
  if (input && typeof input === 'object' && input.tag) return textOf(input);
  return String(input == null ? '' : input);
}

/** JSON 抽取用：节点先取 outerHTML 再尝试解析 */
function asJsonText(input) {
  if (input && typeof input === 'object' && input.tag) return htmlOf(input);
  return String(input == null ? '' : input);
}

/* ============================== CSS ============================== */

/** 拆 `selector@field`，field 缺省为 text。选择器为空（如纯 `@href`）时表示「就是当前节点」 */
function splitCssField(expr) {
  const at = expr.lastIndexOf('@');
  if (at > 0) return { sel: expr.slice(0, at).trim(), field: expr.slice(at + 1).trim() || 'text' };
  if (at === 0) return { sel: '', field: expr.slice(1).trim() || 'text' };
  return { sel: expr.trim(), field: 'text' };
}

/** 取节点上某字段的值（不含相对链接补全） */
function fieldOf(node, field) {
  if (field === 'text') return textOf(node).replace(/\s+/g, ' ').trim();
  if (field === 'html') return htmlOf(node);
  return node.attrs[field.toLowerCase()] || '';
}

function absolutize(v, field, baseUrl) {
  if (!v || !baseUrl) return v;
  if (field !== 'href' && field !== 'src') return v;
  try { return new URL(v, baseUrl).toString(); } catch (_) { return v; }
}

/** 按选择器取节点；空选择器 / `this` / `.` 返回入参本身 */
function cssNodes(input, sel) {
  const s = (sel || '').trim();
  if (!s || s === 'this' || s === '.') return [asRoot(input)];
  return select(asRoot(input), s);
}

/**
 * 单值抽取：命中多个节点时只取第一个。
 * 注意 lib/html.js 的 extract() 会把多命中用 \n 拼起来（列表语义），
 * 而书源里的标量字段（书名/作者/封面）必须是单值，所以这里不走它。
 */
function byCss(body, expr, baseUrl) {
  const { sel, field } = splitCssField(expr);
  for (const n of cssNodes(body, sel)) {
    const v = absolutize(fieldOf(n, field), field, baseUrl);
    if (v) return v;
  }
  return '';
}

function byCssAll(body, expr, baseUrl) {
  const { sel, field } = splitCssField(expr);
  const out = [];
  for (const n of cssNodes(body, sel)) {
    const v = absolutize(fieldOf(n, field), field, baseUrl);
    if (v) out.push(v);
  }
  return out;
}

/* ============================== XPath（子集） ==============================
 * 支持：
 *   //tag  /tag  .  *  @attr
 *   [n]  [last()]  [@attr]  [@attr="v"]  [@attr!="v"]  [contains(@a,"v")]
 *   [text()="v"]  [starts-with(@a,"v")]
 *   /text()  /@attr  /node()  结尾
 *   // 与 / 混用、轴简化写法
 * 不支持：命名空间、函数计算（count/sum）、条件布尔组合。
 */

function xpathTokens(expr) {
  // 切成 step 序列：[{axis, tag, preds:[]}]
  const s = String(expr).trim();
  const steps = [];
  let i = 0;
  while (i < s.length) {
    let axis = '/';
    if (s.startsWith('//', i)) { axis = '//'; i += 2; }
    else if (s[i] === '/') { axis = '/'; i += 1; }
    else if (i === 0 && s[i] === '.') { steps.push({ axis: 'self', tag: '.', preds: [] }); i += 1; continue; }
    if (i >= s.length) break;

    let tag;
    if (s[i] === '@') {
      // 属性收尾：@href
      let j = i + 1;
      while (j < s.length && !'[/'.includes(s[j])) j += 1;
      tag = '@' + s.slice(i + 1, j).trim();
      i = j;
    } else {
      // 读 tag / text() / node() / *（可能为空）
      let j = i;
      while (j < s.length && !'[/@'.includes(s[j])) j += 1;
      tag = s.slice(i, j).trim();
      i = j;
    }

    const preds = [];
    // 读谓词
    while (i < s.length && s[i] === '[') {
      let depth = 0, k = i;
      for (; k < s.length; k += 1) {
        if (s[k] === '[') depth += 1;
        else if (s[k] === ']') { depth -= 1; if (depth === 0) { k += 1; break; } }
      }
      if (k <= i) { i += 1; break; }   // 未闭合，止损
      preds.push(s.slice(i + 1, k - 1));
      i = k;
    }
    steps.push({ axis, tag, preds });
  }
  return steps;
}

function xpathNodes(body, expr) {
  const root = asRoot(body);
  // 根伪节点。节点入参时把当前节点当作根，XPath 只在它内部找。
  const self = { tag: '#root', attrs: {}, children: root.children, parent: null };
  root.children.forEach((c) => { if (c.tag !== '#text') c.parent = self; });
  let pool = [self];
  const steps = xpathTokens(expr);
  for (let si = 0; si < steps.length; si += 1) {
    const st = steps[si];
    const last = si === steps.length - 1;
    // 收尾：text() / node() / @attr —— 此处不再向下走，直接返回当前池
    if (last && (st.tag === 'text()' || st.tag === 'node()' || st.tag.startsWith('@'))) {
      // 谓词加在收尾步上（如 //a/text()[1]）时先按兄弟下标过滤
      const nodes = st.preds.length ? pool.filter((n) => matchPreds(n, st.preds)) : pool;
      return {
        kind: st.tag === 'text()' || st.tag === 'node()' ? 'text' : 'attr',
        attr: st.tag.startsWith('@') ? st.tag.slice(1) : '',
        nodes,
      };
    }
    const next = [];
    for (const base of pool) {
      const cands = [];
      if (st.axis === 'self') { cands.push(base); } else {
        const walk = (n) => {
          for (const c of n.children) {
            if (c.tag === '#text') continue;
            if (st.axis === '/') {
              // 首步的 / 视为绝对路径（从根找）；中间 / 表示直接子节点
              if (si === 0) walkDeep(c, cands); else cands.push(c);
            } else {
              walkDeep(c, cands);
            }
          }
        };
        walk(base);
      }
      for (const n of cands) if (matchXTag(n, st.tag) && matchPreds(n, st.preds)) next.push(n);
    }
    pool = dedupe(next);
    if (!pool.length) break;
  }
  return { kind: 'node', attr: '', nodes: pool };
}

function walkDeep(n, out) {
  out.push(n);
  for (const c of n.children) if (c.tag !== '#text') walkDeep(c, out);
}

function dedupe(arr) {
  const out = [];
  const seen = new Set();
  for (const n of arr) { if (!seen.has(n)) { seen.add(n); out.push(n); } }
  return out;
}

function matchXTag(node, tag) {
  if (!tag || tag === '*' || tag === 'node()') return true;
  return node.tag === tag.toLowerCase();
}

function matchPreds(node, preds) {
  const sibs = node.parent ? node.parent.children.filter((c) => c.tag !== '#text') : [node];
  const idx = sibs.indexOf(node);
  for (const p of preds) {
    const t = String(p || '').trim();
    if (!t) continue;
    if (/^-?\d+$/.test(t)) {
      const n = Number(t);
      if (n > 0 && idx !== n - 1) return false;
      if (n < 0 && idx !== sibs.length + n) return false;
      continue;
    }
    if (t === 'last()') { if (idx !== sibs.length - 1) return false; continue; }
    let m;
    if ((m = /^@([\w:-]+)\s*=\s*["']([^"']*)["']$/.exec(t))) {
      if ((node.attrs[m[1].toLowerCase()] || '') !== m[2]) return false; continue;
    }
    if ((m = /^@([\w:-]+)\s*!=\s*["']([^"']*)["']$/.exec(t))) {
      if ((node.attrs[m[1].toLowerCase()] || '') === m[2]) return false; continue;
    }
    if ((m = /^@([\w:-]+)$/.exec(t))) {
      if (!(m[1].toLowerCase() in node.attrs)) return false; continue;
    }
    if ((m = /^contains\(\s*@([\w:-]+)\s*,\s*["']([^"']*)["']\s*\)$/.exec(t))) {
      if (!(node.attrs[m[1].toLowerCase()] || '').includes(m[2])) return false; continue;
    }
    if ((m = /^starts-with\(\s*@([\w:-]+)\s*,\s*["']([^"']*)["']\s*\)$/.exec(t))) {
      if (!(node.attrs[m[1].toLowerCase()] || '').startsWith(m[2])) return false; continue;
    }
    if ((m = /^text\(\)\s*=\s*["']([^"']*)["']$/.exec(t))) {
      if (textOf(node).replace(/\s+/g, ' ').trim() !== m[1]) return false; continue;
    }
    if ((m = /^(class|id|tag)\(\s*\)\s*=\s*["']([^"']*)["']$/i.exec(t))) {
      const kind = m[1].toLowerCase();
      if (kind === 'tag' && node.tag !== m[2].toLowerCase()) return false;
      if (kind === 'id' && (node.attrs.id || '') !== m[2]) return false;
      continue;
    }
    // 无法识别的谓词：不匹配（避免静默放大结果）
    return false;
  }
  return true;
}

function byXPath(body, expr, baseUrl) {
  const r = xpathNodes(body, expr);
  if (!r.nodes.length) return '';
  if (r.kind === 'attr') {
    const v = r.nodes.map((n) => n.attrs[r.attr.toLowerCase()] || '').filter(Boolean)[0] || '';
    if (baseUrl && v && (r.attr === 'href' || r.attr === 'src')) {
      try { return new URL(v, baseUrl).toString(); } catch (_) { return v; }
    }
    return v;
  }
  return r.nodes.map((n) => textOf(n).replace(/\s+/g, ' ').trim()).filter(Boolean)[0] || '';
}

function byXPathAll(body, expr, baseUrl) {
  const r = xpathNodes(body, expr);
  if (r.kind === 'attr') {
    return r.nodes.map((n) => n.attrs[r.attr.toLowerCase()] || '').filter(Boolean)
      .map((v) => {
        if (baseUrl && (r.attr === 'href' || r.attr === 'src')) {
          try { return new URL(v, baseUrl).toString(); } catch (_) { return v; }
        }
        return v;
      });
  }
  return r.nodes.map((n) => textOf(n).replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/* ============================== JSONPath（子集） ==============================
 * 支持：
 *   $                根
 *   .key  ['key']    属性
 *   [n]  负数索引    数组下标
 *   [*]  .*          全部
 *   ..key            递归下降
 *   [*].key          组合
 * 不支持：过滤器表达式 [?(@.x>1)]、切片 [1:3]（切片已实现，见下）、函数。
 */

function jsonPathTokens(expr) {
  const s = String(expr).trim().replace(/^\$/, '');
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    if (s.startsWith('..', i)) {
      i += 2;
      let j = i;
      while (j < s.length && !'.['.includes(s[j])) j += 1;
      tokens.push({ type: 'descend', key: s.slice(i, j) });
      i = j;
      continue;
    }
    if (s[i] === '.') {
      i += 1;
      let j = i;
      while (j < s.length && !'.['.includes(s[j])) j += 1;
      const key = s.slice(i, j);
      if (key === '*') tokens.push({ type: 'wildcard' });
      else if (key) tokens.push({ type: 'key', key });
      i = j;
      continue;
    }
    if (s[i] === '[') {
      const end = s.indexOf(']', i);
      if (end < 0) break;
      const inner = s.slice(i + 1, end).trim();
      i = end + 1;
      if (inner === '*') { tokens.push({ type: 'wildcard' }); continue; }
      const q = /^['"](.+)['"]$/.exec(inner);
      if (q) { tokens.push({ type: 'key', key: q[1] }); continue; }
      const slice = /^(-?\d*)\s*:\s*(-?\d*)$/.exec(inner);
      if (slice) {
        tokens.push({ type: 'slice', from: slice[1] === '' ? null : Number(slice[1]),
          to: slice[2] === '' ? null : Number(slice[2]) });
        continue;
      }
      if (/^-?\d+$/.test(inner)) { tokens.push({ type: 'index', index: Number(inner) }); continue; }
      // 不支持的过滤器：整条规则判无效
      return null;
    }
    i += 1;
  }
  return tokens;
}

function jsonPathEval(data, tokens) {
  if (!tokens) return [];
  let cur = [data];
  for (const t of tokens) {
    const next = [];
    for (const v of cur) {
      if (v == null) continue;
      if (t.type === 'key') {
        if (typeof v === 'object' && !Array.isArray(v) && t.key in v) next.push(v[t.key]);
      } else if (t.type === 'index') {
        if (Array.isArray(v)) {
          const idx = t.index < 0 ? v.length + t.index : t.index;
          if (idx >= 0 && idx < v.length) next.push(v[idx]);
        }
      } else if (t.type === 'wildcard') {
        if (Array.isArray(v)) next.push(...v);
        else if (v && typeof v === 'object') next.push(...Object.values(v));
      } else if (t.type === 'slice') {
        if (Array.isArray(v)) {
          const from = t.from == null ? 0 : (t.from < 0 ? v.length + t.from : t.from);
          const to = t.to == null ? v.length : (t.to < 0 ? v.length + t.to : t.to);
          next.push(...v.slice(from, to));
        }
      } else if (t.type === 'descend') {
        const hunt = (node) => {
          if (node == null) return;
          if (Array.isArray(node)) { for (const c of node) hunt(c); return; }
          if (typeof node === 'object') {
            if (!t.key) { next.push(node); }
            else if (t.key in node) next.push(node[t.key]);
            for (const v2 of Object.values(node)) hunt(v2);
          }
        };
        hunt(v);
      }
    }
    cur = next;
  }
  return cur;
}

function parseJsonSafe(body) {
  try { return JSON.parse(body); } catch (_) { return undefined; }
}

function asText(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '';
}

function byJsonPath(body, expr) {
  const data = parseJsonSafe(body);
  if (data === undefined) return '';
  const vals = jsonPathEval(data, jsonPathTokens(expr));
  for (const v of vals) {
    const t = asText(v);
    if (t) return t;
  }
  return '';
}

function byJsonPathAll(body, expr) {
  const data = parseJsonSafe(body);
  if (data === undefined) return [];
  return jsonPathEval(data, jsonPathTokens(expr)).map(asText).filter(Boolean);
}

/* ============================== 正则 ==============================
 * 写法：re:/书名：(.*?)</  或  re:/<h1>(.+?)<\/h1>/is
 * 分隔符可用 / 或 # 或 ~；尾随 flag 支持 i s m g。
 * 无分隔符时整串当正则，取第 1 个捕获组（无捕获组取整体）。
 */

function parseRegexRule(expr) {
  const s = String(expr || '').trim();
  const m = /^([/#~])(.*)\1([gimsuy]*)$/s.exec(s);
  if (m) return { re: new RegExp(m[2], m[3].replace(/g/g, '')), global: m[3].includes('g') };
  return { re: new RegExp(s), global: false };
}

function byRegex(body, expr) {
  const { re } = parseRegexRule(expr);
  const m = re.exec(String(body || ''));
  if (!m) return '';
  return String(m[1] !== undefined ? m[1] : m[0]).trim();
}

function byRegexAll(body, expr) {
  const { re } = parseRegexRule(expr);
  const out = [];
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : 'g' + re.flags);
  let m;
  while ((m = g.exec(String(body || '')))) {
    out.push(String(m[1] !== undefined ? m[1] : m[0]).trim());
    if (m.index === g.lastIndex) g.lastIndex += 1;  // 零宽匹配保护
  }
  return out.filter(Boolean);
}

/* ============================== 匹配度 ==============================
 * 书源搜索结果没有"标准答案"，用标题相似度作为排序依据。
 * 打分维度：完全相等 > 前缀命中 > 包含 > 词序列重合；作者命中额外加权。
 */

function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[《》「」『』()（）\[\]【】:：,，.。!！?？'"“”‘’·—\-_\/\\]/g, '');
}

function bigrams(s) {
  const t = normalize(s);
  const out = [];
  for (let i = 0; i < t.length - 1; i += 1) out.push(t.slice(i, i + 2));
  if (t.length === 1) out.push(t);
  return out;
}

/**
 * 相似度：Dice(bigram) 与「短串覆盖率」的加权。
 * 纯 Dice 对"夜航"这种被"夜航西飞"完整包含的短查询给分过低（0.5），
 * 而书源搜索恰恰常见"打个前缀看有没有"的用法，所以混入覆盖率：
 *    coverage = 命中 bigram 数 / 短串 bigram 数
 * 两者 7:3 加权，identical 仍为 1，完全无关仍为 0。
 */
function similarity(a, b) {
  const A = bigrams(a), B = bigrams(b);
  if (!A.length || !B.length) return 0;
  const pool = new Map();
  for (const g of B) pool.set(g, (pool.get(g) || 0) + 1);
  let hit = 0;
  for (const g of A) {
    const n = pool.get(g) || 0;
    if (n > 0) { hit += 1; pool.set(g, n - 1); }
  }
  const dice = (2 * hit) / (A.length + B.length);
  const coverage = hit / Math.min(A.length, B.length);
  return Math.min(1, 0.7 * dice + 0.3 * coverage);
}

/**
 * 计算一条结果与关键词的匹配度（0–100）
 * @param {object} item  { name, author }
 * @param {string} kw    关键词
 * @param {'exact'|'fuzzy'} mode 精准 / 模糊
 */
function scoreItem(item, kw, mode) {
  const name = item && item.name ? item.name : '';
  const nk = normalize(name);
  const q = normalize(kw);
  if (!q) return 0;

  let score = 0;
  if (nk === q) score = 100;
  else if (nk.startsWith(q)) score = 88;
  else if (nk.includes(q)) score = 76;
  else score = Math.round(similarity(nk, q) * 70);

  // 作者命中：用户也可能搜"作者名"
  const author = normalize(item && item.author);
  if (author && q && author.includes(q)) score = Math.max(score, 72);
  // 关键词被完整覆盖的短标题略微靠前（避免"夜航西飞全集精校版"盖过"夜航西飞"）
  if (nk.includes(q) && nk.length > q.length) score -= Math.min(8, nk.length - q.length);

  score = Math.max(0, Math.min(100, score));
  item.matchScore = score;
  // 精确模式的判据：标题规范化后包含关键词即为"精准命中"
  item.exact = nk === q || nk.startsWith(q) || nk.includes(q);
  return score;
}

/** 按模式过滤 + 排序（精准模式只留 exact，模糊模式全留） */
function rank(items, kw, mode = 'fuzzy') {
  const scored = items.map((it) => {
    scoreItem(it, kw, mode);
    return it;
  });
  const pool = mode === 'exact' ? scored.filter((it) => it.exact) : scored;
  pool.sort((a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    // 同分：标题短的优先（更像"原书"），再按来源名稳定排序
    const la = String(a.name || '').length, lb = String(b.name || '').length;
    if (la !== lb) return la - lb;
    return String(a.sourceName || '').localeCompare(String(b.sourceName || ''));
  });
  return pool;
}

/** 作者是否可视为同一人：空值不参与判断，其余按前缀相容 */
function authorCompatible(a, b) {
  const x = normalize(a), y = normalize(b);
  if (!x || !y) return true;            // 一方缺作者时不阻断归并
  if (x === y) return true;
  return x.startsWith(y) || y.startsWith(x);
}

/** 书名是否可视为同一本：完全相等，或一方是另一方的前缀/包含（短串至少 2 字） */
function titleCompatible(a, b) {
  const x = normalize(a), y = normalize(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const short = x.length <= y.length ? x : y;
  const long = short === x ? y : x;
  return short.length >= 2 && long.includes(short);
}

/**
 * 聚合去重：同一本书在不同源出现时合并，其余源记为换源候选。
 * 归并判据为「书名相容 + 作者相容」，而不是死板的字符串相等——
 * 书源站常出现「夜航西飞」/「夜航西飞全集精校版」、「柏瑞尔」/「柏瑞尔·马卡姆」
 * 这类同书不同写法，靠死等号会把它们拆成多条，换源列表就失效了。
 */
function aggregate(items) {
  const groups = [];
  for (const it of items) {
    let g = groups.find((x) => titleCompatible(x.name, it.name) && authorCompatible(x.author, it.author));
    if (!g) {
      g = Object.assign({}, it, { sources: [] });
      groups.push(g);
    }
    g.sources.push({
      sourceName: it.sourceName,
      sourceUrl: it.sourceUrl,
      link: it.link,
      lastChapter: it.lastChapter || '',
      status: it.status || '',
      matchScore: it.matchScore || 0,
    });
    // 主条目保留匹配度最高的那份元数据（sources 不能被覆盖掉）
    if ((it.matchScore || 0) > (g.matchScore || 0)) {
      const keepSources = g.sources;
      Object.assign(g, it, { sources: keepSources });
    }
    // 补全缺失字段
    for (const f of ['cover', 'intro', 'author', 'lastChapter', 'status', 'wordCount']) {
      if (!g[f] && it[f]) g[f] = it[f];
    }
  }
  return groups.map((g) => {
    g.sourceCount = g.sources.length;
    return g;
  });
}

/**
 * 把「列表规则」解析成节点数组（书源里的 bookList / chapterList 用）。
 * 列表规则几乎总是 CSS，但为了兼容也接受 XPath 与「以 $ 开头的 JSONPath」——
 * 后两者在这里返回不了节点，交给调用方退回 itemPick 逐个抽。
 * @returns {{nodes: Array, json: *}}  nodes 为空且 json 非空表示走 JSON 列表
 */
function nodesOf(body, rule) {
  const s = String(rule || '').trim();
  if (!s) return { nodes: [], json: null };
  if (/^\$[.[]/.test(s) || /^jsonpath:/i.test(s)) {
    const data = parseJsonSafe(body);
    if (data === undefined) return { nodes: [], json: null };
    const vals = jsonPathEval(data, jsonPathTokens(stripPrefix(s, 'jsonpath')));
    return { nodes: [], json: vals.length ? vals : null };
  }
  if (engineOf(s) === 'xpath') {
    const r = xpathNodes(body, stripPrefix(s, 'xpath'));
    return { nodes: r.kind === 'node' ? r.nodes : [], json: null };
  }
  const { sel } = splitCssField(s);
  return { nodes: sel ? select(parse(body), sel) : [], json: null };
}

module.exports = {
  engineOf, pick, pickAll, scoreItem, rank, aggregate,
  similarity, normalize, splitAlternatives, nodesOf,
  // 供测试直接调用
  _byRegex: byRegex, _byRegexAll: byRegexAll,
  _byXPath: byXPath, _byXPathAll: byXPathAll,
  _byJsonPath: byJsonPath, _byJsonPathAll: byJsonPathAll,
  _byCss: byCss, _byCssAll: byCssAll,
};
