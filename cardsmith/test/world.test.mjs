import test from 'node:test';
import assert from 'node:assert/strict';
import { WORLD_CHAPTERS, WORLD_QUESTIONS, QUESTIONS } from '../chapters.js';
import { fillPrompt, suggestPrompt, bibleText, kindOf } from '../model.js';
import { worldCorePrompt, worldPeoplePrompt, readWorld, worldBook, checkWorld } from '../world.js';

const answers = { 'w_spark.pitch': 'A fog-bound railway border where memories are smuggled in glass vials.', 'w_places.list': 'Greymoor Station; the Vial Market.' };
const TEMPLATE = { key: [], keysecondary: [], comment: '', content: '', constant: false, position: 0, depth: 4, order: 100, matchWholeWords: null, preventRecursion: false, delay: null, role: 0 };

test('the World Bible has 10 chapters and keys that never clash with the Story Bible', () => {
    assert.equal(WORLD_CHAPTERS.length, 10);
    const card = new Set(QUESTIONS.map(q => q.key));
    for (const q of WORLD_QUESTIONS) { assert.ok(q.key.startsWith('w_')); assert.ok(!card.has(q.key)); }
    assert.equal(new Set(WORLD_QUESTIONS.map(q => q.key)).size, WORLD_QUESTIONS.length);
});

test('margin and fill prompts speak about a world', () => {
    assert.equal(kindOf(answers), 'world');
    assert.equal(kindOf({ 'spark.idea': 'x' }), 'card');
    const s = suggestPrompt({ mode: 'inspire', key: 'w_places.list', count: 3, answers, name: 'Greymoor' });
    assert.match(s.system, /World Bible/);
    assert.match(s.user, /WORLD BIBLE SO FAR/);
    assert.match(s.user, /World name: Greymoor/);
    const f = fillPrompt({ chapter: 3, answers, name: 'Greymoor', kind: 'world' });
    assert.deepEqual(f.keys, ['w_places.danger', 'w_places.travel']);
    assert.match(f.user, /into the lorebook/);
    assert.match(bibleText(answers, 'Greymoor', { kind: 'world' }), /## Places/);
});

test('world prompts ask for the right entry types, and the second knows the first', () => {
    assert.match(worldCorePrompt({ answers, name: 'G' }).user, /"overview"[\s\S]*"rule"[\s\S]*"place"[\s\S]*"faction"/);
    const p = worldPeoplePrompt({ answers, name: 'G', core: [{ type: 'place', comment: 'Greymoor Station', keys: ['Greymoor'] }] });
    assert.match(p.user, /place: Greymoor Station \[Greymoor\]/);
    assert.match(p.user, /"person"[\s\S]*"secret"/);
    assert.match(worldCorePrompt({ answers: { 'w_spark.pitch': '雾中的铁路边境，记忆被装进玻璃瓶走私。' }, name: '灰沼' }).user, /LANGUAGE: the world is written in Chinese/);
});

test('reads entries, maps type names, makes overview and rules always on', () => {
    const raw = '```json\n{"entries":[{"type":"Overview","comment":"Greymoor","content":"Greymoor is a border."},{"type":"law","comment":"Vials","content":"A memory in a vial fades in a week."},{"type":"npc","comment":"Maren","keys":"Maren, the inspector","content":"Maren Holt checks vials."},{"type":"place","comment":"No keys","keys":[],"content":"Dropped."}]}\n```';
    const list = readWorld(raw);
    assert.deepEqual(list.map(e => `${e.type}:${e.constant}`), ['overview:true', 'rule:true', 'person:false']);
    assert.deepEqual(list[2].keys, ['Maren', 'the inspector']);
    assert.throws(() => readWorld('{"entries":[]}'), /no usable/);
});

test('builds a SillyTavern World Info file with per-type settings', () => {
    const list = [
        { type: 'overview', comment: 'Greymoor', keys: [], content: 'Greymoor is a border.', constant: true },
        { type: 'rule', comment: 'Vials', keys: [], content: 'A vial fades.', constant: true },
        { type: 'person', comment: 'Maren', keys: ['Maren'], content: 'Maren Holt.', constant: false },
        { type: 'secret', comment: 'Teodor', keys: ['Teodor'], content: 'Teodor is alive.', constant: false },
        { type: 'place', comment: '方舟', keys: ['方舟', 'Ark'], content: '方舟是船。', constant: false },
    ];
    const book = worldBook(list, TEMPLATE, { name: 'Greymoor' });
    assert.equal(book.name, 'Greymoor');
    assert.deepEqual(Object.keys(book.entries), ['0', '1', '2', '3', '4']);
    const [ov, rule, person, secret, ark] = Object.values(book.entries);
    assert.equal(ov.constant, true); assert.equal(ov.position, 0); assert.equal(ov.preventRecursion, true);
    assert.equal(rule.constant, true); assert.equal(rule.position, 4); assert.equal(rule.depth, 3); assert.equal(rule.preventRecursion, true);
    assert.equal(person.preventRecursion, true); assert.deepEqual(person.key, ['Maren']);
    assert.equal(secret.delay, 8); assert.equal(secret.excludeRecursion, true);
    assert.ok(Object.values(book.entries).every(e => e.addMemo === true), 'titles show in SillyTavern');
    // Whole-word matching per entry: off where a Chinese keyword needs it, kept for Latin-only entries.
    assert.equal(ark.matchWholeWords, false); assert.equal(person.matchWholeWords, null);
    assert.equal(TEMPLATE.key.length, 0, 'the template is not modified');
});

test('world checks: overview, always-on count, thin worlds, one-character keys, unnamed subjects', () => {
    const lines = (l, o) => checkWorld(l, o).map(p => p.text).join('\n');
    const people = Array.from({ length: 6 }, (_, i) => ({ type: 'person', comment: `NPC${i}`, keys: [`Name${i}`], content: `Name${i} runs the stall.`, constant: false }));
    const ok = [{ type: 'overview', comment: 'O', keys: [], content: 'A world.', constant: true }, ...people];
    assert.deepEqual(checkWorld(ok, { tokens: 300 }), []);
    assert.match(lines(people), /no overview/);
    assert.match(lines(ok, { tokens: 900 }), /about 900 tokens/);
    assert.match(lines(ok.slice(0, 3)), /Only 2 entries trigger/);
    const four = Array.from({ length: 4 }, () => ({ type: 'rule', comment: 'R', keys: [], content: 'r', constant: true }));
    assert.match(lines([...ok, ...four]), /5 entries are always on/);
    assert.match(lines([...ok, { type: 'place', comment: '雾港', keys: ['雾'], content: '雾港是个港口。', constant: false }]), /one-character keyword "雾"/);
    assert.match(lines([...ok, { type: 'person', comment: 'Maren Holt', keys: ['Maren'], content: 'She checks vials.', constant: false }]), /never names its subject/);
    // Always-on entries need no keywords.
    assert.doesNotMatch(lines(ok), /no keywords/);
    // A world is shared by every character: {{char}} is an error, player traits a warning, slips in macros too.
    assert.match(lines([...ok, { type: 'hook', comment: 'Debt', keys: ['debt'], content: 'Debt: {{char}} owes Maren.', constant: false }]), /uses \{\{char\}\}/);
    assert.match(lines([...ok, { type: 'hook', comment: 'Fear', keys: ['the fear'], content: 'The fear: {{user}} feels lost here.', constant: false }]), /personality or feelings/);
    assert.match(lines([...ok, { type: 'hook', comment: 'Odd', keys: ['the odd'], content: 'The odd: {{nme}} pays.', constant: false }]), /not a SillyTavern macro/);
    // Unnamed subjects are checked for past events and customs too; overlapping keywords are flagged.
    assert.match(lines([...ok, { type: 'history', comment: 'The Long Fog', keys: ['Long Fog'], content: 'It lasted a year.', constant: false }]), /"The Long Fog" never names/);
    assert.match(lines([...ok, { type: 'place', comment: '灰沼车站', keys: ['灰沼车站'], content: '灰沼车站很冷。', constant: false }, { type: 'place', comment: '灰沼', keys: ['灰沼'], content: '灰沼是小镇。', constant: false }]), /inside "灰沼车站"/);
    // {{Char}} in a world is {{char}}: it gets the one message that says not to use it.
    const charLines = lines([...ok, { type: 'hook', comment: 'Debt', keys: ['debt'], content: 'Debt: {{Char}} owes Maren.', constant: false }]);
    assert.match(charLines, /uses \{\{char\}\}/); assert.doesNotMatch(charLines, /not a SillyTavern macro/);
    // Macro slips name their entry.
    assert.match(lines([...ok, { type: 'hook', comment: 'Odd', keys: ['the odd'], content: '{{nme}} pays.', constant: false }]), /"Odd": "\{\{nme\}\}"/);
    // A short Latin keyword next to Chinese ones loses whole-word matching; one overlap warning per pair of entries.
    assert.match(lines([...ok, { type: 'place', comment: '方舟', keys: ['方舟', 'Ark'], content: '方舟是船。', constant: false }]), /short keyword "ark"/);
    const pair = checkWorld([...ok, { type: 'place', comment: '灰沼', keys: ['灰沼'], content: '灰沼是小镇。', constant: false }, { type: 'place', comment: '车站', keys: ['灰沼车站', '灰沼北站'], content: '灰沼车站很冷。', constant: false }]);
    assert.equal(pair.filter(p => p.key === 'lore.overlap').length, 1);
    // Without a token count, the always-on size is estimated.
    assert.match(lines([...ok, { type: 'rule', comment: 'Big', keys: [], content: 'word '.repeat(700), constant: true }]), /always-on entries are about \d+ tokens/);
});

test('JSON replies: Chinese “quotes” inside strings survive the repairs', async () => {
    const { readJson } = await import('../model.js');
    // A raw line break forces the repair path; the “…” inside the text must stay.
    const raw = '{"entries":[{"type":"person","comment":"沈砚","keys":["沈砚"],"content":"沈砚说：“别回头。”\n他走了。",}]}';
    assert.equal(readJson(raw).entries[0].content, '沈砚说：“别回头。”\n他走了。');
    // Curly quotes used as JSON quotes still parse.
    assert.deepEqual(readJson('{“a”: “b”}'), { a: 'b' });
    // …even when the text inside also quotes speech with “…”.
    assert.deepEqual(readJson('{“content”: “沈砚说：“别回头。”他走了。”}'), { content: '沈砚说：“别回头。”他走了。' });
    // An unclosed reasoning block (cut off by the token limit) is dropped.
    assert.deepEqual(readJson('{"x":1}<think>and then'), { x: 1 });
});
