import test from 'node:test';
import assert from 'node:assert/strict';
import { readJson, readItems, readAnswers, fillPrompt, suggestPrompt, bibleText, asText, askJson, callModel } from '../model.js';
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

test('readJson finds the object among prose with brackets, after a stray closing think tag, and as a list', () => {
    assert.deepEqual(readJson('I will use {{char}} and [1] here.\n{"a": {"b": 1}}\nHope {{user}} likes it!'), { a: { b: 1 } });
    assert.deepEqual(readJson('The user wants {"a": 0}. Fine.</think>{"a": 1}'), { a: 1 });
    assert.deepEqual(readJson('[{"a": 1}]'), { a: 1 });
    assert.deepEqual(readJson('Here: [{"a": 1}, {"a": 2}]', { list: true }), [{ a: 1 }, { a: 2 }]);
});

test('a reply that was cut off says so, or gives its whole items when asked to', () => {
    const cut = '{"entries":[{"name":"A","facts":["x"]},{"name":"B","facts":["y"]},{"name":"C","fac';
    assert.throws(() => readJson(cut), (e) => e.cut === true);
    assert.throws(() => readJson('<think>still thinking about {'), (e) => e.cut === true);
    assert.throws(() => readJson('No.'), (e) => !e.cut);
    const part = readJson(cut, { partial: true });
    assert.deepEqual(part.entries.map(e => e.name), ['A', 'B']); assert.equal(part.cut, true);
});

test('asText takes lists and headings for the text they are', () => {
    assert.equal(asText(['a', ' b ', '']), 'a\nb');
    assert.equal(asText({ Looks: 'tall', Job: ['clerk', 'thief'], Empty: '' }), 'Looks: tall\nJob: clerk\nthief');
    assert.equal(asText(null), ''); assert.equal(asText(3), '3');
});

test('askJson gives a cut-off reply twice the room, and reads what there is of the second one', async () => {
    const asked = []; const replies = ['{"a":[{"n":1},{"n":', '{"a":[{"n":1},{"n":2},{"n":'];
    const ctx = { cardsmithCall: async (p) => { asked.push(p); return replies.shift(); } };
    const got = await askJson(ctx, { system: 's', user: 'u', maxTokens: 1000, temperature: 0 }, (raw, { last }) => readJson(raw, { partial: last }).a.length);
    assert.equal(got, 2); assert.deepEqual(asked.map(p => p.maxTokens), [1000, 2000]); assert.match(asked[1].user, /could not be read as JSON/);
});

test('the request follows what SillyTavern itself would send for this service and model, without its samplers', async () => {
    const sent = []; const base = {
        mainApi: 'openai', chatCompletionSettings: { chat_completion_source: 'openai' }, getChatCompletionModel: () => 'gpt-5',
        ChatCompletionService: { processRequest: async (b) => { sent.push(b); return { content: 'ok' }; } },
    };
    const ask = (ctx) => callModel(ctx, { system: 'S', user: 'half an emoji \ud83d here', maxTokens: 300, temperature: 0.5 });
    // A thinking model: another name for the limit, and no temperature.
    await ask({ ...base, createGenerationParameters: async (s, model, type, messages) => ({ generate_data: { chat_completion_source: 'openai', reverse_proxy: 'https://p', top_p: 0.3, stream: true, max_completion_tokens: 99, messages } }) });
    assert.equal(sent[0].max_completion_tokens, 300); assert.equal('max_tokens' in sent[0], false); assert.equal('temperature' in sent[0], false);
    assert.equal(sent[0].reverse_proxy, 'https://p'); assert.equal('top_p' in sent[0], false); assert.equal(sent[0].stream, false);
    assert.equal(sent[0].messages[1].content, 'half an emoji  here'); // half a character makes some services refuse it all
    // An older SillyTavern, which cannot be asked.
    await ask(base);
    assert.equal(sent[1].max_tokens, 300); assert.equal(sent[1].temperature, 0.5); assert.equal(sent[1].chat_completion_source, 'openai');
});

test('a reply with one bad entry is asked for again instead of keeping a piece of it', () => {
    const entry = (n, text) => `{"name":"${n}","kind":"person","facts":[{"text":"${text}"}]}`;
    const broken = `{"entries":[${entry('甲', '住在镇上，靠修灯过活，很少和人说话')},${entry('乙', '大家叫他"废物"很久了')},${entry('丙', '摆渡')}]}`;
    for (const last of [false, true]) {
        assert.throws(() => readJson(broken, { list: true, partial: last }), e => !e.cut);
        assert.throws(() => readJson(broken.replace('"废物"很久了', '身高5"8').replace(/大家叫他/, ''), { list: true, partial: last }), e => !e.cut); // a stray quote is not a reply cut off
        assert.throws(() => readJson(broken.replace(/"废物"/, '废物').replace('},{', '}{'), { list: true, partial: last })); // a comma left out
    }
    assert.throws(() => readJson('Draft: {"text":"a long first try"} Final: {"text":"short"}'));
    assert.deepEqual(readJson('Use [1] and {{char}}: {"text":"yes"} (see {{user}})'), { text: 'yes' });
    // One object per line is a list all the same.
    assert.deepEqual(readJson('{"name":"a"}\n{"name":"b"}', { list: true }), [{ name: 'a' }, { name: 'b' }]);
});

test('a model that refuses a longer reply is asked again with the length it had', async () => {
    const rooms = [];
    const ctx = { cardsmithCall: async (p) => { rooms.push(p.maxTokens); if (p.maxTokens > 4096) throw new Error('status 400: max_tokens is too large'); return rooms.length > 1 ? '{"a":1}' : '{"a":['; } };
    assert.deepEqual(await askJson(ctx, { system: '', user: '', maxTokens: 4000 }, raw => readJson(raw)), { a: 1 });
    assert.deepEqual(rooms, [4000, 8000, 4000]);
    const down = { cardsmithCall: async (p) => { if (p.maxTokens > 4096) throw new Error('status 401: wrong key'); return '{"a":['; } };
    await assert.rejects(askJson(down, { system: '', user: '', maxTokens: 4000 }, raw => readJson(raw)), /401/);
});

test('a proxy the user turned down is not used', async () => {
    let sent = 0;
    const ctx = { mainApi: 'openai', chatCompletionSettings: { reverse_proxy: 'http://x' }, getChatCompletionModel: () => 'm',
        createGenerationParameters: async () => { throw new Error('Proxy connection denied.'); }, ChatCompletionService: { processRequest: async () => { sent++; return { content: 'x' }; } } };
    await assert.rejects(callModel(ctx, { system: '', user: '', maxTokens: 10 }), /denied/); assert.equal(sent, 0);
});
