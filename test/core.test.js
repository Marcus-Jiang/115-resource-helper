// 纯函数测试：链接识别、规范化、目录条目归一化
// 运行：node test/core.test.js
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const script = fs.readFileSync(path.join(__dirname, '..', '115-resource-helper.user.js'), 'utf8');

const gmStore = new Map();
const sandbox = {
  window: {},
  document: {
    readyState: 'loading',
    addEventListener() {},
  },
  console,
  crypto: require('crypto').webcrypto,
  TextEncoder,
  TextDecoder,
  btoa: (x) => Buffer.from(String(x), 'binary').toString('base64'),
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  GM_getValue: (k, d) => (gmStore.has(k) ? gmStore.get(k) : d),
  GM_setValue: (k, v) => { gmStore.set(k, v); },
  GM_deleteValue: (k) => { gmStore.delete(k); },
  GM_xmlhttpRequest: () => {},
  GM_registerMenuCommand: () => {},
  GM_addValueChangeListener: () => {},
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(script, sandbox, { filename: '115-resource-helper.user.js' });

const api = sandbox.window.__RH115__;
if (!api) throw new Error('脚本没有导出 __RH115__');
const { Link, Name, Organizer, normalizeEntry, base32ToHex, cmpVer, taskState, AliLink, Aliyun, aliRequest, sanitizeName, P115, PanMenu } = api;

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('  ok  ' + name);
  } catch (e) {
    console.error('FAIL  ' + name);
    console.error(e && e.stack || e);
    process.exitCode = 1;
  }
}

const USER_MAGNET = 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567';

test('识别用户给的磁力链接', () => {
  const links = Link.extract(USER_MAGNET);
  assert.strictEqual(links.length, 1);
  assert.strictEqual(links[0].hash, '0123456789abcdef0123456789abcdef01234567');
  assert.strictEqual(links[0].type, 'magnet');
});

test('磁力链接去重', () => {
  const links = Link.extract(USER_MAGNET + '\n' + USER_MAGNET);
  assert.strictEqual(links.length, 1);
});

test('精简磁力链接只保留 xt 和 dn', () => {
  const raw = USER_MAGNET + '&dn=Example.Movie.2026.2160p&tr=udp%3A%2F%2Ftracker.example%3A80';
  const links = Link.extract(raw);
  assert.strictEqual(links.length, 1);
  assert.ok(links[0].url.startsWith('magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567'));
  assert.ok(links[0].url.includes('&dn=Example.Movie.2026.2160p'));
  assert.ok(!links[0].url.includes('tr='));
});

test('去掉链接尾部的中文标点', () => {
  const links = Link.extract('看看这个 ' + USER_MAGNET + '】');
  assert.strictEqual(links.length, 1);
  assert.strictEqual(links[0].hash, '0123456789abcdef0123456789abcdef01234567');
});

test('识别 ed2k 链接', () => {
  const ed2k = 'ed2k://|file|Some.Movie.2024.1080p.mkv|1234567890|0123456789abcdef0123456789abcdef|/';
  const links = Link.extract(ed2k);
  assert.strictEqual(links.length, 1);
  assert.strictEqual(links[0].type, 'ed2k');
  assert.strictEqual(links[0].hash, '0123456789abcdef0123456789abcdef');
  assert.strictEqual(links[0].name, 'Some.Movie.2024.1080p.mkv');
});

test('32 位 base32 info hash 转 40 位 hex', () => {
  const hex = base32ToHex('MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U');
  assert.strictEqual(hex.length, 40);
  assert.ok(/^[0-9a-f]{40}$/.test(hex));
});

test('普通文本不识别', () => {
  assert.strictEqual(Link.extract('这不是磁力链接').length, 0);
});

test('目录条目：文件', () => {
  const e = normalizeEntry({ fid: '123', cid: '1', n: 'a.mkv', s: '1024', pc: 'abc' });
  assert.strictEqual(e.isFolder, false);
  assert.strictEqual(e.id, '123');
  assert.strictEqual(e.name, 'a.mkv');
  assert.strictEqual(e.size, 1024);
  assert.strictEqual(e.pickcode, 'abc');
});

test('目录条目：文件夹（无 fid）', () => {
  const e = normalizeEntry({ cid: '456', n: '电影' });
  assert.strictEqual(e.isFolder, true);
  assert.strictEqual(e.id, '456');
  assert.strictEqual(e.name, '电影');
});

test('目录条目：文件夹（fid 为 0）', () => {
  const e = normalizeEntry({ fid: '0', cid: '789', n: '剧集' });
  assert.strictEqual(e.isFolder, true);
  assert.strictEqual(e.id, '789');
});

test('目录条目：APS 风格字段', () => {
  const e = normalizeEntry({ file_id: '999', file_name: 'x.mp4', file_size: 2048 });
  assert.strictEqual(e.isFolder, false);
  assert.strictEqual(e.id, '999');
  assert.strictEqual(e.name, 'x.mp4');
  assert.strictEqual(e.size, 2048);
});

// ---- 名称清洗 ----

test('清洗示例文件夹名', () => {
  const raw = '【示例站发布 www.example.com】示例电影[简繁英字幕].Example.Movie.2026.2160p.NF.WEB-DL.DDP.5.1.Atmos.H.265-DreamHD';
  assert.strictEqual(
    Name.clean(raw),
    '示例电影[简繁英字幕].Example.Movie.2026.2160p.NF.WEB-DL.DDP.5.1.Atmos.H.265-DreamHD'
  );
});

test('保留有意义的方括号', () => {
  assert.strictEqual(Name.clean('片名.2024.1080p.[国语中字].mkv'), '片名.2024.1080p.[国语中字].mkv');
});

test('去掉无域名的广告括号', () => {
  assert.strictEqual(Name.clean('【更多资源】片名.2024.1080p.mkv'), '片名.2024.1080p.mkv');
});

test('去掉广告域名括号但保留字幕标签', () => {
  assert.strictEqual(Name.clean('[简繁字幕 www.example.com]片名.mkv'), '[简繁字幕]片名.mkv');
});

test('纯广告文件名清洗后为空', () => {
  const ad = '【更多无水印高品质资源请访问 www.example.com】【更多无水印高品质资源请访问 www.example.com】';
  assert.strictEqual(Name.cleanFileName(ad + '.MP4'), '');
  assert.strictEqual(Name.cleanFileName(ad + '.DOC'), '');
});

test('普通文件名不受影响', () => {
  assert.strictEqual(
    Name.cleanFileName('Example.Movie.2026.2160p.NF.WEB-DL.DDP.5.1.Atmos.H.265-DreamHD.mkv'),
    'Example.Movie.2026.2160p.NF.WEB-DL.DDP.5.1.Atmos.H.265-DreamHD.mkv'
  );
});

// ---- 整理计划 ----

test('整理计划：示例目录树', () => {
  const root = {
    id: '100',
    name: '【示例站发布 www.example.com】示例电影[简繁英字幕].Example.Movie.2026.2160p.NF.WEB-DL.DDP.5.1.Atmos.H.265-DreamHD',
    children: [
      { id: '1', isFolder: false, name: '【更多无水印高品质资源请访问 www.example.com】【更多无水印高品质资源请访问 www.example.com】.MP4', size: 300 * 1024, parentId: '100', children: [] },
      { id: '2', isFolder: false, name: '【更多无水印高品质资源请访问 www.example.com】【更多无水印高品质资源请访问 www.example.com】.MKV', size: 400 * 1024, parentId: '100', children: [] },
      { id: '3', isFolder: false, name: '【更多无水印高品质资源请访问 www.example.com】【更多无水印高品质资源请访问 www.example.com】.DOC', size: 200 * 1024, parentId: '100', children: [] },
      { id: '4', isFolder: false, name: 'Example.Movie.2026.2160p.NF.WEB-DL.DDP.5.1.Atmos.H.265-DreamHD.mkv', size: 21 * 1024 * 1024 * 1024, parentId: '100', children: [] },
    ],
  };
  const plan = Organizer.planTree(root, { rootName: root.name, minVideoMB: 100, keepRatio: 1 });
  assert.strictEqual(plan.stats.keep, 1);
  assert.strictEqual(plan.stats.junk, 3);
  assert.ok(plan.keeps.some((x) => x.name.endsWith('.mkv')));
  assert.ok(plan.junk.some((x) => x.name.endsWith('.DOC')));
  assert.ok(plan.folderRename, '应该有文件夹改名');
  assert.strictEqual(
    plan.folderRename.newName,
    '示例电影[简繁英字幕].Example.Movie.2026.2160p.NF.WEB-DL.DDP.5.1.Atmos.H.265-DreamHD'
  );
  assert.strictEqual(plan.renames.length, 0);
});

test('整理计划：保留字幕和大视频', () => {
  const entries = [
    { id: '10', isFolder: false, name: 'Movie.2024.1080p.mkv', size: 8 * 1024 * 1024 * 1024 },
    { id: '11', isFolder: false, name: 'Movie.2024.1080p.chs.srt', size: 80 * 1024 },
  ];
  const plan = Organizer.planEntries(entries, { minVideoMB: 100, keepRatio: 1 });
  assert.strictEqual(plan.stats.keep, 2);
  assert.strictEqual(plan.stats.junk, 0);
});

test('整理计划：最大文件永远不被删', () => {
  const entries = [
    { id: '20', isFolder: false, name: 'Movie.mkv', size: 10 * 1024 * 1024 * 1024 },
    { id: '21', isFolder: false, name: 'sample.mkv', size: 50 * 1024 * 1024 },
  ];
  const plan = Organizer.planEntries(entries, { minVideoMB: 100, keepRatio: 1 });
  assert.ok(plan.keeps.some((x) => x.id === '20'));
  assert.ok(plan.junk.some((x) => x.id === '21'));
});

test('整理计划：广告子目录整体删除', () => {
  const root = {
    id: '1', name: 'Movie', children: [
      { id: '2', isFolder: true, name: '【更多资源】', parentId: '1', children: [
        { id: '3', isFolder: false, name: 'ad.txt', size: 100, parentId: '2', children: [] },
      ] },
      { id: '4', isFolder: false, name: 'Movie.mkv', size: 5 * 1024 * 1024 * 1024, parentId: '1', children: [] },
    ],
  };
  const plan = Organizer.planTree(root, { rootName: 'Movie', minVideoMB: 100, keepRatio: 1 });
  assert.ok(plan.junk.some((x) => x.name === '【更多资源】' && x.isFolder));
  assert.ok(!plan.junk.some((x) => x.name === 'ad.txt'));
});

test('整理计划：子文件夹改名', () => {
  const root = {
    id: '1', name: 'Movie', children: [
      { id: '2', isFolder: true, name: '【更多资源】Subs', parentId: '1', children: [
        { id: '3', isFolder: false, name: 'Movie.chs.srt', size: 1000, parentId: '2', children: [] },
      ] },
      { id: '4', isFolder: false, name: 'Movie.mkv', size: 5 * 1024 * 1024 * 1024, parentId: '1', children: [] },
    ],
  };
  const plan = Organizer.planTree(root, { rootName: 'Movie', minVideoMB: 100, keepRatio: 1 });
  assert.ok(plan.renames.some((x) => x.isFolder && x.oldName === '【更多资源】Subs' && x.newName === 'Subs'));
});

test('整理计划：非视频资源走保守模式', () => {
  const entries = [
    { id: '30', isFolder: false, name: 'setup.exe', size: 500 * 1024 * 1024 },
    { id: '31', isFolder: false, name: 'readme.txt', size: 1024 },
    { id: '32', isFolder: false, name: '【更多资源】.txt', size: 100 },
  ];
  const plan = Organizer.planEntries(entries, { minVideoMB: 100, keepRatio: 1 });
  assert.ok(plan.keeps.some((x) => x.id === '30'));
  assert.ok(plan.keeps.some((x) => x.id === '31'));
  assert.ok(plan.junk.some((x) => x.id === '32'));
});

test('整理计划：最大视频即使文件名是广告也保留', () => {
  const entries = [
    { id: '40', isFolder: false, name: '【更多资源】.mkv', size: 10 * 1024 * 1024 * 1024 },
    { id: '41', isFolder: false, name: '【更多资源】.txt', size: 100 },
  ];
  const plan = Organizer.planEntries(entries, { minVideoMB: 100, keepRatio: 1 });
  assert.ok(plan.keeps.some((x) => x.id === '40'));
  assert.ok(plan.junk.some((x) => x.id === '41'));
});

test('整理计划：大字幕文件也保留（PGS/Sup）', () => {
  const entries = [
    { id: '50', isFolder: false, name: 'Movie.mkv', size: 10 * 1024 * 1024 * 1024 },
    { id: '51', isFolder: false, name: 'Movie.sup', size: 200 * 1024 * 1024 },
  ];
  const plan = Organizer.planEntries(entries, { minVideoMB: 100, keepRatio: 1 });
  assert.ok(plan.keeps.some((x) => x.id === '51'));
});

test('整理计划：广告名字幕也保留', () => {
  const entries = [
    { id: '60', isFolder: false, name: 'Movie.mkv', size: 10 * 1024 * 1024 * 1024 },
    { id: '61', isFolder: false, name: '【更多资源】.srt', size: 100 * 1024 },
  ];
  const plan = Organizer.planEntries(entries, { minVideoMB: 100, keepRatio: 1 });
  assert.ok(plan.keeps.some((x) => x.id === '61'));
});

test('整理计划：字幕压缩包保留，小压缩包仍删除', () => {
  const entries = [
    { id: '70', isFolder: false, name: 'Movie.mkv', size: 10 * 1024 * 1024 * 1024 },
    { id: '71', isFolder: false, name: 'Subs.rar', size: 2 * 1024 * 1024 },
    { id: '72', isFolder: false, name: 'sample.zip', size: 2 * 1024 * 1024 },
  ];
  const plan = Organizer.planEntries(entries, { minVideoMB: 100, keepRatio: 1 });
  assert.ok(plan.keeps.some((x) => x.id === '71'));
  assert.ok(plan.junk.some((x) => x.id === '72'));
});

test('整理计划：字幕命名的 txt 也保留', () => {
  const entries = [
    { id: '80', isFolder: false, name: 'Movie.mkv', size: 10 * 1024 * 1024 * 1024 },
    { id: '81', isFolder: false, name: 'Movie.chs.txt', size: 100 * 1024 },
    { id: '82', isFolder: false, name: 'ad.txt', size: 100 },
  ];
  const plan = Organizer.planEntries(entries, { minVideoMB: 100, keepRatio: 1 });
  assert.ok(plan.keeps.some((x) => x.id === '81'));
  assert.ok(plan.junk.some((x) => x.id === '82'));
});

// ---- 资源模式 ----

test('资源模式：通用只清广告名', () => {
  const entries = [
    { id: '90', isFolder: false, name: 'setup.exe', size: 500 * 1024 * 1024 },
    { id: '91', isFolder: false, name: '【更多资源】.txt', size: 100 },
    { id: '92', isFolder: false, name: 'Movie.mkv', size: 100 * 1024 * 1024 },
  ];
  const plan = Organizer.planEntries(entries, { mode: 'generic' });
  assert.ok(plan.keeps.some((x) => x.id === '90'));
  assert.ok(plan.keeps.some((x) => x.id === '92'));
  assert.ok(plan.junk.some((x) => x.id === '91'));
});

test('资源模式：软件/电子书保留 exe，只清小广告页', () => {
  const entries = [
    { id: '100', isFolder: false, name: 'setup.exe', size: 500 * 1024 * 1024 },
    { id: '101', isFolder: false, name: 'readme.txt', size: 1024 },
    { id: '102', isFolder: false, name: '官方.html', size: 100 },
    { id: '103', isFolder: false, name: '【更多资源】.url', size: 100 },
  ];
  const plan = Organizer.planEntries(entries, { mode: 'software' });
  assert.ok(plan.keeps.some((x) => x.id === '100'));
  assert.ok(plan.keeps.some((x) => x.id === '101'));
  assert.ok(plan.junk.some((x) => x.id === '102'));
  assert.ok(plan.junk.some((x) => x.id === '103'));
});

test('资源模式：音乐保留音频和封面', () => {
  const entries = [
    { id: '110', isFolder: false, name: 'track.flac', size: 5 * 1024 * 1024 },
    { id: '111', isFolder: false, name: 'cover.jpg', size: 500 * 1024 },
    { id: '112', isFolder: false, name: '【更多资源】.txt', size: 100 },
    { id: '113', isFolder: false, name: 'MV.mkv', size: 100 * 1024 * 1024 },
  ];
  const plan = Organizer.planEntries(entries, { mode: 'music' });
  assert.ok(plan.keeps.some((x) => x.id === '110'));
  assert.ok(plan.keeps.some((x) => x.id === '111'));
  assert.ok(plan.keeps.some((x) => x.id === '113'));
  assert.ok(plan.junk.some((x) => x.id === '112'));
});

test('资源模式：剧集保留较小的一集，影视模式按比例删', () => {
  const entries = [
    { id: '120', isFolder: false, name: 'S01E01.mkv', size: 20 * 1024 * 1024 * 1024 },
    { id: '121', isFolder: false, name: 'S01E02.mkv', size: 150 * 1024 * 1024 },
    { id: '122', isFolder: false, name: 'sample.mkv', size: 10 * 1024 * 1024 },
  ];
  const movie = Organizer.planEntries(entries, { mode: 'movie', minVideoMB: 100, keepRatio: 1 });
  const series = Organizer.planEntries(entries, { mode: 'series', minVideoMB: 100, keepRatio: 1 });
  assert.ok(movie.junk.some((x) => x.id === '121'));
  assert.ok(series.keeps.some((x) => x.id === '121'));
  assert.ok(series.junk.some((x) => x.id === '122'));
});

test('剧集优化：按名字删除超大样片/预告', () => {
  const entries = [
    { id: '130', isFolder: false, name: 'S01E01.mkv', size: 5 * 1024 * 1024 * 1024 },
    { id: '131', isFolder: false, name: 'S01E01.sample.mkv', size: 2 * 1024 * 1024 * 1024 },
    { id: '132', isFolder: false, name: 'Trailer.mkv', size: 1 * 1024 * 1024 * 1024 },
  ];
  const plan = Organizer.planEntries(entries, { mode: 'series', minVideoMB: 100, keepRatio: 1 });
  assert.ok(plan.keeps.some((x) => x.id === '130'));
  assert.ok(plan.junk.some((x) => x.id === '131'));
  assert.ok(plan.junk.some((x) => x.id === '132'));
});

test('剧集优化：花絮默认保留，影视模式按样片处理', () => {
  const entries = [
    { id: '140', isFolder: false, name: 'S01E01.mkv', size: 5 * 1024 * 1024 * 1024 },
    { id: '141', isFolder: false, name: '花絮.mkv', size: 90 * 1024 * 1024 },
  ];
  const series = Organizer.planEntries(entries, { mode: 'series', minVideoMB: 100, keepRatio: 1 });
  const movie = Organizer.planEntries(entries, { mode: 'movie', minVideoMB: 100, keepRatio: 1 });
  assert.ok(series.keeps.some((x) => x.id === '141'));
  assert.ok(movie.junk.some((x) => x.id === '141'));
});

test('剧集优化：关掉删样片后不按名字删', () => {
  const entries = [
    { id: '150', isFolder: false, name: 'Sample.mkv', size: 2 * 1024 * 1024 * 1024 },
  ];
  const plan = Organizer.planEntries(entries, { mode: 'series', deleteSamples: false });
  assert.ok(plan.keeps.some((x) => x.id === '150'));
});

test('115 原始状态码映射', () => {
  assert.strictEqual(taskState(-1), 'failed');
  assert.strictEqual(taskState(0), 'todo');
  assert.strictEqual(taskState(1), 'running');
  assert.strictEqual(taskState(2), 'done');
  assert.strictEqual(taskState(3), 'failed');
  assert.strictEqual(taskState(9), 'failed');
  assert.strictEqual(taskState(10), 'done');
  assert.strictEqual(taskState(11), 'done');
  assert.strictEqual(taskState(12), 'running');
});

test('版本比较', () => {
  assert.ok(cmpVer('0.4.0', '0.3.7') > 0);
  assert.ok(cmpVer('0.3.7', '0.4.0') < 0);
  assert.strictEqual(cmpVer('0.4.0', '0.4.0'), 0);
  assert.ok(cmpVer('0.10.0', '0.9.9') > 0);
});

(async () => {
  let apassed = 0;
  async function atest(name, fn) {
    try {
      await fn();
      apassed += 1;
      console.log('  ok  ' + name);
    } catch (e) {
      console.error('FAIL  ' + name);
      console.error(e && e.stack || e);
      process.exitCode = 1;
    }
  }

  await atest('平铺结果：ED2K 单文件生成同名归档文件夹', async () => {
    const plan = await api.Queue.buildPlanFor(
      { id: 't1', name: 'Demo.Movie.2024.1080p.mkv', targetCid: '9' },
      { kind: 'flat', parentCid: '9', entries: [
        { id: 'f1', isFolder: false, name: 'Demo.Movie.2024.1080p.mkv', size: 500 * 1024 * 1024 },
      ] }
    );
    assert.strictEqual(plan.wrap.name, 'Demo.Movie.2024.1080p');
    assert.deepStrictEqual(plan.wrap.ids, ['f1']);
    assert.strictEqual(plan.wrap.parentCid, '9');
  });

  await atest('平铺结果：视频+字幕一起移入，名字取视频', async () => {
    const plan = await api.Queue.buildPlanFor(
      { id: 't2', name: '【更多资源】Demo.Movie.2024.mkv', targetCid: '9' },
      { kind: 'flat', parentCid: '9', entries: [
        { id: 'f1', isFolder: false, name: '【更多资源】Demo.Movie.2024.mkv', size: 500 * 1024 * 1024 },
        { id: 'f2', isFolder: false, name: 'Demo.Movie.2024.chs.srt', size: 2048 },
      ] }
    );
    assert.strictEqual(plan.wrap.name, 'Demo.Movie.2024');
    assert.deepStrictEqual(plan.wrap.ids, ['f1', 'f2']);
  });

  await atest('平铺结果：全部判为垃圾时不建文件夹', async () => {
    const plan = await api.Queue.buildPlanFor(
      { id: 't3', name: '最新地址.com.txt', targetCid: '9' },
      { kind: 'flat', parentCid: '9', entries: [
        { id: 'f1', isFolder: false, name: '最新地址.com.txt', size: 1024 },
      ] }
    );
    assert.strictEqual(plan.wrap, undefined);
  });

  await atest('整理执行：先删除，再建目录移入', async () => {
    const calls = [];
    const orig = { mkdir: api.Pan115.mkdir, move: api.Pan115.move, renameMany: api.Pan115.renameMany, deleteMany: api.Pan115.deleteMany };
    api.Pan115.mkdir = async (name, pid) => { calls.push(['mkdir', name, pid]); return 'newcid'; };
    api.Pan115.move = async (ids, pid) => { calls.push(['move', ids.slice(), pid]); return { ok: ids.length }; };
    api.Pan115.renameMany = async () => { calls.push(['rename']); return { ok: 0, failed: [] }; };
    api.Pan115.deleteMany = async (ids) => { calls.push(['delete', ids.slice()]); return { ok: ids.length }; };
    try {
      const res = await api.Organizer.apply({
        kind: 'flat', mode: 'movie',
        junk: [{ id: 'j1', isFolder: false, name: 'ad.txt', size: 1 }],
        renames: [],
        folderRename: null,
        stats: { totalBytes: 100 },
        wrap: { parentCid: '9', name: 'Demo.Movie.2024', ids: ['j1', 'f1', 'f2'] },
      });
      assert.deepStrictEqual(calls, [['delete', ['j1']], ['mkdir', 'Demo.Movie.2024', '9'], ['move', ['f1', 'f2'], 'newcid']]);
      assert.strictEqual(res.wrapped.name, 'Demo.Movie.2024');
      assert.strictEqual(res.wrapped.count, 2);
      assert.strictEqual(res.failed, 0);
    } finally {
      Object.assign(api.Pan115, orig);
    }
  });

  await atest('整理执行：建目录失败不影响其余流程', async () => {
    const orig = { mkdir: api.Pan115.mkdir, move: api.Pan115.move };
    api.Pan115.mkdir = async () => { throw new Error('同名文件夹已存在'); };
    api.Pan115.move = async () => { throw new Error('不应调用'); };
    try {
      const res = await api.Organizer.apply({
        kind: 'flat', mode: 'movie', junk: [], renames: [], folderRename: null,
        stats: { totalBytes: 1 },
        wrap: { parentCid: '9', name: 'X', ids: ['f1'] },
      });
      assert.strictEqual(res.wrapped, undefined);
      assert.strictEqual(res.failed, 1);
      assert.ok(res.errors[0].includes('归档到文件夹失败'));
    } finally {
      Object.assign(api.Pan115, orig);
    }
  });

  test('阿里分享：识别 alipan 链接与 ?pwd', () => {
    const r = AliLink.extract('https://www.alipan.com/s/AbCd1234?pwd=xy12');
    assert.strictEqual(r.length, 1);
    assert.strictEqual(r[0].shareId, 'AbCd1234');
    assert.strictEqual(r[0].pwd, 'xy12');
  });

  test('阿里分享：识别 aliyundrive 链接与中文提取码', () => {
    const r = AliLink.extract('https://www.aliyundrive.com/s/abcDEF12 提取码: 9k3m');
    assert.strictEqual(r.length, 1);
    assert.strictEqual(r[0].shareId, 'abcDEF12');
    assert.strictEqual(r[0].pwd, '9k3m');
  });

  test('阿里分享：从整段分享文案里取链接', () => {
    const text = '我用阿里云盘分享了「Demo」\n链接: https://www.alipan.com/s/Zz9 提取码：abcd\n点击链接保存';
    const r = AliLink.extract(text);
    assert.strictEqual(r.length, 1);
    assert.strictEqual(r[0].shareId, 'Zz9');
    assert.strictEqual(r[0].pwd, 'abcd');
  });

  test('阿里分享：多行、去重、各自绑定提取码', () => {
    const r = AliLink.extract(
      'https://www.alipan.com/s/aaa?pwd=1111\n' +
      'https://www.alipan.com/s/bbb 提取码: 2222\n' +
      'https://www.alipan.com/s/aaa 提取码: 3333'
    );
    assert.strictEqual(r.length, 2);
    assert.deepStrictEqual([...r].map((x) => x.shareId), ['aaa', 'bbb']);
    assert.deepStrictEqual([...r].map((x) => x.pwd), ['1111', '2222']);
  });

  test('阿里分享：无关文本返回空数组', () => {
    assert.deepStrictEqual([...AliLink.extract('magnet:?xt=urn:btih:abc')], []);
    assert.deepStrictEqual([...AliLink.extract('')], []);
    assert.deepStrictEqual([...AliLink.extract(null)], []);
  });

  test('文件夹名清洗：去掉非法字符并兜底', () => {
    assert.strictEqual(sanitizeName('a/b:c*?"<>|d'), 'a b c d');
    assert.strictEqual(sanitizeName('   '), '未命名');
    assert.strictEqual(sanitizeName(''), '未命名');
  });

  await atest('阿里转存：分享凭证请求格式', async () => {
    const calls = [];
    const orig = api.Aliyun.request;
    api.Aliyun.request = async (opts) => {
      calls.push(opts);
      return { json: { share_token: 'ST' }, status: 200 };
    };
    try {
      const st = await api.Aliyun.getShareToken({ shareId: 'SID', pwd: 'abcd' });
      assert.strictEqual(st, 'ST');
      assert.strictEqual(calls.length, 1);
      assert.strictEqual(calls[0].url, 'https://api.aliyundrive.com/v2/share_link/get_share_token');
      assert.deepStrictEqual(JSON.parse(calls[0].data), { share_id: 'SID', share_pwd: 'abcd' });
    } finally {
      api.Aliyun.request = orig;
    }
  });

  await atest('阿里转存：batch /file/copy 请求格式与失败映射', async () => {
    const calls = [];
    const orig = api.Aliyun.request;
    const token = { access_token: 'AT', drive_id: 'D1' };
    try {
      api.Aliyun.request = async (opts) => {
        calls.push(opts);
        return { json: { responses: [{ id: 'f1', status: 200, body: {} }] }, status: 200 };
      };
      const res = await api.Aliyun.copyFiles(token, 'SID', 'ST', 'PID', ['f1']);
      assert.strictEqual(res.ok.length, 1);
      assert.strictEqual(calls[0].url, 'https://api.aliyundrive.com/v2/batch');
      assert.strictEqual(calls[0].headers.Authorization, 'Bearer AT');
      assert.strictEqual(calls[0].headers['x-share-token'], 'ST');
      const body = JSON.parse(calls[0].data);
      assert.strictEqual(body.resource, 'file');
      assert.strictEqual(body.requests[0].url, '/file/copy');
      assert.strictEqual(body.requests[0].method, 'POST');
      assert.deepStrictEqual(body.requests[0].body, {
        share_id: 'SID',
        file_id_list: [''],
        file_id: 'f1',
        to_drive_id: 'D1',
        to_parent_file_id: 'PID',
        auto_rename: true,
      });

      api.Aliyun.request = async () => ({
        json: { responses: [{ id: 'f2', status: 400, body: { code: 'QuotaExhausted.Drive' } }] },
        status: 200,
      });
      const bad = await api.Aliyun.copyFiles(token, 'SID', 'ST', 'PID', ['f2']);
      assert.strictEqual(bad.ok.length, 0);
      assert.strictEqual(bad.failed.length, 1);
      assert.strictEqual(bad.failed[0].message, '云盘空间已满');
    } finally {
      api.Aliyun.request = orig;
    }
  });

  await atest('阿里转存：ensurePath 逐级创建缺失目录', async () => {
    const calls = [];
    const orig = api.Aliyun.request;
    api.Aliyun.request = async (opts) => {
      calls.push(opts);
      if (opts.url.indexOf('/v2/file/get_by_path') >= 0) {
        return { json: { code: 'NotFound.File' }, status: 404 };
      }
      if (opts.url.indexOf('/createWithFolders') >= 0) {
        const body = JSON.parse(opts.data);
        return { json: { file_id: 'NEW-' + body.name }, status: 201 };
      }
      return { json: {}, status: 200 };
    };
    try {
      const id = await api.Aliyun.ensurePath({ access_token: 'AT', drive_id: 'D1' }, '/115搬运/分享');
      assert.strictEqual(id, 'NEW-分享');
      const mk = calls.filter((c) => c.url.indexOf('/createWithFolders') >= 0);
      assert.strictEqual(mk.length, 2);
      assert.strictEqual(JSON.parse(mk[0].data).parent_file_id, 'root');
      assert.strictEqual(JSON.parse(mk[1].data).parent_file_id, 'NEW-115搬运');
    } finally {
      api.Aliyun.request = orig;
    }
  });

  test('115 秒传：MD5 与 CRC32 已知向量', () => {
    assert.strictEqual(P115.md5Hex(''), 'd41d8cd98f00b204e9800998ecf8427e');
    assert.strictEqual(P115.md5Hex('abc'), '900150983cd24fb0d6963f7d28e17f72');
    assert.strictEqual(P115.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  });

  test('115 秒传：k_ec token 结构与 CRC', () => {
    const t = 1700000000;
    const bin = Buffer.from(P115.encodeToken(t), 'base64');
    const pub = Buffer.from('1d030e80a178dceececda377de128d8ed9ddcf55ae61ed46ea121a1cfc81', 'hex');
    assert.strictEqual(bin.length, 48);
    assert.deepStrictEqual([...bin.subarray(0, 15)], [...pub.subarray(0, 15)]);
    assert.strictEqual(bin[15], 0x00);
    assert.strictEqual(bin[16], 0x73);
    assert.strictEqual(bin.readUInt32LE(20), t);
    assert.deepStrictEqual([...bin.subarray(24, 39)], [...pub.subarray(15, 30)]);
    assert.strictEqual(bin[39], 0x00);
    assert.strictEqual(bin[40], 0x01);
    const salt = Buffer.from('^j>WD3Kr?J2gLFjD4W2y@', 'binary');
    const expected = P115.crc32(Uint8Array.from(Buffer.concat([salt, bin.subarray(0, 44)])));
    assert.strictEqual(bin.readUInt32LE(44), expected);
  });

  test('115 秒传：PKCS7 与 LZ4 block 解压', () => {
    const padded = P115.pkcs7(new Uint8Array([1, 2, 3]));
    assert.strictEqual(padded.length, 16);
    assert.strictEqual(padded[15], 13);
    assert.deepStrictEqual([...P115.unpad(padded)], [1, 2, 3]);
    // token 0x30 = 3 个字面量，无 match
    const framed = new Uint8Array([4, 0, 0x30, 0x41, 0x42, 0x43]);
    assert.deepStrictEqual([...P115.lz4Decompress(framed)], [0x41, 0x42, 0x43]);
  });

  await atest('115 秒传：AES 加解密可逆', async () => {
    const plain = P115.utf8Bytes('hello=world&token=abc');
    const ct = await P115.aesEncrypt(plain, P115.AES_KEY, P115.AES_IV);
    assert.strictEqual(ct.length % 16, 0);
    const back = await P115.aesDecrypt(ct, P115.AES_KEY, P115.AES_IV);
    assert.strictEqual(new TextDecoder().decode(back), 'hello=world&token=abc');
  });

  await atest('115 秒传：sig / token 与 p115client 计算一致', async () => {
    const info = { user_id: '123456', userkey: 'abcKEY' };
    const file = { name: 'test.mkv', size: 12345, hash: 'A'.repeat(40) };
    const p = await P115.buildPayload(file, '0', '', '', info, 1700000000);
    assert.strictEqual(p.sig, 'BA15D8365628C81D9897FC75741B8535F354CF5B');
    assert.strictEqual(p.token, '471dafa663dd508ed182029c778759c5');
    assert.strictEqual(p.fileid, 'A'.repeat(40));
    assert.strictEqual(p.target, 'U_1_0');
    const p2 = await P115.buildPayload(file, '0', 'SK', 'SV', info, 1700000000);
    assert.strictEqual(p2.sign_key, 'SK');
    assert.strictEqual(p2.sign_val, 'SV');
    assert.notStrictEqual(p2.token, p.token);
  });

  await atest('115 秒传：接口返回明文 JSON 时不再误解密', async () => {
    const raw = new TextEncoder().encode(' \n {"status":2,"file_id":"f1"} \n');
    const j = await api.P115.decodeResponse(raw.buffer, 200);
    assert.strictEqual(j.status, 2);
    assert.strictEqual(j.file_id, 'f1');
  });

  await atest('115 秒传：密文响应仍能解出 JSON', async () => {
    // 短 JSON，字面长度 < 15，单个 LZ4 字面块即可表示
    const json = new TextEncoder().encode('{"status":1}');
    const block = new Uint8Array(json.length + 1);
    block[0] = json.length << 4;
    block.set(json, 1);
    const framed = new Uint8Array(block.length + 2);
    framed[0] = block.length & 0xff;
    framed[1] = block.length >> 8;
    framed.set(block, 2);
    const ct = await api.P115.aesEncrypt(framed, api.P115.AES_KEY, api.P115.AES_IV);
    const j = await api.P115.decodeResponse(ct.buffer, 200);
    assert.strictEqual(j.status, 1);
  });

  await atest('115 秒传：块对齐无填充 + 12 字节尾巴的响应可解出', async () => {
    // JSON 13 字节 → LZ4 块 14 字节 → framed 16 字节，正好块对齐，服务端不加 PKCS7
    const json = new TextEncoder().encode('{"status":1 }');
    assert.strictEqual(json.length, 13);
    const block = new Uint8Array(14);
    block[0] = 13 << 4;
    block.set(json, 1);
    const framed = new Uint8Array(16);
    framed[0] = 14;
    framed[1] = 0;
    framed.set(block, 2);
    const k = await crypto.subtle.importKey('raw', api.P115.AES_KEY, { name: 'AES-CBC' }, false, ['encrypt']);
    const full = new Uint8Array(await crypto.subtle.encrypt(
      { name: 'AES-CBC', iv: api.P115.AES_IV }, k, framed
    ));
    const raw = full.subarray(0, 16); // 无填充的 CBC 密文 = 第一个块
    const withTail = new Uint8Array(28); // 16 字节密文 + 12 字节尾巴
    withTail.set(raw);
    const j = await api.P115.decodeResponse(withTail.buffer, 200);
    assert.strictEqual(j.status, 1);
  });

  await atest('阿里直链：兼容 encrypt_url/cdn_url 并带 x-canary', async () => {
    const orig = api.Aliyun.request;
    const calls = [];
    const token = { access_token: 'AT', drive_id: 'D1', origin: 'https://www.alipan.com' };
    try {
      api.Aliyun.request = async (o) => {
        calls.push(o);
        return { json: { encrypt_url: 'https://cdn.example/x' }, status: 200, text: '' };
      };
      const u = await api.Aliyun.downloadUrl(token, 'f1');
      assert.strictEqual(u, 'https://cdn.example/x');
      assert.strictEqual(calls[0].headers['x-canary'], 'client=windows,app=adrive,version=v6.0.0');
      assert.strictEqual(JSON.parse(calls[0].data).expire_sec, 14400);

      api.Aliyun.request = async () => ({ json: { code: 'NotFound.FileId' }, status: 404, text: '' });
      await assert.rejects(
        () => api.Aliyun.downloadUrl(token, 'missing'),
        /NotFound\.FileId/
      );
    } finally {
      api.Aliyun.request = orig;
    }
  });

  await atest('阿里 Range：取直链与下载使用同一 Referer（模拟 OSS 签名）', async () => {
    const orig = api.Aliyun.request;
    let signedReferer = '';
    let cdnCalls = 0;
    const payload = new TextEncoder().encode('0123456789');
    const digest = await crypto.subtle.digest('SHA-1', payload);
    let expected = '';
    for (const b of new Uint8Array(digest)) expected += b.toString(16).padStart(2, '0');
    try {
      api.Aliyun.request = async (o) => {
        if (o.url.indexOf('/v2/file/get_download_url') >= 0) {
          signedReferer = o.headers.Referer || '';
          return { json: { url: 'https://cdn.example/file' }, status: 200, text: '' };
        }
        cdnCalls += 1;
        if (o.headers.Referer !== signedReferer) {
          return {
            status: 403,
            response: new TextEncoder().encode('<Error><Code>SignatureDoesNotMatch</Code></Error>').buffer,
            text: '',
          };
        }
        return { status: 206, response: payload.buffer, text: '' };
      };
      const got = await api.Aliyun.rangeSha1(
        { access_token: 'AT', drive_id: 'D1', origin: 'https://www.aliyundrive.com' }, 'f1', '0-9'
      );
      assert.strictEqual(got, expected.toUpperCase());
      assert.strictEqual(cdnCalls, 1);
    } finally {
      api.Aliyun.request = orig;
    }
  });

  await atest('115 秒传：status 7 二次校验后再提交一次', async () => {
    const orig = api.P115.initUpload;
    const calls = [];
    try {
      api.P115.initUpload = async (file, cid, sk, sv) => {
        calls.push({ sk, sv });
        if (!sk) return { status: 7, sign_key: 'SK1', sign_check: '0-9' };
        return { status: 2, file_id: 'fid' };
      };
      const r = await api.P115.rapidUpload(
        { name: 'x.mkv', size: 100, hash: 'A'.repeat(40) }, '0', async () => 'ABC'
      );
      assert.strictEqual(r.ok, true);
      assert.strictEqual(r.fileId, 'fid');
      assert.strictEqual(calls.length, 2);
      assert.strictEqual(calls[1].sk, 'SK1');
      assert.strictEqual(calls[1].sv, 'ABC');
    } finally {
      api.P115.initUpload = orig;
    }
  });

  await atest('阿里 Range：油猴把二进制响应当 latin1 字符串返回也能算 SHA1', async () => {
    const orig = api.Aliyun.request;
    const payload = new TextEncoder().encode('0123456789');
    let binaryString = '';
    for (const b of payload) binaryString += String.fromCharCode(b);
    try {
      api.Aliyun.request = async (o) => {
        if (o.url.indexOf('/v2/file/get_download_url') >= 0) {
          return { json: { url: 'https://cdn.example/x' }, status: 200, text: '' };
        }
        return { status: 206, response: binaryString, text: '' };
      };
      const got = await api.Aliyun.rangeSha1(
        { access_token: 'AT', drive_id: 'D1', origin: 'https://www.alipan.com' }, 'f1', '0-9'
      );
      const digest = await crypto.subtle.digest('SHA-1', payload);
      let expected = '';
      for (const b of new Uint8Array(digest)) expected += b.toString(16).padStart(2, '0');
      assert.strictEqual(got, expected.toUpperCase());
    } finally {
      api.Aliyun.request = orig;
    }
  });

  await atest('115 秒传：sig invalid 自动重试签名变体', async () => {
    const origReq = api.P115._request;
    const origInfo = api.P115.uploadInfo;
    const seen = [];

    // 造一个 LZ4 字面块，再加密成 115 那种响应
    async function encResponse(obj) {
      const json = new TextEncoder().encode(JSON.stringify(obj));
      const extra = [];
      let n = json.length;
      let token = 0;
      if (n < 15) token = n << 4;
      else {
        token = 0xf0;
        n -= 15;
        while (n >= 255) { extra.push(255); n -= 255; }
        extra.push(n);
      }
      const block = Uint8Array.from([token, ...extra, ...json]);
      const framed = new Uint8Array(Math.ceil((block.length + 2) / 16) * 16);
      framed[0] = block.length & 0xff;
      framed[1] = block.length >> 8;
      framed.set(block, 2);
      return api.P115.aesEncrypt(framed, api.P115.AES_KEY, api.P115.AES_IV);
    }

    try {
      api.P115.uploadInfo = async () => ({ user_id: '123456', userkey: 'abcKEY' });
      api.P115._request = async (opts) => {
        const kec = decodeURIComponent(opts.url.split('k_ec=')[1]);
        seen.push(Buffer.from(kec, 'base64').readUInt32LE(20));
        const payload = seen.length === 1
          ? { status: -1, error: 'sig invalid' }
          : { status: 2, file_id: 'ok' };
        const ct = await encResponse(payload);
        return { status: 200, response: ct.buffer, text: '' };
      };
      const r = await api.P115.initUpload(
        { name: 'x.mkv', size: 100, hash: 'A'.repeat(40) }, '0', '', '', 0
      );
      assert.strictEqual(r.status, 2);
      assert.strictEqual(seen.length, 2);
      // k_ec 里的 4 字节时间字段会截断，这里只验证两次用了不同变体
      assert.notStrictEqual(seen[0], seen[1]);
    } finally {
      api.P115._request = origReq;
      api.P115.uploadInfo = origInfo;
    }
  });

  await atest('115 秒传：已存在文件带 preid/quickid，status 7 不误判为签名错误', async () => {
    const origReq = api.P115._request;
    const origInfo = api.P115.uploadInfo;
    const origBuild = api.P115.buildPayload;
    let calls = 0;
    let payload = null;
    const sha1 = 'C'.repeat(40);
    async function encResponse(obj) {
      const json = new TextEncoder().encode(JSON.stringify(obj));
      const extra = [];
      let n = json.length;
      let token = 0;
      if (n < 15) token = n << 4;
      else {
        token = 0xf0;
        n -= 15;
        while (n >= 255) { extra.push(255); n -= 255; }
        extra.push(n);
      }
      const block = Uint8Array.from([token, ...extra, ...json]);
      const framed = new Uint8Array(Math.ceil((block.length + 2) / 16) * 16);
      framed[0] = block.length & 0xff;
      framed[1] = block.length >> 8;
      framed.set(block, 2);
      return api.P115.aesEncrypt(framed, api.P115.AES_KEY, api.P115.AES_IV);
    }
    try {
      api.P115.uploadInfo = async () => ({ user_id: '123456', userkey: 'abcKEY' });
      api.P115.buildPayload = async function (...args) {
        payload = await origBuild.apply(this, args);
        return payload;
      };
      api.P115._request = async () => {
        calls += 1;
        const ct = await encResponse({
          status: 7, statuscode: 701, statusmsg: 'sig invalid',
          sign_key: 'SK', sign_check: '0-99',
        });
        return { status: 200, response: ct.buffer, text: '' };
      };
      const j = await api.P115.initUpload({ name: 'x.mkv', size: 100, hash: sha1 }, '0', '', '', 0);
      assert.strictEqual(j.status, 7);
      assert.strictEqual(calls, 1, 'status 7 不应触发变体重试');
      assert.strictEqual(payload.preid, sha1);
      assert.strictEqual(payload.quickid, sha1);
    } finally {
      api.P115._request = origReq;
      api.P115.uploadInfo = origInfo;
      api.P115.buildPayload = origBuild;
    }
  });

  await atest('阿里请求队列透传 responseType（Range 必须拿到二进制）', async () => {
    let captured = null;
    const res = await api.aliRequest(
      { method: 'GET', url: 'https://cdn.example/x', responseType: 'arraybuffer' },
      async (o) => { captured = o; return { status: 206, response: new ArrayBuffer(2), text: '' }; }
    );
    assert.strictEqual(captured.responseType, 'arraybuffer');
    assert.strictEqual(res.status, 206);
  });

  await atest('阿里清单保留相对路径（用于还原文件夹结构）', async () => {
    const orig = api.Aliyun.listFolder;
    try {
      api.Aliyun.listFolder = async (token, id) => {
        if (id === 'root') {
          return [
            { id: 'd1', name: '子目录', size: 0, isFolder: true, hash: '' },
            { id: 'f0', name: 'a.mkv', size: 10, isFolder: false, hash: 'A'.repeat(40) },
          ];
        }
        return [{ id: 'f1', name: 'b.mkv', size: 20, isFolder: false, hash: 'B'.repeat(40) }];
      };
      const files = await api.Aliyun.collectManifest({ drive_id: 'D' }, 'root', 50, true);
      assert.strictEqual(files.length, 2);
      assert.strictEqual(files[0].relPath, 'a.mkv');
      assert.strictEqual(files[1].relPath, '子目录/b.mkv');
    } finally {
      api.Aliyun.listFolder = orig;
    }
  });

  await atest('115 按相对路径复用/创建子目录', async () => {
    const origList = api.Pan115.listFolderFresh;
    const origMkdir = api.Pan115.mkdir;
    const calls = [];
    try {
      api.Pan115.listFolderFresh = async (cid) => {
        calls.push('list:' + cid);
        return cid === '0' ? [{ id: 'c1', name: 'A', isFolder: true, name: 'A' }] : [];
      };
      api.Pan115.mkdir = async (name, pid) => {
        calls.push('mkdir:' + name + '@' + pid);
        return 'new-' + name;
      };
      // 调用方传的是目录路径，最后一级不能被丢掉
      const id = await api.Pan115.ensureSubPath('0', 'A/B');
      assert.strictEqual(id, 'new-B');
      assert.strictEqual(calls.filter((x) => x.indexOf('mkdir:') === 0).join(','), 'mkdir:B@c1');
      assert.strictEqual(await api.Pan115.ensureSubPath('0', ''), '0');
    } finally {
      api.Pan115.listFolderFresh = origList;
      api.Pan115.mkdir = origMkdir;
    }
  });

  test('右键菜单：文件夹行归一化', () => {
    const row = {
      isConnected: true,
      getAttribute: (k) => ({ file_type: '0', cate_id: '111', title: '电影' })[k] ?? null,
      querySelector: () => null,
    };
    const item = PanMenu.normalize(row);
    assert.strictEqual(item.id, '111');
    assert.strictEqual(item.name, '电影');
    assert.strictEqual(item.isFolder, true);
  });

  test('右键菜单：文件行归一化，且不作为整理目标', () => {
    const row = {
      isConnected: true,
      getAttribute: (k) => ({ file_type: '1', file_id: '222', title: 'a.mkv' })[k] ?? null,
      querySelector: () => null,
    };
    const item = PanMenu.normalize(row);
    assert.strictEqual(item.id, '222');
    assert.strictEqual(item.isFolder, false);
    PanMenu._row = row;
    assert.strictEqual(PanMenu.resolveTarget(), null);
  });

  test('右键菜单：文件夹行可作为整理目标', () => {
    const row = {
      isConnected: true,
      getAttribute: (k) => ({ file_type: '0', cate_id: '333', title: '剧集' })[k] ?? null,
      querySelector: () => null,
    };
    PanMenu._row = row;
    const t = PanMenu.resolveTarget();
    assert.strictEqual(t.id, '333');
    assert.strictEqual(t.name, '剧集');
  });

  await atest('阿里复制：记录服务端返回的新文件 id', async () => {
    const orig = api.Aliyun.request;
    try {
      api.Aliyun.request = async () => ({
        status: 200,
        json: { responses: [{ id: 'src1', status: 200, body: { file_id: 'new1', async_task_id: '' } }] },
        text: '',
      });
      const r = await api.Aliyun.copyFiles({ access_token: 'T', drive_id: 'D' }, 'S', 'ST', 'P', ['src1']);
      assert.strictEqual(r.ok.length, 1);
      assert.strictEqual(r.copied.length, 1);
      assert.strictEqual(r.copied[0].srcId, 'src1');
      assert.strictEqual(r.copied[0].id, 'new1');
    } finally {
      api.Aliyun.request = orig;
    }
  });

  await atest('阿里清单：只包含本次复制出来的文件', async () => {
    const origCollect = api.Aliyun.collectManifest;
    const origHash = api.Aliyun.fileHash;
    const origState = api.UI.aliState;
    try {
      api.Aliyun.collectManifest = async (token, rootId) => (
        rootId === 'new-folder'
          ? [
              { id: 'f1', name: 'a.mkv', size: 10, hash: 'A'.repeat(40), relPath: 'a.mkv' },
              { id: 'f2', name: 'b.mkv', size: 20, hash: '', relPath: 'sub/b.mkv' },
            ]
          : []
      );
      api.Aliyun.fileHash = async () => 'B'.repeat(40);
      api.UI.aliState = {
        targets: [{
          parentId: 'P',
          items: [{ name: 'Share', isFolder: true, size: 0, newId: 'new-folder', srcId: 's1' }],
        }],
        manifest: [],
        uploadResults: [],
      };
      await api.UI.aliBuildManifest({ drive_id: 'D' });
      const list = api.UI.aliState.manifest;
      assert.strictEqual(list.length, 2);
      assert.strictEqual(list[0].relPath, 'Share/a.mkv');
      assert.strictEqual(list[1].relPath, 'Share/sub/b.mkv');
      assert.strictEqual(list[1].hash, 'B'.repeat(40));
    } finally {
      api.Aliyun.collectManifest = origCollect;
      api.Aliyun.fileHash = origHash;
      api.UI.aliState = origState;
    }
  });

  await atest('阿里分享树：递归列出文件并保留相对路径', async () => {
    const orig = api.Aliyun.listShare;
    try {
      api.Aliyun.listShare = async (shareId, token, parent) => {
        if (parent === 'root') {
          return [{ id: 'd1', name: 'J疾风劲草（2026）', size: 0, isFolder: true, hash: '' }];
        }
        return [
          { id: 'f1', name: '01 4K.mkv', size: 10, isFolder: false, hash: '' },
          { id: 'f2', name: '02 4K.mkv', size: 20, isFolder: false, hash: '' },
        ];
      };
      const tree = await api.Aliyun.listShareTree('S', 'T', 3);
      assert.strictEqual(tree.length, 3);
      assert.strictEqual(tree[0].depth, 0);
      assert.strictEqual(tree[1].depth, 1);
      assert.strictEqual(tree[1].relPath, 'J疾风劲草（2026）/01 4K.mkv');
      assert.strictEqual(tree[2].relPath, 'J疾风劲草（2026）/02 4K.mkv');
    } finally {
      api.Aliyun.listShare = orig;
    }
  });

  console.log(`
${passed + apassed} 项通过${process.exitCode ? '，有失败' : ''}`);
})();
