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

/**
 * Pull the JSON out of a model reply: drops reasoning and code fences, fixes common slips, skips prose around it.
 * list: a top-level array is expected, so give it as it is (else an array of one object counts as that object).
 * partial: when the reply was cut off, give the complete items it has, marked with `cut`.
 * An error for a reply that was cut off carries `cut: true`: asking again needs more room, not a reminder.
 */
export function readJson(raw, { list = false, partial = false } = {}) {
    let s = String(raw ?? '');
    const thinking = /<(think|thinking|reasoning)>(?![\s\S]*<\/\1>)/i.test(s);
    s = s.replace(/<(think|thinking|reasoning)>[\s\S]*?(?:<\/\1>|$)/gi, '');
    // Some services leave out the opening tag: everything up to the closing one is thinking too.
    const end = /^[\s\S]*<\/(?:think|thinking|reasoning)>/i.exec(s); if (end) s = s.slice(end[0].length);
    s = s.replace(/```(?:json)?/gi, '');
    const none = (cut) => Object.assign(new Error('The model did not reply with JSON.'), { cut });
    const starts = [...s.matchAll(/[{[]/g)].map(m => m.index).slice(0, 200);
    if (!starts.length) throw none(thinking);
    const repair = (t) => escapeBreaksInStrings(t).replace(/,\s*([}\]])/g, '$1');
    const parse = (t) => {
        // Chinese text quotes speech with “…” inside strings, so only touch curly quotes as a last resort,
        // and then only where they stand in for JSON's own quotes.
        for (const fix of [x => x, repair, x => repair(curlyQuotesOutsideStrings(x))]) {
            try { const v = JSON.parse(fix(t)); if (v && typeof v === 'object') return v; } catch { /* the next repair */ }
        }
        return null;
    };
    const give = (v) => (!list && Array.isArray(v) && v.length === 1 && v[0] && typeof v[0] === 'object' ? v[0] : v);

    // All of it, from the first bracket to the last; then from the first brace.
    const brace = s.indexOf('{');
    for (const [from, to] of [[starts[0], Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'))], [brace, s.lastIndexOf('}')]]) {
        const v = from >= 0 && to > from ? parse(s.slice(from, to + 1)) : null;
        if (v) return give(v);
    }
    // Prose with brackets of its own around it ({{char}}, [1]): the pieces that close, and of those the ones that parse.
    // What is inside a piece that does not parse is never used: one bad entry would silently stand for the whole list.
    const found = []; let past = -1; let open = -1; let broken = false;
    for (const at of starts) {
        if (at < past) continue;
        const to = closing(s, at);
        if (to < 0) { if (open < 0) open = at; continue; }
        past = to;
        const v = parse(s.slice(at, to + 1));
        if (v) found.push(v); else if (/^[{[]\s*(?:[{[]\s*)*["“]/.test(s.slice(at, to))) broken = true;
    }
    // As many brackets closed as opened: not cut off, but a stray quote in the text (身高5"8) hides where strings end.
    if (open >= 0) { const n = (c) => s.slice(open).split(c).length; broken ||= n('{') === n('}') && n('[') === n(']'); }
    if (broken) throw none(false);
    // A bracket that never closes: the reply stopped in the middle, and what does close is only a part of it.
    if (open >= 0) {
        const v = partial ? parse(wholeItems(s.slice(open))) : null;
        if (v) return Object.defineProperty(v, 'cut', { value: true });
        throw none(true);
    }
    const objects = found.filter(v => !Array.isArray(v) || v.some(x => x && typeof x === 'object'));
    // One object after another, without a list around them, is still a list. Two answers where one was asked for: ask again.
    if (list && objects.length > 1) return objects.flat();
    if (objects.length > 1 || !found.length) throw none(false);
    return give(objects[0] ?? found[0]);
}

/** Where the bracket at `from` closes, not counting brackets inside strings; -1 when it never does. */
function closing(s, from) {
    let depth = 0; let inStr = false;
    for (let i = from; i < s.length; i++) {
        const c = s[i];
        if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; } else if (c === '"') inStr = true;
        else if (c === '{' || c === '[') depth++;
        else if ((c === '}' || c === ']') && --depth === 0) return i;
    }
    return -1;
}

/** JSON that stops in the middle: everything up to the last complete object of a list, with the open brackets closed. */
function wholeItems(s) {
    const open = []; let inStr = false; let out = '';
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; continue; }
        if (c === '"') inStr = true;
        else if (c === '{' || c === '[') open.push(c === '{' ? '}' : ']');
        else if (c === '}' || c === ']') { open.pop(); if (c === '}' && open.at(-1) === ']' && open.length <= 2) out = s.slice(0, i + 1) + [...open].reverse().join(''); }
    }
    return out;
}

/**
 * A text field as text. Models sometimes answer with a list of lines, or with an object of headings,
 * where a string was asked for: that is still their answer.
 */
export function asText(v) {
    if (typeof v === 'string') return v.trim();
    if (typeof v === 'number') return String(v);
    if (Array.isArray(v)) return v.map(asText).filter(Boolean).join('\n');
    if (v && typeof v === 'object') return Object.entries(v).map(([k, x]) => [k, asText(x)]).filter(([, x]) => x).map(([k, x]) => `${k}: ${x}`).join('\n');
    return '';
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
    const j = readJson(raw, { list: true });
    const list = Array.isArray(j) ? (Array.isArray(j[0]?.items) ? j[0].items : j) : (j.items ?? j.notes ?? j.variations ?? []);
    const items = (Array.isArray(list) ? list : [])
        .map(x => typeof x === 'string' ? { label: x.slice(0, 60), text: x } : { label: asText(x?.label ?? x?.title), text: asText(x?.text ?? x?.answer) })
        .filter(x => x.text);
    if (!items.length) throw new Error('The model replied, but with no usable options.');
    return items.slice(0, count).map(x => ({ label: x.label || x.text.slice(0, 60), text: x.text }));
}

export function readAnswers(raw, keys) {
    const j = readJson(raw);
    const src = j.answers ?? j;
    const out = {};
    for (const k of keys) {
        const v = asText(src[k] ?? src[k.split('.')[1]]);
        if (v) out[k] = v;
    }
    if (!Object.keys(out).length) throw new Error('The model replied, but filled none of the blanks.');
    return out;
}

/** Text without halves of an emoji or a rare character, left where a text was cut: some services refuse the whole request over one. */
const whole = (s) => String(s ?? '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');

// What a request says about where it goes, as opposed to how the model should write.
const WHERE = /^(?:chat_completion_source|reverse_proxy|proxy_password|custom_(?!prompt_format).+|additional_parameters|azure_.+|vertexai_.+|\w+_endpoint|workers_ai_account_id|provider|quantizations|allow_fallbacks|use_fallback|middleout|nanogpt_.+)$/;

/**
 * The part of a chat request that depends on the user's service and model: its address and account settings,
 * what the length limit is called, and whether a temperature is allowed (OpenAI's o series, GPT-5 and others refuse one).
 * SillyTavern knows all that and changes it with every new model, so its own request is asked; the samplers and
 * the preset in it are not used. When it cannot be asked, the plain fields every version has.
 */
async function connection(ctx, s, model, messages) {
    try {
        const build = ctx.createGenerationParameters ?? (await import('/scripts/openai.js')).createGenerationParameters;
        // It also asks the user whether their proxy may be used, the first time.
        const own = (await build(s, model, 'quiet', structuredClone(messages))).generate_data;
        return {
            fields: Object.fromEntries(Object.entries(own).filter(([k, v]) => WHERE.test(k) && v !== undefined)),
            messages: Array.isArray(own.messages) && own.messages.length ? own.messages : messages,
            limit: 'max_completion_tokens' in own ? 'max_completion_tokens' : 'max_tokens',
            temperature: own.temperature !== undefined,
        };
    } catch (e) {
        if (/^Proxy connection denied/.test(e?.message)) throw e;
        return {
            fields: { chat_completion_source: s.chat_completion_source, custom_url: s.custom_url, reverse_proxy: s.reverse_proxy || undefined, proxy_password: s.proxy_password || undefined },
            messages, limit: 'max_tokens', temperature: true,
        };
    }
}

/**
 * Ask the model, using whatever connection the user has set up in SillyTavern.
 * Chat completion: our own temperature and length, no chat preset.
 * Text completion: generateRaw, which applies the user's instruct template; samplers follow their preset.
 */
export async function callModel(ctx, { system, user, maxTokens, temperature }, signal) {
    [system, user] = [system, user].map(whole);
    if (ctx.cardsmithCall) return await ctx.cardsmithCall({ system, user, maxTokens, temperature }, signal); // standalone
    if (ctx.mainApi === 'openai') {
        const s = ctx.chatCompletionSettings; const model = ctx.getChatCompletionModel(s);
        const to = await connection(ctx, s, model, [{ role: 'system', content: system }, { role: 'user', content: user }]);
        if (signal?.aborted) throw new Error('Stopped.');
        const send = (max) => ctx.ChatCompletionService.processRequest({
            ...to.fields, stream: false, messages: to.messages, model, [to.limit]: max, ...(to.temperature ? { temperature } : {}),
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

/**
 * callModel + parse; on a reply that will not parse, asks once more with a reminder. A reply that was cut off
 * gets twice the room instead: the same limit would cut it off at the same place.
 * parse(raw, {last}): last is true for the second reply, when what can be read of it is better than nothing.
 */
export async function askJson(ctx, prompt, parse, signal) {
    const first = await callModel(ctx, prompt, signal);
    try { return parse(first, { last: false }); } catch (e) {
        if (signal?.aborted) throw e;
        const room = e.cut && prompt.maxTokens ? Math.max(prompt.maxTokens, Math.min(prompt.maxTokens * 2, 8192)) : prompt.maxTokens;
        const retry = { ...prompt, user: `${prompt.user}\n\nYour previous reply could not be read as JSON. Reply with the JSON object only${e.cut ? ', and keep it short enough to finish' : ''}.` };
        const again = await callModel(ctx, { ...retry, maxTokens: room }, signal).catch(x => {
            // Some models refuse a limit above 4096.
            if (signal?.aborted || room === prompt.maxTokens || !/\b400\b|bad request|token/i.test(x?.message) || /\b429\b|rate.?limit|too many requests/i.test(x.message)) throw x;
            return callModel(ctx, retry, signal);
        });
        return parse(again, { last: true });
    }
}
