'use strict';
/*
 * v1.10.0 #4 验收（真实主进程，隔离 userData）
 *   书架 / 有声书 / 漫画 / 收藏 / 隐私空间 各自要有模块内搜索，
 *   且只过滤本模块内容，互不串味、不打网络。
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const { app, BrowserWindow } = require('electron');

const UD = path.join(os.tmpdir(), 'volumen-smoke-local-' + process.pid);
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

function seed() {
  fs.mkdirSync(P('books'), { recursive: true });
  const now = Date.now();
  const books = [
    { id: 'b-alpha', type: 'book', format: 'EPUB', title: '三体', author: '刘慈欣',
      words: 200000, favorite: true, lastReadAt: now, progress: 0.3 },
    { id: 'b-beta', type: 'book', format: 'EPUB', title: 'Dark Forest', author: 'Cixin Liu',
      words: 180000, favorite: false, lastReadAt: now, progress: 0.6 },
    { id: 'b-gamma', type: 'book', format: 'PDF', title: '设计模式', author: 'Gamma',
      words: 90000, favorite: true, lastReadAt: 0, progress: 0 },
    { id: 'a-delta', type: 'audiobook', format: 'MULTI', title: '有声三体', author: '播讲者',
      words: 0, favorite: false, lastReadAt: now, progress: 0.1,
      tracks: [{ title: 't1', rel: 'audio/t1.wav' }] },
    { id: 'a-eps', type: 'audio', format: 'MP3', title: '单集音频', author: '',
      words: 0, favorite: false, lastReadAt: 0, progress: 0 },
    { id: 'c-zeta', type: 'comic', format: 'CBZ', title: '漫画三体', author: '',
      words: 0, favorite: true, lastReadAt: 0, progress: 0,
      comic: { dir: 'comics/c-zeta', pageCount: 20 } },
    { id: 'b-hidden', type: 'book', format: 'EPUB', title: '隐私之书', author: 'X',
      words: 1000, favorite: true, lastReadAt: now, progress: 0.2, private: true },
  ];
  for (const b of books) {
    fs.writeFileSync(P('books', b.id + '.json'),
      JSON.stringify({ id: b.id, chapters: [{ title: 'c', text: 'x' }], savedAt: now }));
  }
  fs.mkdirSync(P('audio'), { recursive: true });
  fs.writeFileSync(P('audio', 't1.wav'), Buffer.alloc(1024));
  const idx = { version: 3, books, shelves: [], sources: [], settings: { language: 'zh' } };
  fs.writeFileSync(P('index.json'), JSON.stringify(idx, null, 2));
}

app.whenReady().then(async () => {
  await sleep(2200);
  const w = BrowserWindow.getAllWindows()[0];
  const js = (c) => w.webContents.executeJavaScript(c, true);

  try {
    await js('window.__ERR__=[];window.addEventListener("error",e=>window.__ERR__.push(e.message));0');
    seed();
    /* 种完数据让渲染进程重新读索引，而不是刷新页面（刷新会丢 __ERR__ 收集器） */
    await js(`(async () => {
      await window.S.load();
      document.querySelectorAll('.nav-item').forEach((n) => {
        if (n.dataset.view === 'library') n.click();
      });
      return 1;
    })()`);
    await sleep(1200);

    const q = (view) => `(async () => {
      const w = (ms) => new Promise(r => setTimeout(r, ms));
      window.App.goto(${JSON.stringify(view)});
      await w(360);
      return 1;
    })()`;

    /* ---------- 1. 五类模块都显示搜索框 ---------- */
    for (const [view, label] of [
      ['library', '书架'], ['audiobooks', '有声书'], ['comics', '漫画'],
      ['favorites', '收藏'], ['privacy', '隐私空间'],
    ]) {
      await js(q(view));
      const r = await js(`(() => {
        const b = document.querySelector('#tbSearch');
        const i = document.querySelector('#tbSearchInput');
        const vis = !!b && !b.classList.contains('hide') && b.offsetParent !== null;
        return { vis, ph: i ? i.placeholder : '' };
      })()`);
      log(`#4 ${label}有模块内搜索框`, r.vis, `placeholder="${r.ph}"`);
      log(`#4 ${label}占位文案已本地化`, r.ph.length > 0 && !r.ph.includes('search.'),
        r.ph.slice(0, 20));
    }

    /* ---------- 2. 不该出现的模块没有搜索框 ---------- */
    for (const [view, label] of [['home', '首页'], ['recent', '最近阅读'], ['settings', '设置'], ['sources', '功能管理']]) {
      await js(q(view));
      const r = await js(`(() => {
        const b = document.querySelector('#tbSearch');
        return !!b && !b.classList.contains('hide') && b.offsetParent !== null;
      })()`);
      log(`#4 ${label}不显示模块内搜索`, r === false);
    }

    /* ---------- 3. 书架内搜索只过滤书架 ---------- */
    {
      await js(q('library'));
      const r = await js(`(async () => {
        const w = (ms) => new Promise(r => setTimeout(r, ms));
        const inp = document.querySelector('#tbSearchInput');
        const before = window.S.filtered().length;
        inp.value = '三体';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        await w(420);
        const after = window.S.filtered().map(b => b.title);
        return { before, after, view: window.S.state.view,
                 localQ: window.S.state.localQuery.library,
                 globalQ: window.S.state.query };
      })()`);
      log('#4 书架搜索能过滤出结果',
        r.after.length === 1 && r.after[0] === '三体', JSON.stringify(r.after));
      log('#4 书架搜索写入 localQuery', r.localQ === '三体', r.localQ);
      log('#4 书架搜索不污染全局 query', r.globalQ === '', `global="${r.globalQ}"`);
      log('#4 关键词只在书架生效（未跳转搜索模块）', r.view === 'library', r.view);
    }

    /* ---------- 4. 切到别的模块，关键词互不影响 ---------- */
    {
      const r = await js(`(async () => {
        const w = (ms) => new Promise(r => setTimeout(r, ms));
        window.App.goto('comics');
        await w(400);
        const comicsTitles = window.S.filtered().map(b => b.title);
        const inpVal = document.querySelector('#tbSearchInput').value;
        window.App.goto('library');
        await w(400);
        const inpBack = document.querySelector('#tbSearchInput').value;
        const libTitles = window.S.filtered().map(b => b.title);
        return { comicsTitles, inpVal, inpBack, libTitles };
      })()`);
      log('#4 漫画模块不受书架关键词影响',
        r.inpVal === '' && r.comicsTitles.length === 1 && r.comicsTitles[0] === '漫画三体',
        `input="${r.inpVal}" list=${JSON.stringify(r.comicsTitles)}`);
      log('#4 回到书架关键词仍在', r.inpBack === '三体' && r.libTitles.length === 1,
        `input="${r.inpBack}" list=${JSON.stringify(r.libTitles)}`);
    }

    /* ---------- 5. 有声书 / 漫画 / 收藏 / 隐私空间各自的搜索 ---------- */
    {
      const r = await js(`(async () => {
        const w = (ms) => new Promise(r => setTimeout(r, ms));
        const search = async (view, kw) => {
          window.App.goto(view);
          await w(360);
          const inp = document.querySelector('#tbSearchInput');
          inp.value = kw;
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          await w(400);
          return window.S.filtered().map(b => b.title);
        };
        return {
          audioAll: await search('audiobooks', ''),
          audioHit: await search('audiobooks', '单集'),
          comicHit: await search('comics', '三体'),
          comicMiss: await search('comics', '设计'),
          favAll: await search('favorites', ''),
          favHit: await search('favorites', '设计'),
          privHit: await search('privacy', '隐私'),
        };
      })()`);
      log('#4 有声书搜「单集」命中单集音频',
        r.audioHit.length === 1 && r.audioHit[0] === '单集音频', JSON.stringify(r.audioHit));
      log('#4 有声书未搜索时含 2 项',
        r.audioAll.length === 2, JSON.stringify(r.audioAll));
      log('#4 漫画搜「三体」命中', r.comicHit.length === 1, JSON.stringify(r.comicHit));
      log('#4 漫画搜「设计」不命中（不串到书架）',
        r.comicMiss.length === 0, JSON.stringify(r.comicMiss));
      log('#4 收藏搜「设计」只命中收藏项',
        r.favHit.length === 1 && r.favHit[0] === '设计模式', JSON.stringify(r.favHit));
      log('#4 隐私空间内可搜到自己移入的书',
        r.privHit.length === 1 && r.privHit[0] === '隐私之书', JSON.stringify(r.privHit));
      log('#4 隐私书不出现在书架搜索',
        !r.favAll.includes('隐私之书'), JSON.stringify(r.favAll));
    }

    /* ---------- 6. 清空按钮 ---------- */
    {
      const r = await js(`(async () => {
        const w = (ms) => new Promise(r => setTimeout(r, ms));
        window.App.goto('library');
        await w(360);
        const inp = document.querySelector('#tbSearchInput');
        inp.value = 'zzz-no-hit';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        await w(400);
        const empty = window.S.filtered().length;
        const clrVisible = !document.querySelector('#tbSearchClear').classList.contains('hide');
        document.querySelector('#tbSearchClear').click();
        await w(400);
        return { empty, clrVisible, after: window.S.filtered().length,
                 val: inp.value, q: window.S.state.localQuery.library };
      })()`);
      log('#4 无命中时列表为空', r.empty === 0);
      log('#4 有输入时显示清空按钮', r.clrVisible);
      log('#4 清空按钮恢复全部结果', r.after === 3, `after=${r.after}`);
      log('#4 清空按钮同步清掉关键词', r.val === '' && r.q === '', `val="${r.val}" q="${r.q}"`);
    }

    /* ---------- 7. 空态文案不误导 ---------- */
    {
      const r = await js(`(async () => {
        const w = (ms) => new Promise(r => setTimeout(r, ms));
        window.App.goto('library');
        await w(360);
        const inp = document.querySelector('#tbSearchInput');
        inp.value = 'zzz-no-hit';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        await w(420);
        const body = document.querySelector('#libBody');
        const h = body ? body.querySelector('h3') : null;
        const txt = h ? h.textContent.trim() : '';
        document.querySelector('#tbSearchClear').click();
        await w(300);
        return { txt };
      })()`);
      log('#4 搜不到时提示「没有内容」而非「书架空的」',
        /没有内容|没有匹配|没有找到/.test(r.txt) && !/还是空/.test(r.txt), r.txt);
    }

    /* ---------- 8. 无 JS 运行时错误 ---------- */
    {
      const errs = await js('window.__ERR__ || []');
      log('#4 全程无运行时错误', !errs || errs.length === 0, JSON.stringify(errs || []).slice(0, 120));
    }
  } catch (e) {
    fail += 1;
    console.log('FAIL  #4 脚本异常 — ' + (e && e.stack || e));
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (_) {}
  app.exit(fail ? 1 : 0);
});
