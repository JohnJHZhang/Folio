(async () => {
  const B = (o) => Object.assign({ type:'book', favorite:false, shelfId:null, progress:0,
    addedAt: Date.now() - Math.random()*86400000*8, chapters: 12, words: 120000 }, o);
  const ids = window.__SEED_IDS__ || {};
  const EP = ids.epub || 'b1', TX = ids.txt || 'b6';
  window.S.state.index.books = [
    B({ id:EP, format:'EPUB', title:'夜航西飞', author:'柏瑞尔·马卡姆', chapters:3, words:128400,
        sizeLabel:'1.2 MB', progress:0.42, favorite:true, addedAt: Date.now()-86400000*3,
        intro:'一本关于飞行、孤独与自由的书。作者以第一人称记录了她在非洲的飞行生涯。', lastChapter:1 }),
    B({ id:'b2', format:'EPUB', title:'克拉拉与太阳', author:'石黑一雄', chapters:24, words:186000,
        sizeLabel:'2.4 MB', progress:0, addedAt: Date.now()-86400000*2,
        intro:'克拉拉是一个人工朋友，她观察着街上的人，也观察着太阳。' }),
    B({ id:'b3', type:'text', format:'TXT', title:'关于阅读的笔记', author:'', chapters:1, words:24800,
        sizeLabel:'184 KB', progress:0.87, addedAt: Date.now()-86400000, encoding:'UTF-8' }),
    B({ id:'b4', format:'NET', title:'长夜余火', author:'爱潜水的乌贼', chapters:412, words:1580000,
        sizeLabel:'在线书源', progress:0.06, addedAt: Date.now()-3600000, sourceName:'示例源 A' }),
    B({ id:'b5', type:'audio', format:'MP3', title:'英文朗读 · 第一章', author:'', chapters:0, words:0,
        sizeLabel:'9.8 MB', progress:0, addedAt: Date.now()-7200000 }),
    B({ id:TX, format:'TXT', title:'山海经校注', author:'袁珂', chapters:18, words:320000,
        sizeLabel:'3.1 MB', progress:0.99, favorite:true, addedAt: Date.now()-86400000*6 }),
    B({ id:'b7', format:'EPUB', title:'The Remains of the Day', author:'Kazuo Ishiguro', chapters:9,
        words:96000, sizeLabel:'1.8 MB', progress:0.28, addedAt: Date.now()-86400000*9 }),
    B({ id:'b8', format:'EPUB', title:'다정한 것이 살아남는다', author:'브라이언 헤어', chapters:11,
        words:104000, sizeLabel:'1.6 MB', progress:0, addedAt: Date.now()-86400000*4 }),
  ];
  window.S.state.index.shelves = [
    { id:'s1', name:'技术书', parentId:null, icon:'folder', createdAt:Date.now() },
    { id:'s2', name:'文学与小说', parentId:null, icon:'folder', createdAt:Date.now() },
  ];
  window.S.state.index.sources = [
    { id:'src1', name:'示例源 A', url:'https://example.com', enabled:true, addedAt:Date.now(),
      search:{url:'/s?q={{key}}',list:'.item',name:'.t@text'}, detail:{}, toc:{}, chapter:{} },
    { id:'src2', name:'示例源 B', url:'https://example.org/books', enabled:true, addedAt:Date.now(),
      search:{url:'/s?q={{key}}',list:'.x',name:'.n@text'}, detail:{}, toc:{}, chapter:{} },
    { id:'src3', name:'归档源（已停用）', url:'https://archive.example.net', enabled:false, addedAt:Date.now(),
      search:{url:'/s?q={{key}}',list:'.y',name:'.m@text'}, detail:{}, toc:{}, chapter:{} },
  ];
  window.S.state.settings.language='zh-CN';
  window.S.state.settings.theme='light';
  window.S.state.settings.readerTheme='light';
  window.S.state.settings.detailOpen=true;
  window.I18N.set('zh-CN');
  window.App.applyI18n();
  window.SETTINGS.applyTheme();
  window.App.refreshCounts();
  window.App.goto('library');
  window.LIB.render();
  return true;
})()
