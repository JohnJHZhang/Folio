/* Folio — 内置开源 / 免费商用字体登记表（v1.8.0）
   --------------------------------------------------------------------------
   这些字体文件随安装包分发（assets/fonts/），@font-face 声明在 css/fonts.css。
   这里只登记"选哪个 key → 用哪条 font-family 栈 → 显示什么名字 → 许可说明"，
   供设置页与阅读器共用，避免两边各写一份容易漂移。

   栈的写法刻意把内置字体放在最前、系统字体殿后：内置字体缺字时（比如某些
   生僻字、阿拉伯文）浏览器会自动落到后面的系统字体，不会出现方块。
*/
(function () {
  'use strict';

  const BUILTIN = [
    {
      key: 'noto',
      family: 'Folio Noto Sans SC',
      name: 'font.noto',
      license: 'font.lic.ofl',
      weight: '400 / 700',
      stack: '"Folio Noto Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", var(--font-sans-read)',
    },
    {
      key: 'puhuiti',
      family: 'Folio PuHuiTi 2',
      name: 'font.puhuiti',
      license: 'font.lic.alibaba',
      weight: '400 / 700',
      stack: '"Folio PuHuiTi 2", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", var(--font-sans-read)',
    },
    {
      key: 'harmony',
      family: 'Folio HarmonyOS Sans',
      name: 'font.harmony',
      license: 'font.lic.huawei',
      weight: '400 / 700',
      stack: '"Folio HarmonyOS Sans", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", var(--font-sans-read)',
    },
    {
      key: 'shuhei',
      family: 'Folio ShuHeiTi',
      name: 'font.shuhei',
      license: 'font.lic.alibaba',
      weight: 'Bold',
      stack: '"Folio ShuHeiTi", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", var(--font-sans-read)',
    },
    {
      key: 'douyin',
      family: 'Folio Douyin Sans',
      name: 'font.douyin',
      license: 'font.lic.douyin',
      weight: 'Bold',
      stack: '"Folio Douyin Sans", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", var(--font-sans-read)',
    },
    {
      key: 'plex',
      family: 'Folio IBM Plex Sans',
      name: 'font.plex',
      license: 'font.lic.ofl',
      weight: '400 / 700',
      // IBM Plex Sans 只有拉丁字形，中文必须靠后面的系统字体接住
      stack: '"Folio IBM Plex Sans", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", var(--font-sans-read)',
    },
  ];

  const MAP = {};
  BUILTIN.forEach((f) => { MAP[f.key] = f; });

  window.FOLIO_FONTS = {
    BUILTIN,
    // 默认字体：思源黑体字形最中性，中英文与标点覆盖最全，适合作正文
    DEFAULT: 'noto',
    byKey(key) { return MAP[key] || null; },
    /** 该 key 是否是内置字体 */
    has(key) { return !!MAP[key]; },
    /** 取 font-family 栈，未命中返回 null */
    stack(key) {
      const f = MAP[key];
      return f ? f.stack : null;
    },
  };
})();
