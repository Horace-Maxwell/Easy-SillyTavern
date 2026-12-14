import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeBook, splitChapters, makeChunks, estimate, extractPrompt, readExtract, verifyExtract, mergeRecords, aliasPrompt, readAliases, applyAliases, pickRecords, pickKeys, entriesPrompt, readEntries, overviewPrompt, readOverview, bookLore } from '../book.js';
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
    assert.ok(x.aliases.includes('炎帝')); assert.equal(x.chunks, 4); assert.equal(x.last, 2);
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
    assert.deepEqual(lore.map(e => e.type), ['overview', 'rule', 'person', 'place', 'custom', 'faction']);
    assert.ok(lore.filter(e => e.constant).length === 2);
    const problems = checkWorld(lore);
    assert.ok(!problems.some(p => p.level === 'error'), JSON.stringify(problems));
    const book = worldBook(lore, {}, { name: '斗破苍穹' });
    assert.equal(book.entries[2].matchWholeWords, false, 'Chinese keywords match inside words');
});
