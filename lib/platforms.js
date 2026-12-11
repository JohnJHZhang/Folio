'use strict';
/**
 * 第三方平台导入：微信读书 / 喜马拉雅 / 书旗 / 起点 / 番茄。
 *
 * 设计取舍：
 *  - 各平台的可用通道差别很大，所以每个平台显式声明 capabilities：
 *      qr      扫码登录（依赖平台私有接口，端点极易失效）
 *      cookie  粘贴 Cookie 读取书架
 *      search  公开搜索页拉取书目（无需登录）
 *    界面上按 capabilities 决定显示哪些入口，不再一律先试扫码再报错。
 *  - v1.8.1 实测（2026-12）：
 *      · 喜马拉雅 passport 二维码接口已全部下线（web/api 均为 404，
 *        旧路径 403），任何实现都拿不到二维码。因此该平台主通道改为
 *        「粘贴 Cookie」，扫码入口直接隐藏而不是让用户点了再失败。
 *      · 书旗搜索页结构稳定、可直接解析，故提供 search 通道。
 *      · 起点 / 番茄有 WAF 挑战（起点返回 202 + probe.js），只能走 Cookie。
 *  - 只做读取：不写任何平台侧数据，不代用户发表内容。
 */
const { net } = require('electron');

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/126.0 Safari/537.36 Volumen/1.9';

const PLATFORMS = {
  weread: {
    id: 'weread',
    name: '微信读书',
    home: 'https://weread.qq.com/',
    kind: 'book',
    caps: { qr: true, cookie: true, search: false },
  },
  ximalaya: {
    id: 'ximalaya',
    name: '喜马拉雅',
    home: 'https://www.ximalaya.com/',
    kind: 'audio',
    /*
     * v1.8.1：扫码通道保留代码但默认关闭（caps.qr = false）。
     * 端点已下线，继续展示二维码入口只会让用户每次点都看到
     * 「无法获取二维码：返回非 JSON（200）」。
     */
    caps: { qr: false, cookie: true, search: false },
  },
  shuqi: {
    id: 'shuqi',
    name: '书旗小说',
    home: 'https://www.shuqi.com/',
    kind: 'book',
    caps: { qr: false, cookie: true, search: true },
  },
  qidian: {
    id: 'qidian',
    name: '起点读书',
    home: 'https://www.qidian.com/',
    kind: 'book',
    caps: { qr: false, cookie: true, search: false },
  },
  fanqie: {
    id: 'fanqie',
    name: '番茄小说',
    home: 'https://fanqienovel.com/',
    kind: 'book',
    caps: { qr: false, cookie: true, search: false },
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
    throw new Error('喜马拉雅已停止提供二维码登录接口（官方端点全部下线），' +
      '请改用「粘贴 Cookie」方式导入：在浏览器登录 ximalaya.com 后，' +
      '从开发者工具 Network 里复制任意请求的 Cookie 头粘贴进来。');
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

  /**
   * 书架 / 订阅：返回专辑列表。
   * v1.8.1：原来只试三个固定的订阅接口，且不接受关键词——接口失效时
   * 用户即使粘了 Cookie 也只能看到一个 404。现在把关键词一并交进来，
   * 订阅接口全部失败时退到公开搜索，至少能拿到可导入的专辑。
   */
  async shelf(cookie, kw) {
    if (!cookie) throw new Error('缺少登录凭据');
    const urls = [
      'https://www.ximalaya.com/revision/subscribed?page=1',
      'https://www.ximalaya.com/revision/user/myAlbum?page=1',
      'https://mobile.ximalaya.com/favorite-album/v1/subscribe-album',
    ];
    let lastErr = null;
    const mapAlbum = (a) => ({
      platform: 'ximalaya',
      platformId: String(a.albumId || a.id || ''),
      title: a.title || a.albumTitle || '未命名专辑',
      author: a.nickname || a.author || a.announcerName || '',
      cover: a.cover || a.coverUrl || a.coverLarge || '',
      intro: a.intro || a.description || '',
      tracks: Number(a.tracks || a.trackCount || 0),
      url: a.albumId || a.id ? 'https://www.ximalaya.com/album/' + (a.albumId || a.id) : '',
    });
    for (const u of urls) {
      try {
        const { r, json } = await jsonOf(req(u, { headers: { Cookie: cookie, Referer: 'https://www.ximalaya.com/' } }));
        if (!json) { lastErr = new Error('返回非 JSON（' + r.status + '）'); continue; }
        const raw = json.albums || json.list || (json.data && (json.data.albums || json.data.list)) || [];
        if (!Array.isArray(raw) || !raw.length) { lastErr = new Error('书架为空或凭据已失效'); continue; }
        return raw.map(mapAlbum).filter((x) => x.title);
      } catch (e) { lastErr = e; }
    }
    // 订阅接口全部不可用时，退到公开搜索（需要关键词）
    const key = String(kw || '').trim();
    if (key) {
      try {
        const u = 'https://www.ximalaya.com/revision/search/main?kw=' + encodeURIComponent(key) +
          '&page=1&spellchecker=true&condition=relation&rows=20&type=album';
        const { r, json } = await jsonOf(req(u, { headers: { Cookie: cookie, Referer: 'https://www.ximalaya.com/' } }));
        if (json) {
          const d = json.data || {};
          const raw = (d.album && d.album.docs) || d.docs || d.list || [];
          if (Array.isArray(raw) && raw.length) {
            return raw.map(mapAlbum).filter((x) => x.title);
          }
        }
        lastErr = new Error('搜索接口也没有返回专辑');
      } catch (e) { lastErr = e; }
    }
    throw new Error('读取喜马拉雅书架失败：' + (lastErr ? lastErr.message : '未知错误') +
      '。订阅接口已调整，可填入关键词改用搜索导入。');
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

/* ================= 通用：从 HTML 里抽书目 ================= */
/**
 * 很多平台的「书架」页面是前端渲染的空壳，但它们的**搜索页**在服务端
 * 就带出了完整书目。所以对无法读取私人书架的站点，退一步提供
 * 「按关键词拉公开书目」的能力——用户粘上 Cookie 之后能搜到想导入的书，
 * 比一个永远连不上的登录入口有用。
 */
function absUrl(base, href) {
  if (!href) return '';
  if (/^https?:/i.test(href)) return href;
  try { return new URL(href, base).toString(); } catch (_) { return href; }
}

/** 去掉高亮标签 <i class="hl">字</i> 等，还原成连续文本 */
function stripTags(s) {
  return String(s || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 书旗搜索页解析：<a class="bname" href="/book/ID.html">书名</a> + .bauthor + .book-newc */
function parseShuqi(html, base) {
  const out = [];
  const seen = new Set();
  /*
   * 结构（实测 2026-12）：
   *   精确匹配区  <a class="bname" href="/book/53258.html">斗破苍穹</a>
   *               <div class="bauthor">作者：天蚕土豆</div>
   *   列表区      <a class="book-name" href="/book/N.html">…</a>
   *               <p class="book-autor"><a …>作者：X</a></p>
   *               <p class="book-newc">简介…</p>
   * 两种都收，只要 href 指向 /book/<数字>.html。
   */
  const reLink = /<a[^>]*class="(?:bname|book-name)"[^>]*href="([^"]*\/book\/(\d+)\.html)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = reLink.exec(html))) {
    const url = absUrl(base, m[1]);
    const id = m[2];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const title = stripTags(m[3]);
    if (!title) continue;
    // 在链接之后的一段范围里找作者与简介
    const tail = html.slice(m.index, m.index + 2600);
    const au = tail.match(/class="(?:bauthor|book-autor)"[^>]*>([\s\S]{0,120}?)<\/(?:div|p)>/i);
    const intro = tail.match(/class="book-newc"[^>]*>([\s\S]{0,600}?)<\/p>/i);
    const cover = tail.match(/<img[^>]+src="(https?:\/\/[^"]+\.(?:jpg|jpeg|png|webp))"/i);
    out.push({
      platform: 'shuqi',
      platformId: id,
      title,
      author: au ? stripTags(au[1]).replace(/^作者[:：]\s*/, '') : '',
      cover: cover ? cover[1] : '',
      intro: intro ? stripTags(intro[1]).slice(0, 300) : '',
      url,
    });
  }
  return out;
}

/* ================= 书旗小说 ================= */
const SQ = {
  async qrStart() { throw new Error('书旗不支持扫码登录'); },

  async qrPoll() { return { status: 'expired' }; },

  /**
   * 书架：书旗的私人书架接口未公开，且页面为前端渲染。
   * 这里退化为「用 Cookie 走搜索页」，把该关键词下的书目交回界面。
   * 与其给用户一个永远 404 的入口，不如让 Cookie 至少换来可用的书目。
   */
  async shelf(cookie, kw) {
    const key = String(kw || '').trim() || '小说';
    const list = await this.search(key, cookie);
    if (!list.length) throw new Error('书旗搜索没有返回书目，换个关键词试试');
    return list;
  },

  async search(kw, cookie) {
    const u = 'https://www.shuqi.com/search?keyword=' + encodeURIComponent(kw);
    const r = await req(u, {
      headers: Object.assign({
        Referer: 'https://www.shuqi.com/',
        Accept: 'text/html,application/xhtml+xml',
      }, cookie ? { Cookie: cookie } : {}),
    });
    if (r.status !== 200) throw new Error('书旗搜索返回 HTTP ' + r.status);
    const list = parseShuqi(r.text, 'https://www.shuqi.com/');
    if (!list.length) throw new Error('书旗搜索页结构变化，未能解析出书目');
    return list;
  },

  async tracks() { throw new Error('书旗没有音轨'); },
};

/* ================= 起点读书 ================= */
const QD = {
  async qrStart() { throw new Error('起点不支持扫码登录'); },
  async qrPoll() { return { status: 'expired' }; },

  /**
   * 起点有 WAF：未带有效 Cookie 时搜索页返回 202 + JS 挑战，正文为空。
   * 因此这里只做「有 Cookie 才尝试」，并把挑战页面明确识别出来，
   * 而不是抛一个含糊的 JSON 解析错误。
   */
  async shelf(cookie, kw) {
    if (!cookie) throw new Error('起点需要先在浏览器登录后粘贴 Cookie');
    const key = String(kw || '').trim();
    const u = key
      ? 'https://www.qidian.com/so/' + encodeURIComponent(key) + '.html'
      : 'https://my.qidian.com/bookcase';
    const r = await req(u, {
      headers: {
        Cookie: cookie,
        Referer: 'https://www.qidian.com/',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (r.status === 202 || r.text.length < 600) {
      throw new Error('起点返回了人机校验页（HTTP ' + r.status +
        '），Cookie 未通过校验。请重新从浏览器复制完整 Cookie 后再试。');
    }
    const list = parseGenericBookList(r.text, 'https://www.qidian.com/', 'qidian', key);
    if (!list.length) throw new Error('未能从起点页面解析出书目，可能是页面结构变化或 Cookie 已失效');
    return list;
  },

  async search(kw, cookie) { return this.shelf(cookie, kw); },
  async tracks() { throw new Error('起点没有音轨'); },
};

/* ================= 番茄小说 ================= */
const FQ = {
  async qrStart() { throw new Error('番茄不支持扫码登录'); },
  async qrPoll() { return { status: 'expired' }; },

  async shelf(cookie, kw) {
    if (!cookie) throw new Error('番茄需要先在浏览器登录后粘贴 Cookie');
    const key = String(kw || '').trim();
    const u = key
      ? 'https://fanqienovel.com/api/author/search/search_book/v1?filter=127&page_count=10&page_index=0&query_type=0&query_word=' + encodeURIComponent(key)
      : 'https://fanqienovel.com/bookshelf';
    const r = await req(u, {
      headers: {
        Cookie: cookie,
        Referer: 'https://fanqienovel.com/',
        Accept: key ? 'application/json' : 'text/html,application/xhtml+xml',
      },
    });
    let json = null;
    try { json = JSON.parse(r.text); } catch (_) {}
    if (json) {
      const arr = json.book_data || json.data || json.book_list || [];
      const list = (Array.isArray(arr) ? arr : []).map((b) => ({
        platform: 'fanqie',
        platformId: String(b.book_id || b.bookId || b.id || ''),
        title: b.book_name || b.bookName || b.title || '',
        author: b.author || b.author_name || '',
        cover: b.thumb_url || b.cover || '',
        intro: b.abstract || b.description || '',
        url: (b.book_id || b.id) ? 'https://fanqienovel.com/page/' + (b.book_id || b.id) : '',
      })).filter((x) => x.title);
      if (list.length) return list;
      throw new Error('番茄接口返回了数据但没有书目（' + (json.message || json.code || '空列表') + '）');
    }
    // 落到 HTML 通道
    if (r.status !== 200) throw new Error('番茄返回 HTTP ' + r.status);
    if (r.text.length < 1200) {
      throw new Error('番茄返回内容过短，Cookie 可能已失效或触发了人机校验');
    }
    const list = parseGenericBookList(r.text, 'https://fanqienovel.com/', 'fanqie', key);
    if (!list.length) throw new Error('未能从番茄页面解析出书目，可能是页面结构变化');
    return list;
  },

  async search(kw, cookie) { return this.shelf(cookie, kw); },
  async tracks() { throw new Error('番茄没有音轨'); },
};

/**
 * 通用书目解析：对没有专属选择器的站点，按「/book/xxx」或「/page/xxx」
 * 这类链接 + 邻近文本兜底。命中率不如专属解析，但比直接报错好。
 */
function parseGenericBookList(html, base, platform, hint) {
  const out = [];
  const seen = new Set();
  const re = /<a[^>]+href="([^"]*(?:\/book\/|\/page\/|\/info\/)[^"]*)"[^>]*>([\s\S]{1,80}?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 60) {
    const url = absUrl(base, m[1]);
    const title = stripTags(m[2]);
    if (!title || title.length < 2 || seen.has(url)) continue;
    // 过滤导航类文本
    if (/^(首页|登录|注册|书架|排行|分类|更多|下一页|上一页)$/.test(title)) continue;
    seen.add(url);
    const tail = html.slice(m.index, m.index + 900);
    const cover = tail.match(/<img[^>]+(?:src|data-src)="(https?:\/\/[^"]+)"/i);
    out.push({
      platform,
      platformId: (url.match(/(\d{3,})/) || [])[1] || '',
      title,
      author: '',
      cover: cover ? cover[1] : '',
      intro: '',
      url,
    });
  }
  return out;
}

function impl(id) {
  platform(id);
  if (id === 'weread') return WR;
  if (id === 'ximalaya') return XM;
  if (id === 'shuqi') return SQ;
  if (id === 'qidian') return QD;
  if (id === 'fanqie') return FQ;
  throw new Error('未知平台：' + id);
}

module.exports = {
  PLATFORMS,
  list: () => Object.keys(PLATFORMS).map((k) => PLATFORMS[k]),
  caps: (id) => platform(id).caps || { qr: false, cookie: true, search: false },
  qrStart: (id) => impl(id).qrStart(),
  qrPoll: (id, ticket) => impl(id).qrPoll(ticket),
  shelf: (id, cookie, kw) => impl(id).shelf(cookie, kw),
  tracks: (id, albumId, cookie) => impl(id).tracks(albumId, cookie),
  /* 供冒烟测试直接验证解析器 */
  parseShuqi,
  parseGenericBookList,
  fetchBook: async (url, opts) => req(url, opts),
  cookieOf,
};
