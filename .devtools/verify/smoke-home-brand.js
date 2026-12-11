'use strict';
/*
 * v1.9.0 #14 #15 验收（真实主进程）
 *   #14 首页科技风改版 + 本地存储移到首页（侧栏不再有）
 *   #15 软件更名为「竹卷 · Volumen」
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const { app, BrowserWindow } = require('electron');
app.setPath('userData', path.join(os.homedir(), 'Library/Application Support/Folio'));
require('../../main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function log(n, ok, x) {
  if (ok) pass += 1; else fail += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`);
}

app.whenReady().then(async () => {
  await sleep(2500);
  const w = BrowserWindow.getAllWindows()[0];
  const js = (c) => w.webContents.executeJavaScript(c, true);
  try {
    await js('window.__E__=[];window.addEventListener("error",e=>window.__E__.push(e.message));0');

    /* ================= #14 首页科技风 ================= */
    {
      const r = await js(`(async () => {
        window.App.goto('home');
        await new Promise((r) => setTimeout(r, 700));
        const body = document.querySelector('#homeBody');
        const q = (s) => body.querySelector(s);
        return {
          hasPanel: !!q('.hm-panel'),
          hasGridTex: !!q('.hm-panel'),
          hasLive: !!q('.hm-dot-live'),
          hasCells: body.querySelectorAll('.hm-cell').length,
          hasBrand: !!q('.hm-brand-t'),
          brandText: (q('.hm-brand-t') || {}).textContent || '',
          hasScan: body.querySelectorAll('.hm-scan').length,
          hasRing: body.querySelectorAll('.hm-ring').length,
          hasCode: body.querySelectorAll('.hm-code').length,
          cards: body.querySelectorAll('.hm-card').length,
          ringFill: (q('.hm-ring') || {}).getAttribute ? q('.hm-ring').getAttribute('style') : '',
        };
      })()`);
      log('#14 首页含遥测面板', r.hasPanel);
      log('#14 面板有实时指示灯', r.hasLive);
      log('#14 顶部四格读数齐全', r.hasCells === 4, r.hasCells + ' 格');
      log('#14 品牌标识为 VOLUMEN', /VOLUMEN/i.test(r.brandText), r.brandText);
      log('#14 模块卡有扫描线', r.hasScan >= 3, r.hasScan + ' 条');
      log('#14 模块卡有进度环', r.hasRing === 3, r.hasRing + ' 个');
      log('#14 模块卡有模块代号', r.hasCode === 3, r.hasCode + ' 个');
      log('#14 三张模块卡齐全', r.cards === 3);
      log('#14 进度环用 conic-gradient 绘制', /conic-gradient/.test(r.ringFill || ''));
    }

    /* ================= #14 本地存储移到首页 ================= */
    {
      const r = await js(`(async () => {
        const foot = document.querySelector('.sidebar-foot');
        const body = document.querySelector('#homeBody');
        return {
          sideHasStorage: !!document.querySelector('#storageText, #storageBar, .storage-line'),
          footText: foot ? foot.textContent.replace(/\\s+/g, ' ').trim().slice(0, 60) : '',
          homeHasStore: !!body.querySelector('.hm-store'),
          storeV: (document.querySelector('#hmStorageV') || {}).textContent || '',
          storeF: (document.querySelector('#hmStorageF') || {}).textContent || '',
          parts: body.querySelectorAll('.hm-sp').length,
          barW: (document.querySelector('#hmStorageBar') || {}).style ? document.querySelector('#hmStorageBar').style.width : '',
          cellsHasStorage: body.textContent.indexOf('存储') >= 0 || body.textContent.indexOf('Storage') >= 0,
        };
      })()`);
      log('#14 侧栏不再显示本地存储', !r.sideHasStorage);
      log('#14 侧栏仅保留版权与链接', !/MB|GB/.test(r.footText), r.footText);
      log('#14 首页有存储面板', r.homeHasStore);
      log('#14 存储占用有数值', /\d/.test(r.storeV), 'used=' + r.storeV);
      log('#14 存储文件数有数值', /\d/.test(r.storeF), r.storeF);
      log('#14 存储分区明细已渲染', r.parts > 0, r.parts + ' 项');
      log('#14 存储进度条有宽度', !!r.barW, r.barW);
    }

    /* ================= #14 存储数据一致 ================= */
    {
      const r = await js(`(async () => {
        const a = await window.folio.diskUsage();
        const shown = (document.querySelector('#hmStorageV') || {}).textContent || '';
        return { total: a.ok ? a.data.total : -1, shown };
      })()`);
      const fmt = (n) => {
        if (n < 1024) return n + ' B';
        const u = ['KB', 'MB', 'GB', 'TB'];
        let v = n, i = -1;
        while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
        return v.toFixed(v < 10 ? 1 : 0) + ' ' + u[i];
      };
      log('#14 首页显示值与实际统计一致',
        r.total >= 0 && r.shown.indexOf(fmt(r.total).split(' ')[0]) >= 0,
        'shown=' + r.shown + ' actual=' + fmt(r.total));
    }

    /* ================= #15 更名 ================= */
    {
      const r = await js(`(() => {
        const pkgVer = window.S.state.sys.version || '';
        return {
          docTitle: document.title,
          tbTitle: (document.querySelector('#tbTitle') || {}).textContent || '',
          sideName: (document.querySelector('.sidebar .name') || document.querySelector('.name') || {}).textContent || '',
          aboutName: (document.querySelector('.about-name') || {}).textContent || '',
          appName: window.I18N ? I18N.t('app.name') : '',
          sideVer: (document.querySelector('#appVersion') || {}).textContent || '',
          aboutVer: (document.querySelector('#aboutVer') || {}).textContent || '',
          sysVer: pkgVer,
        };
      })()`);
      log('#15 窗口标题为「竹卷 · Volumen」', /竹卷/.test(r.docTitle) && /Volumen/.test(r.docTitle), r.docTitle);
      log('#15 顶栏标题已更名', /竹卷/.test(r.tbTitle) && /Volumen/.test(r.tbTitle), r.tbTitle);
      log('#15 侧栏品牌已更名', /竹卷/.test(r.sideName), r.sideName);
      log('#15 关于页名称已更名', /竹卷/.test(r.aboutName), r.aboutName);
      log('#15 i18n 应用名已更名', /竹卷/.test(r.appName), r.appName);
      log('#15 版本号显示 v1.9.0', /1\.9\.0/.test(r.sideVer), r.sideVer);
      log('#15 关于页版本号也为 v1.9.0', /1\.9\.0/.test(r.aboutVer), r.aboutVer);
      log('#15 系统版本为 1.9.0', r.sysVer === '1.9.0', r.sysVer);
    }

    /* ================= #15 打包配置 ================= */
    {
      const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8'));
      log('#15 productName 为 Volumen', pkg.productName === 'Volumen', pkg.productName);
      log('#15 package name 为 volumen', pkg.name === 'volumen', pkg.name);
      log('#15 appId 已更新', pkg.build.appId === 'com.johnjhzhang.volumen', pkg.build.appId);
      log('#15 版本号 1.9.0', pkg.version === '1.9.0', pkg.version);
      log('#15 构建产物名已更名',
        /Volumen/.test((pkg.build.portable || {}).artifactName || ''),
        (pkg.build.portable || {}).artifactName || '');
    }

    /* ================= #15 菜单文案 ================= */
    {
      const r = await js(`(() => {
        const dict = (window.I18N.DICT[window.I18N.get()]) || {};
        return { about: dict['menu.about'] || '', quit: dict['menu.quit'] || '' };
      })()`);
      log('#15 菜单「关于」已更名', /竹卷/.test(r.about), r.about);
      log('#15 菜单「退出」已更名', /竹卷/.test(r.quit), r.quit);
    }

    {
      const errs = await js('window.__E__');
      log('整个流程无 JS 运行时错误', errs.length === 0, (errs || []).join(' | '));
    }
  } catch (e) {
    fail += 1;
    console.log('FAIL  脚本异常 — ' + (e && e.stack || e));
  }
  console.log(`\n=== ${pass} PASS / ${fail} FAIL ===`);
  app.exit(fail ? 1 : 0);
});