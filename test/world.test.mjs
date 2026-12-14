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
    ];
    const book = worldBook(list, TEMPLATE, { cjk: true });
    assert.deepEqual(Object.keys(book.entries), ['0', '1', '2', '3']);
    const [ov, rule, person, secret] = Object.values(book.entries);
    assert.equal(ov.constant, true); assert.equal(ov.position, 0);
    assert.equal(rule.constant, true); assert.equal(rule.position, 4); assert.equal(rule.depth, 3);
    assert.equal(person.preventRecursion, true); assert.deepEqual(person.key, ['Maren']);
    assert.equal(secret.delay, 5);
    assert.ok(Object.values(book.entries).every(e => e.matchWholeWords === false));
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
});
