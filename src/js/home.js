/* Folio — v1.8.0 首页数据看板
 *
 * 只做统计展示：在读数量、阅读/收听总时长、月周日时长、已读完数量。
 * 隐私空间内的条目一律不参与任何计算——不展示即不泄露。
 */
(function () {
  'use strict';
  const { $, esc, t, fmtNum } = U;

  const HOME = {};

  /** 把毫秒格式化成「X 小时 Y 分 / Y 分钟」 */
  function dur(ms) {
    const min = Math.floor((Number(ms) || 0) / 60000);
    if (!min) return '0 ' + t('home.min');
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (!h) return `${m} ${t('home.min')}`;
    return m ? `${h} ${t('home.hour')} ${m} ${t('home.min')}` : `${h} ${t('home.hour')}`;
  }

  /** 当天 0 点的时间戳（本地时区） */
  function startOfDay(ts) {
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  /** 本周一 0 点 */
  function startOfWeek(ts) {
    const d = new Date(startOfDay(ts));
    const wd = (d.getDay() + 6) % 7;   // 周一为 0
    d.setDate(d.getDate() - wd);
    return d.getTime();
  }

  /** 本月 1 日 0 点 */
  function startOfMonth(ts) {
    const d = new Date(ts);
    return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  }

  /**
   * 汇总公开（非隐私）条目。
   * book / audio-book / comic 分别统计，隐私空间内容完全排除。
   */
  function collect() {
    const list = S.books().filter((b) => !b.private);
    const isAudio = (b) => U.typeKey(b) === 'audiobook' || U.typeKey(b) === 'audio';
    const isComic = (b) => U.typeKey(b) === 'comic';
    const isBook = (b) => !isAudio(b) && !isComic(b);

    const group = (pick) => {
      const arr = list.filter(pick);
      const reading = arr.filter((b) => (b.progress || 0) > 0 && (b.progress || 0) < 0.995).length;
      const done = arr.filter((b) => (b.progress || 0) >= 0.995).length;
      return { total: arr.length, reading, done, unread: arr.length - reading - done };
    };

    return {
      book: group(isBook),
      audio: group(isAudio),
      comic: group(isComic),
    };
  }

  /** 一张模块卡片：在读 / 已读完 / 总量 */
  function moduleCard(icon, title, g, accent) {
    return `
      <div class="hm-card${accent ? ' accent' : ''}">
        <div class="hm-head">
          <span class="hm-ic">${icon}</span>
          <span class="hm-t">${esc(title)}</span>
        </div>
        <div class="hm-main">
          <div class="hm-big">${fmtNum ? fmtNum(g.reading) : g.reading}<span class="hm-unit">${esc(t('home.reading'))}</span></div>
          <div class="hm-sub">${esc(t('home.doneN', { n: g.done }))} · ${esc(t('home.totalN', { n: g.total }))}</div>
        </div>
        <div class="hm-bar"><i style="width:${g.total ? Math.round((g.reading / g.total) * 100) : 0}%"></i></div>
      </div>`;
  }

  /** 时长小卡 */
  function timeCard(label, ms, hint) {
    return `
      <div class="hm-tcard">
        <div class="k">${esc(label)}</div>
        <div class="v">${esc(dur(ms))}</div>
        ${hint ? `<div class="d">${esc(hint)}</div>` : ''}
      </div>`;
  }

  HOME.render = function () {
    const body = $('#homeBody');
    if (!body) return;

    const g = collect();
    const now = Date.now();
    const today = S.sumReadingTime(startOfDay(now), now);
    const week = S.sumReadingTime(startOfWeek(now), now);
    const month = S.sumReadingTime(startOfMonth(now), now);
    // 总时长：直接累加全部历史
    const allKeys = Object.keys((S.state.settings.stats && S.state.settings.stats.days) || {}).sort();
    const total = allKeys.length
      ? S.sumReadingTime(allKeys[0], now)
      : { read: 0, listen: 0, comic: 0, total: 0 };

    const readingSum = g.book.reading + g.audio.reading + g.comic.reading;

    body.innerHTML = `
      <div class="hm-wrap">
        <div class="hm-hero">
          <div class="hm-hero-t">${esc(t('home.hello'))}</div>
          <div class="hm-hero-d">${esc(t('home.summary', { n: readingSum }))}</div>
        </div>

        <div class="hm-sec-t">${esc(t('home.modules'))}</div>
        <div class="hm-grid">
          ${moduleCard(ICON.book, t('nav.library'), g.book, true)}
          ${moduleCard(ICON.headphone, t('nav.audiobooks'), g.audio)}
          ${moduleCard(ICON.comic, t('nav.comics'), g.comic)}
        </div>

        <div class="hm-sec-t">${esc(t('home.time'))}</div>
        <div class="hm-tgrid">
          ${timeCard(t('home.today'), today.total)}
          ${timeCard(t('home.week'), week.total)}
          ${timeCard(t('home.month'), month.total)}
          ${timeCard(t('home.total'), total.total)}
        </div>
        <div class="hm-split">
          <div class="hm-split-row">
            <span class="hm-dot" style="background:var(--accent)"></span>
            <span class="hm-split-k">${esc(t('home.read'))}</span>
            <span class="hm-split-v">${esc(dur(total.read))}</span>
          </div>
          <div class="hm-split-row">
            <span class="hm-dot" style="background:#2ea36b"></span>
            <span class="hm-split-k">${esc(t('home.listen'))}</span>
            <span class="hm-split-v">${esc(dur(total.listen))}</span>
          </div>
          <div class="hm-split-row">
            <span class="hm-dot" style="background:#c98a2e"></span>
            <span class="hm-split-k">${esc(t('home.comicTime'))}</span>
            <span class="hm-split-v">${esc(dur(total.comic))}</span>
          </div>
        </div>
        <p class="hm-note">${esc(t('home.privacyNote'))}</p>
      </div>`;

    // 点卡片跳到对应模块
    const cards = U.$$('.hm-card', body);
    const views = ['library', 'audiobooks', 'comics'];
    cards.forEach((c, i) => {
      c.addEventListener('click', () => { if (window.App) App.goto(views[i]); });
    });
  };

  window.HOME = HOME;
})();
