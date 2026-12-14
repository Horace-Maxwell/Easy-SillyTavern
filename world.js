// World Bible -> a SillyTavern lorebook (World Info) file. Pure: prompts, parsing, assembly, checks.
import { bibleText, readJson } from './model.js';
import { answersZh } from './card.js';
import { checkLore } from './checks.js';

// What each kind of entry is for, and how SillyTavern should insert it.
export const TYPES = {
    overview: { label: 'Overview', cn: '总览', help: 'Always sent: what this world is, in a few lines.' },
    rule: { label: 'Rules', cn: '规则', help: 'Always sent, close to the latest messages, so the rules and their costs hold in long chats.' },
    place: { label: 'Places', cn: '地点', help: 'Sent when a place is named in the chat.' },
    faction: { label: 'Powers', cn: '势力', help: 'Sent when a group or its leader is named.' },
    person: { label: 'People', cn: '人物', help: 'Sent when someone is named.' },
    custom: { label: 'Daily life', cn: '日常', help: 'Customs, money, invented words.' },
    history: { label: 'Past', cn: '往事', help: 'Past events people still talk about.' },
    secret: { label: 'Secret', cn: '秘密', help: 'Held back for the first few messages so it cannot come out at once.' },
    hook: { label: 'Hooks', cn: '钩子', help: 'Troubles the player can pull on.' },
};
export const TYPE_ORDER = Object.keys(TYPES);

const RULES = [
    'You turn a World Bible into lorebook entries for SillyTavern (World Info). Do not invent facts that contradict the bible; fill gaps so they fit it.',
    'Write in the language the bible is written in.',
    'Each entry is sent to the model on its own, without its title or keywords, so its content must name its subject ("Greymoor Station is…", not "It is…").',
    'Write entries as plain facts in the third person, 1 to 4 sentences, in the tone of the bible. No lists of adjectives: what it looks like, what happens there, what people do.',
    'Refer to the player as {{user}}. Never describe {{user}}\'s personality, thoughts or feelings.',
    'Keywords decide when an entry is sent: names of people and places, titles, invented words, or two-word phrases people would actually type in the chat. Never ordinary words that come up in most messages. Each keyword belongs to one entry only.',
    'Chinese keywords match inside longer words, so each must be at least two characters; add common short names and titles as extra keywords.',
    'Reply with one JSON object and nothing else.',
];
const LANG_ZH = 'LANGUAGE: the world is written in Chinese. Write every title, keyword and entry in Chinese; keep {{user}} as it is.';

const SHAPE = 'Reply exactly in this shape: {"entries":[{"type":"…","comment":"short title","keys":["…"],"content":"…"}]}';

/** First call: the frame of the world. */
export function worldCorePrompt({ answers, name, problems = [] }) {
    const user = [
        'TASK: world_core',
        'THE WORLD BIBLE:', bibleText(answers, name, { kind: 'world' }), '',
        'Write these entries:',
        '- 1 "overview" entry (no keywords needed; it is always sent): 3 to 5 sentences. What this world is, the tone, what life here is about, and who {{user}} is in it.',
        '- 1 or 2 "rule" entries (always sent): the ways this world differs from ours, each with what it cannot do and what it costs. Short and firm.',
        '- One "place" entry for each place in the bible: what you see and hear, who is there, one danger or opportunity. Name the people and powers found there, so their entries come up too.',
        '- One "faction" entry for each power: who leads it, what it wants, how it gets it, and what it does next if nobody stops it.',
        ...(problems.length ? ['', 'A checker found these problems in the previous version; avoid them:', ...problems.map(p => `- ${p}`)] : []),
        ...(answersZh(answers) ? [LANG_ZH] : []),
        SHAPE,
    ].join('\n');
    return { system: RULES.join('\n'), user, maxTokens: 2600, temperature: 0.6 };
}

/** Second call: the people and the texture, knowing the entries already written. */
export function worldPeoplePrompt({ answers, name, core = [], problems = [] }) {
    const user = [
        'TASK: world_people',
        'THE WORLD BIBLE:', bibleText(answers, name, { kind: 'world' }), '',
        'ENTRIES ALREADY WRITTEN (do not repeat them or reuse their keywords):',
        ...core.map(e => `- ${e.type}: ${e.comment} [${e.keys.join(', ')}]`), '',
        'Write these entries:',
        '- One "person" entry for each person in the bible: role, what they want, which side they are on, one speech habit (so each sounds different), one secret or soft spot.',
        '- 2 to 5 "custom" entries: money and food, customs and taboos an outsider gets wrong, the words people use. Keywords are the invented words, titles and names of customs.',
        '- 1 to 3 "history" entries: past events people still talk about, and how people disagree about them.',
        '- 1 "secret" entry: the hidden truth, who knows it, and what has to happen before it comes out. Its keywords are what someone would say when getting close to it.',
        '- 1 to 3 "hook" entries: the troubles waiting for {{user}}, each tied to a named person, place or power.',
        ...(problems.length ? ['', 'A checker found these problems in the previous version; avoid them:', ...problems.map(p => `- ${p}`)] : []),
        ...(answersZh(answers) ? [LANG_ZH] : []),
        SHAPE,
    ].join('\n');
    return { system: RULES.join('\n'), user, maxTokens: 3200, temperature: 0.65 };
}

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const ALIAS = { overview: 'overview', summary: 'overview', rule: 'rule', rules: 'rule', law: 'rule', place: 'place', location: 'place', faction: 'faction', power: 'faction', group: 'faction', person: 'person', npc: 'person', character: 'person', people: 'person', custom: 'custom', term: 'custom', culture: 'custom', history: 'history', event: 'history', past: 'history', secret: 'secret', hook: 'hook', trouble: 'hook' };

export function readWorld(raw) {
    const j = readJson(raw);
    const list = Array.isArray(j) ? j : (j.entries ?? []);
    const out = list.map(e => {
        const type = ALIAS[String(e.type ?? '').toLowerCase().trim()] ?? 'custom';
        const keys = (Array.isArray(e.keys) ? e.keys : String(e.keys ?? '').split(/[,，、]/)).map(k => String(k).trim()).filter(Boolean);
        return { type, comment: str(e.comment ?? e.title ?? e.name), keys, content: str(e.content ?? e.text), constant: type === 'overview' || type === 'rule' };
    }).filter(e => e.content && (e.constant || e.keys.length));
    if (!out.length) throw new Error('The model returned no usable lorebook entries.');
    return out;
}

/**
 * A SillyTavern World Info file: {entries: {uid: entry}}, built from SillyTavern's own entry template.
 * Overview: always on, before the character. Rules: always on, at depth 3 as system, so they stay near the latest messages.
 * Secret: held back for the first 5 messages. People: don't pull in other entries (stops chains of NPCs).
 */
export function worldBook(list, template, { cjk = false } = {}) {
    const entries = {};
    list.forEach((e, uid) => {
        const t = e.type;
        entries[uid] = {
            ...structuredClone(template), uid, key: e.keys, comment: e.comment, content: e.content,
            constant: Boolean(e.constant),
            order: t === 'overview' ? 200 : t === 'rule' ? 150 : 100,
            ...(t === 'rule' ? { position: 4, depth: 3, role: 0 } : {}),
            ...(t === 'secret' ? { delay: 5 } : {}),
            ...(t === 'person' ? { preventRecursion: true } : {}),
            ...(cjk ? { matchWholeWords: false } : {}),
            displayIndex: uid,
        };
    });
    return { entries };
}

/**
 * Checks for a world lorebook, in code. tokens: rough token count of the always-on entries, if known.
 * @returns {{field: string, level: 'error'|'warn', text: string}[]}
 */
export function checkWorld(list, { tokens = null } = {}) {
    const p = [];
    const add = (field, level, text) => p.push({ field, level, text });
    if (!list.some(e => e.type === 'overview')) add('lore', 'error', 'There is no overview entry. Without it the model knows nothing about the world until something is named.');
    const constants = list.filter(e => e.constant);
    if (constants.length > 3) add('lore', 'warn', `${constants.length} entries are always on. Keep it to about 3 (the overview and the rules); every always-on entry is sent with every message.`);
    if (tokens != null && tokens > 700) add('lore', 'warn', `The always-on entries are about ${tokens} tokens. Above about 700 they crowd out the chat; move details into keyword entries.`);
    const triggered = list.filter(e => !e.constant).length;
    if (triggered < 6) add('lore', 'warn', `Only ${triggered} entries trigger on keywords. A world usually needs places, powers and people: about 12 to 30.`);
    checkLore(list, add);
    // The title and keywords are never sent, so an entry that only says "she" or "it" leaves the model guessing.
    for (const e of list) {
        if (!['person', 'place', 'faction'].includes(e.type) || !e.comment) continue;
        const names = [e.comment.replace(/[（(].*?[)）]/g, '').trim(), ...e.keys].filter(Boolean);
        if (!names.some(n => e.content.toLowerCase().includes(n.toLowerCase()))) add('lore', 'warn', `"${e.comment}" never names its subject in the text. Titles and keywords are not sent, so start with the name.`);
    }
    return p;
}

