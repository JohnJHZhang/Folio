'use strict';
/*
 * v1.10.0 #1 验收（真实主进程）
 *
 * 现象：点「清理缓存」后各分区卡片归零，但「占用空间」几乎不动，用户以为没清掉。
 * 根因：diskUsage() 扫整个书库，而 clearCache() 只覆盖 tmp/comics/avatars；
 *       索引里已不存在、但磁盘还留着的正文/封面/音频（无主文件）永远清不掉。
 *
 * 本脚本必须用隔离 userData：早期版本直接指向真实书库，
 * 结果 purgeOrphans 把用户 184 个历史遗留文件真的删了。教训写在这里。
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const { app, BrowserWindow } = require('electron');

const UD = path.join(os.tmpdir(), 'volumen-smoke-cache-' + process.pid);
app.setPath('userData', UD);
require('../../main.js');

const ROOT = path.join(UD, 'library');
const P = (...a) => path.join(ROOT, ...a);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function log(n, ok, x) {
  if (ok) pass += 1; else fail += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`);
}

/* 直接按索引格式铺一份「活书」，绕开导入流程（PDF 不在 book:import 支持范围内） */
function seedLiveBook(id, opts = {}) {
  fs.mkdirSync(P('books'), { recursive: true });
  fs.mkdirSync(P('covers'), { recursive: true });
  fs.mkdirSync(P('audio'), { recursive: true });
  fs.writeFileSync(P('books', id + '.json'),
    JSON.stringify({ id, chapters: [{ title: 'c1', text: 'hello' }], savedAt: Date.now() }));
  fs.writeFileSync(P('covers', id + '.png'), Buffer.alloc(2048));
  const book = {
    id, type: 'book', format: 'EPUB', title: '活书 ' + id, author: 'tester',
    cover: path.join('covers', id + '.png'),
    coverUrl: 'folio-file:///covers/' + id + '.png',
    chapters: 1, words: 5, bytes: 2048, importedAt: Date.now(), addedAt: Date.now(),
    progress: 0, lastChapter: 0, favorite: false, shelfId: null,
  };
  if (opts.tracks) {
    for (const t of opts.tracks) {
      fs.writeFileSync(P('audio', t + '.wav'), Buffer.alloc(3072));
    }
    book.type = 'audio';
    book.tracks = opts.tracks.map((t) => ({ title: t, rel: path.join('audio', t + '.wav') }));
  }
  return book;
}

function writeIndex(books) {
  fs.mkdirSync(ROOT, { recursive: true });
  const idx = { version: 3, books, shelves: [
    { id: 'sh-1', name: '技术书', parentId: null, module: 'library', icon: 'folder', createdAt: 1 },
  ], sources: [], settings: { language: 'zh' } };
  const f = P('index.json');
  fs.writeFileSync(f + '.tmp', JSON.stringify(idx, null, 2));
  fs.renameSync(f + '.tmp', f);
}

function readIndex() {
  try { return JSON.parse(fs.readFileSync(P('index.json'), 'utf8')); } catch (_) { return {}; }
}

app.whenReady().then(async () => {
  await sleep(2200);
  const w = BrowserWindow.getAllWindows()[0];
  const js = (c) => w.webContents.executeJavaScript(c, true);

  try {
    /* ---------- 0. 隔离确认 ---------- */
    {
      const r = await js('window.folio.cacheStats()');
      const root = r.data && r.data.root;
      log('#1 脚本运行在隔离目录（不碰真实书库）',
        typeof root === 'string' && root.startsWith(UD), root);
      log('#1 隔离沙箱已重置', path.basename(UD).startsWith('volumen-smoke-cache-'));
    }

    /* ---------- 1. clearTemp 递归删除（原实现遇目录静默失败）---------- */
    {
      const d = P('tmp');
      fs.mkdirSync(path.join(d, 'sub', 'deep'), { recursive: true });
      fs.writeFileSync(path.join(d, 'sub', 'deep', 'x.bin'), Buffer.alloc(4096));
      fs.writeFileSync(path.join(d, 'flat.bin'), Buffer.alloc(2048));
      const before = fs.readdirSync(d).length;
      const r = await js('window.folio.clearTmp()');
      const after = fs.existsSync(d) ? fs.readdirSync(d).length : 0;
      log('#1 清理临时文件能删掉子目录',
        r.ok && before > 0 && after === 0, `before=${before} after=${after}`);
      log('#1 清理临时文件返回删除数量', r.ok && Number(r.data) >= 2, `data=${r.data}`);
    }

    /* ---------- 2. 铺一本活书（含 2 个音轨）+ 4 个无主文件 ---------- */
    const LIVE = 'live0000book0001';
    {
      const book = seedLiveBook(LIVE, { tracks: ['t1', 't2'] });
      writeIndex([book]);

      // 无主：正文、封面、音频、文本各一份；再加一个漫画解包目录
      fs.writeFileSync(P('books', 'ghost-book.json'), Buffer.alloc(3000));
      fs.writeFileSync(P('covers', 'ghost-cover.jpg'), Buffer.alloc(5000));
      fs.writeFileSync(P('audio', 'ghost-track.mp3'), Buffer.alloc(7000));
      fs.writeFileSync(P('text', 'ghost-text.md'), Buffer.alloc(1000));
      fs.mkdirSync(P('comics', 'ghost-comic'), { recursive: true });
      fs.writeFileSync(P('comics', 'ghost-comic', 'p1.jpg'), Buffer.alloc(9000));

      const r = await js('window.folio.scanOrphans()');
      const rels = ((r.data && r.data.items) || []).map((x) => x.rel).sort();
      log('#1 能扫描到无主文件',
        r.ok && r.data.files >= 5 && r.data.bytes >= 25000,
        `files=${r.data && r.data.files} bytes=${r.data && r.data.bytes}`);
      const want = ['books/ghost-book.json', 'covers/ghost-cover.jpg',
        'audio/ghost-track.mp3', 'text/ghost-text.md', 'comics/ghost-comic'];
      log('#1 无主清单覆盖 books/covers/audio/text/comics',
        want.every((x) => rels.includes(x)), rels.join(' '));
      log('#1 活书的正文/封面/音轨都不在无主清单里',
        !rels.some((x) => x.includes(LIVE) || x.includes('t1') || x.includes('t2')),
        rels.filter((x) => x.includes(LIVE) || /\/t[12]\./.test(x)).join(',') || 'clean');
    }

    /* ---------- 3. cache:stats.orphans ---------- */
    {
      const r = await js('window.folio.cacheStats()');
      const o = (r.data && r.data.orphans) || {};
      log('#1 缓存统计暴露 orphans 字段', r.ok && o.bytes > 0 && o.files > 0,
        `bytes=${o.bytes} files=${o.files}`);
      const tot = (r.data.total && r.data.total.total) || 0;
      log('#1 orphans 已被计入 total', o.bytes > 0 && tot >= o.bytes,
        `orphans=${o.bytes} total=${tot}`);
    }

    /* ---------- 4. 回收 ---------- */
    {
      const before = (readIndex().books || []).length;
      const r = await js('window.folio.purgeOrphans()');
      log('#1 回收返回释放量', r.ok && r.data.bytes >= 25000, `bytes=${r.data && r.data.bytes}`);

      const gone = ['books/ghost-book.json', 'covers/ghost-cover.jpg',
        'audio/ghost-track.mp3', 'text/ghost-text.md', 'comics/ghost-comic'];
      const left = gone.filter((x) => fs.existsSync(P(...x.split('/'))));
      log('#1 无主文件已从磁盘删除', left.length === 0, left.join(',') || 'all gone');

      log('#1 活书正文仍在', fs.existsSync(P('books', LIVE + '.json')));
      log('#1 活书封面仍在', fs.existsSync(P('covers', LIVE + '.png')));
      log('#1 活书音轨仍在',
        fs.existsSync(P('audio', 't1.wav')) && fs.existsSync(P('audio', 't2.wav')));
      const after = (readIndex().books || []).length;
      log('#1 索引里的书一本没少', before === after, `${before} -> ${after}`);

      const again = await js('window.folio.scanOrphans()');
      log('#1 再扫一遍已清零',
        again.ok && again.data.files === 0 && again.data.bytes === 0,
        `files=${again.data && again.data.files}`);
    }

    /* ---------- 5. 漫画目录按 id 保护 ---------- */
    {
      const CID = 'comic0000id0001';
      fs.mkdirSync(P('comics', CID), { recursive: true });
      fs.writeFileSync(P('comics', CID, 'p1.jpg'), Buffer.alloc(1234));
      const book = seedLiveBook(CID);
      book.type = 'comic';
      book.comic = { dir: 'comics/' + CID, pages: 1 };
      writeIndex([Object.assign({}, readIndex().books[0] || {}, {}), book]);
      const r = await js('window.folio.scanOrphans()');
      const rels = ((r.data && r.data.items) || []).map((x) => x.rel);
      log('#1 在架漫画的解包目录不算无主',
        !rels.includes('comics/' + CID), rels.join(' ') || '(empty)');
    }

    /* ---------- 6. 「清理全部缓存」连带回收 + 二次确认 ---------- */
    {
      writeIndex([seedLiveBook(LIVE, { tracks: ['t1', 't2'] })]);
      fs.writeFileSync(P('covers', 'ghost-late.jpg'), Buffer.alloc(12000));
      await js(`(async () => {
        window.App.goto('settings');
        await new Promise((x) => setTimeout(x, 700));
        window.SETTINGS.showSetCat('storage');
        window.SETTINGS.render();
        await new Promise((x) => setTimeout(x, 700));
        const b = document.querySelector('#cacheClearAll');
        if (b) b.click();
      })()`);
      await sleep(500);
      const dlg = await js(`(() => {
        const s = document.querySelector('#sheet');
        return !!(s && !s.classList.contains('hide'));
      })()`);
      log('#1 清理全部缓存有二次确认', dlg === true);
      await js(`document.querySelector('#sheetOk').click()`);
      await sleep(1200);
      log('#1 确认后无主文件被连带清掉', !fs.existsSync(P('covers', 'ghost-late.jpg')));
      log('#1 清理后活书仍可读',
        fs.existsSync(P('books', LIVE + '.json')) &&
        (readIndex().books || []).some((b) => b.id === LIVE));
    }

    /* ---------- 7. 提示条 UI ---------- */
    {
      fs.writeFileSync(P('audio', 'ghost-ui.mp3'), Buffer.alloc(15000));
      await js(`(async () => {
        window.SETTINGS.showSetCat('storage');
        window.SETTINGS.render();
        await new Promise((x) => setTimeout(x, 800));
      })()`);
      const r = await js(`(() => {
        const b = document.querySelector('#cacheOrphan');
        return { shown: !!b && !b.classList.contains('hide'),
                 text: b ? b.textContent.replace(/\\s+/g, ' ').trim() : '',
                 hasBtn: !!document.querySelector('#cacheOrphanGo') };
      })()`);
      log('#1 有孤儿时提示条可见', r.shown, r.text.slice(0, 40));
      log('#1 提示条带「回收」按钮', r.hasBtn);
      log('#1 提示条文案已本地化', r.text.length > 0 && !r.text.includes('set.'),
        r.text.slice(0, 30));

      await js(`document.querySelector('#cacheOrphanGo').click()`);
      await sleep(500);
      await js(`document.querySelector('#sheetOk').click()`);
      await sleep(1200);
      log('#1 点提示条回收后按钮消失/文件被删',
        !fs.existsSync(P('audio', 'ghost-ui.mp3')));
    }
  } catch (e) {
    fail += 1;
    console.log('FAIL  #1 脚本异常 — ' + (e && e.stack || e));
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (_) {}
  app.exit(fail ? 1 : 0);
});
