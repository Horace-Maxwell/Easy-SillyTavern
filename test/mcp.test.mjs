import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { cardFromPng } from '../export.js';

const fields = {
    description: 'Maren Holt is the night-shift customs inspector at Greymoor Station. She lives by the manifest.',
    personality: 'Formal, dry, observant.', scenario: 'Greymoor Station, 2:14 a.m. The last passenger is in her booth.',
    first_mes: '*Maren holds the vial up to the lamp.* "Where did you get this?"', mes_example: '<START>\n{{user}}: Hello.\n{{char}}: "Manifest first."',
    note: 'Speaks in short, formal sentences.',
};
const lore = [{ comment: 'Locker 14', keys: ['Locker 14'], content: 'Locker 14 at Greymoor Station holds a forged stamp.' }];
const world = [
    { type: 'overview', comment: 'Greymoor', keys: [], content: 'Greymoor is a fog-bound railway border town where memories are sealed in vials.' },
    { type: 'rule', comment: 'How memory works', keys: [], content: 'A drawn memory is gone from its owner for good.' },
    { type: 'place', comment: 'Vial Market', keys: ['Vial Market'], content: 'The Vial Market sits under the viaduct.' },
    { type: 'secret', comment: 'Teodor', keys: ['Teodor'], content: 'Teodor is alive and works for the smugglers.' },
];

// Talks to the real server over stdio, the way an AI app does.
function client() {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'cardsmith-mcp-'));
    const p = spawn(process.execPath, ['mcp/server.mjs'], { env: { ...process.env, CARDSMITH_OUT: out } });
    let buf = ''; const waiting = new Map(); let id = 0;
    p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(m.id)?.(m); } });
    const call = (method, params) => new Promise(r => { const n = ++id; waiting.set(n, r); p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`); });
    return { call, out, close: () => { p.kill(); fs.rmSync(out, { recursive: true, force: true }); }, notify: (method) => p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`) };
}
const text = (r) => r.result.content[0].text;

test('an MCP client can list the tools and prompts and make a card and a world', async () => {
    const c = client();
    try {
        const init = await c.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
        assert.equal(init.result.serverInfo.name, 'cardsmith');
        assert.ok(init.result.capabilities.tools && init.result.capabilities.prompts);
        c.notify('notifications/initialized');
        const tools = (await c.call('tools/list')).result.tools.map(t => t.name);
        assert.deepEqual(tools, ['story_bible_questions', 'writing_instructions', 'check_card', 'save_card_png', 'read_card_png', 'check_world', 'save_world_json']);
        assert.deepEqual((await c.call('prompts/list')).result.prompts.map(p => p.name), ['make-character', 'make-world']);
        assert.match((await c.call('prompts/get', { name: 'make-world', arguments: { idea: 'A fog town' } })).result.messages[0].content.text, /A fog town[\s\S]*save_world_json/);

        const qs = JSON.parse(text(await c.call('tools/call', { name: 'story_bible_questions', arguments: { kind: 'world' } })));
        assert.equal(qs.length, 10); assert.ok(qs[0].questions[0].key.startsWith('w_'));
        const how = text(await c.call('tools/call', { name: 'writing_instructions', arguments: { step: 'core', name: 'Maren Holt', answers: { 'spark.idea': 'A night customs inspector.' }, brief: 'Noir.' } }));
        assert.match(how, /card_core[\s\S]*A night customs inspector/); assert.match(how, /"description"/);

        const bad = text(await c.call('tools/call', { name: 'check_card', arguments: { fields: { ...fields, first_mes: '' } } }));
        assert.match(bad, /ERROR \(first_mes\)/);
        const saved = text(await c.call('tools/call', { name: 'save_card_png', arguments: { name: 'Maren Holt', fields, lore } }));
        const png = path.join(c.out, 'Maren Holt.png');
        assert.match(saved, /Saved .*Maren Holt\.png \(1 lorebook entries\)/);
        const card = cardFromPng(fs.readFileSync(png));
        assert.equal(card.spec, 'chara_card_v2'); assert.equal(card.data.name, 'Maren Holt');
        assert.equal(card.data.character_book.entries[0].keys[0], 'Locker 14');
        assert.equal(card.data.extensions.depth_prompt.prompt, 'Speaks in short, formal sentences.');
        await c.call('tools/call', { name: 'save_card_png', arguments: { name: 'Maren Holt', fields } });
        assert.ok(fs.existsSync(path.join(c.out, 'Maren Holt (2).png')), 'never overwrites a file');
        assert.match(text(await c.call('tools/call', { name: 'read_card_png', arguments: { path: png } })), /Greymoor Station/);

        assert.match(text(await c.call('tools/call', { name: 'check_world', arguments: { entries: world } })), /Only 2 entries trigger on keywords/);
        await c.call('tools/call', { name: 'save_world_json', arguments: { name: 'Greymoor', entries: world } });
        const book = Object.values(JSON.parse(fs.readFileSync(path.join(c.out, 'Greymoor.json'), 'utf8')).entries);
        assert.equal(book.filter(e => e.constant).length, 2);
        assert.ok(book.some(e => e.position === 4 && e.depth === 3) && book.some(e => e.delay === 5));

        const err = await c.call('tools/call', { name: 'save_world_json', arguments: { name: '', entries: world } });
        assert.equal(err.result.isError, true);
        assert.equal((await c.call('nope')).error.code, -32601);
    } finally { c.close(); }
});
