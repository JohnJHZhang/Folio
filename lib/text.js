'use strict';
/**
 * 纯文本处理：编码嗅探（UTF-8 / UTF-16 / GBK-GB18030）、章节切分、字数统计。
 */

function sniffDecode(buf) {
  // BOM
  if (buf.length > 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(buf), encoding: 'UTF-16LE' };
  }
  if (buf.length > 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(buf), encoding: 'UTF-16BE' };
  }
  if (buf.length > 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(buf.subarray(3)), encoding: 'UTF-8' };
  }
  try {
    const t = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return { text: t, encoding: 'UTF-8' };
  } catch (_) {
    try {
      return { text: new TextDecoder('gb18030').decode(buf), encoding: 'GB18030' };
    } catch (_e) {
      return { text: buf.toString('latin1'), encoding: 'Latin-1' };
    }
  }
}

const CHAPTER_RE = new RegExp(
  '^[\\s　]*(?:' +
  '第[零一二三四五六七八九十百千万两0-9]+[章节回卷篇集部幕话]' +
  '|Chapter\\s+\\d+' +
  '|CHAPTER\\s+\\d+' +
  '|[Ss]ection\\s+\\d+' +
  '|序章|楔子|引子|前言|序言|序$|后记|尾声|终章|番外' +
  ')[^\\n]{0,40}$',
  'm'
);

function splitChapters(text) {
  const norm = String(text || '').replace(/\r\n?/g, '\n');
  const lines = norm.split('\n');
  const marks = [];
  lines.forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    if (t.length > 40) return;
    if (CHAPTER_RE.test(t)) marks.push({ line: i, title: t });
  });

  // 标记过少或过密则视为无章节结构（按非空行数衡量，避免短篇被误判）
  const nonEmpty = lines.filter((l) => l.trim()).length;
  if (marks.length < 2 || marks.length > Math.max(3, nonEmpty * 0.62)) {
    return [{ title: '', text: norm.trim() }];
  }

  const chapters = [];
  const head = lines.slice(0, marks[0].line).join('\n').trim();
  if (head.length > 80) chapters.push({ title: '开始', text: head });

  marks.forEach((m, idx) => {
    const end = idx + 1 < marks.length ? marks[idx + 1].line : lines.length;
    const body = lines.slice(m.line + 1, end).join('\n').trim();
    if (body.length === 0 && idx + 1 === marks.length) return;
    chapters.push({ title: m.title, text: body });
  });
  return chapters.length ? chapters : [{ title: '', text: norm.trim() }];
}

/**
 * 字数统计：CJK 按字计，其余按词计。
 */
function countWords(text) {
  const s = String(text || '');
  const cjk = (s.match(/[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
  const words = (s.replace(/[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ')
    .match(/[A-Za-z0-9_']+/g) || []).length;
  return cjk + words;
}

module.exports = { sniffDecode, splitChapters, countWords };
