'use strict';
/**
 * 第三方平台导入：微信读书 / 喜马拉雅。
 *
 * 设计取舍：
 *  - 扫码登录依赖平台私有接口，端点可能随版本变化，因此每个动作都准备多组候选端点，
 *    任一成功即采用；全部失败时把最后一次真实错误抛给界面，并保留「粘贴 Cookie」作为兜底通道。
 *  - 只做读取：不写任何平台侧数据，不代用户发表内容。
 */
const { net } = require('electron');

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/126.0 Safari/537.36 Folio/1.4';

const PLATFORMS = {
  weread: {
    id: 'weread',
    name: '微信读书',
    home: 'https://weread.qq.com/',
    kind: 'book',
  },
  ximalaya: {
    id: 'ximalaya',
    name: '喜马拉雅',
    home: 'https://www.ximalaya.com/',
    kind: 'audio',
  },
};

function platform(id) {
  const p = PLATFORMS[id];
  if (!p) throw new Error('未知平台：' + id);
  return p;
}

/* ---------------- 基础请求 ---------------- */
async function req(url, opts = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeout || 20000);
  try {
    const res = await net.fetch(url, {
      method: opts.method || 'GET',
      headers: Object.assign({
        'User-Agent': UA,
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      }, opts.headers || {}),
      body: opts.body,
      signal: controller.signal,
      redirect: 'follow',
    });
    const setCookie = typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers.get('set-cookie')].filter(Boolean);
    const text = opts.raw ? '' : await res.text().catch(() => '');
    const buf = opts.raw ? Buffer.from(await res.arrayBuffer()) : null;
    return { status: res.status, text, buf, setCookie, headers: res.headers };
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? '请求超时' : (e.message || String(e)));
  } finally {
    clearTimeout(timer);
  }
}

/** set-cookie 数组 → "k=v; k2=v2" */
function cookieOf(setCookieArr) {
  const kv = {};
  for (const line of setCookieArr || []) {
    const head = String(line).split(';')[0];
    const i = head.indexOf('=');
    if (i > 0) kv[head.slice(0, i).trim()] = head.slice(i + 1).trim();
  }
  return Object.keys(kv).map((k) => k + '=' + kv[k]).join('; ');
}

async function jsonOf(promise) {
  const r = await promise;
  try { return { r, json: JSON.parse(r.text) }; } catch (_) { return { r, json: null }; }
}

/* ================= 微信读书 ================= */
const WR = {
  async qrStart() {
    // 先访问首页拿基础 cookie，再申请二维码
    let baseCookie = '';
    try {
      const home = await req('https://weread.qq.com/');
      baseCookie = cookieOf(home.setCookie);
    } catch (_) {}

    const candidates = [
      { url: 'https://weread.qq.com/web/login/getQRCode', method: 'POST' },
      { url: 'https://weread.qq.com/web/login/getQRCode', method: 'GET' },
      { url: 'https://weread.qq.com/api/login/getQRCode', method: 'POST' },
    ];
    let lastErr = null;
    for (const c of candidates) {
      try {
        const { r, json } = await jsonOf(req(c.url, {
          method: c.method,
          headers: Object.assign({ Referer: 'https://weread.qq.com/' },
            baseCookie ? { Cookie: baseCookie } : {}),
          body: c.method === 'POST' ? '' : undefined,
        }));
        if (!json) { lastErr = new Error('返回非 JSON（' + r.status + '）'); continue; }
        const ticket = json.uid || json.qrCodeId || json.ticket || (json.data && (json.data.uid || json.data.qrCodeId));
        const img = json.qrcode || json.qrCode || json.img || (json.data && (json.data.qrcode || json.data.img));
        if (ticket && img) {
          return {
            ticket: String(ticket),
            image: /^data:/.test(img) ? img : 'data:image/png;base64,' + String(img).replace(/^data:image\/png;base64,/, ''),
            cookie: baseCookie,
            via: c.url,
          };
        }
        lastErr = new Error('二维码响应缺少字段');
      } catch (e) { lastErr = e; }
    }
    throw new Error('无法获取微信读书二维码：' + (lastErr ? lastErr.message : '未知错误') +
      '。可改用「粘贴 Cookie」方式导入。');
  },

  async qrPoll(ticket) {
    const urls = [
      'https://weread.qq.com/web/login/getLoginInfo?uid=' + encodeURIComponent(ticket),
      'https://weread.qq.com/web/login/getLoginInfo?qrCodeId=' + encodeURIComponent(ticket),
      'https://weread.qq.com/api/login/getLoginInfo?uid=' + encodeURIComponent(ticket),
    ];
    let lastErr = null;
    for (const u of urls) {
      try {
        const { r, json } = await jsonOf(req(u, { headers: { Referer: 'https://weread.qq.com/' } }));
        if (!json) { lastErr = new Error('返回非 JSON（' + r.status + '）'); continue; }
        const st = json.status != null ? Number(json.status) : Number(json.state);
        // 约定：0 成功 / 1 待扫码 / 2 已扫码待确认 / 3+ 失效
        if (st === 0 && (json.vid || json.skey || (json.data && json.data.vid))) {
          const d = json.data || json;
          const cookie = [
            d.vid ? 'wr_vid=' + d.vid : '',
            d.skey ? 'wr_skey=' + d.skey : '',
            d.accessToken ? 'wr_accessToken=' + d.accessToken : '',
          ].filter(Boolean).join('; ');
          return { status: 'confirmed', cookie, user: d.vid ? String(d.vid) : '' };
        }
        if (st === 2) return { status: 'scanned' };
        if (st === 1 || st === 0) return { status: 'waiting' };
        return { status: 'expired' };
      } catch (e) { lastErr = e; }
    }
    throw new Error('轮询登录状态失败：' + (lastErr ? lastErr.message : '未知错误'));
  },

  /** 书架同步：取得书籍元数据（不下载正文） */
  async shelf(cookie) {
    if (!cookie) throw new Error('缺少登录凭据');
    const urls = [
      'https://weread.qq.com/web/shelf/sync',
      'https://weread.qq.com/api/shelf/sync',
    ];
    let lastErr = null;
    for (const u of urls) {
      try {
        const { r, json } = await jsonOf(req(u, { headers: { Cookie: cookie, Referer: 'https://weread.qq.com/web/shelf' } }));
        if (!json) { lastErr = new Error('返回非 JSON（' + r.status + '）'); continue; }
        const books = json.books || (json.data && json.data.books) || [];
        if (!Array.isArray(books) || !books.length) {
          lastErr = new Error('书架为空或凭据已失效');
          continue;
        }
        return books.map((b) => {
          const info = b.bookInfo || b;
          const id = info.bookId || info.book_id || b.bookId || '';
          return {
            platform: 'weread',
            platformId: String(id),
            title: info.title || info.name || '未命名',
            author: info.author || info.authorName || '',
            cover: info.cover || info.coverUrl || '',
            intro: info.intro || info.description || '',
            progress: b.readingProgress != null ? Number(b.readingProgress) / 100 : 0,
            lastChapter: b.chapterTitle || b.progress && b.progress.chapterTitle || '',
            url: id ? 'https://weread.qq.com/web/bookDetail/' + encodeURIComponent(id) : '',
          };
        }).filter((x) => x.title);
      } catch (e) { lastErr = e; }
    }
    throw new Error('读取微信读书书架失败：' + (lastErr ? lastErr.message : '未知错误'));
  },
};

/* ================= 喜马拉雅 ================= */
const XM = {
  async qrStart() {
    let baseCookie = '';
    try {
      const home = await req('https://www.ximalaya.com/');
      baseCookie = cookieOf(home.setCookie);
    } catch (_) {}

    const candidates = [
      'https://passport.ximalaya.com/web/qrCode/getQrCode',
      'https://passport.ximalaya.com/api/qrCode/getQrCode',
      'https://www.ximalaya.com/passport/qrCode',
    ];
    let lastErr = null;
    for (const u of candidates) {
      try {
        const { r, json } = await jsonOf(req(u, {
          method: 'POST',
          headers: Object.assign({ Referer: 'https://www.ximalaya.com/' },
            baseCookie ? { Cookie: baseCookie } : {}),
          body: '',
        }));
        if (!json) { lastErr = new Error('返回非 JSON（' + r.status + '）'); continue; }
        const ticket = json.qrCodeId || json.id || (json.data && json.data.qrCodeId);
        const img = json.img || json.qrCode || (json.data && json.data.img);
        if (ticket && img) {
          return {
            ticket: String(ticket),
            image: /^data:/.test(img) ? img : 'data:image/png;base64,' + String(img).replace(/^data:image\/png;base64,/, ''),
            cookie: baseCookie,
            via: u,
          };
        }
        lastErr = new Error('二维码响应缺少字段');
      } catch (e) { lastErr = e; }
    }
    throw new Error('无法获取喜马拉雅二维码：' + (lastErr ? lastErr.message : '未知错误') +
      '。可改用「粘贴 Cookie」方式导入。');
  },

  async qrPoll(ticket) {
    const urls = [
      'https://passport.ximalaya.com/web/qrCode/checkQrCode?qrCodeId=' + encodeURIComponent(ticket),
      'https://passport.ximalaya.com/api/qrCode/checkQrCode?qrCodeId=' + encodeURIComponent(ticket),
    ];
    let lastErr = null;
    for (const u of urls) {
      try {
        const { r, json } = await jsonOf(req(u, { headers: { Referer: 'https://www.ximalaya.com/' } }));
        if (!json) { lastErr = new Error('返回非 JSON（' + r.status + '）'); continue; }
        const state = Number(json.state != null ? json.state : json.status);
        const cookie = cookieOf(r.setCookie) || (json.cookie || '');
        // 喜马拉雅：1 待扫码 / 2 已扫码待确认 / 3 登录成功
        if (state === 3) return { status: 'confirmed', cookie, user: json.nickName || json.uid || '' };
        if (state === 2) return { status: 'scanned' };
        if (state === 1) return { status: 'waiting' };
        if (state === 0 || state === 4) return { status: 'expired' };
        if (cookie) return { status: 'confirmed', cookie };
        return { status: 'waiting' };
      } catch (e) { lastErr = e; }
    }
    throw new Error('轮询登录状态失败：' + (lastErr ? lastErr.message : '未知错误'));
  },

  /** 书架 / 订阅：返回专辑列表 */
  async shelf(cookie) {
    if (!cookie) throw new Error('缺少登录凭据');
    const urls = [
      'https://www.ximalaya.com/revision/subscribed?page=1',
      'https://www.ximalaya.com/revision/user/myAlbum?page=1',
      'https://mobile.ximalaya.com/favorite-album/v1/subscribe-album',
    ];
    let lastErr = null;
    for (const u of urls) {
      try {
        const { r, json } = await jsonOf(req(u, { headers: { Cookie: cookie, Referer: 'https://www.ximalaya.com/' } }));
        if (!json) { lastErr = new Error('返回非 JSON（' + r.status + '）'); continue; }
        const raw = json.albums || json.list || (json.data && (json.data.albums || json.data.list)) || [];
        if (!Array.isArray(raw) || !raw.length) { lastErr = new Error('书架为空或凭据已失效'); continue; }
        return raw.map((a) => ({
          platform: 'ximalaya',
          platformId: String(a.albumId || a.id || ''),
          title: a.title || a.albumTitle || '未命名专辑',
          author: a.nickname || a.author || a.announcerName || '',
          cover: a.cover || a.coverUrl || a.coverLarge || '',
          intro: a.intro || a.description || '',
          tracks: Number(a.tracks || a.trackCount || 0),
          url: a.albumId || a.id ? 'https://www.ximalaya.com/album/' + (a.albumId || a.id) : '',
        })).filter((x) => x.title);
      } catch (e) { lastErr = e; }
    }
    throw new Error('读取喜马拉雅书架失败：' + (lastErr ? lastErr.message : '未知错误'));
  },

  /** 取专辑音轨（需要专辑 id） */
  async tracks(albumId, cookie) {
    const id = String(albumId || '').replace(/[^\d]/g, '');
    if (!id) throw new Error('专辑 ID 无效');
    const urls = [
      'https://www.ximalaya.com/revision/album/v1/getTracksList?albumId=' + id + '&pageNum=1&pageSize=60',
      'https://mobile.ximalaya.com/mobile/v1/album/track?albumId=' + id + '&pageId=1&pageSize=60',
    ];
    let lastErr = null;
    for (const u of urls) {
      try {
        const { r, json } = await jsonOf(req(u, {
          headers: Object.assign({ Referer: 'https://www.ximalaya.com/album/' + id },
            cookie ? { Cookie: cookie } : {}),
        }));
        if (!json) { lastErr = new Error('返回非 JSON（' + r.status + '）'); continue; }
        const list = (json.data && (json.data.tracks || json.data.list)) || json.list || json.tracks || [];
        if (!Array.isArray(list) || !list.length) { lastErr = new Error('专辑没有可用音轨'); continue; }
        return list.map((t) => ({
          title: t.title || t.trackTitle || '未命名',
          index: Number(t.index || t.trackId || 0),
          duration: Number(t.duration || 0),
          url: t.src || t.url || (t.playUrlList && t.playUrlList[0] && t.playUrlList[0].url) || '',
        })).filter((t) => t.title);
      } catch (e) { lastErr = e; }
    }
    throw new Error('获取音轨失败：' + (lastErr ? lastErr.message : '未知错误'));
  },
};

function impl(id) {
  platform(id);
  return id === 'weread' ? WR : XM;
}

module.exports = {
  PLATFORMS,
  list: () => Object.keys(PLATFORMS).map((k) => PLATFORMS[k]),
  qrStart: (id) => impl(id).qrStart(),
  qrPoll: (id, ticket) => impl(id).qrPoll(ticket),
  shelf: (id, cookie) => impl(id).shelf(cookie),
  tracks: (id, albumId, cookie) => impl(id).tracks(albumId, cookie),
  fetchBook: async (url, opts) => req(url, opts),
  cookieOf,
};
