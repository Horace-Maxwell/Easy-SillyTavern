// Fake OpenAI-compatible model for tests. Logs every request body to a file and answers each
// Cardsmith task with a fixed reply, so the whole flow runs without a real model.
// Usage: node mock-llm.mjs [port] [logfile]
import http from 'node:http';
import fs from 'node:fs';
import { bookReply } from './book-replies.mjs';

const port = Number(process.argv[2] || 8124);
const logFile = process.argv[3] || '/dev/null';
let n = 0;

function reply(body) {
    const last = [...(body.messages || [])].reverse().find(m => m.role === 'user');
    const tag = `mock#${n}`;
    if (body.response_format || body.json_schema) return JSON.stringify({ ok: true, tag });
    const u = String(last?.content ?? '');
    const task = u.match(/^TASK: (\w+)/m)?.[1];
    // Story Bible. Replies are wrapped the way real models often do it:
    // a reasoning block, prose, code fences, so the extension's JSON reader gets exercised.
    if (task === 'notes' || task === 'inspire') {
        const count = Number(u.match(/^COUNT: (\d+)/m)?.[1] || 3);
        const q = u.match(/^QUESTION: (.*)$/m)?.[1] ?? '?';
        const items = Array.from({ length: count }, (_, i) => ({ label: `${task} ${i + 1} (${tag})`, text: `${task === 'inspire' ? 'Variation' : 'Note'} ${i + 1} for ${q}: the fog keeps a ledger, and line ${i + 1} is blank.` }));
        return `<think>The writer wants ${count} options.</think>\nHere you go:\n\`\`\`json\n${JSON.stringify({ items }, null, 1)}\n\`\`\``;
    }
    if (task === 'names') return JSON.stringify({ items: [{ label: 'Elias Thorne', text: 'plain and old, like the lamp' }, { label: 'Corin Vale', text: 'soft, with something held back' }, { label: 'Maud Harrow', text: 'short and weathered' }] });
    // Writing the card. The first message deliberately acts for the player, so the checker and the auto-fix get exercised.
    if (task === 'brief') return JSON.stringify({ brief: `Premise: a keeper and a letter (${tag}).\nTone: quiet gothic.\nPlayer: the stranger.\nNarration: third person, past tense, two short paragraphs.` });
    if (task === 'card_core') return JSON.stringify({ description: `Appearance: tall, oil-stained hands (${tag}).\n\nVoice: {{char}} speaks low and plain, in short sentences.\n\n{{char}} and {{user}}: he watches their hands.`, personality: 'Quiet, careful, guilty.', scenario: 'An hour past dark; a boat grates on the rocks.', note: '{{char}} speaks plainly and turns to tasks when cornered.' });
    if (task === 'card_opening') return JSON.stringify({ first_mes: `*The lamp leans toward the table.* (${tag})\n\nYou climb the last step and hold out the letter.` });
    if (task === 'card_examples') return JSON.stringify({ mes_example: '<START>\n{{user}}: Who are you?\n{{char}}: *He sets down the oil can.* "The keeper. Sit."' });
    if (task === 'card_lore') return JSON.stringify({ entries: [{ comment: 'Lamps', keys: ['lamp', 'ledger'], content: `A lit lamp keeps a memory (${tag}).` }, { comment: 'Corin', keys: ['Corin'], content: "Elias's drowned brother." }] });
    const book = bookReply(task, u, tag); if (book) return book;
    // A world: two calls. One place shares a keyword with a person and one person never names herself, so the checks show up.
    if (task === 'world_core') return JSON.stringify({ entries: [
        { type: 'overview', comment: 'Greymoor', content: `Greymoor is a fog-bound railway border where memories travel in glass vials (${tag}). {{user}} is a courier.` },
        { type: 'rule', comment: 'Vials', content: 'A memory in a vial fades in seven days, and the person it came from forgets it for good.' },
        { type: 'place', comment: 'Greymoor Station', keys: ['Greymoor Station', 'the platform'], content: 'Greymoor Station is the last stop before the border; Maren Holt inspects every case here.' },
        { type: 'place', comment: 'Vial Market', keys: ['Vial Market', 'stalls'], content: 'The Vial Market sells memories by the dram under the viaduct.' },
        { type: 'faction', comment: 'The Customs House', keys: ['Customs House', 'customs'], content: 'The Customs House taxes every memory that crosses; next it will close the night train.' },
    ] });
    if (task === 'world_people') return JSON.stringify({ entries: [
        { type: 'person', comment: 'Maren Holt', keys: ['Maren', 'the inspector'], content: 'Maren Holt is the night inspector. She calls everyone "Passenger".' },
        { type: 'person', comment: 'Teodor', keys: ['Teodor'], content: 'He walked into the fog a year ago.' },
        { type: 'custom', comment: 'Drams', keys: ['dram', 'drams'], content: 'A dram is one memory, the unit of trade at Greymoor.' },
        { type: 'history', comment: 'The Long Fog', keys: ['Long Fog'], content: 'The Long Fog of last winter stopped the trains for forty days.' },
        { type: 'secret', comment: 'Teodor lives', keys: ['Teodor alive', 'second vial'], content: 'Teodor is alive across the border; only Maren suspects it.' },
        { type: 'hook', comment: 'The brass case', keys: ['brass case'], content: '{{user}} carries an undeclared brass case with a warm vial in it.' },
    ] });
    if (task === 'fix') return JSON.stringify({ text: `*The lamp leans toward the table. Elias holds out one oil-stained hand.* (fixed by ${tag})\n\n"Before I take that, tell me the name on it?"` });
    // Health check: test lines and a judge that fails proactivity, so the report shows a failure.
    if (task === 'play_scripts') return JSON.stringify({ everyday: ['"Evening. Cold out there."', '*I hang my coat by the stove.*', '"How long have you kept this light?"'], conflict: ['"Give me the ledger."', '*I tear the letter in half and drop it in the stove.*', '"You can\'t keep the dead forever."'], lore_question: '"What was that about the old minister at the chapel?"', outside_question: '"Can I charge my phone somewhere?"' });
    if (task === 'lore_fix') { // the entries asked for, one for one, with keywords nobody else has
        const list = [...u.matchAll(/^\d+\. (\{.*\})$/gm)].map(m => JSON.parse(m[1]));
        return JSON.stringify({ entries: list.map(e => ({ ...e, keys: [`${e.comment} ledger`], content: `${e.content} (corrected)` })) });
    }
    if (task === 'lore_keys') return JSON.stringify({ keys: ['Rusk', 'the minister', 'chapel'] });
    if (task === 'judge') {
        const ids = [...u.matchAll(/^- "([a-z_]+)":/gm)].map(m => m[1]);
        return JSON.stringify({ answers: ids.map(id => ({ id, ok: id !== 'proactive', turn: 1, quote: id === 'proactive' ? 'Mind the draft.' : 'He looks up from the lamp.' })), worst: 'He never moves the story on.' });
    }
    if (task === 'fill') {
        const keys = (u.match(/^KEYS: (.*)$/m)?.[1] ?? '').split(',').filter(Boolean);
        return JSON.stringify({ answers: Object.fromEntries(keys.map(k => [k, k === 'name' ? 'Elias Thorne' : `Filled ${k} (${tag}): grounded in the idea above.`])) });
    }
    return `*He looks up from the lamp.* "Mind the draft." (${tag}; last user: ${String(last?.content ?? '').slice(0, 40)})`;
}

http.createServer({ keepAliveTimeout: 600000 }, (req, res) => { // a kept connection is not closed under a busy client
    let raw = '';
    req.on('data', c => raw += c);
    req.on('end', async () => {
        if (req.method === 'GET' && req.url.endsWith('/models')) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-model', object: 'model' }] }));
        }
        if (req.method === 'POST' && req.url.endsWith('/chat/completions')) {
            n++;
            let body = {};
            try { body = JSON.parse(raw); } catch { /* keep empty */ }
            fs.appendFileSync(logFile, JSON.stringify({ n, at: new Date().toISOString(), body }) + '\n');
            const text = reply(body);
            if (raw.includes('TASK: ')) await new Promise(r => setTimeout(r, Number(process.env.MOCK_DELAY ?? 700))); // time to see loading states and press Stop
            if (body.stream) {
                res.writeHead(200, { 'Content-Type': 'text/event-stream' });
                for (const piece of text.match(/.{1,12}/gs)) {
                    res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: piece } }] })}\n\n`);
                }
                res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
                return res.end('data: [DONE]\n\n');
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ id: 'x', object: 'chat.completion', model: 'mock-model', choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
        }
        res.writeHead(404); res.end();
    });
}).listen(port, '127.0.0.1', () => console.log(`mock LLM on http://127.0.0.1:${port}/v1, logging to ${logFile}`));
