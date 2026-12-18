// Looking a lorebook over, in code: how much of the book it covers, what reading the book again would change, and
// which entries a message would bring into the chat. Pure: no DOM, no SillyTavern.
import { hasCjk } from './card.js';
import { entryFlags } from './world.js';
import { roughTokens } from './checks.js';

// ---------- coverage: what was read, what was found, what made it into the lorebook ----------

// Shorter than this, a chapter with nothing noted says nothing: a title page, a foreword, a scene that only moves the
// story on. Chinese says in 1,200 characters what English says in about 3,000.
const SHORT = { cjk: 1200, other: 3000 };
// Around the story rather than in it: nothing noted there is no gap.
const PARATEXT = /^\s*(前言|序言?|自序|引言|后记|後記|跋|作者的话|作者的話|致谢|致謝|目录|目錄|版权|版權|foreword|preface|afterword|acknowledge?ments?|contents|copyright|about the author)(?![\p{L}\p{N}])/iu;

/**
 * How much of the book the lorebook covers. s: the book's state when it is done; all: every record found, also those
 * without an entry (null for a book read by 1.4.x, which kept none).
 * @returns {{chapters: {i, title, state: 'out'|'skipped'|'read', facts: number, used: number}[], gaps: number[],
 *   skipped: {id, from, to, why}[], left: object[], unwritten: object[], keyless: object[], dropped: number, read: number}}
 */
export function coverage(s, all) {
    const from = (s.from ?? 1) - 1; const to = (s.cutoff ?? s.chapters.length) - 1;
    const skipped = Object.entries(s.skipped ?? {}).map(([id, why]) => ({ id: Number(id), why })).map(x => ({ ...x, from: s.chunks[x.id]?.from ?? 0, to: s.chunks[x.id]?.to ?? 0 }));
    const picked = new Set((s.recs ?? []).map(r => r.id));
    const facts = new Array(s.chapters.length).fill(0); const used = new Array(s.chapters.length).fill(0);
    for (const r of all ?? []) for (const f of r.facts) { if (f.ch in facts) { facts[f.ch]++; if (picked.has(r.id)) used[f.ch]++; } }
    const chapters = s.chapters.map((c, i) => ({
        i, title: c.title, facts: facts[i], used: used[i],
        state: i < from || i > to ? 'out' : skipped.some(x => x.from <= i && i <= x.to) ? 'skipped' : 'read',
    }));
    const short = hasCjk(`${s.title ?? ''}${s.chapters.slice(0, 20).map(c => c.title).join('')}`) ? SHORT.cjk : SHORT.other;
    const gaps = all ? chapters.filter(c => c.state === 'read' && !c.facts && s.chapters[c.i].end - s.chapters[c.i].start >= short && !PARATEXT.test(c.title ?? '')).map(c => c.i) : [];
    const inLore = new Set((s.lore ?? []).filter(e => e.src !== undefined).map(e => e.src));
    const written = s.written ?? {};
    return {
        chapters, gaps, skipped,
        // Found, but no entry: the ones the book mentions most first.
        left: (all ?? []).filter(r => !picked.has(r.id) && r.facts.length).sort((a, b) => b.chunks - a.chunks || b.facts.length - a.facts.length),
        unwritten: (s.recs ?? []).filter(r => !written[r.id]),
        // Written, but left out of the lorebook: no name anybody would type, or the same as a rule.
        keyless: (s.recs ?? []).filter(r => written[r.id] && s.lore && !inLore.has(r.id)),
        dropped: s.counts?.dropped ?? 0,
        read: chapters.filter(c => c.state === 'read').length,
    };
}

// ---------- reading the book again: what would change in the lorebook the user has open ----------

const norm = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
const sameKeys = (a, b) => a.length === b.length && a.every((k, i) => k === b[i]);
const matchKey = (e) => (e.type === 'overview' ? 'overview' : `${e.type === 'rule' ? 'rule' : 'entry'}:${norm(e.comment)}`);
/** An entry the book made, rather than one the user added. Overviews and rules carry no record id. */
const fromBook = (e) => e.src !== undefined || e.book === true;

/**
 * The changes reading the book again would make to `mine`, the lorebook the user has open. Each comes ticked,
 * except where it would undo an edit of the user's (e.mine). Entries the user added are never touched.
 * same: the same reading of the book (names merged or split since), so records keep their ids and entries are
 * matched by them; rev: the round `mine` comes from; waiting: the ids of records still to be written, whose entries
 * stay. Otherwise it is a new reading, and entries are matched by title, then by a title that is the other's keyword.
 * quiet: nothing the user would see changed, only which record the entry answers to.
 * @returns {{kind: 'add'|'change'|'remove', old?: object, new?: object, on: boolean, quiet?: boolean}[]}
 */
export function diffLore(mine, next, { same = false, rev = 0, waiting = null } = {}) {
    const out = [];
    const differ = (a, b) => a.content !== b.content || !sameKeys(a.keys ?? [], b.keys ?? []) || a.comment !== b.comment
        || a.type !== b.type || Boolean(a.constant) !== Boolean(b.constant);
    const pair = (e, f) => {
        if (differ(e, f)) out.push({ kind: 'change', old: e, new: f, on: !e.mine });
        else if (e.src !== f.src) out.push({ kind: 'change', old: e, new: f, on: true, quiet: true });
    };
    if (same) {
        const has = new Set(next.filter(e => e.src !== undefined).map(e => e.src));
        const fresh = new Map(next.filter(e => e.src !== undefined && e.rev > rev).map(e => [e.src, e]));
        for (const e of mine) {
            if (e.src === undefined) continue;
            const f = fresh.get(e.src);
            if (f) { fresh.delete(e.src); pair(e, f); }
            // Merged into another, or no longer an entry of its own (no keyword left, or the same as a rule).
            else if (!has.has(e.src) && !waiting?.has(e.src)) out.push({ kind: 'remove', old: e, on: !e.mine });
        }
        for (const f of fresh.values()) out.push({ kind: 'add', new: f, on: true });
        return out;
    }
    // Several entries may share a title (a person and a place of the same name): each goes to one of its own kind first.
    const left = new Map(); for (const f of next) { const k = matchKey(f); left.set(k, [...(left.get(k) ?? []), f]); }
    const take = (e) => { const a = left.get(matchKey(e)); if (!a?.length) return null; return a.splice(Math.max(0, a.findIndex(f => f.type === e.type)), 1)[0]; };
    // The book's own entries; 1.5 and before marked neither overview nor rules.
    const ours = (e) => fromBook(e) || e.type === 'overview' || e.type === 'rule';
    const lost = [];
    for (const e of mine) {
        if (!ours(e)) continue;
        const f = take(e); if (f) pair(e, f); else lost.push(e);
    }
    // A new name for the same one (沈砚秋 is now 阿砚): one title among the other's keywords, and only one such.
    const rest = [...left.values()].flat(); const named = (x) => new Set([x.comment, ...(x.keys ?? [])].map(norm).filter(Boolean));
    const plain = (x) => x.type !== 'overview' && x.type !== 'rule';
    for (const e of lost) {
        const near = plain(e) ? rest.filter(f => plain(f) && (named(f).has(norm(e.comment)) || named(e).has(norm(f.comment)))) : [];
        if (near.length === 1 && lost.filter(o => plain(o) && (named(near[0]).has(norm(o.comment)) || named(o).has(norm(near[0].comment)))).length === 1) {
            rest.splice(rest.indexOf(near[0]), 1); pair(e, near[0]);
        } else if (fromBook(e)) out.push({ kind: 'remove', old: e, on: !e.mine });
    }
    for (const f of rest) out.push({ kind: 'add', new: f, on: true });
    return out;
}

/** An entry kept as it is, answering to the new reading from now on: its record there, or none if that is gone. */
function repoint(e, f) {
    const x = structuredClone(e); delete x.src; delete x.rev;
    if (f?.src !== undefined) Object.assign(x, { src: f.src, rev: f.rev }); else x.book = true;
    return x;
}

/**
 * The lorebook with the ticked changes made: an entry keeps its place, new ones go at the end. The entries not
 * changed are pointed at the new reading too, so the next comparison starts from it. Nothing in `mine` is changed.
 */
export function applyDiff(mine, changes) {
    const swap = new Map();
    for (const c of changes) {
        if (!c.old) continue;
        if (c.on && !c.quiet) swap.set(c.old, c.kind === 'change' ? structuredClone(c.new) : null);
        else swap.set(c.old, repoint(c.old, c.kind === 'change' ? c.new : null));
    }
    const lore = mine.flatMap(e => (swap.has(e) ? (swap.get(e) ? [swap.get(e)] : []) : [e]));
    for (const c of changes) if (c.on && c.kind === 'add') lore.push(structuredClone(c.new));
    return lore;
}

const TOKEN = /[぀-ヿ㐀-鿿가-힯]|[\p{L}\p{N}]+|\s+|[^\s\p{L}\p{N}]/gu;
/**
 * Word by word (character by character in Chinese) what changed between two texts.
 * @returns {{op: 'same'|'del'|'ins', s: string}[]}
 */
export function wordDiff(a, b) {
    const x = String(a).match(TOKEN) ?? []; const y = String(b).match(TOKEN) ?? [];
    if (x.length * y.length > 400000) return [{ op: 'del', s: a }, { op: 'ins', s: b }].filter(p => p.s);
    // Longest common subsequence, from the end, so the walk below goes forwards.
    const w = y.length + 1; const L = new Uint16Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) L[i * w + j] = x[i] === y[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
    const out = []; const put = (op, s) => { const last = out.at(-1); if (last?.op === op) last.s += s; else out.push({ op, s }); };
    let i = 0; let j = 0;
    while (i < x.length || j < y.length) {
        if (i < x.length && j < y.length && x[i] === y[j]) { put('same', x[i]); i++; j++; }
        else if (i < x.length && (j === y.length || L[(i + 1) * w + j] >= L[i * w + j + 1])) put('del', x[i++]);
        else put('ins', y[j++]);
    }
    return out;
}

// ---------- which entries a message brings in, the way SillyTavern decides it ----------

/** A keyword written as /regex/flags, as SillyTavern reads it. */
function asRegex(key) {
    const m = String(key).match(/^\/([\w\W]+?)\/([gimsuy]*)$/);
    if (!m) return null;
    try { return new RegExp(m[1], m[2]); } catch { return null; }
}

/**
 * Does `key` match `text` the way SillyTavern 1.19 matches it (world-info.js, matchKeys)? A Chinese keyword never
 * needs whole words (worldBook sets it so); others follow the global setting.
 */
export function keyMatches(text, key, { wholeWords = false, caseSensitive = false, cjk = false } = {}) {
    const re = asRegex(key); if (re) return re.test(text);
    const hay = caseSensitive ? text : text.toLowerCase(); const k = (caseSensitive ? String(key) : String(key).toLowerCase()).trim();
    if (!k) return false;
    if (!wholeWords || cjk || k.split(/\s+/).length > 1) return hay.includes(k);
    return new RegExp(`(?:^|\\W)(${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?:$|\\W)`).test(hay);
}

/**
 * The entries of `lore` that `text` (a message, or a few) would send to the model. opts: SillyTavern's World Info
 * settings: recursive (scan the entries that came in for more keywords), wholeWords, caseSensitive, maxSteps.
 * @returns {{always: number[], hits: {i: number, key: string, by: number|null, step: number}[], held: number[],
 *   heldHits: {i: number, key: string}[], tokens: number}}
 * by: the entry whose text brought this one in, or null for the message itself. held: entries with a delay (secrets);
 * heldHits: those of them the message names, which would come once the chat is long enough.
 */
export function simulate(lore, text, { recursive = false, wholeWords = false, caseSensitive = false, maxSteps = 0 } = {}) {
    const always = []; const held = []; const hits = []; const on = new Set();
    const live = lore.map((e, i) => ({ e, i, f: entryFlags(e), cjk: (e.keys ?? []).some(hasCjk) }));
    for (const x of live) {
        if (x.e.constant) { always.push(x.i); on.add(x.i); }
        else if (x.f.delay) held.push(x.i);
    }
    const find = (hay, x) => (x.e.keys ?? []).find(k => keyMatches(hay, k, { wholeWords, caseSensitive, cjk: x.cjk }));
    // The always-on entries are scanned like the ones the message brought in, every turn.
    let fresh = live.filter(x => x.e.constant);
    for (const x of live) {
        if (on.has(x.i) || x.f.delay || !x.e.keys?.length) continue;
        const key = find(text, x); if (key) { hits.push({ i: x.i, key, by: null, step: 0 }); on.add(x.i); fresh.push(x); }
    }
    for (let step = 1; recursive && fresh.length && (!maxSteps || step <= maxSteps) && step <= 50; step++) {
        const from = fresh.filter(x => !x.f.preventRecursion);
        fresh = [];
        for (const x of live) {
            if (on.has(x.i) || x.f.delay || x.f.excludeRecursion || !x.e.keys?.length) continue;
            for (const src of from) {
                const key = find(src.e.content, x);
                if (key) { hits.push({ i: x.i, key, by: src.i, step }); on.add(x.i); fresh.push(x); break; }
            }
        }
    }
    const heldHits = held.map(i => ({ i, key: find(text, live[i]) })).filter(h => h.key);
    const tokens = [...on].reduce((n, i) => n + roughTokens(lore[i].content), 0);
    return { always, hits, held, heldHits, tokens };
}

/**
 * Where the keywords that matched sit in the message: [start, end] pairs, sorted, not overlapping. With whole words,
 * only where SillyTavern would see them ("ark" is not in "dark").
 */
export function keySpans(text, keys, { caseSensitive = false, wholeWords = false } = {}) {
    const hay = caseSensitive ? text : text.toLowerCase(); const spans = [];
    const word = (c) => c !== undefined && /\w/.test(c);
    for (const key of keys) {
        if (asRegex(key)) continue;
        const k = (caseSensitive ? key : key.toLowerCase()).trim(); if (!k) continue;
        const whole = wholeWords && !hasCjk(k) && !/\s/.test(k);
        for (let at = hay.indexOf(k); at >= 0; at = hay.indexOf(k, at + k.length)) {
            if (!whole || (!word(hay[at - 1]) && !word(hay[at + k.length]))) spans.push([at, at + k.length]);
        }
    }
    spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    return spans.reduce((out, s) => { const last = out.at(-1); if (last && s[0] < last[1]) last[1] = Math.max(last[1], s[1]); else out.push([...s]); return out; }, []);
}
