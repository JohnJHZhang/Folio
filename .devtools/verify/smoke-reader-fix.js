'use strict';
/* v1.9.0 #5 验收：无正文 → 不残留空白阅读器 + 有提示；正常书 → 仍能打开且顶栏可见 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const { app, BrowserWindow } = require('electron');
app.setPath('userData', path.join(os.homedir(), 'Library/Application Support/Folio'));
require('../../main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function log(name, ok, extra) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
}

app.whenReady().then(async () => {
  await sleep(2500);
  const w = BrowserWindow.getAllWindows()[0];
  const js = (c) => w.webContents.executeJavaScript(c, true);
  try {
    await js(`window.__E__=[];window.addEventListener('error',e=>window.__E__.push(e.message));0`);

    // 夹具：真实 txt 导入，保证有正文
    const txtPath = path.join(__dirname, '../fixtures/测试书.txt');
    const hasTxt = fs.existsSync(txtPath);

    // 1. 无正文条目
    {
      const r = await js(`(async () => {
        await window.folio.saveIndex({ version: 3, books: [
          { id:'net-1', title:'网络下载的书', author:'某人', type:'book', format:'EPUB',
            addedAt: 2000, relPath:'books/net-1.epub', sizeLabel:'2.1 MB' }
        ], shelves: [], sources: [] });
        await window.S.load();
        window.S.state.query = '网络';
        window.App.goto('search');
        await new Promise(r => setTimeout(r, 250));
        const row = document.querySelector('#searchBody [data-id]');
        row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        await new Promise(r => setTimeout(r, 800));
        return {
          readerOn: document.getElementById('reader').classList.contains('on'),
          overflow: document.body.style.overflow,
          toast: (document.querySelector('.toast, #toast') || {}).textContent || '',
        };
      })()`);
      log('无正文双击不再停留空白阅读器', r.readerOn === false, JSON.stringify(r));
      log('body 滚动已恢复', !r.overflow, 'overflow=' + JSON.stringify(r.overflow));
    }

    // 2. 正常 txt 书仍可打开，顶栏可见
    if (hasTxt) {
      const r = await js(`(async () => {
        const r0 = await window.folio.importBook(${JSON.stringify(txtPath)});
        if (!r0.ok) return { importErr: r0.error };
        /*
         * importBook 只落盘 + 解析，不写索引 —— 写索引是渲染层 LIB.importPaths
         * 的职责（走 S.upsertBook）。这里显式补上，模拟真实导入链路。
         */
        const book = r0.data.book || r0.data;
        window.S.upsertBook(book);
        window.App.goto('library');
        await new Promise(r2 => setTimeout(r2, 300));
        window.LIB.render();
        window.LIB.openItem(book.id);
        await new Promise(r2 => setTimeout(r2, 900));
        const bar = document.getElementById('rdBar');
        return {
          readerOn: document.getElementById('reader').classList.contains('on'),
          barHidden: bar.classList.contains('hide'),
          closeVisible: !!document.getElementById('rdClose'),
          chTitle: (document.getElementById('rdChTitle')||{}).textContent,
          textLen: ((document.getElementById('rdText')||{}).textContent || '').length,
          chapters: (window.S.state.chapters || []).length,
        };
      })()`);
      log('正常书仍可打开阅读器', r.readerOn === true, JSON.stringify({ on: r.readerOn, ch: r.chapters }));
      log('顶栏打开时立即可见', r.barHidden === false, JSON.stringify({ hidden: r.barHidden }));
      log('正文已加载', r.textLen > 0, 'textLen=' + r.textLen);

      // 3. 打开后 4 秒（超过 3.2s 自动隐藏）顶栏应已隐藏，移动鼠标应恢复
      {
        const r2 = await js(`(async () => {
          await new Promise(r2 => setTimeout(r2, 3600));
          const bar = document.getElementById('rdBar');
          const hiddenAfter = bar.classList.contains('hide');
          document.getElementById('reader').dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
          await new Promise(r2 => setTimeout(r2, 120));
          return { hiddenAfter, shownAfter: !bar.classList.contains('hide') };
        })()`);
        log('有正文时自动隐藏仍生效', r2.hiddenAfter === true, JSON.stringify(r2));
        log('移动鼠标可唤回顶栏', r2.shownAfter === true, JSON.stringify(r2));
      }
    }

    // 4. 关闭后可再次打开（顶栏 hide 残留检查）
    {
      const r = await js(`(async () => {
        window.RD.close();
        await new Promise(r2 => setTimeout(r2, 150));
        const b = window.S.books().find(x => !x.private);
        if (!b) return { skip: true };
        window.RD.open(b.id);
        await new Promise(r2 => setTimeout(r2, 700));
        const bar = document.getElementById('rdBar');
        return { on: document.getElementById('reader').classList.contains('on'), barHidden: bar.classList.contains('hide') };
      })()`);
      if (!r.skip) log('重开后顶栏不残留隐藏态', r.on && !r.barHidden, JSON.stringify(r));
    }

    {
      const errs = await js(`window.__E__`);
      log('无未捕获运行时错误', !errs.length, JSON.stringify(errs));
    }
  } catch (e) { console.error('FATAL', e); }
  const fails = results.filter((x) => !x.ok).length;
  console.log(`\n===== ${results.length - fails}/${results.length} PASS =====`);
  app.exit(fails ? 1 : 0);
});
