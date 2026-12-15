// A whole book (novel, setting book, wiki dump) -> a world lorebook. Pure: no DOM, no model calls,
// so all of it runs under Node tests. book-view.js drives it: read once, chunk by chunk, saving as it goes.
//
// The pipeline, and who does each step:
//   decode + chapters + chunks ........ code
//   extract facts from each chunk ...... model (short facts, each anchored by a phrase copied from the text)
//   check every anchor in the text ..... code (a fact whose phrase is not in the chunk is dropped)
//   merge names and aliases ............ code, then one model call for titles and nicknames
//   pick what goes into the book ....... code (by how many chunks mention it)
//   write each entry ................... model (only from the checked facts)
//   keywords, types, always-on ......... code
import { readJson } from './model.js';
import { hasCjk } from './card.js';
import { commonKey } from './checks.js';

// ---------- reading the file ----------

/** Bytes of a .txt file -> text. UTF-8 when it is valid UTF-8, otherwise GB18030 (old Chinese files). */
export function decodeBook(bytes) {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { text = new TextDecoder('gb18030').decode(bytes); }
    return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

const NUM = '0-9０-９零〇一二三四五六七八九十百千万两壹贰叁肆伍陆柒捌玖拾佰仟';
// A heading line: 第十二章 / 第3回 / 卷一 / Chapter 12 / 序章 / 楔子 …, with an optional title after it.
// Downloaded web novels add "正文 ", "☆、" or 【…】 around it, and often no space before the title.
const HEADING = new RegExp(`^[ \\t　]*(?:正文[ \\t　]*|☆、?|【)?(?:第[${NUM}]+[章回节卷集部篇幕话](?![分队落门合目奏点团题幅僚程长])|卷[${NUM}]+|chapter\\s+[0-9ivxlc]+\\b|part\\s+[0-9ivxlc]+\\b|(?:序章|序言|楔子|引子|尾声|后记)(?=$|[ \\t　:：—–·、【】「《（(.-])|番外篇?[${NUM}]*)[^\\n]{0,60}$`, 'gim');
const HAS_CHAPTER = new RegExp(`第[${NUM}]+[章回节篇幕话]`);
// A heading for a volume only (第一卷 初入江湖), when the chapter heading follows right after it.
const VOLUME = new RegExp(`^(?:正文[ \\t　]*|☆、?|【)?(?:第[${NUM}]+[卷部集]|卷[${NUM}]+)`);

// A bare number, with or without a title: 一　间隔 / 1. 雨夜 / 01 雨夜 / （三）. Only used when a book has no other headings.
// Plain numerals only: 陆 is also a surname, and 两 never numbers a chapter.
const NUMBERED = new RegExp(`^[ \\t　]*([（(【]?)([0-9０-９]{1,5}|[零〇一二三四五六七八九十百千]{1,9})[）)】]?(?:[ \\t　]*[、.．:：][ \\t　]*|[ \\t　]+|$)([^\\n]{0,40})$`, 'gm');
const DIGITS = { 零: 0, 〇: 0, 一: 1, 壹: 1, 二: 2, 两: 2, 贰: 2, 三: 3, 叁: 3, 四: 4, 肆: 4, 五: 5, 伍: 5, 六: 6, 陆: 6, 七: 7, 柒: 7, 八: 8, 捌: 8, 九: 9, 玖: 9 };
const UNITS = { 十: 10, 拾: 10, 百: 100, 佰: 100, 千: 1000, 仟: 1000 };
/** 12, １２, 十二, 一百零三, 一二 -> a number; NaN for anything that is not one (十十, 百千). */
function toNumber(s) {
    s = s.normalize('NFKC');
    if (/^\d+$/.test(s)) return Number(s);
    if (![...s].some(c => UNITS[c])) { const d = [...s].map(c => DIGITS[c]); return d.includes(undefined) ? NaN : Number(d.join('')); }
    let n = 0; let d = 0; let unit = Infinity;
    for (const c of s) {
        if (UNITS[c]) { if (UNITS[c] >= unit) return NaN; unit = UNITS[c]; n += (d || 1) * unit; d = 0; } else if (c in DIGITS) d = DIGITS[c]; else return NaN;
    }
    return n + d;
}

const SHORT = 40; // a heading with less text than this under it may be a line in a table of contents
const bodies = (heads, end) => heads.map((h, i) => (heads[i + 1]?.start ?? end) - h.start - (h.len ?? h.title.length));
/** What a heading is, whatever its title says: 正文 第2章【斗之气】 and 第二章 -> 章2. A joined "第一卷 · 第一章" is both. */
const headKeys = (title) => title.split(' · ').map(s => {
    const m = s.match(new RegExp(`第([${NUM}]+)([章回节卷集部篇幕话])`)) ?? s.match(new RegExp(`(?:卷()([${NUM}]+))|(?:chapter\\s+()([0-9ivxlc]+))`, 'i'));
    if (!m) return squash(s.replace(/^正文|^☆、?/, ''));
    if (m[2] && /[章回节卷集部篇幕话]/.test(m[2])) return `${m[2]}${toNumber(m[1]) || m[1]}`;
    return m[2] ? `卷${toNumber(m[2]) || m[2]}` : `chapter${m[4].toLowerCase()}`;
});

/**
 * A table of contents lists the headings with no text under them. Drop a heading when the same one, with text,
 * is elsewhere; inside a run of three or more such lines the number is enough (a contents page may give a title
 * the chapter itself lacks, or the other way round).
 */
function dropContents(heads, end) {
    const body = bodies(heads, end);
    const keys = heads.map(h => headKeys(h.title));
    const titles = new Set(heads.filter((h, i) => body[i] >= SHORT).map(h => h.title));
    const full = new Set(heads.flatMap((h, i) => (body[i] >= SHORT ? keys[i] : [])));
    const run = new Set();
    for (let i = 0; i < heads.length;) {
        let j = i; while (j < heads.length && body[j] < SHORT) j++;
        if (j - i >= 3) for (let k = i; k < j; k++) run.add(k);
        // The last line of the contents, with a preface under it: the chapter itself comes later.
        if (j - i >= 3 && j < heads.length && heads.some((h, k) => k > j && body[k] >= SHORT && keys[k].some(x => keys[j].includes(x)))) run.add(-j);
        i = j + 1;
    }
    return heads.filter((h, i) => !run.has(-i || NaN) && (body[i] >= SHORT || !(titles.has(h.title) || (run.has(i) && keys[i].some(k => full.has(k))))));
}

/**
 * Numbered headings count only when they run 1, 2, 3 … (starting over in each volume is fine) with real text
 * between them. Lines numbered right after one another are a list or a table of contents, not chapters.
 */
function numberedHeads(text) {
    const all = [];
    for (const m of text.matchAll(NUMBERED)) {
        if (/[。！？!?，,；;”」』…]\s*$/.test(m[0])) continue;
        const n = toNumber(m[2]); if (!n) continue;
        all.push({ title: m[0].trim().replace(/\s+/g, ' '), start: m.index, len: m[0].length, n, style: `${m[1]}${/[0-9０-９]/.test(m[2]) ? 1 : '一'}` });
    }
    let best = [];
    for (const style of new Set(all.map(h => h.style))) {
        const own = all.filter(h => h.style === style); const body = bodies(own, text.length);
        // In a run of close lines only the last can be a chapter, and only when it does not go on counting from the line before.
        const real = own.filter((h, i) => body[i] >= SHORT && !(i > 0 && body[i - 1] < SHORT && h.n === own[i - 1].n + 1));
        const heads = []; let last = 0;
        for (const h of real) if (h.n === last + 1 || (h.n === 1 && last >= 2)) { last = h.n; heads.push({ title: h.title, start: h.start }); }
        if (heads.length > best.length) best = heads;
    }
    return best.length >= 3 && (text.length - best[0].start) / best.length >= 300 ? best : [];
}

/**
 * Split a book into chapters by its heading lines. A book without headings is cut into parts of about
 * `size` characters at paragraph breaks, so every later step still has a "chapter" to point at.
 * @returns {{title: string, start: number, end: number}[]}
 */
export function splitChapters(text, { size = 8000 } = {}) {
    // A line that ends like a sentence is prose that happens to start with 第一回…, not a heading.
    let heads = [...text.matchAll(HEADING)].filter(m => !/[。！？!?，,；;”」』…]\s*$/.test(m[0]))
        .map(m => ({ title: m[0].trim().replace(/\s+/g, ' '), start: m.index }));
    // 第一卷 初入江湖 straight above 第一章 …: one chapter, "第一卷 初入江湖 · 第一章 …".
    heads = heads.reduce((out, h) => {
        const prev = out[out.length - 1];
        if (prev && !prev.joined && VOLUME.test(prev.title) && !HAS_CHAPTER.test(prev.title) && !VOLUME.test(h.title) && h.start - prev.start < 80 + prev.title.length) {
            out[out.length - 1] = { title: `${prev.title} · ${h.title}`, start: prev.start, joined: true };
        } else out.push(h);
        return out;
    }, []);
    heads = dropContents(heads, text.length);
    if (heads.length < 2) heads = numberedHeads(text);
    let out;
    if (heads.length >= 2) {
        out = heads.map((h, i) => ({ title: h.title, start: h.start, end: i + 1 < heads.length ? heads[i + 1].start : text.length }));
        // Text before the first heading (title page, preface) joins the first chapter.
        if (out[0].start > 0) out[0].start = 0;
    } else {
        out = cut(text, 0, text.length, size).map((r, i) => ({ title: `#${i + 1}`, ...r }));
    }
    return out.filter(c => text.slice(c.start, c.end).trim());
}

/** Cut [start, end) into pieces of at most `size` characters, at a paragraph break or sentence end when there is one. */
function cut(text, start, end, size) {
    const out = [];
    let s = start;
    while (end - s > size) {
        const win = text.slice(s, s + size);
        let at = win.lastIndexOf('\n');
        if (at < size / 2) at = Math.max(win.lastIndexOf('。'), win.lastIndexOf('. '), win.lastIndexOf('！'), win.lastIndexOf('？'));
        at = at < size / 2 ? size : at + 1;
        out.push({ start: s, end: s + at }); s += at;
    }
    if (end > s) out.push({ start: s, end });
    return out;
}

/**
 * Chapters -> chunks for the model, each up to `size` characters: short chapters are packed together,
 * long ones are cut. A chunk knows which chapters it covers, so every fact keeps its chapter.
 * @returns {{id: number, from: number, to: number, start: number, end: number}[]}
 */
export function makeChunks(text, chapters, { size = 6000 } = {}) {
    const out = [];
    let cur = null;
    const push = () => { if (cur) out.push({ id: out.length, ...cur }); cur = null; };
    chapters.forEach((c, i) => {
        const len = c.end - c.start;
        if (len > size) {
            push();
            for (const r of cut(text, c.start, c.end, size)) out.push({ id: out.length, from: i, to: i, ...r });
        } else if (cur && c.end - cur.start <= size) { cur.end = c.end; cur.to = i; }
        else { push(); cur = { from: i, to: i, start: c.start, end: c.end }; }
    });
    push();
    return out.map(c => ({ ...c, tok: bookTokens(text.slice(c.start, c.end)) }));
}

/** Characters and rough tokens: Chinese is about 0.6 tokens a character, other text about 4 characters a token. */
export function bookTokens(text) {
    const cjk = (text.match(/[㐀-鿿]/g) ?? []).length;
    return Math.round(cjk * 0.6 + (text.length - cjk) / 4);
}

/** What reading `n` chunks of about `tokens` tokens in all will take, before it starts. */
export function estimate(tokens, n) {
    const entries = Math.min(140, Math.max(10, Math.min(ENOUGH, n * 4), Math.round(n * 0.8)));
    return { chunks: n, calls: n + 2 + Math.ceil(entries / 8), input: tokens + n * 900, output: n * 1500 + entries * 120 };
}

// ---------- step 1: facts from each chunk ----------

export const KINDS = ['person', 'place', 'faction', 'item', 'term', 'rule', 'event'];

const EXTRACT_RULES = [
    'You read one passage of a book and list what a roleplay lorebook needs to know about its world.',
    'Only what this passage itself says. Never add what you know about the book from elsewhere, and never guess.',
    'Kinds: person (named characters), place, faction (sects, families, countries, companies, organisations), item (named objects, weapons, techniques), term (invented words, ranks, titles, customs), rule (how the world works: power systems, magic, laws, what something costs), event (a named happening people refer to).',
    'For each one: "name" is its fullest common name as the passage writes it; "aliases" are its other names, titles and nicknames in the passage that belong to it alone, with any title people come to call them by (后来都叫她提灯人 -> 提灯人).',
    'Never put in aliases a pronoun or a word that many people share: 少爷, 小姐, 师父, 师兄, 长老, 宗主, 族长, 掌门, 陛下, 殿下, 前辈, 老者, 少年, 大哥, sir, master, captain, the old man, and the like.',
    'When the passage reveals that two names are one person (a hidden identity, a false name, a lost name found again), that is the most important fact of all: give it as the first fact, with its quote, under the person\'s entry, and put the other name in "aliases". Only when the passage says so, not when you merely suspect it.',
    'Copy names exactly as the passage writes them (keep traditional or simplified characters as they are).',
    'Facts are short statements in your own words (one sentence, no story retelling): who they are, what they look like, what they can do, who they are tied to and how, what they want, how they speak, what happened to them.',
    'For a person, the first fact says who they are with their sex and age as the passage shows them ("十二岁的女孩，灯铺学徒，不会说话").',
    'Prefer what a player can use in a scene: prices, layout, customs, rules and what breaking them costs, how someone talks and treats strangers. Leave out what the main character merely did on the way.',
    'A fact says no more than the passage does: a leave is not a resignation, one bad moment is not a lasting state. When something ends, is lost, destroyed or put right in this passage, say so.',
    'Each fact needs "quote": 6 to 30 characters copied exactly, character for character, from the passage, where that fact is shown. Copy; do not translate, fix or shorten inside it.',
    'Skip nameless extras (a waiter, a passer-by) and things only mentioned in passing with nothing to say about them.',
    'At most 18 entries; up to 6 facts for the one or two the passage is most about, at most 4 for the others; the important ones first.',
    'Write names and facts in the language of the passage.',
    'Reply with one JSON object and nothing else.',
];
const EXTRACT_SHAPE = '{"entries":[{"name":"…","kind":"person|place|faction|item|term|rule|event","aliases":["…"],"facts":[{"text":"…","quote":"…"}]}]}';

// Words that go with a revealed identity: strong ones say it, weak ones only may.
const REVEAL = /本名|真名|原名|化名|假名|真实身份|真正的身份|[两三四]个字.{0,8}(?:取|起|叫)|改(?:了)?名|[取起]名叫|(?:随手|自己|给自己)(?:取|起)的|冒充|假扮|real name|true name|true identity|alias\b|in disguise|none other than|under the name|pretend(?:ed|ing)? to be/i;
const MAY_REVEAL = /(?:^|[“"'‘，,。！？!?\s])是我(?=[。，,！!？?”"'’\s]|$)|你(?:本|原)?叫(?![什啥我他她做人你])|我就是|你就是|[他她]就是|原来[你他她]?是|原来[是就]|竟然?是|名字(?:叫|是)|I am|I'm|was really|is really|you are|you're/i;

/**
 * Lines of the passage that may say two names are one person, for the model to check one by one: in a long
 * passage a single line like 灰先生三个字，是我随手取的 is easily passed over. A line that only may say it needs a
 * name already known, in it or in the line before (“是我。”他说).
 */
export function revealLines(passage, known = [], max = 6) {
    const names = known.filter(n => n.length > 1); const has = (s) => names.some(n => s.includes(n));
    const lines = passage.split('\n').map(s => s.trim()).filter(Boolean);
    return lines.map((s, i) => ({ s, i, score: REVEAL.test(s) ? 4 + has(s) : !MAY_REVEAL.test(s) ? 0 : has(s) ? 2 : i > 0 && has(lines[i - 1]) ? 1 : 0 }))
        .filter(l => l.score).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, max).sort((a, b) => a.i - b.i)
        .map(({ s }) => {
            if (s.length <= 120) return s;
            const at = Math.max(0, (s.match(REVEAL) ?? s.match(MAY_REVEAL)).index - 60);
            return `${at ? '…' : ''}${s.slice(at, at + 120)}…`;
        });
}

/**
 * The prompt for one chunk. `known`: names already found earlier in the book, so the model uses the
 * same name for the same one instead of inventing a new spelling. `also`: their other names, used only to find
 * the lines that may reveal an identity.
 */
export function extractPrompt(passage, { known = [], also = [], title = '' } = {}) {
    const reveals = revealLines(passage, [...known, ...also]);
    const user = [
        'TASK: book_extract',
        ...(title ? [`BOOK: ${title}`] : []),
        ...(known.length ? [`NAMES ALREADY IN THE LOREBOOK (use exactly these names when the passage is about them): ${known.join('、')}`] : []),
        'PASSAGE:', '"""', passage, '"""',
        ...(reveals.length ? ['Check these lines of the passage: does one say that two names are the same person? If so, record it as told above; if not, ignore them.', ...reveals.map(s => `- ${s}`)] : []),
        `Reply exactly in this shape: ${EXTRACT_SHAPE}`,
    ].join('\n');
    return { system: EXTRACT_RULES.join('\n'), user, maxTokens: 4000, temperature: 0.2 };
}

const KIND_ALIAS = { character: 'person', people: 'person', npc: 'person', location: 'place', organization: 'faction', organisation: 'faction', group: 'faction', object: 'item', weapon: 'item', skill: 'item', technique: 'item', concept: 'term', title: 'term', custom: 'term', law: 'rule', system: 'rule', history: 'event' };
const str = (v) => (typeof v === 'string' ? v.trim() : '');

/** The model's reply for one chunk -> [{name, kind, aliases, facts: [{text, quote}]}]. An empty list is a valid answer. */
export function readExtract(raw) {
    const j = readJson(raw);
    const list = Array.isArray(j) ? j : (j.entries ?? j.entities ?? []);
    if (!Array.isArray(list)) throw new Error('The model returned no usable lorebook entries.');
    return list.map(e => {
        let kind = str(e.kind ?? e.type).toLowerCase();
        kind = KINDS.includes(kind) ? kind : (KIND_ALIAS[kind] ?? 'term');
        const aliases = (Array.isArray(e.aliases) ? e.aliases : []).map(str).filter(Boolean);
        const facts = (Array.isArray(e.facts) ? e.facts : []).map(f => (typeof f === 'string' ? { text: f.trim(), quote: '' } : { text: str(f?.text), quote: str(f?.quote) })).filter(f => f.text);
        return { name: str(e.name), kind, aliases, facts };
    }).filter(e => e.name);
}

// Compare text without spaces, punctuation or quote styles, in one width and one case: models change those when copying.
const squash = (s) => String(s).normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');

/** Where the quote is in the passage, or -1. A quote the model shortened with … counts when its pieces are there, in order. */
function quoted(hay, quote) {
    const parts = String(quote).split(/…+|\.{3,}/).map(squash).filter(Boolean);
    if (parts.join('').length < 4) return -1;
    if (parts.length > 1 && parts.some(p => p.length < 2)) return -1;
    // Try each place the first piece occurs: a name is often in the chunk well before the quote.
    for (let s = hay.indexOf(parts[0]); s >= 0; s = hay.indexOf(parts[0], s + 1)) {
        let at = s + parts[0].length; let ok = true;
        for (const p of parts.slice(1)) {
            const i = hay.indexOf(p, at);
            if (i < 0 || i - at > 300) { ok = false; break; } // the pieces are close together, as in one quote
            at = i + p.length;
        }
        if (ok) return s;
    }
    return -1;
}

/**
 * Keep only facts whose quote really is in the passage, and the names that occur in it.
 * known: names already in the lorebook, which may stand as a name even where this passage uses another one.
 * chapters: where each chapter starts in the passage ({ch, at}), so a fact knows the chapter its quote is in.
 * @returns {{entries: object[], kept: number, dropped: number}}
 */
export function verifyExtract(entries, passage, known = [], chapters = []) {
    const hay = squash(passage);
    const marks = chapters.map(c => ({ ch: c.ch, at: squash(passage.slice(0, Math.max(0, c.at))).length }));
    const chapterAt = (at) => marks.reduce((ch, m) => (m.at <= at ? m.ch : ch), marks[0]?.ch);
    const inText = (n) => { const s = squash(n); return s.length > 0 && hay.includes(s); };
    const knownSet = new Set(known.map(squash).filter(Boolean));
    let kept = 0; let dropped = 0;
    const out = entries.map(e => {
        const facts = e.facts.flatMap(f => {
            const at = quoted(hay, f.quote);
            if (at < 0) { dropped++; return []; }
            kept++; return [marks.length ? { ...f, ch: chapterAt(at) } : f];
        });
        // A name the passage never uses is the model's own invention (a translation, or a name it knows
        // from later in the book): drop it, and let one the passage does use stand as the name.
        const aliases = e.aliases.filter(inText);
        // A known name stands only with something from this passage behind it.
        if (inText(e.name) || (knownSet.has(squash(e.name)) && (aliases.length || facts.length))) return { ...e, aliases, facts };
        if (!aliases.length) return null;
        const name = aliases.find(goodName) ?? aliases[0];
        return { ...e, name, aliases: aliases.filter(a => a !== name), facts };
    }).filter(Boolean);
    return { entries: out, kept, dropped };
}

// ---------- step 2: one record per person, place, … across the book ----------

// Forms of address and ranks that many people share in Chinese novels: never a name, never a keyword.
const GENERIC_ZH = new Set(('少爷 小少爷 公子 小姐 姑娘 少主 少宗主 族长 家主 宗主 掌门 门主 帮主 城主 阁主 殿主 教主 盟主 谷主 庄主 堡主 寨主 '
    + '长老 太上长老 老祖 老祖宗 师父 师傅 师尊 师娘 师叔 师伯 师祖 师兄 师姐 师弟 小师弟 师妹 小师妹 弟子 '
    + '前辈 晚辈 道友 仙子 圣女 圣子 陛下 殿下 皇帝 皇上 太子 公主 王爷 将军 大将军 大人 老爷 夫人 少夫人 老夫人 主人 主上 护法 执事 统领 '
    + '小子 少年 少女 青年 老者 老人 老头 老头子 老妇人 中年人 女子 男子 大哥 二哥 三哥 大姐 二姐 小弟 小妹 爷爷 奶奶 爹 娘 '
    + '本座 老夫 在下 阁下 兄弟 兄台 姐姐 妹妹 哥哥 弟弟 公公 婆婆 掌柜 小二 店小二 队长 会长 院长 校长 首领 族人 '
    // Rooms and streets any town has: a keyword like 地窖 fires on every cellar.
    + '地窖 后院 前院 院子 书房 山洞 东街 西街 南街 北街 大街 后山 客栈 茶馆 码头 大堂 大厅 厨房 柴房 后门 前门 城门 密室 地牢 正厅 厢房').split(' '));
// The same words with a rank or a colour in front, shared by whole clans and crowds: 三小姐, 二长老, 左护法, 灰衣人, 中年男子.
const GENERIC_ZH_RE = /^(?:(?:[大二三四五六七八九十小老]|第[一二三四五六七八九十]){1,2}(?:少爷|小姐|公子|皇子|王爷|公主|长老|夫人|姨娘|老爷|少主|师兄|师姐|师弟|师妹|弟子|殿下|当家|护法|执事)|[左右](?:护法|使|丞相|长老)|[黑白灰青蓝紫红黄褐绿](?:衣|袍|衫)(?:人|老者|男子|女子|汉子|少年|少女|青年)|蒙面(?:人|男子|女子)|(?:年轻|中年|老年|白发|独眼|刀疤|疤面)(?:人|男子|女子|汉子|老者|妇人|男人|女人))$/;
// An office one person holds at a time (云岚宗宗主): kept as a keyword, but two people can hold it, so it does not merge records.
const OFFICE = /(?:宗主|掌门|族长|家主|城主|帮主|阁主|殿主|教主|盟主|谷主|宫主|峰主|岛主|楼主|堂主|舵主|坊主|馆主|寨主|堡主|庄主|门主|司主|长老|护法|执事|统领|圣女|圣子|皇帝|大帝|女帝|国王|女王|队长|会长|院长|首领|将军|王爷|公主|太子)$/;

/** A name good enough to identify something: not one Chinese character, not a common word or form of address. */
const goodName = (n) => {
    const s = String(n).trim();
    return squash(s).length >= 2 && !commonKey(s) && !GENERIC_ZH.has(s) && !GENERIC_ZH_RE.test(s) && !/^(他|她|它|你|我|您|they|he|she|it|mr|ms|dr|st)$/i.test(s);
};

// What may merge with what: a person never merges with a place or a family that shares a name with them.
// A sect or a city is a place in one chapter and a faction in the next: those two share a group.
const GROUP = { person: 'p', place: 'lf', faction: 'lf' };
const group = (kind) => GROUP[kind] ?? 'o';

/**
 * Merge the per-chunk results into one record per thing. Two records are the same thing when they share
 * a name or alias (after squashing) and are the same sort of thing; a later model call merges what only a
 * reader can tell apart.
 * results: [{chunk: {id, from, to}, entries}]. names: only the names are wanted, so the facts are left out.
 * @returns {Rec[]} Rec: {id, name, kind, aliases (most used first), facts: [{text, ch}] (in book order), chunks, cids, first, last}
 */
export function mergeRecords(results, { names: namesOnly = false } = {}) {
    const recs = []; const byName = new Map();
    const key = (kind, n) => `${group(kind)}:${squash(n)}`;
    for (const { chunk, entries } of results) {
        for (const e of entries) {
            const names = [e.name, ...e.aliases].filter(goodName);
            if (!names.length) continue;
            // An office (宗主) is held by different people over the book: it joins records only when the
            // entry has no other name to go by.
            const own = names.filter(n => !OFFICE.test(n));
            const joins = own.length ? own : [names[0]];
            const hits = [...new Set(joins.map(n => byName.get(key(e.kind, n))).filter(r => r !== undefined))];
            let r;
            if (hits.length) {
                r = hits[0];
                for (const other of hits.slice(1)) absorb(recs[r], recs[other], byName, r);
            } else {
                r = recs.length;
                recs.push({ id: r, names: new Map(), kinds: new Map(), facts: [], chunkSet: new Set(), first: chunk.from, last: chunk.to, gone: false });
            }
            const rec = recs[r];
            for (const n of names) rec.names.set(n, (rec.names.get(n) ?? 0) + (n === e.name ? 2 : 1));
            for (const n of joins) if (!byName.has(key(e.kind, n))) byName.set(key(e.kind, n), r);
            rec.kinds.set(e.kind, (rec.kinds.get(e.kind) ?? 0) + 1);
            if (!namesOnly) for (const f of e.facts) rec.facts.push({ text: f.text, ch: f.ch ?? chunk.from });
            rec.chunkSet.add(chunk.id);
            rec.first = Math.min(rec.first, chunk.from); rec.last = Math.max(rec.last, chunk.to);
        }
    }
    return sameName(finish(recs.filter(r => !r.gone)));
}

function absorb(into, from, byName, intoId) {
    if (into === from || from.gone) return;
    for (const [n, c] of from.names) into.names.set(n, (into.names.get(n) ?? 0) + c);
    for (const [k, r] of byName) if (r === from.id) byName.set(k, intoId);
    for (const [k, c] of from.kinds) into.kinds.set(k, (into.kinds.get(k) ?? 0) + c);
    into.facts.push(...from.facts);
    for (const c of from.chunkSet) into.chunkSet.add(c);
    into.first = Math.min(into.first, from.first); into.last = Math.max(into.last, from.last);
    from.gone = true;
}

const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

/** Facts in book order, each once. */
const tidyFacts = (facts) => {
    const seen = new Set();
    return [...facts].sort((a, b) => a.ch - b.ch).filter(f => { const k = squash(f.text); if (seen.has(k)) return false; seen.add(k); return true; });
};

// 陆师傅, 沈姑娘, 柳掌柜: a surname with a form of address. 陆瘸子, 王麻子, 贺老九: a surname with a nickname.
const ADDRESS = /^([\u3400-\u9fff]{1,2})(?:师傅|师父|掌柜|姑娘|先生|公子|小姐|大人|大夫|老板|老师|司主|队正|夫人|太太|大哥|大姐|大叔|大娘|大爷|婆婆|道长|总)$/;
const NICKNAME = /(?:瘸|拐|瞎|聋|哑|麻|胖|瘦|傻|疯|呆|秃|矮|驼|胡|疤|鬼|猴)子$|^.老[一二三四五六七八九十大幺]$/;
const SURNAMES = new Set('王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖萧田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付傅方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤温康施文牛樊葛邢安齐易乔伍庞颜倪庄聂章鲁岳翟殷詹申欧耿关兰焦俞左柳甘祝包宁尚符舒阮柯纪梅童凌毕单季裴霍涂成苗谷盛曲翁冉骆蓝路游辛靳欧管柴蒙鲍华喻祁蒲房滕屈饶解牟艾尤阳时穆农司卓古吉缪简车项连芦麦褚娄窦戚岑景党宫费卜冷晏席卫米柏宗瞿桂全佟应臧闵苟邬边卞姬师和仇栾隋商刁沙荣巫寇桑郎甄丛仲虞敖巩明佘池查麻苑迟邝云楚慕顾花风墨'.split(''));
/** People are often called 陆师傅 or 陆瘸子 more than 陆怀舟; the entry is still named after the real name when the book gives it. */
function realName(name, all) {
    const address = name.match(ADDRESS);
    if (!address && !NICKNAME.test(name) && !OFFICE.test(name)) return name;
    const full = all.filter(n => n !== name && /^[\u3400-\u9fff]{2,4}$/.test(n) && !ADDRESS.test(n) && !OFFICE.test(n) && !NICKNAME.test(n) && !/^[阿小老]/.test(n));
    // 陆师傅 -> 陆怀舟; 砚秋姑娘, 阿砚姑娘 -> 沈砚秋; a false name -> the real one it was merged with (灰先生 -> 贺九).
    const given = (address?.[1] ?? '').replace(/^[阿小老]/, '');
    return (!OFFICE.test(name) && full.find(n => n[0] === name[0])) || (given && full.find(n => n.length > given.length && n.slice(1).includes(given))) || full.find(n => SURNAMES.has(n[0])) || name;
}

/**
 * A person and a thing under the very same name, one of them noted in a part or two only: the model called a cat
 * a person once and a thing once. They are one, and the kind seen more often is right.
 */
function sameName(recs) {
    const by = new Map(); const gone = new Set();
    const kind = { person: 'person', item: 'thing', term: 'thing' };
    for (const r of recs) { // sorted by chunks: the first is the one seen most
        if (!kind[r.kind]) continue;
        const k = squash(r.name); const head = by.get(k);
        if (!head) by.set(k, r);
        else if (kind[head.kind] !== kind[r.kind] && r.chunks <= 2) {
            if (r.kind === 'person' && r.chunks === head.chunks) head.kind = 'person';
            fold(head, r); gone.add(r);
        }
    }
    return gone.size ? recs.filter(r => !gone.has(r)).map((r, id) => ({ ...r, id })) : recs;
}

/** Put record r into head. */
function fold(head, r) {
    // The other record's own name goes near the front: it is how much of the book calls this one.
    head.aliases = [...new Set([...head.aliases.slice(0, 1), r.name, ...head.aliases.slice(1), ...r.aliases])].filter(n => n !== head.name);
    head.facts = tidyFacts([...head.facts, ...r.facts]);
    head.cids = [...new Set([...(head.cids ?? []), ...(r.cids ?? [])])];
    head.chunks = head.cids.length || head.chunks + r.chunks;
    head.first = Math.min(head.first, r.first); head.last = Math.max(head.last, r.last);
}

function finish(recs) {
    return recs.map((r, id) => {
        const kind = top(r.kinds);
        const all = [...r.names.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
        const name = kind === 'person' ? realName(top(r.names), all) : top(r.names);
        const aliases = all.filter(n => n !== name);
        return { id, name, kind, aliases, facts: tidyFacts(r.facts), chunks: r.chunkSet.size, cids: [...r.chunkSet], first: r.first, last: r.last };
    }).sort((a, b) => b.chunks - a.chunks || b.facts.length - a.facts.length).map((r, id) => ({ ...r, id }));
}

// A fact that says who someone really is, in the model's own words.
const TELLS = /就是|真实身份|本名|真名|化名|假名|又名|改名|冒充|real name|is really|true identity|alias\b/i;
const pairs = (s) => new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
/** Two wordings of one fact: 萧炎是一名炼药师 / 萧炎身为炼药师. */
function alike(a, b) {
    const x = pairs(squash(a)); const y = pairs(squash(b)); if (Math.min(x.size, y.size) < 5) return false;
    let same = 0; for (const p of x) if (y.has(p)) same++;
    return same / Math.min(x.size, y.size) > 0.7;
}

/**
 * At most n facts that cover the whole book: a few from where it starts, more from where it has got to, and an
 * even spread of the middle, with the facts that say who someone really is first. Taking the first n would
 * describe a main character as chapter one left them; and no single chapter may fill the start or the end.
 */
export function spread(facts, n) {
    if (facts.length <= n) return facts;
    const a = facts[0].ch ?? 0; const z = facts[facts.length - 1].ch ?? 0; const span = z - a;
    const out = new Set();
    const take = (list, count, perCh = Infinity) => {
        const used = new Map(); let got = 0;
        for (const f of list) {
            if (got >= count || out.size >= n) break;
            if (out.has(f) || (used.get(f.ch) ?? 0) >= perCh || [...out].some(o => alike(o.text, f.text))) continue;
            used.set(f.ch, (used.get(f.ch) ?? 0) + 1); out.add(f); got++;
        }
    };
    const back = [...facts].reverse();
    take(facts.filter(f => f.ch <= a + span * 0.1), Math.ceil(n / 4), 2);
    take(back.filter(f => f.ch >= z - span * 0.15), Math.ceil(n / 2.5), 2);
    take(back.filter(f => TELLS.test(f.text)), Math.ceil(n / 6));
    const rest = facts.filter(f => !out.has(f)); const mid = n - out.size;
    take(Array.from({ length: mid }, (_, i) => rest[Math.floor((i + 0.5) * rest.length / mid)]), mid);
    take(back, n); // what is still free: the latest
    for (const f of back) if (out.size < n) out.add(f);
    return facts.filter(f => out.has(f));
}

/**
 * The records worth showing to aliasPrompt: the most mentioned, and any other whose facts say it is really one
 * of the main ones (a disguise worn for a few chapters).
 */
export function aliasCandidates(recs, max = 200) {
    const top = recs.filter(r => r.chunks >= 2 || recs.length < max).slice(0, max);
    if (top.length === recs.length) return top;
    const seen = new Set(top); const names = top.slice(0, 100).map(r => r.name);
    return [...top, ...recs.filter(r => !seen.has(r) && r.facts.some(f => TELLS.test(f.text) && names.some(n => n !== r.name && f.text.includes(n)))).slice(0, 60)];
}

/** The model call that spots the same person under two names (萧炎 / 炎帝), which matching names cannot. */
export function aliasPrompt(recs) {
    const list = recs.map(r => `${r.id}. ${r.name}${r.aliases.length ? `（${r.aliases.slice(0, 6).join('、')}）` : ''} [${r.kind}] ${[...new Set([...r.facts.filter(f => TELLS.test(f.text)).slice(0, 2), ...spread(r.facts, 3)])].map(f => f.text).join(' / ')}`);
    const user = [
        'TASK: book_aliases',
        'These records were collected from different parts of one book. Some are the same person, place or thing under another name, title or nickname.',
        'List only the groups you are sure of from the descriptions; leave everything else out. Never group parents with children, or two people who merely share a surname.',
        'RECORDS:', ...list,
        'Reply exactly in this shape: {"same":[[3,17],[5,9,40]]}',
    ].join('\n');
    return { system: 'You merge duplicate records in a lorebook. Reply with one JSON object and nothing else.', user, maxTokens: 3000, temperature: 0 };
}

export function readAliases(raw, ids) {
    const j = readJson(raw);
    const ok = new Set(ids);
    return (Array.isArray(j.same) ? j.same : []).map(g => (Array.isArray(g) ? [...new Set(g.map(Number).filter(n => ok.has(n)))] : [])).filter(g => g.length > 1);
}

/** Apply the groups from aliasPrompt: the record seen in most chunks keeps its name. */
export function applyAliases(recs, groups) {
    const byId = new Map(recs.map(r => [r.id, r]));
    const gone = new Set();
    for (const g of groups) {
        const members = g.map(id => byId.get(id)).filter(r => r && !gone.has(r.id)).sort((a, b) => b.chunks - a.chunks);
        const [head, ...rest] = members;
        const groups = new Set(head && [group(head.kind)]);
        for (const r of rest) {
            // A person and a place never become one, unless both carry the very same name (a cat noted once as a person, once as a thing).
            if (!groups.has(group(r.kind))) {
                if (squash(r.name) !== squash(head.name)) continue;
                groups.add(group(r.kind));
                // Once called a person does not make a city one.
                if (r.kind === 'person' && group(head.kind) === 'o' && r.chunks * 2 >= head.chunks) head.kind = 'person';
            }
            fold(head, r); gone.add(r.id);
        }
        if (head?.kind === 'person') {
            const all = [head.name, ...head.aliases]; head.name = realName(head.name, all); head.aliases = all.filter(n => n !== head.name);
        }
    }
    return recs.filter(r => !gone.has(r.id)).sort((a, b) => b.chunks - a.chunks);
}

// ---------- step 3: what goes into the lorebook ----------

const KIND_TYPE = { person: 'person', place: 'place', faction: 'faction', item: 'item', term: 'custom', rule: 'custom', event: 'history' };
const CAPS = { person: 40, place: 25, faction: 20, item: 20, custom: 25, history: 10 };
const MAIN = 15; // the most-mentioned records get longer entries
const ENOUGH = 40; // below this many entries, things seen in one part only are let in too

/**
 * Pick what is worth an entry: things mentioned in at least two chunks, the most mentioned first, up to a
 * cap per type so a long book does not make a lorebook nobody can read. A short book has few of those, so
 * things seen in one chunk only fill it up to ENOUGH, the ones with the most to say first. Of those, someone who
 * walks through one scene is left out, while a word other entries keep using (灯籍) is let in with a single fact.
 */
export function pickRecords(recs, { chunks }) {
    const tiny = chunks < 6; // a story rather than a book: everything in it may matter
    const count = {};
    const fits = (r) => {
        const type = KIND_TYPE[r.kind] ?? 'custom';
        if (!r.facts.length || (count[type] ?? 0) >= CAPS[type]) return false;
        count[type] = (count[type] ?? 0) + 1;
        return true;
    };
    const picked = recs.filter(r => r.chunks >= 2 && fits(r));
    if (picked.length < ENOUGH) {
        const used = (r) => recs.reduce((n, o) => n + (o === r ? 0 : o.facts.filter(f => f.text.includes(r.name)).length), 0);
        const once = recs.filter(r => r.chunks < 2).map(r => ({ r, n: r.facts.length, used: used(r) }))
            .filter(({ r, n, used }) => tiny || (r.kind === 'person' ? n >= 3 || (n >= 2 && used >= 2) : n >= 2 || used >= 3))
            .sort((a, b) => b.n + Math.min(b.used, 3) - a.n - Math.min(a.used, 3));
        for (const { r } of once) { if (picked.length >= ENOUGH) break; if (fits(r)) picked.push(r); }
    }
    return picked.map(({ cids, ...r }, i) => ({ ...r, main: i < MAIN && (tiny || r.chunks >= 2) }));
}

const bare = (n) => String(n).replace(/[《》「」『』【】〈〉“”]/g, '').trim(); // nobody types the marks of 《沉河杂记》
// 渡口的人都叫她提灯人。: what people call someone, when a fact says so and nothing follows it.
const CALLED = /(?:人称|外号|绰号|称号是?|都?叫[她他作]|被?称[她他为作]+)[“「『]?([\u3400-\u9fff]{2,6})(?=[”」』。，,；;]|$)/g;

/**
 * Keywords for each record: its name and aliases that are specific enough. An alias is used by one entry only: the
 * record whose name it is, or else the one mentioned most. Two records with the same name both keep it, or one
 * would never appear. A Chinese keyword matches inside longer ones, so 阿砚姑娘 is not needed next to 阿砚. At most 8.
 * @returns {Map<number, string[]>}
 */
export function pickKeys(recs) {
    const owner = new Map();
    const usable = (n) => goodName(n) && !(hasCjk(n) && (n.length < 2 || n.length > 8));
    const called = (r) => (r.kind === 'person' ? r.facts.flatMap(f => [...f.text.matchAll(CALLED)].map(m => m[1])).filter(n => !OFFICE.test(n)) : []);
    const names = new Map(recs.map(r => [r.id, [r.name, ...r.aliases, ...called(r)].map(bare).filter(usable)]));
    for (const r of recs) if (usable(bare(r.name)) && !owner.has(squash(r.name))) owner.set(squash(r.name), r.id);
    for (const r of recs) for (const n of names.get(r.id)) if (!owner.has(squash(n))) owner.set(squash(n), r.id); // recs are sorted by mentions
    const out = new Map();
    for (const r of recs) {
        const main = squash(r.name);
        const own = names.get(r.id).filter((n, i, a) => (owner.get(squash(n)) === r.id || squash(n) === main) && a.findIndex(x => squash(x) === squash(n)) === i);
        const keys = own.filter(n => squash(n) === main || !hasCjk(n) || !own.some(x => x !== n && hasCjk(x) && n.includes(x)));
        // A name too long to be typed, with nothing shorter: better a keyword that the checks point at than none.
        if (!keys.length && goodName(bare(r.name))) keys.push(bare(r.name));
        out.set(r.id, keys.slice(0, 8));
    }
    return out;
}

const WRITE_RULES = [
    'You write lorebook entries for SillyTavern roleplay from facts collected out of a book.',
    'Use only the facts given. Never add what you know about the book from elsewhere.',
    'Each entry is sent to the model on its own, so it starts with its subject\'s name ("萧炎是…", "Greymoor Station is…"), never "he" or "it".',
    'Plain facts in the third person. Records marked [main]: 140 to 210 Chinese characters, or 100 to 160 words; the others: 50 to 130 Chinese characters, or 35 to 90 words, shorter when the facts are few. Identity first, then what matters in play: looks, abilities, ties to others, what they want, how they talk, what things cost, what a visitor finds. What matters is the world a player walks into, not a retelling of what the main character did.',
    'Facts carry their chapter. When something changed over the book, give the latest state and say briefly what it was before. A trouble that was put right later is over.',
    'Write about the world, not about the source: never mention the book, the text, chapters, records or facts, and never say that sources disagree. Where facts contradict each other about something that does not change (where a building stands, someone\'s age), use the later one and drop the other without a word: never invent a move or a change to explain both. Use 她 or 他 as the latest facts do.',
    'Summarise in your own words; do not copy sentences from the book.',
    'Never write {{char}}, and never describe the player ({{user}}).',
    'Write in the language of the facts.',
    'Reply with one JSON object and nothing else.',
];

/** One call writes up to 8 entries. chapterTitle(i) names chapter i for the facts. */
export function entriesPrompt(recs, { title = '', chapterTitle = (i) => `#${i + 1}` } = {}) {
    const blocks = recs.map(r => [
        `## id ${r.id}: ${r.name}${r.aliases.length ? `（${r.aliases.slice(0, 8).join('、')}）` : ''} [${r.kind}]${r.main ? ' [main]' : ''}`,
        ...spread(r.facts, r.main ? 22 : 12).map(f => `- (${chapterTitle(f.ch)}) ${f.text}`),
    ].join('\n'));
    const user = [
        'TASK: book_entries',
        ...(title ? [`BOOK: ${title}`] : []),
        'Write one entry for each record below.', '',
        ...blocks, '',
        'Reply exactly in this shape: {"entries":[{"id":0,"content":"…"}]}',
    ].join('\n');
    return { system: WRITE_RULES.join('\n'), user, maxTokens: recs.some(r => r.main) ? 4000 : 3000, temperature: 0.4 };
}

export function readEntries(raw, ids) {
    const j = readJson(raw);
    const ok = new Set(ids);
    const out = new Map();
    for (const e of (Array.isArray(j.entries) ? j.entries : [])) {
        const id = Number(e?.id); const content = str(e?.content);
        if (ok.has(id) && content) out.set(id, content);
    }
    if (!out.size) throw new Error('The model returned no usable lorebook entries.');
    return out;
}

// Facts noted under a place or a thing that may hold everywhere: 灯灭了，人就会忘了自己的名字.
const LAW = /规矩|必须|不得|不能|不许|禁止|禁忌|否则|就会|都会|便会|代价|凡是|只要|一旦|只有.+才|了，[^，。；]{0,6}[就便会]|must|never|cannot|forbidden|whoever|anyone who|the price|costs?\b|\blaw/i;

/** The always-on part: what the world is, and the rules that hold everywhere. From the most-mentioned records. */
export function overviewPrompt(recs, { title = '' } = {}) {
    const rules = recs.filter(r => r.kind === 'rule').slice(0, 8);
    const main = recs.filter(r => r.kind !== 'rule').slice(0, 12);
    const laws = recs.filter(r => r.kind !== 'rule' && r.kind !== 'person').slice(0, 40).flatMap(r => r.facts.filter(f => LAW.test(f.text)).slice(0, 5).map(f => `- ${r.name}: ${f.text}`)).slice(0, 24);
    const user = [
        'TASK: book_overview',
        ...(title ? [`BOOK: ${title}`] : []),
        'THE MOST IMPORTANT RECORDS:',
        ...main.map(r => `- ${r.name} [${r.kind}]: ${spread(r.facts, 4).map(f => f.text).join(' ')}`),
        ...(rules.length ? ['RULES OF THE WORLD:', ...rules.map(r => `- ${r.name}: ${spread(r.facts, 12).map(f => f.text).join(' ')}`)] : []),
        ...(laws.length ? ['OTHER FACTS, SOME OF WHICH MAY BE LAWS OF THIS WORLD:', ...laws] : []),
        '',
        'Write:',
        '- "overview": 3 to 5 sentences: what this world is, its tone, its main place and what life there is about, as it is now. Name the world or the main place. Never sum up the plot (no "the story revolves around", 故事围绕…) and give away no secret or ending.',
        '- "rules": 0 to 2 short rules that hold everywhere (the power system, what magic costs, the law everyone fears), each with a short title. The first is the law this world turns on (what is unlike our world, and what it costs), even when the records note it under a place or a thing. Only if the records show them. A rule made of several parts (three taboos, five ranks) lists every part the records give.',
        'Use only these records. Plain facts, in the language of the records. Never write {{char}}.',
        'Reply exactly in this shape: {"overview":"…","rules":[{"title":"…","content":"…"}]}',
    ].join('\n');
    return { system: 'You write the always-on part of a SillyTavern lorebook. Reply with one JSON object and nothing else.', user, maxTokens: 3000, temperature: 0.4 };
}

export function readOverview(raw) {
    const j = readJson(raw);
    const overview = str(j.overview);
    if (!overview) throw new Error('The model returned no usable lorebook entries.');
    const rules = (Array.isArray(j.rules) ? j.rules : []).map(r => ({ title: str(r?.title), content: str(r?.content) })).filter(r => r.content).slice(0, 2);
    return { overview, rules };
}

/**
 * Everything -> Cardsmith's world entries ({type, comment, keys, content, constant}), ready for the World step
 * (review, checks, save). Records the model wrote nothing for are left out.
 */
export function bookLore({ title, overview, rules = [], recs, written, keys }) {
    const lore = [{ type: 'overview', comment: title || 'Overview', keys: [], content: overview, constant: true }];
    for (const r of rules) lore.push({ type: 'rule', comment: r.title || 'Rule', keys: [], content: r.content, constant: true });
    const always = new Set(rules.map(r => squash(r.title)).filter(Boolean));
    let i = 0;
    for (const r of recs) {
        const content = written.get(r.id); const k = keys.get(r.id) ?? [];
        if (!content || !k.length) continue;
        if ((r.kind === 'rule' || r.kind === 'term') && [r.name, ...r.aliases].some(n => always.has(squash(n)))) continue; // already always on
        // The book's main people and places come first when SillyTavern has to choose, after the always-on entries.
        // One step only: a place or a power brings in the people and things it names (walk into the inn, and the
        // innkeeper is there), those bring in nothing more, and no entry brings in a place.
        const type = KIND_TYPE[r.kind] ?? 'custom'; const opens = type === 'place' || type === 'faction';
        lore.push({ type, comment: r.name, keys: k, content, constant: false, order: Math.max(10, 149 - (i++)), ...(opens ? { noPull: true } : { noChain: true }) });
    }
    return lore;
}
