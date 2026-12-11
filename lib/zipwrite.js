'use strict';
/**
 * 极简 ZIP 写入器（store / deflate 自动择优），用于资料库整体备份。
 * 与 lib/zip.js 的读取器配对使用，不依赖第三方包。
 */
const zlib = require('zlib');

/* ---------- CRC32 ---------- */
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/** DOS 时间戳（ZIP 头要求的本地时间格式） */
function dosTime(d) {
  const date = d instanceof Date ? d : new Date();
  const time = ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) |
    ((Math.floor(date.getSeconds() / 2)) & 0x1f);
  const day = (((date.getFullYear() - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { time, day };
}

/**
 * @param {Array<{name:string,data:Buffer,mtime?:Date}>} entries
 * @returns {Buffer} 完整 zip 字节
 */
function createZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const e of entries) {
    const name = String(e.name).split('\\').join('/').replace(/^\/+/, '');
    if (!name) continue;
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data || '');
    const nameBuf = Buffer.from(name, 'utf8');
    const { time, day } = dosTime(e.mtime);

    /*
     * 只有压缩后更小才用 deflate，否则 store（图片/音频本身已压缩）。
     * v1.9.0：支持 e.store === true 强制不压缩 —— EPUB 规范要求
     * 「mimetype」必须是压缩包里的第一个条目且以 store 存放，
     * 靠「压缩后更小」自动判断只是碰巧成立，不能依赖。
     */
    let body = data;
    let method = 0;
    if (e.store !== true) {
      try {
        const def = zlib.deflateRawSync(data, { level: 6 });
        if (def.length < data.length - 24) { body = def; method = 8; }
      } catch (_) {}
    }

    const crc = crc32(data);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);           // version needed
    lh.writeUInt16LE(0x0800, 6);       // flag: UTF-8 文件名
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(time, 10);
    lh.writeUInt16LE(day, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    locals.push(lh, nameBuf, body);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);           // version made by
    ch.writeUInt16LE(20, 6);           // version needed
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(time, 12);
    ch.writeUInt16LE(day, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);           // extra
    ch.writeUInt16LE(0, 32);           // comment
    ch.writeUInt16LE(0, 34);           // disk
    ch.writeUInt16LE(0, 36);           // internal attr
    ch.writeUInt32LE(0, 38);           // external attr
    ch.writeUInt32LE(offset, 42);      // local header offset
    centrals.push(Buffer.concat([ch, nameBuf]));

    offset += lh.length + nameBuf.length + body.length;
  }

  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(centrals.length, 8);
  eocd.writeUInt16LE(centrals.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, centralBuf, eocd]);
}

module.exports = { createZip, crc32 };
