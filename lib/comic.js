'use strict';
/**
 * 漫画解析：CBZ/CBT/ZIP（图片顺序即页序）与 PDF（逐页渲染为图片）。
 * 零第三方依赖：ZIP 复用 lib/zip.js；PDF 图片为逐页提取内嵌图像。
 */
const path = require('path');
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

/**
 * 极简 PDF 解析：仅提取页面内嵌的 DCTDecode(JPEG) / JPXDecode 图像流，
 * 以及 FlateDecode 的原始位图。扫描版漫画绝大多数是逐页 JPEG，可完整还原。
 */
function readComicPdf(buf) {
  const text = buf.toString('latin1');
  const images = [];

  // 逐页收集：先按 /Type /Page 切分，再取其资源引用到的图片对象
  const objRe = /(\d+)\s+(\d+)\s+obj([\s\S]*?)endobj/g;
  const objs = new Map();
  let m;
  while ((m = objRe.exec(text))) {
    objs.set(Number(m[1]), { start: m.index, body: m[3], bodyStart: m.index + m[0].indexOf(m[3]) });
  }

  // 找到所有含图像流的对象：<< ... /Subtype /Image ... >> stream ... endstream
  const imgRe = /<<([\s\S]{0,2000}?)\/Subtype\s*\/Image([\s\S]{0,2000}?)>>\s*stream\r?\n/g;
  let im;
  while ((im = imgRe.exec(text))) {
    const dict = (im[1] || '') + (im[2] || '');
    const streamStart = im.index + im[0].length;
    const endIdx = text.indexOf('endstream', streamStart);
    if (endIdx < 0) continue;

    const filter = (/\/Filter\s*\/(\w+)/.exec(dict) || [])[1] || '';
    const width = Number((/\/Width\s+(\d+)/.exec(dict) || [])[1] || 0);
    const height = Number((/\/Height\s+(\d+)/.exec(dict) || [])[1] || 0);
    const len = Number((/\/Length\s+(\d+)/.exec(dict) || [])[1] || 0);
    const end = len && streamStart + len <= endIdx ? streamStart + len : endIdx;

    let data = buf.slice(streamStart, end);
    // 去掉流末尾的换行
    while (data.length && (data[data.length - 1] === 0x0a || data[data.length - 1] === 0x0d)) {
      data = data.slice(0, data.length - 1);
    }
    if (!data.length) continue;

    if (filter === 'DCTDecode') {
      images.push({ data, ext: '.jpg', width, height });
    } else if (filter === 'JPXDecode') {
      images.push({ data, ext: '.jp2', width, height });
    } else if (filter === 'FlateDecode') {
      // 灰度/RGB 位图，交给上层按需解码；此处仅记录
      images.push({ data, ext: '', width, height, flate: true });
    }
  }

  if (!images.length) {
    throw new Error('该 PDF 未包含可直接提取的图片页（可能是矢量文本型 PDF）');
  }

  // 过滤掉尺寸过小的装饰性图像（图标、条码）
  const pages = images.filter((i) => {
    if (!i.width || !i.height) return true;
    return i.width >= 200 && i.height >= 200;
  });

  return {
    kind: 'pdf',
    pages: (pages.length ? pages : images),
  };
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

module.exports = { readComicZip, readComicPdf, detectKind, supportedExt, naturalCmp, isImage };
