import test from 'node:test';
import assert from 'node:assert/strict';
import { castAt, proposed, lateNames, linesOf, pickLines, linesPrompt, readLines, linesAnswer, sceneBefore, castNotes, personPrompt, stagePrompt, secretPrompt, laterNotes, readCast, castLore, PERSON_KEYS, STAGE_KEYS } from '../cast.js';
import { checkCard, lateIn } from '../checks.js';
import { QUESTIONS } from '../chapters.js';
import { suggestPrompt, fillPrompt } from '../model.js';
import { briefPrompt, corePrompt, examplesPrompt } from '../card.js';

// 铁面 is 沈白 under a mask; the book says so in the third chapter only. 照骨灯 and 许先生 turn up there too.
const CH = ['第一章\n“没灯，不渡。”陆舟说，“这是规矩。”\n沈秋问：“你见过沈白吗？”\n陆舟垂着眼睛：“没有。”\n“那我等。”她说。\n他们都知道“三不渡”的意思，陆舟也知道。\n',
    '第二章\n铁面司主坐在堂上。沈秋低下头。\n“册上没有这个人。”铁面道。\n陆舟在河边补船。沈秋走过去。\n“腿是六年前断的。”他说。\n',
    '第三章\n铁面摘下面具，原来他就是沈白。\n许先生拿出照骨灯。\n“我一直记得你。”沈白说。\n'];
const text = CH.join(''); let at = 0; const chapters = CH.map((c, i) => { const s = at; at += c.length; return { title: `第${'一二三'[i]}章`, start: s, end: at }; });
const fact = (t, ch, n, q) => { const p = q ? text.indexOf(q) : -1; return { text: t, ch, n, ...(p >= 0 ? { at: [p, p + q.length] } : {}) }; };
const rec = (id, name, kind, aliases, facts) => ({ id, name, kind, aliases, facts, chunks: facts.length, first: facts[0].ch, last: facts.at(-1).ch });
const recs = [
    rec(0, '沈白', 'person', ['铁面'], [fact('沈白六年前过河后没有回来', 0, '沈白', '你见过沈白吗'), fact('铁面坐在堂上，管着灯籍', 1, '铁面', '铁面司主坐在堂上'), fact('铁面就是沈白', 2, '铁面', '原来他就是沈白'), fact('沈白一直记得妹妹', 2, '沈白', '我一直记得你')]),
    rec(1, '陆舟', 'person', ['陆师傅'], [fact('陆舟是摆渡人，没灯不渡', 0, '陆舟', '没灯，不渡'), fact('陆舟的腿是六年前断的', 1, '陆舟', '腿是六年前断的'), fact('陆舟见过照骨灯', 1, '陆舟')]),
    rec(2, '沈秋', 'person', [], [fact('沈秋来找哥哥沈白，求陆舟渡河', 0, '沈秋', '那我等')]),
    rec(3, '许先生', 'person', [], [fact('许先生有一盏照骨灯', 2, '许先生', '许先生拿出照骨灯')]),
    rec(4, '照骨灯', 'item', [], [fact('照骨灯能照出名字', 2, '照骨灯', '照骨灯')]),
    rec(5, '三不渡', 'rule', [], [fact('三不渡：没有灯的人不能过河', 0, '三不渡', '三不渡')]),
];
const known = (until) => (n) => text.slice(0, chapters[until].end).includes(n);
const title = (i) => chapters[i].title;

test('before the book gives an identity away, it is two people, each with their own notes', () => {
    const then = castAt(recs, 1, known(1));
    const bai = then.find(p => p.name === '沈白'); const mask = then.find(p => p.name === '铁面');
    assert.ok(bai && mask && bai.id === mask.id && bai.key !== mask.key);
    assert.deepEqual([bai.names, mask.names], [['沈白'], ['铁面']]);
    assert.deepEqual(bai.facts.map(f => f.ch), [0]); assert.deepEqual(mask.facts.map(f => f.text), ['铁面坐在堂上，管着灯籍']);
    assert.deepEqual(mask.apart, [{ names: ['沈白'], n: 1 }]); assert.equal(mask.later, 2);
    assert.ok(!then.some(p => p.name === '许先生'), 'nobody who has not turned up yet');
    const end = castAt(recs, 2, known(2));
    assert.deepEqual(end.find(p => p.id === 0).names.sort(), ['沈白', '铁面'].sort()); assert.equal(end.filter(p => p.id === 0).length, 1);
});

test('a hidden name goes even when no note was made under it, and a name nobody has used yet is not shown', () => {
    const r = [rec(0, '贺九', 'person', ['灰先生', '贺老九'], [fact('贺九开灯铺', 0, '贺九')]), rec(1, '甲', 'place', [], [fact('x', 2, '甲')])];
    assert.deepEqual(castAt(r, 0, n => n !== '贺老九')[0].names, ['贺九']);
    assert.deepEqual(castAt(r, 2, () => true)[0].names.sort(), ['灰先生', '贺九', '贺老九'].sort(), 'by the end of the book nothing is hidden');
});

test('names from later chapters are known, and notes and answers that use them are dropped', () => {
    const late = lateNames(recs, text, chapters[1].end, 1);
    assert.deepEqual(late.sort(), ['照骨灯', '许先生'].sort());
    assert.equal(lateIn('他藏着照骨灯', late), '照骨灯'); assert.equal(lateIn('他藏着一盏灯', late), null);
    assert.equal(lateIn('I hope so', ['Hope']), null); assert.equal(lateIn('Hope came in', ['Hope']), 'Hope'); assert.equal(lateIn('Hopeless', ['Hope']), null);
    const who = castAt(recs, 1, known(1)).find(p => p.name === '陆舟');
    const notes = castNotes({ who, recs, until: 1, late });
    assert.ok(!notes.own.some(f => /照骨灯/.test(f.text)) && notes.own.length === 2);
    assert.ok(notes.said.some(f => f.about === '沈秋')); assert.ok(notes.world.some(f => f.about === '三不渡'));
    const p = personPrompt({ who, notes, chapter: title(1), chapterTitle: title });
    const r = readCast(JSON.stringify({ answers: { 'character.looks': { text: '右腿瘸 [1]', from: ['2', 99] }, 'character.flaw': { text: '他怕许先生', from: [1] }, 'voice.habits': '先看灯再说话' } }), p, late);
    assert.equal(r.answers['character.looks'].text, '右腿瘸'); assert.deepEqual(r.answers['character.looks'].facts, [p.list[1]]);
    assert.deepEqual(r.leaked, [{ key: 'character.flaw', name: '许先生' }]); assert.deepEqual(r.answers['voice.habits'].facts, []);
    assert.throws(() => readCast('{"answers":{}}', p, late), /filled none/);
    assert.deepEqual(readCast('{"answers":{"backstory.secret":{"text":""}}}', { list: [], keys: ['backstory.secret'] }, [], { empty: true }).answers, {});
});

test('no prompt before the reveal carries anything of what comes later; the secret call alone may', () => {
    const people = castAt(recs, 1, known(1)); const late = lateNames(recs, text, chapters[1].end, 1);
    for (const who of people) for (const you of [null, ...people.filter(p => p.id !== who.id)]) {
        const notes = castNotes({ who, you, recs, until: 1, late }); const scene = sceneBefore(text, { names: who.names, chapters, until: 1 });
        for (const p of [personPrompt({ who, notes, chapter: title(1), chapterTitle: title }), stagePrompt({ who, you, notes, scene, person: '', chapter: title(1), chapterTitle: title })]) {
            assert.doesNotMatch(p.user + p.system, /就是沈白|照骨灯|许先生|一直记得|摘下面具/, `${who.name} / ${you?.name}`);
        }
    }
    const mask = people.find(p => p.name === '铁面'); const notes = castNotes({ who: mask, recs, until: 1, late });
    assert.doesNotMatch(personPrompt({ who: mask, notes, chapter: title(1), chapterTitle: title }).user, /on 沈白|Also called/);
    const p = secretPrompt({ who: mask, notes, later: laterNotes(recs[0], 1), chapter: title(1), chapterTitle: title });
    assert.match(p.user, /铁面就是沈白/); assert.equal(laterNotes(recs[0], 1).length, 2);
});

test('their own lines: told by the tag, joined across it, never a term in quotes or what somebody else says', () => {
    const people = castAt(recs, 1, known(1)); const who = people.find(p => p.name === '陆舟');
    const got = linesOf(text, { names: who.names, others: people.filter(p => p !== who).flatMap(p => p.names), chapters, until: 1 });
    const said = got.map(l => l.text);
    assert.ok(said.includes('没灯，不渡。这是规矩。'), said.join('|')); // one breath, with “陆舟说” in the middle
    assert.ok(!said.includes('三不渡') && !said.includes('你见过沈白吗？') && !said.includes('册上没有这个人。') && !said.includes('我一直记得你。'));
    assert.ok(got.find(l => l.text === '腿是六年前断的。').score < 3, 'a line by "he" is for the model to decide');
    for (const l of got) assert.ok(text.slice(...l.at).startsWith(l.text.slice(0, 2)));
    const one = linesOf('“这条河，”陆舟说，“我撑了十年。”\n', { names: ['陆舟'], chapters: [{ start: 0, end: 99 }], until: 0 });
    assert.deepEqual(one.map(l => l.text), ['这条河，我撑了十年。']);
    const en = linesOf('"You are late," Anna said. "The tide does not wait."\n"I know," said Tom.\nAnna turned away. "Get in the boat."\n', { names: ['Anna'], others: ['Tom'], chapters: [{ start: 0, end: 999 }], until: 0 });
    assert.deepEqual(en.map(l => [l.text, l.score]), [['You are late,', 3], ['The tide does not wait.', 3], ['Get in the boat.', 2]]);
    const p = linesPrompt({ name: '陆舟', names: who.names, lines: got, chapterTitle: title });
    assert.match(p.user, /^TASK: book_lines/); assert.match(p.user, /1\. \(第一章\) "没灯，不渡。这是规矩。"/);
    const picked = readLines('{"lines":[{"n":1,"when":"拒绝别人时："},{"n":1},{"n":77},2]}', got);
    assert.equal(picked.length, 2); assert.equal(linesAnswer(picked), '拒绝别人时：“没灯，不渡。这是规矩。”\n“那我等。”');
    assert.equal(pickLines(Array.from({ length: 300 }, (_, i) => ({ score: 1 + (i % 3), at: [i, i + 1] }))).length, 36);
});

test('the last passage before the story opens stays inside the chapter', () => {
    const s = sceneBefore(text, { names: ['陆舟'], chapters, until: 1 });
    assert.match(s.text, /陆舟在河边补船/); assert.doesNotMatch(s.text, /摘下面具/); assert.equal(s.ch, 1);
    assert.equal(sceneBefore(text, { names: ['许先生'], chapters, until: 1 }), null);
});

test('the questions asked are questions of the Story Bible, and the player can be a person of the book', () => {
    const all = new Set(QUESTIONS.map(q => q.key)); for (const k of [...PERSON_KEYS, ...STAGE_KEYS]) assert.ok(all.has(k), k);
    assert.equal(new Set([...PERSON_KEYS, ...STAGE_KEYS]).size, PERSON_KEYS.length + STAGE_KEYS.length);
    const people = castAt(recs, 1, known(1)); const who = people.find(p => p.name === '陆舟'); const you = people.find(p => p.name === '沈秋');
    assert.ok(proposed('hooks.three', [{}]) && proposed('character.looks', []) && !proposed('character.looks', [{}]));
    const notes = castNotes({ who, you, recs, until: 1 });
    assert.match(stagePrompt({ who, you, notes, chapter: 'x', chapterTitle: title }).user, /THE PLAYER plays 沈秋[\s\S]*NOTES ON 沈秋 \(THE PLAYER\)/);
    assert.match(stagePrompt({ who, notes, chapter: 'x', chapterTitle: title }).user, /somebody new/);
});

test('the card brings the book\'s own entries along: rules first, what the person has to do with, not themselves', () => {
    const lore = [{ type: 'overview', comment: '书', keys: [], content: '总览', constant: true }, { type: 'rule', comment: '渡河', keys: [], content: '没灯不能过河', constant: true },
        { type: 'person', comment: '陆舟', keys: ['陆舟'], content: '陆舟是摆渡人', src: 1 }, { type: 'person', comment: '沈秋', keys: ['沈秋'], content: '沈秋来找哥哥', src: 2 }, { type: 'person', comment: '许先生', keys: ['许先生'], content: '许先生卖书', src: 3 }];
    const who = castAt(recs, 2, known(2)).find(p => p.name === '陆舟');
    assert.deepEqual(castLore(lore, recs, { who }).map(e => e.comment), ['渡河', '沈秋']);
    assert.deepEqual(castLore(lore, recs, { who, you: { id: 2 } }).map(e => e.comment), ['渡河']);
    assert.equal(castLore(lore, recs, { who })[0].constant, true);
});

test('writing the card keeps to what the book has told by then', () => {
    const book = { title: '灯河渡', chapter: '第二章' }; const answers = { 'spark.idea': '摆渡人陆舟', 'voice.sample_lines': '“没灯，不渡。”' };
    for (const p of [briefPrompt({ answers, name: '陆舟', book }), corePrompt({ answers, name: '陆舟', brief: 'x', book }), suggestPrompt({ mode: 'notes', key: 'hooks.three', count: 3, answers, book }), fillPrompt({ chapter: 1, answers, book })]) assert.match(p.user, /comes from the book "灯河渡".*"第二章"/);
    assert.match(examplesPrompt({ answers, brief: 'x', book }).user, /own words from the book/);
    assert.doesNotMatch(examplesPrompt({ answers, brief: 'x' }).user + corePrompt({ answers, brief: 'x' }).user, /the book/);
    const p = checkCard({ fields: { description: '说话慢。他认识许先生。', first_mes: '你来了？', scenario: 'x', mes_example: '<START>\n{{char}}: x' }, lore: [{ comment: '灯', keys: ['照骨灯'], content: 'x' }], late: ['许先生', '照骨灯'] });
    assert.deepEqual(p.filter(x => x.key === 'chk.late').map(x => [x.field, x.vars.name]), [['description', '许先生'], ['lore', '照骨灯']]);
});
