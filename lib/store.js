'use strict';
/**
 * 磁盘层：资料库目录、书籍索引、正文分片、封面、壁纸。
 * 所有数据落在 <appData>/Folio/library 下，用户可整体备份/迁移。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let ROOT = '';
const DIRS = ['books', 'text', 'covers', 'audio', 'wallpapers', 'avatars', 'tmp', 'fonts', 'comics'];

function init(root) {
  ROOT = root;
  for (const d of DIRS) fs.mkdirSync(path.join(ROOT, d), { recursive: true });
  return ROOT;
}
function root() { return ROOT; }
function p(...a) { return path.join(ROOT, ...a); }

function hashId(s) {
  return crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 16);
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}
function writeJson(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

/* ---------- 索引 ---------- */
const INDEX = () => p('index.json');
function loadIndex() {
  return readJson(INDEX(), { version: 3, books: [], shelves: [], sources: [], settings: null });
}
function saveIndex(idx) { writeJson(INDEX(), idx); }

/* ---------- 正文 ---------- */
function saveBookText(bookId, chapters) {
  const file = p('books', bookId + '.json');
  writeJson(file, { id: bookId, chapters, savedAt: Date.now() });
  return file;
}
function loadBookText(bookId) {
  return readJson(p('books', bookId + '.json'), null);
}
function deleteBookText(bookId) {
  try { fs.unlinkSync(p('books', bookId + '.json')); } catch (_) {}
}

/** 删除某本书的封面（扩展名不定，按 id 前缀扫一遍） */
function deleteCover(bookId) {
  let n = 0;
  try {
    for (const f of fs.readdirSync(p('covers'))) {
      if (f.replace(/\.[^.]+$/, '') === String(bookId)) {
        try { fs.unlinkSync(p('covers', f)); n++; } catch (_) {}
      }
    }
  } catch (_) {}
  return n;
}

/* ---------- 封面 ---------- */
function saveCover(bookId, buffer, ext = '.jpg') {
  const clean = (ext || '.jpg').toLowerCase().replace(/[^a-z0-9.]/g, '') || '.jpg';
  const rel = path.join('covers', bookId + clean);
  fs.writeFileSync(p(rel), buffer);
  return rel;
}
function coverUrl(rel) {
  if (!rel) return '';
  const abs = path.isAbsolute(rel) ? rel : p(rel);
  if (!existsPath(abs)) return '';
  // 统一使用根相对路径（folio-file:///<rel>）
  return 'folio-file:///' + encodeURI(path.relative(ROOT, abs).split(path.sep).join('/'));
}

/* ---------- 壁纸 ---------- */
function saveWallpaper(buffer, ext) {
  const id = hashId(buffer.length + ':' + Date.now());
  const clean = (ext || '.jpg').toLowerCase().replace(/[^a-z0-9.]/g, '') || '.jpg';
  const rel = path.join('wallpapers', id + clean);
  fs.writeFileSync(p(rel), buffer);
  return rel;
}

function existsPath(f) {
  try { return fs.statSync(f).isFile(); } catch (_) { return false; }
}

/* ---------- 音频 ---------- */
function importAudio(srcPath) {
  const ext = path.extname(srcPath).toLowerCase();
  const st = fs.statSync(srcPath);
  const id = hashId(srcPath + st.size + st.mtimeMs);
  const name = id + ext;
  fs.copyFileSync(srcPath, p('audio', name));
  return { rel: path.join('audio', name), size: st.size };
}

/* ---------- 文本 ---------- */
function importText(srcPath) {
  const ext = path.extname(srcPath).toLowerCase() || '.txt';
  const st = fs.statSync(srcPath);
  const id = hashId(srcPath + st.size + st.mtimeMs);
  const name = id + ext;
  fs.copyFileSync(srcPath, p('text', name));
  return { rel: path.join('text', name), size: st.size };
}

/* ---------- 字体 ---------- */
const FONT_EXT = ['.ttf', '.otf', '.ttc', '.woff', '.woff2'];
const FONT_META = () => p('fonts', 'fonts.json');

/** 读字体元数据表：{ [rel]: { name, family, size, addedAt } } */
function fontMeta() { return readJson(FONT_META(), {}); }
function saveFontMeta(m) { writeJson(FONT_META(), m); }

function importFont(srcPath) {
  const ext = path.extname(srcPath).toLowerCase();
  if (!FONT_EXT.includes(ext)) throw new Error('Unsupported font format: ' + ext);
  const st = fs.statSync(srcPath);
  const maxBytes = 40 * 1024 * 1024;
  if (st.size > maxBytes) throw new Error('Font file too large (max 40 MB)');
  const id = hashId(srcPath + st.size + st.mtimeMs);
  const name = id + ext;
  fs.copyFileSync(srcPath, p('fonts', name));
  const rel = 'fonts/' + name;
  const family = 'FolioFont_' + id;
  const display = path.basename(srcPath).replace(/\.[^.]+$/, '');
  // 记录原始文件名，UI 才能显示可读名字（磁盘上仍是哈希名，避免重名冲突）
  const meta = fontMeta();
  meta[rel] = { name: display, file: path.basename(srcPath), family, size: st.size, addedAt: Date.now() };
  saveFontMeta(meta);
  return { rel, name: display, file: path.basename(srcPath), size: st.size, family };
}

/** 列出已导入字体：磁盘扫描 + 元数据补名，缺失元数据的用哈希名兜底 */
function listFonts() {
  const dir = p('fonts');
  let files = [];
  try { files = fs.readdirSync(dir); } catch (_) {}
  const meta = fontMeta();
  return files
    .filter((n) => FONT_EXT.includes(path.extname(n).toLowerCase()))
    .map((n) => {
      const rel = 'fonts/' + n;
      const m = meta[rel] || {};
      const family = m.family || 'FolioFont_' + n.replace(/\.[^.]+$/, '');
      return {
        rel,
        url: fileUrl(rel),
        name: m.name || n.replace(/\.[^.]+$/, ''),
        file: m.file || n,
        family,
        size: m.size || 0,
      };
    });
}

function deleteFont(rel) {
  if (!rel) return false;
  const abs = path.isAbsolute(rel) ? rel : p(rel);
  // 只允许删除 fonts 目录内的文件
  if (!path.normalize(abs).startsWith(path.normalize(p('fonts')))) return false;
  let ok = false;
  try { fs.unlinkSync(abs); ok = true; } catch (_) { ok = false; }
  if (ok) {
    const meta = fontMeta();
    delete meta[String(rel).split(path.sep).join('/')];
    saveFontMeta(meta);
  }
  return ok;
}

/* ---------- 漫画 ---------- */
function comicDir(comicId) {
  const d = p('comics', comicId);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
function writeComicPage(comicId, index, buffer, ext = '.jpg') {
  const d = comicDir(comicId);
  const clean = (ext || '.jpg').toLowerCase().replace(/[^a-z0-9.]/g, '') || '.jpg';
  const name = String(index).padStart(5, '0') + clean;
  fs.writeFileSync(path.join(d, name), buffer);
  return 'comics/' + comicId + '/' + name;
}
function deleteComicDir(comicId) {
  try { fs.rmSync(p('comics', comicId), { recursive: true, force: true }); return true; } catch (_) { return false; }
}
function fileUrl(rel) {
  if (!rel) return '';
  return 'folio-file:///' + encodeURI(String(rel).split(path.sep).join('/'));
}

/* ---------- 磁盘占用 ---------- */
function diskUsage() {
  let total = 0, files = 0;
  (function walk(d) {
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
    for (const e of list) {
      const fp = path.join(d, e.name);
      if (e.isDirectory()) walk(fp);
      else { try { total += fs.statSync(fp).size; files++; } catch (_) {} }
    }
  })(ROOT);
  return { total, files };
}

function clearTemp() {
  const d = p('tmp');
  let n = 0;
  try {
    for (const f of fs.readdirSync(d)) { try { fs.unlinkSync(path.join(d, f)); n++; } catch (_) {} }
  } catch (_) {}
  return n;
}

module.exports = {
  init, root, p, hashId, readJson, writeJson,
  loadIndex, saveIndex,
  saveBookText, loadBookText, deleteBookText, deleteCover,
  saveCover, coverUrl, saveWallpaper, existsPath,
  importAudio, importText, diskUsage, clearTemp, INDEX,
  importFont, deleteFont, listFonts, comicDir, writeComicPage, deleteComicDir, fileUrl,
};
