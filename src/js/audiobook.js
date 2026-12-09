/* ============================================================
   有声书播放器
   - 多音轨（一个条目 = 一张专辑 / 一本书的多个文件）
   - 倍速 0.75 / 1 / 1.25 / 1.5 / 2，音量 0–100
   - 定时关闭（15 / 30 / 60 分钟）
   - 进度持久化：lastTrack + lastTime，关闭再开自动续播
   ============================================================ */
(function () {
  'use strict';

  const { t } = I18N;
  const U = window.U;

  const state = {
    open: false,
    bookId: null,
    book: null,
    tracks: [],
    index: 0,
    listOpen: false,
    sleepTimer: 0,
    sleepAt: 0,
    _sleepHandle: 0,
    _seeking: false,
  };

  const el = {};
  function q(id) { return document.getElementById(id); }

  function cache() {
    el.root = q('abook');
    el.close = q('abClose');
    el.title = q('abTitle');
    el.meta = q('abMeta');
    el.status = q('abStatus');
    el.listBtn = q('abListBtn');
    el.art = q('abArt');
    el.trackName = q('abTrackName');
    el.cur = q('abCur');
    el.dur = q('abDur');
    el.seek = q('abSeek');
    el.prev = q('abPrev');
    el.play = q('abPlay');
    el.next = q('abNext');
    el.rate = q('abRate');
    el.volume = q('abVolume');
    el.volumeVal = q('abVolumeVal');
    el.sleep = q('abSleep');
    el.tracks = q('abTracks');
    el.audio = q('abAudio');
  }

  /* ---------- 工具 ---------- */
  function fmt(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const s = Math.floor(sec % 60);
    const m = Math.floor(sec / 60) % 60;
    const h = Math.floor(sec / 3600);
    const p = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
  }

  function trackUrl(tr) {
    const rel = String((tr && tr.rel) || '').trim().replace(/\\/g, '/');
    if (!rel) return '';
    return 'folio-file:///' + encodeURI(rel);
  }

  /** 从 settings 读取并应用播放偏好 */
  function applyPrefs() {
    const cfg = (S.state.settings && S.state.settings.audio) || {};
    const rate = Number(cfg.rate) || 1;
    const vol = cfg.volume === undefined ? 0.8 : Number(cfg.volume);
    el.audio.playbackRate = rate;
    el.audio.volume = Math.max(0, Math.min(1, Number.isFinite(vol) ? vol : 0.8));

    // 倍速：.seg 按钮组，同步选中态
    if (el.rate) {
      el.rate.querySelectorAll('button[data-rate]').forEach((b) => {
        b.classList.toggle('on', Number(b.dataset.rate) === rate);
      });
    }
    if (el.volume) {
      const pct = Math.round(el.audio.volume * 100);
      el.volume.value = String(pct);
      el.volume.style.setProperty('--p', pct + '%');
      if (el.volumeVal) el.volumeVal.textContent = pct + '%';
    }
  }

  function savePrefs() {
    if (!S.state.settings.audio) S.state.settings.audio = { rate: 1, volume: 0.8 };
    S.state.settings.audio.rate = el.audio.playbackRate;
    S.state.settings.audio.volume = el.audio.volume;
    S.saveSettings();
  }

  /* ---------- 播放控制 ---------- */
  function loadTrack(i, seekTo) {
    if (!state.tracks.length) return;
    const n = state.tracks.length;
    state.index = ((i % n) + n) % n;
    const tr = state.tracks[state.index];
    const src = trackUrl(tr);
    if (!src) return;

    el.audio.src = src;
    el.audio.currentTime = 0;
    if (el.trackName) {
      el.trackName.textContent = tr.title || t('ab.trackN', { n: state.index + 1 });
    }
    syncTrackActive();
    if (seekTo > 0) {
      const go = () => {
        try { el.audio.currentTime = seekTo; } catch (_) { /* 元数据未就绪 */ }
        el.audio.removeEventListener('loadedmetadata', go);
      };
      el.audio.addEventListener('loadedmetadata', go);
    }
    if (state.book) {
      state.book.lastTrack = state.index;
      S.save();
    }
  }

  function play() {
    const p = el.audio.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  }

  function toggle() {
    if (el.audio.paused) play(); else el.audio.pause();
  }

  function next(auto) {
    if (state.index >= state.tracks.length - 1) {
      if (auto) { el.audio.pause(); syncPlayIcon(); return; }
      loadTrack(0, 0); play();
      return;
    }
    loadTrack(state.index + 1, 0); play();
  }

  function prev() {
    // 播放超过 3 秒：回到本轨开头；否则上一轨
    if (el.audio.currentTime > 3) { el.audio.currentTime = 0; return; }
    if (state.index === 0) { el.audio.currentTime = 0; return; }
    loadTrack(state.index - 1, 0); play();
  }

  function seekTo(ratio) {
    const d = el.audio.duration;
    if (!isFinite(d) || d <= 0) return;
    el.audio.currentTime = Math.max(0, Math.min(1, ratio)) * d;
  }

  function syncPlayIcon() {
    if (!el.play) return;
    const playing = !el.audio.paused && !el.audio.ended;
    el.root.classList.toggle('playing', playing);
    el.play.setAttribute('data-state', playing ? 'pause' : 'play');
    el.play.innerHTML = playing
      ? '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="7" y="5" width="3.6" height="14" rx="1.2"/><rect x="13.4" y="5" width="3.6" height="14" rx="1.2"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.2v13.6a.8.8 0 0 0 1.22.68l10.4-6.8a.8.8 0 0 0 0-1.36L9.22 4.52A.8.8 0 0 0 8 5.2z"/></svg>';
  }

  function updateTime() {
    const d = el.audio.duration;
    const c = el.audio.currentTime;
    if (el.cur) el.cur.textContent = fmt(c);
    if (el.dur) el.dur.textContent = isFinite(d) ? fmt(d) : '--:--';
    if (el.seek && !state._seeking) {
      const r = isFinite(d) && d > 0 ? (c / d) * 1000 : 0;
      el.seek.value = String(Math.round(r));
      el.seek.style.setProperty('--p', Math.round(r / 10) + '%');
    }
    // 进度持久化（约每 4 秒一次）
    if (state.book && Math.floor(c) % 4 === 0) {
      state.book.lastTrack = state.index;
      state.book.lastTime = c;
      const total = state.tracks.length || 1;
      state.book.progress = Math.min(0.999, (state.index + (isFinite(d) && d > 0 ? c / d : 0)) / total);
      state.book.lastReadAt = Date.now();
      S.save();
    }
  }

  /* ---------- 音轨列表 ---------- */
  function syncTrackActive() {
    if (!el.tracks) return;
    el.tracks.querySelectorAll('.ab-tr').forEach((row) => {
      row.classList.toggle('on', Number(row.dataset.i) === state.index);
    });
  }

  function renderTracks() {
    if (!el.tracks) return;
    el.tracks.innerHTML = state.tracks.map((tr, i) => `
      <div class="ab-tr${i === state.index ? ' on' : ''}" data-i="${i}">
        <span class="num">${i + 1}</span>
        <span class="nm" title="${U.esc(tr.title || '')}">${U.esc(tr.title || t('ab.trackN', { n: i + 1 }))}</span>
        <span class="du">${tr.duration ? fmt(tr.duration) : ''}</span>
      </div>`).join('');
    syncTrackActive();
  }

  /* ---------- 定时关闭 ---------- */
  function setSleep(minutes) {
    state.sleepTimer = Number(minutes) || 0;
    clearTimeout(state._sleepHandle);
    if (!state.sleepTimer) {
      state.sleepAt = 0;
      if (el.status) el.status.textContent = '';
      return;
    }
    state.sleepAt = Date.now() + state.sleepTimer * 60000;
    el.audio.pause();
    play();
    // 立即刷新一次倒计时：否则要在下一个 timeupdate 才有文案，
    // 暂停状态下 timeupdate 不触发，用户点了定时却看不到任何反馈
    tickSleep();
    state._sleepHandle = setTimeout(() => {
      el.audio.pause();
      syncPlayIcon();
      state.sleepTimer = 0;
      state.sleepAt = 0;
      if (el.sleep) {
        el.sleep.querySelectorAll('button[data-min]').forEach((x) => {
          x.classList.toggle('on', x.dataset.min === '0');
        });
      }
      if (el.status) el.status.textContent = t('ab.sleepDone');
    }, state.sleepTimer * 60000);
  }

  function tickSleep() {
    if (!state.sleepAt || !el.status) return;
    const left = Math.max(0, state.sleepAt - Date.now());
    const m = Math.floor(left / 60000);
    const s = Math.floor((left % 60000) / 1000);
    el.status.textContent = t('ab.sleepLeft', { time: `${m}:${String(s).padStart(2, '0')}` });
  }

  /* ---------- 打开 / 关闭 ---------- */
  function open(bookId) {
    const book = S.findBook(bookId);
    if (!book) return;
    const tracks = Array.isArray(book.tracks) ? book.tracks.filter((x) => x && x.rel) : [];
    if (!tracks.length) {
      UI.toast(t('ab.noTracks'));
      return;
    }
    state.open = true;
    abSessionStart = Date.now();
    abPlayed = false;
    state.bookId = bookId;
    state.book = book;
    state.tracks = tracks;
    state.index = Math.max(0, Math.min(tracks.length - 1, Number(book.lastTrack) || 0));

    el.root.classList.add('on');
    el.root.setAttribute('aria-hidden', 'false');
    el.title.textContent = book.title || t('type.audiobook');
    el.meta.textContent = [book.author, t('ab.trackCount', { n: tracks.length })].filter(Boolean).join(' · ');

    // 封面
    if (el.art) {
      const cover = book.cover ? 'folio-file:///' + encodeURI(String(book.cover).replace(/\\/g, '/')) : '';
      el.art.innerHTML = cover
        ? `<img src="${U.esc(cover)}" alt="">`
        : U.genCoverHTML(book, 'ab');
    }

    renderTracks();
    applyPrefs();
    el.audio.src = '';
    loadTrack(state.index, Number(book.lastTime) || 0);
    syncPlayIcon();
    tickSleep();
  }

  /* v1.8.0：收听时长统计 —— 仅当本次会话真正播放过才计入 */
  let abSessionStart = 0;
  let abPlayed = false;

  function abFlush() {
    if (abSessionStart && abPlayed) {
      S.addReadingTime('listen', Date.now() - abSessionStart);
    }
    abSessionStart = 0;
    abPlayed = false;
  }

  function close() {
    if (!state.open) return;
    abFlush();
    if (window.REST) REST.setActive('listen', false);
    el.audio.pause();
    el.audio.removeAttribute('src');
    el.audio.load();
    state.open = false;
    state.book = null;
    state.tracks = [];
    clearTimeout(state._sleepHandle);
    el.root.classList.remove('on');
    el.root.setAttribute('aria-hidden', 'true');
    S.saveNow();
    if (window.LIB && LIB.refresh) LIB.refresh();
  }

  /* ---------- 初始化 ---------- */
  function init() {
    cache();
    if (!el.root) return;

    el.close && el.close.addEventListener('click', close);

    el.play && el.play.addEventListener('click', () => { toggle(); });
    el.prev && el.prev.addEventListener('click', prev);
    el.next && el.next.addEventListener('click', () => next(false));

    el.listBtn && el.listBtn.addEventListener('click', () => {
      state.listOpen = !state.listOpen;
      el.root.classList.toggle('list-on', state.listOpen);
    });

    el.tracks && el.tracks.addEventListener('click', (e) => {
      const row = e.target.closest('.ab-tr');
      if (!row) return;
      loadTrack(Number(row.dataset.i), 0);
      play();
    });

    el.seek && el.seek.addEventListener('input', () => {
      state._seeking = true;
      const d = el.audio.duration;
      if (isFinite(d) && d > 0) {
        const r = Number(el.seek.value) / 1000;
        el.seek.style.setProperty('--p', Number(el.seek.value) / 10 + '%');
        if (el.cur) el.cur.textContent = fmt(r * d);
      }
    });
    el.seek && el.seek.addEventListener('change', () => {
      state._seeking = false;
      seekTo(Number(el.seek.value) / 1000);
    });

    el.rate && el.rate.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-rate]');
      if (!b) return;
      e.stopPropagation();
      const r = Number(b.dataset.rate) || 1;
      el.audio.playbackRate = r;
      el.rate.querySelectorAll('button[data-rate]').forEach((x) => x.classList.toggle('on', x === b));
      savePrefs();
    });

    el.volume && el.volume.addEventListener('input', () => {
      const v = Number(el.volume.value) / 100;
      el.audio.volume = Math.max(0, Math.min(1, v));
      if (el.volumeVal) el.volumeVal.textContent = Math.round(v * 100) + '%';
      el.volume.style.setProperty('--p', Number(el.volume.value) + '%');
    });
    el.volume && el.volume.addEventListener('change', savePrefs);

    el.sleep && el.sleep.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-min]');
      if (!b) return;
      e.stopPropagation();
      el.sleep.querySelectorAll('button[data-min]').forEach((x) => x.classList.toggle('on', x === b));
      setSleep(b.dataset.min);
    });

    /* 音频事件 */
    el.audio.addEventListener('timeupdate', updateTime);
    el.audio.addEventListener('durationchange', updateTime);
    el.audio.addEventListener('play', () => {
      syncPlayIcon();
      // 只有真的播放过才计收听时长，仅打开界面不算
      abPlayed = true;
      if (!abSessionStart) abSessionStart = Date.now();
      if (window.REST) REST.setActive('listen', true);
    });
    el.audio.addEventListener('pause', syncPlayIcon);
    el.audio.addEventListener('ended', () => next(true));
    el.audio.addEventListener('loadedmetadata', () => {
      updateTime();
      // 若偏好倍速，切轨后需重设（部分内核会重置）
      el.audio.playbackRate = Number(S.state.settings.audio && S.state.settings.audio.rate) || 1;
    });
    el.audio.addEventListener('error', () => {
      if (el.status) el.status.textContent = t('ab.error');
    });

    /* 定时关闭倒计时 */
    setInterval(() => { if (state.open) tickSleep(); }, 1000);

    /* 键盘 */
    document.addEventListener('keydown', (e) => {
      if (!state.open) return;
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.code === 'Space') { e.preventDefault(); toggle(); }
      else if (e.code === 'ArrowRight') { e.preventDefault(); el.audio.currentTime += 15; }
      else if (e.code === 'ArrowLeft') { e.preventDefault(); el.audio.currentTime -= 15; }
      else if (e.code === 'Escape') { close(); }
    });

    applyPrefs();
  }

  window.AB = { init, open, close, toggle, next, prev, isOpen: () => state.open, currentId: () => state.bookId };
})();
