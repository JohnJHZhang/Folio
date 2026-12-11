'use strict';
/* v1.9.0 #4：验证「导入后不显示」是否由筛选残留（分组 / 类型 / 关键词）造成 */
const path = require('path');
const os = require('os');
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
    const FIX = path.join(__dirname, '../fixtures');
    const txt = path.join(FIX, '测试书.txt');
    const epub = path.join(FIX, 'sample.epub');

    // 场景 A：书架里先选中一个分组，再导入 → 新书没有 shelfId，是否被过滤掉
    {
      const r = await js(`(async () => {
        await window.folio.saveIndex({ version: 3, books: [], shelves: [], sources: [] });
        await window.S.load();
        window.App.goto('library');
        const sh = window.S.addShelf('我的分组', null, 'library');
        window.S.state.shelfId = sh.id;
        window.LIB.render();
        await window.LIB.importPaths([${JSON.stringify(txt)}]);
        window.LIB.render();
        const list = window.S.filtered();
        const body = document.getElementById('libBody');
        return {
          shelfId: !!window.S.state.shelfId,
          booksInIndex: window.S.books().length,
          visible: list.length,
          domRows: body.querySelectorAll('[data-id]').length,
          emptyText: (body.querySelector('.empty h3') || {}).textContent || '',
        };
      })()`);
      log('[A] 分组态下导入后可见', r.visible === 1, JSON.stringify(r));
    }

    // 场景 B：类型筛选为「文本」时导入 EPUB
    {
      const r = await js(`(async () => {
        await window.folio.saveIndex({ version: 3, books: [], shelves: [], sources: [] });
        await window.S.load();
        window.App.goto('library');
        window.S.state.shelfId = null;
        window.S.state.settings.filterType = 'text';
        window.S.saveSettings();
        await window.LIB.importPaths([${JSON.stringify(epub)}]);
        window.LIB.render();
        return {
          filterType: window.S.state.settings.filterType,
          booksInIndex: window.S.books().length,
          visible: window.S.filtered().length,
        };
      })()`);
      log('[B] 类型筛选残留时导入后可见', r.visible === 1, JSON.stringify(r));
    }

    // 场景 C：搜索框残留关键词 → 导入后书架被关键词过滤
    {
      const r = await js(`(async () => {
        await window.folio.saveIndex({ version: 3, books: [], shelves: [], sources: [] });
        await window.S.load();
        window.S.state.query = '不存在的词';
        window.App.goto('library');
        await window.LIB.importPaths([${JSON.stringify(txt)}]);
        window.LIB.render();
        return {
          query: window.S.state.query,
          booksInIndex: window.S.books().length,
          visible: window.S.filtered().length,
        };
      })()`);
      log('[C] 关键词残留时导入后可见', r.visible === 1, JSON.stringify(r));
    }

    // 场景 D：在首页导入，然后切到书架
    {
      const r = await js(`(async () => {
        await window.folio.saveIndex({ version: 3, books: [], shelves: [], sources: [] });
        await window.S.load();
        window.S.state.query = '';
        window.S.state.shelfId = null;
        window.S.state.settings.filterType = 'all';
        window.S.saveSettings();
        window.App.goto('home');
        await window.LIB.importPaths([${JSON.stringify(txt)}]);
        window.App.goto('library');
        window.LIB.render();
        return { visible: window.S.filtered().length, rows: document.querySelectorAll('#libBody [data-id]').length };
      })()`);
      log('[D] 首页导入后切书架可见', r.visible === 1 && r.rows === 1, JSON.stringify(r));
    }

    // 场景 E：audio 类型不应出现在书架（v1.8.0 已让漫画独立，音频同理）
    {
      const r = await js(`(async () => {
        await window.folio.saveIndex({ version: 3, books: [
          { id:'au-1', title:'单集音频', type:'audio', addedAt:1000, format:'MP3' },
        ], shelves: [], sources: [] });
        await window.S.load();
        window.S.state.shelfId = null;
        window.S.state.settings.filterType = 'all';
        window.App.goto('library');
        return { libCount: window.S.filtered().length };
      })()`);
      log('[E] 单集音频不混入书架', r.libCount === 0, 'libCount=' + r.libCount);
    }
  } catch (e) { console.error('FATAL', e); }
  const f = results.filter(x => !x.ok).length;
  console.log(`\n===== ${results.length - f}/${results.length} PASS =====`);
  app.exit(0);
});
