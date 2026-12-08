'use strict';
/**
 * 极简 ZIP 读取器（仅支持 store / deflate），用于解析 EPUB。
 * 不依赖第三方包。
 */
const zlib = require('zlib');

function findEOCD(buf) {
  const min = Math.max(0, buf.length - 66000);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

function readZip(buf) {
  const eocd = findEOCD(buf);
  if (eocd < 0) throw new Error('不是有效的 ZIP/EPUB 文件');
  const count = buf.readUInt16LE(eocd + 10);
  let ptr = buf.readUInt32LE(eocd + 16);
  const entries = new Map();

  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const rawSize = buf.readUInt32LE(ptr + 24);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localOff = buf.readUInt32LE(ptr + 42);
    const name = buf.slice(ptr + 46, ptr + 46 + nameLen).toString('utf8');
    entries.set(name, { method, compSize, rawSize, localOff });
    ptr += 46 + nameLen + extraLen + commentLen;
  }

  function read(name) {
    const e = entries.get(name);
    if (!e) return null;
    const lh = e.localOff;
    if (buf.readUInt32LE(lh) !== 0x04034b50) return null;
    const nameLen = buf.readUInt16LE(lh + 26);
    const extraLen = buf.readUInt16LE(lh + 28);
    const start = lh + 30 + nameLen + extraLen;
    const data = buf.slice(start, start + e.compSize);
    if (e.method === 0) return data;
    if (e.method === 8) {
      try { return zlib.inflateRawSync(data); } catch (_) { return null; }
    }
    return null;
  }

  return {
    names: [...entries.keys()],
    has: (n) => entries.has(n),
    read,
    readText: (n) => {
      const b = read(n);
      return b ? b.toString('utf8') : null;
    }
  };
}

module.exports = { readZip };
