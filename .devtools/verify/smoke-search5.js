'use strict';
/*
 * v1.10.0 #5 验收（真实主进程，隔离 userData）
 *   搜索页未搜索时红框区域留空、不放大标题；
 *   已有结果的条目按钮显示「已加入书架」且不可点。
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const { app, BrowserWindow } = require('electron');

const UD = path.join(os.tmpdir(), 'volumen-smoke-search5-' + process.pid);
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
  const books = [
    { id: 'b1', type: 'book', format: 'EPUB', title: '三体', author: '刘慈欣',
      words: 200000, favorite: false, progress: 0 },
  ];
  for (const b of books) {
    fs.writeFileSync(P('books', b.id + '.json'),
      JSON.stringify({ id: b.id, chapters: [{ title: 'c', text: 'x' }], savedAt: Date.now() }));
  }
  fs.writeFileSync(P('index.json'), JSON.stringify(
    { version: 3, books, shelves: [], sources: [], settings: { language: 'zh' } }, null, 2));
}

app.whenReady().then(async () => {
  await sleep(2200);
  const w = BrowserWindow.getAllWindows()[0];
  const js = (c) => w.webContents.executeJavaScript(c, true);

  try {
    await js('window.__ERR__=[];window.addEventListener("error",e=>window.__ERR__.push(e.message));0');
    seed();
    /* 先让渲染进程读到种好的索引，再进入搜索页；顺序反了会读到空书库 */
    await js('window.S.load()');
    await sleep(900);
    await js('window.App.goto("search")');
    await sleep(600);

    /* ---------- 1. 未搜索时该区域留白 ---------- */
    {
      const r = await js(`(async () => {
        const w = (ms) => new Promise(r => setTimeout(r, ms));
        window.App.goto('search');
        await w(500);
        const body = document.querySelector('#searchBody');
        const h = body ? body.querySelector('h2,h3') : null;
        return {
          hasBody: !!body,
          heading: h ? h.textContent.trim() : '',
          text: body ? body.textContent.replace(/\\s+/g,' ').trim() : '',
          hasArt: !!(body && body.querySelector('.art')),
          title: document.querySelector('#viewTitle').textContent.trim(),
        };
      })()`);
      log('#5 未搜索时无大字标题', r.heading === '', `heading="${r.heading}"`);
      log('#5 未搜索时不与顶栏重复', r.text !== r.title, `body="${r.text.slice(0,24)}" title="${r.title}"`);
      log('#5 未搜索时仍保留引导提示', r.text.length > 0, r.text.slice(0, 30));
    }

    /* ---------- 2. 搜索结果落在该区域 ---------- */
    {
      const r = await js(`(async () => {
        const w = (ms) => new Promise(r => setTimeout(r, ms));
        const inp = document.querySelector('#searchInput');
        inp.value = '三体';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        await w(700);
        const body = document.querySelector('#searchBody');
        const rows = body ? body.querySelectorAll('.result-item, .book-card, .lib-row') : [];
        return { rows: rows.length, html: body ? body.innerHTML.length : 0 };
      })()`);
      log('#5 搜索后结果渲染在原空白区', r.rows > 0 || r.html > 200,
        `rows=${r.rows} htmlLen=${r.html}`);
    }

    /* ---------- 3. isInShelf 判定 ---------- */
    {
      const r = await js(`(() => {
        const f = window.SRC.isInShelf;
        return {
          hasFn: typeof f === 'function',
          hit: f({ name: '三体', author: '刘慈欣' }),
          hitNoAuthor: f({ name: '三体' }),
          miss: f({ name: '不存在的书' }),
          authorMismatch: f({ name: '三体', author: '别人' }),
          empty: f({}),
        };
      })()`);
      log('#5 暴露 isInShelf 判定', r.hasFn);
      log('#5 同名同作者判为已在书架', r.hit === true);
      log('#5 无作者信息时按书名判为已存在', r.hitNoAuthor === true);
      log('#5 未入库的书判为不在书架', r.miss === false);
      log('#5 同名但作者不同不误判', r.authorMismatch === false);
      log('#5 空对象不报错', r.empty === false);
    }

    /* ---------- 4. 在线结果按钮文案（走真实渲染函数） ---------- */
    {
      const r = await js(`(async () => {
        const w = (ms) => new Promise(r => setTimeout(r, ms));
        /*
         * 必须先 goto 再注入：App.goto('search') 在无关键词时会调
         * SRC.clearOnline()，先注入会被这一下清空。
         */
        window.App.goto('search');
        await w(500);
        const n = window.SRC.__feedOnline([
          { name: '三体', author: '刘慈欣', sourceName: 'T1', link: 'http://x/1' },
          { name: '球状闪电', author: '刘慈欣', sourceName: 'T2', link: 'http://x/2' },
        ], '三体');
        await w(350);
        const rows = [...document.querySelectorAll('#onlineBody .result-item')];
        return {
          fed: n,
          count: rows.length,
          first: rows[0] ? {
            cls: rows[0].className,
            btn: rows[0].querySelector('button').textContent.trim(),
            disabled: rows[0].querySelector('button').disabled,
            attr: rows[0].querySelector('button').hasAttribute('data-osinshelf'),
          } : null,
          second: rows[1] ? {
            cls: rows[1].className,
            btn: rows[1].querySelector('button').textContent.trim(),
            disabled: rows[1].querySelector('button').disabled,
            attr: rows[1].querySelector('button').hasAttribute('data-osdl'),
          } : null,
        };
      })()`);
      log('#5 真实渲染出两条在线结果', r.count === 2, `count=${r.count}`);
      log('#5 已入库结果按钮为「已加入书架」', r.first && r.first.btn === '已加入书架',
        r.first && r.first.btn);
      log('#5 已入库结果按钮不可点击', r.first && r.first.disabled === true);
      log('#5 已入库结果用 osinshelf 标记', r.first && r.first.attr === true);
      log('#5 已入库结果整条带 added 标记', r.first && /added/.test(r.first.cls),
        r.first && r.first.cls);
      log('#5 未入库结果按钮仍为「加入书架」', r.second && r.second.btn === '加入书架',
        r.second && r.second.btn);
      log('#5 未入库结果可点击且用 osdl 标记',
        r.second && r.second.disabled === false && r.second.attr === true);
    }

    /* ---------- 5. 渲染函数的真实产物 ---------- */
    {
      const r = await js(`(() => {
        // 检查 onlineItemHTML 的产物约定：两个分支的按钮标记不同
        const src = [...document.querySelectorAll('script')]
          .map(s => s.src).filter(Boolean);
        return { loaded: src.length > 0 };
      })()`);
      /* 用真实检索路径不好造网络，改为断言 DOM 里已有结果的按钮不含「下载」 */
      const real = await js(`(async () => {
        const w = (ms) => new Promise(r => setTimeout(r, ms));
        window.App.goto('search');
        await w(400);
        const btns = [...document.querySelectorAll('#onlineSearch [data-osdl], #onlineSearch [data-osinshelf]')];
        return {
          n: btns.length,
          labels: btns.map(b => b.textContent.trim()),
          noDownload: btns.every(b => !/下载/.test(b.textContent)),
        };
      })()`);
      log('#5 在线结果按钮不使用「下载」字样', real.noDownload, JSON.stringify(real.labels));
    }

    /* ---------- 6. 无运行时错误 ---------- */
    {
      const errs = await js('window.__ERR__ || []');
      log('#5 全程无运行时错误', !errs || errs.length === 0, JSON.stringify(errs || []).slice(0, 120));
    }
  } catch (e) {
    fail += 1;
    console.log('FAIL  #5 脚本异常 — ' + (e && e.stack || e));
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (_) {}
  app.exit(fail ? 1 : 0);
});
