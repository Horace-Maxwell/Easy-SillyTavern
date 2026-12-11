// node --test card-agent/extension/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readJson, readItems, readAnswers, fillPrompt, suggestPrompt, bibleText } from '../model.js';
import { CHAPTERS, QUESTIONS } from '../chapters.js';

test('10 chapters, unique keys', () => {
    assert.equal(CHAPTERS.length, 10);
    assert.equal(new Set(QUESTIONS.map(q => q.key)).size, QUESTIONS.length);
});

test('readJson survives think tags, fences, smart quotes, trailing commas, raw line breaks', () => {
    const raw = '<think>let me see {not json}</think>\nSure!\n```json\n{“items”: [{"label": "a", "text": "line one\nline two"},]}\n```';
    assert.deepEqual(readJson(raw), { items: [{ label: 'a', text: 'line one\nline two' }] });
});

test('readJson rejects prose', () => {
    assert.throws(() => readJson('I cannot help with that.'), /did not reply with JSON/);
});

test('readItems accepts strings and other key names, caps the count', () => {
    assert.deepEqual(readItems('{"variations":["one","two","three"]}', 2).map(x => x.text), ['one', 'two']);
    assert.equal(readItems('{"items":[{"title":"T","answer":"A"}]}', 5)[0].label, 'T');
    assert.throws(() => readItems('{"items":[]}', 3), /no usable options/);
});

test('readAnswers keeps only asked keys, accepts short keys', () => {
    const out = readAnswers('{"answers":{"world.core_rules":"R","limits_costs":"L","bogus":"x"}}', ['world.core_rules', 'world.limits_costs']);
    assert.deepEqual(out, { 'world.core_rules': 'R', 'world.limits_costs': 'L' });
});

test('fillPrompt asks only for the empty questions of the chapter', () => {
    const p = fillPrompt({ chapter: 2, answers: { 'world.core_rules': 'Ghosts need lamps.', 'spark.idea': 'A keeper.' }, name: 'Elias' });
    assert.deepEqual(p.keys, ['world.limits_costs', 'world.places', 'world.powers_taboos']);
    assert.match(p.user, /Ghosts need lamps/);
    assert.match(p.user, /Character name: Elias/);
});

test('suggestPrompt: inspire with text asks for variations, without text asks for fresh options', () => {
    const a = suggestPrompt({ mode: 'inspire', key: 'spark.idea', count: 8, answers: { 'spark.idea': 'A keeper.' } });
    assert.match(a.user, /Give 8 variations/);
    assert.ok(!bibleText({ 'spark.idea': 'A keeper.' }, '', { skipKey: 'spark.idea' }).includes('A keeper.'));
    const b = suggestPrompt({ mode: 'inspire', key: 'spark.idea', count: 5, answers: {} });
    assert.match(b.user, /5 clearly different answers/);
});
