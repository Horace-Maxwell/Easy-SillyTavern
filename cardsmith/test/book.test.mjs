import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeBook, splitChapters, makeChunks, estimate, extractPrompt, readExtract, verifyExtract, mergeRecords, aliasPrompt, readAliases, applyAliases, pickRecords, pickKeys, entriesPrompt, readEntries, overviewPrompt, readOverview, bookLore, spread, revealLines, aliasCandidates, excerpt, nearest, closestFacts, joinedNames, maybeSame, mergeTwo, splitNames, repick } from '../book.js';
import { diffLore, applyDiff } from '../review.js';
import { checkWorld, worldBook } from '../world.js';
import { commonKey } from '../checks.js';

const BOOK = `斗气大陆
第一章 陨落的天才
萧炎站在测验魔石碑前，碑上显示：斗之力，三段！
萧家的族长萧战是他的父亲。
第二章 斗之气
药老藏在萧炎手上的黑色戒指里，是一个苍老的灵魂。
“小家伙，想要力量吗？”药老笑道。
第三章 乌坦城
乌坦城里有三大家族：萧家、加列家和奥巴帝家。
萧炎后来被人称作炎帝。`;

test('a GB18030 file reads as well as a UTF-8 one', () => {
    const gbk = new Uint8Array([0xb5, 0xda, 0xd2, 0xbb, 0xd5, 0xc2]); // 第一章
    assert.equal(decodeBook(gbk), '第一章');
    assert.equal(decodeBook(new TextEncoder().encode('﻿第一章\r\n萧炎')), '第一章\n萧炎');
});

test('other encodings: UTF-16, Big5, Shift-JIS, Western files, and UTF-8 with a broken byte', () => {
    const le = (s) => new Uint8Array(Buffer.from(s, 'utf16le')); const be = (s) => new Uint8Array(Buffer.from(s, 'utf16le').swap16());
    assert.equal(decodeBook(le('﻿第一章 a')), '第一章 a'); assert.equal(decodeBook(be('﻿第一章 a')), '第一章 a');
    assert.equal(decodeBook(le('Chapter 1\nIt was late.')), 'Chapter 1\nIt was late.');
    const big5 = new Uint8Array([0xa7, 0xda, 0xac, 0x4f, 0xa4, 0x40, 0xad, 0xd3, 0xa4, 0x48]); // 我是一個人
    assert.equal(decodeBook(big5), '我是一個人');
    const sjis = new Uint8Array([0x94, 0x4c, 0x82, 0xcd, 0x82, 0xa2, 0x82, 0xe9]); // 猫はいる
    assert.equal(decodeBook(sjis), '猫はいる');
    const western = Uint8Array.from('It\x92s caf\xe9 time, she said, and the rain went on over the harbour.', c => c.charCodeAt(0));
    assert.equal(decodeBook(western), 'It’s café time, she said, and the rain went on over the harbour.');
    const broken = new Uint8Array([...new TextEncoder().encode('萧炎站在碑前，碑上显示斗之力三段，周围的人都在笑他。'), 0xe8, 0x90]);
    assert.match(decodeBook(broken), /^萧炎站在碑前，碑上显示斗之力三段/);
});

test('chapters come from heading lines; a book without them is cut into parts', () => {
    const ch = splitChapters(BOOK);
    assert.deepEqual(ch.map(c => c.title), ['第一章 陨落的天才', '第二章 斗之气', '第三章 乌坦城']);
    assert.equal(ch[0].start, 0, 'the title page joins the first chapter');
    assert.equal(ch.at(-1).end, BOOK.length);
    assert.equal(splitChapters('Chapter 1\nA.\nChapter 2\nB.').length, 2);
    const plain = '段落。\n'.repeat(3000);
    const parts = splitChapters(plain, { size: 2000 });
    assert.ok(parts.length >= 4 && parts.every(p => p.end - p.start <= 2000));
    assert.equal(parts.at(-1).end, plain.length);
});

test('chunks pack short chapters and cut long ones, and know their chapters', () => {
    const ch = splitChapters(BOOK);
    const one = makeChunks(BOOK, ch, { size: 6000 });
    assert.equal(one.length, 1); assert.equal(one[0].from, 0); assert.equal(one[0].to, 2);
    const small = makeChunks(BOOK, ch, { size: 40 });
    assert.ok(small.length > 3);
    assert.ok(small.every(c => c.end - c.start <= 40 && c.from <= c.to));
    assert.equal(small.at(-1).end, BOOK.length);
    const e = estimate(one[0].tok, 1); assert.ok(one[0].tok > 50);
    assert.equal(e.chunks, 1); assert.ok(e.calls >= 3 && e.input > 0);
});

test('extraction: the prompt carries known names; quotes must be in the passage', () => {
    const p = extractPrompt('萧炎说话。', { known: ['萧炎', '药老'], title: '斗破' });
    assert.match(p.user, /萧炎、药老/); assert.match(p.user, /BOOK: 斗破/);
    const got = readExtract(JSON.stringify({ entries: [
        { name: '萧炎', kind: 'character', aliases: ['炎帝', 'Xiao Yan'], facts: [{ text: '斗之力三段', quote: '斗之力，三段！' }, { text: '编的', quote: '他是天下第一高手' }] },
        { name: '药老', kind: 'person', aliases: [], facts: ['藏在戒指里'] },
        { name: '', kind: 'person', facts: [] },
    ] }));
    assert.equal(got.length, 2); assert.equal(got[0].kind, 'person');
    const v = verifyExtract(got, BOOK);
    assert.equal(v.kept, 1); assert.equal(v.dropped, 2, 'an invented quote and a fact without one are dropped');
    assert.deepEqual(v.entries[0].aliases, ['炎帝'], 'a name the book never uses is dropped');
    // Quotes match across punctuation and spaces the model changed.
    assert.equal(verifyExtract([{ name: '萧炎', aliases: [], facts: [{ text: 'x', quote: '斗之力, 三段!' }] }], BOOK).kept, 1);
});

const chunk = (id) => ({ id, from: id, to: id });
test('records merge across chunks by shared names, and later by the alias call', () => {
    const recs = mergeRecords([
        { chunk: chunk(0), entries: [{ name: '萧炎', kind: 'person', aliases: ['萧少爷'], facts: [{ text: '斗之力三段' }] }, { name: '萧战', kind: 'person', aliases: [], facts: [{ text: '萧家族长' }] }] },
        { chunk: chunk(1), entries: [{ name: '萧少爷', kind: 'person', aliases: [], facts: [{ text: '有黑戒指' }, { text: '斗之力三段' }] }, { name: '药老', kind: 'person', aliases: ['他'], facts: [{ text: '灵魂' }] }] },
        { chunk: chunk(2), entries: [{ name: '萧炎', kind: 'person', aliases: [], facts: [] }, { name: '炎帝', kind: 'person', aliases: [], facts: [{ text: '后来的称号' }] }, { name: '乌坦城', kind: 'place', aliases: [], facts: [{ text: '三大家族' }] }] },
    ]);
    const xiao = recs.find(r => r.name === '萧炎');
    assert.ok(xiao, 'the name used most as a name wins'); assert.equal(xiao.chunks, 3);
    assert.deepEqual(xiao.facts.map(f => f.text), ['斗之力三段', '有黑戒指'], 'the same fact twice is kept once');
    assert.equal(recs[0].name, '萧炎', 'sorted by mentions');
    assert.ok(!recs.find(r => r.name === '药老').aliases.includes('他'), 'pronouns are not names');
    const emperor = recs.find(r => r.name === '炎帝');
    const p = aliasPrompt(recs);
    assert.match(p.user, /萧炎（萧少爷）/);
    const groups = readAliases(JSON.stringify({ same: [[xiao.id, emperor.id], [999, 1]] }), recs.map(r => r.id));
    assert.deepEqual(groups, [[xiao.id, emperor.id]]);
    const merged = applyAliases(recs, groups);
    const x = merged.find(r => r.name === '萧炎');
    assert.ok(x.aliases.includes('炎帝')); assert.equal(x.chunks, 3, 'a chunk both names are in counts once'); assert.equal(x.last, 2);
    assert.equal(merged.length, recs.length - 1);
});

test('picking, keywords, writing and the finished lorebook', () => {
    const recs = [
        { id: 0, name: '萧炎', kind: 'person', aliases: ['炎帝', '萧少爷'], facts: [{ text: '斗之力三段', ch: 0 }, { text: '成为炎帝', ch: 9 }], chunks: 9, first: 0, last: 9 },
        { id: 1, name: '乌坦城', kind: 'place', aliases: ['乌坦'], facts: [{ text: '三大家族', ch: 2 }], chunks: 3, first: 2, last: 5 },
        { id: 2, name: '斗气', kind: 'rule', aliases: [], facts: [{ text: '修炼的力量', ch: 0 }], chunks: 8, first: 0, last: 9 },
        { id: 3, name: '路人甲', kind: 'person', aliases: [], facts: [{ text: '路过', ch: 1 }], chunks: 1, first: 1, last: 1 },
        { id: 4, name: '萧家', kind: 'faction', aliases: ['萧少爷'], facts: [{ text: '乌坦城家族', ch: 0 }], chunks: 2, first: 0, last: 3 },
    ];
    const picked = pickRecords(recs, { chunks: 10 });
    assert.deepEqual(picked.map(r => r.name), ['萧炎', '乌坦城', '斗气', '萧家'], 'mentioned once in a long book: left out');
    const keys = pickKeys(picked);
    assert.deepEqual(keys.get(0), ['萧炎', '炎帝', '萧少爷']);
    assert.deepEqual(keys.get(4), ['萧家'], 'a shared alias stays with the one mentioned most');
    const ep = entriesPrompt(picked.slice(0, 2), { chapterTitle: (i) => `第${i + 1}章` });
    assert.match(ep.user, /\(第10章\) 成为炎帝/);
    assert.throws(() => readEntries('{"entries":[{"id":77,"content":"x"}]}', [0, 1]));
    const written = readEntries(JSON.stringify({ entries: [{ id: 0, content: '萧炎是萧家少爷。' }, { id: 1, content: '乌坦城有三大家族。' }, { id: 2, content: '斗气是修炼的力量。' }, { id: 4, content: '萧家是乌坦城的家族。' }] }), picked.map(r => r.id));
    assert.match(overviewPrompt(picked).user, /RULES OF THE WORLD:\n- 斗气/);
    const ov = readOverview('{"overview":"斗气大陆是一个修炼斗气的世界。","rules":[{"title":"斗气","content":"斗气分九段。"},{"content":""}]}');
    assert.equal(ov.rules.length, 1);
    const lore = bookLore({ title: '斗破苍穹', ...ov, recs: picked, written, keys });
    assert.deepEqual(lore.map(e => e.type), ['overview', 'rule', 'person', 'place', 'faction'], 'the rule 斗气 is always on already: no second, triggered copy');
    assert.ok(lore[2].order > lore[3].order && lore[2].noChain, 'most mentioned first; entries do not pull each other in');
    assert.ok(lore.filter(e => e.constant).length === 2);
    const problems = checkWorld(lore);
    assert.ok(!problems.some(p => p.level === 'error'), JSON.stringify(problems));
    const book = worldBook(lore, {}, { name: '斗破苍穹' });
    assert.equal(book.entries[2].matchWholeWords, false, 'Chinese keywords match inside words');
});

test('web-novel headings: 正文, no space, volumes, and prose that only starts like a heading', () => {
    const text = ['书名', '正文 第一卷 初入江湖', '第1章陨落的天才', '萧炎在测验。', '　　第一回、第二回他都忍了。', '正文 第2章【斗之气】', '药老。', '第三章 乌坦城（四千字求月票）', '乌坦城。'].join('\n');
    const ch = splitChapters(text);
    assert.deepEqual(ch.map(c => c.title), ['正文 第一卷 初入江湖 · 第1章陨落的天才', '正文 第2章【斗之气】', '第三章 乌坦城（四千字求月票）']);
    assert.equal(ch[0].start, 0);
});

test('quotes: full-width letters, shortened with …, and nothing that squashes to empty', () => {
    const passage = '他的斗之力只有ＬＶ５，萧炎咬着牙，一言不发地走下了石台。';
    const v = verifyExtract([
        { name: '萧炎', aliases: ['？？？', '——'], facts: [{ text: 'a', quote: '斗之力只有LV5' }, { text: 'b', quote: '萧炎咬着牙……走下了石台' }, { text: 'c', quote: '——' }] },
    ], passage);
    assert.equal(v.kept, 2); assert.equal(v.dropped, 1);
    assert.deepEqual(v.entries[0].aliases, [], 'punctuation is not a name');
});

test('a name the passage never uses gives way to one it does', () => {
    const passage = '薰儿站在门口，轻声叫了一声萧炎哥哥。';
    const v = verifyExtract([
        { name: '古薰儿', kind: 'person', aliases: ['薰儿'], facts: [] },
        { name: 'Xiao Yan', kind: 'person', aliases: [], facts: [] },
        { name: '药老', kind: 'person', aliases: [], facts: [{ text: 'x', quote: '轻声叫了一声' }] },
        { name: '萧战', kind: 'person', aliases: [], facts: [] },
        { name: '某某', kind: 'person', aliases: ['少爷', '萧炎哥哥'], facts: [] },
    ], passage, ['药老', '萧战']);
    assert.deepEqual(v.entries.map(e => e.name), ['薰儿', '药老', '萧炎哥哥'], 'a known name stands with something from the passage behind it; a form of address is not promoted');
});

test('forms of address, offices and kinds do not snowball records together', () => {
    const recs = mergeRecords([
        { chunk: chunk(0), entries: [{ name: '萧炎', kind: 'person', aliases: ['少爷', '萧少爷'], facts: [{ text: 'a' }] }, { name: '林动', kind: 'person', aliases: ['少爷'], facts: [{ text: 'b' }] }] },
        { chunk: chunk(1), entries: [{ name: '云韵', kind: 'person', aliases: ['云岚宗宗主'], facts: [{ text: 'c' }] }, { name: '云山', kind: 'person', aliases: ['云岚宗宗主'], facts: [{ text: 'd' }] }] },
        { chunk: chunk(2), entries: [{ name: '萧家', kind: 'faction', aliases: ['萧少爷'], facts: [{ text: 'e' }] }] },
    ]);
    const names = recs.map(r => r.name).sort();
    assert.deepEqual(names, ['云山', '云韵', '林动', '萧家', '萧炎'].sort());
    assert.ok(!recs.find(r => r.name === '萧炎').aliases.includes('少爷'), 'a form of address is not an alias');
    const xiao = recs.find(r => r.name === '萧炎'); const fam = recs.find(r => r.name === '萧家');
    assert.equal(applyAliases(recs, [[xiao.id, fam.id]]).length, recs.length, 'a person and a family never become one record');
});

test('aliases by use, facts from across the book, and long keys left out', () => {
    const recs = mergeRecords([0, 1, 2, 3].map(i => ({ chunk: chunk(i), entries: [{ name: '萧炎', kind: 'person', aliases: i ? ['岩枭'] : ['废物萧炎'], facts: [{ text: `f${i}` }] }] })));
    assert.deepEqual(recs[0].aliases, ['岩枭', '废物萧炎']);
    const facts = Array.from({ length: 100 }, (_, i) => ({ text: `f${i}`, ch: i }));
    const s = spread(facts, 12);
    assert.equal(s.length, 12); assert.equal(s[0].ch, 0); assert.equal(s.at(-1).ch, 99);
    assert.ok(s.some(f => f.ch > 30 && f.ch < 70), 'the middle of the book is there too');
    const keys = pickKeys([{ id: 0, name: '萧炎', aliases: ['炎帝', '那个从加玛帝国走出来的少年'], facts: [], chunks: 3 }]);
    assert.deepEqual(keys.get(0), ['萧炎', '炎帝']);
});

test('round 2: sects that are places and factions, offices, scattered quotes, headings that are not', () => {
    const recs = mergeRecords([
        { chunk: chunk(0), entries: [{ name: '云岚宗', kind: 'place', aliases: [], facts: [{ text: 'a' }] }, { name: '云岚宗宗主', kind: 'person', aliases: ['云韵'], facts: [{ text: 'b' }] }] },
        { chunk: chunk(1), entries: [{ name: '云岚宗', kind: 'faction', aliases: [], facts: [{ text: 'c' }] }, { name: '云岚宗宗主', kind: 'person', aliases: ['云山'], facts: [{ text: 'd' }] }] },
    ]);
    assert.equal(recs.filter(r => r.name === '云岚宗').length, 1, 'one record for the sect');
    assert.ok(recs.some(r => [r.name, ...r.aliases].includes('云韵')) && recs.some(r => [r.name, ...r.aliases].includes('云山')) && recs.filter(r => r.kind === 'person').length === 2, 'two people who held the same office stay two');
    const hay = '萧炎是乌坦城萧家的人，'.repeat(1) + '无关的话'.repeat(200) + '他是天才';
    assert.equal(verifyExtract([{ name: '萧炎', aliases: [], facts: [{ text: 'x', quote: '萧…是…的…人' }, { text: 'y', quote: '萧炎是乌坦城……他是天才' }] }], hay).kept, 0);
    const ch = splitChapters(['第一章 开始', '正文。', '第一部分：修炼等级', '尾声渐起', '第一回合：试探', '第二章 继续', '正文。'].join('\n'));
    assert.deepEqual(ch.map(c => c.title), ['第一章 开始', '第二章 继续']);
    const vol = splitChapters(['第一卷 初入江湖 第一章 楔子', '短。', '第二章 下山', '正文。'].join('\n'));
    assert.deepEqual(vol.map(c => c.title), ['第一卷 初入江湖 第一章 楔子', '第二章 下山'], 'a volume line that already has its chapter is not merged into the next');
});

test('round 3: a shortened quote whose first piece also occurs earlier; bracketed 【楔子】', () => {
    const hay = '萧炎来了。' + '无关的话'.repeat(200) + '萧炎咬着牙，一言不发地走下了石台。';
    assert.equal(verifyExtract([{ name: '萧炎', aliases: [], facts: [{ text: 'x', quote: '萧炎……走下了石台' }] }], hay).kept, 1);
    assert.deepEqual(splitChapters(['【楔子】', '正文。', '第一章 开始', '正文。'].join('\n')).map(c => c.title), ['【楔子】', '第一章 开始']);
});

test('numbered headings and a table of contents', () => {
    const body = '　　他们沿着河走了很久，谁也没有说话，只听见水声。\n'.repeat(20);
    const titles = (heads, pre = '') => splitChapters(pre + heads.map(h => `${h}\n\n${body}`).join('\n')).map(c => c.title);
    assert.deepEqual(titles(['一　间隔', '二　旧账', '三　码头']), ['一 间隔', '二 旧账', '三 码头']);
    assert.deepEqual(titles(['1. 雨夜', '2. 渡口', '3. 灯铺']), ['1. 雨夜', '2. 渡口', '3. 灯铺']);
    assert.deepEqual(titles(['（九）', '（十）', '（十一）']), ['#1'], 'a run that does not start at 1 is not trusted');
    assert.equal(titles(['一', '二', '三', '一', '二']).length, 5, 'numbers start over in the next volume');
    assert.deepEqual(titles(['第一章 雨夜', '第二章 渡口'], '目录\n第一章 雨夜\n第二章 渡口\n\n'), ['第一章 雨夜', '第二章 渡口']);
    assert.deepEqual(titles(['一　间隔', '二　旧账', '三　码头'], '目录\n一　间隔\n二　旧账\n三　码头\n\n'), ['一 间隔', '二 旧账', '三 码头']);
    // A numbered list inside prose is not a set of chapters.
    assert.equal(splitChapters(`${body}1. 米\n2. 盐\n3. 灯油\n`).length, 1);
});

test('found by importing a real book: short books, same names, rules with many parts', () => {
    const rec = (id, name, kind, chunks, n, aliases = []) => ({ id, name, kind, aliases, chunks, cids: Array.from({ length: chunks }, (_, i) => i), first: 0, last: 1, facts: Array.from({ length: n }, (_, i) => ({ text: `${name}${id || ""}${i}`, ch: i })) });
    // A short book keeps what one part alone tells about; a thing with a single fact is not worth an entry.
    const short = pickRecords([rec(0, '沈砚秋', 'person', 9, 9), rec(1, '听雨楼', 'place', 1, 4), rec(2, '灯影', 'term', 1, 1)], { chunks: 9 });
    assert.deepEqual(short.map(r => r.name), ['沈砚秋', '听雨楼']);
    // A long one has enough without them.
    const many = Array.from({ length: 30 }, (_, i) => rec(i, `人物${i}`, 'person', 5, 3)).concat(Array.from({ length: 20 }, (_, i) => rec(50 + i, `地方${i}`, 'place', 3, 3)), rec(99, '路边小店', 'place', 1, 4));
    assert.ok(!pickRecords(many, { chunks: 200 }).some(r => r.name === '路边小店'));
    // The same name noted as a thing and as a person is one record when the model says so; different names still are not.
    const cat = applyAliases([rec(0, '墨团', 'item', 3, 2), rec(1, '墨团', 'person', 3, 2), rec(2, '青芦渡', 'place', 2, 2)], [[0, 1, 2]]);
    assert.deepEqual(cat.map(r => [r.name, r.kind, r.facts.length]), [['墨团', 'person', 4], ['青芦渡', 'place', 2]]);
    // Left apart, both keep their name as a keyword: without one an entry would be dropped without a word.
    const keys = pickKeys([rec(0, '墨团', 'item', 3, 2), rec(1, '墨团', 'person', 3, 2)]);
    assert.deepEqual([keys.get(0), keys.get(1)], [['墨团'], ['墨团']]);
    // The always-on rules are written from every part of a rule (the third of 三不渡 was lost).
    const user = overviewPrompt([rec(0, '三不渡', 'rule', 2, 6)], { title: 'x' }).user;
    for (let i = 0; i < 6; i++) assert.ok(user.includes(`三不渡${i}`));
    // Called 陆师傅 more often than 陆怀舟: the entry still goes by the real name, not the nickname.
    const e = (name, aliases) => ({ name, kind: 'person', aliases, facts: [{ text: `${name}撑船` }] });
    const lu = mergeRecords([{ chunk: { id: 0, from: 0 }, entries: [e('陆师傅', ['陆瘸子'])] }, { chunk: { id: 1, from: 1 }, entries: [e('陆师傅', ['陆瘸子', '陆怀舟'])] }]);
    assert.deepEqual([lu.length, lu[0].name, lu[0].aliases.includes('陆师傅')], [1, '陆怀舟', true]);
    assert.equal(mergeRecords([{ chunk: { id: 0, from: 0 }, entries: [e('庞掌柜', [])] }])[0].name, '庞掌柜');
});

test('lines that may reveal an identity are pointed out to the model', () => {
    const passage = ['贺九点了一盏灯。', '“是我。”贺九说，“灰先生三个字，是我随手取的。”', '河水很静。', '小满就是不肯走。', '沈砚秋说天要亮了。'].join('\n');
    assert.deepEqual(revealLines(passage, ['贺九', '灰先生', '沈砚秋']), ['“是我。”贺九说，“灰先生三个字，是我随手取的。”']);
    assert.equal(revealLines(passage, []).length, 1, 'a line that plainly says it counts before any name is known');
    const long = `${'雨'.repeat(200)}贺九的本名叫贺青山${'雨'.repeat(200)}`;
    assert.ok(revealLines(long, ['贺九'])[0].includes('本名') && revealLines(long, ['贺九'])[0].length < 125);
    assert.match(extractPrompt(passage, { known: ['贺九'] }).user, /Check these lines[\s\S]*随手取的/);
    // The other name may be in the line before; everyday lines with the same words are left alone.
    assert.deepEqual(revealLines('裴照川不说话。\n“你有。你叫沈砚白，今年二十八岁。”\n她看着那三个字，一遍又一遍。\n“是我昨天夜里替她垫上的。”贺九说。\n“是我的错。”贺九说。', ['裴照川', '贺九']), ['裴照川不说话。 “你有。你叫沈砚白，今年二十八岁。”']);
    assert.ok(!extractPrompt('河水很静。', { known: ['贺九'] }).user.includes('Check these lines'));
});

const R = (id, name, kind, chunks, facts, aliases = []) => ({ id, name, kind, aliases, chunks, cids: Array.from({ length: chunks }, (_, i) => i), first: 0, last: 1, facts: facts.map((f, i) => (typeof f === 'string' ? { text: f, ch: i } : f)) });

test('review: lists, contents pages and odd numerals do not break the chapters', () => {
    const body = '　　他们沿着河走了很久，谁也没有说话，只听见水声。\n'.repeat(20);
    const titles = (text) => splitChapters(text).map(c => c.title);
    const ch = (h, more = '') => `${h}\n\n${body}${more}`;
    const four = ['一 雨夜', '二 渡口', '三 灯铺', '四 灭灯'];
    assert.deepEqual(titles(ch(four[0]) + ch(four[1], '1. 米\n2. 盐\n3. 灯油\n' + body) + ch(four[2]) + ch(four[3])), four, 'a list inside a chapter, in other numerals');
    assert.deepEqual(titles(ch('1. 雨夜') + ch('2. 渡口', '1. 米\n2. 盐\n3. 灯油\n' + body) + ch('3. 灯铺') + ch('4. 灭灯')), ['1. 雨夜', '2. 渡口', '3. 灯铺', '4. 灭灯'], 'and in the same numerals');
    assert.deepEqual(titles('目录\n1. 雨夜\n2. 渡口\n3. 灯铺\n\n' + ch('1') + ch('2') + ch('3')), ['1', '2', '3'], 'the contents have titles, the chapters only numbers');
    const vol = ['第一卷 青芦渡\n\n第一章 雨夜', '第二卷 临州城\n\n第二章 渡口'];
    assert.deepEqual(titles('目录\n第一卷 青芦渡\n第一章 雨夜\n第二卷 临州城\n第二章 渡口\n\n' + vol.map(v => ch(v)).join('')), ['第一卷 青芦渡 · 第一章 雨夜', '第二卷 临州城 · 第二章 渡口']);
    assert.deepEqual(titles('目录\n第一章 雨夜\n第二章 渡口\n第三章 灯铺\n\n' + ch('正文 第一章 雨夜') + ch('正文 第二章 渡口') + ch('正文 第三章 灯铺')), ['正文 第一章 雨夜', '正文 第二章 渡口', '正文 第三章 灯铺']);
    const cn = (n) => { const d = '零一二三四五六七八九'; let s = ''; const u = [[1000, '千'], [100, '百'], [10, '十']]; let zero = false; for (const [v, w] of u) { const q = Math.floor(n / v) % 10; if (q) { s += (zero ? '零' : '') + d[q] + w; zero = false; } else if (s) zero = true; } if (n % 10) s += (zero ? '零' : '') + d[n % 10]; return s; };
    assert.equal(splitChapters(Array.from({ length: 1030 }, (_, i) => ch(`${cn(i + 1)} 章名`)).join('')).length, 1030, 'past chapter one thousand and ten');
    assert.deepEqual(titles(ch('一 雨夜') + ch('二 渡口', '陆 怀舟\n') + ch('三 灯铺')), ['一 雨夜', '二 渡口', '三 灯铺']);
});

test('review: a fact belongs to the chapter its quote is in', () => {
    const a = '第十三章 沉灯\n柳三娘盯着账簿，自己的名字一个字也认不出来。\n'; const b = '第十四章 提灯人\n名字像雪一样飞了回来，柳三娘笑了。\n';
    const v = verifyExtract([{ name: '柳三娘', kind: 'person', aliases: [], facts: [{ text: '想起了名字', quote: '名字像雪一样飞了回来' }, { text: '忘了名字', quote: '一个字也认不出来' }] }], a + b, [], [{ ch: 12, at: 0 }, { ch: 13, at: a.length }]);
    assert.deepEqual(v.entries[0].facts.map(f => f.ch), [13, 12]);
    const rec = mergeRecords([{ chunk: { id: 8, from: 12, to: 13 }, entries: v.entries }])[0];
    assert.deepEqual(rec.facts.map(f => f.text), ['忘了名字', '想起了名字'], 'in book order');
});

test('review: names that look common, and common words that look like names', () => {
    for (const n of ['Beijing', 'Ling', 'Sterling', 'Li', 'Ed']) assert.ok(!commonKey(n), n);
    for (const n of ['running', 'li', 'He', 'So', 'No', 'xx', 'Running']) assert.ok(commonKey(n), n);
    const one = (name, aliases = []) => mergeRecords([{ chunk: chunk(0), entries: [{ name, kind: 'person', aliases, facts: [{ text: 'x' }] }] }]);
    assert.equal(one('Li').length, 1);
    for (const n of ['三小姐', '二长老', '左护法', '灰衣人', '黑袍人', '中年男子', '蒙面人', '西街']) assert.equal(one(n).length, 0, n);
    const two = mergeRecords([{ chunk: chunk(0), entries: [{ name: '林清', kind: 'person', aliases: ['三小姐', '黑风寨寨主'], facts: [{ text: 'a' }] }] }, { chunk: chunk(400), entries: [{ name: '周瑶', kind: 'person', aliases: ['三小姐', '黑风寨寨主'], facts: [{ text: 'b' }] }] }]);
    assert.equal(two.length, 2, 'two people of two clans stay two');
});

test('review: the entry goes by the real name', () => {
    const name = (main, ...aliases) => mergeRecords([{ chunk: chunk(0), entries: [{ name: main, kind: 'person', aliases, facts: [{ text: 'x' }] }] }])[0].name;
    assert.equal(name('陆瘸子', '陆怀舟', '陆师傅'), '陆怀舟');
    assert.equal(name('阿砚姑娘', '沈砚秋', '阿砚'), '沈砚秋');
    assert.equal(name('砚秋姑娘', '沈砚秋'), '沈砚秋');
    assert.equal(name('灰先生', '贺九'), '贺九');
    assert.equal(name('陆小姐', '陆惠子'), '陆惠子');
    assert.equal(name('云岚宗主', '云韵'), '云韵');
    assert.equal(name('庞掌柜', '芦花栈的人'), '庞掌柜');
});

test('review: what merges, and as what', () => {
    const recs = mergeRecords([0, 1, 2, 3].map(i => ({ chunk: chunk(i), entries: [{ name: '照骨灯', kind: i === 2 ? 'person' : 'item', aliases: [], facts: [{ text: `f${i}` }] }] })));
    assert.deepEqual(recs.map(r => [r.name, r.kind, r.facts.length]), [['照骨灯', 'item', 4]], 'one slip does not make a lamp a person');
    const city = applyAliases([R(0, '临州城', 'place', 10, ['a']), R(1, '临州城', 'person', 1, ['b'])], [[0, 1]]);
    assert.deepEqual(city.map(r => r.kind), ['place']);
    const cat = applyAliases([R(0, '墨团', 'item', 4, ['a']), R(1, '墨团', 'person', 3, ['b']), R(2, '黑猫墨团', 'item', 1, ['c'])], [[0, 1, 2]]);
    assert.deepEqual(cat.map(r => [r.kind, r.facts.length]), [['person', 3]]);
    // A disguise worn for a few chapters of a long book is still shown to the model.
    const many = Array.from({ length: 300 }, (_, i) => R(i, `人物${i}号`, 'person', 300 - i, ['路过']));
    many[280] = R(280, '岩枭', 'person', 2, ['炼药师大会的黑马', '岩枭就是人物0号']);
    const shown = aliasCandidates(many);
    assert.equal(shown.length, 201); assert.ok(shown.some(r => r.name === '岩枭'));
    assert.match(aliasPrompt(shown).user, /岩枭就是人物0号/);
});

test('review: what gets an entry in a short book', () => {
    const recs = [R(0, '贺九', 'person', 9, ['a', 'b']), R(1, '巡河司', 'faction', 4, ['管着灯籍', '灯籍房在东厢', '翻灯籍要司主点头']),
        R(2, '灯籍', 'term', 1, ['记着每盏名灯的册子']), R(3, '顾小山', 'person', 1, ['一个孩子', '被照出名字']), R(4, '灯影', 'term', 1, ['水里的影子'])];
    const got = pickRecords(recs, { chunks: 9 });
    assert.deepEqual(got.map(r => r.name), ['贺九', '巡河司', '灯籍'], 'a word others keep using stays, a walk-on does not');
    assert.deepEqual(got.map(r => r.main), [true, true, false]);
    assert.equal(pickRecords(recs, { chunks: 5 }).length, 5, 'in a short story everything may matter');
});

test('review: keywords someone would type', () => {
    const k = pickKeys([
        R(0, '沈砚秋', 'person', 9, ['渡口的人后来都叫她提灯人。', '她叫他师父，跟着学了很久'], ['阿砚', '阿砚姑娘']),
        R(1, '《沉河杂记》', 'item', 3, ['一本书']), R(2, '萧炎', 'person', 3, ['x'], ['炎帝']), R(3, '炎帝', 'person', 2, ['y']),
        R(4, '从加玛帝国走出来的少年', 'person', 2, ['z']),
    ]);
    assert.deepEqual(k.get(0), ['沈砚秋', '阿砚', '提灯人']);
    assert.deepEqual(k.get(1), ['沉河杂记']);
    assert.deepEqual([k.get(2), k.get(3)], [['萧炎'], ['炎帝']], 'a name belongs to the entry it names');
    assert.equal(k.get(4).length, 1, 'never an entry without a keyword');
    const twice = checkWorld([{ type: 'item', comment: '墨团', keys: ['墨团'], content: '墨团。' }, { type: 'person', comment: '墨团', keys: ['墨团'], content: '墨团。' }]);
    assert.ok(twice.some(p => p.key === 'lore.shared'), 'two entries with one title and one keyword are pointed out');
});

test('review: facts from all over a long book, not one chapter or one wording', () => {
    const facts = Array.from({ length: 1500 }, (_, i) => ({ text: i < 40 ? `萧炎是一名少年，住在萧家第${i}间屋子里` : `第${i}件事：${String.fromCharCode(0x4e00 + i * 7)}${String.fromCharCode(0x5e00 + i * 5)}${String.fromCharCode(0x6e00 + i * 3)}`, ch: Math.floor(i / 10) }));
    facts[700] = { text: '岩枭的真实身份是萧炎', ch: 70 };
    const s = spread(facts, 22);
    assert.equal(s.length, 22);
    assert.ok(s.filter(f => f.text.includes('住在萧家')).length <= 2, 'the same thing in other words is said once or twice');
    assert.ok(s.some(f => f.ch === 70 && f.text.includes('真实身份')));
    const per = new Map(); for (const f of s) per.set(f.ch, (per.get(f.ch) ?? 0) + 1);
    assert.ok(Math.max(...per.values()) <= 3);
});

test('review: the always-on part hears about laws noted elsewhere; places bring in their people, one step', () => {
    const recs = [R(0, '沉灯河', 'place', 5, ['灯灭了，人就忘了自己叫什么，旁人也会忘了他']), R(1, '名灯', 'item', 4, ['写着名字的灯']), R(2, '灯籍', 'term', 3, ['一本册子'])].map(r => ({ ...r, main: true }));
    assert.match(overviewPrompt(recs).user, /LAWS OF THIS WORLD:\n- 沉灯河: 灯灭了/);
    const written = new Map(recs.map(r => [r.id, `${r.name}。`]));
    const lore = bookLore({ title: 'x', overview: 'y', rules: [{ title: '过河的册子', content: '灯籍是一本册子。' }], recs, written, keys: pickKeys(recs) });
    assert.deepEqual(lore.map(e => e.comment), ['x', '过河的册子', '沉灯河', '名灯'], 'no second entry for a term that only repeats an always-on rule');
    const more = bookLore({ title: 'x', overview: 'y', rules: [{ title: '灯籍', content: '过河的人都要登记。' }], recs, written: new Map(recs.map(r => [r.id, `${r.name}由钱老头保管，锁在西厢矮屋的柜子里，查看要有手令。`])), keys: pickKeys(recs) });
    assert.equal(more.filter(e => e.comment === '灯籍').length, 2, 'a term that says more keeps its entry');
    const es = Object.values(worldBook(lore, {}).entries);
    assert.deepEqual([es[2].preventRecursion, es[2].excludeRecursion], [undefined, true]);
    assert.deepEqual([es[3].preventRecursion, es[3].excludeRecursion], [true, undefined]);
    const many = Array.from({ length: 140 }, (_, i) => R(i, `某物${i}号`, 'item', 3, ['x']));
    const orders = bookLore({ title: 'x', overview: 'y', recs: many, written: new Map(many.map(r => [r.id, 'c'])), keys: pickKeys(many) }).slice(1).map(e => e.order);
    assert.equal(new Set(orders).size, 140); assert.ok(Math.max(...orders) < 150);
});

test('review 2: headings of more kinds of books', () => {
    const body = '　　他们沿着河走了很久，谁也没有说话，只听见水声。\n'.repeat(20);
    const en = 'They walked along the river for a long time and nobody spoke a word to the others.\n'.repeat(10);
    const titles = (text) => splitChapters(text).map(c => c.title);
    const cn = (...hs) => titles(hs.map(h => `${h}\n\n${body}`).join('')); const eng = (...hs) => titles(hs.map(h => `${h}\n\n${en}\n`).join(''));
    for (const hs of [['楔子', '一 雨夜', '二 渡口', '三 灯铺', '四 照骨', '尾声'], ['序章', '1. 雨夜', '2. 渡口', '3. 灯铺', '4. 照骨', '后记'],
        ['第一百九十八章 渡口', '第一百九十九章 灯铺', '第兩百章 沉燈', '第兩百零一章 照骨', '第三百章 終章'], ['第1話 雨の夜', '第2話 渡し場', '第3話 灯り']]) assert.deepEqual(cn(...hs), hs);
    assert.deepEqual(cn('第一卷 青芦渡\n1. 雨夜', '2. 渡口', '第二卷 临州城\n3. 听雨楼'), ['第一卷 青芦渡 · 1. 雨夜', '2. 渡口', '第二卷 临州城 · 3. 听雨楼']);
    for (const hs of [['Prologue', 'Chapter One', 'Chapter Two', 'Chapter Twenty-One', 'Epilogue'], ['I. The River', 'II. The Ferry', 'III. The Lamp'], ['CHAPTER I', 'CHAPTER II', 'CHAPTER III']]) assert.deepEqual(eng(...hs), hs);
    assert.deepEqual(titles(`Chapter 1\n\n${en}\nChapter 2\n\n${en}Chapter I had copied the day before was full of wormholes and blurred\nink and nobody could read it.\n${en}Part I of the treaty was lost\nin the river.\n${en}`), ['Chapter 1', 'Chapter 2'], 'wrapped prose');
    const c3 = `Chapter 1: Rain\n\n${en}\nChapter 2: Ferry\n\n${en}\nChapter 3: Lamp\n\n${en}`; const t3 = ['Chapter 1: Rain', 'Chapter 2: Ferry', 'Chapter 3: Lamp'];
    assert.deepEqual(titles(`Contents\nChapter I\nChapter II\nChapter III\n\n${c3}`), t3);
    assert.deepEqual(titles(`Contents\nChapter 1\nChapter 2\nChapter 3\nAuthor note: Updates every evening at eight, thank you all for reading this story!\n\n${c3}`), t3);
    assert.deepEqual(titles(`Contents\nPart 1\nPart 2\nPart 3\n\n${c3.replaceAll('Chapter', 'Part')}`), t3.map(t => t.replace('Chapter', 'Part')));
    const six = ['第一章 雨夜', '第二章 渡口', '第三章 灯铺', '第四章 白骨滩', '第五章 听雨楼', '第六章 照骨灯'];
    assert.deepEqual(titles(`目录\n${six.slice(0, 3).join('    ')}\n${six.slice(3).join('  ')}\n本书简介：一个关于灯和名字的故事，每晚八点更新，谢谢大家一直以来的支持，祝各位读得开心，也欢迎留言。\n\n${six.map(h => `${h}\n\n${body}`).join('')}`), six);
});

test('review 2: keywords are not taken from people spoken to, nor from another entry', () => {
    const a = pickKeys([R(0, '萧炎', 'person', 10, ['萧炎亲昵地叫她薰儿', '众人叫他滚出去。', '大家都叫他快跑，不要回头']), R(1, '萧薰儿', 'person', 8, ['x'], ['薰儿'])]);
    assert.deepEqual([a.get(0), a.get(1)].map(k => k.includes('薰儿')), [false, true]); assert.deepEqual(a.get(0), ['萧炎']);
    const b = pickKeys([R(0, '名灯', 'item', 4, ['x']), R(1, '照骨灯', 'item', 4, ['y'], ['照名灯']), R(2, '贺记灯铺', 'place', 3, ['z'], ['贺记', '灯铺'])]);
    assert.deepEqual(b.get(1), ['照骨灯']); assert.ok(!b.get(2).includes('灯铺'));
});

test('review 2: Korean and Japanese names, and real names against epithets', () => {
    for (const n of ['김철', '서울', '루나', 'ナナ', 'ルナ', 'VI', 'Éa']) assert.ok(!commonKey(n), n);
    const recs = mergeRecords([{ chunk: chunk(0), entries: [['김독자', ['독자']], ['서울', []], ['ルナ', []]].map(([name, aliases]) => ({ name, kind: 'person', aliases, facts: [{ text: 'x' }] })) }]);
    assert.deepEqual(recs.map(r => r.name).sort(), ['ルナ', '김독자', '서울'].sort()); assert.deepEqual(recs.find(r => r.name === '김독자').aliases, ['독자']);
    const name = (main, ...aliases) => mergeRecords([{ chunk: chunk(0), entries: [{ name: main, kind: 'person', aliases, facts: [{ text: 'x' }] }] }])[0].name;
    for (const [n, x] of [['庞掌柜', '白面书生'], ['庞掌柜', '云游道人'], ['王麻子', '花和尚'], ['巡河司司主', '冷面判官']]) assert.notEqual(name(n, x), x);
    for (const x of ['东方白', '上官飞', '独孤求败', '皇甫嵩']) assert.equal(name('灰先生', x), x);
});

test('review 2: merging across kinds, and the facts shown for it', () => {
    const cat = applyAliases([R(0, '墨团', 'person', 4, ['黑猫']), R(1, '黑猫墨团', 'item', 2, ['抓伤蒙面人'])], [[0, 1]]);
    assert.deepEqual(cat.map(r => [r.name, r.kind]), [['墨团', 'person']]);
    const beach = mergeRecords([0, 1, 2, 3].map(i => ({ chunk: chunk(i), entries: [{ name: '白骨滩', kind: i === 2 ? 'term' : 'place', aliases: [], facts: [{ text: `f${i}` }] }] })));
    assert.deepEqual(beach.map(r => [r.kind, r.facts.length]), [['place', 4]]);
    const many = Array.from({ length: 250 }, (_, i) => R(i, `人物${i}号`, 'person', 300 - i, ['路过'], i ? [] : ['别名甲']));
    many.push(R(999, '黑袍客', 'person', 1, ['黑袍客的真实身份其实就是人物150号']), R(1000, '药岩', 'person', 1, ['药岩就是别名甲']));
    const shown = aliasCandidates(many).map(r => r.name); assert.ok(shown.includes('黑袍客') && shown.includes('药岩'));
});

test('review 2: a short quote that occurs twice, laws late in a record, who is found where', () => {
    const a = '第一章 雨夜\n沈砚秋看着河面，低声说了一句什么。\n'; const b = `${'水声很远。'.repeat(20)}\n第二章 渡口\n沈砚秋看着河面，忽然想起了哥哥的名字。\n`;
    const v = verifyExtract([{ name: '沈砚秋', kind: 'person', aliases: [], facts: [{ text: '想起了哥哥的名字', quote: '沈砚秋看着河面' }] }], a + b, [], [{ ch: 0, at: 0 }, { ch: 1, at: a.length }]);
    assert.equal(v.entries[0].facts[0].ch, 1);
    const inn = R(0, '芦花栈', 'place', 3, ['雨停了，沈砚秋就回房睡了', '汤凉了，小福就会端去热', '饭好了，就端上来', '客来了，便迎上去', '灯暗了，就添油', '客人若在店内灭了灯，店里所有人都会忘掉他的名字']);
    assert.match(overviewPrompt([inn]).user, /LAWS OF THIS WORLD:[\s\S]*所有人都会忘掉他的名字/);
    const place = R(0, '听雨楼', 'place', 3, ['三层木楼']); const all = [place, R(1, '许老头', 'person', 1, ['听雨楼的老掌柜']), R(2, '陆怀舟', 'person', 5, ['摆渡人'])];
    const { user } = entriesPrompt([place], { all }); assert.match(user, /found here: 许老头/); assert.ok(!user.includes('陆怀舟'));
    assert.deepEqual(revealLines('"I\'m tired," Harry said.', ['Harry']), []);
});

test('review 3: English books: prose is no heading, a term is not lost for sharing letters with a rule', () => {
    const en = 'They walked along the river for a long time and nobody spoke a word to the others.\n\n'.repeat(10);
    const titles = (text) => splitChapters(text).map(c => c.title);
    assert.deepEqual(titles(`Chapter 1: What Now?\n\n${en}Book 1 was burned in the great fire of Linzhou.\n\n${en}Part 2 had never been translated into the common tongue.\n\n${en}Chapter 2\n\n${en}Part I Harry had read the night before made no sense at all.\n\n${en}Volume 3 sat unopened on the master's oak desk.\n\n${en}Chapter 3 The Lamp\n\n${en}`), ['Chapter 1: What Now?', 'Chapter 2', 'Chapter 3 The Lamp']);
    const rules = [{ title: 'Lanterns and Names', content: 'Anyone who crosses the river at night must light a lantern with their own name written on it. When the lantern goes out, the person forgets their name and everyone else forgets them too.' }, { title: 'Three Refusals', content: 'The ferryman takes nobody without a lantern, no mourners, and never two people of the same name on one boat.' }];
    const texts = { 'Silver Florin': 'The silver florin is the common coin of the river towns. Ten copper bits make one florin, and a night at the inn costs three.', 'Night Watch': 'The night watch rings the curfew bell from the north tower and arrests anyone found in the streets after the third stroke.', 'Lost Name': 'When the lantern goes out, the person forgets their name and everyone else forgets them too. Anyone who crosses the river at night must light a lantern.' };
    const recs = Object.keys(texts).map((n, i) => R(i, n, 'term', 3, ['x']));
    assert.deepEqual(bookLore({ title: 'x', overview: 'y', rules, recs, written: new Map(recs.map(r => [r.id, texts[r.name]])), keys: pickKeys(recs) }).slice(3).map(e => e.comment), ['Silver Florin', 'Night Watch']);
});

test('review 3: contents with volumes over numbered chapters, 第一节课, orders, who leads a place', () => {
    const body = '　　他们沿着河走了很久，谁也没有说话，只听见水声。\n'.repeat(20);
    const titles = (text) => splitChapters(text).map(c => c.title);
    const names = ['雨夜来客', '三不渡', '贺记灯铺', '灭灯的人', '渡河的人', '铁面司主', '听雨楼里', '灰先生的信', '白骨滩上', '小满的手势'].map((n, i) => `${i + 1}. ${n}`);
    const vols = [['第一卷 青芦渡', names.slice(0, 5)], ['第二卷 临州城', names.slice(5)]];
    const got = titles(`目录\n${vols.map(([v, n]) => `${v}\n${n.join('\n')}`).join('\n')}\n\n${vols.map(([v, n]) => `${v}\n\n${n.map(h => `${h}\n\n${body}`).join('')}`).join('')}`);
    assert.equal(got.length, 10); assert.equal(got[0], '第一卷 青芦渡 · 1. 雨夜来客'); assert.equal(got[5], '第二卷 临州城 · 6. 铁面司主');
    assert.deepEqual(titles(`第一章来客\n${body}第一节课下课的时候外面还在下大雨\n${body}第一部手机是他上个月才攒钱买的\n${body}第一回来渡口的人都会被河面上的雾吓住\n${body}第二章点灯\n${body}`), ['第一章来客', '第二章点灯']);
    const k = pickKeys([R(0, '沈砚秋', 'person', 9, ['渡口的人后来都叫她提灯人。', '女人叫他闭嘴。', '老人叫他坐下，先喝口热茶。', '黑衣人叫他跪下。', '众人叫他小心，河上有雾。', '大家叫她放心。'], ['阿砚']), R(1, '旧箱子', 'item', 2, ['y'], ['阿砚的旧物'])]);
    assert.deepEqual([k.get(0), k.get(1)], [['沈砚秋', '阿砚', '提灯人'], ['旧箱子']]);
    const city = R(0, '临州城', 'place', 5, ['a']); const boss = R(1, '沈砚白', 'person', 8, ['临州城里查不到他的名字', '临州城巡河司的司主', ...Array.from({ length: 10 }, (_, i) => `别的事${i}`)], ['裴照川']);
    const { user } = entriesPrompt([city], { all: [city, ...Array.from({ length: 6 }, (_, i) => R(i + 2, `路人${i}号`, 'person', 2, ['曾经路过临州城一次'])), boss] });
    assert.match(user, /found here: 沈砚白\/裴照川 \(临州城巡河司的司主\)/);
    const inn = R(0, 'The Inn', 'place', 5, ['a'], ['Inn']);
    assert.match(entriesPrompt([inn], { all: [inn, R(1, 'Arthur', 'person', 3, ['He slept in the inn by the river.', 'He had an inner strength.'])] }).user, /Arthur \(He slept/);
});

test('a saying gets no entry: nobody types it', () => {
    const recs = [R(0, '握拳是心，张开是亮', 'term', 3, ['灯铺的手势']), R(1, '名灯', 'item', 3, ['x'])];
    assert.deepEqual(pickRecords(recs, { chunks: 9 }).map(r => r.name), ['名灯']);
});

test('evidence: a fact knows where its quote is in the text, and the passage is cut at sentences', () => {
    const text = '前面还有一句话。\n　　沈砚秋提着「照骨灯」，走进了雾里。后面的人没有跟上来。';
    const v = verifyExtract([{ name: '沈砚秋', kind: 'person', aliases: [], facts: [{ text: '沈砚秋有照骨灯', quote: '沈砚秋提着照骨灯' }, { text: '缩短的', quote: '沈砚秋提着…走进了雾里' }] }], text);
    const [a, b] = v.entries[0].facts.map(f => text.slice(...f.at));
    assert.equal(a, '沈砚秋提着「照骨灯'); assert.equal(b, '沈砚秋提着「照骨灯」，走进了雾里');
    const x = excerpt(text, v.entries[0].facts[0].at);
    assert.equal(x.before + x.hit + x.after, '前面还有一句话。\n沈砚秋提着「照骨灯」，走进了雾里。后面的人没有跟上来。');
    const said = `${'长'.repeat(60)}。”“是我。”贺九说。“信是你写的？”${'长'.repeat(60)}`; const y = excerpt(said, [said.indexOf('贺九'), said.indexOf('贺九') + 3]);
    assert.equal(y.before + y.hit + y.after, '“是我。”贺九说。“信是你写的？”', 'a closing quote mark stays with its sentence');
    // Characters that change length when compared: ﬁ is two letters, ｶﾞ is one.
    const odd = 'The ﬁre ate ｶﾞ ｶﾞ and the Old Mill burned down.';
    const w = verifyExtract([{ name: 'Old Mill', kind: 'place', aliases: [], facts: [{ text: 'It burned.', quote: 'the old mill burned' }] }], odd);
    assert.equal(odd.slice(...w.entries[0].facts[0].at), 'the Old Mill burned');
});

const rec = (id, name, aliases, facts, more = {}) => ({ id, name, kind: 'person', aliases, facts: facts.map(([n, text, c = 0]) => ({ n, text, c, ch: c })), chunks: new Set(facts.map(f => f[2] ?? 0)).size, cids: [...new Set(facts.map(f => f[2] ?? 0))], first: 0, last: 9, ...more });

test('who is who: joins that the names do not explain are listed, with the note that says so', () => {
    const recs = [
        rec(0, '沈砚白', ['裴照川', '裴司主', '砚白'], [['沈砚白', '六年前离家', 0], ['裴照川', '巡河司司主', 1], ['沈砚白', '就是司主裴照川', 2]]),
        rec(1, '陆怀舟', ['陆师傅', '陆瘸子', '怀舟'], [['陆怀舟', '摆渡人', 0]]),
        rec(2, '沈砚秋', ['沈砚冬'], [['沈砚秋', '抄书人', 0], ['沈砚冬', '铁匠', 1]]),
    ];
    const q = joinedNames(recs);
    assert.deepEqual(q.map(x => [x.name, x.names, x.told]), [['沈砚白', ['裴照川', '裴司主'], true], ['沈砚秋', ['沈砚冬'], false]]);
    assert.equal(q[0].facts[0].text, '就是司主裴照川');
    assert.equal(q[0].noted, 1);
    assert.deepEqual(q[1].facts.map(f => f.text), ['抄书人', '铁匠']);
});

test('who is who: people who may be one, but not somebody merely mentioned', () => {
    const recs = [
        rec(0, '沈砚秋', [], [['沈砚秋', '抄书人', 0], ['沈砚秋', '来找哥哥', 1]]),
        rec(1, '贺九', [], [['贺九', '就是写信约沈砚秋去白骨滩的人', 1]]),
        rec(2, '灰先生', [], [['灰先生', '真实身份是灯匠贺九', 2]]),
        rec(3, '沈砚', [], [['沈砚', '守夜人', 3]]),
    ];
    assert.deepEqual(maybeSame(recs, new Set([0, 1])).map(q => [q.a.name, q.b.name]), [['贺九', '灰先生'], ['沈砚秋', '沈砚']]);
    assert.deepEqual(maybeSame(recs, new Set()), []);
    const en = [rec(0, 'Anna Karenina', [], [['Anna Karenina', 'A lady.']]), rec(1, 'Anna', [], [['Anna', 'She left.']]), rec(2, 'Alexei Karenin', [], [['Alexei Karenin', 'Her husband.']])];
    assert.deepEqual(maybeSame(en, new Set([0, 1, 2])).map(q => q.key), ['0+1']);
});

test('who is who: split takes the facts along, merge puts them back, the rest is left alone', () => {
    const one = rec(0, '沈砚', ['林晚'], [['沈砚', '守夜人', 0], ['林晚', '找哥哥', 1], ['沈砚', '点灯', 2]]); const two = rec(5, '盐帮', [], [['盐帮', '管盐场', 1]], { kind: 'faction' });
    const picked = pickRecords([one, two], { chunks: 3 });
    const s = splitNames([one, two], 0, ['林晚'], 6);
    const [a, b] = [0, 6].map(id => s.recs.find(r => r.id === id));
    assert.deepEqual([a.name, a.aliases, a.facts.length, a.chunks], ['沈砚', [], 2, 2]);
    assert.deepEqual([b.name, b.facts.map(f => f.text), b.chunks], ['林晚', ['找哥哥'], 1]);
    assert.equal(one.aliases.length, 1, 'the record given is not changed: undo needs it');
    const re = repick(s.recs, picked, s.changed, { chunks: 3 });
    assert.deepEqual(re.map(r => r.id).sort(), [0, 5, 6]);
    assert.equal(re.find(r => r.id === 5), picked.find(r => r.id === 5));
    const m = mergeTwo(s.recs, 6, 0);
    assert.deepEqual([m.changed, m.gone, m.recs.find(r => r.id === 0).facts.length], [[0], [6], 3]);
    assert.deepEqual(repick(m.recs, re, m.changed, { chunks: 3 }).map(r => r.id).sort(), [0, 5]);
    // A name with nothing noted under it only goes away; all names or none is no split.
    assert.deepEqual(repick(splitNames([rec(0, '甲乙', ['丙丁'], [['甲乙', '某事']])], 0, ['丙丁'], 1).recs, picked, [0, 1], { chunks: 3 }).map(r => r.name), ['甲乙']);
    assert.deepEqual(splitNames([one], 0, ['沈砚', '林晚'], 9).changed, []);
});

test('who is who: an open lorebook takes the rewritten entries and keeps the user\'s own', () => {
    const e = (src, content, rev = 0) => ({ src, content, rev });
    const mine = [{ content: 'overview, edited' }, e(1, 'edited by hand'), e(2, 'old'), e(3, 'merged away'), { content: 'my own' }]; // 4 was removed by the user
    const next = [{ content: 'overview' }, e(1, 'one'), e(2, 'new', 1), e(4, 'four'), e(7, 'split off', 1)];
    const changes = diffLore(mine, next, { same: true, rev: 0 });
    assert.deepEqual(applyDiff(mine, changes).map(x => x.content), ['overview, edited', 'edited by hand', 'new', 'my own', 'split off']);
    assert.deepEqual(changes.map(c => c.kind), ['change', 'remove', 'add']);
});

test('evidence: the note closest to the sentence under the cursor', () => {
    const facts = [{ text: '左眉有一颗痣' }, { text: '六年前从青芦渡出发去临州城' }, { text: 'He keeps the ferry at Greymoor' }];
    const entry = '沈砚白左眉上有一颗痣。六年前他从青芦渡去了临州城。';
    assert.deepEqual(nearest(entry, 3, facts), [0]);
    assert.deepEqual(nearest(entry, 16, facts), [1]);
    assert.deepEqual(nearest('Lu runs the ferry near Greymoor.', 4, facts), [2]);
    assert.deepEqual(nearest('完全无关的话。', 2, facts), []);
    assert.deepEqual(closestFacts(entry, [{ facts }]), [facts[0], facts[1]]);
});

test('a reply without a list is an error, not a part of the book with nothing in it', () => {
    assert.deepEqual(readExtract('{"entries":[]}'), []);
    assert.throws(() => readExtract('{"note":"I found nothing useful"}'), /no usable/);
    assert.throws(() => readExtract('{"entries":["A","B"]}'), /no usable/);
    assert.equal(readExtract('[{"name":"A","kind":"person","facts":["x"]}, null, {"name":"B","kind":"place","facts":[]}]').length, 2);
    const cut = '{"entries":[{"name":"A","kind":"person","facts":[{"text":"t","quote":"q"}]},{"name":"B","kin';
    assert.throws(() => readExtract(cut), (e) => e.cut === true);
    assert.deepEqual(readExtract(cut, { last: true }).map(e => e.name), ['A']); assert.equal(readExtract(cut, { last: true }).cut, true);
    assert.equal(readExtract('{"entries":[{"name":"A","kind":"person"}]}', { last: true }).cut, undefined);
});

test('a chunk never ends in the middle of a character', () => {
    const text = '🙂'.repeat(4001); const chunks = makeChunks(text, [{ title: 'x', start: 0, end: text.length }], { size: 501 });
    assert.ok(chunks.length > 10);
    for (const c of chunks) assert.ok(text.slice(c.start, c.end).isWellFormed());
    assert.equal(chunks.map(c => text.slice(c.start, c.end)).join(''), text);
});

const seen = (id, ...entries) => ({ chunk: { id, from: id, to: id }, entries: entries.map(([name, aliases = [], kind = 'person']) => ({ name, kind, aliases, facts: [{ text: `${name} fact ${id}`, quote: 'q' }] })) });
test('forms of address join nobody, in traditional characters and in English too', () => {
    const recs = mergeRecords([seen(0, ['沈硯秋', ['師父', '長老']]), seen(1, ['裴照川', ['師父', '長老']]), seen(2, ['Anna Hale', ['the captain', 'Captain']]), seen(3, ['Tom Reed', ['The Captain', 'the old man']])]);
    assert.deepEqual(recs.map(r => r.name).sort(), ['Anna Hale', 'Tom Reed', '沈硯秋', '裴照川'].sort());
    assert.ok(recs.every(r => !r.aliases.length));
    // The real name is preferred to a form of address in either script.
    assert.equal(mergeRecords([seen(0, ['陸師傅', ['陸懷舟']]), seen(1, ['陸師傅'])])[0].name, '陸懷舟');
});

test('somebody called by an everyday word is still somebody', () => {
    const recs = mergeRecords([seen(0, ['Death'], ['白'], ['sword', [], 'item'], ['He']), seen(1, ['Death'], ['白'], ['the captain'], ['Something'])]);
    assert.deepEqual(recs.map(r => [r.name, r.chunks]).sort(), [['Death', 2], ['白', 2]]);
    const keys = pickKeys(recs);
    assert.deepEqual(recs.map(r => keys.get(r.id)), recs.map(r => [r.name])); // the checks then say that the keyword is a poor one
});

test('a zero byte or padding in a UTF-8 book, and UTF-16 without its mark, are read right', () => {
    const zh = '　　第一章 灯\n　　一个人在一条街上点灯，他说这是一门老手艺。\n'.repeat(200); const en = '“It’s late,” she said. No one came.\n'.repeat(200);
    for (const text of [zh, en]) {
        const b = Buffer.from(text);
        assert.equal(decodeBook(new Uint8Array(Buffer.concat([b.subarray(0, 0), Buffer.from([0]), b]))), text);
        assert.equal(decodeBook(new Uint8Array(Buffer.concat([b, Buffer.alloc(b.length)]))), text);
        const le = Buffer.from(text, 'utf16le');
        assert.equal(decodeBook(new Uint8Array(le)), text); assert.equal(decodeBook(new Uint8Array(Buffer.from(le).swap16())), text);
    }
});

test('a main character known only by an everyday word keeps an entry, without joining others to it', () => {
    const e = (name, kind = 'person', aliases = []) => ({ name, kind, aliases, facts: [{ text: `${name} is here.`, ch: 0 }] });
    const merged = (...lists) => mergeRecords(lists.map((entries, i) => ({ chunk: { id: i, from: i, to: i }, entries })));
    for (const n of ['The Little Prince', 'Big Brother', 'Old Major', 'The Doctor', 'Duke', 'The Kid', 'the Boy', '王后', '爸爸', '小孩']) {
        const more = e(n); more.facts[0].text = `${n} left the house at night.`; const recs = merged([e(n)], [more]);
        assert.deepEqual(recs.map(r => [r.name, r.facts.length]), [[n, 2]], n); assert.deepEqual(pickKeys(recs).get(recs[0].id), [n], n);
    }
    assert.equal(merged([e('The Guard', 'faction')]).length, 1);
    assert.equal(merged([e('老者'), e('二长老'), e('she'), e('父親', 'person', ['沈青'])]).map(r => r.name).join(), '沈青');
    assert.equal(merged([e('Ann Lee', 'person', ['The Doctor'])], [e('Bo Reed', 'person', ['The Doctor'])]).length, 2);
});

test('groups of names without the object around them are read, anything else is asked for again', () => {
    assert.deepEqual(readAliases('[[3,17],[5,9]]', [3, 5, 9, 17]), [[3, 17], [5, 9]]);
    assert.deepEqual(readAliases('{"same":[]}', [3]), []); assert.deepEqual(readAliases('{"same":[[3,5]]}', [3, 5]), [[3, 5]]);
    assert.throws(() => readAliases('{"groups":"none"}', [3]));
});
