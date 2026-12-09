/* Folio — v1.8.0 长时间阅读健康提醒
 *
 * 三条阅读通道（文本 / 漫画 / 有声书）共用一个计时器：
 * 只要有一条在"进行中"就累计时长，达到设定阈值弹一次提示。
 * 提示后重新计时，避免同一个会话反复打断。
 */
(function () {
  'use strict';
  const { $, esc, t } = U;

  const REST = {};

  /** 当前各通道是否活跃 */
  const active = { text: 0, comic: 0, listen: 0 };

  let tick = null;
  let elapsed = 0;          // 自上次提醒以来的毫秒
  let lastTs = 0;

  function cfg() {
    return S.state.settings.readerBreak || {};
  }

  /** 是否有任一会话在进行 */
  function anyActive() {
    return !!(active.text || active.comic || active.listen);
  }

  /** 距离下次提醒还差多少毫秒（间隔以分钟配置） */
  function thresholdMs() {
    if (REST._forceThreshold) return REST._forceThreshold;
    const min = Number(cfg().interval) || 45;
    return Math.max(1, min) * 60000;
  }

  REST.reset = function () {
    elapsed = 0;
    lastTs = Date.now();
  };

  /**
   * 通道开关。key: 'text' | 'comic' | 'listen'
   * 会话开始与结束都要调用，确保计时只在真正使用时推进。
   */
  REST.setActive = function (key, on) {
    if (!(key in active)) return;
    const was = anyActive();
    active[key] = on ? 1 : 0;
    // 从「全都不活跃」变为「有活跃」时重新计时，避免把闲置时间算进去
    if (!was && anyActive()) { elapsed = 0; lastTs = Date.now(); }
  };

  /** 通道全关 */
  REST.clear = function () {
    active.text = 0; active.comic = 0; active.listen = 0;
    elapsed = 0;
  };

  function popup(minutes) {
    const kind = active.listen && !active.text && !active.comic ? 'listen' : 'read';
    const isListen = kind === 'listen';
    UI.confirm(
      t(isListen ? 'brk.listenText' : 'brk.readText', { n: minutes }),
      { title: t('brk.title'), ok: t('brk.ok'), cancel: t('brk.later') }
    ).then((ok) => {
      // 无论用户选哪项都重新计时，否则确认框一关又会立刻再弹
      elapsed = 0;
      lastTs = Date.now();
      if (!ok) return;
      // 选择「立即休息」：退出当前阅读界面
      try {
        if ($('#reader').classList.contains('on') && window.RD) RD.close();
        else if ($('#comic').classList.contains('on') && window.CM) CM.close();
        else if (window.AB && AB.close) AB.close();
      } catch (_) {}
    });
  }

  function loop() {
    const c = cfg();
    if (!c.enabled) { elapsed = 0; lastTs = Date.now(); return; }
    const now = Date.now();
    const dt = Math.max(0, now - lastTs);
    lastTs = now;
    if (!anyActive()) { elapsed = 0; return; }
    elapsed += dt;
    if (elapsed >= thresholdMs()) {
      elapsed = 0;
      popup(Number(c.interval) || 45);
    }
  }

  /** 诊断用：当前累计时长与阈值 */
  REST.debug = function () {
    return { elapsed, threshold: thresholdMs(), active: Object.assign({}, active), lastTs };
  };

  /** 仅供测试：立即跑一次判定 */
  REST.tick = function () { loop(); };

  REST.init = function () {
    if (tick) clearInterval(tick);
    lastTs = Date.now();
    // 10 秒粒度足够：阈值以分钟计，没必要每秒跑一次
    tick = setInterval(loop, 10000);
    REST.sync();
  };

  /** 把设置项的状态同步到界面 */
  REST.sync = function () {
    const c = cfg();
    const sw = $('#brkSw');
    if (sw) sw.classList.toggle('on', !!c.enabled);
    const sel = $('#brkInterval');
    if (sel) sel.value = String(c.interval || 45);
  };

  window.REST = REST;
})();
