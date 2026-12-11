'use strict';
/* 诊断：阅读器主题切换是否真的生效 */
const path = require('path');
const os = require('os');
const { app, BrowserWindow } = require('electron');
app.setPath('userData', path.join(os.homedir(), 'Library/Application Support/Folio'));
require('../../main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  await sleep(2500);
  const w = BrowserWindow.getAllWindows()[0];
  const js = (c) => w.webContents.executeJavaScript(c, true);
  const out = await js(`(async () => {
    const rd = document.getElementById('reader');
    const res = {};
    for (const th of ['light','sepia','green','eyecare','night']) {
      window.S.state.settings.readerTheme = th;
      window.RD.applyStyle();
      res[th] = { rd: rd.dataset.rd, bg: getComputedStyle(rd).backgroundColor, on: rd.classList.contains('on') };
    }
    // 再走点击路径
    const sw = document.querySelector('#rdThemes .rd-theme-sw[data-rd="sepia"]');
    const popOn = document.getElementById('rdPop').classList.contains('on');
    sw.click();
    const afterClick = { theme: window.S.state.settings.readerTheme, rd: rd.dataset.rd };
    return { res, popOn, afterClick, readerOn: rd.classList.contains('on') };
  })()`);
  console.log(JSON.stringify(out, null, 2));
  app.exit(0);
});