#!/usr/bin/env node
// Cardsmith as an MCP server: any AI app that speaks MCP can write SillyTavern character cards and worlds
// the Cardsmith way. The AI does the writing; Cardsmith gives it the Story Bible questions, its own
// writing instructions, the checks (rules in code) and the files SillyTavern imports.
// Stdio, JSON-RPC, no dependencies. Usage: node mcp/server.mjs   (CARDSMITH_OUT=folder for saved files)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { chaptersOf } from '../chapters.js';
import { checkCard } from '../checks.js';
import { briefPrompt, corePrompt, openingPrompt, examplesPrompt, lorePrompt, creatorNotes, loreEntries, hasCjk } from '../card.js';
import { worldCorePrompt, worldPeoplePrompt, worldBook, checkWorld, TYPES } from '../world.js';
import { characterBook, cardJson, pngWithCard, cardFromPng, fileName } from '../export.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).version;
// compat.js asks SillyTavern for its lorebook entry template; on its own it uses a built-in copy.
globalThis.SillyTavern ??= { getContext: () => ({ standalone: {} }) };
const template = async () => (await import('../compat.js')).entryTemplate();

// ---------- what the tools do (pure, exported for the tests) ----------

const CARD_FIELDS = ['description', 'personality', 'scenario', 'first_mes', 'mes_example', 'note'];
const LORE = { type: 'array', description: 'Lorebook entries.', items: { type: 'object', required: ['keys', 'content'], properties: {
    comment: { type: 'string', description: 'Short title (not sent to the model).' },
    keys: { type: 'array', items: { type: 'string' }, description: 'Keywords that make SillyTavern send this entry: names, places, invented words. Never everyday words.' },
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
    if (!STEPS[step]) throw new Error(`Unknown step "${step}". Steps: ${Object.keys(STEPS).join(', ')}.`);
    const p = STEPS[step]({ answers, name, brief, core: core ?? (step === 'world_people' ? [] : {}) });
    return `${p.system}\n\n${p.user}`;
}

function normLore(lore = []) {
    return lore.map(e => ({ comment: String(e.comment ?? ''), keys: (e.keys ?? []).map(String).filter(Boolean), content: String(e.content ?? ''), constant: Boolean(e.constant), type: e.type }));
}
const report = (problems) => problems.length
    ? problems.map(p => `- ${p.level === 'error' ? 'ERROR' : 'warning'} (${p.field}): ${p.text}`).join('\n')
    : 'No problems found by the checks.';

export const cardProblems = ({ fields = {}, lore = [], answers = {} }) => checkCard({ fields, lore: normLore(lore), answers });
export const worldProblems = ({ entries = [] }) => checkWorld(normLore(entries).map(e => ({ ...e, type: TYPES[e.type] ? e.type : 'custom', constant: e.type === 'overview' || e.type === 'rule' })));

/** A free file name in the folder: "Name.png", then "Name (2).png", … */
function freePath(dir, file) {
    fs.mkdirSync(dir, { recursive: true });
    const { name, ext } = path.parse(file);
    let p = path.join(dir, file);
    for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${name} (${i})${ext}`);
    return p;
}
const outDir = (dir) => path.resolve((dir || process.env.CARDSMITH_OUT || path.join(os.homedir(), 'Downloads')).replace(/^~(?=$|[\\/])/, os.homedir()));

export async function savePng({ name, fields = {}, lore = [], answers = {}, image, out_dir }) {
    if (!String(name ?? '').trim()) throw new Error('A card needs a name.');
    const entries = normLore(lore);
    const book = characterBook(`${name} (Cardsmith)`, loreEntries(entries, await template(), { cjk: hasCjk(JSON.stringify(fields)) }));
    const card = cardJson({ name, fields, creatorNotes: creatorNotes(answers), book, cardsmith: { version: 1, answers, via: 'mcp' } });
    const picture = fs.readFileSync(image ? path.resolve(image) : path.join(ROOT, 'src-tauri/icons/128x128@2x.png'));
    const file = freePath(outDir(out_dir), fileName(name, 'png'));
    fs.writeFileSync(file, pngWithCard(picture, card));
    return { file, entries: entries.length, problems: cardProblems({ fields, lore, answers }) };
}

export async function saveWorld({ name, entries = [], out_dir }) {
    if (!String(name ?? '').trim()) throw new Error('A world needs a name.');
    const list = normLore(entries).map(e => ({ ...e, type: TYPES[e.type] ? e.type : 'custom', constant: e.type === 'overview' || e.type === 'rule' }));
    const book = worldBook(list, await template(), { cjk: hasCjk(JSON.stringify(entries)) });
    const file = freePath(outDir(out_dir), fileName(name, 'json'));
    fs.writeFileSync(file, JSON.stringify(book, null, 2));
    return { file, entries: list.length, problems: worldProblems({ entries }) };
}

// ---------- MCP ----------

export const TOOLS = [
    { name: 'story_bible_questions', description: 'The Story Bible: Cardsmith\'s chapters of questions for a character card or a world. Ask the user the ones they care about, and fill the rest yourself to fit.',
        inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['card', 'world'], default: 'card' } } },
        run: ({ kind }) => JSON.stringify(questions(kind), null, 1) },
    { name: 'writing_instructions', description: 'Cardsmith\'s own instructions for one writing step, filled in with the answers (keys from story_bible_questions). Card steps in order: brief, core (description, personality, scenario, note), opening (first_mes), examples (mes_example), lore. World steps: world_core, then world_people. Follow them and write the result yourself.',
        inputSchema: { type: 'object', required: ['step', 'answers'], properties: {
            step: { type: 'string', enum: Object.keys(STEPS) }, name: { type: 'string' }, answers: { type: 'object', description: 'Question key -> answer.' },
            brief: { type: 'string', description: 'The brief, once written (card steps after "brief").' },
            core: { description: 'Card: the core fields written so far ({description, personality, scenario, note}). World: the entries from world_core.' } } },
        run: (a) => instructions(a) },
    { name: 'check_card', description: 'Cardsmith\'s checks (rules in code) on a character card: empty fields, wrong macros, an opening that acts for the player, a description that describes the player, lorebook keys nobody types, and more. Fix every ERROR before saving.',
        inputSchema: { type: 'object', required: ['fields'], properties: { fields: FIELDS, lore: LORE, answers: { type: 'object' } } },
        run: (a) => report(cardProblems(a)) },
    { name: 'save_card_png', description: 'Save the character card as a PNG file (Character Card V2, lorebook inside), the file SillyTavern imports under Characters > Import. Runs the checks too.',
        inputSchema: { type: 'object', required: ['name', 'fields'], properties: { name: { type: 'string' }, fields: FIELDS, lore: LORE, answers: { type: 'object', description: 'Story Bible answers, kept in the card so Cardsmith can open it again.' },
            image: { type: 'string', description: 'Optional path to a PNG picture for the card.' }, out_dir: { type: 'string', description: 'Folder to save in. Default: Downloads.' } } },
        run: async (a) => { const r = await savePng(a); return `Saved ${r.file} (${r.entries} lorebook entries).\nChecks:\n${report(r.problems)}`; } },
    { name: 'read_card_png', description: 'Read the character card inside a PNG file (to improve an existing card).',
        inputSchema: { type: 'object', required: ['path'], properties: { path: { type: 'string' } } },
        run: ({ path: p }) => { const c = cardFromPng(fs.readFileSync(path.resolve(p))); if (!c) throw new Error('No character card in this PNG.'); return JSON.stringify(c.data ?? c, null, 1); } },
    { name: 'check_world', description: 'Cardsmith\'s checks on a world lorebook: the overview, how many entries are always on, thin worlds, weak keywords, entries that never name their subject.',
        inputSchema: { type: 'object', required: ['entries'], properties: { entries: WORLD_ENTRIES } },
        run: (a) => report(worldProblems(a)) },
    { name: 'save_world_json', description: 'Save a world as a SillyTavern World Info (lorebook) JSON file: overview and rules always on, rules near the latest messages, the secret held back, people that don\'t pull in other entries. Import it under World Info > Import.',
        inputSchema: { type: 'object', required: ['name', 'entries'], properties: { name: { type: 'string' }, entries: WORLD_ENTRIES, out_dir: { type: 'string', description: 'Folder to save in. Default: Downloads.' } } },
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

async function handle(msg) {
    const { method, params = {} } = msg;
    if (method === 'initialize') return { protocolVersion: params.protocolVersion || '2025-06-18', capabilities: { tools: {}, prompts: {} }, serverInfo: { name: 'cardsmith', title: 'Cardsmith', version: VERSION },
        instructions: 'Cardsmith writes SillyTavern character cards and worlds. Use the make-character or make-world prompt, or the tools in order: story_bible_questions, writing_instructions, check_card / check_world, save_card_png / save_world_json.' };
    if (method === 'ping') return {};
    if (method === 'tools/list') return { tools: TOOLS.map(({ run, ...t }) => t) };
    if (method === 'tools/call') {
        const tool = TOOLS.find(t => t.name === params.name);
        if (!tool) throw Object.assign(new Error(`Unknown tool ${params.name}`), { code: -32602 });
        try { return { content: [{ type: 'text', text: await tool.run(params.arguments ?? {}) }] }; }
        catch (e) { return { content: [{ type: 'text', text: e.message }], isError: true }; }
    }
    if (method === 'prompts/list') return { prompts: Object.entries(PROMPTS).map(([name, p]) => ({ name, description: p.description, arguments: p.arguments })) };
    if (method === 'prompts/get') {
        const p = PROMPTS[params.name];
        if (!p) throw Object.assign(new Error(`Unknown prompt ${params.name}`), { code: -32602 });
        return { description: p.description, messages: [{ role: 'user', content: { type: 'text', text: p.text(params.arguments ?? {}) } }] };
    }
    throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
}

export function serve(input = process.stdin, output = process.stdout) {
    const send = (m) => output.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
    readline.createInterface({ input }).on('line', async (line) => {
        if (!line.trim()) return;
        let msg; try { msg = JSON.parse(line); } catch { send({ id: null, error: { code: -32700, message: 'Parse error' } }); return; }
        if (msg.id === undefined) return; // a notification: nothing to answer
        try { send({ id: msg.id, result: await handle(msg) }); }
        catch (e) { send({ id: msg.id, error: { code: e.code ?? -32603, message: e.message } }); }
    });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) serve();
