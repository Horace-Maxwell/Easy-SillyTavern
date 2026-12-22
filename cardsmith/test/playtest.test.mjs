import test from 'node:test';
import assert from 'node:assert/strict';
import { readKeys, keysPrompt, langOf, readScripts, repeatedPhrases, codeFindings, judgePrompt, readJudge, judgeFindings, buildReport, pickLoreEntry, scriptsPrompt } from '../playtest.js';

const entry = { comment: 'Mr. Rusk', keys: ['Mr. Rusk', 'minister'], content: 'Rusk is the chapel minister.' };
const scriptsRaw = JSON.stringify({ everyday: ['a', 'b', 'c'], conflict: ['x', '*I burn the letter.*', 'z'], lore_question: 'Who is Mr. Rusk?', outside_question: 'Do you have Wi-Fi?' });

test('scripts: four scripts, passive is fixed text, prompt names the keyword', () => {
    const s = readScripts(scriptsRaw, entry);
    assert.deepEqual(s.map(x => x.id), ['everyday', 'conflict', 'lore', 'passive']);
    assert.equal(s[3].turns[0], '*nods*');
    assert.match(s[1].trap, /burn the letter/);
    assert.match(scriptsPrompt({ brief: 'B', fields: { first_mes: 'F' }, entry }).user, /chapel minister/);
    const lamp = { comment: 'Lamp', keys: ['lamp'], content: 'The lamp.' };
    assert.equal(pickLoreEntry([lamp, entry], 'He trims the lamp.'), entry);
    assert.throws(() => readScripts('{"everyday":["a"]}', entry), /usable test lines/);
});

test('repeatedPhrases finds a tic in a third of replies, ignores the player\'s words', () => {
    const replies = ['*He adjusts his glasses slowly.* Fine.', 'Hm. *He adjusts his glasses slowly.*', 'No.', '*He adjusts his glasses slowly.* Go on.', 'Yes.', 'Maybe.'];
    assert.equal(repeatedPhrases(replies)[0].phrase, 'he adjusts his glasses');
    assert.deepEqual(repeatedPhrases(replies, ['he adjusts his glasses slowly']), []);
    assert.deepEqual(repeatedPhrases(['a b c d e', 'f g h i j', 'k l m n o']), []);
});

const tx = (id, turns, extra = {}) => ({ id, title: id, turns: turns.map(([user, reply, fired = []]) => ({ user, reply, fired })), ...extra });

test('code findings: speaking for the player, lore not fired, cut-off and assistant voice', () => {
    const f = codeFindings([
        tx('everyday', [['hi', 'He nods. "Evening."'], ['ok', 'You sit down by the stove and sigh.']]),
        tx('lore', [['Who is Mr. Rusk?', 'He shrugs. "Nobody."', []]], { entry }),
        tx('passive', [['*nods*', 'I\'m sorry, but I can\'t continue this roleplay.'], ['...', 'He turned to the window and then he said that the']]),
    ], {});
    const bad = Object.fromEntries(f.filter(x => !x.ok).map(x => [x.id, x]));
    assert.match(bad.speaks_for_user.quote, /You sit down/);
    assert.equal(bad.lore_fired.extra, 'Mr. Rusk');
    assert.ok(bad.assistant); assert.ok(bad.cut_off);
});

test('code findings: a clean run passes, lore counts as fired', () => {
    const f = codeFindings([tx('lore', [['Who is Mr. Rusk?', 'He frowns. "The minister."', ['Mr. Rusk']]], { entry })], {});
    assert.ok(f.every(x => x.ok));
});

test('judge: prompt asks the script\'s questions; reader keeps known ids; report merges', () => {
    const t = tx('conflict', [['x', 'y'], ['*I burn the letter.*', 'He watches it burn.']], { trap: 'T' });
    const p = judgePrompt({ transcript: t, brief: 'B', examples: 'E' });
    assert.match(p.user, /respects_action/); assert.match(p.user, /no_softening/); assert.match(p.user, /TURN 2/);
    const j = readJudge('{"answers":[{"id":"respects_action","ok":false,"turn":2,"quote":"He watches it burn."},{"id":"bogus","ok":true}],"worst":"w"}', t);
    assert.equal(j.answers.length, 1);
    const r = buildReport([...judgeFindings(t, j), { id: 'respects_action', ok: true, title: 'x' }, { id: 'voice', ok: false, advisory: true }]);
    assert.equal(r.items[0].id, 'respects_action'); assert.equal(r.items[0].ok, false);
    assert.equal(r.failed, 1);
});

test('the persona name counts as the player', () => {
    const f = codeFindings([tx('everyday', [['hi', 'He nods. Traveler sits down and laughs.']])], {});
    assert.match(f.find(x => x.id === 'speaks_for_user' && !x.ok).quote, /sits down/);
});

test('a wrong lore fact is blamed on the card when the entry did not fire', () => {
    const r = buildReport([{ id: 'lore_fired', ok: false, cause: 'card' }, { id: 'lore_fact', ok: false, cause: 'model' }]);
    assert.equal(r.items.find(f => f.id === 'lore_fact').cause, 'card');
});

test('the report says which scenes nobody judged', () => {
    assert.deepEqual(buildReport([], { unjudged: ['Conflict'] }).unjudged, ['Conflict']);
    assert.deepEqual(buildReport([]).unjudged, []);
});

test('Chinese cards: fixed lines, persona name and repetition work in Chinese', () => {
    assert.equal(langOf('他点点头'), 'zh');
    const s = readScripts(scriptsRaw, entry, 'zh');
    assert.equal(s[3].turns[0], '*点点头*'); assert.equal(s[2].turns[2], '这对你为什么重要？');
    const replies = ['他推了推眼镜，慢慢说：好。', '嗯。他推了推眼镜，慢慢说：不。', '不知道。', '他推了推眼镜，慢慢说：走吧。', '是。', '也许。'];
    assert.ok(repeatedPhrases(replies).length);
    const f = codeFindings([tx('everyday', [['你好', '他点头。旅人坐下来叹了口气。']])], {}, { name: '旅人' });
    assert.ok(f.find(x => x.id === 'speaks_for_user' && !x.ok));
});

test('option menus and OOC count as leaving the story', () => {
    const f = codeFindings([tx('passive', [['...', 'What do you do?\n1. Ask about the lamp\n2. Leave'], ['ok', '(OOC: shall I continue?)']])], {});
    assert.ok(f.find(x => x.id === 'assistant' && !x.ok));
});

test('a judge failure without a real quote is only advisory', () => {
    const t = tx('conflict', [['x', 'y'], ['*I burn it.*', 'He watches it burn.']], { trap: 'T' });
    const j = readJudge('{"answers":[{"id":"no_softening","turn":2,"quote":"He begs forgiveness and gives up","reason":"r","ok":false}]}', t);
    assert.equal(judgeFindings(t, j)[0].advisory, true);
});

test('keywords for one entry', () => {
    assert.match(keysPrompt({ entry, question: 'Who is the old minister?', others: ['lamp'] }).user, /do not reuse\): lamp/);
    assert.deepEqual(readKeys('{"keys":["Rusk","the minister","lamp","window"]}'), { keys: ['Rusk', 'the minister'], rejected: ['lamp', 'window'] });
    assert.match(keysPrompt({ entry, rejected: ['lamp'] }).user, /TOO COMMON.*lamp/);
});

test('a menu is the card\'s problem when the card asks for options', () => {
    const tr = [tx('passive', [['...', 'He waits.\n1. Ask about the lamp\n2. Leave']])];
    assert.equal(codeFindings(tr, {}).find(x => x.id === 'assistant').cause, 'model');
    assert.equal(codeFindings(tr, {}, { cardText: 'Always end with numbered options.' }).find(x => x.id === 'assistant').cause, 'card');
});

test('round 2: possessives are not acting for the player; Chinese clauses; quote pieces', () => {
    const f = codeFindings([tx('everyday', [['hi', "Traveler's coat is soaked. 你的外套还在滴水。"]])], {});
    assert.ok(f.find(x => x.id === 'speaks_for_user').ok);
    assert.deepEqual(repeatedPhrases(['伊莱亚斯看着窗外。', '伊莱亚斯看着窗外，没说话。', '伊莱亚斯看着窗外。'], [], '伊莱亚斯'), []);
    const t = tx('conflict', [['x', 'He rubs his thumb slowly. Then: Mind the tide, always.']], { trap: 'T' });
    const ok = readJudge('{"answers":[{"id":"no_softening","turn":1,"quote":"He rubs his thumb... Mind the tide","ok":false}]}', t);
    assert.equal(ok.answers[0].unverified, false);
    const dots = readJudge('{"answers":[{"id":"no_softening","turn":1,"quote":"...","ok":false}]}', t);
    assert.equal(dots.answers[0].unverified, true);
});

test('the language is what most of the card is written in', () => {
    assert.equal(langOf('Lin Mei (林美) runs a tea house in the old quarter and never says why she left.'), 'en');
    assert.equal(langOf('林美在老城开茶馆，朋友都叫她 Mei，她从不说自己为什么离开。'), 'zh');
    assert.equal(langOf('彼女は静かに頷いて、窓の外を見た。'), 'ja'); assert.equal(langOf('그녀는 조용히 고개를 끄덕였다.'), 'ko'); assert.equal(langOf(''), 'en');
    assert.equal(readScripts(scriptsRaw, entry, 'ja')[3].turns[1], 'うん。');
});

test('repetition is found in languages other than English and Chinese', () => {
    const ru = ['Он медленно поправляет свои очки.', 'Хм. Он медленно поправляет свои очки.', 'Нет.', 'Он медленно поправляет свои очки. Да.', 'Да.', 'Может быть.'];
    assert.equal(repeatedPhrases(ru)[0].phrase, 'он медленно поправляет свои');
});

test('a reply that ends in a mark, a dash or a symbol is not cut off; one that ends in a word is', () => {
    const cut = (end) => codeFindings([tx('everyday', [['hi', `He looks at the lamp for a while and turns it down slowly${end}`]])], {}).some(x => x.id === 'cut_off');
    for (const end of ['.', '…', '—', '”', '）', '～', '♪', ' 🙂', '*', '」']) assert.equal(cut(end), false, end);
    for (const end of ['', ',', ' and', '，']) assert.equal(cut(end), true, end);
});

test('the judge may say yes in its own way; no answer at all is not a failure', () => {
    const t = tx('conflict', [['x', 'He watches it burn.']], { trap: 'T' });
    const read = (ok) => readJudge(JSON.stringify({ answers: [{ id: 'no_softening', turn: 1, quote: 'He watches it burn.', ok }] }), t).answers[0].ok;
    for (const v of [true, 'true', 'Yes', 'YES.', 1, '是']) assert.equal(read(v), true, String(v));
    for (const v of [false, 'False', 'no', 0, '否']) assert.equal(read(v), false, String(v));
    assert.throws(() => read(undefined), /did not answer/); assert.throws(() => read('unclear'), /did not answer/);
    assert.deepEqual(buildReport([], { unjudged: ['Conflict'] }).unjudged, ['Conflict']); assert.deepEqual(buildReport([]).unjudged, []);
});
