'use strict';
/**
 * WebDAV 客户端：PROPFIND / MKCOL / PUT / GET / DELETE。
 * 走 Electron net.fetch（自动沿用系统代理与证书库），Basic Auth。
 */
let FETCH = (typeof fetch === 'function' ? fetch : null);

/** 由主进程注入 Electron 的 net.fetch（沿用系统代理与证书库） */
function setFetcher(fn) { if (typeof fn === 'function') FETCH = fn; }

function authHeader(cfg) {
  if (!cfg || !cfg.user) return {};
  const raw = `${cfg.user}:${cfg.pass || ''}`;
  return { Authorization: 'Basic ' + Buffer.from(raw, 'utf8').toString('base64') };
}

/** 归一化 base url：去掉尾部斜杠，补齐协议 */
function baseUrl(cfg) {
  let u = String((cfg && cfg.url) || '').trim();
  if (!u) throw new Error('WebDAV 地址为空');
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  return u.replace(/\/+$/, '');
}

/** 拼接远端路径：base + dir + name */
function joinUrl(cfg, name) {
  const base = baseUrl(cfg);
  const dir = String((cfg && cfg.dir) || '').replace(/^\/+|\/+$/g, '');
  const seg = String(name || '').replace(/^\/+/, '');
  return [base, dir, seg].filter(Boolean).join('/');
}

async function req(cfg, method, url, opts = {}) {
  const headers = Object.assign({}, authHeader(cfg), opts.headers || {});
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeout || 30000);
  try {
    const res = await FETCH(url, {
      method,
      headers,
      body: opts.body,
      signal: controller.signal,
      redirect: 'follow',
    });
    return res;
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? '请求超时' : (e.message || String(e)));
  } finally {
    clearTimeout(timer);
  }
}

/** 逐级创建目录（忽略已存在） */
async function ensureDir(cfg, dirPath) {
  if (!dirPath) return;
  const parts = String(dirPath).split('/').filter(Boolean);
  let cur = baseUrl(cfg);
  for (const seg of parts) {
    cur = cur + '/' + encodeURIComponent(seg);
    try {
      const r = await req(cfg, 'MKCOL', cur, { timeout: 12000 });
      // 201 创建成功；405 已存在；409 父级缺失（顺序创建后一般不会出现）
      if (r.status >= 400 && r.status !== 405 && r.status !== 409) {
        const t = await r.text().catch(() => '');
        throw new Error(`MKCOL ${r.status} ${t.slice(0, 120)}`);
      }
    } catch (e) {
      if (!/MKCOL 405/.test(e.message)) throw e;
    }
  }
}

/** 连通性测试：PROPFIND Depth:0 */
async function test(cfg) {
  const url = baseUrl(cfg) + '/';
  const r = await req(cfg, 'PROPFIND', url, {
    headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
    body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:displayname/></d:prop></d:propfind>',
    timeout: 15000,
  });
  if (r.status === 401 || r.status === 403) throw new Error('认证失败（' + r.status + '）');
  if (r.status >= 400) throw new Error('服务器返回 ' + r.status);
  const body = await r.text().catch(() => '');
  return { status: r.status, reachable: true, dav: /DAV:/i.test(body) || r.status === 207 };
}

/** 列出远端目录内的文件（仅一层） */
async function list(cfg) {
  const url = joinUrl(cfg, '') + '/';
  const r = await req(cfg, 'PROPFIND', url, {
    headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
    body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:getcontentlength/><d:getlastmodified/><d:resourcetype/></d:prop></d:propfind>',
    timeout: 20000,
  });
  if (r.status === 404) return [];
  if (r.status >= 400) throw new Error('目录读取失败 ' + r.status);
  const xml = await r.text().catch(() => '');
  const out = [];
  const re = /<(?:d:)?response\b[\s\S]*?<\/(?:d:)?response>/gi;
  const blocks = xml.match(re) || [];
  for (const b of blocks) {
    const pick = (tag) => {
      const m = new RegExp(`<(?:d:)?${tag}[^>]*>([\\s\\S]*?)</(?:d:)?${tag}>`, 'i').exec(b);
      return m ? m[1].trim() : '';
    };
    const href = pick('href');
    if (!href) continue;
    const name = decodeURIComponent(pick('displayname') || href.replace(/\/+$/, '').split('/').pop() || '');
    const isDir = /<(?:d:)?collection\b/i.test(b);
    if (isDir || !name) continue;
    out.push({
      name,
      href,
      bytes: Number(pick('getcontentlength') || 0),
      modified: pick('getlastmodified') || '',
    });
  }
  return out.sort((a, b) => String(b.modified).localeCompare(String(a.modified)));
}

/** 上传字节 */
async function upload(cfg, name, buffer) {
  const url = joinUrl(cfg, name);
  const r = await req(cfg, 'PUT', url, {
    headers: { 'Content-Type': 'application/zip' },
    body: buffer,
    timeout: 120000,
  });
  if (r.status >= 400) {
    const t = await r.text().catch(() => '');
    throw new Error(`上传失败 ${r.status} ${t.slice(0, 120)}`);
  }
  return { name, bytes: buffer.length, status: r.status };
}

/** 下载字节 */
async function download(cfg, name) {
  const url = joinUrl(cfg, name);
  const r = await req(cfg, 'GET', url, { timeout: 120000 });
  if (r.status >= 400) throw new Error('下载失败 ' + r.status);
  return Buffer.from(await r.arrayBuffer());
}

async function remove(cfg, name) {
  const r = await req(cfg, 'DELETE', joinUrl(cfg, name), { timeout: 30000 });
  if (r.status >= 400 && r.status !== 404) throw new Error('删除失败 ' + r.status);
  return true;
}

module.exports = { setFetcher, test, list, upload, download, remove, ensureDir, baseUrl, joinUrl };
