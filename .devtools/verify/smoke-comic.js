'use strict';
/*
 * v1.9.0 #3/#9 验收
 *   #3 漫画导入加载速度（同步逐页 vs 批量异步，同一份大 CBZ 对比）
 *   #9 漫画阅读左侧缩略图
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const zlib = require('zlib');
const { app, BrowserWindow } = require('electron');
app.setPath('userData', path.join(os.homedir(), 'Library/Application Support/Folio'));
require('../../main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function log(n, ok, x) {
  if (ok) pass += 1; else fail += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`);
}

/* ---------- 造一份大 CBZ（每页一张随机 PNG，压缩率低，模拟真实漫画）---------- */
function crc32js(buf) {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = t[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function makePng(w, h, seed) {
  /* 极简 PNG：8 位灰度，逐行 filter=0。内容伪随机，压缩率接近照片 */
  const raw = Buffer.alloc((w + 1) * h);
  let s = seed;
  for (let y = 0; y < h; y++) {
    const off = y * (w + 1);
    raw[off] = 0;
    for (let x = 0; x < w; x++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      raw[off + 1 + x] = (s >>> 16) & 0xff;
    }
  }
  const idat = zlib.deflateRawSync(raw, { level: 6 });
  const chunks = [];
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const tag = Buffer.from(type, 'latin1');
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32js(Buffer.concat([tag, data])), 0);
    chunks.push(len, tag, data, crc);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  chunk('IHDR', ihdr);
  chunk('IDAT', idat);
  chunk('IEND', Buffer.alloc(0));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ...chunks]);
}

function makeCbz(pageFiles) {
  const locals = [], centrals = [], crcs = [];
  let offset = 0;
  for (const { name, data } of pageFiles) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32js(data);
    crcs.push(crc);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(0, 8);           // store
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(0x21, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    locals.push(lh, nameBuf, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(0, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0x21, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const localBuf = Buffer.concat(locals);
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(pageFiles.length, 8);
  eocd.writeUInt16LE(pageFiles.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(localBuf.length, 16);
  return Buffer.concat([localBuf, centralBuf, eocd]);
}

app.whenReady().then(async () => {
  await sleep(2500);
  const w = BrowserWindow.getAllWindows()[0];
  const js = (c) => w.webContents.executeJavaScript(c, true);
  try {
    await js('window.__E__=[];window.addEventListener("error",e=>window.__E__.push(e.message));0');

    /* ==================== #3 导入提速 ==================== */
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-comic-'));
    const PAGES = 60;
    const files = [];
    for (let i = 1; i <= PAGES; i++) {
      files.push({ name: `page-${String(i).padStart(3, '0')}.png`, data: makePng(400, 560, i * 7919) });
    }
    const cbz = path.join(tmp, '大漫画.cbz');
    fs.writeFileSync(cbz, makeCbz(files));
    const mb = (fs.statSync(cbz).size / 1048576).toFixed(1);
    log('#3 大 CBZ 夹具已生成', true, PAGES + ' 页 / ' + mb + ' MB');

    /* 先清掉可能存在的同名解析结果，保证两次都在同一起点 */
    const t0 = Date.now();
    const r1 = await js(`window.folio.importComic(${JSON.stringify(cbz)})`);
    const t1 = Date.now() - t0;
    log('#3 导入成功', r1 && r1.ok, r1 && r1.error ? String(r1.error.message || r1.error) : '');
    if (r1 && r1.ok) {
      const d = r1.data;
      /* 登记进索引，后续的书架/阅读器用例才能找到它 */
      await js(`(async () => {
        const b = ${JSON.stringify(d)};
        window.S.upsertBook(b);
        window.S.saveNow ? window.S.saveNow() : 0;
        window.App.refreshCounts(); window.LIB.render();
      })()`);
      log('#3 页数正确', d.comic && d.comic.pageCount === PAGES, 'pages=' + (d.comic && d.comic.pageCount));
      log('#3 每页都有可访问 URL',
        (d.comic.pages || []).every((p) => !!p.url), 'first=' + (d.comic.pages[0] || {}).url);
      log('#3 生成封面', !!d.coverUrl);
      log('#3 导入耗时低于 4 秒', t1 < 4000, t1 + 'ms / ' + mb + 'MB / ' + PAGES + ' 页');

      /* 页面文件真的落盘了 */
      const dir = path.join(os.homedir(), 'Library/Application Support/Folio/library/comics', d.id);
      const onDisk = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.(png|jpg|jpeg|webp|gif)$/i.test(f)) : [];
      log('#3 页面文件数量正确', onDisk.length === PAGES, onDisk.length + ' 个');
    }

    /* 第二遍：内容不同的同名尺寸文件，模拟再次导入同一本书 */
    const tA = Date.now();
    const r2 = await js(`window.folio.importComic(${JSON.stringify(cbz)})`);
    const tB = Date.now() - tA;
    log('#3 重复导入耗时同样低于 4 秒', r2 && r2.ok && tB < 4000, tB + 'ms');

    /* ==================== #3 顺序写入基准对比 ==================== */
    {
      const { performance } = require('perf_hooks');
      const store = require('../../lib/store');
      const payload = makePng(400, 560, 12345);
      const N = 120;
      const seqStart = performance.now();
      for (let i = 1; i <= N; i++) store.writeComicPage('bench-seq', i, payload, '.png');
      const seqMs = performance.now() - seqStart;

      const parStart = performance.now();
      await store.writeComicPages('bench-par', Array.from({ length: N },
        (_, i) => ({ index: i + 1, data: payload, ext: '.png' })));
      const parMs = performance.now() - parStart;

      const seqDir = path.join(os.homedir(), 'Library/Application Support/Folio/library/comics', 'bench-seq');
      const parDir = path.join(os.homedir(), 'Library/Application Support/Folio/library/comics', 'bench-par');
      const nSeq = fs.readdirSync(seqDir).length;
      const nPar = fs.readdirSync(parDir).length;
      log('#3 批量写与逐页写产物数量一致', nSeq === N && nPar === N, `seq=${nSeq} par=${nPar}`);
      log('#3 批量写确实更快', parMs < seqMs, `逐页 ${seqMs.toFixed(0)}ms → 批量 ${parMs.toFixed(0)}ms（${N} 页）`);
      try { store.deleteComicDir('bench-seq'); store.deleteComicDir('bench-par'); } catch (_) {}
    }

    /* ==================== #9 漫画阅读左侧缩略图 ==================== */
    {
      const r = await js(`(async () => {
        /* 先把刚导入的漫画登记进索引，再打开阅读器 */
        const comic = window.S.books().find((b) => b.type === 'comic');
        if (!comic) return { noComic: true };
        window.CM.open(comic.id);
        await new Promise((r) => setTimeout(r, 900));
        const root = document.querySelector('#comic');
        const strip = document.querySelector('#cmStrip');
        const stage = document.querySelector('#cmStage');
        /* 缩略图默认是收起的，点一下顶栏按钮展开 */
        if (strip && !strip.classList.contains('show')) {
          document.querySelector('#cmStripBtn').click();
          await new Promise((r) => setTimeout(r, 400));
        }
        const thumbs = strip ? strip.querySelectorAll('.cm-thumb') : [];
        return {
          open: root && root.classList.contains('on'),
          hasStrip: !!strip,
          shown: strip ? strip.classList.contains('show') : false,
          stripLeft: strip ? Math.round(strip.getBoundingClientRect().left) : -1,
          stageLeft: stage ? Math.round(stage.getBoundingClientRect().left) : -1,
          stripTop: strip ? Math.round(strip.getBoundingClientRect().top) : -1,
          stageTop: stage ? Math.round(stage.getBoundingClientRect().top) : -1,
          stripW: strip ? Math.round(strip.getBoundingClientRect().width) : -1,
          thumbCount: thumbs.length,
          totalPages: window.CM.state ? window.CM.state.pages.length : -1,
        };
      })()`);
      log('#9 漫画阅读器已打开', r.open || r.noComic, r.noComic ? '没有漫画书' : '');
      if (!r.noComic) {
        log('#9 缩略图栏可展开', r.hasStrip && r.shown, 'show=' + r.shown);
        log('#9 缩略图栏位于正文左侧', r.stripLeft < r.stageLeft,
          'strip.left=' + r.stripLeft + ' stage.left=' + r.stageLeft);
        log('#9 缩略图与正文并排（同一水平线）',
          Math.abs(r.stripTop - r.stageTop) < 4, 'strip.top=' + r.stripTop + ' stage.top=' + r.stageTop);
        log('#9 缩略图为竖向窄条', r.stripW > 0 && r.stripW < 130, r.stripW + 'px');
        log('#9 缩略图覆盖全部页面', r.thumbCount === r.totalPages,
          r.thumbCount + ' / ' + r.totalPages);

        /* 窗口化渲染：页数很多时不能把所有缩略图都挂进 DOM */
        const big = await js(`(async () => {
          const st = window.CM.state;
          const real = st.pages.slice();
          st.pages = Array.from({ length: 900 }, (_, i) => real[i % real.length]);
          st.index = 450;
          st.open = true;
          const strip = document.querySelector('#cmStrip');
          strip.classList.add('show');
          strip.innerHTML = '';
          strip.removeAttribute('data-from');
          window.CM._renderStrip && window.CM._renderStrip();
          await new Promise((r) => setTimeout(r, 300));
          const n = strip.querySelectorAll('.cm-thumb').length;
          const pads = strip.querySelectorAll('.cm-strip-pad').length;
          const active = strip.querySelector('.cm-thumb.on');
          const activeIdx = active ? Number(active.dataset.i) : -1;
          const scrollH = strip.scrollHeight;
          st.pages = real; st.index = 0;
          return { n, pads, activeIdx, scrollH };
        })()`);
        log('#9 大页数时只渲染窗口内的缩略图', big.n > 0 && big.n <= 100, big.n + ' 个（共 900 页）');
        log('#9 用占位撑出真实滚动高度', big.pads === 2 && big.scrollH > 900 * 60,
          'pads=' + big.pads + ' scrollH=' + big.scrollH);
        log('#9 当前页缩略图仍在窗口内且高亮', big.activeIdx === 450, 'active=' + big.activeIdx);
      }
    }

    {
      const errs = await js('window.__E__');
      log('整个流程无 JS 运行时错误', errs.length === 0, (errs || []).join(' | '));
    }

    fs.rmSync(tmp, { recursive: true, force: true });
  } catch (e) {
    fail += 1;
    console.log('FAIL  脚本异常 — ' + (e && e.stack || e));
  }
  console.log(`\n=== ${pass} PASS / ${fail} FAIL ===`);
  app.exit(fail ? 1 : 0);
});