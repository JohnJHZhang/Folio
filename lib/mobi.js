'use strict';
/**
 * MOBI / AZW3 解析（自研，无第三方依赖）。
 *
 * MOBI 长在 Palm Database（.pdb）里：
 *   PDB 头 78 字节 → 记录表（每条 8 字节：偏移 + 属性）→ 记录 0 是 PalmDOC 头
 *   记录 0 的 16 字节 PalmDOC 头 → MOBI 头（魔数 'MOBI'）→ 可选 EXTH 元数据
 *   正文从 `textRecordOffset` 指定的记录开始，逐条解压后拼接
 *
 * 压缩方式：
 *   1 = 无压缩
 *   2 = PalmDOC LZ77（最常见的 MOBI）
 *   17480 = HUFF/CDIC（需要字典，暂不支持，会明确报错）
 *
 * AZW3（KF8）用的是同一种容器，正文是 XHTML 片段，解压后按标签切章节即可。
 */

const PALMDOC_MAGIC = 'TEXtREAd';

/** 读 PDB 记录表，返回每条记录的 Buffer */
function readRecords(buf) {
  if (buf.length < 86) throw new Error('文件过小，不是有效的 MOBI');
  // PDB 头里 name[32] + attributes... 记录数在偏移 76（2 字节）
  const numRecords = buf.readUInt16BE(76);
  if (numRecords < 2 || numRecords > 65535) throw new Error('MOBI 记录数异常');
  const tableOffset = 78;
  if (buf.length < tableOffset + numRecords * 8) throw new Error('MOBI 记录表被截断');

  const offsets = [];
  for (let i = 0; i < numRecords; i += 1) {
    offsets.push(buf.readUInt32BE(tableOffset + i * 8));
  }
  const records = [];
  for (let i = 0; i < numRecords; i += 1) {
    const start = offsets[i];
    const end = i + 1 < numRecords ? offsets[i + 1] : buf.length;
    if (start >= buf.length || end > buf.length || end < start) {
      throw new Error('MOBI 记录偏移越界');
    }
    records.push(buf.subarray(start, end));
  }
  return records;
}

/**
 * PalmDOC LZ77 解压。
 * 逐字节读，遇到 0x00-0x08 是「回溯复制」，0x09-0x7F 是字面量，
 * 0x80-0xBF 是「两字节距离」的长度编码，0xC0-0xFF 是空格 + 字符。
 */
function palmDocDecompress(input) {
  const out = [];
  let i = 0;
  while (i < input.length) {
    const c = input[i];
    i += 1;
    if (c === 0) {
      out.push(0);
    } else if (c <= 8) {
      // 回溯：取后面 c 个字节作为字面量
      for (let k = 0; k < c && i < input.length; k += 1) {
        out.push(input[i]); i += 1;
      }
    } else if (c <= 0x7f) {
      out.push(c);
    } else if (c <= 0xbf) {
      if (i >= input.length) break;
      const c2 = input[i]; i += 1;
      const pair = (c << 8) | c2;
      const dist = (pair >> 3) & 0x07ff;
      const len = (pair & 0x07) + 3;
      if (!dist) continue;
      for (let k = 0; k < len; k += 1) {
        const src = out.length - dist;
        if (src < 0) break;
        out.push(out[src]);
      }
    } else {
      // 0xC0-0xFF：空格 + (c ^ 0x80)
      out.push(0x20);
      out.push(c ^ 0x80);
    }
  }
  return Buffer.from(out);
}

/** 解析 MOBI 头（在记录 0 里，紧跟 16 字节 PalmDOC 头之后） */
function parseMobiHeader(rec0) {
  const info = {
    compression: rec0.readUInt16BE(0),
    textLength: rec0.readUInt32BE(4),
    textRecordCount: rec0.readUInt16BE(8),
    textRecordSize: rec0.readUInt16BE(10),
    textEncoding: 1252,
    title: '',
    author: '',
    description: '',
    language: '',
    publisher: '',
    isbn: '',
    fullNameOffset: 0,
    fullNameLen: 0,
    exth: {},
  };

  // MOBI 头从偏移 16 开始，魔数 'MOBI'
  const mobiOffset = 16;
  if (rec0.length < mobiOffset + 8 || rec0.toString('latin1', mobiOffset, mobiOffset + 4) !== 'MOBI') {
    return info; // 老纯 PalmDOC，没有 MOBI 头，只有正文
  }
  const headerLen = rec0.readUInt32BE(mobiOffset + 4);
  info.textEncoding = rec0.readUInt32BE(mobiOffset + 12);
  // 首个非书签记录号在 mobiOffset + 64（相对 MOBI 头起点）
  if (rec0.length >= mobiOffset + 84) {
    info.firstNonBookIndex = rec0.readUInt32BE(mobiOffset + 64) || 0;
  }
  // 全名偏移 / 长度（在 MOBI 头 + 68 / + 72，相对记录 0 起点）
  if (rec0.length >= mobiOffset + 76) {
    const fullNameOffset = rec0.readUInt32BE(mobiOffset + 68);
    const fullNameLen = rec0.readUInt32BE(mobiOffset + 72);
    info.fullNameOffset = fullNameOffset;
    info.fullNameLen = fullNameLen;
    if (fullNameOffset && fullNameLen && fullNameOffset + fullNameLen <= rec0.length) {
      info.title = rec0.toString('utf8', fullNameOffset, fullNameOffset + fullNameLen).replace(/\0.*$/, '');
    }
  }
  // EXTH 头：通常紧跟在 MOBI 头之后（mobiOffset + headerLen）。
  // 但也见过把 full name 排在 EXTH 前面的写法，所以两处都探一下。
  const exthCandidates = [mobiOffset + headerLen];
  if (info.fullNameOffset && info.fullNameLen) {
    exthCandidates.push(info.fullNameOffset + info.fullNameLen);
  }
  for (const off of exthCandidates) {
    if (off > 0 && rec0.length > off + 12 && rec0.toString('latin1', off, off + 4) === 'EXTH') {
      parseExth(rec0, off, info);
      break;
    }
  }
  return info;
}

/** EXTH 是「记录类型 + 长度 + 数据」的三元组序列 */
function parseExth(buf, base, info) {
  const count = buf.readUInt32BE(base + 4);
  let p = base + 12;
  for (let i = 0; i < count && p + 8 <= buf.length; i += 1) {
    const type = buf.readUInt32BE(p);
    const len = buf.readUInt32BE(p + 4);
    if (len < 8 || p + len > buf.length) break;
    const data = buf.subarray(p + 8, p + len);
    const asStr = () => data.toString('utf8').replace(/\0+$/, '').trim();
    switch (type) {
      case 100: info.author = asStr(); break;
      case 101: info.publisher = asStr(); break;
      case 103: info.description = asStr(); break;
      case 104: info.isbn = asStr(); break;
      case 524: info.language = asStr(); break;
      case 503: info.title = info.title || asStr(); break;
      default: break;
    }
    info.exth[type] = asStr();
    p += len;
  }
}

/** 把 HTML 片段切成纯文本段落 */
function htmlToText(html) {
  return String(html)
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 从 HTML 里按 <h1>/<h2>/<h3> 或 <mbp:pagebreak> 切章节，切不出来就整本一章 */
function splitHtmlChapters(html) {
  const text = String(html);
  const marks = [];
  const re = /<h([1-3])[^>]*>([\s\S]*?)<\/h\1>|<mbp:pagebreak[^>]*\/?>/gi;
  let m;
  while ((m = re.exec(text))) {
    marks.push({ index: m.index, title: m[2] ? htmlToText(m[2]).slice(0, 80) : '' });
  }
  if (marks.length < 2) return null;

  const chapters = [];
  for (let i = 0; i < marks.length; i += 1) {
    const end = i + 1 < marks.length ? marks[i + 1].index : text.length;
    const body = htmlToText(text.slice(marks[i].index, end));
    if (body) {
      chapters.push({ title: marks[i].title || `第 ${chapters.length + 1} 节`, text: body });
    }
  }
  return chapters.length ? chapters : null;
}

/**
 * 主入口：解析 MOBI / AZW3 的 Buffer。
 * @returns {{title,author,publisher,language,description,year,intro,chapters:Array<{title,text}>,cover}}
 */
function parseMobi(buf) {
  const records = readRecords(buf);
  const rec0 = records[0];
  if (!rec0 || rec0.length < 16) throw new Error('MOBI 头记录缺失');

  const info = parseMobiHeader(rec0);

  if (info.compression === 17480) {
    throw new Error('该 MOBI 使用 HUFF/CDIC 压缩，暂不支持；请先用 Calibre 转换为 EPUB');
  }
  if (info.compression !== 1 && info.compression !== 2) {
    throw new Error(`未知的 MOBI 压缩方式：${info.compression}`);
  }

  // 正文记录区间：从 1 开始（记录 0 是头），到 firstNonBookIndex 之前
  const start = 1;
  const endIdx = info.firstNonBookIndex && info.firstNonBookIndex > start
    ? info.firstNonBookIndex
    : records.length;
  const parts = [];
  for (let i = start; i < endIdx && i < records.length; i += 1) {
    const rec = records[i];
    if (!rec || !rec.length) continue;
    try {
      parts.push(info.compression === 2 ? palmDocDecompress(rec) : rec);
    } catch (_) {
      /* 单条记录坏了跳过，不要让整本失败 */
    }
  }
  let raw = Buffer.concat(parts);
  if (info.textLength && raw.length > info.textLength) raw = raw.subarray(0, info.textLength);

  // 编码：65001 = UTF-8，1252 = windows-1252
  const encoding = info.textEncoding === 65001 ? 'utf8' : 'latin1';
  let html = raw.toString(encoding);
  // 部分老 MOBI 用 0x00 填充尾部
  html = html.replace(/\0+$/, '');

  let chapters = splitHtmlChapters(html);
  let intro = info.description || '';
  if (!chapters) {
    const text = htmlToText(html);
    // 切不出来就按空行分段，交给上层再切章节
    chapters = [{ title: info.title || '正文', text }];
    if (!intro) intro = text.slice(0, 300);
  }
  if (!chapters.length) throw new Error('MOBI 正文为空');

  // 封面：EXTH 201 指向的记录号，或 firstImageIndex
  let cover = null;
  const coverIndex = Number(info.exth[201] || 0);
  if (coverIndex > 0 && records[coverIndex]) {
    cover = sniffImage(records[coverIndex]);
  }

  return {
    title: info.title || '',
    author: info.author || '',
    publisher: info.publisher || '',
    language: info.language || '',
    description: intro,
    intro,
    year: 0,
    chapters,
    cover,
  };
}

/** 从二进制里嗅探图片类型（MOBI 的封面记录通常就是裸 JPEG/PNG） */
function sniffImage(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8) return { buffer: b, ext: 'jpg' };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { buffer: b, ext: 'png' };
  if (b.toString('latin1', 0, 4) === 'GIF8') return { buffer: b, ext: 'gif' };
  return null;
}

/** 是否是可解析的 MOBI 文件（按魔数判断，不只看扩展名） */
function looksLikeMobi(buf) {
  if (!buf || buf.length < 86) return false;
  // PDB type/creator 在偏移 60；标准 MOBI 是 'BOOKMOBI'，纯 PalmDOC 是 'TEXtREAd'。
  // 但不少转换工具会把它留空，所以再看记录 0 里有没有 MOBI 魔数兜底。
  const type = buf.toString('latin1', 60, 68);
  if (type === PALMDOC_MAGIC || type.indexOf('BOOKMOBI') === 0) return true;
  try {
    const off0 = buf.readUInt32BE(78);
    const numRec = buf.readUInt16BE(76);
    if (numRec < 1 || off0 <= 0 || off0 + 24 > buf.length) return false;
    return buf.toString('latin1', off0 + 16, off0 + 20) === 'MOBI';
  } catch (_) {
    return false;
  }
}

module.exports = { parseMobi, looksLikeMobi, palmDocDecompress, htmlToText, splitHtmlChapters };
