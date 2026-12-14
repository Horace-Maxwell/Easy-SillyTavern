// "From a book": pick a .txt file -> read it chunk by chunk with the model -> a world lorebook, which then
// opens in the World step for review, checks and saving. Progress is kept in the browser (IndexedDB) after
// every chunk, so closing the window, a network error or Stop loses at most the chunks being read.
import { askJson } from './model.js';
import { decodeBook, splitChapters, makeChunks, estimate, extractPrompt, readExtract, verifyExtract, mergeRecords, aliasPrompt, readAliases, applyAliases, pickRecords, pickKeys, entriesPrompt, readEntries, overviewPrompt, readOverview, bookLore } from './book.js';
import { t, errText } from './i18n.js';

const ctx = () => SillyTavern.getContext();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));
const BATCH = 8;      // entries written per call
const ALIAS_MAX = 150; // records shown to the alias call

// ---------- storage: the book's text once, the progress after every step ----------

const DB = 'cardsmith-books';
function db() {
    return new Promise((ok, fail) => {
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error);
    });
}
async function kv(mode, fn) {
    const d = await db();
    try {
        return await new Promise((ok, fail) => {
            const tx = d.transaction('kv', mode); const st = tx.objectStore('kv');
            const req = fn(st);
            tx.oncomplete = () => ok(req?.result); tx.onerror = () => fail(tx.error); tx.onabort = () => fail(tx.error);
        });
    } finally { d.close(); }
}
const load = (k) => kv('readonly', s => s.get(k));
const store = (k, v) => kv('readwrite', s => s.put(v, k));
const drop = () => kv('readwrite', s => { s.delete('text'); s.delete('state'); });

// How many chunks to read at once: SillyTavern's text-completion path goes through its own generate queue.
const parallel = () => (ctx().standalone ? 3 : ctx().mainApi === 'openai' ? 2 : 1);
const sleep = (ms, signal) => new Promise((ok, fail) => { const id = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(id); fail(new Error('Stopped.')); }, { once: true }); });

/** askJson, waiting and trying again when the service says "too many requests". */
async function ask(prompt, parse, signal) {
    for (let i = 0; ; i++) {
        try { return await askJson(ctx(), prompt, parse, signal); } catch (e) {
            if (signal.aborted || i >= 3 || !/status 429|rate limit|too many/i.test(String(e?.message))) throw e;
            await sleep(8000 * (i + 1), signal);
        }
    }
}

/** Run fn over items, `n` at a time, in order of the list. Stops at the first error unless fn handles it. */
async function pool(items, n, fn, signal) {
    let next = 0;
    const worker = async () => { while (next < items.length && !signal.aborted) { const i = next++; await fn(items[i], i); } };
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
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
    }
    get d() { return this.b.d; }

    async ensureLoaded() {
        if (this.loaded) return;
        this.loaded = true;
        try { this.state = await load('state') ?? null; } catch (e) { this.state = null; this.notice = esc(errText(e.message || e)); }
        this.render();
    }

    render(el) {
        this.el = el ?? this.el;
        if (!this.el) return;
        if (!this.loaded) { this.el.innerHTML = ''; this.ensureLoaded(); return; }
        const s = this.state; const busy = Boolean(this.working);
        this.el.innerHTML = `
            <header class="cs-ch-head">
                <h3>${t('book.head')}</h3>
                <p>${t('book.intro')} <span class="cs-dim">${t('book.privacy')}</span></p>
            </header>
            ${!s ? this.pickHtml() : this.bookHtml(s, busy)}
            ${this.notice ? `<p class="cs-notice" role="alert">${this.notice}</p>` : ''}`;
    }

    pickHtml() {
        return `<section class="cs-step cs-current">
            <h4>1. ${t('book.pick')}</h4>
            <p class="cs-dim">${t('book.pickHelp')}</p>
            <div class="cs-row"><label class="menu_button cs-primary cs-file">${t('book.choose')}<input type="file" accept=".txt,text/plain" data-cfield="file" hidden></label></div>
        </section>`;
    }

    bookHtml(s, busy) {
        const total = s.todo.length; const done = s.todo.filter(id => s.results[id]).length;
        const failed = s.todo.filter(id => s.failed?.[id]).length;
        const facts = Object.values(s.results).reduce((n, r) => n + r.kept, 0);
        const dropped = Object.values(s.results).reduce((n, r) => n + r.dropped, 0);
        const pct = Math.round(100 * (done / Math.max(1, total)) * (s.stage === 'read' ? 0.85 : 1));
        const est = s.estimate;
        const started = done > 0 || s.stage !== 'read';
        const cutoffOpts = s.chapters.map((c, i) => `<option value="${i + 1}" ${i + 1 === s.cutoff ? 'selected' : ''}>${esc(c.title)}</option>`).join('');
        return `<section class="cs-step ${s.stage === 'done' ? '' : 'cs-current'}">
            <h4>${esc(s.title)}</h4>
            <p>${t('book.stats', { chars: s.chars.toLocaleString(), ch: s.chapters.length, chunks: total })}</p>
            ${started ? '' : `<label class="cs-row">${t('book.cutoff')}
                <select class="text_pole" data-cfield="cutoff" ${busy ? 'disabled' : ''}>${cutoffOpts}</select></label>
                <p class="cs-dim">${t('book.cutoffHelp')}</p>
                <p class="cs-dim">${t('book.estimate', { calls: est.calls, inp: Math.round(est.input / 1000), out: Math.round(est.output / 1000), min: Math.max(1, Math.round(est.calls * 25 / 60 / parallel())) })}</p>`}
            <div class="cs-bookbar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
            <p>${t(`book.stage.${s.stage}`, { done, total })}${started ? ` · ${t('book.found', { n: s.found ?? 0, facts, dropped })}` : ''}</p>
            ${failed && !busy ? `<p class="cs-error">${t('book.failed', { n: failed })} <span class="cs-dim">${esc(errText(Object.values(s.failed)[0]))}</span></p>` : ''}
            ${this.working ? `<div class="cs-loading" role="status"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> <span>${esc(this.working)}</span> <span class="cs-elapsed cs-dim"></span> <button class="cs-link" data-cact="stop">${t('stop')}</button></div>` : ''}
            <div class="cs-row">
                ${s.stage === 'done'
                    ? `<button class="menu_button cs-primary" data-cact="open" ${busy ? 'disabled' : ''}>${t('book.open')}</button>`
                    : `<button class="menu_button cs-primary" data-cact="run" ${busy ? 'disabled' : ''}>${t(started || failed ? 'book.continue' : 'book.start')}</button>`}
                <button class="menu_button" data-cact="forget" ${busy ? 'disabled' : ''}>${t('book.forget')}</button>
            </div>
            ${s.stage === 'done' ? `<p class="cs-good">${t('book.done', { n: s.lore.length })}</p>` : ''}
        </section>`;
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
            const title = this.d.name?.trim() || file.name.replace(/\.[^.]+$/, '');
            this.text = text;
            this.state = {
                title, chars: text.length, chapters: chapters.map(c => ({ title: c.title.slice(0, 40), start: c.start, end: c.end })),
                chunks, cutoff: chapters.length, todo: chunks.map(c => c.id), results: {}, failed: {}, stage: 'read',
                estimate: estimate(chunks.reduce((n, c) => n + c.tok, 0), chunks.length), found: 0,
            };
            if (!this.d.name?.trim()) { this.d.name = title; ctx().saveSettingsDebounced(); this.b.renderKind(); }
            await store('text', text); await store('state', this.state);
        } catch (e) { this.notice = `<span class="cs-error">${esc(errText(e.message || e))}</span>`; }
        this.render();
    }

    setCutoff(n) {
        const s = this.state; if (!s) return;
        s.cutoff = Math.max(1, Math.min(s.chapters.length, Number(n) || s.chapters.length));
        s.todo = s.chunks.filter(c => c.from < s.cutoff).map(c => c.id);
        s.estimate = estimate(s.todo.reduce((n, id) => n + s.chunks[id].tok, 0), s.todo.length);
        store('state', s); this.render();
    }

    // ----- the pipeline -----
    async run() {
        if (this.working || !this.state) return;
        const s = this.state;
        this.ctl = new AbortController(); const signal = this.ctl.signal;
        this.notice = ''; this.startedAt = Date.now();
        const tick = setInterval(() => { const el = this.el?.querySelector('.cs-elapsed'); if (el) el.textContent = `${Math.round((Date.now() - this.startedAt) / 1000)}s`; }, 1000);
        const step = (key, vars) => { this.working = t(key, vars); this.render(); };
        try {
            this.text ??= await load('text');
            if (!this.text) throw new Error('The book is no longer stored here. Choose the file again.');
            if (s.stage === 'read') await this.read(s, signal, step);
            if (signal.aborted) throw new Error('Stopped.');
            if (s.todo.some(id => !s.results[id])) { await store('state', s); return; }
            if (s.stage === 'read') { s.recs = null; s.stage = 'merge'; await store('state', s); }
            if (s.stage === 'merge') {
                step('book.run.merge');
                let recs = mergeRecords(s.todo.map(id => s.results[id]).filter(Boolean).map(r => ({ chunk: s.chunks[r.chunk], entries: r.entries })));
                try {
                    const head = recs.slice(0, ALIAS_MAX);
                    const groups = await ask(aliasPrompt(head), raw => readAliases(raw, head.map(r => r.id)), signal);
                    recs = applyAliases(recs, groups);
                } catch (e) { if (signal.aborted) throw e; console.warn('[Cardsmith] alias merge skipped', e); }
                s.recs = pickRecords(recs, { chunks: s.todo.length }); s.written = {}; s.stage = 'write'; s.found = s.recs.length;
                await store('state', s);
            }
            if (s.stage === 'write') await this.write(s, signal, step);
            if (signal.aborted) throw new Error('Stopped.');
            if (s.stage === 'overview') {
                step('book.run.overview');
                const ov = await ask(overviewPrompt(s.recs, { title: s.title }), readOverview, signal);
                const keys = pickKeys(s.recs);
                s.lore = bookLore({ title: s.title, ...ov, recs: s.recs, written: new Map(Object.entries(s.written).map(([k, v]) => [Number(k), v])), keys });
                s.stage = 'done'; await store('state', s);
            }
        } catch (e) {
            const stopped = signal.aborted || e?.message === 'Stopped.';
            this.notice = `<span class="cs-error">${esc(stopped ? t('book.paused') : t('run.failed', { e: errText(e.message || e) }))}</span>`;
            try { await store('state', s); } catch { /* keep going */ }
        } finally {
            clearInterval(tick); this.working = ''; this.render();
        }
    }

    async read(s, signal, step) {
        const left = s.todo.filter(id => !s.results[id]);
        s.failed = {};
        let known = this.knownNames(s);
        let since = 0;
        step('book.run.read', { done: s.todo.length - left.length, total: s.todo.length });
        await pool(left, parallel(), async (id) => {
            const c = s.chunks[id];
            const passage = this.text.slice(c.start, c.end);
            try {
                const got = await ask(extractPrompt(passage, { known, title: s.title }), readExtract, signal);
                const v = verifyExtract(got, passage);
                s.results[id] = { chunk: id, entries: v.entries, kept: v.kept, dropped: v.dropped };
            } catch (e) {
                if (signal.aborted) return;
                s.failed[id] = String(e?.message || e).slice(0, 200);
                console.warn('[Cardsmith] chunk failed', id, e);
            }
            if (++since >= 8) { since = 0; known = this.knownNames(s); }
            s.found = new Set(Object.values(s.results).flatMap(r => r.entries.map(e => e.name))).size;
            await store('state', s);
            step('book.run.read', { done: s.todo.filter(x => s.results[x]).length, total: s.todo.length });
        }, signal);
    }

    /** The names found so far that come up most, so later chunks use the same spelling. */
    knownNames(s) {
        const results = Object.values(s.results);
        if (!results.length) return [];
        return mergeRecords(results.map(r => ({ chunk: s.chunks[r.chunk], entries: r.entries }))).slice(0, 60).map(r => r.name);
    }

    async write(s, signal, step) {
        const left = s.recs.filter(r => !s.written[r.id]);
        const batches = [];
        for (let i = 0; i < left.length; i += BATCH) batches.push(left.slice(i, i + BATCH));
        const title = (i) => s.chapters[i]?.title ?? `#${i + 1}`;
        let done = 0;
        step('book.run.write', { done, total: batches.length });
        await pool(batches, parallel(), async (batch) => {
            const got = await ask(entriesPrompt(batch, { title: s.title, chapterTitle: title }), raw => readEntries(raw, batch.map(r => r.id)), signal);
            for (const [id, content] of got) s.written[id] = content;
            await store('state', s);
            step('book.run.write', { done: ++done, total: batches.length });
        }, signal);
        if (!signal.aborted) { s.stage = 'overview'; await store('state', s); }
    }

    async forget() {
        if (this.working) return;
        if (!window.confirm(t('book.forgetConfirm'))) return;
        await drop(); this.state = null; this.text = null; this.notice = ''; this.render();
    }

    open() {
        const s = this.state; if (s?.stage !== 'done') return;
        this.b.openBookWorld({ name: this.d.name?.trim() || s.title, lore: s.lore, title: s.title });
    }

    onClick(btn) {
        const act = btn.dataset.cact;
        if (act === 'run') this.run();
        else if (act === 'stop') this.ctl?.abort();
        else if (act === 'forget') this.forget();
        else if (act === 'open') this.open();
    }

    onInput(el) {
        if (el.dataset.cfield === 'file') this.pick(el.files?.[0]);
        else if (el.dataset.cfield === 'cutoff') this.setCutoff(el.value);
    }

    onIdle() {}
}
