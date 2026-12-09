'use strict';
/**
 * Legado 书源的 JS 规则执行器。
 *
 * Legado 允许任何字段规则写成 JS：
 *   <js>result</js>
 *   @js: var t = String(result||''); t.trim()
 *   <js>...</js>
 *
 * 语义（对齐 Legado 的 AnalyzeRule）：
 *   · `result` 是「上一个引擎取到的内容」，可能是字符串，也可能是节点/列表；
 *   · 整个脚本的最后一个表达式（或 return）的值就是字段值；
 *   · 脚本里可能读写 `baseUrl`、`book`、`key`、`page` 等环境变量。
 *
 * 安全边界：用 vm 跑在独立上下文里，禁 require / process / fs，
 * 只注入几个纯字符串/数字变量；超时 2s 强制中断。
 * 书源是用户主动导入的，本机执行不可避免，但至少要挡住「越权读写文件」这条路。
 */
const vm = require('vm');

const TIMEOUT_MS = 2000;

/** 判定规则是否为 JS：`<js>...</js>` 与 `@js:...` 两种写法 */
function isJsRule(rule) {
  const s = String(rule || '').trim();
  if (!s) return false;
  if (/^<js>/i.test(s) || /^<js\s/i.test(s)) return true;
  if (/^@js\s*:/i.test(s)) return true;
  return false;
}

/** 剥掉 <js> 包裹 / @js: 前缀，返回纯脚本 */
function stripJs(rule) {
  let s = String(rule || '').trim();
  const m = /^<js>([\s\S]*)<\/js>\s*$/i.exec(s);
  if (m) return m[1];
  // 没闭合的 <js> 也容错：去掉开标签就行
  if (/^<js>/i.test(s)) return s.slice(4);
  const m2 = /^@js\s*:\s*([\s\S]*)$/i.exec(s);
  if (m2) return m2[1];
  if (/^<js\s/i.test(s)) return s.replace(/^<js[^>]*>/i, '');
  return s;
}

/**
 * 让一段脚本「有返回值」。
 * 书源的 JS 通常是以表达式结尾的语句块（最后一行就是结果），
 * 直接 `vm.runInContext` 只会拿到最后一条 **语句** 的完成值，
 * 对 `var a=1; a.trim()` 这种能拿到，但对 `if(...){...}  \n a` 也能拿到，
 * 唯独 `a\n// 注释` 之后会失效。所以这里额外尝试包成函数体 + return。
 */
function toProgram(code) {
  return `(function(){ ${code}\n })()`;
}

/**
 * 执行 JS 规则。
 * @param {string} rule   原始规则文本（含 <js> 包裹或 @js: 前缀）
 * @param {*} result      `result` 变量（上一个引擎的输出）
 * @param {object} env    额外环境变量：baseUrl / key / page / book ...
 * @returns {string}      执行结果字符串；出错返回 ''
 */
function runJs(rule, result, env) {
  const code = stripJs(rule);
  if (!code.trim()) return '';
  const sandbox = Object.assign(
    {
      result,
      // Legado 里这些是常用全局量，给成字符串/数字，避免脚本里 typeof 判断失手
      baseUrl: '',
      key: '',
      page: 1,
      book: {},
      // 极小的工具集：书源脚本里最常出现的几个方法
      java: { log: () => {}, ajax: () => '' },
    },
    env || {},
    { console: { log: () => {}, warn: () => {}, error: () => {} } },
  );
  const ctx = vm.createContext(sandbox);
  const attempts = [code, toProgram(code)];
  for (const src of attempts) {
    try {
      const v = vm.runInContext(src, ctx, { timeout: TIMEOUT_MS, displayErrors: false });
      if (v === undefined || v === null) continue;
      if (Array.isArray(v)) return v.map((x) => String(x == null ? '' : x)).filter(Boolean).join('\n');
      return String(v);
    } catch (_) {
      /* 换下一种包装再试 */
    }
  }
  return '';
}

module.exports = { isJsRule, stripJs, runJs };
