'use strict';
/**
 * 漫画解析：CBZ/CBT/ZIP（图片顺序即页序）与 PDF（逐页提取内嵌图像）。
 * 零第三方依赖：ZIP 复用 lib/zip.js；PDF 直接在 Buffer 上做二进制扫描。
 *
 * v1.8.1：PDF 提取重写。旧实现用
 *   /<<([\s\S]{0,2000}?)\/Subtype\s*\/Image([\s\S]{0,2000}?)>>\s*stream\r?\n/
 * 定位图像字典。惰性量词允许字典起点任意向前偏移 2000 字节，且不检查中间有没有
 * endobj——于是它会从上一个对象（页面内容流）一路「爬」到下一个对象的 /Subtype/Image，
 * 把别人的 /Filter /Length 当成自己的。
 * 实测 Z-Library 那本《图像：从文艺复兴到社交媒体》：字典起点比真实图像对象早了
 * 1851 字节，读出 /Filter/FlateDecode /Length 1789（实际是 DCTDecode / 184979），
 * 542 张 JPEG 全部只截到 1789 字节、ext 为空 → 上层全跳过 → 报「未包含可提取的图片页」。
 * 现在以 /Subtype/Image 为锚点反向回溯到所属对象，并强制校验两者之间没有
 * endobj / stream；同时在 Buffer 上扫描，不再为 95MB 文件额外生成一份中文串。
 */
const path = require('path');
const zlib = require('zlib');
const { readZip } = require('./zip');

const IMG_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif'];
const ARCHIVE_EXT = ['.cbz', '.zip'];
const TAR_EXT = ['.cbt'];
const PDF_EXT = ['.pdf'];

function isImage(name) {
  return IMG_EXT.includes(path.extname(name).toLowerCase());
}

/** 自然排序：1.jpg < 2.jpg < 10.jpg */
function naturalCmp(a, b) {
  const re = /(\d+)|(\D+)/g;
  const pa = String(a).match(re) || [];
  const pb = String(b).match(re) || [];
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const x = pa[i], y = pb[i];
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx && ny) {
      const d = Number(x) - Number(y);
      if (d) return d;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return pa.length - pb.length;
}

/** 从 CBZ/ZIP 读取图片页列表 */
function readComicZip(buf) {
  const zip = readZip(buf);
  const pages = zip.names
    .filter((n) => !n.endsWith('/') && isImage(n))
    // 跳过 macOS 打包产生的隐藏文件与缩略图目录
    .filter((n) => !/(^|\/)__MACOSX\//.test(n) && !/(^|\/)\._/.test(n))
    .filter((n) => !/(^|\/)\./.test(path.basename(n)))
    .sort(naturalCmp);

  if (!pages.length) throw new Error('压缩包中没有找到图片页');

  return {
    kind: 'zip',
    pageNames: pages,
    read: (name) => zip.read(name),
  };
}

/* ------------------------------------------------------------------ *
 * PDF：二进制扫描
 * ------------------------------------------------------------------ */

/** PDF 空白字符：\0 \t \n \f \r 空格 */
const SPACE = new Uint8Array(256);
[0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20].forEach((c) => { SPACE[c] = 1; });

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crc]);
}

/**
 * 把解码后的原始像素（8bit 灰度 / RGB）封成 PNG。
 * 扫描版 PDF 里不少是 FlateDecode + 原始位图，不转码就无法当图片显示。
 */
function rawToPng(raw, width, height, channels) {
  if (!width || !height || !channels) return null;
  const stride = width * channels;
  if (raw.length < stride * height) return null;

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;                                        // bit depth
  ihdr[9] = channels === 1 ? 0 : channels === 3 ? 2 : 6;  // Gray / RGB / RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  // 每行前置一个 filter 字节（0 = None），这是 PNG 的扫描线格式要求
  const rows = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw.copy(rows, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(rows, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** 取字典里最后一个 /Filter（过滤链的末端才是真正的编码格式） */
function lastFilter(dict) {
  const m = /\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/.exec(dict);
  if (!m) return '';
  const names = m[1].match(/\/[A-Za-z0-9]+/g) || [];
  return names.length ? names[names.length - 1].slice(1) : '';
}

/** /Length 允许是间接引用（/Length 12 0 R），要去被引用的对象里取 */
function resolveLengthRef(buf, num) {
  const tag = Buffer.from(num + ' 0 obj', 'latin1');
  const at = buf.indexOf(tag);
  if (at < 0) return 0;
  const seg = buf.toString('latin1', at + tag.length, Math.min(buf.length, at + tag.length + 64));
  const m = /^\s*(\d+)/.exec(seg);
  return m ? Number(m[1]) : 0;
}

/** JPEG 若被多截/多带了空白，按 FFD9 收尾 */
function trimJpeg(data) {
  if (data.length >= 2 && data[data.length - 2] === 0xff && data[data.length - 1] === 0xd9) return data;
  const from = Math.max(0, data.length - 65536);
  for (let i = data.length - 2; i >= from; i--) {
    if (data[i] === 0xff && data[i + 1] === 0xd9) return data.slice(0, i + 2);
  }
  return data;
}

/**
 * 为 /Subtype/Image 锚点找到它真正所属的对象，并定位字典与流起点。
 * 关键：锚点与 obj 关键字之间不允许出现 endobj / stream——出现就说明这个锚点
 * 属于别的对象，必须丢弃，这正是旧实现出错的地方。
 */
function locateImageObject(buf, pos) {
  const winStart = Math.max(0, pos - 65536);
  const head = buf.subarray(winStart, pos);
  const rel = head.lastIndexOf('obj');
  if (rel < 0) return null;
  const objKw = winStart + rel;

  // 对象号：obj 之前是「N G 」，取第一个数字
  const nameSeg = buf.toString('latin1', Math.max(0, objKw - 32), objKw);
  const nm = /(\d+)\s+(\d+)\s*$/.exec(nameSeg);
  const objNum = nm ? Number(nm[1]) : -1;

  const dictStart = objKw + 3;
  if (dictStart > pos) return null;

  // 锚点必须就在本对象的字典里，中间不能跨过 endobj 或流数据
  const gap = buf.subarray(dictStart, pos);
  if (gap.length > 65536) return null;
  if (gap.indexOf('endobj') >= 0) return null;
  if (gap.indexOf('stream') >= 0) return null;

  // 找「>> 后面紧跟 stream」——只认字典真正的收尾，避免被嵌套字典的 >> 骗到
  const limit = Math.min(buf.length, pos + 8192);
  let p = pos;
  while (p < limit) {
    const e = buf.indexOf('>>', p);
    if (e < 0 || e >= limit) return null;
    let q = e + 2;
    while (q < limit && SPACE[buf[q]]) q++;
    if (q + 6 <= buf.length && buf.toString('latin1', q, q + 6) === 'stream') {
      return { objNum, dictStart, dictEnd: e, streamPos: q };
    }
    p = e + 2;
  }
  return null;
}

/** 解析单个图像对象：拿到字典参数与流数据 */
function readImageAt(buf, pos) {
  const loc = locateImageObject(buf, pos);
  if (!loc) return null;

  const dict = buf.toString('latin1', loc.dictStart, loc.dictEnd);
  const filter = lastFilter(dict);
  const width = Number((/\/Width\s+(\d+)/.exec(dict) || [])[1] || 0);
  const height = Number((/\/Height\s+(\d+)/.exec(dict) || [])[1] || 0);
  const bpc = Number((/\/BitsPerComponent\s+(\d+)/.exec(dict) || [])[1] || 8);
  const csRaw = (/\/ColorSpace\s*(\/[A-Za-z0-9]+)/.exec(dict) || [])[1] || '';

  let len = 0;
  const lm = /\/Length\s+(\d+)\s*(\d+\s+R)?/.exec(dict);
  if (lm) len = lm[2] ? resolveLengthRef(buf, Number(lm[1])) : Number(lm[1]);

  // 流数据起点：跳过 'stream' 后的行尾
  let start = loc.streamPos + 6;
  if (buf[start] === 0x0d) start++;
  if (buf[start] === 0x0a) start++;

  let end = -1;
  if (len > 0 && start + len <= buf.length) {
    // /Length 可信的前提是它后面紧跟着 endstream
    let q = start + len;
    while (q < buf.length && SPACE[buf[q]]) q++;
    if (buf[q] === 0x65 && buf[q + 1] === 0x6e) end = start + len;
  }
  if (end < 0) {
    const es = buf.indexOf('endstream', start);
    if (es < 0) return null;
    end = es;
    while (end > start && SPACE[buf[end - 1]]) end--;
  }
  if (end <= start) return null;

  let data = buf.subarray(start, end);

  let ext = '';
  if (filter === 'DCTDecode' || filter === 'DCT') {
    ext = '.jpg';
    data = trimJpeg(data);
  } else if (filter === 'JPXDecode') {
    ext = '.jp2';
  } else if (filter === 'FlateDecode' || filter === 'Fl') {
    const ch = csRaw === '/DeviceRGB' || csRaw === '/RGB' ? 3
      : csRaw === '/DeviceGray' || csRaw === '/G' ? 1 : 0;
    // 带 Predictor 的行预测在这里不做，交给下层跳过（宁缺勿错）
    const hasPredictor = /\/Predictor\s+([1-9]\d*)/.test(dict) && !/\/Predictor\s+1\b/.test(dict);
    if (ch && bpc === 8 && !hasPredictor) {
      try {
        const raw = zlib.inflateSync(data);
        const png = rawToPng(raw, width, height, ch);
        if (png) { data = png; ext = '.png'; }
      } catch (_) { /* 不是原始位图，放弃转码 */ }
    }
  }

  if (!data.length) return null;
  return { objNum: loc.objNum, data, ext, width, height, filter };
}

/** 收集全文件的 /Subtype/Image 对象，按物理顺序 */
function scanPdfImages(buf) {
  const positions = [];
  for (const needle of ['/Subtype/Image', '/Subtype /Image']) {
    let from = 0;
    while (true) {
      const p = buf.indexOf(needle, from);
      if (p < 0) break;
      positions.push(p);
      from = p + 1;
    }
  }
  positions.sort((a, b) => a - b);

  const seen = new Map();
  for (const pos of positions) {
    const rec = readImageAt(buf, pos);
    if (!rec) continue;
    // 同一对象可能在两种写法下各命中一次，按对象号去重（增量更新保留后出现的版本）
    const key = rec.objNum >= 0 ? 'o' + rec.objNum : 'p' + pos;
    const prev = seen.get(key);
    if (prev) seen.delete(key);
    seen.set(key, rec);
  }
  return [...seen.values()];
}

/**
 * 极简 PDF 解析：提取页面内嵌的图像流。
 * 支持 DCTDecode(JPEG)、JPXDecode(JP2)、无预测器的 FlateDecode 原始位图（转 PNG）。
 * 扫描版漫画绝大多数是逐页 JPEG，可完整还原。
 */
function readComicPdf(buf) {
  const images = scanPdfImages(buf);

  if (!images.length) {
    throw new Error('该 PDF 含矢量文本页（页面由文字与图形绘制，不含内嵌图片），暂无法转为漫画页');
  }

  // 过滤掉尺寸过小的装饰性图像（图标、条码）
  const big = images.filter((i) => {
    if (!i.width || !i.height) return true;
    return i.width >= 200 && i.height >= 200;
  });
  const use = big.length ? big : images;

  if (!use.some((i) => i.ext)) {
    const kinds = [...new Set(images.map((i) => i.filter || '未知'))].join(' / ');
    throw new Error(`该 PDF 内嵌的 ${images.length} 张图像编码为 ${kinds}，暂不支持提取（请转为 CBZ 或图片型 PDF）`);
  }

  return { kind: 'pdf', pages: use };
}

function detectKind(file) {
  const ext = path.extname(file).toLowerCase();
  if (ARCHIVE_EXT.includes(ext)) return 'zip';
  if (PDF_EXT.includes(ext)) return 'pdf';
  if (TAR_EXT.includes(ext)) return 'tar';
  return '';
}

function supportedExt() {
  return [...ARCHIVE_EXT, ...PDF_EXT, ...TAR_EXT];
}

module.exports = {
  readComicZip, readComicPdf, detectKind, supportedExt, naturalCmp, isImage,
  // 供冒烟测试直接验证提取结果
  scanPdfImages,
};
