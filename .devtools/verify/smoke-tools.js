'use strict';
/*
 * v1.9.0 #6 #8 #12 验收（真实主进程）
 *   #6 已导入书源只做管理，导入功能整体迁到一级页「导入新书源」
 *   #8 左侧菜单「功能管理」+ 导出书源 / 书签 / 格式转换，分二级菜单
 *   #12 搜索结果按钮文案是「加入书架」而不是「下载」
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const { app, BrowserWindow } = require('electron');
/*
 * v1.10.0：改用隔离 userData。
 * 旧版指向真实 Folio/Volumen 目录，脚本里的造数与清理会污染用户书库。
 */
app.setPath('userData', path.join(os.tmpdir(), 'volumen-smoke-tools-' + process.pid));
require('../../main.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function log(n, ok, x) {
  if (ok) pass += 1; else fail += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`);
}

/* ---------- 造一个真实的 MOBI 夹具（压缩方式 1，UTF-8）---------- */
function buildMobi(chapters) {
  const html = chapters
    .map((c) => `<h1>${c.title}</h1><p>${c.text}</p><mbp:pagebreak/>`)
    .join('');
  const text = Buffer.from(html, 'utf8');
  const title = Buffer.from('MOBI 转换测试书', 'utf8');

  const headerLen = 232;                       // MOBI 头长度（含 16 字节 PalmDOC 头）
  const rec0 = Buffer.alloc(16 + headerLen + 8 + title.length);
  rec0.writeUInt16BE(1, 0);                    // compression = 1 无压缩
  rec0.writeUInt32BE(0, 4);
  rec0.writeUInt16BE(1, 8);                    // textRecordCount
  rec0.writeUInt16BE(4096, 10);
  rec0.write('MOBI', 16, 'latin1');
  rec0.writeUInt32BE(headerLen, 20);           // header length
  rec0.writeUInt32BE(65001, 28);               // textEncoding = UTF-8
  const nameOff = 16 + headerLen;
  rec0.writeUInt32BE(nameOff, 16 + 68);        // fullNameOffset
  rec0.writeUInt32BE(title.length, 16 + 72);   // fullNameLen
  title.copy(rec0, nameOff);

  const records = [rec0, text];
  const numRec = records.length;
  const tableLen = numRec * 8;
  const head = Buffer.alloc(78);
  head.write('MOBI 转换测试书', 0, 'latin1');
  head.write('BOOKMOBI', 60, 'latin1');
  head.writeUInt16BE(numRec, 76);

  const table = Buffer.alloc(tableLen);
  let off = 78 + tableLen + 2;
  const recBufs = [];
  for (let i = 0; i < numRec; i += 1) {
    while (off % 4) off += 1;
    table.writeUInt32BE(off, i * 8);
    recBufs.push(records[i]);
    off += records[i].length;
  }
  const pad = Buffer.alloc(2);
  return Buffer.concat([head, table, pad, ...recBufs]);
}

app.whenReady().then(async () => {
  await sleep(2500);
  const w = BrowserWindow.getAllWindows()[0];
  const js = (c) => w.webContents.executeJavaScript(c, true);
  const out = [];
  try {
    await js('window.__E__=[];window.addEventListener("error",e=>window.__E__.push(e.message));0');

    /* ============ #6 一级 / 二级职责分离 ============ */
    {
      const r = await js(`(() => {
        const q = (s) => document.querySelector(s);
        const list = q('#srcPaneList');
        return {
          // 二级页里不应再有导入卡片与导入面板
          listHasImpCards: !!list.querySelector('#impUrl, #impFile, #impPaste'),
          listHasUrlPanel: !!list.querySelector('#srcPanelUrl'),
          listHasPastePanel: !!list.querySelector('#srcPanelPaste'),
          listHasPreview: !!list.querySelector('#srcPanelPreview'),
          // 二级页仍保留管理类控件
          listHasVerify: !!list.querySelector('#svProbe'),
          listHasFilter: !!list.querySelector('#srcFilterInput'),
          listHasSelectAll: !!list.querySelector('#srcSelectAll'),
          // 一级页承载导入
          hubHasNewPanel: !!q('#srcPanelNew'),
          newPanelHasFile: !!(q('#srcPanelNew') && q('#srcPanelNew').querySelector('#impFile')),
          newPanelHasUrl: !!(q('#srcPanelNew') && q('#srcPanelNew').querySelector('#srcPanelUrl')),
          newPanelHasPaste: !!(q('#srcPanelNew') && q('#srcPanelNew').querySelector('#srcPanelPaste')),
          tip: (q('.pane-tip') || {}).textContent || '',
        };
      })()`);
      log('#6 二级页无导入卡片', !r.listHasImpCards);
      log('#6 二级页无网址/粘贴/预览面板',
        !r.listHasUrlPanel && !r.listHasPastePanel && !r.listHasPreview);
      log('#6 二级页保留管理控件（体检/筛选/全选）',
        r.listHasVerify && r.listHasFilter && r.listHasSelectAll);
      log('#6 一级页存在导入面板', r.hubHasNewPanel);
      log('#6 导入控件都在一级面板内',
        r.newPanelHasFile && r.newPanelHasUrl && r.newPanelHasPaste);
      log('#6 二级页有职责说明', /只管理/.test(r.tip), r.tip.slice(0, 24));
    }

    /* ============ v1.10.0 #2 点卡片跳转二级页（不再是就地展开） ============ */
    {
      const r = await js(`(() => {
        const q = (s) => document.querySelector(s);
        window.SRC.showPane('hub');
        q('#hubNew').click();
        const sub = window.TOOLS.sub;
        const hubHidden = q('#srcHub').classList.contains('hide');
        const subOn = q('#srcPaneSub').classList.contains('on');
        const panelOn = q('#srcPanelNew').classList.contains('on');
        const subTitle = q('#srcSubTitle').textContent.trim();
        const viewTitle = q('#viewTitle').textContent.trim();
        const others = ['#srcPanelZlib','#srcPanelExport','#srcPanelBookmark','#srcPanelConvert']
          .filter((s) => q(s) && q(s).classList.contains('on'));
        q('#srcSubBack').click();
        const back = {
          sub: window.TOOLS.sub,
          hubShown: !q('#srcHub').classList.contains('hide'),
          subOn: q('#srcPaneSub').classList.contains('on'),
          title: q('#viewTitle').textContent.trim(),
        };
        q('#hubNew').click();
        const reopened = q('#srcPanelNew').classList.contains('on') && window.TOOLS.sub === 'new';
        window.TOOLS.showPanel(null);
        return { sub, hubHidden, subOn, panelOn, subTitle, viewTitle, others, back, reopened };
      })()`);
      log('#2 点卡片跳转二级页', r.hubHidden && r.subOn && r.sub === 'new',
        `hubHidden=${r.hubHidden} subOn=${r.subOn} sub=${r.sub}`);
      log('#2 目标面板独显', r.panelOn && r.others.length === 0, r.others.join(','));
      log('#2 二级页标题随模块变化', r.subTitle === '导入新书源' && r.viewTitle === '导入新书源',
        `sub=${r.subTitle} view=${r.viewTitle}`);
      log('#2 返回回到一级页', r.back.sub === null && r.back.hubShown && !r.back.subOn,
        `sub=${r.back.sub} hub=${r.back.hubShown}`);
      log('#2 返回后顶栏标题恢复「功能管理」', r.back.title === '功能管理', r.back.title);
      log('#2 可重复进入同一模块', r.reopened);
    }

    /* ============ v1.10.0 #2 面板互斥（二级页同一时刻只有一块） ============ */
    {
      const r = await js(`(() => {
        const res = {};
        const card = {};
        ['export','bookmark','convert','new','zlib','platform'].forEach((k) => {
          window.TOOLS.showPanel(k);
          res[k] = document.querySelectorAll('#srcHubPaneBox .src-panel.on').length;
          const id = ({ export: 'hubExportSources', bookmark: 'hubBookmarks', convert: 'hubConvert',
            new: 'hubNew', zlib: 'hubZlib', platform: 'hubPlatform' })[k];
          const n = document.getElementById(id);
          card[k] = !!n && n.classList.contains('expanded');
        });
        window.TOOLS.showPanel(null);
        return { res, card, noneOn: document.querySelectorAll('#srcHubPaneBox .src-panel.on').length,
          hubBack: !document.getElementById('srcHub').classList.contains('hide') };
      })()`);
      log('#2 每个分区同时只显示一块',
        Object.values(r.res).every((n) => n === 1), JSON.stringify(r.res));
      log('#2 进入时卡片高亮', Object.values(r.card).every(Boolean), JSON.stringify(r.card));
      log('#2 返回一级后无面板残留', r.noneOn === 0 && r.hubBack);
    }

    /* ============ #8 左侧菜单名称 ============ */
    {
      const r = await js(`(() => {
        const nav = document.querySelector('[data-view="sources"]');
        const zh = window.I18N && I18N.t ? I18N.t('nav.sources') : '';
        const title = (document.querySelector('#viewTitle') || {}).textContent || '';
        window.App.goto('sources');
        return { label: nav ? nav.textContent.trim() : '', zh, title: (document.querySelector('#viewTitle')||{}).textContent || '' };
      })()`);
      log('#8 左侧菜单显示「功能管理」', /功能管理/.test(r.label) || /功能管理/.test(r.zh), r.label);
      log('#8 顶部标题为「功能管理」', /功能管理/.test(r.title), r.title);
    }

    /* ============ #8 一级页五个入口都在 ============ */
    {
      const r = await js(`(() => {
        const ids = ['hubImported','hubNew','hubZlib','hubPlatform','hubExportSources','hubBookmarks','hubConvert'];
        const groups = [...document.querySelectorAll('.hub-gt')].map((n) => n.textContent.trim());
        return {
          missing: ids.filter((i) => !document.getElementById(i)),
          groups,
          groupCount: document.querySelectorAll('.hub-group').length,
        };
      })()`);
      log('#8 一级页七个入口齐全', r.missing.length === 0, r.missing.join(','));
      log('#8 分区标题为 书源/导出/工具',
        r.groupCount === 3 && /书源/.test(r.groups[0]) && /导出/.test(r.groups[1]) && /工具/.test(r.groups[2]),
        r.groups.join(' | '));
    }

    /* ============ #12 搜索结果按钮文案 ============ */
    {
      const r = await js(`(async () => {
        const src = { id: 't1', name: '测试源', url: 'https://example.com', enabled: true };
        await window.folio.saveIndex({ version: 3, books: [], shelves: [], sources: [src] });
        await window.S.load();
        window.SRC.showPane('list');
        /* 走真实的渲染分支：填好 ONLINE 状态后调用正式渲染函数 */
        const O = window.SRC.__online;
        O.busy = false;
        O.kw = '示例';
        O.shown = 40;
        O.items = [{ name: '示例书', author: '作者', intro: '', cover: '',
          url: 'https://example.com/b1', sourceId: 't1', sourceName: '测试源', sources: [] }];
        window.SRC._renderOnline();
        const btns = [...document.querySelectorAll('#onlineBody [data-osdl], #srcResults [data-osdl]')]
          .map((n) => n.textContent.trim());
        const raw = [...document.querySelectorAll('[data-osdl]')].map((n) => n.textContent.trim());
        return { btns, raw };
      })()`);
      const txt = ((r.btns && r.btns.length ? r.btns : r.raw) || []).join(' ');
      log('#12 搜索结果按钮为「加入书架」', /加入书架/.test(txt), txt || '(无结果按钮)');
      log('#12 按钮不再显示「下载」', !/下载/.test(txt), txt || '');
    }

    /* ============ #8 格式转换：MOBI → EPUB ============ */
    {
      const tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-cv-'));
      const mobiPath = path.join(tmpdir, 'demo.mobi');
      fs.writeFileSync(mobiPath, buildMobi([
        { title: '第一章 起', text: '这是第一章的正文内容，用来验证格式转换。' },
        { title: '第二章 承', text: '这是第二章的正文内容，同样需要被完整保留。' },
        { title: '第三章 转', text: '这是第三章的正文内容。' },
      ]));

      const epubPath = path.join(tmpdir, 'demo-epub.epub');
      const res = await js(`window.folio.convertBook(${JSON.stringify(mobiPath)}, 'epub')`);
      log('#8 MOBI→EPUB 调用成功', res && res.ok, res && res.error ? String(res.error.message || res.error) : '');

      const exportsAs = await js(`(() => {
        /* 主进程写的是 demo-epub.epub；这里只回报可信信息给 Node 侧校验 */
        return ${JSON.stringify(epubPath)};
      })()`);

      if (res && res.ok) {
        const p = res.data.path;
        log('#8 输出文件已生成', fs.existsSync(p), p);
        const buf = fs.readFileSync(p);
        log('#8 输出是合法 zip', buf[0] === 0x50 && buf[1] === 0x4b);
        // mimetype 必须是第一条且 store
        const nameLen = buf.readUInt16LE(26);
        const firstName = buf.toString('utf8', 30, 30 + nameLen);
        const method = buf.readUInt16LE(8);
        log('#8 mimetype 为第一条目', firstName === 'mimetype', firstName);
        log('#8 mimetype 未被压缩', method === 0, 'method=' + method);

        // 用本项目的 epub 解析器回读，验证章节数与正文
        const epubLib = require('../../lib/epub');
        const parsed = epubLib.parseEpub(buf);
        log('#8 EPUB 回读章节数=3', parsed.chapters.length === 3, 'chapters=' + parsed.chapters.length);
        const all = parsed.chapters.map((c) => c.text).join('\n');
        log('#8 正文内容完整', /第一章的正文内容/.test(all) && /第三章的正文内容/.test(all));
        log('#8 EPUB 标题保留', /MOBI 转换测试书/.test(parsed.title || ''), parsed.title);
      }

      /* ---------- TXT → EPUB ---------- */
      const txtPath = path.join(tmpdir, 'novel.txt');
      fs.writeFileSync(txtPath, '第一章 开端\n\n他说了第一句话。\n\n第二章 结束\n\n他说了最后一句。\n', 'utf8');
      const r2 = await js(`window.folio.convertBook(${JSON.stringify(txtPath)}, 'epub')`);
      log('#8 TXT→EPUB 成功', r2 && r2.ok, r2 && r2.error ? String(r2.error.message || r2.error) : '');
      if (r2 && r2.ok) {
        const parsed = require('../../lib/epub').parseEpub(fs.readFileSync(r2.data.path));
        log('#8 TXT→EPUB 章节可解析', parsed.chapters.length >= 1, 'chapters=' + parsed.chapters.length);
      }

      /* ---------- EPUB → TXT 往返 ---------- */
      if (res && res.ok) {
        const r3 = await js(`window.folio.convertBook(${JSON.stringify(res.data.path)}, 'txt')`);
        log('#8 EPUB→TXT 成功', r3 && r3.ok, r3 && r3.error ? String(r3.error.message || r3.error) : '');
        if (r3 && r3.ok) {
          const t = fs.readFileSync(r3.data.path, 'utf8');
          log('#8 TXT 往返含全部章节', /第一章/.test(t) && /第三章/.test(t));
        }
      }

      /* ---------- 不支持的目标格式应报错 ---------- */
      const r4 = await js(`window.folio.convertBook(${JSON.stringify(mobiPath)}, 'pdf')`);
      log('#8 非法目标格式被拒绝', r4 && !r4.ok);

      fs.rmSync(tmpdir, { recursive: true, force: true });
    }

    /* ============ #8 导出书源 ============ */
    {
      const r = await js(`(async () => {
        const sources = [
          { id: 's1', name: '源甲', url: 'https://a.example', enabled: true },
          { id: 's2', name: '源乙', url: 'https://b.example', enabled: true },
        ];
        await window.folio.saveIndex({ version: 3, books: [], shelves: [], sources });
        await window.S.load();
        window.SRC.showPane('hub');
        window.TOOLS.showPanel('export');
        const cnt = (document.querySelector('#expSrcCount') || {}).textContent || '';
        const items = document.querySelectorAll('#expSrcList .exp-item').length;
        return { cnt, items, payload: JSON.stringify(window.S.state.index.sources) };
      })()`);
      log('#8 导出面板列出全部书源', r.items === 2, 'items=' + r.items);
      log('#8 导出面板显示数量', /2/.test(r.cnt), r.cnt);
      const arr = JSON.parse(r.payload);
      log('#8 导出载荷为合法书源数组', Array.isArray(arr) && arr.length === 2 && !!arr[0].name);
    }

    /* ============ #8 书签聚合 ============ */
    {
      const r = await js(`(async () => {
        const books = [
          { id: 'b1', title: '书一', type: 'text', bookmarks: [
            { chapter: 1, chapterTitle: '第一节', text: '摘录甲', at: 1000 },
            { chapter: 2, chapterTitle: '第二节', text: '摘录乙', at: 2000 },
          ] },
          { id: 'b2', title: '书二', type: 'text', bookmarks: [
            { chapter: 0, chapterTitle: '开头', text: '摘录丙', at: 3000 },
          ] },
        ];
        await window.folio.saveIndex({ version: 3, books, shelves: [], sources: [] });
        await window.S.load();
        window.TOOLS.showPanel('bookmark');
        const items = window.TOOLS.allBookmarks();
        const rows = document.querySelectorAll('#bmList .bm-item').length;
        const chip = (document.querySelector('#hubBookmarkCount') || {}).textContent || '';
        return { n: items.length, rows, chip, order: items.map((m) => m.at), titles: items.map((m) => m.bookTitle) };
      })()`);
      log('#8 书签跨书聚合', r.n === 3 && r.rows === 3, 'n=' + r.n + ' rows=' + r.rows);
      log('#8 卡片显示书签数', /3/.test(r.chip), r.chip);
      log('#8 书签按时间倒序', r.order[0] === 3000 && r.order[2] === 1000, JSON.stringify(r.order));

      /* 清空书签 */
      const c = await js(`(async () => {
        window.UI.confirm = async () => true;
        await window.TOOLS.exportBookmarks ? 0 : 0;
        await (async () => {
          const btn = document.querySelector('#bmClear');
          btn.click();
        })();
        await new Promise((r) => setTimeout(r, 300));
        return { n: window.TOOLS.allBookmarks().length,
                 stored: window.S.books().reduce((a, b) => a + ((b.bookmarks || []).length), 0) };
      })()`);
      log('#8 清空书签生效', c.n === 0 && c.stored === 0, JSON.stringify(c));
    }

    /* ============ 无运行时错误 ============ */
    {
      const errs = await js('window.__E__');
      log('整个流程无 JS 运行时错误', errs.length === 0, (errs || []).join(' | '));
    }

    /* ============ 界面基本健康 ============ */
    {
      const r = await js(`(() => {
        window.App.goto('sources');
        window.SRC.showPane('hub');
        return {
          viewOn: document.querySelector('#view-sources').classList.contains('on'),
          hubVisible: !document.querySelector('#srcHub').classList.contains('hide'),
          title: (document.querySelector('#viewTitle') || {}).textContent || '',
        };
      })()`);
      log('功能管理页可正常打开', r.viewOn && r.hubVisible, r.title);
    }
  } catch (e) {
    fail += 1;
    console.log('FAIL  脚本异常 — ' + (e && e.stack || e));
  }
  out.length = 0;
  console.log(`\n=== ${pass} PASS / ${fail} FAIL ===`);
  try { fs.rmSync(app.getPath('userData'), { recursive: true, force: true }); } catch (_) {}
  app.exit(fail ? 1 : 0);
});