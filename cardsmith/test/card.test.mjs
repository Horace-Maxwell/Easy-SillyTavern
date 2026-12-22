import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCard, playerActions } from '../checks.js';
import { readLore, readCore, loreEntries, creatorNotes, briefPrompt, corePrompt, flagged, loreFixPrompt } from '../card.js';

const good = {
    description: 'Appearance: tall.\n\nVoice: {{char}} speaks low and plain.\n\n{{char}} and {{user}}: he watches their hands.',
    personality: 'Quiet, careful.',
    scenario: 'Night. A boat arrives.',
    first_mes: '*Elias sets the lamp down.* "There\'s a kettle," he says. "Did you eat before you rowed?"',
    mes_example: '<START>\n{{user}}: Hello.\n{{char}}: "You\'ll be wet through."',
    note: 'Speaks plainly. Wants the dead remembered.',
};
const answers = { 'contract.narration': 'Third person, past tense, two short paragraphs.' };
const lore = [{ comment: 'Lamps', keys: ['lamp room', 'ledger'], content: 'A lit lamp keeps a memory.' }];
const levels = (p) => p.map(x => `${x.field}:${x.level}`);

test('a clean card has no problems', () => {
    assert.deepEqual(checkCard({ fields: good, lore, answers, tokens: 900 }), []);
});

test('flags acting for the player, outside quotes only', () => {
    assert.equal(playerActions('*You step inside and shake off the rain.* "You came."').length, 1);
    assert.equal(playerActions('{{user}} nods slowly. *He turns.*').length, 1);
    assert.equal(playerActions('"You came," he says. Will you sit?').length, 0);
    assert.equal(playerActions('你推开门走了进来。他抬起头。').length, 1);
    const p = checkCard({ fields: { ...good, first_mes: 'You climb the stairs. He waits.' }, lore, answers });
    assert.ok(levels(p).includes('first_mes:error'));
});

test('flags a last line that hands the player nothing', () => {
    const p = checkCard({ fields: { ...good, first_mes: '*He trims the wick and the flame steadies.*' }, lore, answers });
    assert.match(p.find(x => x.field === 'first_mes').text, /does not hand the player/);
});

test('flags a first message longer than the Contract asks', () => {
    const fm = ['a.', 'b.', 'c.', 'd. Will you sit?'].join('\n\n');
    assert.ok(checkCard({ fields: { ...good, first_mes: fm }, lore, answers }).some(x => /4 paragraphs; you asked for 2/.test(x.text)));
});

test('macro mistakes, missing voice, describing the player, example format', () => {
    const p = checkCard({ fields: { ...good, description: '{{user}} is brave. {char} waits. {{player}}', mes_example: 'Hello there' }, lore, answers });
    const t = p.map(x => x.text).join('\n');
    assert.match(t, /single braces/); assert.match(t, /not a SillyTavern macro/);
    assert.match(t, /No summary of how/); assert.match(t, /<START>/); assert.match(t, /no "{{char}}:" lines/);
});

test('lorebook: common keys, shared keys, no keys; token budget', () => {
    const p = checkCard({ fields: good, answers, tokens: 2600, lore: [
        { comment: 'A', keys: ['the', 'lamp'], content: 'x' }, { comment: 'B', keys: ['Lamp'], content: 'y' }, { comment: 'C', keys: [], content: 'z' }] });
    const t = p.map(x => x.text).join('\n');
    assert.match(t, /too common/); assert.match(t, /share the keyword/); assert.match(t, /never trigger/); assert.match(t, /2600 tokens/);
});

test('readers and assembly', () => {
    assert.deepEqual(readLore('{"entries":[{"comment":"A","keys":"lamp, ledger","content":"c"},{"comment":"bad","keys":[],"content":"x"}]}'), [{ comment: 'A', keys: ['lamp', 'ledger'], content: 'c' }]);
    assert.throws(() => readCore('{"personality":"x"}'), /description/);
    const book = loreEntries([{ comment: 'A', keys: ['灯'], content: 'c' }], { key: [], content: '', order: 100 });
    assert.equal(book.entries[0].matchWholeWords, false); assert.equal(book.entries[0].order, 100); assert.deepEqual(book.entries[0].key, ['灯']);
    assert.match(creatorNotes({ 'spark.idea': 'A keeper.' }), /A keeper\.[\s\S]*Cardsmith/);
    assert.match(briefPrompt({ answers: { 'spark.idea': 'A keeper.' }, name: 'E' }).user, /^TASK: brief/);
    assert.match(corePrompt({ answers: {}, name: 'E', brief: 'B' }).user, /THE BRIEF[\s\S]*B/);
});

test('everyday words and -ing verbs are flagged as lorebook keywords', () => {
    const t = checkCard({ fields: good, answers, lore: [{ comment: 'X', keys: ['boat', 'asking', 'oil cellar', 'Rusk'], content: 'c' }] }).map(x => x.text).join('\n');
    assert.match(t, /"boat"/); assert.match(t, /"asking"/); assert.doesNotMatch(t, /oil cellar|Rusk/);
});

test('reply length: reads the most paragraphs the Contract allows', async () => {
    const { maxParagraphs, tokensForParagraphs } = await import('../checks.js');
    assert.equal(maxParagraphs('Third person, past tense. Two to four paragraphs of scene and dialogue.'), 4);
    assert.equal(maxParagraphs('One short paragraph.'), 1);
    assert.equal(maxParagraphs('Keep it brief.'), null);
    assert.ok(tokensForParagraphs(4) > 300);
});

test('descriptive lorebook keywords are flagged', async () => {
    const { checkCard } = await import('../checks.js');
    const p = checkCard({ fields: {}, lore: [{ comment: 'Lamp', keys: ['the lore of the lamp', 'lamp backstory'], content: 'x' }, { comment: '灯', keys: ['关于灯的设定'], content: 'x' }, { comment: 'Rusk', keys: ['Rusk', 'the minister of the chapel'], content: 'x' }] });
    assert.equal(p.filter(x => x.field === 'lore' && x.level === 'error').length, 2);
    assert.ok(p.some(x => x.level === 'warn' && /the minister of the chapel/.test(x.text)));
});

test('Chinese card: closing quotes, temporal clauses, language line', async () => {
    const { checkCard } = await import('../checks.js');
    const { corePrompt } = await import('../card.js');
    const p = checkCard({ fields: { first_mes: '他把纸推了推。“小先生，这页是谁写的，你先说清楚。”', description: 'Voice: flat. He calls {{user}} 小先生; once {{user}} has come often enough, he drops it.' }, lore: [] });
    assert.ok(!p.some(x => /does not hand the player/.test(x.text)), JSON.stringify(p));
    assert.ok(!p.some(x => /Describes the player/.test(x.text)));
    assert.ok(checkCard({ fields: { description: 'Voice: x. {{user}} is shy and kind.' }, lore: [] }).some(x => /Describes the player/.test(x.text)));
    assert.match(corePrompt({ answers: { 'spark.idea': '民国上海，一家只在深夜开门的旧书店。' }, name: '沈砚', brief: '前提：旧书店' }).user, /LANGUAGE: the story is in Chinese/);
    assert.doesNotMatch(corePrompt({ answers: { 'spark.idea': 'A lighthouse keeper' }, name: 'Elias', brief: 'A keeper' }).user, /LANGUAGE/);
});

test('round 3: player description, Chinese punctuation, language of the brief, always-on entries', async () => {
    const { checkCard } = await import('../checks.js');
    const { briefPrompt, loreEntries } = await import('../card.js');
    const desc = (d) => checkCard({ fields: { description: 'Voice: x. ' + d }, lore: [] }).some(x => /Describes the player/.test(x.text));
    assert.equal(desc('{{user}} is the night courier hired to bring the ledger.'), false);
    assert.equal(desc('Once {{user}} has left, he locks up.'), false);
    assert.equal(desc('When {{user}} is nervous, he stammers.'), false);
    assert.equal(desc('{{char}}从不揣测{{user}}心里在想什么。'), false);
    assert.equal(desc('Although polite, {{user}} is shy.'), true);
    assert.equal(desc('{{user}}性格内向。'), true);
    const p = checkCard({ fields: { first_mes: '他抬头。“快进来？！”你坐了下来。' }, lore: [] });
    assert.ok(p.some(x => /acts for the player/.test(x.text)), JSON.stringify(p));
    assert.match(briefPrompt({ answers: { 'spark.idea': '民国上海，深夜的旧书店', 'spark.tone': '悬疑' }, name: '沈砚' }).user, /LANGUAGE/);
    assert.equal(loreEntries([{ comment: 'x', keys: ['a'], content: 'c', constant: true }], {}).entries[0].constant, true);
    assert.equal(checkCard({ fields: {}, lore: [{ comment: '病历', keys: ['病历资料', '308床'], content: 'x' }] }).filter(x => x.field === 'lore').length, 0);
});

test('SillyTavern\'s own macros are no slips, in whatever case and with whatever marks in front', () => {
    const own = ['{{Char}}', '{{lastMessage}}', '{{charVersion}}', '{{systemPrompt}}', '{{getvar::mood}}', '{{#if x}}', '{{/if}}', '{{// a note}}', '{{.mood}}', '{{$gold}}', '{{random:a,b}}', '{{time_UTC+2}}'];
    const p = checkCard({ fields: { ...good, scenario: `${good.scenario} ${own.join(' ')}` }, lore, answers });
    assert.deepEqual(p.filter(x => x.field === 'scenario').map(x => x.text), []);
});

test('correcting a lorebook touches only the entries something is wrong with', () => {
    const lore = [
        { comment: 'Greymoor', keys: ['Greymoor'], content: 'The last stop.' }, { comment: 'Lamps', keys: ['lamp'], content: 'They buzz.' },
        { comment: '', keys: ['night'], content: 'No title here.' }, { comment: 'Teodor', keys: ['Teodor'], content: 'He left. {{nme}} knows.' }, { comment: 'His house', keys: ["Teodor's house"], content: 'Empty.' },
    ];
    const probs = checkCard({ fields: {}, lore }).filter(p => p.field === 'lore');
    assert.deepEqual(flagged(lore, probs), [1, 2, 3, 4]);
    assert.deepEqual(flagged(lore, checkCard({ fields: {}, lore: [lore[0], { ...lore[0], comment: 'Late', keys: ['Old Bridge'], content: 'Rusk confesses.' }], late: ['Rusk'] })), []);
    const p = loreFixPrompt({ lore, at: [1, 3], answers: {}, name: 'Maren', brief: 'B', problems: probs.map(x => x.text) });
    assert.match(p.user, /1\. \{"comment":"Lamps"/); assert.match(p.user, /2\. \{"comment":"Teodor"/); assert.match(p.user, /other entries have: Greymoor, night, Teodor's house/);
});
