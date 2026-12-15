import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeBook, splitChapters, makeChunks, estimate, extractPrompt, readExtract, verifyExtract, mergeRecords, aliasPrompt, readAliases, applyAliases, pickRecords, pickKeys, entriesPrompt, readEntries, overviewPrompt, readOverview, bookLore, spread, revealLines } from '../book.js';
import { checkWorld, worldBook } from '../world.js';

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
    assert.deepEqual(revealLines(passage, []), []);
    const long = `${'雨'.repeat(200)}贺九的本名叫贺青山${'雨'.repeat(200)}`;
    assert.ok(revealLines(long, ['贺九'])[0].includes('本名') && revealLines(long, ['贺九'])[0].length < 125);
    assert.match(extractPrompt(passage, { known: ['贺九'] }).user, /Check these lines[\s\S]*随手取的/);
    assert.ok(!extractPrompt('河水很静。', { known: ['贺九'] }).user.includes('Check these lines'));
});
