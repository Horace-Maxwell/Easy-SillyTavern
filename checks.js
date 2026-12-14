// Stage 2 static checks: code, not the model. Each problem says which field it is in,
// how serious it is (error = fix before saving is advised; warn = worth a look), and what is wrong
// in words a beginner can act on.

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
    const p = [];
    const add = (field, level, text) => p.push({ field, level, text });
    const f = fields || {};

    for (const [k, label] of [['description', 'Description'], ['first_mes', 'First message'], ['scenario', 'Scenario'], ['mes_example', 'Example dialogue']]) {
        if (!f[k]?.trim()) add(k, 'error', `${label} is empty.`);
    }

    // macros
    for (const [k, v] of Object.entries(f)) {
        if (typeof v !== 'string') continue;
        for (const m of v.matchAll(/{{\s*([^}]+?)\s*}}/g)) {
            const name = m[1].split(/[:\s]/)[0];
            if (name !== name.toLowerCase() && KNOWN_MACROS.has(name.toLowerCase())) add(k, 'error', `"${m[0]}" should be written in lower case: {{${name.toLowerCase()}}}.`);
            else if (!KNOWN_MACROS.has(name.toLowerCase())) add(k, 'warn', `"${m[0]}" is not a SillyTavern macro and will show up as literal text.`);
        }
        if (/(^|[^{]){(char|user)}(?!})/i.test(v)) add(k, 'error', 'Uses {char} or {user} with single braces; SillyTavern needs {{char}} and {{user}}.');
    }

    // first message
    const fm = f.first_mes || '';
    if (fm) {
        const acts = playerActions(fm);
        if (acts.length) add('first_mes', 'error', `It acts for the player: "${acts[0].slice(0, 90)}". The first message should only show {{char}} acting.`);
        const last = sentences(fm.replace(/\*/g, '')).at(-1) || '';
        if (!/[?？]/.test(last) && !/{{user}}|\byou\b|你/i.test(last)) add('first_mes', 'warn', 'The last sentence does not hand the player anything (a question, an event or a choice), so the player may not know what to do.');
        const want = expectedParagraphs(answers['contract.narration']);
        const got = paragraphs(fm).length;
        if (want && got > want + 1) add('first_mes', 'warn', `It has ${got} paragraphs; your Contract asks for ${want}. Replies tend to copy the first message's length.`);
        const narr = String(answers['contract.narration'] || '').toLowerCase();
        const plain = outsideQuotes(fm);
        if (/third person/.test(narr) && /\bI\b|\bmy\b/.test(plain.replace(/\bI\b(?=')/g, ''))) add('first_mes', 'warn', 'Your Contract asks for third person, but the narration says "I" or "my" outside dialogue.');
        if (/second person/.test(narr) && !/\byou\b|{{user}}/i.test(plain)) add('first_mes', 'warn', 'Your Contract asks for second person, but the narration never addresses the player.');
    }

    // description
    const d = f.description || '';
    if (d) {
        if (!/voice|speech|speaks|talks|说话|语气|口吻/i.test(d)) add('description', 'warn', 'No summary of how {{char}} speaks. Example dialogue is dropped first when the context fills up, so keep a short voice summary here too.');
        // "{{user}} is shy" describes the player; "once {{user}} has come often" is about what they do, so it is fine.
        // "{{user}} is shy", "{{user}} feels lost": the player's traits. Roles ("{{user}} is the courier"), clauses
        // like "when {{user}} is nervous" and negations ("从不揣测{{user}}心里") are fine.
        const describes = [...d.matchAll(/(\b\w+\s+)?{{user}}\s+(?:is|feels|thinks|looks|seems)\s+(?!(?:a|an|the|his|her|their|one|in|at|on|here|there|not|\w+ing)\b)(\w+)/gi)]
            .some(m => !/^(?:when|if|once|after|until|before|whenever|while|as|unless)\s+$/i.test(m[1] || ''))
            || [...d.matchAll(/(.{0,4}){{user}}(?:觉得|感到|心里|内心|性格|长相)/g)].some(m => !/[不没别莫]|揣测|在乎/.test(m[1]));
        if (describes) add('description', 'warn', 'Describes the player ("{{user}} is/feels/thinks..."). Only describe how {{char}} sees and treats them.');
        const nevers = (outsideQuotes(d).match(/\b(never|do not|don't|must not)\b|绝不|从不|不许|不要|不能/gi) || []).length;
        if (nevers > 3) add('description', 'warn', `Uses "never/do not" ${nevers} times. Models follow "does Y instead" better than stacked bans.`);
    }

    // example dialogue
    const ex = f.mes_example || '';
    if (ex) {
        if (!/<START>/i.test(ex)) add('mes_example', 'error', 'Example dialogue needs each exchange to begin with a line "<START>".');
        if (!/{{char}}:/.test(ex)) add('mes_example', 'error', 'Example dialogue has no "{{char}}:" lines, so SillyTavern cannot tell who is speaking.');
        const userLines = ex.split('\n').filter(l => l.startsWith('{{user}}:'));
        if (userLines.some(l => l.length > 300)) add('mes_example', 'warn', 'Some {{user}} lines are long. Long player lines teach the model to write for the player.');
    }

    // note
    if (f.note && sentences(f.note).length > 4) add('note', 'warn', 'The character\'s note is long. It is repeated near the end of every prompt; 1 to 3 sentences works best.');

    checkLore(lore, add);

    if (tokens != null && tokens > 2000) add('tokens', 'warn', `The always-sent part of the card is about ${tokens} tokens. Above about 2000 it starts crowding out the chat on smaller context sizes.`);
    return p;
}

/** Keyword and content checks for lorebook entries, shared by character cards and worlds. Always-on entries need no keywords. */
export function checkLore(lore, add, field = 'lore') {
    const seen = new Map();
    lore.forEach((e, i) => {
        const name = e.comment || `Entry ${i + 1}`;
        if (!e.content?.trim()) add(field, 'error', `"${name}" is empty.`);
        if (e.constant) return;
        if (!e.keys?.length) add(field, 'error', `"${name}" has no keywords, so it will never trigger.`);
        for (const k of e.keys || []) {
            const low = k.toLowerCase();
            if (STOP_KEYS.has(low) || /^[a-z]+ing$/.test(low) || (!/[㐀-鿿]/.test(k) && k.length < 3)) add(field, 'warn', `"${name}" uses the keyword "${k}", which is too common and will trigger almost every message.`);
            else if (/^[㐀-鿿]$/.test(k.trim())) add(field, 'warn', `"${name}" uses the one-character keyword "${k}". Chinese keywords match inside other words, so a single character fires almost every message. Use two or more.`);
            if (seen.has(low) && seen.get(low) !== name) add(field, 'warn', `"${seen.get(low)}" and "${name}" share the keyword "${k}"; both will fire together.`);
            seen.set(low, name);
        }
        // Keywords only match when typed exactly: long phrases and descriptions of the entry are never typed.
        const typed = (k) => !(/\b(lore|backstory|background|history of|secret of)\b|设定|背景资料|背景故事|设定资料/i.test(k) || (/[㐀-鿿]/.test(k) ? k.length > 8 : k.trim().split(/\s+/).length >= 4));
        if (e.keys?.length && !e.keys.some(typed)) add(field, 'error', `"${name}" only has keywords that describe it ("${e.keys[0]}"), which nobody types in a chat, so it will never trigger. Use names and words people actually say.`);
        else for (const k of e.keys || []) if (!typed(k)) add(field, 'warn', `"${name}" has the keyword "${k}", which is too long or descriptive to be typed exactly.`);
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
