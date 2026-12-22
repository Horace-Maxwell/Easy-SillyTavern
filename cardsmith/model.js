// Prompts, the model call, and reading the model's JSON.
// Pure functions here take plain data so they can run under Node tests;
// only callModel() touches SillyTavern, through the context object it is given.
import { chaptersOf, QUESTIONS, WORLD_QUESTIONS } from './chapters.js';

const BASE_RULES = [
    '',
    'The writer is the author. You only offer options; they choose.',
    'Write in the language the writer is using in their answers (English if there are none).',
    'Be concrete: names, objects, places, actions. Avoid stacks of adjectives.',
    'Never describe the player\'s personality, actions or feelings; only the character and the world.',
    'The player is one person inside the story with one role. Never give the player a second role such as narrator, game master or the one who makes the character\'s choices.',
    'In scenes, the player may be present or have just arrived, but never decide what the player says, does, carries or feels beyond that. End on what the character does.',
    'Do not contradict what the writer has already decided.',
    'Reply with one JSON object and nothing else: no commentary, no code fences.',
];

const ROLE = {
    card: 'You are the editor writing in the margin of a Story Bible for a SillyTavern roleplay character card.',
    world: 'You are the editor writing in the margin of a World Bible: the setting for SillyTavern roleplay, which becomes a lorebook. Everything you write is about the world, its places, powers and people.',
};
const rules = (kind) => [ROLE[kind] ?? ROLE.card, ...BASE_RULES.slice(1)].join('\n');

/** 'world' when the answers come from the World Bible, else 'card'. */
export const kindOf = (answers) => (Object.keys(answers || {}).some(k => k.startsWith('w_')) ? 'world' : 'card');

/** The writer's answers so far, as readable text for the prompt. Empty answers are left out. */
export function bibleText(answers, name, { skipKey = null, kind = kindOf(answers) } = {}) {
    const lines = [];
    if (name?.trim()) lines.push(`${kind === 'world' ? 'World' : 'Character'} name: ${name.trim()}`);
    for (const c of chaptersOf(kind)) {
        const filled = c.questions.filter(q => q.key !== skipKey && answers[q.key]?.trim());
        if (!filled.length) continue;
        lines.push(`\n## ${c.name} (${c.sub})`);
        for (const q of filled) lines.push(`- ${q.label}: ${answers[q.key].trim()}`);
    }
    return lines.length ? lines.join('\n').trim() : '(nothing written yet)';
}

export function questionByKey(key) {
    const q = (key.startsWith('w_') ? WORLD_QUESTIONS : QUESTIONS).find(x => x.key === key);
    if (!q) throw new Error(`Unknown question ${key}`);
    return q;
}

/** For a card made from a book: where its story opens, and that the model must not add what it knows of the book. */
export const bookLine = (book) => (book?.title ? [`This character comes from the book "${book.title}", and the story opens right after its chapter "${book.chapter}". Everything known by then is in the bible. You may know the book: add no name, event or relation from it that the bible does not have, and never hint at what comes later.`, ''] : []);

/**
 * notes:   a few short margin notes that build on the current answer (or start it).
 * inspire: `count` clearly different takes on the answer, for the writer to pick one.
 */
export function suggestPrompt({ mode, key, count, answers, name, book }) {
    const q = questionByKey(key); const kind = q.kind ?? 'card';
    const ch = chaptersOf(kind)[q.chapter];
    const current = answers[key]?.trim();
    const task = mode === 'inspire'
        ? (current
            ? `Give ${count} variations of the writer's current answer. Each keeps what is strongest in it but changes one big thing (who, where, the stakes, the twist, the genre or the tone), and no two change the same thing. The label says in a few words what changed.`
            : `Give ${count} clearly different answers to this question that fit everything else in the bible. Spread them out: different directions, not small rewordings of one idea. The label names the direction in a few words.`)
        : (current
            ? `Give ${count} margin notes on the writer's current answer. Each adds one specific detail or sharpens one thing, and can be added to the answer as it is. The label is the note in a few words.`
            : `Give ${count} short starting answers to this question that fit everything else in the bible. The label is each answer in a few words.`);
    const user = [
        `TASK: ${mode}`,
        `COUNT: ${count}`,
        `QUESTION: ${ch.name} / ${q.label} (${q.hint})`,
        `CURRENT ANSWER: ${current || '(empty)'}`,
        '',
        `THE ${kind === 'world' ? 'WORLD' : 'STORY'} BIBLE SO FAR:`,
        bibleText(answers, name, { skipKey: key, kind }),
        '',
        ...bookLine(book),
        task,
        'Each "text" is what goes into the answer box: one to three sentences, written as the answer itself, not as advice.',
        `Reply exactly in this shape: {"items":[{"label":"...","text":"..."}]} with ${count} items.`,
    ].join('\n');
    return { system: rules(kind), user, maxTokens: 220 + count * 140, temperature: mode === 'inspire' ? 1 : 0.85 };
}

/**
 * Fill the empty questions of one chapter, using everything already written.
 * naming: nothing is named yet, so ask for a name along with the answers; it comes back under "name".
 */
export function fillPrompt({ chapter, answers, name, kind = 'card', book, naming = false }) {
    const ch = chaptersOf(kind)[chapter];
    const empty = ch.questions.filter(q => !answers[q.key]?.trim()); const keys = empty.map(q => q.key); if (naming && keys.length) keys.push('name');
    const user = [
        'TASK: fill',
        `KEYS: ${keys.join(',')}`,
        `CHAPTER: ${ch.name}: ${ch.sub}. It goes into the ${kind === 'world' ? 'lorebook' : 'card'} as ${ch.out}.`,
        '',
        `THE ${kind === 'world' ? 'WORLD' : 'STORY'} BIBLE SO FAR:`,
        bibleText(answers, name, { kind }),
        '',
        ...bookLine(book),
        'Answer each of these empty questions so it fits what is already written:',
        ...empty.map(q => `- "${q.key}": ${q.label} (${q.hint})`),
        ...(naming ? [`- "name": what the ${kind === 'world' ? 'world, or its main place,' : 'character'} is called. ${NAMING}`] : []),
        '',
        kind === 'world' ? 'Each answer is one to four sentences, written as the answer itself. Where a question asks for several items (places, factions, people), name each one and give it one line.' : 'Each answer is one to three sentences, written as the answer itself.',
        `Reply exactly in this shape: {"answers":{${keys.map(k => `"${k}":"..."`).join(',')}}}`,
    ].join('\n');
    return { system: rules(kind), user, maxTokens: 250 + empty.length * (kind === 'world' ? 320 : 180), temperature: 0.8, keys };
}
const NAMING = 'If the answers already use a name, that one; otherwise one that fits the place and the time and is not the first that comes to mind. The name alone, in the language of the answers.';

/** A few names to choose from, for a character or a world that has none. They come back as items: the name, and why. */
export function namesPrompt({ answers, kind = 'card', book, count = 6 }) {
    const what = kind === 'world' ? 'this world, or its main place' : 'this character';
    const user = [
        'TASK: names',
        `COUNT: ${count}`,
        `THE ${kind === 'world' ? 'WORLD' : 'STORY'} BIBLE SO FAR:`,
        bibleText(answers, '', { kind }),
        '',
        ...bookLine(book),
        `Give ${count} names for ${what}. If the answers already use a name, put that one first. The others fit the place and the time, differ from each other in sound and length, and are not the first that come to mind. In the language of the answers.`,
        'The "label" is the name alone. The "text" says in at most eight words what it suggests.',
        `Reply exactly in this shape: {"items":[{"label":"...","text":"..."}]} with ${count} items.`,
    ].join('\n');
    return { system: rules(kind), user, maxTokens: 120 + count * 50, temperature: 1 };
}
/** A name as a model gives it, without quotes or a full stop; '' when it is not one. */
export function cleanName(s) {
    const n = String(s ?? '').split('\n')[0].trim().replace(/^["'“‘「『《]+|["'”’」』》.。]+$/g, '').trim();
    return n.length <= 40 ? n : '';
}

/** Pull one JSON object out of a model reply: drops reasoning tags and code fences, fixes common slips. */
export function readJson(raw) {
    let s = String(raw ?? '');
    s = s.replace(/<(think|thinking|reasoning)>[\s\S]*?(?:<\/\1>|$)/gi, '');
    s = s.replace(/```(?:json)?/gi, '');
    const a = s.indexOf('{'); const b = s.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('The model did not reply with JSON.');
    s = s.slice(a, b + 1);
    try { return JSON.parse(s); } catch { /* try the repairs below */ }
    const repair = (t) => escapeBreaksInStrings(t).replace(/,\s*([}\]])/g, '$1');
    // Chinese text quotes speech with “…” inside strings, so only touch curly quotes as a last resort,
    // and then only where they stand in for JSON's own quotes.
    try { return JSON.parse(repair(s)); } catch { /* curly quotes used as JSON quotes? */ }
    return JSON.parse(repair(curlyQuotesOutsideStrings(s)));
}

/** Turn “ ” into " only where they open or close a JSON string, never inside one. */
function curlyQuotesOutsideStrings(s) {
    let out = ''; let open = ''; let esc = false;
    const chars = [...s];
    // A ” closes a “-opened JSON string only where JSON goes on (: , } ] or the end); otherwise it ends a quote in the text.
    const closes = (i) => /^[:,}\]]?$/.test(chars.slice(i + 1).join('').match(/\S/)?.[0] ?? '');
    chars.forEach((ch, i) => {
        if (open) {
            if (esc) { esc = false; out += ch; return; }
            if (ch === '\\') { esc = true; out += ch; return; }
            if (open === '"' && ch === '"') { open = ''; out += '"'; return; }
            if (open === '“' && ch === '”' && closes(i)) { open = ''; out += '"'; return; }
            // Inside a curly-quoted string, a plain " would end it early.
            out += open === '“' && ch === '"' ? '\\"' : ch;
        } else if (ch === '"' || ch === '“' || ch === '”') { open = ch === '"' ? '"' : '“'; out += '"'; } else out += ch;
    });
    return out;
}

/** Models often put real line breaks inside JSON strings; escape those, leave the rest alone. */
function escapeBreaksInStrings(s) {
    let out = ''; let inStr = false; let esc = false;
    for (const ch of s) {
        if (inStr) {
            if (esc) { esc = false; out += ch; continue; }
            if (ch === '\\') { esc = true; out += ch; continue; }
            if (ch === '"') inStr = false;
            out += ch === '\n' ? '\\n' : ch === '\r' ? '' : ch === '\t' ? '\\t' : ch;
        } else {
            if (ch === '"') inStr = true;
            out += ch;
        }
    }
    return out;
}

export function readItems(raw, count) {
    const j = readJson(raw);
    const list = Array.isArray(j) ? j : (j.items ?? j.notes ?? j.variations ?? []);
    const items = list
        .map(x => typeof x === 'string' ? { label: x.slice(0, 60), text: x } : { label: String(x.label ?? x.title ?? '').trim(), text: String(x.text ?? x.answer ?? '').trim() })
        .filter(x => x.text);
    if (!items.length) throw new Error('The model replied, but with no usable options.');
    return items.slice(0, count).map(x => ({ label: x.label || x.text.slice(0, 60), text: x.text }));
}

export function readAnswers(raw, keys) {
    const j = readJson(raw);
    const src = j.answers ?? j;
    const out = {};
    for (const k of keys) {
        const v = src[k] ?? src[k.split('.')[1]];
        if (typeof v === 'string' && v.trim()) out[k] = v.trim();
    }
    if (!Object.keys(out).length) throw new Error('The model replied, but filled none of the blanks.');
    return out;
}

/**
 * Ask the model, using whatever connection the user has set up in SillyTavern.
 * Chat completion: our own temperature and length, no chat preset.
 * Text completion: generateRaw, which applies the user's instruct template; samplers follow their preset.
 */
export async function callModel(ctx, { system, user, maxTokens, temperature }, signal) {
    if (ctx.cardsmithCall) return await ctx.cardsmithCall({ system, user, maxTokens, temperature }, signal); // standalone
    if (ctx.mainApi === 'openai') {
        const s = ctx.chatCompletionSettings;
        const send = (max) => ctx.ChatCompletionService.processRequest({
            stream: false,
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
            model: ctx.getChatCompletionModel(s),
            chat_completion_source: s.chat_completion_source,
            custom_url: s.custom_url,
            reverse_proxy: s.reverse_proxy || undefined,
            proxy_password: s.proxy_password || undefined,
            max_tokens: max,
            temperature,
        }, {}, true, signal);
        let res = await send(maxTokens);
        // A thinking model can spend the whole limit thinking: one more go with room to finish.
        if (!String(res?.content ?? '').trim() && res?.reasoning && maxTokens && maxTokens < 8192) res = await send(Math.min(Math.max(maxTokens * 3, 4096), 8192)).catch(e => { if (signal?.aborted) throw e; return res; });
        const content = res?.content ?? '';
        // A thinking model (deepseek-reasoner, R1, QwQ…) can spend the whole limit thinking and answer nothing.
        if (!String(content).trim()) throw new Error(res?.reasoning ? 'The model used all its tokens thinking and gave no answer. Pick a model that does not think first (for DeepSeek: deepseek-chat).' : 'The model gave an empty answer. If it is a thinking model, pick one that does not think first.');
        return content;
    }
    // Text completion goes through SillyTavern's own generation: Stop has to stop that too.
    const stop = () => ctx.stopGeneration?.();
    signal?.addEventListener('abort', stop, { once: true });
    try {
        const out = await ctx.generateRaw({ prompt: user, systemPrompt: system, responseLength: maxTokens });
        if (signal?.aborted) throw new Error('Stopped.');
        return out;
    } finally { signal?.removeEventListener('abort', stop); }
}

/** callModel + parse; on a reply that will not parse, asks once more with a reminder. */
export async function askJson(ctx, prompt, parse, signal) {
    const first = await callModel(ctx, prompt, signal);
    try { return parse(first); } catch (e) {
        if (signal?.aborted) throw e;
        const retry = { ...prompt, user: `${prompt.user}\n\nYour previous reply could not be read as JSON. Reply with the JSON object only.` };
        return parse(await callModel(ctx, retry, signal));
    }
}
