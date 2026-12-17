import test from 'node:test';
import assert from 'node:assert/strict';
import { coverage, diffLore, applyDiff, wordDiff, keyMatches, simulate, keySpans } from '../review.js';

const chapters = [
    { title: '目录', start: 0, end: 100 },
    { title: '第一章', start: 100, end: 2000 },
    { title: '第二章', start: 2000, end: 4000 },
    { title: '第三章', start: 4000, end: 6000 },
    { title: '第四章', start: 6000, end: 8000 },
];
const fact = (ch) => ({ text: '…', ch });

test('coverage: chapters read, skipped and outside the range, gaps, and what has no entry', () => {
    const s = {
        chapters, from: 1, cutoff: 4,
        chunks: [{ id: 0, from: 0, to: 1 }, { id: 1, from: 2, to: 2 }, { id: 2, from: 3, to: 4 }],
        skipped: { 1: 'status 451 content filter' },
        recs: [{ id: 1, name: '沈砚秋' }, { id: 2, name: '灯河渡' }, { id: 3, name: '无名' }],
        written: { 1: '沈砚秋是…', 2: '灯河渡是…' },
        lore: [{ type: 'overview', content: '…' }, { type: 'person', src: 1, content: '沈砚秋是…' }],
        counts: { dropped: 4 },
    };
    const all = [
        { id: 1, chunks: 3, facts: [fact(1), fact(1), fact(3)] },
        { id: 2, chunks: 2, facts: [fact(1)] },
        { id: 3, chunks: 1, facts: [fact(1)] },
        { id: 7, chunks: 2, facts: [fact(3), fact(3)] },
        { id: 8, chunks: 1, facts: [fact(1)] },
    ];
    const c = coverage(s, all);
    assert.deepEqual(c.chapters.map(x => x.state), ['read', 'read', 'skipped', 'read', 'out']);
    assert.deepEqual(c.chapters.map(x => x.facts), [0, 5, 0, 3, 0]);
    assert.deepEqual(c.chapters.map(x => x.used), [0, 4, 0, 1, 0]);
    assert.deepEqual(c.gaps, [], 'the contents page is too short to count, chapter two was skipped');
    assert.deepEqual(c.skipped, [{ id: 1, why: 'status 451 content filter', from: 2, to: 2 }]);
    assert.deepEqual(c.left.map(r => r.id), [7, 8], 'the most mentioned first');
    assert.deepEqual(c.unwritten.map(r => r.id), [3]);
    assert.deepEqual(c.keyless.map(r => r.id), [2], 'written, but not in the lorebook');
    assert.equal(c.dropped, 4); assert.equal(c.read, 3);
    const noSkip = coverage({ ...s, skipped: {} }, all);
    assert.deepEqual(noSkip.gaps, [2], 'a long chapter that was read and gave nothing');
    assert.deepEqual(coverage({ ...s, skipped: {} }, null).gaps, [], 'a book read by 1.4: nothing is known per chapter');
});

const E = (comment, content, more = {}) => ({ type: 'person', comment, keys: [comment], content, constant: false, ...more });

test('reading again with names merged or split: matched by record, edits are not undone unasked', () => {
    const mine = [
        { type: 'overview', comment: '灯河渡', keys: [], content: '总览', constant: true, book: true },
        E('沈砚秋', '旧的', { src: 1, rev: 0 }),
        E('裴照川', '我改过的', { src: 2, rev: 0, mine: true }),
        E('贺九', '不变', { src: 3, rev: 0 }),
        E('陆掌柜', '会被合并掉', { src: 4, rev: 0 }),
        E('我自己加的', '……'),
    ];
    const next = [
        { type: 'overview', comment: '灯河渡', keys: [], content: '总览', constant: true, book: true },
        E('沈砚秋', '新的', { src: 1, rev: 1 }),
        E('裴照川', '重写的', { src: 2, rev: 1 }),
        E('贺九', '不变', { src: 3, rev: 0 }),
        E('林晚', '拆出来的', { src: 9, rev: 1 }),
    ];
    const changes = diffLore(mine, next, { same: true, rev: 0, alive: new Set([1, 2, 3, 9]) });
    assert.deepEqual(changes.map(c => [c.kind, (c.old ?? c.new).comment, c.on]), [
        ['change', '沈砚秋', true], ['change', '裴照川', false], ['remove', '陆掌柜', true], ['add', '林晚', true],
    ]);
    const lore = applyDiff(mine, changes);
    assert.deepEqual(lore.map(e => `${e.comment}:${e.content}`), ['灯河渡:总览', '沈砚秋:新的', '裴照川:我改过的', '贺九:不变', '我自己加的:……', '林晚:拆出来的']);
    assert.equal(mine[1].content, '旧的', 'the lorebook given is not changed');
});

test('a new reading of the same book: matched by title; the user\'s own entries stay', () => {
    const mine = [
        { type: 'overview', comment: '灯河渡', keys: [], content: '旧总览', constant: true },
        { type: 'rule', comment: '灯规', keys: [], content: '灯灭则忘名。', constant: true },
        E('沈砚秋', '同样的', { src: 1 }),
        E('裴照川', '旧的', { src: 2 }),
        E('贺九', '下次没读到', { src: 3 }),
        E('我自己加的', '……'),
    ];
    const next = [
        { type: 'overview', comment: '灯河渡', keys: [], content: '新总览', constant: true, book: true },
        E('沈 砚秋', '同样的', { src: 11 }),
        E('裴照川', '新的', { src: 12 }),
        E('林晚', '新找到的', { src: 13 }),
    ];
    const changes = diffLore(mine, next);
    assert.deepEqual(changes.map(c => [c.kind, (c.old ?? c.new).comment, Boolean(c.quiet)]), [
        ['change', '灯河渡', false], ['change', '沈砚秋', false], ['change', '裴照川', false], ['remove', '贺九', false], ['add', '林晚', false],
    ]);
    assert.ok(!changes.some(c => c.old?.comment === '灯规'), 'a rule from an older version without a mark is left alone');
    assert.ok(!changes.some(c => c.old?.comment === '我自己加的'));
    const same = diffLore([E('沈砚秋', '同样的', { src: 1 })], [E('沈砚秋', '同样的', { src: 11 })]);
    assert.equal(same[0].quiet, true, 'only the record id changed: applied without asking about it');
    changes.find(c => c.kind === 'remove').on = false;
    const lore = applyDiff(mine, changes);
    assert.deepEqual(lore.map(e => e.comment), ['灯河渡', '灯规', '沈 砚秋', '裴照川', '贺九', '我自己加的', '林晚']);
});

test('word diff: characters in Chinese, words in English', () => {
    const d = wordDiff('沈砚秋是灯铺的学徒。', '沈砚秋是灯铺的掌柜。');
    assert.deepEqual(d, [{ op: 'same', s: '沈砚秋是灯铺的' }, { op: 'del', s: '学徒' }, { op: 'ins', s: '掌柜' }, { op: 'same', s: '。' }]);
    const e = wordDiff('The keeper of the lamp shop.', 'The new keeper of the lamp shop.');
    assert.deepEqual(e.filter(p => p.op !== 'same'), [{ op: 'ins', s: 'new ' }]);
    assert.equal(wordDiff('a', 'a').length, 1);
});

test('keywords match the way SillyTavern matches them', () => {
    assert.ok(keyMatches('I met Ark today', 'ark'));
    assert.ok(keyMatches('the dark room', 'Ark'), 'SillyTavern matches inside words unless whole words is on');
    assert.ok(!keyMatches('the dark room', 'Ark', { wholeWords: true }));
    assert.ok(keyMatches('the Ark, at last', 'Ark', { wholeWords: true }));
    assert.ok(keyMatches('去灯河渡看看', '灯河渡', { wholeWords: true, cjk: true }), 'Chinese keywords never need whole words');
    assert.ok(!keyMatches('ark', 'Ark', { caseSensitive: true }));
    assert.ok(keyMatches('room 42', '/room \\d+/'), 'a keyword written as a regex');
    assert.ok(keyMatches('the grey moor', 'grey moor', { wholeWords: true }));
    assert.ok(!keyMatches('x', ''));
});

test('a message brings in entries, and with recursive scan they bring in more', () => {
    const lore = [
        { type: 'overview', comment: '总览', keys: [], content: '一个河边的世界。', constant: true },
        { type: 'place', comment: '灯河渡', keys: ['灯河渡'], content: '灯河渡的灯铺由沈砚秋看守。', noPull: true },
        { type: 'person', comment: '沈砚秋', keys: ['沈砚秋', '阿砚'], content: '沈砚秋认识贺九。', noChain: true },
        { type: 'person', comment: '贺九', keys: ['贺九'], content: '贺九是船夫。', noChain: true },
        { type: 'secret', comment: '真相', keys: ['沈砚秋'], content: '……' },
        { type: 'item', comment: '照骨灯', keys: ['照骨灯'], content: '一盏灯。', noChain: true },
    ];
    const flat = simulate(lore, '我想去灯河渡');
    assert.deepEqual(flat.always, [0]);
    assert.deepEqual(flat.hits, [{ i: 1, key: '灯河渡', by: null, step: 0 }]);
    assert.deepEqual(flat.held, [4], 'a secret waits for the eighth message');
    const deep = simulate(lore, '我想去灯河渡', { recursive: true });
    assert.deepEqual(deep.hits.map(h => [h.i, h.by]), [[1, null], [2, 1]], 'the place brings in its keeper; a person brings in nobody');
    assert.ok(deep.tokens > flat.tokens);
    assert.deepEqual(simulate(lore, '阿砚？').hits.map(h => h.key), ['阿砚']);
    assert.deepEqual(simulate(lore, '今天天气不错').hits, []);
    const pulled = simulate([{ type: 'place', comment: 'A', keys: ['a'], content: 'see b' }, { type: 'place', comment: 'B', keys: ['b'], content: '', noPull: true }], 'a', { recursive: true });
    assert.deepEqual(pulled.hits.map(h => h.i), [0], 'an entry marked noPull is never brought in by another');
    const chain = [0, 1, 2, 3].map(i => ({ type: 'place', comment: `P${i}`, keys: [`k${i}`], content: `k${i + 1}` }));
    assert.equal(simulate(chain, 'k0', { recursive: true, maxSteps: 2 }).hits.length, 3, 'the recursion step limit holds');
});

test('the keywords that matched are marked in the message', () => {
    assert.deepEqual(keySpans('我想去灯河渡找阿砚', ['灯河渡', '阿砚', '河渡']), [[3, 6], [7, 9]]);
    assert.deepEqual(keySpans('The Ark and the ark', ['ark']), [[4, 7], [16, 19]]);
});
