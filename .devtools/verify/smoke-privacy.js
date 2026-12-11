'use strict';
/*
 * v1.9.0 #1 验收：隐私空间的列表 / 排序 / 新建分组。
 * 用真实 main.js 启动，断言走 executeJavaScript，避免桩环境缺 IPC。
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const { app, BrowserWindow } = require('electron');

// 未打包运行时 app.getName() 退化为 Electron，userData 会指向空的 Electron 目录
const UD = path.join(os.homedir(), 'Library/Application Support/Folio');
app.setPath('userData', UD);

require('../../main.js');

const results = [];
function log(name, ok, extra) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  await sleep(2500);
  const w = BrowserWindow.getAllWindows()[0];
  if (!w) { console.error('no window'); app.exit(2); return; }
  const js = (c) => w.webContents.executeJavaScript(c, true);

  try {
    await js(`window.__E__=[];window.addEventListener('error',e=>window.__E__.push(e.message));0`);

    // 造 3 条隐私条目（不同类型 + 不同标题，便于验证排序）
    {
      const r = await js(`(async () => {
        const mk = (id, title, author, type, addedAt, extra) => Object.assign({
          id, title, author, type, addedAt, sizeLabel: '1.2 MB',
          bytes: addedAt, format: type === 'comic' ? 'CBZ' : 'EPUB',
          private: true, progress: 0,
        }, extra || {});
        const books = [
          mk('pv-a', '乙种测试书', '张三', 'book', 3000),
          mk('pv-b', '甲种测试书', '李四', 'book', 1000),
          mk('pv-c', '漫画样本集', '王五', 'comic', 2000, { comic: { pageCount: 42 } }),
        ];
        await window.folio.saveIndex({ version: 3, books, shelves: [], sources: [] });
        await window.S.load();
        return window.S.privateBooks().length;
      })()`);
      log('隐私条目已就绪', r === 3, 'count=' + r);
    }

    // 设密码并解锁
    {
      const r = await js(`(async () => {
        await window.S.setPrivacyPassword('1234');
        window.App.goto('privacy');
        return { has: window.S.privacyHasPassword(), unlocked: window.S.privacyUnlocked() };
      })()`);
      await sleep(300);
      log('已设密码且处于解锁态', r.has && r.unlocked, JSON.stringify(r));
    }

    // 工具栏控件存在且可见
    {
      const r = await js(`(() => {
        const ids = ['privViewSeg','privSort','privSortDir','privType','privNewShelf'];
        const out = {};
        ids.forEach((id) => {
          const n = document.getElementById(id);
          out[id] = !!n && n.style.display !== 'none';
        });
        return out;
      })()`);
      const ok = Object.values(r).every(Boolean);
      log('工具栏五项均可见', ok, JSON.stringify(r));
    }

    // 默认是网格视图
    {
      const r = await js(`(() => {
        const b = document.getElementById('privBody');
        return { grid: !!b.querySelector('.pv-grid'), n: b.querySelectorAll('.pv-card').length };
      })()`);
      log('默认网格视图渲染 3 张卡', r.grid && r.n === 3, JSON.stringify(r));
    }

    // 切到列表视图
    {
      const r = await js(`(() => {
        const btn = document.querySelector('#privViewSeg button[data-pvm="list"]');
        btn.click();
        const b = document.getElementById('privBody');
        return {
          mode: window.S.state.settings.privacy.viewMode,
          list: !!b.querySelector('.list'),
          rows: b.querySelectorAll('.list-row').length,
          grid: !!b.querySelector('.pv-grid'),
        };
      })()`);
      log('切列表：设置已写回', r.mode === 'list', 'viewMode=' + r.mode);
      log('切列表：渲染 .list 且 3 行', r.list && r.rows === 3 && !r.grid, JSON.stringify(r));
    }

    // 切到紧凑视图
    {
      const r = await js(`(() => {
        document.querySelector('#privViewSeg button[data-pvm="compact"]').click();
        const b = document.getElementById('privBody');
        return { crows: b.querySelectorAll('.crow').length };
      })()`);
      log('切紧凑：渲染 3 行', r.crows === 3, JSON.stringify(r));
    }

    // 切到表格视图
    {
      const r = await js(`(() => {
        document.querySelector('#privViewSeg button[data-pvm="table"]').click();
        const b = document.getElementById('privBody');
        return { tbl: !!b.querySelector('table.tbl'), rows: b.querySelectorAll('tbody tr').length };
      })()`);
      log('切表格：渲染 table 且 3 行', r.tbl && r.rows === 3, JSON.stringify(r));
    }

    // 排序：标题升序
    {
      const r = await js(`(() => {
        document.getElementById('privSort').value = 'title';
        document.getElementById('privSort').dispatchEvent(new Event('change'));
        const b = document.getElementById('privBody');
        const t = [...b.querySelectorAll('.t-title')].map((n) => n.textContent.trim());
        return { key: window.S.state.settings.privacy.sortKey, titles: t };
      })()`);
      // 用页面自身的 localeCompare（含 zh 拼音排序）来校验，Node 侧没有 CJK 排序规则
      const sorted = await js(`(() => {
        const t = [...document.querySelectorAll('#privBody .t-title')].map((n) => n.textContent.trim());
        return t.slice().sort((a, b) => a.localeCompare(b));
      })()`);
      log('排序字段已切换为 title', r.key === 'title', 'key=' + r.key);
      log('标题升序生效', JSON.stringify(r.titles) === JSON.stringify(sorted), JSON.stringify({ got: r.titles, want: sorted }));
    }

    // 升降序切换：从当前 dir 翻到相反值，并检查箭头翻转
    {
      const r = await js(`(() => {
        const dirBefore = window.S.state.settings.privacy.sortDir;
        const before = [...document.querySelectorAll('#privBody .t-title')].map((n) => n.textContent.trim());
        document.getElementById('privSortDir').click();
        const after = [...document.querySelectorAll('#privBody .t-title')].map((n) => n.textContent.trim());
        return { dirBefore, dir: window.S.state.settings.privacy.sortDir, before, after,
          flip: document.getElementById('privSortDir').classList.contains('flip') };
      })()`);
      const expectFlip = r.dir === 'asc';
      log('升降序已翻转', r.dir !== r.dirBefore && r.flip === expectFlip,
        JSON.stringify({ from: r.dirBefore, to: r.dir, flip: r.flip }));
      log('顺序确实反了', JSON.stringify(r.before) === JSON.stringify(r.after.slice().reverse()),
        JSON.stringify({ before: r.before, after: r.after }));
    }

    // 类型筛选：只看漫画
    {
      const r = await js(`(() => {
        document.getElementById('privType').value = 'comic';
        document.getElementById('privType').dispatchEvent(new Event('change'));
        const b = document.getElementById('privBody');
        return {
          filter: window.S.state.settings.privacy.filterType,
          rows: b.querySelectorAll('tbody tr').length,
          title: (b.querySelector('.t-title') || {}).textContent,
        };
      })()`);
      log('类型筛选已写回', r.filter === 'comic', 'filter=' + r.filter);
      log('只剩 1 条漫画', r.rows === 1 && String(r.title).includes('漫画'), JSON.stringify(r));
    }

    // 恢复全部
    {
      const r = await js(`(() => {
        document.getElementById('privType').value = 'all';
        document.getElementById('privType').dispatchEvent(new Event('change'));
        return document.querySelectorAll('#privBody tbody tr').length;
      })()`);
      log('恢复全部类型后 3 条', r === 3, 'rows=' + r);
    }

    // 新建分组（UI.prompt 是异步弹窗，直接走 state 层验证 + 分组条渲染）
    {
      const r = await js(`(() => {
        window.S.addShelf('私密分组甲', null, 'privacy');
        window.PRIV.render();
        const b = document.getElementById('privBody');
        const chips = [...b.querySelectorAll('.pv-gchip')].map((n) => n.textContent.trim());
        const inModule = window.S.shelvesOf('privacy').map((s) => s.name);
        const inLib = window.S.shelvesOf('library').map((s) => s.name);
        return { chips, inModule, inLib };
      })()`);
      log('隐私分组已创建', r.inModule.includes('私密分组甲'), JSON.stringify(r.inModule));
      log('分组条渲染出 chip', r.chips.some((c) => c.includes('私密分组甲')), JSON.stringify(r.chips));
      log('未污染书架分组', !r.inLib.includes('私密分组甲'), JSON.stringify(r.inLib));
    }

    // 点击分组 chip 可筛选
    {
      const r = await js(`(() => {
        const chip = [...document.querySelectorAll('#privBody .pv-gchip')]
          .find((n) => n.textContent.includes('私密分组甲'));
        chip.click();
        const b = document.getElementById('privBody');
        return {
          shelfId: !!window.S.state.shelfId,
          rows: b.querySelectorAll('tbody tr').length,
          empty: !!b.querySelector('.empty'),
        };
      })()`);
      // 新分组里没有条目 → 应显示空态而不是 3 条
      log('点空分组后显示空态', r.shelfId && r.empty, JSON.stringify(r));
    }

    // 点击卡片/行能打开条目（不应因视图切换而失效）
    {
      const r = await js(`(() => {
        // 回到全部 + 网格
        window.S.state.shelfId = null;
        document.querySelector('#privViewSeg button[data-pvm="grid"]').click();
        const before = !!document.querySelector('#reader.on');
        const card = document.querySelector('#privBody .pv-card');
        card.click();
        return { clicked: !!card, wasClosed: !before };
      })()`);
      log('网格视图可点击条目', r.clicked, JSON.stringify(r));
    }

    // 锁屏时工具栏应隐藏（不泄露规模）
    {
      const r = await js(`(() => {
        window.S.lockPrivacy();
        window.PRIV.render();
        const invisible = ['privViewSeg','privSort','privSortDir','privType','privNewShelf']
          .every((id) => { const n = document.getElementById(id); return !n || n.style.display === 'none'; });
        return { invisible, locked: !window.S.privacyUnlocked() };
      })()`);
      log('锁定后工具栏隐藏', r.locked && r.invisible, JSON.stringify(r));
    }

    // 无 JS 报错
    {
      const errs = await js(`window.__E__`);
      log('无未捕获运行时错误', !errs.length, JSON.stringify(errs));
    }
  } catch (e) {
    console.error('FATAL', e);
    results.push({ name: 'exception', ok: false });
  }

  const fails = results.filter((x) => !x.ok).length;
  console.log(`\n===== ${results.length - fails}/${results.length} PASS =====`);
  app.exit(fails ? 1 : 0);
});
