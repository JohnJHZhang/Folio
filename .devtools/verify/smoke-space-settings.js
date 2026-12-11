'use strict';
/*
 * v1.9.0 #2 #7 #13 验收（真实主进程）
 *   #2 搜索模块空间利用：首屏控件占用下降、空 facet 不占位
 *   #7 设置项按二级菜单分类
 *   #13 阅读设置字体改为下拉
 */
const path = require('path');
const os = require('os');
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

    /* ================= #2 搜索模块空间 ================= */
    {
      const r = await js(`(() => {
        window.App.goto('search');
        const h = (s) => { const n = document.querySelector(s); return n ? Math.round(n.getBoundingClientRect().height) : -1; };
        const win = window.innerHeight;
        const heroes = h('.search-hero');
        const sw = h('#onlineSwitch');
        return {
          win, hero: heroes, onlineSwitch: sw, facets: h('#searchFacets'),
          top: heroes + sw,
          ratio: +(((heroes + sw) / win) * 100).toFixed(1),
          body: h('#searchBody'),
        };
      })()`);
      log('#2 首屏控件占用不高于 140px', r.top <= 140, r.top + 'px');
      log('#2 控件占屏比 < 18%', r.ratio < 18, r.ratio + '%');
      log('#2 正文区仍保留可用高度', r.body > 200, r.body + 'px');
      log('#2 空闲 facet 行不占位', r.facets === 0, r.facets + 'px');
    }

    /* ================= #2 有筛选时 facet 行恢复 ================= */
    {
      const r = await js(`(() => {
        const st = window.S.state.settings;
        st.search.year = '2020';
        window.LIB.renderFacetLine();
        const withFacet = Math.round(document.querySelector('#searchFacets').getBoundingClientRect().height);
        st.search.year = 'all';
        window.LIB.renderFacetLine();
        const empty = Math.round(document.querySelector('#searchFacets').getBoundingClientRect().height);
        return { withFacet, empty };
      })()`);
      log('#2 有筛选时 facet 行正常显示', r.withFacet > 8, r.withFacet + 'px');
      log('#2 清空筛选后 facet 行收起', r.empty === 0, r.empty + 'px');
    }

    /* ================= #7 设置二级菜单 ================= */
    {
      const r = await js(`(() => {
        window.App.goto('settings');
        const nav = [...document.querySelectorAll('#setNav .sn-item')].map((b) => ({
          k: b.dataset.set, label: b.textContent.trim(), on: b.classList.contains('on'),
        }));
        const groups = [...document.querySelectorAll('#setBody .set-group')];
        return {
          navCount: nav.length, nav,
          groupCount: groups.length,
          visibleAtStart: groups.filter((g) => !g.classList.contains('hide')).map((g) => g.dataset.set),
          bodyExists: !!document.querySelector('#setBody'),
        };
      })()`);
      log('#7 存在二级分类导航', r.navCount === 6, r.navCount + ' 项');
      log('#7 分类文案完整', r.nav.every((x) => x.label.length > 0), r.nav.map((x) => x.label).join(' / '));
      log('#7 默认选中「通用」', r.nav[0].on && r.visibleAtStart.join(',') === 'general', r.visibleAtStart.join(','));
      log('#7 十个分组都在（只是隐藏）', r.groupCount === 10, r.groupCount + ' 组');
    }

    /* ================= #7 分类切换 ================= */
    {
      const r = await js(`(() => {
        const out = {};
        ['general','appearance','storage','backup','platform','about'].forEach((k) => {
          const btn = document.querySelector('#setNav [data-set="' + k + '"]');
          btn.click();
          const vis = [...document.querySelectorAll('#setBody .set-group')]
            .filter((g) => !g.classList.contains('hide')).map((g) => g.dataset.set);
          out[k] = { vis, on: btn.classList.contains('on'),
            othersOn: [...document.querySelectorAll('#setNav .sn-item.on')].length };
        });
        return out;
      })()`);
      const app = r.appearance.vis;
      log('#7 通用只含通用分组', r.general.vis.join(',') === 'general', r.general.vis.join(','));
      log('#7 外观与阅读含外观/阅读/壁纸',
        app.includes('appearance') && app.includes('reading') && app.includes('wallpaper'), app.join(','));
      log('#7 存储与缓存含存储/下载',
        r.storage.vis.includes('storage') && r.storage.vis.includes('download'), r.storage.vis.join(','));
      log('#7 备份与同步含备份/WebDAV',
        r.backup.vis.includes('backup') && r.backup.vis.includes('webdav'), r.backup.vis.join(','));
      log('#7 平台与推送含平台分组', r.platform.vis.join(',') === 'platform', r.platform.vis.join(','));
      log('#7 关于只含关于分组', r.about.vis.join(',') === 'about', r.about.vis.join(','));
      log('#7 每次只有一个分类高亮',
        Object.values(r).every((x) => x.on && x.othersOn === 1));
    }

    /* ================= #7 分类后控件仍可用 ================= */
    {
      const r = await js(`(() => {
        document.querySelector('#setNav [data-set="appearance"]').click();
        const sels = {
          theme: !!document.querySelector('#themeSel'),
          density: !!document.querySelector('#densitySel'),
          font: !!document.querySelector('#fontSel'),
          fontSize: !!document.querySelector('#rdFs') || !!document.querySelector('#setFontSize'),
        };
        // 改一次主题，验证绑定没被切断
        const sel = document.querySelector('#themeSel');
        const before = window.S.state.settings.theme;
        sel.value = before === 'dark' ? 'light' : 'dark';
        sel.dispatchEvent(new Event('change'));
        const after = window.S.state.settings.theme;
        sel.value = before;
        sel.dispatchEvent(new Event('change'));
        return { sels, changed: before !== after };
      })()`);
      log('#7 外观类控件齐全',
        r.sels.theme && r.sels.density && r.sels.font, JSON.stringify(r.sels));
      log('#7 分类切换不影响控件绑定', r.changed);
    }

    /* ================= #13 字体下拉 ================= */
    {
      const r = await js(`(() => {
        const sel = document.querySelector('#rdFontSel');
        const old = document.querySelectorAll('#rdFontSeg, #rdFontBuiltin, #rdFontCustom').length;
        if (!sel) return { exists: false };
        const groups = [...sel.querySelectorAll('optgroup')].map((g) => g.label);
        return {
          exists: true, isSelect: sel.tagName === 'SELECT',
          groups, options: sel.options.length,
          selected: sel.value,
          oldButtons: old,
        };
      })()`);
      log('#13 字体改为下拉控件', r.exists && r.isSelect);
      log('#13 原有的三组按钮已移除', r.oldButtons === 0, r.oldButtons + ' 处残留');
      log('#13 下拉按来源分组', r.groups.length >= 2, r.groups.join(' | '));
      log('#13 选项非空且已选中当前字体', r.options > 3 && !!r.selected, r.options + ' 项, 当前=' + r.selected);
    }

    /* ================= #13 切换字体生效 ================= */
    {
      const r = await js(`(async () => {
        const sel = document.querySelector('#rdFontSel');
        const opts = [...sel.options].map((o) => o.value);
        const target = opts.find((v) => v !== sel.value) || opts[0];
        sel.value = target;
        sel.dispatchEvent(new Event('change'));
        await new Promise((r) => setTimeout(r, 200));
        const applied = window.S.state.settings.readerFont;
        const css = getComputedStyle(document.querySelector('#rdPage')).getPropertyValue('--rd-font').trim();
        return { target, applied, css };
      })()`);
      log('#13 切换后设置已保存', r.applied === r.target, r.target + ' → ' + r.applied);
      log('#13 阅读器字体变量已更新', !!r.css, r.css);
    }

    /* ================= 无运行时错误 ================= */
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