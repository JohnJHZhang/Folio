'use strict';
/**
 * 极简 SMTP 客户端：支持 465 直连 TLS 与 587/25 STARTTLS，
 * AUTH LOGIN / PLAIN，可发送带单个附件的邮件（用于推送 Kindle）。
 * 仅用 Node 内置 net / tls / crypto，无第三方依赖。
 */
const net = require('net');
const tls = require('tls');
const crypto = require('crypto');
const os = require('os');

function b64(s) { return Buffer.from(String(s), 'utf8').toString('base64'); }

/* ---------- 连接封装：统一 read / write ---------- */
function makeConn(socket) {
  let buf = '';
  let closed = false;
  let failed = null;
  socket.setEncoding('utf8');
  socket.on('data', (d) => { buf += d; });
  socket.on('error', (e) => { failed = e; closed = true; });
  socket.on('close', () => { closed = true; });

  /** 从 buf 头部切出一条完整 SMTP 响应；不足一条返回 null */
  function take() {
    const lines = buf.split(/\r?\n/);
    if (lines.length < 2) return null;
    if (!/^\d{3}/.test(lines[0])) return null;
    const code = lines[0].slice(0, 3);
    let end = -1;
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (i === 0 && ln[3] === ' ') { end = i; break; }
      if (i > 0 && ln.startsWith(code + ' ')) { end = i; break; }
      // 遇到新响应的首行（不同码）说明上一条主体缺结束行，按上一行收束
      if (i > 0 && /^\d{3}[ -]/.test(ln) && !ln.startsWith(code)) { end = i - 1; break; }
    }
    if (end < 0) return null;
    const raw = lines.slice(0, end + 1).join('\n');
    buf = lines.slice(end + 1).join('\n');
    return { code: Number(code), text: raw, raw };
  }

  const api = {
    get socket() { return socket; },
    read(timeout = 20000) {
      return new Promise((resolve, reject) => {
        const started = Date.now();
        const tick = setInterval(() => {
          const r = take();
          if (r) { clearInterval(tick); resolve(r); return; }
          if (closed) {
            clearInterval(tick);
            reject(failed || new Error('连接已关闭'));
            return;
          }
          if (Date.now() - started > timeout) {
            clearInterval(tick);
            reject(new Error('SMTP 响应超时'));
          }
        }, 12);
      });
    },
    write(line) { try { socket.write(line + '\r\n'); } catch (_) {} },
    async cmd(line, expect = [250]) {
      api.write(line);
      const r = await api.read();
      if (expect.length && !expect.includes(r.code)) {
        throw new Error((r.text.split('\n')[0] || ('SMTP ' + r.code)).slice(0, 160));
      }
      return r;
    },
  };
  return api;
}

/* ---------- MIME ---------- */
function mimeHeader(v) {
  // 非 ASCII 主题走 RFC 2047
  if (/^[\x20-\x7e]*$/.test(v)) return v;
  return '=?UTF-8?B?' + b64(v) + '?=';
}

function guessMime(filename) {
  const ext = String(filename).toLowerCase().match(/\.([a-z0-9]+)$/);
  const m = {
    epub: 'application/epub+zip', pdf: 'application/pdf', mobi: 'application/x-mobipocket-ebook',
    azw3: 'application/vnd.amazon.ebook', azw: 'application/vnd.amazon.ebook',
    txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8',
    cbz: 'application/vnd.comicbook+zip', zip: 'application/zip',
  };
  return (ext && m[ext[1]]) || 'application/octet-stream';
}

function buildMessage({ from, fromName, to, subject, text, attachment }) {
  const boundary = 'folio_' + crypto.randomBytes(10).toString('hex');
  const domain = String(from).split('@')[1] || 'localhost';
  const lines = [];
  lines.push(`From: ${fromName ? mimeHeader(fromName) + ' ' : ''}<${from}>`);
  lines.push(`To: <${to}>`);
  lines.push(`Subject: ${mimeHeader(subject || 'Volumen')}`);
  lines.push(`Date: ${new Date().toUTCString()}`);
  lines.push(`Message-ID: <${crypto.randomBytes(8).toString('hex')}@${domain}>`);
  lines.push('MIME-Version: 1.0');
  lines.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
  lines.push('');
  lines.push(`--${boundary}`);
  lines.push('Content-Type: text/plain; charset=UTF-8');
  lines.push('Content-Transfer-Encoding: base64');
  lines.push('');
  lines.push(b64(text || ' ').replace(/(.{76})/g, '$1\r\n'));
  lines.push('');

  if (attachment && attachment.data) {
    // Kindle 只接受附件，正文可留空；文件名用 ASCII 安全化避免网关拒收
    const safeName = String(attachment.filename || 'book.epub')
      .replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    lines.push(`--${boundary}`);
    lines.push(`Content-Type: ${guessMime(attachment.filename)}; name="${safeName}"`);
    lines.push(`Content-Disposition: attachment; filename="${safeName}"`);
    lines.push('Content-Transfer-Encoding: base64');
    lines.push('');
    lines.push(attachment.data.toString('base64').replace(/(.{76})/g, '$1\r\n'));
    lines.push('');
  }
  lines.push(`--${boundary}--`);
  lines.push('');
  return lines.join('\r\n');
}

/* ---------- 会话 ---------- */
function connect(host, port, useTLS, timeout) {
  return new Promise((resolve, reject) => {
    const opts = { host, port, servername: host };
    const sock = useTLS
      ? tls.connect(Object.assign({}, opts, { rejectUnauthorized: false }), () => resolve(sock))
      : net.connect(Object.assign({}, opts), () => resolve(sock));
    const timer = setTimeout(() => { try { sock.destroy(); } catch (_) {} reject(new Error('连接超时')); }, timeout);
    sock.once('error', (e) => { clearTimeout(timer); reject(e); });
    sock.once('connect', () => clearTimeout(timer));
    if (useTLS) sock.once('secureConnect', () => clearTimeout(timer));
  });
}

/**
 * 发送邮件
 * @param {object} cfg { host, port, secure, user, pass, from, fromName, to, subject, text, attachment }
 */
async function send(cfg) {
  const host = String(cfg.host || '').trim();
  if (!host) throw new Error('SMTP 服务器为空');
  const port = Number(cfg.port) || (cfg.secure ? 465 : 587);
  const implicitTLS = !!cfg.secure || port === 465;
  const timeout = 25000;

  const socket = await connect(host, port, implicitTLS, timeout);
  let conn = makeConn(socket);

  const greet = await conn.read();
  if (greet.code !== 220) throw new Error('服务器未就绪：' + greet.text.split('\n')[0]);

  const heloName = os.hostname().replace(/[^\w.-]/g, '') || 'localhost';
  let ehlo = await conn.cmd('EHLO ' + heloName, [250]).catch(() => null);
  if (!ehlo) ehlo = await conn.cmd('HELO ' + heloName, [250]);

  // STARTTLS：非隐式 TLS 且服务器支持时升级
  if (!implicitTLS && /STARTTLS/i.test(ehlo.text)) {
    await conn.cmd('STARTTLS', [220]);
    const secure = await new Promise((resolve, reject) => {
      const s = tls.connect({ socket, servername: host, rejectUnauthorized: false }, () => resolve(s));
      s.once('error', reject);
    });
    conn = makeConn(secure);
    ehlo = await conn.cmd('EHLO ' + heloName, [250]);
  }

  const capText = ehlo.text;

  // 认证
  if (cfg.user) {
    if (/AUTH[^\n]*PLAIN/i.test(capText)) {
      const token = b64('\u0000' + cfg.user + '\u0000' + (cfg.pass || ''));
      await conn.cmd('AUTH PLAIN ' + token, [235]);
    } else {
      await conn.cmd('AUTH LOGIN', [334]);
      await conn.cmd(b64(cfg.user), [334]);
      await conn.cmd(b64(cfg.pass || ''), [503, 235]);
    }
  }

  const from = String(cfg.from || cfg.user || '').trim();
  if (!from) throw new Error('发件邮箱为空');
  const to = String(cfg.to || '').trim();
  if (!to) throw new Error('收件邮箱为空');

  await conn.cmd('MAIL FROM:<' + from + '>', [250]);
  await conn.cmd('RCPT TO:<' + to + '>', [250, 251]);
  await conn.cmd('DATA', [354]);

  const msg = buildMessage({
    from, fromName: cfg.fromName, to,
    subject: cfg.subject, text: cfg.text, attachment: cfg.attachment,
  });
  // 正文里单独出现的 "." 行会被当成结束符，需转义
  conn.write(msg.replace(/\r\n\./g, '\r\n..'));
  const done = await conn.cmd('.', [250]);

  try { await conn.cmd('QUIT', [221]); } catch (_) {}
  try { socket.destroy(); } catch (_) {}
  return { ok: true, response: done.text.split('\n')[0], bytes: msg.length };
}

/** 快速连通性测试：只连不发信 */
async function verify(cfg) {
  const host = String(cfg.host || '').trim();
  if (!host) throw new Error('SMTP 服务器为空');
  const port = Number(cfg.port) || (cfg.secure ? 465 : 587);
  const implicitTLS = !!cfg.secure || port === 465;
  const socket = await connect(host, port, implicitTLS, 15000);
  let conn = makeConn(socket);
  const greet = await conn.read();
  if (greet.code !== 220) throw new Error('服务器未就绪：' + greet.text.split('\n')[0]);
  const helo = os.hostname().replace(/[^\w.-]/g, '') || 'localhost';
  let ehlo;
  try { ehlo = await conn.cmd('EHLO ' + helo, [250]); }
  catch (_) { ehlo = await conn.cmd('HELO ' + helo, [250]); }

  let starttls = false, authMech = '';
  if (!implicitTLS && /STARTTLS/i.test(ehlo.text)) {
    starttls = true;
    try {
      await conn.cmd('STARTTLS', [220]);
      const secure = await new Promise((resolve, reject) => {
        const s = tls.connect({ socket, servername: host, rejectUnauthorized: false }, () => resolve(s));
        s.once('error', reject);
      });
      conn = makeConn(secure);
      ehlo = await conn.cmd('EHLO ' + helo, [250]);
    } catch (_) {}
  }
  const m = /AUTH[^\n]*/i.exec(ehlo.text);
  authMech = m ? m[0].replace(/^AUTH\s*/i, '').trim() : '';
  try { conn.write('QUIT'); } catch (_) {}
  try { socket.destroy(); } catch (_) {}
  return { ok: true, tls: implicitTLS || starttls, starttls, auth: authMech };
}

module.exports = { send, verify };
