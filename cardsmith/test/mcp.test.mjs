import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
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
function client(server = 'mcp/server.mjs') {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'cardsmith-mcp-'));
    const p = spawn(process.execPath, [server], { env: { ...process.env, CARDSMITH_OUT: out } });
    let buf = ''; const waiting = new Map(); const rawWaiting = []; let id = 0;
    p.stdout.on('data', d => {
        buf += d; let i;
        while ((i = buf.indexOf('\n')) >= 0) {
            const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
            const w = !Array.isArray(m) && waiting.get(m.id);
            if (w) { waiting.delete(m.id); w(m); } else rawWaiting.shift()?.(m);
        }
    });
    const call = (method, params) => new Promise(r => { const n = ++id; waiting.set(n, r); p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`); });
    // Sends a line as is and waits for the next reply that isn't to a call().
    const raw = (line) => new Promise(r => { rawWaiting.push(r); p.stdin.write(`${line}\n`); });
    return { call, raw, out, close: () => { p.kill(); fs.rmSync(out, { recursive: true, force: true }); }, notify: (method) => p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`) };
}
const text = (r) => r.result.content[0].text;
const tool = (c, name, args) => c.call('tools/call', { name, arguments: args });

test('an MCP client can list the tools and prompts and make a card and a world', async () => {
    const c = client();
    try {
        const init = await c.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
        assert.equal(init.result.serverInfo.name, 'cardsmith');
        assert.equal(init.result.protocolVersion, '2025-06-18');
        assert.ok(init.result.capabilities.tools && init.result.capabilities.prompts);
        c.notify('notifications/initialized');
        const tools = (await c.call('tools/list')).result.tools.map(t => t.name);
        assert.deepEqual(tools, ['story_bible_questions', 'writing_instructions', 'check_card', 'save_card_png', 'read_card_png', 'check_world', 'save_world_json']);
        assert.deepEqual((await c.call('prompts/list')).result.prompts.map(p => p.name), ['make-character', 'make-world']);
        assert.match((await c.call('prompts/get', { name: 'make-world', arguments: { idea: 'A fog town' } })).result.messages[0].content.text, /A fog town[\s\S]*save_world_json/);

        const qs = JSON.parse(text(await tool(c, 'story_bible_questions', { kind: 'world' })));
        assert.equal(qs.length, 10); assert.ok(qs[0].questions[0].key.startsWith('w_'));
        const how = text(await tool(c, 'writing_instructions', { step: 'core', name: 'Maren Holt', answers: { 'spark.idea': 'A night customs inspector.' }, brief: 'Noir.' }));
        assert.match(how, /card_core[\s\S]*A night customs inspector/); assert.match(how, /"description"/);

        const bad = text(await tool(c, 'check_card', { fields: { ...fields, first_mes: '' } }));
        assert.match(bad, /ERROR \(first_mes\)/);
        const saved = text(await tool(c, 'save_card_png', { name: 'Maren Holt', fields, lore }));
        const png = path.join(c.out, 'Maren Holt.png');
        assert.match(saved, /Saved .*Maren Holt\.png \(1 lorebook entries\)/);
        const card = cardFromPng(fs.readFileSync(png));
        assert.equal(card.spec, 'chara_card_v2'); assert.equal(card.data.name, 'Maren Holt');
        assert.equal(card.data.character_book.entries[0].keys[0], 'Locker 14');
        assert.equal(card.data.extensions.depth_prompt.prompt, 'Speaks in short, formal sentences.');
        await tool(c, 'save_card_png', { name: 'Maren Holt', fields });
        assert.ok(fs.existsSync(path.join(c.out, 'Maren Holt (2).png')), 'never overwrites a file');
        assert.match(text(await tool(c, 'read_card_png', { path: png })), /Greymoor Station/);

        assert.match(text(await tool(c, 'check_world', { entries: world })), /Only 2 entries trigger on keywords/);
        await tool(c, 'save_world_json', { name: 'Greymoor', entries: world });
        const file = JSON.parse(fs.readFileSync(path.join(c.out, 'Greymoor.json'), 'utf8'));
        const book = Object.values(file.entries);
        assert.equal(file.name, 'Greymoor');
        assert.equal(book.filter(e => e.constant).length, 2);
        assert.ok(book.some(e => e.position === 4 && e.depth === 3) && book.some(e => e.delay > 0));

        const err = await tool(c, 'save_world_json', { name: '', entries: world });
        assert.equal(err.result.isError, true);
        assert.equal((await c.call('nope')).error.code, -32601);
    } finally { c.close(); }
});

test('every tool schema property says its type', async () => {
    const c = client();
    try {
        const missing = [];
        const walk = (s, at) => {
            if (!s || typeof s !== 'object') return;
            if (!s.type) missing.push(at);
            for (const [k, v] of Object.entries(s.properties ?? {})) walk(v, `${at}.${k}`);
            if (s.items) walk(s.items, `${at}[]`);
        };
        for (const t of (await c.call('tools/list')).result.tools) walk(t.inputSchema, t.name);
        assert.deepEqual(missing, []);
    } finally { c.close(); }
});

test('writing_instructions works for every step, whatever shape "core" comes in', async () => {
    const c = client();
    try {
        const answers = { 'spark.idea': 'A night customs inspector.', w_name: 'Greymoor' };
        const core = { description: 'Maren Holt inspects night trains.', personality: 'Dry.', scenario: 'Greymoor Station.', note: 'Short sentences.' };
        for (const step of ['brief', 'core', 'opening', 'examples', 'lore', 'world_core']) {
            const r = await tool(c, 'writing_instructions', { step, name: 'Maren Holt', answers, brief: 'Noir.', core });
            assert.notEqual(r.result.isError, true, `${step}: ${text(r)}`);
            assert.ok(text(r).length > 200, step);
        }
        assert.match(text(await tool(c, 'writing_instructions', { step: 'opening', name: 'Maren Holt', answers, core: JSON.stringify(core) })), /Maren Holt inspects night trains/);

        // world_people gets what world_core asked for: {"entries": [...]}, with an overview and a rule that have no keys.
        const coreEntries = [
            { type: 'overview', comment: 'Greymoor', content: 'Greymoor is a fog-bound border town.' },
            { type: 'rule', comment: 'Memory', keys: [], content: 'A drawn memory is gone for good.' },
            { type: 'place', comment: 'Vial Market', keys: ['Vial Market'], content: 'The Vial Market sits under the viaduct.' },
        ];
        for (const shape of [{ entries: coreEntries }, coreEntries, JSON.stringify({ entries: coreEntries }), JSON.stringify(coreEntries), undefined]) {
            const r = await tool(c, 'writing_instructions', { step: 'world_people', name: 'Greymoor', answers, core: shape });
            assert.notEqual(r.result.isError, true, text(r));
            assert.match(text(r), /world_people/);
            if (shape) assert.match(text(r), /Vial Market/);
        }
        const bad = await tool(c, 'writing_instructions', { step: 'world_people', answers, core: '{not json' });
        assert.equal(bad.result.isError, true);
        const odd = await tool(c, 'writing_instructions', { step: 'toString', answers });
        assert.equal(odd.result.isError, true); assert.match(text(odd), /Unknown step/);
    } finally { c.close(); }
});

test('the checks count tokens, files stay inside the output folder, and cards get their own cover', async () => {
    const c = client();
    try {
        assert.match(text(await tool(c, 'check_card', { fields: { ...fields, description: `Maren Holt ${'is very tired. '.repeat(700)}` } })), /about \d+ tokens/);
        // An always-on entry with no keys is fine.
        assert.doesNotMatch(text(await tool(c, 'check_card', { fields, lore: [{ comment: 'Station', constant: true, content: 'Greymoor Station never closes.' }] })), /ERROR/);

        assert.match(text(await tool(c, 'save_world_json', { name: 'Greymoor', entries: world, out_dir: 'worlds/fog' })), /Saved /);
        assert.ok(fs.existsSync(path.join(c.out, 'worlds', 'fog', 'Greymoor.json')));
        for (const out_dir of ['..', '../elsewhere', os.tmpdir(), '~']) {
            const r = await tool(c, 'save_world_json', { name: 'Greymoor', entries: world, out_dir });
            assert.equal(r.result.isError, true, out_dir); assert.match(text(r), /inside/);
        }

        await tool(c, 'save_card_png', { name: 'Con', fields });
        const a = fs.readFileSync(path.join(c.out, '_Con.png'));
        await tool(c, 'save_card_png', { name: 'Teodor', fields });
        const b = fs.readFileSync(path.join(c.out, 'Teodor.png'));
        for (const png of [a, b]) assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [400, 600]);
        const pixel = (png) => { const i = png.indexOf('IDAT'); return [...zlib.inflateSync(png.subarray(i + 4, i + 4 + png.readUInt32BE(i - 4))).subarray(1, 4)]; };
        assert.notDeepEqual(pixel(a), pixel(b), 'different names, different covers');
        assert.equal(cardFromPng(b).data.name, 'Teodor');
    } finally { c.close(); }
});

test('the server survives odd messages and answers batches and version requests', async () => {
    const c = client();
    try {
        assert.equal((await c.raw('null')).error.code, -32600);
        assert.equal((await c.raw('"hello"')).error.code, -32600);
        assert.equal((await c.raw('{nope')).error.code, -32700);
        assert.equal((await c.raw('[]')).error.code, -32600);
        const batch = await c.raw(JSON.stringify([{ jsonrpc: '2.0', id: 'a', method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 'b', method: 'tools/list' }]));
        assert.ok(Array.isArray(batch)); assert.deepEqual(batch.map(m => m.id), ['a', 'b']);
        assert.ok(batch[1].result.tools.length);
        assert.equal((await c.call('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25');
        assert.equal((await c.call('initialize', { protocolVersion: '2024-11-05' })).result.protocolVersion, '2024-11-05');
        assert.equal((await c.call('prompts/get', { name: 'toString' })).error.code, -32602);
        assert.equal((await c.call('ping')).result && 'still running', 'still running');
    } finally { c.close(); }
});

test('objects and lists sent as JSON strings are read, and nonsense is refused before a file is written', async () => {
    const c = client();
    try {
        const saved = await tool(c, 'save_card_png', { name: 'Maren Holt', fields: JSON.stringify(fields), lore: JSON.stringify(lore) });
        assert.match(text(saved), /Saved .*\(1 lorebook entries\)/);
        assert.equal(cardFromPng(fs.readFileSync(path.join(c.out, 'Maren Holt.png'))).data.description, fields.description);
        await tool(c, 'save_world_json', { name: 'Greymoor', entries: JSON.stringify(world) });
        assert.equal(Object.keys(JSON.parse(fs.readFileSync(path.join(c.out, 'Greymoor.json'), 'utf8')).entries).length, world.length);
        const before = fs.readdirSync(c.out).length;
        for (const bad of [{ fields: '{not json' }, { fields: 'plain text' }, { fields: { description: { a: 1 } } }, { fields, lore: 7 }]) {
            const r = await tool(c, 'save_card_png', { name: 'Bad', ...bad });
            assert.equal(r.result.isError, true, JSON.stringify(bad));
        }
        assert.equal(fs.readdirSync(c.out).length, before, 'nothing was written');
    } finally { c.close(); }
});

test('a line separator inside a string does not cut the message in two, and responses get no answer', async () => {
    const c = client();
    try {
        const r = await tool(c, 'save_card_png', { name: 'Lines', fields: { ...fields, scenario: 'One\u2028two\u2029three' } });
        assert.match(text(r), /Saved /);
        assert.equal(cardFromPng(fs.readFileSync(path.join(c.out, 'Lines.png'))).data.scenario, 'One\u2028two\u2029three');
        // A response to a request the server never made: the next reply must be the one to tools/list.
        const next = c.raw('{"jsonrpc":"2.0","id":99,"result":{}}\n{"jsonrpc":"2.0","id":"after","method":"tools/list"}');
        assert.equal((await next).id, 'after');
    } finally { c.close(); }
});

test('the server starts through a symlink too, the way npx and package managers run it', { skip: process.platform === 'win32' }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cardsmith-link-'));
    fs.symlinkSync(path.resolve('mcp/server.mjs'), path.join(dir, 'cardsmith-mcp'));
    const c = client(path.join(dir, 'cardsmith-mcp'));
    try { assert.equal((await c.call('initialize', { protocolVersion: '2025-06-18' })).result.serverInfo.name, 'cardsmith'); }
    finally { c.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
