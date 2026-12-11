'use strict';
/* v1.9.0 #4 复现：走真实 LIB.importPaths 导入后，书架 / 图书 / 有声书是否显示 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const { app, BrowserWindow } = require('electron');
app.setPath('userData', path.join(os.homedir(), 'Library/Application Support/Folio'));
require('../../main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function log(n, ok, x) { results.push({ n, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); }

app.whenReady().then(async () => {
  await sleep(2500);
  const w = BrowserWindow.getAllWindows()[0];
  const js = (c) => w.webContents.executeJavaScript(c, true);
  try {
    await js(`window.__E__=[];window.addEventListener('error',e=>window.__E__.push(e.message));0`);
    const FIX = path.join(__dirname, '../fixtures');
    const txt = path.join(FIX, '测试书.txt');
    const epub = path.join(FIX, 'sample.epub');
    const cbz = path.join(FIX, 'sample.cbz');
    const pdf = path.join(FIX, 'sample.pdf');
    const wav = path.join(FIX, 'audiobook/01 第1章.wav');

    // 清空起始状态
    await js(`(async () => {
      await window.folio.saveIndex({ version: 3, books: [], shelves: [], sources: [] });
      await window.S.load();
      window.S.state.view = 'library';
      window.LIB.render();
    })()`);

    // 1. 逐类走 importPaths（真实导入链路，无返回值，直接写索引）
    {
      const r = await js(`(async () => {
        const snap = () => window.S.books().length;
        const step = async (file, before) => {
          await window.LIB.importPaths([file]);
          return window.S.books().length - before;
        };
        let n = snap();
        const dBook = await step(${JSON.stringify(txt)}, n); n += dBook;
        const dEpub = await step(${JSON.stringify(epub)}, n); n += dEpub;
        const dComic = await step(${JSON.stringify(cbz)}, n); n += dComic;
        const dAudio = await step(${JSON.stringify(wav)}, n); n += dAudio;
        return {
          counts: { book: dBook, epub: dEpub, comic: dComic, audio: dAudio },
          indexBooks: window.S.books().length,
          types: window.S.books().map(b => ({ t: b.type, k: window.U.typeKey(b), title: b.title })),
        };
      })()`);
      log('importPaths 各类均写入索引', r.counts.book === 1 && r.counts.epub === 1 && r.counts.comic === 1 && r.counts.audio === 1, JSON.stringify(r.counts));
      log('索引里确有 4 条', r.indexBooks === 4, 'n=' + r.indexBooks);
      console.log('   类型分布:', JSON.stringify(r.types));
    }

    // 2. 书架视图应显示非漫画、非隐私的条目
    {
      const r = await js(`(() => {
        window.S.state.view = 'library';
        window.S.state.shelfId = null;
        window.S.state.settings.filterType = 'all';
        window.App.goto('library');
        const list = window.S.filtered();
        const body = document.getElementById('libBody');
        return {
          ids: list.map(b => b.title),
          domRows: body.querySelectorAll('[data-id]').length,
          empty: !!body.querySelector('.empty'),
        };
      })()`);
      log('书架只显示图书（排除漫画与音频）', r.ids.length === 2, JSON.stringify(r.ids));
      log('书架 DOM 有对应行', r.domRows === 2, 'rows=' + r.domRows);
      log('书架非空态', r.empty === false, 'empty=' + r.empty);
    }

    // 3. 漫画视图
    {
      const r = await js(`(() => {
        window.App.goto('comics');
        const list = window.S.filtered();
        const body = document.getElementById('cmBody');
        return { ids: list.map(b => b.title), rows: body.querySelectorAll('[data-id]').length };
      })()`);
      log('漫画视图显示 1 条', r.rows === 1, JSON.stringify(r));
    }

    // 4. 有声书视图
    {
      const r = await js(`(() => {
        window.App.goto('audiobooks');
        const list = window.S.filtered();
        const body = document.getElementById('libBody');
        return { ids: list.map(b => b.title + '/' + b.type), rows: body.querySelectorAll('[data-id]').length };
      })()`);
      log('有声书视图显示 1 条', r.rows === 1, JSON.stringify(r));
    }

    // 5. 有声书导入（importAudiobook）后立即可见
    {
      const r = await js(`(async () => {
        const before = window.S.books().length;
        await window.LIB.importPaths([${JSON.stringify(path.join(FIX, 'audiobook/02 第2章.wav'))}], 'audiobook');
        const added = window.S.books().length - before;
        window.App.goto('audiobooks');
        const list = window.S.filtered();
        const body = document.getElementById('libBody');
        return {
          added,
          titles: list.map(b => b.title + '/' + b.type),
          rows: body.querySelectorAll('[data-id]').length,
        };
      })()`);
      log('有声书导入后立即可见', r.added === 1 && r.rows >= 1, JSON.stringify(r));
    }

    // 6. 最近阅读 / 收藏不含新增（无阅读记录）
    {
      const r = await js(`(() => {
        window.App.goto('favorites');
        const fav = window.S.filtered().length;
        window.App.goto('recent');
        const rec = window.S.filtered().length;
        return { fav, rec };
      })()`);
      log('收藏为空（未收藏）', r.fav === 0, 'fav=' + r.fav);
      log('最近阅读为空（未读）', r.rec === 0, 'rec=' + r.rec);
    }

    {
      const errs = await js(`window.__E__`);
      log('无未捕获运行时错误', !errs.length, JSON.stringify(errs));
    }
  } catch (e) { console.error('FATAL', e); }
  const f = results.filter(x => !x.ok).length;
  console.log(`\n===== ${results.length - f}/${results.length} PASS =====`);
  app.exit(f ? 1 : 0);
});
