'use strict';
/**
 * EPUB 解析：提取元数据（标题/作者/封面）、目录与正文纯文本。
 */
const path = require('path');
const { readZip } = require('./zip');

function decodeEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

function stripTags(html) {
  let s = String(html || '');
  s = s.replace(/<\?xml[\s\S]*?\?>/gi, '');
  s = s.replace(/<!DOCTYPE[\s\S]*?>/gi, '');
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/<head[\s\S]*?<\/head>/gi, '');
  // 段落与换行语义
  s = s.replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|blockquote|section)>/gi, '\n\n');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeEntities(s);
  s = s.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

function parseEpub(buf) {
  const zip = readZip(buf);
  const container = zip.readText('META-INF/container.xml') || '';
  const m = container.match(/full-path="([^"]+)"/i);
  const opfPath = m ? m[1] : zip.names.find((n) => n.toLowerCase().endsWith('.opf'));
  if (!opfPath) throw new Error('EPUB 缺少 OPF 文件');
  const opf = zip.readText(opfPath) || '';
  const base = path.posix.dirname(opfPath) === '.' ? '' : path.posix.dirname(opfPath) + '/';

  const pick = (tag) => {
    const re = new RegExp('<(?:dc:)?' + tag + '[^>]*>([\\s\\S]*?)<\\/(?:dc:)?' + tag + '>', 'i');
    const hit = opf.match(re);
    return hit ? decodeEntities(hit[1]).trim() : '';
  };

  const title = pick('title') || '未命名书籍';
  const author = pick('creator') || '';
  const publisher = pick('publisher') || '';
  const language = pick('language') || '';
  const description = stripTags(pick('description'));
  // 出版日期：dc:date 可能是 2021 / 2021-05 / 2021-05-18 / 20210518，统一抽出四位年份
  const rawDate = pick('date') || '';
  const yearMatch = rawDate.match(/(1[5-9]\d{2}|20\d{2}|21\d{2})/);
  const year = yearMatch ? Number(yearMatch[1]) : 0;

  // manifest: id -> {href, type}
  const manifest = new Map();
  const itemRe = /<item\b[^>]*>/gi;
  let it;
  while ((it = itemRe.exec(opf))) {
    const tag = it[0];
    const id = (tag.match(/\bid="([^"]*)"/i) || [])[1];
    const href = (tag.match(/\bhref="([^"]*)"/i) || [])[1];
    const type = (tag.match(/\bmedia-type="([^"]*)"/i) || [])[1] || '';
    const props = (tag.match(/\bproperties="([^"]*)"/i) || [])[1] || '';
    if (id && href) manifest.set(id, { href: decodeEntities(href), type, props });
  }

  // 封面
  let coverBuf = null, coverExt = '.jpg';
  const coverIdMatch = opf.match(/<meta[^>]*name="cover"[^>]*content="([^"]+)"/i);
  let coverItem = coverIdMatch ? manifest.get(coverIdMatch[1]) : null;
  if (!coverItem) {
    for (const [, v] of manifest) {
      if (/\bcover-image\b/.test(v.props)) { coverItem = v; break; }
    }
  }
  if (!coverItem) {
    for (const [id, v] of manifest) {
      if (v.type.startsWith('image/') && /cover/i.test(id + v.href)) { coverItem = v; break; }
    }
  }
  if (coverItem) {
    const p = base + decodeURIComponent(coverItem.href).replace(/^\.\//, '');
    coverBuf = zip.read(p) || zip.read(coverItem.href);
    coverExt = path.posix.extname(coverItem.href).toLowerCase() || '.jpg';
  }

  // spine 顺序
  const spineIds = [];
  const refRe = /<itemref\b[^>]*idref="([^"]*)"/gi;
  let rf;
  while ((rf = refRe.exec(opf))) spineIds.push(rf[1]);

  const chapters = [];
  for (const id of spineIds) {
    const item = manifest.get(id);
    if (!item || !/html|xml/.test(item.type)) continue;
    const p = base + decodeURIComponent(item.href).replace(/^\.\//, '');
    let html = zip.readText(p);
    if (html == null) html = zip.readText(item.href);
    if (!html) continue;
    // 章节标题：第一个 h1/h2/h3 或 title
    const h = html.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i);
    let text = stripTags(html);
    if (text.length < 4) continue;
    const heading = h ? stripTags(h[1]).slice(0, 80) : '';
    // 去掉与章节标题重复的首行，避免阅读页标题重影
    if (heading) {
      const firstLine = text.split('\n').map((x) => x.trim()).filter(Boolean)[0] || '';
      if (firstLine && (firstLine === heading || heading.startsWith(firstLine) && firstLine.length > 3)) {
        text = text.split('\n').filter((x, i) => i > text.split('\n').indexOf(firstLine)).join('\n').trim();
      }
    }
    chapters.push({ title: heading, text });
  }

  // 目录：nav 或 ncx 的标题作为章节名补全
  const tocTitles = [];
  const ncxItem = [...manifest.values()].find((v) => /ncx/.test(v.type) || /toc\.ncx$/i.test(v.href));
  if (ncxItem) {
    const ncx = zip.readText(base + decodeURIComponent(ncxItem.href).replace(/^\.\//, '')) || '';
    const tRe = /<text[^>]*>([\s\S]*?)<\/text>/gi;
    let t;
    while ((t = tRe.exec(ncx))) {
      const v = stripTags(t[1]);
      if (v) tocTitles.push(v);
    }
  }
  chapters.forEach((c, i) => {
    if (!c.title && tocTitles[i]) c.title = tocTitles[i];
    if (!c.title) c.title = `第 ${i + 1} 节`;
  });

  return {
    title, author, publisher, language, description, year,
    chapters,
    cover: coverBuf ? { buffer: coverBuf, ext: coverExt } : null,
  };
}

module.exports = { parseEpub, stripTags, decodeEntities };
