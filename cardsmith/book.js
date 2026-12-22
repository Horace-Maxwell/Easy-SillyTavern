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

// The most common characters of Chinese (both scripts), Japanese and Korean: any real text is full of them, and a
// text read in the wrong encoding has next to none.
const FREQUENT = /[的一是不了在人有我他她这這个個上们們来來到说說のはをにたてとがいしるこなかりも이다는을가에의고하지]/g;

/** UTF-16 without its mark: read with the bytes swapped, a text has next to no letters, line breaks or common characters. */
function utf16(sample) {
    const real = (name) => (new TextDecoder(name).decode(sample).match(new RegExp(`${FREQUENT.source}|[\\n -~\u3000]`, 'g')) ?? []).length;
    return real('utf-16be') > real('utf-16le') ? 'utf-16be' : 'utf-16le';
}

/** The encoding of a text file without a mark at its start that is not Unicode. */
function oldEncoding(sample) {
    const high = sample.reduce((n, b) => n + (b > 127), 0);
    const scored = ['gb18030', 'big5', 'shift_jis', 'euc-kr'].map(name => {
        const wide = new TextDecoder(name).decode(sample).replace(/[\0-\x7f]/g, '');
        return { name, share: ((wide.match(FREQUENT) ?? []).length - (wide.match(/\ufffd/g) ?? []).length) / (wide.length || 1) };
    }).sort((a, b) => b.share - a.share);
    if (scored[0].share > 0.05) return scored[0].name;
    // Letters with an accent and curly quotes here and there in plain letters: a Western file.
    return high < sample.length * 0.2 ? 'windows-1252' : 'gb18030';
}

/** Bytes of a .txt file -> text: UTF-8, UTF-16, or what old Chinese, Japanese, Korean and Western files are written in. */
export function decodeBook(bytes) {
    let end = bytes.length; while (end && !bytes[end - 1]) end--; // some downloads are padded with zeros
    const sample = bytes.subarray(0, Math.min(end, 300000));
    const zeros = sample.reduce((n, b) => n + !b, 0);
    const marked = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : '';
    let text;
    if (marked) text = new TextDecoder(marked).decode(bytes);
    // In UTF-16 every other byte of the spaces, line breaks and Latin letters is zero. One zero alone is only a slip.
    else if (zeros > sample.length / 50) text = new TextDecoder(utf16(sample)).decode(bytes);
    else {
        text = new TextDecoder('utf-8').decode(bytes);
        // A few broken bytes in a UTF-8 file (cut off, or put together from pieces) do not make it another encoding.
        const bad = (text.match(/\ufffd/g) ?? []).length;
        if (bad && (text.match(/[^\0-\x7f\ufffd]/g) ?? []).length < bad * 20) text = new TextDecoder(oldEncoding(sample)).decode(bytes);
    }
    return text.replace(/^\ufeff/, '').replace(/\0/g, '').replace(/\r\n?/g, '\n');
}

const NUM = '0-9０-９零〇一二三四五六七八九十百千万萬两兩壹贰貳叁參肆伍陆陸柒捌玖拾佰仟';
// 第一节课, 第一部手机, 第一回来 and the like are no headings; 第三章来客 is one.
const UNIT = '(?:章(?!程)|回(?![合来家目])|[节節](?![课課目奏点])|卷|集(?![团合])|部(?![分队门长手电落作])|篇(?!幅)|幕(?!僚)|[话話](?![题題]))';
const WORDS = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const WORD = `(?:(?:${TENS.join('|')})(?:[- ](?:${WORDS.slice(0, 9).join('|')}))?|${[...WORDS].reverse().join('|')})`;
// A heading line: 第十二章 / 第3回 / 卷一 / Chapter 12 / Chapter Twenty-One / 序章 / 楔子 …, with an optional title after it.
// Downloaded web novels add "正文 ", "☆、" or 【…】 around it, and often no space before the title.
const HEADING = new RegExp(`^[ \\t　]*(?:正文[ \\t　]*|☆、?|【)?(?:第[${NUM}]+${UNIT}|卷[${NUM}]+|(?:chapter|part|book|volume)[ \\t]+(?:[0-9]+|[ivxlc]+|${WORD})\\b|(?:序章|序言|前言|楔子|引子|尾声|尾聲|终章|終章|后记|後記)(?=$|[ \\t　:：—–·、【】「《（(.-])|(?:prologue|epilogue|foreword|afterword)(?=[ \\t]*(?:$|[:.—–-]))|番外篇?[${NUM}]*)[^\\n]{0,60}$`, 'gim');
const HAS_CHAPTER = new RegExp(`第[${NUM}]+[章回节節篇幕话話]|\\bchapter\\s`, 'i');
// A heading for a volume only (第一卷 初入江湖), when the chapter heading follows right after it.
const VOLUME = new RegExp(`^(?:正文[ \\t　]*|☆、?|【)?(?:第[${NUM}]+[卷部集]|卷[${NUM}]+|(?:part|book|volume)\\s)`, 'i');
const ENGLISH = new RegExp(`^\\s*(?:chapter|part|book|volume)\\s+(?:[0-9]+|[ivxlc]+|${WORD})\\b(.*)$`, 'i');

/** Is this line a heading, or prose that happens to start like one (第一回、第二回他都忍了。 / Chapter I had copied the day before)? */
function isHeading(line) {
    const en = line.match(ENGLISH)?.[1];
    if (en === undefined) return !/[。！？!?，,；;”」』…]\s*$/.test(line);
    if (/[,;]\s*$/.test(line)) return false;
    // A title comes after a colon or the like, or starts with a capital and does not end like a sentence.
    return /^\s*$|^\s*[:.|—–-]/.test(en) || (/^\s+["“'‘([]?[\p{Lu}0-9]/u.test(en) && !/[.!?…”"']\s*$/.test(en));
}

// A bare number, with or without a title: 一　间隔 / 1. 雨夜 / 01 雨夜 / （三） / II. The Ferry. Only used when a book has no other chapters.
// Plain numerals only: 陆 is also a surname, and 两 never numbers a chapter.
const NUMBERED = new RegExp(`^[ \\t　]*([（(【]?)([0-9０-９]{1,5}|[零〇一二三四五六七八九十百千]{1,9}|[IVXLC]{1,8}(?=[ \\t]*(?:[.:：]|$)))[）)】]?(?:[ \\t　]*[、.．:：][ \\t　]*|[ \\t　]+|$)([^\\n]{0,40})$`, 'gm');
const DIGITS = { 零: 0, 〇: 0, 一: 1, 壹: 1, 二: 2, 两: 2, 兩: 2, 贰: 2, 貳: 2, 三: 3, 叁: 3, 參: 3, 四: 4, 肆: 4, 五: 5, 伍: 5, 六: 6, 陆: 6, 陸: 6, 七: 7, 柒: 7, 八: 8, 捌: 8, 九: 9, 玖: 9 };
const UNITS = { 十: 10, 拾: 10, 百: 100, 佰: 100, 千: 1000, 仟: 1000, 万: 10000, 萬: 10000 };
const ROMAN = { i: 1, v: 5, x: 10, l: 50, c: 100 };
/** 12, １２, 十二, 一百零三, 一二, XII, twenty-one -> a number; NaN for anything that is not one (十十, 百千). */
function toNumber(s) {
    s = s.normalize('NFKC').toLowerCase();
    if (/^\d+$/.test(s)) return Number(s);
    if (/^(?:xc|xl|l?x{0,3}|c{1,3}(?:xc|xl|l?x{0,3}))(?:ix|iv|v?i{0,3})$/.test(s)) return [...s].reduce((n, c, i) => n + (ROMAN[c] < (ROMAN[s[i + 1]] ?? 0) ? -1 : 1) * ROMAN[c], 0);
    if (/^[a-z]/.test(s)) {
        const [a, b] = s.split(/[- ]/); const ten = TENS.indexOf(a);
        return ten >= 0 ? (ten + 2) * 10 + (b ? WORDS.indexOf(b) + 1 : 0) : WORDS.indexOf(a) + 1 || NaN;
    }
    if (![...s].some(c => UNITS[c])) { const d = [...s].map(c => DIGITS[c]); return d.includes(undefined) ? NaN : Number(d.join('')); }
    let n = 0; let d = 0; let unit = Infinity;
    for (const c of s) {
        if (UNITS[c]) { if (UNITS[c] >= unit) return NaN; unit = UNITS[c]; n += (d || 1) * unit; d = 0; } else if (c in DIGITS) d = DIGITS[c]; else return NaN;
    }
    return n + d;
}

const SHORT = 40; // a heading with less text than this under it may be a line in a table of contents
const bodies = (heads, end) => heads.map((h, i) => (heads[i + 1]?.start ?? end) - h.start - (h.len ?? h.title.length));
const KEYS = new RegExp(`第([${NUM}]+)(${UNIT})|卷([${NUM}]+)|\\b(chapter|part|book|volume)\\s+([0-9]+|[ivxlc]+|${WORD})\\b|番外篇?([${NUM}]*)`, 'gi');
const CHAPTER_KEY = /^[章回节篇幕话]/;
/** What a heading is, whatever its title says: 正文 第2章【斗之气】 and 第二章 -> 章2. "第一卷 · 第一章", or a contents line with three chapters on it, gives them all. */
const headKeys = (title) => {
    const keys = [...title.matchAll(KEYS)].map(m => {
        const num = (s) => toNumber(s) || s;
        if (m[1]) return `${{ 節: '节', 話: '话' }[m[2]] ?? m[2]}${num(m[1])}`;
        if (m[3]) return `卷${num(m[3])}`;
        if (m[4]) return `${{ chapter: '章' }[m[4].toLowerCase()] ?? '卷'}${num(m[5])}`;
        return `番外${m[6] ? num(m[6]) : ''}`;
    });
    return keys.length ? keys : [squash(title.replace(/^正文|^☆、?/, ''))];
};

/**
 * A table of contents lists the headings with no text under them. Drop a heading when the same one, with text,
 * is elsewhere; inside a run of three or more such lines the number is enough (a contents page may give a title
 * the chapter itself lacks, or the other way round). A line with several chapters on it is always contents.
 */
function dropContents(heads, text) {
    // What is under a heading, not counting lines like "3. 灯铺": a contents page lists those under its volumes.
    const body = heads.map((h, i) => text.slice(h.start + h.title.length, heads[i + 1]?.start ?? text.length).replace(NUMBERED, '').trim().length);
    const keys = heads.map(h => headKeys(h.title));
    const row = keys.map(k => k.filter(x => CHAPTER_KEY.test(x)).length >= 2);
    const real = (k) => body[k] >= SHORT && !row[k];
    const titles = new Set(heads.flatMap((h, i) => (real(i) ? [h.title, ...h.title.split(' · ')] : [])));
    const full = new Set(keys.flatMap((k, i) => (real(i) ? k : [])));
    const run = new Set(); const last = new Set();
    for (let i = 0; i < heads.length;) {
        let j = i; while (j < heads.length && body[j] < SHORT) j++;
        // The last line of the contents may have a preface under it: the chapter itself comes later.
        const again = j > i && j < heads.length && heads.some((h, k) => k > j && real(k) && keys[k].some(x => keys[j].includes(x)));
        if (j - i + again >= 3) { for (let k = i; k < j; k++) run.add(k); if (again) last.add(j); }
        i = j + 1;
    }
    return heads.filter((h, i) => !last.has(i) && !(row[i] && keys[i].every(k => full.has(k)))
        && (body[i] >= SHORT || !(titles.has(h.title) || (run.has(i) && keys[i].some(k => full.has(k))))));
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
        all.push({ title: m[0].trim().replace(/\s+/g, ' '), start: m.index, len: m[0].length, n, style: `${m[1]}${/[0-9０-９]/.test(m[2]) ? 1 : /[IVXLC]/.test(m[2]) ? 'I' : '一'}` });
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
    let heads = [...text.matchAll(HEADING)].filter(m => isHeading(m[0]))
        .map(m => ({ title: m[0].trim().replace(/\s+/g, ' '), start: m.index }));
    // Chapters that are only numbered, with nothing but 楔子, 尾声 or volumes (or one stray 第一回 in the prose) written out.
    const numbered = numberedHeads(text);
    if (numbered.length > 3 * heads.filter(h => HAS_CHAPTER.test(h.title)).length) heads = [...heads, ...numbered].sort((a, b) => a.start - b.start);
    // 第一卷 初入江湖 straight above 第一章 …: one chapter, "第一卷 初入江湖 · 第一章 …".
    heads = heads.reduce((out, h) => {
        const prev = out[out.length - 1];
        if (prev && !prev.joined && VOLUME.test(prev.title) && !HAS_CHAPTER.test(prev.title) && !VOLUME.test(h.title) && h.start - prev.start < 80 + prev.title.length) {
            out[out.length - 1] = { title: `${prev.title} · ${h.title}`, start: prev.start, joined: true };
        } else out.push(h);
        return out;
    }, []);
    heads = dropContents(heads, text);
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
        if (/[\ud800-\udbff]/.test(text[s + at - 1])) at--; // not through the middle of an emoji or a rare character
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

/** Characters and rough tokens: Chinese, Japanese and Korean are about 0.6 tokens a character, other text about 4 characters a token. */
export function bookTokens(text) {
    const cjk = (text.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g) ?? []).length;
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
    'Never turn one occasion or a rumour into a rule: keep the condition ("in heavy rain the ferry stays tied up", "outsiders say…"), and when the passage corrects a saying a few lines later (不是死，是忘), record only the correction.',
    'Places and groups change too: record where they stand, what they look like and what happened to them in this passage, also when they are already known.',
    'Each fact needs "quote": 6 to 30 characters copied exactly, character for character, from the passage, where that fact is shown. Copy; do not translate, fix or shorten inside it.',
    'Give a named minor character with a job a player could meet (a patrol captain, a shopkeeper) an entry. Skip nameless extras (a waiter, a passer-by) and things only mentioned in passing with nothing to say about them.',
    'At most 18 entries; up to 6 facts for the one or two the passage is most about, at most 4 for the others; the important ones first.',
    'Write names and facts in the language of the passage.',
    'Reply with one JSON object and nothing else.',
];
const EXTRACT_SHAPE = '{"entries":[{"name":"…","kind":"person|place|faction|item|term|rule|event","aliases":["…"],"facts":[{"text":"…","quote":"…"}]}]}';

// Words that go with a revealed identity: strong ones say it, weak ones only may.
const REVEAL = /本名|真名|原名|化名|假名|真[实實]身份|真正的身份|[两兩三四][个個]字.{0,8}(?:取|起|叫)|改(?:了)?名|[取起]名叫|(?:[随隨]手|自己|[给給]自己)(?:取|起)的|冒充|假扮|real name|true name|true identity|alias\b|in disguise|none other than|under the name|pretend(?:ed|ing)? to be/i;
const MAY_REVEAL = /(?:^|[“"'‘，,。！？!?\s])是我(?=[。，,！!？?”"'’\s]|$)|你(?:本|原)?叫(?![什啥我他她做人你])|我就是|你就是|[他她]就是|原[来來][你他她]?是|原[来來][是就]|竟然?是|名字(?:叫|是)|\b(?:I am|I'm|[Yy]ou are|[Yy]ou're|(?:was|is) (?:really|actually)) (?:really |actually |the |your )?(?=[A-Z])/;

/**
 * Lines of the passage that may say two names are one person, for the model to check one by one: in a long
 * passage a single line like 灰先生三个字，是我随手取的 is easily passed over. A line that only may say it needs a
 * name already known, in it or in the line before (“是我。”他说).
 */
export function revealLines(passage, known = [], max = 6) {
    const names = known.filter(n => n.length > 1); const has = (s) => names.some(n => s.includes(n));
    const lines = passage.split('\n').map(s => s.trim()).filter(Boolean);
    return lines.map((s, i) => ({ s, i, score: REVEAL.test(s) ? 4 + has(s) : !MAY_REVEAL.test(s) ? 0 : has(s) ? 2 : i > 0 && has(lines[i - 1]) ? 1 : 0 }))
        .map(l => (l.score === 1 ? { ...l, s: `${lines[l.i - 1].slice(-60)} ${l.s}` } : l)) // “是我。”他说 needs the line that names him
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

/**
 * The model's reply for one chunk -> [{name, kind, aliases, facts: [{text, quote}]}]. An empty list is a valid
 * answer; a reply without a list is none, or that part of the book would be left out without a word.
 * last: this is the second try, so a reply that was cut off is read as far as it goes.
 */
export function readExtract(raw, { last = false } = {}) {
    const j = readJson(raw, { list: true, partial: last });
    const inner = (o) => o?.entries ?? o?.entities ?? o?.records ?? o?.items;
    const list = !Array.isArray(j) ? inner(j) ?? (j.name && j.facts ? [j] : null) : Array.isArray(inner(j[0])) ? j.flatMap(o => inner(o) ?? []) : j;
    const usable = Array.isArray(list) ? list.filter(e => e && typeof e === 'object') : [];
    if (!Array.isArray(list) || (list.length && !usable.length)) throw new Error('The model returned no usable lorebook entries.');
    const out = usable.map(e => {
        let kind = str(e.kind ?? e.type).toLowerCase();
        kind = KINDS.includes(kind) ? kind : (KIND_ALIAS[kind] ?? 'term');
        const aliases = (Array.isArray(e.aliases) ? e.aliases : []).map(str).filter(Boolean);
        const facts = (Array.isArray(e.facts) ? e.facts : []).map(f => (typeof f === 'string' ? { text: f.trim(), quote: '' } : { text: str(f?.text), quote: str(f?.quote) })).filter(f => f.text);
        return { name: str(e.name), kind, aliases, facts };
    }).filter(e => e.name);
    // The second reply was cut off as well: these are the entries it finished, and the page says that some are missing.
    return j.cut ? Object.defineProperty(out, 'cut', { value: true }) : out;
}

// Compare text without spaces, punctuation or quote styles, in one width and one case: models change those when copying.
const squash = (s) => String(s).normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');

/** The same, and for each character left over the place in the text it came from: the quotes are found again by it. */
function squashMap(text) {
    let out = ''; const from = [];
    // A letter with its marks at a time: NFKC joins those (ｶﾞ -> ガ).
    for (const m of String(text).matchAll(/[^\p{M}\uff9e\uff9f][\p{M}\uff9e\uff9f]*|[\p{M}\uff9e\uff9f]+/gu)) {
        const s = squash(m[0]); out += s;
        for (let i = 0; i < s.length; i++) from.push([m.index, m.index + m[0].length]);
    }
    return { out, from };
}

/** The places [start, end] where the quote is in the passage. A quote the model shortened with … counts when its pieces are there, in order. */
function quoted(hay, quote) {
    const parts = String(quote).split(/…+|\.{3,}/).map(squash).filter(Boolean);
    if (parts.join('').length < 4) return [];
    if (parts.length > 1 && parts.some(p => p.length < 2)) return [];
    const found = [];
    // Try each place the first piece occurs: a name is often in the chunk well before the quote.
    for (let s = hay.indexOf(parts[0]); s >= 0; s = hay.indexOf(parts[0], s + 1)) {
        let at = s + parts[0].length; let ok = true;
        for (const p of parts.slice(1)) {
            const i = hay.indexOf(p, at);
            if (i < 0 || i - at > 300) { ok = false; break; } // the pieces are close together, as in one quote
            at = i + p.length;
        }
        if (ok && found.push([s, at]) >= 20) break;
    }
    return found;
}

/**
 * Keep only facts whose quote really is in the passage, and the names that occur in it.
 * known: names already in the lorebook, which may stand as a name even where this passage uses another one.
 * chapters: where each chapter starts in the passage ({ch, at}), so a fact knows the chapter its quote is in.
 * Each fact gets at: [start, end], where its quote is in the passage.
 * @returns {{entries: object[], kept: number, dropped: number}}
 */
export function verifyExtract(entries, passage, known = [], chapters = []) {
    const hay = squash(passage); const map = squashMap(passage);
    const where = ([a, z]) => (map.out === hay ? { at: [map.from[a][0], map.from[z - 1][1]] } : {});
    const marks = chapters.map(c => ({ ch: c.ch, at: squash(passage.slice(0, Math.max(0, c.at))).length }));
    // A short quote can occur twice: the place whose surroundings sound most like the fact is meant.
    const place = (found, text) => {
        if (found.length < 2 || marks.length < 2) return found[0];
        const p = [...pairs(squash(text))]; const near = ([at]) => { const s = hay.slice(Math.max(0, at - 30), at + 80); return p.filter(x => s.includes(x)).length; };
        return found.reduce((best, f) => (near(f) > near(best) ? f : best));
    };
    const chapterAt = (at) => marks.reduce((ch, m) => (m.at <= at ? m.ch : ch), marks[0]?.ch);
    const inText = (n) => { const s = squash(n); return s.length > 0 && hay.includes(s); };
    const knownSet = new Set(known.map(squash).filter(Boolean));
    let kept = 0; let dropped = 0;
    const out = entries.map(e => {
        const facts = e.facts.flatMap(f => {
            const found = quoted(hay, f.quote);
            if (!found.length) { dropped++; return []; }
            kept++; const hit = place(found, f.text);
            return [{ ...f, ...where(hit), ...(marks.length ? { ch: chapterAt(hit[0]) } : {}) }];
        });
        // A name the passage never uses is the model's own invention (a translation, or a name it knows
        // from later in the book): drop it, and let one the passage does use stand as the name.
        const aliases = e.aliases.filter(inText);
        // A known name stands only with something from this passage behind it.
        if (inText(e.name) || (knownSet.has(squash(e.name)) && (aliases.length || facts.length))) return { ...e, aliases, facts, ...(inText(e.name) ? {} : { away: true }) };
        if (!aliases.length) return null;
        const name = aliases.find(goodName) ?? aliases[0];
        return { ...e, name, aliases: aliases.filter(a => a !== name), facts };
    }).filter(Boolean);
    return { entries: out, kept, dropped };
}

// ---------- step 2: one record per person, place, … across the book ----------

// The lists below are in simplified characters; a name in traditional ones is looked up through this: 長老 -> 长老.
const TRAD = new Map(('爺爷長长門门幫帮閣阁莊庄師师輩辈聖圣將将軍军護护執执統统領领頭头婦妇櫃柜隊队會会後后書书東东棧栈館馆碼码廳厅廚厨廂厢當当藍蓝紅红黃黄綠绿漢汉輕轻發发獨独燈灯藥药糧粮雜杂貨货鐵铁綢绸緞缎鋪铺舖铺樓楼雲云'
    + '嵐岚宮宫島岛峯峰國国陸陆賀贺總总聾聋啞哑瘋疯禿秃駝驼闆板張张劉刘陳陈楊杨趙赵吳吴孫孙馬马羅罗鄭郑謝谢許许韓韩馮冯鄧邓蕭萧於于蔣蒋葉叶蘇苏呂吕盧卢鐘钟鍾钟譚谭範范賈贾韋韦鄒邹閆闫閻阎龍龙顧顾龔龚萬万錢钱'
    + '嚴严湯汤溫温齊齐喬乔龐庞顏颜聶聂魯鲁歐欧關关蘭兰寧宁紀纪畢毕單单塗涂駱骆鮑鲍華华饒饶陽阳時时農农繆缪簡简車车項项連连蘆芦麥麦婁娄竇窦黨党費费衛卫應应閔闵鄔邬邊边欒栾榮荣叢丛鞏巩遲迟鄺邝風风諸诸軒轩轅辕'
    + '親亲媽妈嬰婴醫医聞闻離离納纳劍剑俠侠賊贼僕仆稱称號号綽绰眾众們们來来為为學学計计員员駐驻經经營营規规須须則则價价誰谁實实兩两個个隨随給给滾滚別别進进開开閉闭動动認认嬸婶兒儿沒没並并難难懷怀據据說说傳传').match(/../g).map(([t, s]) => [t, s]));
const simp = (s) => String(s).replace(/[\u3400-\u9fff]/g, c => TRAD.get(c) ?? c);

// Forms of address and ranks that many people share in Chinese novels: never a name, never a keyword.
const GENERIC_ZH = new Set(('少爷 小少爷 公子 小姐 姑娘 少主 少宗主 族长 家主 宗主 掌门 门主 帮主 城主 阁主 殿主 教主 盟主 谷主 庄主 堡主 寨主 '
    + '长老 太上长老 老祖 老祖宗 师父 师傅 师尊 师娘 师叔 师伯 师祖 师兄 师姐 师弟 小师弟 师妹 小师妹 弟子 '
    + '前辈 晚辈 道友 仙子 圣女 圣子 陛下 殿下 皇帝 皇上 太子 公主 王爷 将军 大将军 大人 老爷 夫人 少夫人 老夫人 主人 主上 护法 执事 统领 '
    + '小子 少年 少女 青年 老者 老人 老头 老头子 老妇人 中年人 女子 男子 大哥 二哥 三哥 大姐 二姐 小弟 小妹 爷爷 奶奶 爹 娘 '
    + '本座 老夫 在下 阁下 兄弟 兄台 姐姐 妹妹 哥哥 弟弟 公公 婆婆 掌柜 小二 店小二 队长 会长 院长 校长 首领 族人 '
    // Rooms and streets any town has: a keyword like 地窖 fires on every cellar.
    + '地窖 后院 前院 院子 书房 山洞 东街 西街 南街 北街 大街 后山 客栈 茶馆 码头 大堂 大厅 厨房 柴房 后门 前门 城门 密室 地牢 正厅 厢房').split(' '));
// The same words with a rank or a colour in front, shared by whole clans and crowds: 三小姐, 二长老, 左护法, 灰衣人, 中年男子.
const GENERIC_ZH_RE = /^(?:(?:[大二三四五六七八九十小老]|第[一二三四五六七八九十]){1,2}(?:少爷|小姐|公子|皇子|王爷|公主|长老|夫人|姨娘|老爷|少主|师兄|师姐|师弟|师妹|弟子|殿下|当家|护法|执事)|[左右](?:护法|使|丞相|长老)|[黑白灰青蓝紫红黄褐绿](?:衣|袍|衫)(?:人|老者|男子|女子|汉子|少年|少女|青年)|蒙面(?:人|男子|女子)|(?:年轻|中年|老年|白发|独眼|刀疤|疤面)(?:人|男子|女子|汉子|老者|妇人|男人|女人)|(?:灯|药|当|布|米|粮|油|肉|书|茶|酒|杂货|铁匠|棺材|绸缎)(?:铺|铺子|店|楼|庄|行|坊))$/;
// An office one person holds at a time (云岚宗宗主): kept as a keyword, but two people can hold it, so it does not merge records.
const OFFICE = /(?:宗主|掌门|族长|家主|城主|帮主|阁主|殿主|教主|盟主|谷主|宫主|峰主|岛主|楼主|堂主|舵主|坊主|馆主|寨主|堡主|庄主|门主|司主|长老|护法|执事|统领|圣女|圣子|皇帝|大帝|女帝|国王|女王|队长|会长|院长|首领|将军|王爷|公主|太子)$/;
const isOffice = (n) => OFFICE.test(simp(n));

// Words many people share too, though a book can have a main character with no other name: 王后, 爸爸, the captain, his master.
const ROLE_ZH = new Set('先生 老板 朋友 家人 父亲 母亲 爸爸 妈妈 老爸 老妈 孩子 小孩 婴儿 男人 女人 国王 王后 女王 王子 士兵 守卫 医生 大夫 警察 老师 学生'.split(' '));
const GENERIC_EN = new Set(('sir madam madame lady lord master mistress miss mister captain colonel major general commander lieutenant sergeant corporal officer professor doctor nurse teacher student '
    + 'uncle aunt auntie grandfather grandmother grandpa grandma father mother dad mom mum papa mama son daughter brother sister cousin nephew niece husband wife widow child kid baby boy girl man woman lad lass '
    + 'king queen prince princess emperor empress duke duchess baron count countess knight squire guard guardsman soldier sailor servant maid butler priest monk nun bishop abbot judge mayor sheriff detective inspector constable '
    + 'boss chief leader president director manager owner landlord landlady innkeeper bartender barkeep keeper merchant shopkeeper driver cook clerk porter messenger stranger traveler traveller visitor guest friend neighbor neighbour '
    + 'people person narrator villagers crowd').split(' '));
/** Never what somebody is called in a lorebook: 少爷, 二长老, she. */
const noName = (n) => { const s = simp(String(n).trim()); return GENERIC_ZH.has(s) || GENERIC_ZH_RE.test(s) || /^(?:他|她|它|你|我|您|they|he|she|it|you|i|we|me|him|her|them|who|mr|mrs|ms|dr|st)\.?$/i.test(s); };
/** A word that many people are called by, whichever book it is. Big Brother, Old Major and the Little Prince are names. */
const sharedName = (n) => {
    const s = simp(String(n).trim());
    if (/^(?:the\s+)?(?:Old|Little|Big)\s+(?!(?:man|woman|lady|boy|girl|lad|child|kid)$)\p{Lu}\p{L}+$/iu.test(s) && /(?:Old|Little|Big)\s+\p{Lu}/u.test(s)) return false;
    const en = s.toLowerCase().replace(/^(?:(?:the|my|your|his|her|our|their|an?)\s+)?(?:(?:old|young|little|big|dear|good|poor|other|first|second|tall|strange)\s+)*/, '');
    return noName(s) || ROLE_ZH.has(s) || GENERIC_EN.has(en);
};
/** All that an entry has to go by may be such a word: The Doctor, The Kid and 王后 are names then, the captain is not. */
const onlyName = (n) => squash(n).length >= 2 && (hasCjk(n) || /\p{Lu}\p{L}*\W*$/u.test(n)) && !commonKey(String(n).trim()) && !noName(n);
/** A name good enough to identify something: not one Chinese character, not a common word or form of address. */
export const goodName = (n) => {
    const s = String(n).trim();
    return squash(s).length >= 2 && !commonKey(s) && !sharedName(s);
};
/** Somebody may be called by an everyday word all the same (Death, Storm, 白): a poor keyword, but their name. */
const wordName = (n) => !sharedName(n) && (hasCjk(n) ? /^\p{Lo}+$/u.test(n) : /^\p{Lu}\p{L}{2,}$/u.test(n) && !/(?:ing|body|one)$/i.test(n));

// What may merge with what: a person never merges with a place or a family that shares a name with them.
// A sect or a city is a place in one chapter and a faction in the next: those two share a group.
const GROUP = { person: 'p', place: 'lf', faction: 'lf' };
const group = (kind) => GROUP[kind] ?? 'o';

/**
 * Merge the per-chunk results into one record per thing. Two records are the same thing when they share
 * a name or alias (after squashing) and are the same sort of thing; a later model call merges what only a
 * reader can tell apart.
 * results: [{chunk: {id, from, to}, entries}]. names: only the names are wanted, so the facts are left out.
 * @returns {Rec[]} Rec: {id, name, kind, aliases (most used first), facts: [{text, ch, at, n, c}] (in book order), chunks, cids, first, last}
 * A fact's at: where its quote is in the book; n: the name it was noted under; c: the chunk.
 */
export function mergeRecords(results, { names: namesOnly = false } = {}) {
    const recs = []; const byName = new Map();
    const key = (kind, n) => `${group(kind)}:${squash(n)}`;
    for (const { chunk, entries } of results) {
        for (const e of entries) {
            const names = [...(goodName(e.name) || (e.kind === 'person' && wordName(e.name)) ? [e.name] : []), ...e.aliases.filter(goodName)];
            if (!names.length && onlyName(e.name)) names.push(e.name);
            if (!names.length) continue;
            // An office (宗主) is held by different people over the book: it joins records only when the
            // entry has no other name to go by.
            const own = names.filter(n => !isOffice(n));
            const joins = own.length ? own : [names[0]];
            const hits = [...new Set(joins.map(n => byName.get(key(e.kind, n))).filter(r => r !== undefined))];
            let r;
            if (hits.length) {
                r = hits[0];
                for (const other of hits.slice(1)) absorb(recs[r], recs[other], byName, r);
            } else {
                r = recs.length;
                recs.push({ id: r, names: new Map(), kinds: new Map(), facts: [], chunkSet: new Set(), ties: [], first: chunk.from, last: chunk.to, gone: false });
            }
            const rec = recs[r];
            for (const n of names) rec.names.set(n, (rec.names.get(n) ?? 0) + (n === e.name ? 2 : 1));
            for (const n of joins) if (!byName.has(key(e.kind, n))) byName.set(key(e.kind, n), r);
            rec.kinds.set(e.kind, (rec.kinds.get(e.kind) ?? 0) + 1);
            // Noted under a name this part uses; two names it uses for one person are known to be one from its last chapter on.
            const here = e.away && names.length > 1 ? names.slice(1) : names;
            if (!namesOnly) for (const f of e.facts) rec.facts.push({ text: f.text, ch: f.ch ?? chunk.from, ...(f.at ? { at: f.at } : {}), n: here[0], c: chunk.id });
            for (const n of here.slice(1)) rec.ties.push([here[0], n, chunk.to]);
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
    into.facts.push(...from.facts); into.ties.push(...from.ties);
    for (const c of from.chunkSet) into.chunkSet.add(c);
    into.first = Math.min(into.first, from.first); into.last = Math.max(into.last, from.last);
    from.gone = true;
}

/** Each pair of names once, with the first chapter by whose end the book has used both for one person. */
function firstTies(ties) {
    const by = new Map();
    for (const [a, b, ch] of ties) { const k = [a, b].sort().join('\n'); const was = by.get(k); if (!was || was[2] > ch) by.set(k, [a, b, ch]); }
    return [...by.values()];
}

const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

/** Facts in book order, each once. */
const tidyFacts = (facts) => {
    const seen = new Set();
    return [...facts].sort((a, b) => a.ch - b.ch).filter(f => { const k = squash(f.text); if (seen.has(k)) return false; seen.add(k); return true; });
};

// 陆师傅, 沈姑娘, 柳掌柜: a surname with a form of address. 陆瘸子, 王麻子, 贺老九: a surname with a nickname.
const ADDRESS = /^([\u3400-\u9fff]{1,2})(?:师傅|师父|掌柜|姑娘|先生|公子|小姐|大人|大夫|老板|老师|司主|队正|夫人|太太|大哥|大姐|大叔|大娘|大爷|婆婆|道长|总)$/;
const NICK = /(?:瘸|拐|瞎|聋|哑|麻|胖|瘦|傻|疯|呆|秃|矮|驼|胡|疤|鬼|猴)子$|^.老[一二三四五六七八九十大幺]$/;
/** The name in front of a form of address (陆 in 陆师傅), or null. */
const addressed = (n) => { const m = simp(n).match(ADDRESS); return m ? n.slice(0, m[1].length) : null; };
const isNickname = (n) => NICK.test(simp(n));
const SURNAMES = new Set('王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖萧田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付傅方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤温康施文牛樊葛邢安齐易乔伍庞颜倪庄聂章鲁岳翟殷詹申欧耿关兰焦俞左柳甘祝包宁尚符舒阮柯纪梅童凌毕单季裴霍涂成苗谷盛曲翁冉骆蓝路游辛靳欧管柴蒙鲍华喻祁蒲房滕屈饶解牟艾尤阳时穆农司卓古吉缪简车项连芦麦褚娄窦戚岑景党宫费卜冷晏席卫米柏宗瞿桂全佟应臧闵苟邬边卞姬师和仇栾隋商刁沙荣巫寇桑郎甄丛仲虞敖巩明佘池查麻苑迟邝云楚慕花风'.split(''));
const SURNAMES2 = new Set('欧阳 上官 司马 东方 独孤 南宫 夏侯 诸葛 尉迟 皇甫 公孙 慕容 长孙 宇文 司徒 司空 轩辕 令狐 百里 端木 呼延 拓跋 西门 东郭 北冥 澹台 公冶 闻人 钟离 赫连 完颜 纳兰 耶律 第五'.split(' '));
// 白面书生, 冷面判官, 花和尚: what someone is, not what they are named.
const EPITHETS = /(?:书生|道人|道士|道长|和尚|尼姑|老祖|老怪|真人|仙子|判官|剑客|刀客|侠客|娘子|郎君|[王神鬼魔尊圣侠叟翁婆怪])$/;
/** 沈砚秋, 贺九, 上官飞, 独孤求败: a surname and one or two more characters. */
const isEpithet = (n) => EPITHETS.test(simp(n));
const fullName = (n) => !isEpithet(n) && ((n.length <= 3 && SURNAMES.has(simp(n[0]))) || (n.length >= 3 && SURNAMES2.has(simp(n.slice(0, 2)))));
/** People are often called 陆师傅 or 陆瘸子 more than 陆怀舟; the entry is still named after the real name when the book gives it. */
function realName(name, all) {
    const address = addressed(name);
    if (address === null && !isNickname(name) && !isOffice(name)) return name;
    const full = all.filter(n => n !== name && /^[\u3400-\u9fff]{2,4}$/.test(n) && addressed(n) === null && !isOffice(n) && !isNickname(n) && !isEpithet(n) && !/^[阿小老]/.test(n));
    // 陆师傅 -> 陆怀舟; 砚秋姑娘, 阿砚姑娘 -> 沈砚秋; a false name -> the real one it was merged with (灰先生 -> 贺九).
    const given = (address ?? '').replace(/^[阿小老]/, '');
    return (!isOffice(name) && full.find(n => n[0] === name[0])) || (given && full.find(n => n.length > given.length && n.slice(1).includes(given))) || full.find(fullName) || name;
}

/**
 * Two records under the very same name, one of them noted in a part or two only: the model called a cat a person
 * once and a thing once, or a sandbank a term. They are one, and the kind seen more often is right. A person and a
 * place stay apart: a town may well be named after someone.
 */
function sameName(recs) {
    const by = new Map(); const gone = new Set();
    const THING = ['item', 'term', 'event'];
    for (const r of recs) { // sorted by chunks: the first is the one seen most
        const k = squash(r.name); const heads = by.get(k) ?? [];
        const head = r.chunks <= 2 && heads.find(h => h.kind !== r.kind && (THING.includes(r.kind) ? h.kind !== 'rule' : THING.includes(h.kind)));
        if (!head) { by.set(k, [...heads, r]); continue; }
        if (!THING.includes(r.kind) && r.chunks === head.chunks) head.kind = r.kind;
        fold(head, r); gone.add(r);
    }
    return gone.size ? recs.filter(r => !gone.has(r)).map((r, id) => ({ ...r, id })) : recs;
}

/** Put record r into head. */
function fold(head, r) {
    // The other record's own name goes near the front: it is how much of the book calls this one.
    head.aliases = [...new Set([...head.aliases.slice(0, 1), r.name, ...head.aliases.slice(1), ...r.aliases])].filter(n => n !== head.name);
    head.facts = tidyFacts([...head.facts, ...r.facts]);
    if (head.ties || r.ties) head.ties = firstTies([...(head.ties ?? []), ...(r.ties ?? [])]);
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
        return { id, name, kind, aliases, facts: tidyFacts(r.facts), chunks: r.chunkSet.size, cids: [...r.chunkSet], first: r.first, last: r.last, ...(aliases.length ? { ties: firstTies(r.ties) } : {}) };
    }).sort((a, b) => b.chunks - a.chunks || b.facts.length - a.facts.length).map((r, id) => ({ ...r, id }));
}

// A fact that says who someone really is, in the model's own words.
export const TELLS = /就是|真实身份|真實身份|本名|真名|化名|假名|又名|名叫|改名|冒充|real name|is really|true identity|alias\b/i;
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
    const seen = new Set(top); const names = top.flatMap(r => [r.name, ...r.aliases.slice(0, 3)]).filter(n => n.length >= 2);
    return [...top, ...recs.filter(r => !seen.has(r) && r.facts.some(f => TELLS.test(f.text) && names.some(n => !r.name.includes(n) && f.text.includes(n)))).slice(0, 60)];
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
    const j = readJson(raw, { list: true });
    const same = Array.isArray(j) ? j[0]?.same ?? j : j.same;
    if (!Array.isArray(same)) throw new Error('The model did not reply with JSON.');
    const ok = new Set(ids);
    return same.map(g => (Array.isArray(g) ? [...new Set(g.map(Number).filter(n => ok.has(n)))] : [])).filter(g => g.length > 1);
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
            // A person and a place never become one, unless both carry the very same name; a person and a thing do
            // when one name holds the other (墨团 / 黑猫墨团).
            if (!groups.has(group(r.kind))) {
                const [a, b] = [squash(r.name), squash(head.name)];
                const near = [group(r.kind), group(head.kind)].every(g => g !== 'lf') && (a.includes(b) || b.includes(a));
                if (a !== b && !near) continue;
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
const TINY = 6;
const ENOUGH = 40; // below this many entries, things seen in one part only are let in too

/**
 * Pick what is worth an entry: things mentioned in at least two chunks, the most mentioned first, up to a
 * cap per type so a long book does not make a lorebook nobody can read. A short book has few of those, so
 * things seen in one chunk only fill it up to ENOUGH, the ones with the most to say first. Of those, someone who
 * walks through one scene is left out, while a word other entries keep using (灯籍) is let in with a single fact.
 */
export function pickRecords(recs, { chunks }) {
    const tiny = chunks < TINY; // a story rather than a book: everything in it may matter
    const count = {};
    const fits = (r) => {
        const type = KIND_TYPE[r.kind] ?? 'custom';
        // A saying (握拳是心，张开是亮) is nothing anybody types as a keyword.
        if (!r.facts.length || [r.name, ...r.aliases].every(n => /[，。；！？]/.test(n)) || (count[type] ?? 0) >= CAPS[type]) return false;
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

// ---------- who is who: the user merges and splits what the model got wrong ----------

const uniq = (a) => [...new Set(a)];
/** What is left of a name without its form of address: 陆师傅 -> 陆, 阿砚 -> 砚, 裴司主 -> 裴. */
function core(n) {
    if (isNickname(n)) return n.replace(/^老/, '')[0];
    const s = addressed(n) ?? n; const m = simp(s).match(OFFICE);
    return (m ? s.slice(0, m.index) : s).replace(/^[阿小老]/, '').replace(/(?:老[头頭]|[老伯叔婶嬸姨爷爺婆哥姐儿兒])$/, '') || n;
}
/** Two names that plainly belong together: 贺九 / 贺老九, 沈砚秋 / 阿砚, Anna / Anna Karenina. Not 沈砚秋 / 沈砚白. */
function variant(a, b) {
    if (!hasCjk(a) || !hasCjk(b)) {
        const [x, y] = [a, b].map(n => n.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2));
        return x.length > 0 && y.length > 0 && (x.every(w => y.includes(w)) || y.every(w => x.includes(w)));
    }
    const [x, y] = [core(bare(a)), core(bare(b))];
    return [...x].every(c => y.includes(c)) || [...y].every(c => x.includes(c));
}

/**
 * Names that stand for one record although nothing in them says so (沈砚白 / 裴照川): the joins worth a look.
 * @returns {{key, id, name, names: string[], noted: number, facts: object[], told: boolean, since: number|null}[]} facts: what the book says
 * about it; told: whether one of them speaks of both names, or says outright who someone really is.
 */
export function joinedNames(recs) {
    return recs.flatMap(r => {
        const mine = [r.name]; const others = [];
        for (const n of r.aliases) {
            if (mine.some(m => variant(m, n))) { mine.push(n); continue; }
            const g = others.find(o => o.some(m => variant(m, n)));
            if (g) g.push(n); else others.push([n]);
        }
        return others.map(names => {
            const says = namer(names); const self = namer(mine);
            // All of these are noted about this one record, so a fact with the other name in it speaks of both.
            const about = r.facts.filter(f => (says(f.text) && !names.includes(f.n)) || (self(f.text) && names.includes(f.n)));
            const tells = uniq([...r.facts.filter(f => TELLS.test(f.text) && (says(f.text) || (self(f.text) && names.includes(f.n)))), ...about]);
            const each = [r.facts.find(f => mine.includes(f.n)), r.facts.find(f => names.includes(f.n))].filter(Boolean);
            return { key: `${r.id}:${[...names].sort().join('|')}`, id: r.id, name: r.name, names, noted: r.facts.filter(f => names.includes(f.n)).length, facts: (tells.length ? tells : each).slice(0, 3), told: tells.length > 0 };
        });
    });
}

// "X is Y" in so many words. A pretence (冒充), a rumour, a question or a denial is not.
const SAME = '就是|真实身份|真實身份|本名|真名|化名|假名|又名|又叫|也叫|人称|人稱|外号|绰号|綽號|改名|real name|is really|true identity|alias|also known as|also called|nicknamed?';
const IS = new RegExp(`${SAME}|是|即|\\bis\\b|\\bwas\\b`, 'i');
const UNSURE = /没有|沒有|不是|并非|並非|是否|是不是|难道|怀疑|懷疑|以为|以為|据说|據說|传闻|傳聞|可能|也许|或许|冒充|假扮|\?|？|\b(?:not|never|nobody|no one|whether|if|maybe|perhaps|may|might|suspects?|suspected|believes?|believed|thinks?|thought|rumou?rs?|rumou?red|claims?|claimed|pretends?|pretended|poses?|posed)\b/i;
const either = (names) => names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
/** Does one of these notes say outright that a and b, two lists of names, are one person? */
function saysOne(facts, a, b) {
    const END = "(?=$|[\\p{P}\\s]|之?后|以后|之後)(?!['’]s)"; const [A, B] = [either(a), either(b)]; const re = (list) => new RegExp(list.join('|'), 'iu');
    const is = (x, y) => `(?:${x})(?:,[^,]{0,30},)?\\s*(?:(?:其实|其實|实际上|原来|正|便|就)?(?:是|即)|(?:is|was) (?:really |actually |in fact |none other than )?)\\s*(?:${y})${END}`;
    const tells = (y) => `(?:${SAME})[^，。；,.;]{0,12}?(?:${y})${END}`;
    const both = re([is(A, B), is(B, A), `(?:${A})[^，。；,.;]{0,12}?${tells(B)}`, `(?:${B})[^，。；,.;]{0,12}?${tells(A)}`]); const [toB, toA] = [re([tells(B)]), re([tells(A)])];
    return facts.some(f => f.text.split(/(?<=[。；;!！?？]|\.\s)/).some(s => !UNSURE.test(s) && (both.test(s) || (a.includes(f.n) && toB.test(s)) || (b.includes(f.n) && toA.test(s)))));
}

/**
 * The names of a person as the book has them by the end of chapter `until`: one group for each person a reader still
 * takes them for, the one with the record's own name first. Names go together when they are forms of one another, when
 * a part of the book read by then uses both for one person, or when a note says outright that they are one.
 */
export function sides(r, until) {
    const out = [r.name, ...r.aliases].map(n => [n]); const any = namer([r.name, ...r.aliases]);
    const facts = out.length > 1 ? r.facts.filter(f => (f.ch ?? 0) <= until && IS.test(f.text) && any(f.text)) : [];
    const one = (a, b) => a.some(m => b.some(n => variant(m, n))) || (r.ties ?? []).some(([m, n, ch]) => ch <= until && ((a.includes(m) && b.includes(n)) || (a.includes(n) && b.includes(m)))) || (facts.length > 0 && saysOne(facts, a, b));
    for (let i = 0; i < out.length; i++) for (let k = i + 1; k < out.length; k++) if (one(out[i], out[k])) { out[i].push(...out.splice(k, 1)[0]); k = i; }
    return out;
}

// 提灯人, 老船工, 哑巴, 京城, 医院: words any story may use, though this book calls somebody or some place so.
const COMMON_ONE = /(?:[人者匠工夫客兵卒贼仆童婆汉妇娘女巴]|小二|孩子|老头)$|^[老小大](?!.*[·])/;
/** Is this word sure to be a name, so that it proves where it comes from? text: the whole book. */
export function trueName(n, kind, text) {
    if (!goodName(n)) return false;
    if (!hasCjk(n)) return /^\p{Lu}/u.test(n) && !new RegExp(`(?<![\\p{L}\\p{N}])${either([n.toLowerCase()])}(?![\\p{L}\\p{N}])`, 'u').test(text);
    if (kind !== 'person') return n.length > 2 && !/^[老小大]/.test(n);
    if (/[\u3040-\u30ff\uac00-\ud7af]/.test(n)) return true;
    return !COMMON_ONE.test(simp(n)) && (fullName(n) || (addressed(n) !== null ? n.length <= 3 : n.length > 2));
}

/** Does a fact say that its subject IS one of these? 就是巡河司司主裴照川。 does, 就是写信约沈砚秋去白骨滩的人 does not. */
const isReally = (names) => {
    const list = names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    return list ? new RegExp(`(?:${TELLS.source})[^，。；,.;]{0,12}?(?:${list})(?=$|[\\p{P}\\s])`, 'iu') : /$^/;
};

/**
 * Two people who may be one: a name inside the other's, a surname with a form of address next to a full name, or a
 * note that says who someone really is and names the other. picked: the ids with an entry; one of the two has one.
 * @returns {{key, a: Rec, b: Rec, facts: object[]}[]}
 */
export function maybeSame(recs, picked, max = 12) {
    const people = recs.filter(r => r.kind === 'person' && r.facts.length); const out = new Map();
    const add = (a, b, facts, score) => {
        const [x, y] = a.chunks > b.chunks || (a.chunks === b.chunks && a.id < b.id) ? [a, b] : [b, a];
        const key = `${x.id}+${y.id}`; const was = out.get(key);
        if (!was || was.score < score) out.set(key, { key, a: x, b: y, facts: facts.length ? facts : [x.facts[0], y.facts[0]], score });
    };
    const main = people.filter(r => picked.has(r.id));
    for (const a of main) {
        const names = [a.name, ...a.aliases].filter(goodName); const really = isReally(names);
        for (const b of people) {
            if (a === b) continue;
            const tells = b.facts.filter(f => really.test(f.text) && !names.some(n => b.name.includes(n)));
            if (tells.length) add(a, b, tells.slice(0, 2), 2);
            else if (goodName(b.name) && variant(a.name, b.name)) add(a, b, [], 1);
        }
    }
    return [...out.values()].sort((p, q) => q.score - p.score || q.b.chunks - p.b.chunks).slice(0, max);
}

const byChunks = (recs) => [...recs].sort((a, b) => b.chunks - a.chunks);

/** The user says these two are one. @returns {{recs: Rec[], changed: number[], gone: number[]}} The records given stay as they were. */
export function mergeTwo(recs, idA, idB) {
    const pair = [idA, idB].map(id => recs.find(r => r.id === id));
    if (pair.some(r => !r) || idA === idB) return { recs, changed: [], gone: [] };
    const [big, small] = byChunks(pair); const head = { ...big };
    fold(head, small);
    if (head.kind === 'person') { const all = [head.name, ...head.aliases]; head.name = realName(head.name, all); head.aliases = all.filter(n => n !== head.name); }
    return { recs: byChunks(recs.filter(r => r !== small).map(r => (r === big ? head : r))), changed: [head.id], gone: [small.id] };
}

/** The user says these names are somebody else: they become a record of their own, with the facts noted under them. */
export function splitNames(recs, id, names, newId) {
    const r = recs.find(x => x.id === id); const all = r ? [r.name, ...r.aliases] : [];
    const out = all.filter(n => names.includes(n)); const stay = all.filter(n => !names.includes(n));
    if (!out.length || !stay.length) return { recs, changed: [], gone: [] };
    const part = (id, list, facts) => {
        const used = (n) => facts.filter(f => f.n === n).length;
        const called = [...list].sort((a, b) => used(b) - used(a)); const name = r.kind === 'person' ? realName(called[0], called) : called[0];
        const cids = uniq(facts.map(f => f.c)); const chs = facts.map(f => f.ch);
        return { ...r, id, name, aliases: called.filter(n => n !== name), facts, cids, chunks: cids.length, first: chs.length ? Math.min(...chs) : r.first, last: chs.length ? Math.max(...chs) : r.last };
    };
    const a = part(id, stay, r.facts.filter(f => !out.includes(f.n))); const b = part(newId, out, r.facts.filter(f => out.includes(f.n)));
    if (stay.includes(r.name)) { a.name = r.name; a.aliases = stay.filter(n => n !== r.name); }
    return { recs: byChunks([...recs.flatMap(x => (x === r ? [a] : [x])), b]), changed: [id, newId], gone: [] };
}

/** The records with an entry after a merge or a split. Nobody else comes in or drops out because of it. */
export function repick(all, picked, changed, { chunks }) {
    const had = new Map(picked.map(r => [r.id, r])); const touched = new Set(changed);
    return all.filter(r => (had.has(r.id) || touched.has(r.id)) && r.facts.length).map((r, i) => {
        if (!touched.has(r.id)) return had.get(r.id);
        const { cids, ...rest } = r;
        return { ...rest, main: i < MAIN && (chunks < TINY || r.chunks >= 2) };
    });
}

// ---------- the entry beside its source ----------

/** The quote at [a, z] with the text around it, cut where a sentence starts or ends. */
export function excerpt(text, [a, z], pad = 0) {
    const room = pad || (hasCjk(text.slice(a, z)) ? 40 : 110); const END = /[。！？!?.\n]/; const CLOSE = /^[”’」』）)"]*/;
    let s = Math.max(0, a - room); let e = Math.min(text.length, z + room);
    const pre = text.slice(s, a); const post = text.slice(z, e);
    // Start after the first sentence end in reach, stop after the last one.
    const i = s === 0 ? -1 : pre.search(END); if (i >= 0) s += i + 1 + pre.slice(i + 1).match(CLOSE)[0].length;
    const ends = [...post].reduce((last, c, k) => (END.test(c) ? k : last), -1);
    const j = e === text.length ? -1 : ends; if (j >= 0) { e = z + [...post].slice(0, j + 1).join('').length; e += text.slice(e, e + 3).match(CLOSE)[0].length; }
    const tidy = (t) => t.replace(/[ \t\u3000\r]*\n\s*/g, '\n');
    return { before: tidy(text.slice(s, a)).trimStart(), hit: tidy(text.slice(a, z)), after: tidy(text.slice(z, e)).trimEnd(), cutStart: s > 0 && i < 0, cutEnd: e < text.length && j < 0 };
}

const bits = (s) => new Set([...(String(s).toLowerCase().match(/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g) ?? []).flatMap(w => [...pairs(w)]), ...(String(s).toLowerCase().match(/[a-z\u00c0-\u024f0-9]{4,}/g) ?? [])]);
/** For text with no record of its own (the overview, a rule, an entry the user added): the facts closest to each sentence. */
export function closestFacts(content, recs, max = 8) {
    const pool = recs.flatMap(r => r.facts); const s = String(content); const out = new Set(); let at = 0;
    for (const part of s.split(/(?<=[。！？!?;；\n])|(?<=\.)(?=\s)/)) {
        if (part.trim()) for (const i of nearest(s, at + part.length - part.trimStart().length + 1, pool)) out.add(pool[i]);
        at += part.length;
    }
    return [...out].slice(0, max);
}

/** The sentence of an entry around position `at`, and the facts closest to it in wording (their places in the list). */
export function nearest(content, at, facts, max = 2) {
    const s = String(content); const END = /[。！？!?;；\n]|\.(?=\s|$)/g;
    let a = 0; let z = s.length;
    for (const m of s.matchAll(END)) { if (m.index < at) a = m.index + 1; else { z = m.index; break; } }
    const want = bits(s.slice(a, z));
    const score = facts.map((f, i) => { const b = bits(f.text); const same = [...want].filter(x => b.has(x)).length; return { i, same, score: same / Math.sqrt(b.size + 4) }; }).filter(x => x.same >= 2).sort((p, q) => q.score - p.score);
    return score.filter(x => x.score >= score[0].score * 0.6).slice(0, max).map(x => x.i);
}

const bare = (n) => String(n).replace(/[《》「」『』【】〈〉“”]/g, '').trim(); // nobody types the marks of 《沉河杂记》
// 渡口的人都叫她提灯人。: what people call someone, when a fact says so and nothing follows it.
// Only what people in general say: 低声叫她阿砚 is one person speaking to another, 女人叫他闭嘴 is an order.
const CALLED = /(?:人称|外号|绰号|称号是?|(?:人|众人|人们|大家)(?:便|就|后来|如今)*叫[她他][为作]|都叫[她他][为作]?|被?叫[作做]|被称[为作]|称[她他][为作])[“「『]?([\u3400-\u9fff]{2,6})(?=[”」』。，,；;]|$)/g;
const ORDER = /[去来跑走滚快别不要把给回进出开住闭坐跪停退]|小心|放心|当心|动手|松手|留步|认罪/; // 大家都叫他快跑 is no name


/**
 * Keywords for each record: its name and aliases that are specific enough. An alias is used by one entry only: the
 * record whose name it is, or else the one mentioned most. Two records with the same name both keep it, or one
 * would never appear. A Chinese keyword matches inside longer ones, so 阿砚姑娘 is not needed next to 阿砚. At most 8.
 * @returns {Map<number, string[]>}
 */
export function pickKeys(recs) {
    const owner = new Map();
    // Names written in kana or hangul are longer: エドワード・エルリック.
    const usable = (n) => goodName(n) && !(hasCjk(n) && (n.length < 2 || n.length > (/[\u3040-\u30ff\uac00-\ud7af]/.test(n) ? 16 : 8)));
    const taken = new Set(recs.flatMap(r => [r.name, ...r.aliases]).map(squash));
    const called = (r) => (r.kind === 'person' ? r.facts.flatMap(f => [...simp(f.text).matchAll(CALLED)].map(m => { const at = m.index + m[0].lastIndexOf(m[1]); return f.text.slice(at, at + m[1].length); })).filter(n => !isOffice(n) && !ORDER.test(simp(n)) && !taken.has(squash(n))) : []);
    const names = new Map(recs.map(r => [r.id, [r.name, ...r.aliases, ...called(r)].map(bare).filter(usable)]));
    for (const r of recs) if (usable(bare(r.name)) && !owner.has(squash(r.name))) owner.set(squash(r.name), r.id);
    for (const r of recs) for (const n of names.get(r.id)) if (!owner.has(squash(n))) owner.set(squash(n), r.id); // recs are sorted by mentions
    const others = [...owner].filter(([n]) => hasCjk(n)).map(([n, id]) => [id, n]);
    const out = new Map();
    for (const r of recs) {
        const self = squash(r.name);
        const own = names.get(r.id).filter((n, i, a) => (owner.get(squash(n)) === r.id || squash(n) === self) && a.findIndex(x => squash(x) === squash(n)) === i);
        // Nor is an alias with another entry's name in it (照名灯 of 照骨灯 would bring up 名灯 as well).
        const keys = own.filter(n => squash(n) === self || !hasCjk(n) || !(own.some(x => x !== n && hasCjk(x) && n.includes(x)) || others.some(([id, x]) => id !== r.id && x !== squash(n) && squash(n).includes(x))));
        // A name too long to be typed, with nothing shorter: better a keyword that the checks point at than none.
        if (!keys.length && (onlyName(bare(r.name)) || (r.kind === 'person' && wordName(bare(r.name))))) keys.push(bare(r.name));
        out.set(r.id, keys.slice(0, 8));
    }
    return out;
}

const WRITE_RULES = [
    'You write lorebook entries for SillyTavern roleplay from facts collected out of a book.',
    'Use only the facts given. Never add what you know about the book from elsewhere.',
    'Each entry is sent to the model on its own, so it starts with its subject\'s name ("萧炎是…", "Greymoor Station is…"), never "he" or "it".',
    'Plain facts in the third person. Records marked [main]: 140 to 210 Chinese characters, or 100 to 160 words; the others: 50 to 130 Chinese characters, or 35 to 90 words, shorter when the facts are few. Identity first, then what matters in play: looks, abilities, ties to others, what they want, how they talk, what things cost, what a visitor finds. What matters is the world a player walks into, not a retelling of what the main character did.',
    'Facts carry their chapter. When something changed over the book, give the latest state and say briefly what it was before. A trouble that was put right later is over. When a later fact confirms a rumour or a secret, state it plainly and drop "reportedly" (据说).',
    'For a place or a group, name the main people and things found there (listed as "found here"), so that mentioning the place brings them in.',
    'Write about the world, not about the source: never mention the novel, the passage, chapters, records or facts, and never say that sources disagree. A book, a legend or a rumour inside the story is part of the world: keep whose claim it is (古籍说…) as long as nothing confirms it. Where facts contradict each other about something that does not change (where a building stands, someone\'s age), use the later one and drop the other without a word: never invent a move or a change to explain both. Use 她 or 他 as the latest facts do.',
    'Summarise in your own words; do not copy sentences from the book. Keep names, numbers, prices and inscriptions exactly as the facts give them.',
    'Never write {{char}}, and never describe the player ({{user}}).',
    'Write in the language of the facts.',
    'Reply with one JSON object and nothing else.',
];

const ROLE = /掌柜|老板|店主|司主|首领|头目|会长|帮主|掌门|宗主|城主|管事|学徒|伙计|弟子|成员|驻|经营|掌管|看守|住在|藏|\b(?:owner|leader|head|master|captain|keeper|runs?|keeps?|leads?|lives?|works?|member|apprentice|guards?)\b/i;
/** Does the text name one of these? Alphabetic names as whole words, in any case: "the inn", not "inner". */
export function namer(names) {
    const wide = names.filter(hasCjk); const words = names.filter(n => !hasCjk(n)).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const re = words.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.join('|')})(?![\\p{L}\\p{N}])`, 'iu') : null;
    return (text) => wide.some(n => text.includes(n)) || Boolean(re?.test(text));
}
/** The people and things of a place or a group: those with a part in it first, then those whose facts are most about it. */
function foundAt(r, all) {
    if (r.kind !== 'place' && r.kind !== 'faction') return [];
    const named = namer([r.name, ...r.aliases].filter(n => n.length >= 2));
    return all.filter(o => o !== r && ['person', 'item'].includes(o.kind)).map(o => {
        const about = o.facts.filter(f => named(f.text)); const part = about.filter(f => ROLE.test(simp(f.text)));
        // The latest word on it; a share, so the main character is not "found" everywhere, but not one that favours walk-ons.
        return { o, best: part.at(-1) ?? about.at(-1), score: about.length / Math.sqrt(o.facts.length + 4) + (part.length ? 0.5 : 0) };
    }).filter(x => x.best).sort((a, b) => b.score - a.score || b.o.chunks - a.o.chunks).slice(0, 6)
        .map(({ o, best }) => ({ name: o.name, label: `${[o.name, ...o.aliases.slice(0, 1)].join('/')} (${best.text.slice(0, 50)})`, fact: best }));
}

/** The facts the model wrote a record's entry from, those it was not shown, and what it was told is found there. */
export function shownFacts(r, all) {
    const shown = new Set(spread(r.facts, shownMax(r)));
    return { shown: r.facts.filter(f => shown.has(f)), rest: r.facts.filter(f => !shown.has(f)), here: foundAt(r, all) };
}
const shownMax = (r) => (r.main ? 22 : 12);

/** One call writes up to 8 entries. chapterTitle(i) names chapter i for the facts; all: every record, to say who is found where. */
export function entriesPrompt(recs, { title = '', chapterTitle = (i) => `#${i + 1}`, all = recs } = {}) {
    const here = new Map(recs.map(r => [r, foundAt(r, all)]));
    const blocks = recs.map(r => [
        `## id ${r.id}: ${r.name}${r.aliases.length ? `（${r.aliases.slice(0, 8).join('、')}）` : ''} [${r.kind}]${r.main ? ' [main]' : ''}`,
        ...spread(r.facts, shownMax(r)).map(f => `- (${chapterTitle(f.ch)}) ${f.text}`),
        ...(here.get(r).length ? [`found here: ${here.get(r).map(h => h.label).join('; ')}`] : []),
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
const LAW = /规矩|必须|不得|不许|禁止|禁忌|否则|代价|凡是|只要|一旦|只有.+才|(?:人|谁|若|如果)[^。；]{0,12}(?:[就便都也]会|就忘|就死)|must|never|cannot|forbidden|whoever|anyone who|the price|costs?\b|\blaw/i;

/** The always-on part: what the world is, and the rules that hold everywhere. From the most-mentioned records. */
export function overviewPrompt(recs, { title = '' } = {}) {
    const rules = recs.filter(r => r.kind === 'rule').slice(0, 8);
    const main = recs.filter(r => r.kind !== 'rule').slice(0, 12);
    const laws = recs.filter(r => r.kind !== 'rule' && r.kind !== 'person').slice(0, 40).flatMap(r => spread(r.facts.filter(f => LAW.test(simp(f.text))), 5).map(f => `- ${r.name}: ${f.text}`)).slice(0, 24);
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
        '- "rules": 0 to 2 short rules that hold everywhere (the power system, what magic costs, the law everyone fears), each with a short title. The first is the law this world turns on (what is unlike our world, and what it costs), even when the records note it under a place or a thing. Only if the records show them. Where an outsider\'s saying and how the world really works differ, state only what is true. A rule made of several parts (three taboos, five ranks) lists every part the records give.',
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
 * (review, checks, save). Records the model wrote nothing for are left out. src: the record an entry was written
 * from; rev: which round of writing it comes from (revs: {record id: round}), see diffLore in review.js.
 */
export function bookLore({ title, overview, rules = [], recs, written, keys, revs = {} }) {
    // book: made from the book, so reading it again may replace them (see diffLore); records' entries have src for that.
    const lore = [{ type: 'overview', comment: title || 'Overview', keys: [], content: overview, constant: true, book: true }];
    for (const r of rules) lore.push({ type: 'rule', comment: r.title || 'Rule', keys: [], content: r.content, constant: true, book: true });
    const always = new Set(rules.map(r => squash(r.title)).filter(Boolean));
    // Pieces of the text that the rules have too: two characters of Chinese say a lot, two letters nothing.
    const pieces = (text, n) => { const s = squash(text); return new Set(Array.from({ length: Math.max(0, s.length - n + 1) }, (_, i) => s.slice(i, i + n))); };
    const ruled = rules.map(r => r.content).join(' '); const said = { 2: pieces(ruled, 2), 5: pieces(ruled, 5) };
    const repeats = (text) => { const n = hasCjk(text) ? 2 : 5; const p = [...pieces(text, n)]; return p.length > 0 && p.filter(x => said[n].has(x)).length / p.length > 0.4; };
    let i = 0;
    for (const r of recs) {
        const content = written.get(r.id); const k = keys.get(r.id) ?? [];
        if (!content || !k.length) continue;
        // Already always on: a rule of that name, or a rule or a term whose entry mostly says the same again.
        if (r.kind === 'rule' && [r.name, ...r.aliases].some(n => always.has(squash(n)))) continue;
        if ((r.kind === 'rule' || r.kind === 'term') && repeats(content)) continue;
        // The book's main people and places come first when SillyTavern has to choose, after the always-on entries.
        // One step only: a place or a power brings in the people and things it names (walk into the inn, and the
        // innkeeper is there), those bring in nothing more, and no entry brings in a place.
        const type = KIND_TYPE[r.kind] ?? 'custom'; const opens = type === 'place' || type === 'faction';
        lore.push({ type, comment: r.name, keys: k, content, constant: false, src: r.id, rev: revs[r.id] ?? 0, order: Math.max(10, 149 - (i++)), ...(opens ? { noPull: true } : { noChain: true }) });
    }
    return lore;
}
