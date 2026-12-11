'use strict';
/* v1.9.0 #2 量测：搜索模块首屏被控件占掉多少垂直空间 */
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
  const r = await js(`(() => {
    window.App.goto('search');
    const h = (s) => { const n = document.querySelector(s); return n ? Math.round(n.getBoundingClientRect().height) : -1; };
    const view = document.querySelector('#view-search');
    const body = document.querySelector('#searchBody');
    const vr = view.getBoundingClientRect();
    const last = document.querySelector('#onlineSearch');
    return {
      win: window.innerHeight,
      viewH: Math.round(vr.height), viewTop: Math.round(vr.top),
      hero: h('.search-hero'),
      filters: h('#searchFilters'),
      facets: h('#searchFacets'),
      history: h('#searchHistory'),
      onlineSwitch: h('#onlineSwitch'),
      searchBody: h('#searchBody'),
      onlineSearch: h('#onlineSearch'),
      sumTop: h('.search-hero') + h('#onlineSwitch'),
      scrollable: Math.round(view.scrollHeight - view.clientHeight),
    };
  })()`);
  console.log(JSON.stringify(r, null, 2));
  app.exit(0);
});