// Stage 2 static checks: code, not the model. Each problem says which field it is in,
// how serious it is (error = fix before saving is advised; warn = worth a look), and what is wrong
// in words a beginner can act on. The words are in i18n.js: p.text is English (it goes into the fix prompts),
// p.key and p.vars let the screen show it in the UI language.
import { t } from './i18n.js';

/** A problem list and its add(field, level, key, vars). */
export function problemList() {
    const p = [];
    const add = (field, level, key, vars) => p.push({ field, level, text: t(key, vars, 'en'), key, ...(vars ? { vars } : {}) });
    return [p, add];
}

const KNOWN_MACROS = new Set(['char', 'user', 'random', 'pick', 'roll', 'time', 'date', 'weekday', 'idle_duration', 'original', 'persona', 'description', 'personality', 'scenario', 'mesexamples', 'newline', 'trim', 'noop', 'lastmessage', 'input']);
// Words that show up in most roleplay messages; as lorebook keywords they make an entry fire almost every turn.
const COMMON = 'boat ship sea shore beach water rain wind storm tide fog fire flame lamp candle light dark night day morning evening door window room house home stairs stair floor wall table chair bed kitchen hand hands face eyes voice head heart blood letter book paper name word words man woman people town village city road street forest tree sky moon sun star god death dead life love friend brother sister mother father child king queen guard soldier sword gun money food drink tea coffee knife key box bag coat cold warm old new'.split(' ');
const STOP_KEYS = new Set([...COMMON, 'the', 'a', 'an', 'he', 'she', 'it', 'they', 'you', 'i', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'is', 'was', 'night', 'day', 'man', 'woman', 'house', 'door', 'room', 'water', 'light', 'time', '他', '她', '你', '我', '的']);

/** A lorebook keyword so ordinary it would fire on almost every message. */
export const commonKey = (k) => { const low = String(k).toLowerCase().trim(); return STOP_KEYS.has(low) || /^[a-z]+ing$/.test(low) || (!/[㐀-鿿]/.test(low) && low.length < 3); };

const outsideQuotes = (s) => s.replace(/"[^"]*"|“[^”]*”|「[^」]*」|『[^』]*』/g, ' ');
// A closing quote after 。！？ stays with its sentence; pieces with no letters (a stray ” or ……) are dropped.
const sentences = (s) => s.split(/(?<=[.!?]["”’」』)]?)\s+|(?<=[。！？][”’」』）)]?)(?![。！？…”’」』）)])|\n+/).map(x => x.trim().replace(/^[\s,，、.…—–-]+/, '')).filter(x => /[\p{L}\p{N}]/u.test(x));
const paragraphs = (s) => s.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean);

/** Sentences outside dialogue whose subject is the player. */
export function playerActions(text) {
    return sentences(outsideQuotes(text).replace(/\*/g, ''))
        // "{{user}} sits", "You take", "你坐下" count; "{{user}}'s coat", "你的外套" (only describing them) do not.
        .filter(s => /^(?:{{user}}(?=[\s,]|$)|(?:you|your hands?|the player)\b)/i.test(s) || /^(?:你|{{user}})(?![们吗呢的'’s])/.test(s))
        .filter(s => !/\?$|？$/.test(s));
}

const expectedParagraphs = (narration) => maxParagraphs(narration);

/**
 * @param {{fields: object, lore: Array, answers: object, tokens?: number}} card
 * @returns {{field: string, level: 'error'|'warn', text: string}[]}
 */
export function checkCard({ fields, lore = [], answers = {}, tokens = null }) {
    const [p, add] = problemList();
    const f = fields || {};

    for (const k of ['description', 'first_mes', 'scenario', 'mes_example']) {
        if (!f[k]?.trim()) add(k, 'error', 'chk.empty', { label: { t: `field.${k}` } });
    }

    // macros
    for (const [k, v] of Object.entries(f)) {
        if (typeof v !== 'string') continue;
        for (const m of v.matchAll(/{{\s*([^}]+?)\s*}}/g)) {
            const name = m[1].split(/[:\s]/)[0];
            if (name !== name.toLowerCase() && KNOWN_MACROS.has(name.toLowerCase())) add(k, 'error', 'chk.macroCase', { m: m[0], n: name.toLowerCase() });
            else if (!KNOWN_MACROS.has(name.toLowerCase())) add(k, 'warn', 'chk.macroUnknown', { m: m[0] });
        }
        if (/(^|[^{]){(char|user)}(?!})/i.test(v)) add(k, 'error', 'chk.singleBrace');
    }

    // first message
    const fm = f.first_mes || '';
    if (fm) {
        const acts = playerActions(fm);
        if (acts.length) add('first_mes', 'error', 'chk.acts', { q: acts[0].slice(0, 90) });
        const last = sentences(fm.replace(/\*/g, '')).at(-1) || '';
        if (!/[?？]/.test(last) && !/{{user}}|\byou\b|你/i.test(last)) add('first_mes', 'warn', 'chk.noHandoff');
        const want = expectedParagraphs(answers['contract.narration']);
        const got = paragraphs(fm).length;
        if (want && got > want + 1) add('first_mes', 'warn', 'chk.paragraphs', { got, want });
        const narr = String(answers['contract.narration'] || '').toLowerCase();
        const plain = outsideQuotes(fm);
        if (/third person/.test(narr) && /\bI\b|\bmy\b/.test(plain.replace(/\bI\b(?=')/g, ''))) add('first_mes', 'warn', 'chk.third');
        if (/second person/.test(narr) && !/\byou\b|{{user}}/i.test(plain)) add('first_mes', 'warn', 'chk.second');
    }

    // description
    const d = f.description || '';
    if (d) {
        if (!/voice|speech|speaks|talks|说话|语气|口吻/i.test(d)) add('description', 'warn', 'chk.noVoice');
        // "{{user}} is shy" describes the player; "once {{user}} has come often" is about what they do, so it is fine.
        // "{{user}} is shy", "{{user}} feels lost": the player's traits. Roles ("{{user}} is the courier"), clauses
        // like "when {{user}} is nervous" and negations ("从不揣测{{user}}心里") are fine.
        const describes = [...d.matchAll(/(\b\w+\s+)?{{user}}\s+(?:is|feels|thinks|looks|seems)\s+(?!(?:a|an|the|his|her|their|one|in|at|on|here|there|not|\w+ing)\b)(\w+)/gi)]
            .some(m => !/^(?:when|if|once|after|until|before|whenever|while|as|unless)\s+$/i.test(m[1] || ''))
            || [...d.matchAll(/(.{0,4}){{user}}(?:觉得|感到|心里|内心|性格|长相)/g)].some(m => !/[不没别莫]|揣测|在乎/.test(m[1]));
        if (describes) add('description', 'warn', 'chk.describesPlayer');
        const nevers = (outsideQuotes(d).match(/\b(never|do not|don't|must not)\b|绝不|从不|不许|不要|不能/gi) || []).length;
        if (nevers > 3) add('description', 'warn', 'chk.nevers', { n: nevers });
    }

    // example dialogue
    const ex = f.mes_example || '';
    if (ex) {
        if (!/<START>/i.test(ex)) add('mes_example', 'error', 'chk.noStart');
        if (!/{{char}}:/.test(ex)) add('mes_example', 'error', 'chk.noCharLines');
        const userLines = ex.split('\n').filter(l => l.startsWith('{{user}}:'));
        if (userLines.some(l => l.length > 300)) add('mes_example', 'warn', 'chk.longUser');
    }

    // note
    if (f.note && sentences(f.note).length > 4) add('note', 'warn', 'chk.longNote');

    checkLore(lore, add);

    if (tokens != null && tokens > 2000) add('tokens', 'warn', 'chk.tokens', { n: tokens });
    return p;
}

/** Keyword and content checks for lorebook entries, shared by character cards and worlds. Always-on entries need no keywords. */
export function checkLore(lore, add, field = 'lore') {
    const seen = new Map();
    lore.forEach((e, i) => {
        const name = e.comment || { t: 'chk.entryN', v: { n: i + 1 } };
        const label = e.comment || `Entry ${i + 1}`;
        if (!e.content?.trim()) add(field, 'error', 'lore.empty', { name });
        if (e.constant) return;
        if (!e.keys?.length) add(field, 'error', 'lore.noKeysErr', { name });
        for (const k of e.keys || []) {
            const low = k.toLowerCase();
            if (STOP_KEYS.has(low) || /^[a-z]+ing$/.test(low) || (!/[㐀-鿿]/.test(k) && k.length < 3)) add(field, 'warn', 'lore.common', { name, k });
            else if (/^[㐀-鿿]$/.test(k.trim())) add(field, 'warn', 'lore.oneChar', { name, k });
            if (seen.has(low) && seen.get(low).label !== label) add(field, 'warn', 'lore.shared', { a: seen.get(low).name, name, k });
            seen.set(low, { name, label });
        }
        // Keywords only match when typed exactly: long phrases and descriptions of the entry are never typed.
        const typed = (k) => !(/\b(lore|backstory|background|history of|secret of)\b|设定|背景资料|背景故事|设定资料/i.test(k) || (/[㐀-鿿]/.test(k) ? k.length > 8 : k.trim().split(/\s+/).length >= 4));
        if (e.keys?.length && !e.keys.some(typed)) add(field, 'error', 'lore.descriptive', { name, k: e.keys[0] });
        else for (const k of e.keys || []) if (!typed(k)) add(field, 'warn', 'lore.tooLong', { name, k });
    });
}

const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
/** The longest reply the Contract asks for, in paragraphs ("two to four paragraphs" -> 4), or null. */
export function maxParagraphs(narration) {
    const s = String(narration || '').toLowerCase();
    if (!/paragraph|段/.test(s)) return null;
    const ns = [...s.matchAll(/\b(one|two|three|four|five|six|[1-6])\b|([一二两三四五六])(?=[到至~-]?[一二两三四五六]?段|段)/g)]
        .map(m => m[1] ? (NUM[m[1]] ?? Number(m[1])) : '一二三四五六'.indexOf(m[2] === '两' ? '二' : m[2]) + 1);
    return ns.length ? Math.max(...ns) : null;
}

/** Tokens a reply of that many paragraphs needs, with room to finish the last sentence. */
export const tokensForParagraphs = (n) => n * 140 + 80;
