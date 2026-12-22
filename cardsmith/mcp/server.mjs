#!/usr/bin/env node
// Cardsmith as an MCP server: any AI app that speaks MCP can write SillyTavern character cards and worlds
// the Cardsmith way. The AI does the writing; Cardsmith gives it the Story Bible questions, its own
// writing instructions, the checks (rules in code) and the files SillyTavern imports.
// Stdio, JSON-RPC, no dependencies. Usage: node mcp/server.mjs   (CARDSMITH_OUT=folder for saved files)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { chaptersOf } from '../chapters.js';
import { checkCard, roughTokens } from '../checks.js';
import { briefPrompt, corePrompt, openingPrompt, examplesPrompt, lorePrompt, creatorNotes, loreEntries } from '../card.js';
import { worldCorePrompt, worldPeoplePrompt, worldBook, checkWorld, TYPES } from '../world.js';
import { characterBook, cardJson, pngWithCard, cardFromPng, fileName } from '../export.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).version;
// compat.js asks SillyTavern for its lorebook entry template; on its own it uses a built-in copy.
globalThis.SillyTavern ??= { getContext: () => ({ standalone: {} }) };
const template = async () => (await import('../compat.js')).entryTemplate();

// ---------- what the tools do (pure, exported for the tests) ----------

const CARD_FIELDS = ['description', 'personality', 'scenario', 'first_mes', 'mes_example', 'note'];
const LORE = { type: 'array', description: 'Lorebook entries.', items: { type: 'object', required: ['content'], properties: {
    comment: { type: 'string', description: 'Short title (not sent to the model).' },
    keys: { type: 'array', items: { type: 'string' }, description: 'Keywords that make SillyTavern send this entry: names, places, invented words. Never everyday words. Needed unless the entry is constant.' },
    content: { type: 'string', description: '1 to 4 sentences of plain fact that name their subject.' },
    constant: { type: 'boolean', description: 'Always sent. Use rarely.' },
} } };
const WORLD_ENTRIES = { type: 'array', items: { type: 'object', required: ['type', 'content'], properties: {
    type: { type: 'string', enum: Object.keys(TYPES), description: Object.entries(TYPES).map(([k, t]) => `${k}: ${t.help}`).join(' ') },
    comment: { type: 'string' }, keys: { type: 'array', items: { type: 'string' } }, content: { type: 'string' },
} } };
const FIELDS = { type: 'object', description: 'The card text. Use {{char}} and {{user}}.', properties: Object.fromEntries(CARD_FIELDS.map(k => [k, { type: 'string' }])) };

export function questions(kind = 'card') {
    return chaptersOf(kind).map((c, i) => ({
        chapter: i + 1, name: c.name, name_zh: c.cn, about: c.sub, goes_into: c.out,
        questions: c.questions.map(q => ({ key: q.key, question: q.label, question_zh: q.cn, hint: q.hint, optional: Boolean(q.advanced) })),
    }));
}

const STEPS = {
    brief: (a) => briefPrompt(a), core: (a) => corePrompt(a), opening: (a) => openingPrompt(a), examples: (a) => examplesPrompt(a), lore: (a) => lorePrompt(a),
    world_core: (a) => worldCorePrompt(a), world_people: (a) => worldPeoplePrompt(a),
};
/** Cardsmith's own prompt for one writing step, filled with the user's answers. */
export function instructions({ step, answers = {}, name = '', brief = '', core }) {
    if (!Object.hasOwn(STEPS, step)) throw new Error(`Unknown step "${step}". Steps: ${Object.keys(STEPS).join(', ')}.`);
    const p = STEPS[step]({ answers, name, brief, core: coreOf(step, core) });
    return `${p.system}\n\n${p.user}`;
}

/** "core" as the step needs it. Apps send it as an object, a list or a JSON string; world_people gets a clean list of entries. */
function coreOf(step, core) {
    let c = core;
    if (typeof c === 'string') {
        try { c = c.trim() ? JSON.parse(c) : null; } catch { throw new Error('"core" is not valid JSON. Pass the object (card) or the entries from world_core (world).'); }
    }
    if (step === 'world_people') return normLore(c);
    return c && typeof c === 'object' && !Array.isArray(c) ? c : {};
}

const keyList = (k) => (Array.isArray(k) ? k : String(k ?? '').split(/[,，、]/)).map(x => String(x).trim()).filter(Boolean);
/** Lorebook entries as a clean list: accepts a list or {entries: [...]}, keys as a list or "a, b". */
function normLore(lore = []) {
    const list = Array.isArray(lore) ? lore : Array.isArray(lore?.entries) ? lore.entries : [];
    return list.filter(e => e && typeof e === 'object')
        .map(e => ({ comment: String(e.comment ?? ''), keys: keyList(e.keys), content: String(e.content ?? ''), constant: Boolean(e.constant), type: e.type }));
}
const worldList = (entries) => normLore(entries).map(e => ({ ...e, type: Object.hasOwn(TYPES, e.type) ? e.type : 'custom', constant: e.type === 'overview' || e.type === 'rule' }));
/** Some apps send an object or a list as a JSON string. Read it, or say so: saving an empty card instead helps nobody. */
function fromJson(args) {
    const out = { ...args };
    for (const k of ['fields', 'lore', 'entries', 'answers']) {
        if (typeof out[k] === 'string') { try { out[k] = JSON.parse(out[k]); } catch { throw new Error(`"${k}" is not valid JSON.`); } }
        if (out[k] === null) delete out[k];
        if (out[k] !== undefined && typeof out[k] !== 'object') throw new Error(`"${k}" must be ${k === 'lore' || k === 'entries' ? 'a list' : 'an object'}.`);
    }
    if (out.fields) for (const [k, v] of Object.entries(out.fields)) if (typeof v !== 'string') throw new Error(`"fields.${k}" must be text.`);
    return out;
}
const report = (problems) => problems.length
    ? problems.map(p => `- ${p.level === 'error' ? 'ERROR' : 'warning'} (${p.field}): ${p.text}`).join('\n')
    : 'No problems found by the checks.';

// The card fields sent with every message, counted the way the card screen counts them.
const ALWAYS_SENT = ['description', 'personality', 'scenario', 'note'];

export const cardProblems = ({ fields = {}, lore = [], answers = {} }) =>
    checkCard({ fields, lore: normLore(lore), answers, tokens: ALWAYS_SENT.reduce((n, k) => n + roughTokens(fields?.[k] ?? ''), 0) });
// checkWorld counts the always-on entries itself.
export const worldProblems = ({ entries = [] }) => checkWorld(worldList(entries));

// ---------- files ----------

const home = (p) => String(p).replace(/^~(?=$|[\\/])/, os.homedir());
/** Where files go: CARDSMITH_OUT, or Downloads. The AI can pick a folder inside it, never outside. */
const outRoot = () => path.resolve(home(process.env.CARDSMITH_OUT || path.join(os.homedir(), 'Downloads')));
const inside = (root, p) => { const rel = path.relative(root, p); return rel === '' || !(rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)); };
function outDir(dir) {
    const root = outRoot();
    const p = dir ? path.resolve(root, home(dir)) : root;
    if (!inside(root, p)) throw new Error(`out_dir must be a folder inside ${root}.`);
    return p;
}

/** Write a new file in the folder, never over an old one: "Name.png", then "Name (2).png", … */
function writeNew(dir, file, bytes) {
    const root = outRoot();
    fs.mkdirSync(root, { recursive: true });
    // A link inside the folder could still lead outside: check where the deepest existing folder really is.
    let have = dir; while (!fs.existsSync(have)) have = path.dirname(have);
    if (!inside(fs.realpathSync(root), fs.realpathSync(have))) throw new Error(`out_dir must be a folder inside ${root}.`);
    fs.mkdirSync(dir, { recursive: true });
    const { name, ext } = path.parse(file);
    for (let i = 1; ; i++) {
        const p = path.join(dir, i === 1 ? file : `${name} (${i})${ext}`);
        try { fs.writeFileSync(p, bytes, { flag: 'wx' }); return p; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (bytes) => { let c = 0xFFFFFFFF; for (const b of bytes) c = CRC[(c ^ b) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function pngChunk(type, data) {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0); out.write(type, 4, 'latin1'); data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
}
/** A plain 400x600 cover (SillyTavern's 2:3 shape) in a colour taken from the name, so cards made here don't all look alike. */
export function coverPng(name) {
    let h = 2166136261; for (const ch of String(name)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
    const hue = (h >>> 0) % 360, s = 0.45, l = 0.38, a = s * Math.min(l, 1 - l);
    const rgb = [0, 8, 4].map(n => { const k = (n + hue / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); });
    const W = 400, H = 600;
    const row = Buffer.alloc(1 + W * 3); for (let x = 0; x < W; x++) row.set(rgb, 1 + x * 3);
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', ihdr),
        pngChunk('IDAT', zlib.deflateSync(Buffer.concat(Array(H).fill(row)))), pngChunk('IEND', Buffer.alloc(0))]);
}

export async function savePng({ name, fields = {}, lore = [], answers = {}, image, out_dir }) {
    if (!String(name ?? '').trim()) throw new Error('A card needs a name.');
    const entries = normLore(lore);
    const book = characterBook(`${name} (Cardsmith)`, loreEntries(entries, await template()));
    const card = cardJson({ name, fields, creatorNotes: creatorNotes(answers), book, cardsmith: { version: 1, answers, via: 'mcp' } });
    const picture = image ? fs.readFileSync(path.resolve(home(image))) : coverPng(name);
    const problems = cardProblems({ fields, lore, answers }); // before writing: if this throws, no file is left behind
    const file = writeNew(outDir(out_dir), fileName(name, 'png'), pngWithCard(picture, card));
    return { file, entries: entries.length, problems };
}

export async function saveWorld({ name, entries = [], out_dir }) {
    if (!String(name ?? '').trim()) throw new Error('A world needs a name.');
    const list = worldList(entries);
    const book = worldBook(list, await template(), { name: String(name).trim() });
    const file = writeNew(outDir(out_dir), fileName(name, 'json'), JSON.stringify(book, null, 2));
    return { file, entries: list.length, problems: worldProblems({ entries }) };
}

// ---------- MCP ----------

const OUT_DIR = { type: 'string', description: 'Optional folder inside the output folder (Downloads, or CARDSMITH_OUT if set) to save in. Folders outside it are refused.' };
export const TOOLS = [
    { name: 'story_bible_questions', description: 'The Story Bible: Cardsmith\'s chapters of questions for a character card or a world. Ask the user the ones they care about, and fill the rest yourself to fit.',
        inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['card', 'world'], default: 'card' } } },
        run: ({ kind }) => JSON.stringify(questions(kind), null, 1) },
    { name: 'writing_instructions', description: 'Cardsmith\'s own instructions for one writing step, filled in with the answers (keys from story_bible_questions). Card steps in order: brief, core (description, personality, scenario, note), opening (first_mes), examples (mes_example), lore. World steps: world_core, then world_people. Follow them and write the result yourself.',
        inputSchema: { type: 'object', required: ['step', 'answers'], properties: {
            step: { type: 'string', enum: Object.keys(STEPS) }, name: { type: 'string' }, answers: { type: 'object', description: 'Question key -> answer.' },
            brief: { type: 'string', description: 'The brief, once written (card steps after "brief").' },
            core: { type: 'object', description: 'Card steps after "core": the core fields written so far, {"description", "personality", "scenario", "note"}. world_people: your world_core reply, {"entries": [...]}.' } } },
        run: (a) => instructions(a) },
    { name: 'check_card', description: 'Cardsmith\'s checks (rules in code) on a character card: empty fields, wrong macros, an opening that acts for the player, a description that describes the player, lorebook keys nobody types, and more. Fix every ERROR before saving.',
        inputSchema: { type: 'object', required: ['fields'], properties: { fields: FIELDS, lore: LORE, answers: { type: 'object' } } },
        run: (a) => report(cardProblems(a)) },
    { name: 'save_card_png', description: 'Save the character card as a PNG file (Character Card V2, lorebook inside), the file SillyTavern imports under Characters > Import. Runs the checks too.',
        inputSchema: { type: 'object', required: ['name', 'fields'], properties: { name: { type: 'string' }, fields: FIELDS, lore: LORE, answers: { type: 'object', description: 'Story Bible answers. They are saved inside the card, so they travel with it.' },
            image: { type: 'string', description: 'Optional path to a PNG picture for the card. Without one the card gets a plain cover in a colour of its own.' }, out_dir: OUT_DIR } },
        run: async (a) => { const r = await savePng(a); return `Saved ${r.file} (${r.entries} lorebook entries).\nChecks:\n${report(r.problems)}`; } },
    { name: 'read_card_png', description: 'Read the character card inside a PNG file (to improve an existing card).',
        inputSchema: { type: 'object', required: ['path'], properties: { path: { type: 'string' } } },
        run: ({ path: p }) => { const c = cardFromPng(fs.readFileSync(path.resolve(home(p)))); if (!c) throw new Error('No character card in this PNG.'); return JSON.stringify(c.data ?? c, null, 1); } },
    { name: 'check_world', description: 'Cardsmith\'s checks on a world lorebook: the overview, how many entries are always on, thin worlds, weak keywords, entries that never name their subject.',
        inputSchema: { type: 'object', required: ['entries'], properties: { entries: WORLD_ENTRIES } },
        run: (a) => report(worldProblems(a)) },
    { name: 'save_world_json', description: 'Save a world as a SillyTavern World Info (lorebook) JSON file: overview and rules always on, rules near the latest messages, the secret held back, people that don\'t pull in other entries. Import it under World Info > Import.',
        inputSchema: { type: 'object', required: ['name', 'entries'], properties: { name: { type: 'string' }, entries: WORLD_ENTRIES, out_dir: OUT_DIR } },
        run: async (a) => { const r = await saveWorld(a); return `Saved ${r.file} (${r.entries} entries).\nChecks:\n${report(r.problems)}`; } },
];

const PROMPTS = {
    'make-character': { description: 'Write a SillyTavern character card with Cardsmith, step by step.', arguments: [{ name: 'idea', description: 'One sentence: who, where, what goes wrong.', required: false }],
        text: (a) => `Help me make a SillyTavern character card with Cardsmith.${a.idea ? ` My idea: ${a.idea}` : ''}
1. Call story_bible_questions (kind "card"). Ask me only a few questions that matter most, in my language, and fill every other answer yourself so it fits.
2. For each step in order (brief, core, opening, examples, lore), call writing_instructions with the answers and what you have written so far, and follow it.
3. Call check_card and fix every ERROR (and warnings that make sense). Show me the card and let me change anything.
4. Call save_card_png and tell me where the file is and how to import it into SillyTavern (Characters > Import).` },
    'make-world': { description: 'Write a SillyTavern world (lorebook) with Cardsmith, step by step.', arguments: [{ name: 'idea', description: 'One sentence about the world.', required: false }],
        text: (a) => `Help me make a SillyTavern world (a lorebook any character can use) with Cardsmith.${a.idea ? ` My idea: ${a.idea}` : ''}
1. Call story_bible_questions (kind "world"). Ask me only a few questions that matter most, in my language, and fill the rest yourself.
2. Call writing_instructions for world_core, write those entries, then world_people (pass the core entries as "core") and write those.
3. Call check_world and fix what it finds. Show me the entries.
4. Call save_world_json and tell me where the file is and how to import it (World Info > Import, then turn it on).` },
};

// MCP versions this server speaks, newest first. Answer with the client's if we know it, else our newest.
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

async function handle(msg) {
    const { method } = msg;
    const params = msg.params && typeof msg.params === 'object' ? msg.params : {};
    if (method === 'initialize') return { protocolVersion: PROTOCOLS.includes(params.protocolVersion) ? params.protocolVersion : PROTOCOLS[0], capabilities: { tools: {}, prompts: {} }, serverInfo: { name: 'cardsmith', title: 'Cardsmith', version: VERSION },
        instructions: 'Cardsmith writes SillyTavern character cards and worlds. Use the make-character or make-world prompt, or the tools in order: story_bible_questions, writing_instructions, check_card / check_world, save_card_png / save_world_json.' };
    if (method === 'ping') return {};
    if (method === 'tools/list') return { tools: TOOLS.map(({ run, ...t }) => t) };
    if (method === 'tools/call') {
        const tool = TOOLS.find(t => t.name === params.name);
        if (!tool) throw Object.assign(new Error(`Unknown tool ${params.name}`), { code: -32602 });
        try { return { content: [{ type: 'text', text: await tool.run(fromJson(params.arguments ?? {})) }] }; }
        catch (e) { return { content: [{ type: 'text', text: e.message }], isError: true }; }
    }
    if (method === 'prompts/list') return { prompts: Object.entries(PROMPTS).map(([name, p]) => ({ name, description: p.description, arguments: p.arguments })) };
    if (method === 'prompts/get') {
        const p = Object.hasOwn(PROMPTS, params.name) ? PROMPTS[params.name] : null;
        if (!p) throw Object.assign(new Error(`Unknown prompt ${params.name}`), { code: -32602 });
        return { description: p.description, messages: [{ role: 'user', content: { type: 'text', text: p.text(params.arguments ?? {}) } }] };
    }
    throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
}

const INVALID = { id: null, error: { code: -32600, message: 'Invalid Request' } };
/** The reply to one message, or null for a notification. Never throws. */
async function answer(msg) {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return INVALID;
    if (typeof msg.method !== 'string') return 'result' in msg || 'error' in msg ? null : { ...INVALID, id: msg.id ?? null }; // a response, or nonsense
    if (msg.id === undefined) return null; // a notification: nothing to answer
    try { return { id: msg.id, result: await handle(msg) }; }
    catch (e) { return { id: msg.id, error: { code: e.code ?? -32603, message: e.message } }; }
}

export function serve(input = process.stdin, output = process.stdout) {
    const wrap = (m) => ({ jsonrpc: '2.0', ...m });
    const send = (m) => output.write(`${JSON.stringify(m)}\n`);
    // Messages end at \n only. readline also breaks lines at U+2028 and U+2029, which JSON strings may hold as they are.
    const onLine = async (line) => {
        if (!line.trim()) return;
        let msg; try { msg = JSON.parse(line); } catch { send(wrap({ id: null, error: { code: -32700, message: 'Parse error' } })); return; }
        if (!Array.isArray(msg)) { const r = await answer(msg); if (r) send(wrap(r)); return; }
        // A batch: one array with the replies to its requests (none for notifications).
        if (!msg.length) { send(wrap(INVALID)); return; }
        const replies = (await Promise.all(msg.map(answer))).filter(Boolean).map(wrap);
        if (replies.length) send(replies);
    };
    let rest = ''; input.setEncoding('utf8');
    input.on('data', (d) => { const lines = (rest + d).split('\n'); rest = lines.pop(); lines.forEach(onLine); });
    input.on('end', () => { if (rest) onLine(rest); });
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) serve();
