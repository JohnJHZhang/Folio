'use strict';
/**
 * 音频元数据：零依赖读取内嵌封面与时长。
 * 只做检测与提取，不解码音频本身。
 */
const fs = require('fs');
const path = require('path');

const AUDIO_MAX_HEAD = 2 * 1024 * 1024;   // 头部读取上限，够覆盖绝大多数 ID3 头

function readHead(file, len) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = Math.min(len, fs.fstatSync(fd).size);
    const buf = Buffer.alloc(size);
    fs.readSync(fd, buf, 0, size, 0);
    return buf;
  } finally {
    fs.closeSync(fd);
  }
}

/* ---------------- ID3v2（MP3 / M4A(部分) / AIFF） ---------------- */

/** 同步安全整数：ID3v2 用 7 位有效位表示长度 */
function syncSafe(buf, off) {
  return ((buf[off] & 0x7f) << 21) | ((buf[off + 1] & 0x7f) << 14) |
         ((buf[off + 2] & 0x7f) << 7) | (buf[off + 3] & 0x7f);
}

function extFromMime(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('png')) return '.png';
  if (m.includes('webp')) return '.webp';
  if (m.includes('gif')) return '.gif';
  if (m.includes('bmp')) return '.bmp';
  return '.jpg';
}

/** 从 ID3v2 标签里找 APIC（附加图片）帧 */
function coverFromId3v2(buf) {
  if (buf.length < 10 || buf.toString('latin1', 0, 3) !== 'ID3') return null;
  const major = buf[3];
  const tagSize = syncSafe(buf, 6);
  const end = Math.min(buf.length, 10 + tagSize);
  let off = 10;
  // v2.2 用 3 字节帧 ID，结构不同；这里只处理 v2.3 / v2.4（覆盖绝大多数文件）
  if (major === 2) return null;
  const frameHeader = major === 4 ? 4 : 4;
  while (off + 10 <= end) {
    const id = buf.toString('latin1', off, off + 4);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const rawSize = major === 4 ? syncSafe(buf, off + 4) : buf.readUInt32BE(off + 4);
    const body = off + 10;
    if (rawSize <= 0 || body + rawSize > end) break;
    if (id === 'APIC') {
      // 编码 1B → MIME（latin1，\0 结尾）→ 图片类型 1B → 描述（按编码，\0 结尾）→ 数据
      let p = body;
      const enc = buf[p]; p += 1;
      let mimeEnd = buf.indexOf(0, p);
      if (mimeEnd < 0 || mimeEnd > body + rawSize) return null;
      const mime = buf.toString('latin1', p, mimeEnd);
      p = mimeEnd + 1;
      p += 1;                                  // picture type
      if (enc === 1 || enc === 2) {            // UTF-16：描述以两个 \0 结尾
        while (p + 1 < body + rawSize && !(buf[p] === 0 && buf[p + 1] === 0)) p += 2;
        p += 2;
      } else {
        const descEnd = buf.indexOf(0, p);
        p = descEnd < 0 ? p : descEnd + 1;
      }
      const data = buf.slice(p, body + rawSize);
      if (data.length > 64) return { data, ext: extFromMime(mime) };
      return null;
    }
    off = body + rawSize + (major === 4 ? 0 : 0);
    if (frameHeader < 10) break;
  }
  return null;
}

/* ---------------- FLAC（PICTURE 块） ---------------- */

function coverFromFlac(buf) {
  if (buf.toString('latin1', 0, 4) !== 'fLaC') return null;
  let off = 4;
  while (off + 4 <= buf.length) {
    const header = buf[off];
    const last = (header & 0x80) !== 0;
    const type = header & 0x7f;
    const len = (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3];
    const body = off + 4;
    if (body + len > buf.length) break;
    if (type === 6) {                          // PICTURE
      let p = body;
      const mimeLen = buf.readUInt32BE(p); p += 4;
      const mime = buf.toString('latin1', p, p + mimeLen); p += mimeLen;
      const descLen = buf.readUInt32BE(p); p += 4 + descLen;
      p += 16;                                 // width/height/depth/colors
      const dataLen = buf.readUInt32BE(p); p += 4;
      const data = buf.slice(p, p + dataLen);
      if (data.length > 64) return { data, ext: extFromMime(mime) };
      return null;
    }
    off = body + len;
    if (last) break;
  }
  return null;
}

/** 统一入口：返回 { data, ext } 或 null */
function readCover(file) {
  let head;
  try { head = readHead(file, AUDIO_MAX_HEAD); } catch (_) { return null; }
  try {
    const flac = coverFromFlac(head);
    if (flac) return flac;
    return coverFromId3v2(head);
  } catch (_) { return null; }
}

/* ---------------- 时长 ---------------- */

/** MP3：按首帧比特率粗算；VBR 会不准，渲染层会用 <audio> 实测覆盖 */
function mp3Duration(buf) {
  let off = 0;
  if (buf.toString('latin1', 0, 3) === 'ID3') off = 10 + syncSafe(buf, 6);
  const BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
  for (let i = off; i < Math.min(buf.length - 4, off + 65536); i++) {
    if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0) continue;
    const ver = (buf[i + 1] >> 3) & 0x03;      // 3=MPEG1
    const brIdx = (buf[i + 2] >> 4) & 0x0f;
    const srIdx = (buf[i + 2] >> 2) & 0x03;
    if (ver !== 3 || brIdx === 0 || brIdx === 15 || srIdx === 3) continue;
    const kbps = BITRATES[brIdx];
    if (!kbps) continue;
    const bitrate = kbps * 1000;
    return null;                                // 需要文件总长，交给 readDuration 处理
  }
  return null;
}

/** 读容器头里的时长（wav / flac），读不到返回 0 */
function readDuration(file) {
  let head, size;
  try {
    size = fs.statSync(file).size;
    head = readHead(file, 65536);
  } catch (_) { return 0; }

  // WAV：data 块长度 / 字节率
  if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WAVE') {
    let off = 12;
    let byteRate = 0;
    let dataLen = 0;
    while (off + 8 <= head.length) {
      const id = head.toString('latin1', off, off + 4);
      const len = head.readUInt32LE(off + 4);
      if (id === 'fmt ') byteRate = head.readUInt32LE(off + 16);
      if (id === 'data') { dataLen = len; break; }
      off += 8 + len + (len % 2);
    }
    if (byteRate > 0 && dataLen > 0) return Math.round(dataLen / byteRate);
    return 0;
  }

  // FLAC：STREAMINFO 里采样数 / 采样率
  if (head.toString('latin1', 0, 4) === 'fLaC') {
    const off = 4;
    const type = head[off] & 0x7f;
    if (type === 0) {
      let p = off + 4;
      const sr = (head[p + 10] << 12) | (head[p + 11] << 4) | (head[p + 12] >> 4);
      const total = ((head[p + 13] & 0x0f) * 2 ** 32) +
        (head[p + 14] << 24 >>> 0) + (head[p + 15] << 16) + (head[p + 16] << 8) + head[p + 17];
      if (sr > 0 && total > 0) return Math.round(total / sr);
    }
    return 0;
  }

  // MP3：总长 / 平均码率（用首帧码率近似）
  if (head.toString('latin1', 0, 3) === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)) {
    let off = 0;
    if (head.toString('latin1', 0, 3) === 'ID3') off = 10 + syncSafe(head, 6);
    const BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
    for (let i = off; i < Math.min(head.length - 4, off + 65536); i++) {
      if (head[i] !== 0xff || (head[i + 1] & 0xe0) !== 0xe0) continue;
      const ver = (head[i + 1] >> 3) & 0x03;
      const brIdx = (head[i + 2] >> 4) & 0x0f;
      const srIdx = (head[i + 2] >> 2) & 0x03;
      if (ver !== 3 || !brIdx || brIdx === 15 || srIdx === 3) continue;
      const kbps = BITRATES[brIdx];
      if (kbps) return Math.round((size * 8) / (kbps * 1000));
    }
  }
  return 0;
}

module.exports = { readCover, readDuration };
