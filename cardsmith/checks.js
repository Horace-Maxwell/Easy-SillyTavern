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

const KNOWN_MACROS = new Set(['char', 'user', 'random', 'pick', 'roll', 'time', 'date', 'weekday', 'idle_duration', 'original', 'persona', 'description', 'personality', 'scenario', 'mesexamples', 'newline', 'trim', 'noop', 'lastmessage', 'input',
    // The rest of SillyTavern's own, so a card that uses one is not told it is a slip.
    'charprompt', 'charinstruction', 'charjailbreak', 'chardepthprompt', 'charversion', 'charfirstmessage', 'char_version', 'charcreatornotes', 'creatornotes', 'group', 'groupnotmuted', 'charifnotgroup', 'notchar', 'model', 'mesexamplesraw',
    'lastmessageid', 'lastusermessage', 'lastcharmessage', 'firstincludedmessageid', 'firstdisplayedmessageid', 'lastswipeid', 'currentswipeid', 'lastgenerationtype', 'maxprompt', 'maxcontext', 'maxresponse', 'chardescription', 'charpersonality', 'charscenario', 'allchatrange', 'hasextension', 'idleduration', 'ismobile', 'systemprompt', 'maxcontexttokens', 'maxprompttokens', 'maxresponsetokens', 'greeting', 'version', 'summary', 'authorsnote', 'defaultauthorsnote', 'outlet', 'space',
    'setvar', 'addvar', 'incvar', 'decvar', 'getvar', 'hasvar', 'deletevar', 'setglobalvar', 'addglobalvar', 'incglobalvar', 'decglobalvar', 'getglobalvar', 'hasglobalvar', 'deleteglobalvar', 'getvarkey', 'setvarkey', 'getglobalvarkey', 'setglobalvarkey', 'getvarindex', 'setvarindex', 'getglobalvarindex', 'setglobalvarindex', 'varexists', 'globalvarexists', 'flushvar', 'flushglobalvar',
    'isotime', 'isodate', 'datetimeformat', 'timediff', 'time_utc', 'banned', 'reverse', 'if', 'else', 'comment']);
// Words that show up in most roleplay messages; as lorebook keywords they make an entry fire almost every turn.
const COMMON = 'boat ship sea shore beach water rain wind storm tide fog fire flame lamp candle light dark night day morning evening door window room house home stairs stair floor wall table chair bed kitchen hand hands face eyes voice head heart blood letter book paper name word words man woman people town village city road street forest tree sky moon sun star god death dead life love friend brother sister mother father child king queen guard soldier sword gun money food drink tea coffee knife key box bag coat cold warm old new'.split(' ');
// The same for Chinese: two-character words that turn up in most roleplay messages.
const COMMON_ZH = '记忆 秘密 真相 车站 酒馆 城市 街道 先生 小姐 大人 老板 规矩 房间 门口 窗户 桌子 床上 晚上 早上 今天 明天 时间 地方 东西 事情 问题 朋友 家人 父亲 母亲 哥哥 姐姐 孩子 男人 女人 名字 声音 眼睛 手里 心里 身体 衣服 钱包 食物 喝酒 吃饭 睡觉 走路 说话 回家 出门 世界 国家 王国 国王 士兵 守卫 魔法 力量 战斗 危险 安全 森林 大海 天空 月亮 太阳 雨水 火焰 黑暗 光明 生命 死亡 爱情 学校 老师 学生 医生 警察 公司 工作 手机 电话'.split(' ');
const STOP_KEYS = new Set([...COMMON, ...COMMON_ZH, 'the', 'a', 'an', 'he', 'she', 'it', 'they', 'you', 'i', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'is', 'was', 'night', 'day', 'man', 'woman', 'house', 'door', 'room', 'water', 'light', 'time', '他', '她', '你', '我', '的']);

/** A lorebook keyword so ordinary it would fire on almost every message. */
// A name may look like one: Beijing and Ling end in -ing, Li and Ed have two letters. The capital letter tells them apart.
const SMALL = new Set('am as be by do go hi if me my no oh ok so up us we'.split(' '));
const WIDE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/; // Chinese, Japanese, Korean
const DOING = new Set('being coming doing eating evening fighting getting going having looking making morning nothing running saying sitting sleeping something speaking standing taking talking thinking trying waiting walking'.split(' '));
export const commonKey = (k) => {
    const s = String(k).trim(); const low = s.toLowerCase();
    return STOP_KEYS.has(low) || SMALL.has(low) || DOING.has(low) || /^[a-z]+ing$/.test(s) || (!WIDE.test(s) && s.length < 3 && !/^\p{Lu}\p{L}$/u.test(s));
};

/** Is this name in the text? An alphabetic one as a whole word and in this case: Hope is a person, hope is not. */
export function occurs(text, name) {
    if (WIDE.test(name)) return text.includes(name);
    return new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(text);
}
/** The first of these names that stands in a text, or null. */
export const lateIn = (text, late) => late?.find(n => occurs(String(text ?? ''), n)) ?? null;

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
export function checkCard({ fields, lore = [], answers = {}, tokens = null, late = [] }) {
    const [p, add] = problemList();
    const f = fields || {};

    for (const k of ['description', 'first_mes', 'scenario', 'mes_example']) {
        if (!f[k]?.trim()) add(k, 'error', 'chk.empty', { label: { t: `field.${k}` } });
    }

    // macros
    for (const [k, v] of Object.entries(f)) {
        if (typeof v === 'string') checkMacros(v, (level, key, vars) => add(k, level, key, vars));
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
        if (describesPlayer(d)) add('description', 'warn', 'chk.describesPlayer');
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

    // Made from a book: the model may know how it goes on.
    if (late.length) {
        for (const [k, v] of Object.entries(f)) { const n = lateIn(v, late); if (n) add(k, 'error', 'chk.late', { name: n }); }
        for (const e of lore) { const n = lateIn(`${e.comment} ${e.keys?.join(' ')} ${e.content}`, late); if (n) add('lore', 'error', 'chk.late', { name: n, entry: e.comment }); }
    }

    if (tokens != null && tokens > 2000) add('tokens', 'warn', 'chk.tokens', { n: tokens });
    return p;
}

/** Macro slips in one text: {{nme}}, {user}. report(level, key, vars). SillyTavern reads macro names in any case: {{Char}} is no slip. */
export function checkMacros(v, report, { skip = [] } = {}) {
    for (const m of String(v ?? '').matchAll(/{{\s*([^}]+?)\s*}}/g)) {
        // {{// a comment}}, {{.name}} and {{$name}} (variables); {{/if}}, {{#if}} and other marks in front of a name.
        if (/^(?:\/\/|[.$])/.test(m[1])) continue;
        const name = m[1].replace(/^[!?~>#/\s]+/, '').split(/[:\s]/)[0].toLowerCase().replace(/^(time_utc)[+-].*/, '$1');
        if (skip.includes(name)) continue;
        if (!KNOWN_MACROS.has(name)) report('warn', 'chk.macroUnknown', { m: m[0] });
    }
    if ([...String(v ?? '').matchAll(/(?:^|[^{]){(char|user)}(?!})/gi)].some(m => !skip.includes(m[1].toLowerCase()))) report('error', 'chk.singleBrace');
}

/**
 * Whether a text sets the player's traits: "{{user}} is shy", "{{user}} feels lost", "{{user}}性格…".
 * Roles ("{{user}} is the courier"), clauses like "when {{user}} is nervous" and negations ("从不揣测{{user}}心里") are fine.
 */
export function describesPlayer(d) {
    return [...String(d ?? '').matchAll(/(\b\w+\s+)?{{user}}\s+(?:is|feels|thinks|looks|seems)\s+(?!(?:a|an|the|his|her|their|one|in|at|on|here|there|not|\w+ing)\b)(\w+)/gi)]
        .some(m => !/^(?:when|if|once|after|until|before|whenever|while|as|unless)\s+$/i.test(m[1] || ''))
        || [...String(d ?? '').matchAll(/(.{0,4}){{user}}(?:觉得|感到|心里|内心|性格|长相)/g)].some(m => !/[不没别莫]|揣测|在乎/.test(m[1]));
}

/** A rough token count without a tokenizer: one per CJK character, one per four other characters. */
export function roughTokens(s) {
    const t = String(s ?? ''); const cjk = (t.match(/[　-鿿가-힯]/g) ?? []).length;
    return cjk + Math.ceil((t.length - cjk) / 4);
}

/** Keyword and content checks for lorebook entries, shared by character cards and worlds. Always-on entries need no keywords. */
export function checkLore(lore, add, field = 'lore', { skipMacros = [] } = {}) {
    const seen = new Map();
    lore.forEach((e, i) => {
        const name = e.comment || { t: 'chk.entryN', v: { n: i + 1 } };
        // Macro slips, said with the entry's name: a lorebook can have twenty entries.
        checkMacros(e.content, (level, key, vars) => add(field, level, key.replace('chk.', 'lore.'), { ...vars, name }), { skip: skipMacros });
        if (!e.content?.trim()) add(field, 'error', 'lore.empty', { name });
        // Each triggered entry costs its whole length every time it fires.
        else if (!e.constant && roughTokens(e.content) > 250) add(field, 'warn', 'lore.long', { name, n: roughTokens(e.content) });
        if (e.constant) return;
        if (!e.keys?.length) add(field, 'error', 'lore.noKeysErr', { name });
        for (const k of e.keys || []) {
            const low = k.toLowerCase();
            if (commonKey(k)) add(field, 'warn', 'lore.common', { name, k });
            else if (k.trim().length === 1 && WIDE.test(k)) add(field, 'warn', 'lore.oneChar', { name, k });
            if (seen.has(low) && seen.get(low).i !== i) add(field, 'warn', 'lore.shared', { a: seen.get(low).name, name, k });
            seen.set(low, { name, i });
        }
        // Keywords only match when typed exactly: long phrases and descriptions of the entry are never typed.
        const typed = (k) => !(/\b(lore|backstory|background|history of|secret of)\b|设定|背景资料|背景故事|设定资料/i.test(k) || (/[㐀-鿿]/.test(k) ? k.length > 8 : k.trim().split(/\s+/).length >= 4));
        if (e.keys?.length && !e.keys.some(typed)) add(field, 'error', 'lore.descriptive', { name, k: e.keys[0] });
        else for (const k of e.keys || []) if (!typed(k)) add(field, 'warn', 'lore.tooLong', { name, k });
    });
    // A keyword inside another entry's keyword ("灰沼" in "灰沼车站", "Teodor" in "Teodor's house") fires both entries
    // whenever the longer one is typed. Chinese matches inside words; other keywords only as whole words.
    // An entry with any Chinese keyword is saved without whole-word matching, so all its keywords match inside words.
    const keyed = lore.map((e, i) => {
        const keys = e.constant ? [] : (e.keys || []).map(k => k.toLowerCase().trim()).filter(Boolean);
        return { name: e.comment || { t: 'chk.entryN', v: { n: i + 1 } }, keys, loose: keys.some(k => WIDE.test(k)) };
    });
    for (const a of keyed) {
        const short = a.loose && a.keys.find(k => /^[a-z0-9 .'-]{1,4}$/.test(k));
        if (short) add(field, 'warn', 'lore.mixedKeys', { name: a.name, k: short });
    }
    for (const a of keyed) for (const b of keyed) {
        if (a === b) continue;
        const hit = a.keys.flatMap(k => b.keys.filter(long => k !== long && !b.keys.includes(k) && long.includes(k)).map(long => ({ k, long })))
            .find(({ k, long }) => a.loose || WIDE.test(k) || new RegExp(`(^|[^\\p{L}\\p{N}])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u').test(long));
        // One warning per pair of entries is enough to send the user to them.
        if (hit) add(field, 'warn', 'lore.overlap', { a: a.name, name: b.name, k: hit.k, long: hit.long });
    }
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
