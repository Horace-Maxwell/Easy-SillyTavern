// "From a book": pick a .txt file -> read it chunk by chunk with the model -> a world lorebook, which then
// opens in the World step for review, checks and saving. Progress is kept in the browser (IndexedDB) after
// every chunk, so closing the window, a network error or Stop loses at most the chunks being read.
import { askJson } from './model.js';
import { decodeBook, splitChapters, makeChunks, estimate, extractPrompt, readExtract, verifyExtract, mergeRecords, aliasPrompt, readAliases, applyAliases, aliasCandidates, pickRecords, pickKeys, entriesPrompt, readEntries, overviewPrompt, readOverview, bookLore, shownFacts, closestFacts, excerpt } from './book.js';
import { NamesView } from './names-view.js';
import { CoverView } from './cover-view.js';
import { CastView } from './cast-view.js';
import { t, errText } from './i18n.js';

const ctx = () => SillyTavern.getContext();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));
const BATCH = 8;      // entries written per call
// Errors that every other chunk will hit too (no model, wrong key, no money left): stop at once.
const FATAL = /no model|not connected|status (401|402)\b|unauthori[sz]ed|invalid.{0,20}api key|insufficient.{0,20}(quota|balance|credit)|(account|low|no|out of) balance|余额/i;
// Errors that may be about this one part only (a content filter, a network blip): stop at once only
// when nothing has been read yet, which means the set-up is wrong; later, only after 5 in a row.
const SETUP = /status (403|404)\b|forbidden|not found|failed to fetch|networkerror|load failed|cors|tokens thinking|empty answer/i;

// A gateway or the network hiccuped: worth trying again, once something has worked.
const BLIP = /status 50[0234]\b|bad gateway|service unavailable|gateway timeout|failed to fetch|networkerror|load failed|fetch failed|econnreset|timed? ?out/i;

// ---------- storage: the book's text once, the progress after every step ----------

const DB = 'cardsmith-books';
let opened = null; // one connection, kept open
function db() {
    opened ??= new Promise((ok, fail) => {
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => { r.result.onclose = () => { opened = null; }; ok(r.result); };
        r.onerror = () => { opened = null; fail(r.error); };
    });
    return opened;
}
async function kv(mode, fn) {
    const d = await db();
    return await new Promise((ok, fail) => {
        const tx = d.transaction('kv', mode); const st = tx.objectStore('kv');
        const req = fn(st);
        tx.oncomplete = () => ok(req?.result); tx.onerror = () => fail(tx.error); tx.onabort = () => fail(tx.error);
    });
}
const load = (k) => kv('readonly', s => s.get(k));
const store = (k, v) => kv('readwrite', s => s.put(v, k));
const drop = () => kv('readwrite', s => { s.clear(); });
const PARTS = () => IDBKeyRange.bound('part:', 'part:\uffff');
// The parts' results are the bulk of the progress (tens of MB for a long novel), so each is written once under
// its own key, and the small rest ("state") is what gets written again and again.
const partKey = (id) => `part:${id}`;
const storePart = (r) => store(partKey(r.chunk), r);
const storeState = (s) => { const { results, ...rest } = s; return store('state', rest); };
const READING = (s) => s.stage === 'read' || s.stage === 'merge'; // later steps no longer need the parts
const tally = (s) => {
    const all = Object.values(s.results);
    return { done: s.todo.filter(id => s.results[id]).length, facts: all.reduce((n, r) => n + r.kept, 0), dropped: all.reduce((n, r) => n + r.dropped, 0) };
};
async function loadState() {
    const s = await load('state');
    if (!s) return null;
    // Saved by 1.4.1 or older: everything in one value. Move it over once.
    if (s.results) {
        if (!READING(s)) { const { results, ...rest } = s; const n = { ...rest, counts: s.counts ?? tally(s) }; await store('state', n); return { ...n, results: {} }; }
        await kv('readwrite', st => { st.delete(PARTS()); for (const r of Object.values(s.results)) st.put(r, partKey(r.chunk)); const { results, ...rest } = s; st.put(rest, 'state'); });
        return s;
    }
    if (!READING(s) && s.counts) return { ...s, results: {} };
    const parts = await kv('readonly', st => st.getAll(PARTS()));
    return { ...s, results: Object.fromEntries(parts.map(r => [r.chunk, r])) };
}

// How many chunks to read at once: SillyTavern's text-completion path goes through its own generate queue.
const parallel = () => (ctx().standalone ? 3 : ctx().mainApi === 'openai' ? 2 : 1);
const sleep = (ms, signal) => new Promise((ok, fail) => { const id = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(id); fail(new Error('Stopped.')); }, { once: true }); });

/** askJson, waiting and trying again when the service says "too many requests" or, with `blips`, when it is briefly out of reach. */
async function ask(prompt, parse, signal, { blips = true } = {}) {
    for (let i = 0; ; i++) {
        try { return await askJson(ctx(), prompt, parse, signal); } catch (e) {
            const m = String(e?.message);
            if (signal.aborted || i >= 3 || FATAL.test(m) || !(/status 429|rate limit|too many/i.test(m) || (blips && BLIP.test(m)))) throw e;
            await sleep(8000 * (i + 1), signal);
        }
    }
}

/**
 * Run fn over items, `n` at a time, in order of the list. After an error no new item starts; the ones
 * already running finish, and then the first error is thrown (so nothing is still running when it is).
 */
async function pool(items, n, fn, signal) {
    let next = 0; let err = null;
    const worker = async () => {
        while (!err && next < items.length && !signal.aborted) {
            const i = next++;
            try { await fn(items[i], i); } catch (e) { err ??= e; }
        }
    };
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
    if (err) throw err;
}

export class BookStep {
    constructor(bible) {
        this.b = bible;
        this.state = null;   // progress, from IndexedDB
        this.text = null;    // the book, only while reading
        this.working = '';
        this.ctl = null;
        this.notice = '';
        this.loaded = false;
        this.names = new NamesView(this);
        this.cover = new CoverView(this);
        this.cast = new CastView(this);
    }
    get d() { return this.b.d; }

    async ensureLoaded() {
        return this.ready ??= (async () => {
            try { this.state = await loadState(); } catch (e) { this.state = null; this.notice = esc(errText(e.message || e)); }
            this.loaded = true;
        })();
    }

    // ----- the book's text and records, for the evidence and the names -----
    async bookText() { return this.text ??= (await load('text')) ?? null; }
    loadAll() { return load('all'); }
    /** The state, together with the full records when they changed: both or neither. */
    storeAll(all) { const { results, ...rest } = this.state; return kv('readwrite', st => { if (all) st.put(all, 'all'); st.put(rest, 'state'); }); }
    ask(prompt, parse, signal) { return ask(prompt, parse, signal); }
    fail(e) { this.notice = `<span class="cs-error">${esc(errText(e?.message || e))}</span>`; }

    /** A fact with its chapter and, when the book's text is here, the passage it was taken from. wide: more of the text around it. */
    factHtml(f, { n = null, wide = false, label = '' } = {}) {
        const x = f.at && this.text ? excerpt(this.text, f.at, wide ? 400 : 0) : null;
        return `<li ${n === null ? '' : `data-ev="${n}"`}><span class="cs-dim">${esc(this.state.chapters[f.ch]?.title ?? `#${f.ch + 1}`)}</span> ${label ? `<b>${esc(label)}</b> ` : ''}${esc(f.text)}
            ${x ? `<blockquote>${x.cutStart ? '…' : ''}${esc(x.before)}<mark>${esc(x.hit)}</mark>${esc(x.after)}${x.cutEnd ? '…' : ''}</blockquote>${n === null ? '' : `<button class="cs-link" data-cact="ev-wide" data-n="${n}" aria-expanded="${wide}">${t(wide ? 'ev.less' : 'ev.more')}</button>`}` : ''}</li>`;
    }

    /**
     * What an entry of a lorebook made here rests on. w: the world draft. @returns null when it was made from another
     * book, or this one was removed; else {shown, rest, here: [{name, fact}], own: false for facts picked by wording only}
     */
    async evidence(w, e) {
        await this.ensureLoaded();
        const s = this.state;
        if (!s?.recs || (w.bookId ?? null) !== (s.id ?? null) || (!s.id && w.book !== s.title)) return null;
        await this.bookText();
        const r = s.recs.find(x => (e.src === undefined ? x.name === e.comment : x.id === e.src));
        if (!r) return { own: false, shown: closestFacts(e.content, s.recs), rest: [], here: [] };
        return { own: true, ...shownFacts(r, s.recs) };
    }

    render(el) {
        this.el = el ?? this.el;
        if (!this.el) return;
        if (!this.loaded) { this.el.innerHTML = ''; this.ensureLoaded().then(() => { if (this.b.kind === 'book') this.render(); }); return; }
        const s = this.state; const busy = Boolean(this.working);
        this.el.innerHTML = `
            <header class="cs-ch-head">
                <h3>${t('book.head')}</h3>
                <p>${t('book.intro')} <span class="cs-dim">${t('book.privacy')}</span></p>
            </header>
            ${!s ? this.pickHtml() : this.bookHtml(s, busy)}
            ${this.notice ? `<p class="cs-notice" role="alert">${this.notice}</p>` : ''}
            ${s && (!busy || this.cast.on) ? `${this.cast.html(s, busy)}${this.cover.html(s, busy)}${this.names.html(s, busy)}` : ''}`;
    }

    pickHtml() {
        return `<section class="cs-step cs-current">
            <h4>1. ${t('book.pick')}</h4>
            <p class="cs-dim">${t('book.pickHelp')}</p>
            <div class="cs-row"><label class="menu_button cs-primary cs-file">${t('book.choose')}<input type="file" accept=".txt,text/plain" data-cfield="file" hidden></label></div>
        </section>`;
    }

    bookHtml(s, busy) {
        const total = s.todo.length; const { done, facts, dropped } = this.counts(s);
        const failed = s.todo.filter(id => s.failed?.[id]).length;
        const writ = s.recs ? Object.keys(s.written ?? {}).length / Math.max(1, s.recs.length) : 0;
        const pct = Math.round({ read: 85 * done / Math.max(1, total), merge: 87, write: 88 + 10 * writ, overview: 99, done: 100 }[s.stage] ?? 0);
        // Finished once, and names were merged or split since: so many entries are to be written again.
        const again = s.stage === 'write' && s.ov ? s.recs.filter(r => !s.written[r.id]).length : 0;
        const est = s.estimate;
        const started = done > 0 || s.stage !== 'read';
        const from = s.from ?? 1;
        const opts = (on, ok) => (started ? '' : s.chapters.map((c, i) => (ok(i + 1) ? `<option value="${i + 1}" ${i + 1 === on ? 'selected' : ''}>${esc(c.title)}</option>` : '')).join(''));
        return `<section class="cs-step ${s.stage === 'done' ? '' : 'cs-current'}">
            <h4>${esc(s.title)}</h4>
            <p>${t('book.stats', { chars: s.chars.toLocaleString(), ch: s.chapters.length, chunks: total })}${s.noHeads ? ` <span class="cs-dim">${t('book.noHeads')}</span>` : ''}${started && from > 1 ? ` <span class="cs-dim">${t('book.since', { ch: esc(s.chapters[from - 1].title) })}</span>` : ''}${started && s.cutoff < s.chapters.length ? ` <span class="cs-dim">${t('book.upTo', { ch: esc(s.chapters[s.cutoff - 1].title) })}</span>` : ''}</p>
            ${this.modelHtml()}
            ${started ? '' : `${s.chapters.length > 1 ? `<label class="cs-row">${t('book.from')}
                <select class="text_pole" data-cfield="from" ${busy ? 'disabled' : ''}>${opts(from, n => n <= s.cutoff)}</select></label>` : ''}
                <label class="cs-row">${t('book.cutoff')}
                <select class="text_pole" data-cfield="cutoff" ${busy ? 'disabled' : ''}>${opts(s.cutoff, n => n >= from)}</select></label>
                <p class="cs-dim">${t('book.cutoffHelp')}</p>
                <p class="cs-dim">${t('book.estimate', { calls: est.calls, inp: Math.round(est.input / 1000), out: Math.round(est.output / 1000), min: Math.max(1, Math.round(est.calls * 25 / 60 / parallel())) })}</p>`}
            <div class="cs-bookbar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
            <p>${again ? t('book.stage.again', { n: again }) : t(`book.stage.${s.stage}`, { done, total })}${started ? ` · ${t(s.recs ? 'book.picked' : 'book.found', { n: s.found ?? 0, facts, dropped })}` : ''}</p>
            ${failed && !busy ? `<p class="cs-error">${t('book.failed', { n: failed })} <span class="cs-dim">${esc(errText(Object.values(s.failed)[0]))}</span></p>` : ''}
            ${this.working && !this.cast.on ? `<div class="cs-loading" role="status"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> <span>${esc(this.working)}</span> <span class="cs-elapsed cs-dim"></span> <button class="cs-link" data-cact="stop">${t('stop')}</button></div>` : ''}
            <div class="cs-row">
                ${s.stage === 'done'
                    ? `<button class="menu_button cs-primary" data-cact="open" ${busy ? 'disabled' : ''}>${t('book.open')}</button>`
                    : `<button class="menu_button cs-primary" data-cact="run" ${busy ? 'disabled' : ''}>${again ? t('book.again') : t(started || failed ? 'book.continue' : 'book.start')}</button>`}
                ${failed && done && s.stage === 'read' && !busy ? `<button class="menu_button" data-cact="skip">${t('book.skip', { n: failed })}</button>` : ''}
                <button class="menu_button" data-cact="forget" ${busy ? 'disabled' : ''}>${t('book.forget')}</button>
            </div>
            ${s.stage === 'done' ? `<p class="cs-good">${t('book.done', { n: s.lore.length })}</p>${s.unwritten?.length ? `<p class="cs-dim">${t('book.unwritten', { n: s.unwritten.length, names: esc(s.unwritten.slice(0, 6).join(t('book.sep'))) })}</p>` : ''}` : ''}
        </section>`;
    }

    /** Which model will read the book, and a warning when there is none or it is a thinking model. */
    modelHtml() {
        const c = ctx();
        if (c.onlineStatus === 'no_connection') return `<p class="cs-error">${t('start.noModel')} ${t(c.standalone ? 'start.noModel.alone' : 'start.noModel.st')}</p>`;
        const model = c.cardsmithModel?.() ?? (c.mainApi === 'openai' ? c.getChatCompletionModel?.(c.chatCompletionSettings) : c.onlineStatus) ?? '';
        if (!model || typeof model !== 'string') return '';
        const thinking = /reason|\br1\b|think|qwq|\bo[134]\b/i.test(model);
        return `<p class="cs-dim">${t('book.model', { m: esc(model) })}${thinking ? ` <span class="cs-error">${t('book.thinking')}</span>` : ''}</p>`;
    }

    // ----- reading the file -----
    async pick(file) {
        if (!file) return;
        this.notice = '';
        try {
            const text = decodeBook(new Uint8Array(await file.arrayBuffer()));
            if (text.trim().length < 200) throw new Error('This file has almost no text in it.');
            const chapters = splitChapters(text);
            const chunks = makeChunks(text, chapters);
            const title = file.name.replace(/\.[^.]+$/, '');
            const state = {
                id: Date.now().toString(36), rev: 0, title, chars: text.length, chapters: chapters.map(c => ({ title: c.title.slice(0, 60), start: c.start, end: c.end })), noHeads: chapters[0]?.title === '#1',
                chunks, from: 1, cutoff: chapters.length, todo: chunks.map(c => c.id), results: {}, failed: {}, stage: 'read',
                estimate: estimate(chunks.reduce((n, c) => n + c.tok, 0), chunks.length), found: 0,
            };
            const { results, ...rest } = state;
            await kv('readwrite', st => { st.clear(); st.put(text, 'text'); st.put(rest, 'state'); }); // all or nothing
            this.text = text; this.state = state; this.names.reset(); this.cast.reset();
            this.d.name = title; ctx().saveSettingsDebounced(); this.b.renderKind();
        } catch (e) { this.notice = `<span class="cs-error">${esc(errText(e.message || e))}</span>`; }
        this.render();
    }

    /** Which chapters to read: a player who starts in volume six need not read, or pay for, the first five. */
    setRange({ from, cutoff }) {
        const s = this.state; if (!s) return;
        const last = s.chapters.length;
        s.cutoff = Math.max(1, Math.min(last, Number(cutoff ?? s.cutoff) || last));
        s.from = Math.max(1, Math.min(s.cutoff, Number(from ?? s.from) || 1));
        s.todo = s.chunks.filter(c => c.from < s.cutoff && c.to >= s.from - 1).map(c => c.id);
        s.estimate = estimate(s.todo.reduce((n, id) => n + s.chunks[id].tok, 0), s.todo.length);
        storeState(s).catch(e => console.warn('[Cardsmith] progress not saved', e)); this.render();
    }

    /** How much was read; kept as numbers once reading is over, so a finished book opens without its parts. */
    counts(s) { return s.counts ?? tally(s); }

    // ----- the pipeline -----
    async run() {
        if (this.working || !this.state) return;
        const s = this.state;
        this.ctl = new AbortController(); const signal = this.ctl.signal;
        this.notice = ''; this.startedAt = Date.now(); this.fatal = null;
        if (this.d.name?.trim() && s.stage !== 'done') s.title = this.d.name.trim();
        const tick = setInterval(() => { const el = this.el?.querySelector('.cs-elapsed'); if (el) el.textContent = `${Math.round((Date.now() - this.startedAt) / 1000)}s`; }, 1000);
        const step = (key, vars) => { this.working = t(key, vars); this.render(); };
        try {
            if (s.stage === 'read') {
                this.text ??= await load('text');
                if (!this.text) throw new Error('The book is no longer stored here. Choose the file again.');
                await this.read(s, signal, step);
            }
            if (signal.aborted) throw new Error('Stopped.');
            if (s.stage === 'read') {
                if (s.todo.some(id => !s.results[id])) { await storeState(s); return; }
                s.counts = this.counts(s); s.recs = null; s.stage = 'merge'; await storeState(s);
            }
            if (s.stage === 'merge') {
                step('book.run.merge');
                let recs = mergeRecords(s.todo.map(id => s.results[id]).filter(Boolean).map(r => ({ chunk: this.clip(s, s.chunks[r.chunk]), entries: r.entries })));
                try {
                    const head = aliasCandidates(recs);
                    const groups = await ask(aliasPrompt(head), raw => readAliases(raw, head.map(r => r.id)), signal);
                    recs = applyAliases(recs, groups);
                } catch (e) { if (signal.aborted) throw e; console.warn('[Cardsmith] alias merge skipped', e); }
                s.recs = pickRecords(recs, { chunks: s.todo.length }); s.written = {}; s.stage = 'write'; s.found = s.recs.length;
                s.who = []; s.revs = {}; s.nextId = Math.max(-1, ...recs.map(r => r.id)) + 1; // for "Who is who"
                this.names.reset(); this.cast.reset(); await this.storeAll(recs);
                await kv('readwrite', st => { st.delete(PARTS()); }); s.results = {};
            }
            if (s.stage === 'write') await this.write(s, signal, step);
            if (signal.aborted) throw new Error('Stopped.');
            if (s.stage === 'overview') {
                step('book.run.overview');
                // After a merge or a split only the entries are written again: the overview is about the whole book.
                const ov = s.ov ??= await ask(overviewPrompt(s.recs, { title: s.title }), readOverview, signal);
                const keys = pickKeys(s.recs);
                s.lore = bookLore({ title: s.title, ...ov, recs: s.recs, written: new Map(Object.entries(s.written).map(([k, v]) => [Number(k), v])), keys, revs: s.revs });
                s.stage = 'done'; await storeState(s);
            }
        } catch (e) {
            if (this.fatal) e = this.fatal;
            const stopped = !this.fatal && (signal.aborted || e?.message === 'Stopped.');
            this.ctl?.abort();
            this.notice = `<span class="cs-error">${esc(stopped ? t('book.paused') : t('run.failed', { e: errText(e.message || e) }))}</span>`;
            try { await storeState(s); } catch { /* keep going */ }
        } finally {
            clearInterval(tick); this.working = ''; this.render();
        }
    }

    /** The part of a chunk inside the chosen chapters: a chunk can pack the last chapter together with the next ones. */
    clip(s, c) {
        const a = (s.from ?? 1) - 1; const z = s.cutoff - 1;
        return { ...c, from: Math.max(c.from, a), to: Math.min(c.to, z), start: c.from < a ? Math.max(c.start, s.chapters[a].start) : c.start, end: c.to > z ? Math.min(c.end, s.chapters[z].end) : c.end };
    }

    async read(s, signal, step) {
        // Parts that failed last time go last, so one part a content filter refuses does not block the rest.
        const before = s.failed ?? {};
        const left = s.todo.filter(id => !s.results[id]).sort((a, b) => Boolean(before[a]) - Boolean(before[b]));
        s.failed = {};
        const anyRead = () => s.todo.some(x => s.results[x]);
        let known = this.knownNames(s);
        let since = 0; let inRow = 0; let savedAt = 0;
        const names = new Set(Object.values(s.results).flatMap(r => r.entries.map(e => e.name)));
        step('book.run.read', { done: s.todo.length - left.length, total: s.todo.length });
        await pool(left, parallel(), async (id) => {
            const c = this.clip(s, s.chunks[id]);
            const passage = this.text.slice(c.start, c.end);
            try {
                const got = await ask(extractPrompt(passage, { known: known.names, also: known.also, title: s.title }), readExtract, signal, { blips: anyRead() });
                const marks = []; for (let i = c.from; i <= c.to; i++) marks.push({ ch: i, at: s.chapters[i].start - c.start });
                const v = verifyExtract(got, passage, known.names, marks);
                // Of the quote only its place in the book is kept: the text itself is stored once, beside the progress.
                const entries = v.entries.map(e => ({ ...e, facts: e.facts.map(f => ({ text: f.text, ch: f.ch, ...(f.at ? { at: f.at.map(x => x + c.start) } : {}) })) }));
                s.results[id] = { chunk: id, entries, kept: v.kept, dropped: v.dropped };
                for (const e of entries) names.add(e.name);
                inRow = 0;
            } catch (e) {
                if (signal.aborted) return;
                s.failed[id] = String(e?.message || e).slice(0, 200);
                console.warn('[Cardsmith] chunk failed', id, e);
                // No model, a wrong key, no balance: every chunk will fail the same way. Stop and say why.
                const m = String(e?.message);
                if (FATAL.test(m) || (SETUP.test(m) && !anyRead()) || ++inRow >= 5) { this.fatal = e; this.ctl.abort(); return; }
            }
            if (s.results[id]) await storePart(s.results[id]);
            // At the start every part brings new main characters; later a refresh now and then is enough.
            if (++since >= (Object.keys(s.results).length < 16 ? 1 : 8)) { since = 0; known = this.knownNames(s); }
            s.found = names.size;
            if (Date.now() - savedAt > 3000) { savedAt = Date.now(); await storeState(s); }
            step('book.run.read', { done: s.todo.filter(x => s.results[x]).length, total: s.todo.length });
        }, signal);
        await storeState(s);
    }

    /**
     * The names found so far, so later chunks use the same spelling: those that come up most in the whole book, and
     * those of the last 20 parts, or the people of a late volume would never make the list. also: their other names.
     */
    knownNames(s) {
        const results = Object.values(s.results);
        if (!results.length) return { names: [], also: [] };
        const recs = mergeRecords(results.map(r => ({ chunk: s.chunks[r.chunk], entries: r.entries })), { names: true });
        const lately = new Set(results.slice(-20).map(r => r.chunk));
        const now = recs.map(r => ({ r, n: r.cids.filter(id => lately.has(id)).length })).filter(x => x.n).sort((a, b) => b.n - a.n).map(x => x.r);
        const list = [...new Set([...recs.slice(0, 35), ...now.slice(0, 35), ...recs.slice(35)])].slice(0, 60);
        return { names: list.map(r => r.name), also: list.flatMap(r => r.aliases.slice(0, 4)) };
    }

    async write(s, signal, step) {
        const title = (i) => s.chapters[i]?.title ?? `#${i + 1}`;
        // Two passes: a model sometimes leaves a record out of a batch, and a service may refuse a whole batch over
        // one of its records. The second pass asks for what is missing one by one; what fails there is left out.
        let lastErr = null;
        for (let pass = 0; pass < 2 && !signal.aborted; pass++) {
            const left = s.recs.filter(r => !s.written[r.id]);
            if (!left.length) break;
            const size = pass ? 1 : BATCH; const batches = [];
            for (let i = 0; i < left.length; i += size) batches.push(left.slice(i, i + size));
            let done = 0; let inRow = 0;
            step('book.run.write', { done, total: batches.length });
            await pool(batches, parallel(), async (batch) => {
                try {
                    const got = await ask(entriesPrompt(batch, { title: s.title, chapterTitle: title, all: s.recs }), raw => readEntries(raw, batch.map(r => r.id)), signal);
                    for (const [id, content] of got) s.written[id] = content;
                    inRow = 0;
                } catch (e) {
                    if (signal.aborted || FATAL.test(String(e?.message)) || ++inRow >= 5) throw e;
                    lastErr = e;
                    console.warn('[Cardsmith] entries not written', batch.map(r => r.name), e);
                }
                await storeState(s);
                step('book.run.write', { done: ++done, total: batches.length });
            }, signal);
        }
        if (signal.aborted) return;
        if (lastErr && !Object.keys(s.written).length) throw lastErr;
        s.unwritten = s.recs.filter(r => !s.written[r.id]).map(r => r.name);
        s.stage = 'overview'; await storeState(s);
    }

    /** Leave out the parts that keep failing (a content filter, say) and make the lorebook from the rest. */
    async skip() {
        const s = this.state; if (this.working || !s) return;
        // Only the parts that failed: parts not read yet are still read.
        const todo = s.todo.filter(id => !s.failed?.[id]);
        if (!todo.length) return;
        // Kept, with why they failed, for the coverage report.
        s.skipped = { ...s.skipped, ...Object.fromEntries(s.todo.filter(id => s.failed?.[id]).map(id => [id, s.failed[id]])) };
        s.todo = todo; s.failed = {};
        await storeState(s); this.run();
    }

    /** Write the entries the model left out again; the lorebook open in the World step gets them as changes to look over. */
    async retry() {
        const s = this.state; if (this.working || s?.stage !== 'done') return;
        const ids = s.recs.filter(r => !s.written[r.id]).map(r => r.id); if (!ids.length) return;
        s.rev = (s.rev ?? 0) + 1; s.revs = { ...s.revs }; for (const id of ids) s.revs[id] = s.rev;
        s.stage = 'write'; await storeState(s); this.run();
    }

    async forget() {
        if (this.working) return;
        if (!window.confirm(t('book.forgetConfirm'))) return;
        await drop(); this.state = null; this.text = null; this.notice = ''; this.names.reset(); this.cast.reset();
        this.d.name = ''; ctx().saveSettingsDebounced(); this.b.renderKind(); this.render();
    }

    open() {
        const s = this.state; if (s?.stage !== 'done') return;
        this.b.openBookWorld({ name: this.d.name?.trim() || s.title, lore: s.lore, title: s.title, id: s.id, rev: s.rev ?? 0, waiting: s.recs.filter(r => !s.written?.[r.id]).map(r => r.id) });
    }

    onClick(btn) {
        const act = btn.dataset.cact;
        if (act.startsWith('who-')) this.names.onClick(btn);
        else if (act.startsWith('cover-')) this.cover.onClick(btn);
        else if (act.startsWith('cast-')) this.cast.onClick(btn);
        else if (act === 'run') this.run();
        else if (act === 'stop') this.ctl?.abort();
        else if (act === 'skip') this.skip();
        else if (act === 'forget') this.forget();
        else if (act === 'open') this.open();
    }

    onInput(el) {
        if (el.dataset.cfield.startsWith('who-')) this.names.onInput(el);
        else if (el.dataset.cfield.startsWith('cast-')) this.cast.onInput(el);
        else if (el.dataset.cfield === 'file') this.pick(el.files?.[0]);
        else if (el.dataset.cfield === 'cutoff' || el.dataset.cfield === 'from') this.setRange({ [el.dataset.cfield]: el.value });
    }

    onIdle() {}
}
