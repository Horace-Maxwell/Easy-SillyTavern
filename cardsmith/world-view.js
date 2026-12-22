// After the World Bible's questions: the lorebook with its checks and a trial beside it, then saving. Two pages.
import { ask } from './ask.js';
import { TYPES, TYPE_ORDER, worldCorePrompt, worldPeoplePrompt, readWorld, worldBook, checkWorld } from './world.js';
import { saveWorld, activateWorld, entryTemplate } from './compat.js';
import { downloadFile, fileName } from './export.js';
import { questionsOf } from './chapters.js';
import { nearest } from './book.js';
import { DiffView } from './diff-view.js';
import { TryView } from './try-view.js';
import { Step, esc, spin, reveal, entryHtml, readKeywords } from './ui.js';
import { t, list, qLabel } from './i18n.js';

const ctx = () => SillyTavern.getContext();
const alone = () => Boolean(ctx().standalone);

const LONG = 25; // more entries than this are folded by kind, with a box to find one
const NOTES = 8;  // warnings shown before the rest are folded away

const [LORE, SAVE] = [1, 2];

export class WorldStep extends Step {
    constructor(bible) {
        super(bible);
        this.constTokens = null;
        this.diff = new DiffView(this);
        this.trial = new TryView(this);
        this.listFor(null);
    }
    fresh() { this.warn = null; this.confirming = ''; }
    /** Another lorebook: forget what was searched and unfolded in the last one. */
    listFor(lore) { this.of = lore; this.find = ''; this.allNotes = false; this.ev = null; this.unfolded = new Set(['overview', 'rule']); }
    get w() {
        this.d.world ??= { lore: [], saved: null };
        return this.d.world;
    }
    get store() { return this.w; }
    undoOn(page) { return page === LORE; }
    showsName(page) { return page === SAVE; }
    swapped() { this.of = this.w.lore; this.ev = null; this.touched(); }
    get name() { return this.d.name?.trim() || t('unnamed.world'); }
    get has() { return this.w.lore.length > 0; }

    pages() {
        const w = this.d.world; const has = Boolean(w?.lore?.length);
        if (has) this.warn ??= this.problems().length;
        return [
            { n: LORE, name: t('step.lore'), state: !has ? 'todo' : this.warn ? 'warn' : 'done', badge: this.warn, share: !has && w?.part?.core ? 0.5 : undefined },
            { n: SAVE, name: t(alone() ? 'step.download' : 'step.save'), state: !has ? 'off' : !w.saved ? 'todo' : this.outdated ? 'warn' : 'done' },
        ];
    }
    /** What the saved lorebook or the downloaded file was made of. */
    get print() { return JSON.stringify([alone() ? this.d.name?.trim() ?? '' : '', this.w.lore.map(e => [e.type, e.comment, e.keys, e.content, e.constant])]).split('').reduce((h, c) => (h * 33 ^ c.charCodeAt(0)) >>> 0, 5381).toString(36); }
    get outdated() { const s = this.d.world?.saved; return Boolean(s?.of) && s.of !== this.print; }
    /** The answers changed since the lorebook was written from them. */
    since() { const { from } = this.w; return from ? questionsOf('world').filter(q => (from[q.key] ?? '').trim() !== (this.d.answers[q.key] ?? '').trim()) : []; }
    staleHtml() {
        const qs = !this.has || this.working || this.w.source === 'book' ? [] : this.since(); if (!qs.length) return '';
        const names = list(qs.slice(0, 4).map(qLabel)) + (qs.length > 4 ? t('cover.andMore', { n: qs.length - 4 }) : '');
        return `<div class="cs-callout" id="cs-stale"><p>${esc(t(qs.length === 1 ? 'stale.answer.world' : 'stale.answers.world', { n: qs.length, names }))}</p>
            <div class="cs-row">${this.btn('write', t('stale.go.world'))}<button class="cs-link cs-quiet" data-cact="stale-ok">${t('stale.keep')}</button></div></div>`;
    }
    home() { return LORE; }
    problems() { return checkWorld(this.w.lore, { tokens: this.constTokens }); }
    settle() { if (!this.has) this.page = LORE; }
    /** From the list of answered chapters. */
    begin() { if (!this.has) this.write(); }
    after() { this.watch(); if (this.has) this.countTokens(); }

    view() {
        if (this.of !== this.w.lore) this.listFor(this.w.lore);
        const problems = this.has ? this.problems() : []; this.warn = this.has ? problems.length : null;
        return this.page === SAVE ? this.saveView(problems) : this.loreView(problems);
    }

    saveBtn(primary = true) {
        const w = this.w; const again = w.saved ? (alone() ? (this.outdated ? 'final.dlNew' : 'dlAgain') : 'ws.saveChanges') : alone() ? 'ws.dl' : 'saveToST';
        return this.btn('save', t(again), { primary, off: Boolean(this.working) || !this.has });
    }

    loreView(problems) {
        const w = this.w; const busy = Boolean(this.working);
        const fromBook = w.source === 'book'; // read out of a book: the World Bible is empty on purpose
        const empty = !fromBook && !Object.values(this.d.answers).some(v => v?.trim());
        const top = `${this.noticeHtml()}${this.confirming ? `<p class="cs-callout" role="alert">${t('ws.confirmRewrite')}</p>` : ''}${this.loadingHtml(LORE)}`;
        const half = Boolean(w.part?.core); const parts = this.writing ? this.partsHtml() : '';
        if (!this.has) return empty && !busy ? {
            id: 'cs-p-lore', title: t('world.write'), intro: t('ws.intro'), body: `${top}<p class="cs-callout">${t('cs.empty')}</p>`,
            right: `<button class="menu_button cs-primary" data-act="chapter" data-i="0">${t('cs.toFirst')}</button>`,
        } : {
            id: 'cs-p-lore', title: t(busy ? 'part.head.world' : half ? 'part.stopped.world' : 'world.write'), intro: t(busy ? 'build.wait' : half ? 'part.saved' : 'ws.intro'),
            body: `${top}${busy ? '' : this.b.nameHtml()}${parts || (half ? this.partsHtml() : this.kindsHtml())}`,
            left: busy ? '' : `<span class="cs-dim">${t('ws.calls')}</span>`,
            right: busy ? '' : `${this.connectBtn()}${this.btn('write', t(half ? 'part.go' : 'world.write'), { primary: true })}`,
        };
        const count = t('ws.count', { n: w.lore.length, tok: this.constTokens ?? '…' });
        return {
            id: 'cs-p-lore', title: t('step.lore'), intro: fromBook ? `${t('ws.fromBook', { title: esc(w.book || this.name) })} <span class="cs-dim">${count}</span>` : count,
            body: `${top}${parts}${fromBook ? this.diff.html(busy) : ''}${this.staleHtml()}${this.entriesHtml()}`,
            aside: `${this.ev && this.b.wide ? this.sourcePanel() : ''}${this.trial.html()}${this.checkHtml(problems, fromBook, busy)}`,
            left: fromBook ? this.btn('book', t('book.back'), { off: busy }) : this.btn('write', t('ws.again'), { off: busy }),
            right: w.saved && !this.outdated ? `${this.saveBtn(false)}${this.next(SAVE)}` : this.saveBtn(),
        };
    }

    /** What will be in it: the kinds of entries, and when each is sent. */
    kindsHtml() { return `<ul class="cs-build">${TYPE_ORDER.filter(k => k !== 'item').map(k => `<li class="cs-done"><b>${t(`type.${k}`)}</b><span>${t(`type.${k}.help`)}</span></li>`).join('')}</ul>`; }

    /** The two pieces the lorebook is written in, with the names of what is there. */
    partsHtml() {
        const { core } = this.w.part ?? {}; const now = Boolean(this.working);
        return `<ol class="cs-build"><li class="${core ? 'cs-done' : now ? 'cs-now' : ''}"><b>${t('part.w.core')}</b><span>${core ? esc(list(core.map(e => e.comment))) : now ? spin : ''}</span></li>
            <li class="${core && now ? 'cs-now' : ''}"><b>${t('part.w.people')}</b><span>${core && now ? spin : ''}</span></li></ol>`;
    }

    saveView(problems) {
        const w = this.w; const busy = Boolean(this.working); const saved = w.saved; const old = this.outdated; const name = this.name;
        const head = !saved ? 'final.ready' : old ? (alone() ? 'final.changed' : 'final.changed.st') : alone() ? 'final.got' : 'final.done';
        const still = !saved && problems.some(p => p.level === 'error') ? `<p class="cs-dim">${t(alone() ? 'p.stillDl' : 'p.stillSave')}</p>` : '';
        const json = this.btn('json', t('ws.json'), { off: busy });
        return {
            id: 'cs-p-save', title: this.d.name?.trim() ? t(head, { name: esc(name) }) : t(alone() ? 'step.download' : 'step.save'), intro: saved ? '' : t(alone() ? 'ws.dlHelp' : 'ws.saveHelp'),
            body: `${this.noticeHtml()}${this.loadingHtml(SAVE)}${this.b.nameHtml()}${still}
                ${alone() ? `${saved ? (old ? `<p>${t('final.changedHelp', { file: esc(saved.file) })}</p>` : `<p class="cs-good">${t('ws.downloaded', { file: esc(saved.file) })}</p>`) : ''}
                    <h4>${t('import.head')}</h4><ol class="cs-howto"><li>${t('ws.import1')}</li><li>${t('ws.import2')}</li><li>${t('ws.import3')}</li></ol>`
                : saved ? `${old ? `<p>${t('final.changedHelp.st')}</p>` : `<p class="cs-good">${t('ws.saved', { book: esc(saved.book), on: saved.active ? t('ws.on') : '' })}</p>`}
                    <p>${t(saved.active ? 'ws.activeHelp' : 'ws.inactiveHelp')}</p>` : ''}`,
            left: this.back(),
            right: alone() ? this.saveBtn(!saved || old) : `${json}${this.saveBtn(!saved || old)}${saved && !saved.active ? this.btn('activate', t('ws.activate'), { primary: !old, off: busy }) : ''}`,
        };
    }

    /** What must be fixed, then the first few notes; a book can have a hundred, and those are folded away. */
    checkHtml(problems, fromBook, busy) {
        const lore = this.w.lore; const at = (p) => (p.vars?.name ? lore.findIndex(e => e.comment === p.vars.name) : -1);
        const li = (p) => { const i = at(p); return `<li class="cs-${p.level}"><b>${t(p.level === 'error' ? 'p.fix' : 'p.look')}</b> ${esc(p.key ? t(p.key, p.vars) : p.text)}${i >= 0 ? ` <button class="cs-link" data-cact="try-go" data-i="${i}">${t('p.go')}</button>` : ''}</li>`; };
        const errors = problems.filter(p => p.level === 'error'); const notes = problems.filter(p => p.level !== 'error');
        const rest = notes.length > NOTES + 2 ? notes.slice(NOTES) : [];
        return `<section class="cs-panel" id="cs-check"><h4>${t('step.check')}</h4>
            ${problems.length ? `<ul class="cs-problems">${[...errors, ...notes.slice(0, notes.length - rest.length)].map(li).join('')}</ul>
                ${rest.length ? `<button class="cs-link cs-foldbtn" data-cact="notes" aria-expanded="${Boolean(this.allNotes)}">${t('p.more', { n: rest.length })}</button>
                    ${this.allNotes ? `<ul class="cs-problems">${rest.map(li).join('')}</ul>` : ''}` : ''}
                ${fromBook ? '' : `<div class="cs-row">${this.btn('fix', t('ws.fix'), { off: busy })}</div>`}
                <p class="cs-dim">${t(fromBook ? 'ws.fixBook' : 'ws.fixHelp')}</p>`
                : `<p class="cs-good">${t('p.none')}</p>`}
            <p class="cs-dim">${t('ws.checksHelp')}</p>
        </section>`;
    }

    entriesHtml() {
        const long = this.w.lore.length > LONG;
        if (!long) this.find = '';
        return `${long ? `<input type="search" class="text_pole cs-find" id="cs-lore-find" data-lore="find" value="${esc(this.find)}" placeholder="${t('lore.find')}" aria-label="${t('lore.find')}">` : ''}
            <div class="cs-lorelist">${this.listHtml()}</div>
            <div class="cs-row">${this.btn('lore-add', t('lore.add'))}</div>`;
    }

    listHtml() {
        const lore = this.w.lore; const long = lore.length > LONG; const find = this.find.trim().toLowerCase();
        const match = (e) => !find || [e.comment, ...e.keys, e.content].some(s => String(s).toLowerCase().includes(find));
        const html = TYPE_ORDER.map(type => {
            const idx = lore.map((e, i) => (e.type === type && match(e) ? i : -1)).filter(i => i >= 0);
            if (!idx.length) return '';
            const open = !long || find || this.unfolded.has(type);
            const label = `${esc(t(`type.${type}`))}${long ? ` <span class="cs-count">${idx.length}</span>` : ''}`;
            return `<div class="cs-group"><h4>${long && !find ? `<button class="cs-foldbtn" data-cact="fold" data-type="${type}" aria-expanded="${open}">${label}</button>` : label}</h4> <span class="cs-dim">${esc(t(`type.${type}.help`))}</span></div>
                ${!open ? '' : idx.map(i => { const e = lore[i]; const src = this.ev?.e === e; return entryHtml(e, i, {
                    noKeys: e.constant,
                    head: `<select class="text_pole cs-ghost cs-type" id="cs-l-${i}-type" data-lore="${i}" data-part="type" aria-label="${t('lore.type')}">${TYPE_ORDER.map(k => `<option value="${k}" ${k === e.type ? 'selected' : ''}>${esc(t(`type.${k}`))}</option>`).join('')}</select>
                        <label class="cs-toggle" title="${t('lore.always.title')}"><input type="checkbox" id="cs-l-${i}-constant" data-lore="${i}" data-part="constant" ${e.constant ? 'checked' : ''}> ${t('lore.always')}</label>
                        ${this.w.source === 'book' ? `<button class="cs-link" data-cact="ev" data-i="${i}" aria-expanded="${src}">${t(src ? 'ev.close' : 'ev.open')}</button>` : ''}`,
                    below: src && !this.b.wide ? this.evidenceHtml() : '',
                }); }).join('')}`;
        }).join('');
        return html || `<p class="cs-dim">${t('lore.none')}</p>`;
    }

    // ----- an entry beside the passages of the book it rests on -----
    get reader() { return this.b.steps.book; }

    async openEvidence(e) {
        this.ev = this.ev?.e === e ? null : { e, wide: new Set(), all: false, found: undefined };
        this.render();
        const ev = this.ev; if (!ev) return;
        let found = null;
        try { found = await this.reader.evidence(this.w, e); } catch (err) { console.warn('[Cardsmith] evidence', err); }
        ev.found = found; ev.list = found ? [...found.shown, ...found.here.map(h => h.fact), ...found.rest] : [];
        if (this.ev === ev && this.b.kind === 'world') this.render();
    }

    sourcePanel() {
        const i = this.w.lore.indexOf(this.ev.e);
        return `<section class="cs-panel"><h4>${t('ev.open')} <span class="cs-dim">${esc(this.ev.e.comment)}</span><button class="cs-link cs-quiet" data-cact="ev-close" data-i="${i}">${t('ev.close')}</button></h4>${this.evidenceHtml()}</section>`;
    }

    evidenceHtml() {
        const { found, list, wide, all } = this.ev;
        const box = (html) => `<div class="cs-ev" ${this.b.wide ? '' : 'data-pane="ev"'} role="region" tabindex="0" aria-label="${t('ev.open')}">${html}</div>`;
        if (found === undefined) return box(spin);
        if (!found) return box(`<p class="cs-dim">${t('ev.gone')}</p>`);
        const { shown, rest, here, own } = found; const li = (f, n, label) => this.reader.factHtml(f, { n, wide: wide.has(n), label });
        const quotes = list.some(f => f.at) && this.reader.text;
        return box(`<p class="cs-dim">${t(!own ? (shown.length ? 'ev.closest' : 'ev.none') : 'ev.help')}${quotes || !list.length ? '' : ` ${t('ev.old')}`}</p>
            <ul class="cs-ev-list">${shown.map((f, i) => li(f, i)).join('')}</ul>
            ${here.length ? `<p class="cs-dim">${t('ev.here')}</p><ul class="cs-ev-list">${here.map((h, i) => li(h.fact, shown.length + i, h.name)).join('')}</ul>` : ''}
            ${rest.length ? `<button class="cs-link cs-foldbtn" data-cact="ev-rest" aria-expanded="${all}">${t('ev.rest', { n: rest.length })}</button>
                ${all ? `<ul class="cs-ev-list">${rest.map((f, i) => li(f, shown.length + here.length + i)).join('')}</ul>` : ''}` : ''}`);
    }

    /** Put the cursor in a sentence of the entry: the notes closest to it light up beside it. */
    watch() {
        const box = this.$('.cs-ev'); const ta = this.ev && this.el.querySelector(`#cs-l-${this.w.lore.indexOf(this.ev.e)}-content`); if (!box || !ta) return;
        const look = () => {
            if (!this.ev?.list) return;
            const near = new Set(nearest(ta.value, ta.selectionStart, this.ev.list)); let first = null;
            for (const li of box.querySelectorAll('[data-ev]')) { const on = near.has(Number(li.dataset.ev)); li.classList.toggle('cs-near', on); if (on) first ??= li; }
            reveal(first, 'start');
        };
        ta.addEventListener('click', look); ta.addEventListener('keyup', (e) => { if (/^(Arrow|Home|End|Page)/.test(e.key)) look(); });
    }

    async countTokens() {
        const text = this.w.lore.filter(e => e.constant).map(e => e.content).join('\n');
        if (this._tokFor === text) return;
        this._tokFor = text;
        try { this.constTokens = await ctx().getTokenCountAsync(text); } catch { this.constTokens = Math.ceil(text.length / 4); }
        this.render();
    }

    /** As with a card, it grows in w.part and takes the place of the lorebook only when it is whole. problems: what to avoid this time. */
    write(problems = []) {
        if (this.working) return undefined; if (this.b.filling) { this.b.status(t('wait'), true); return undefined; }
        const w = this.w; const of = JSON.stringify([this.d.name?.trim() ?? '', this.d.answers]);
        if (w.part?.of !== of || problems.length) w.part = { of, answers: { ...this.d.answers }, name: this.d.name, problems };
        this.writing = true;
        return this.run(t('run.writing'), async (signal, step) => {
            const p = w.part; const base = { answers: p.answers, name: p.name, problems: p.problems }; const stop = () => { if (signal.aborted) throw new Error('Stopped.'); };
            if (!p.core) { step(t('run.worldCore')); const got = await ask(ctx(), worldCorePrompt(base), readWorld, signal); stop(); p.core = got; this.save(); }
            const { core } = p;
            step(t('run.worldPeople'));
            const rest = await ask(ctx(), worldPeoplePrompt({ ...base, core }), readWorld, signal); stop();
            // The second call writes triggered entries only; an overview or rule from it would add another always-on entry.
            const more = rest.filter(e => e.type !== 'overview').map(e => (e.type === 'rule' ? { ...e, type: 'custom', constant: false } : e)).filter(e => e.keys.length);
            if (this.has) this.keep('undo.rewrite.world', ['lore', 'from', 'edited']);
            w.lore = [...core, ...more]; w.from = p.answers; w.edited = false; delete w.part;
        }, LORE).finally(() => { this.writing = false; });
    }

    async book() { return worldBook(this.w.lore, await entryTemplate(), { name: this.w.saved?.book || this.name }); }

    saveIt() {
        // Saving now would save the lorebook without the changes listed above, which the user may not have seen.
        if (this.w.pending) { this.page = LORE; this.notice = `<span class="cs-error">${t('diff.first')}</span>`; this.render(); reveal(this.el.querySelector('.cs-notice'), 'start'); return; }
        if (this.b.askName(SAVE)) return;
        return this.run(t('run.saving'), async (_signal, step) => {
            step(t(alone() ? 'run.file' : 'run.createLore'));
            const keepName = !alone() && this.w.saved?.book; // saving again updates the same lorebook
            const res = keepName ? await this.update(keepName) : await saveWorld({ name: this.name, data: await this.book() });
            this.w.saved = { ...this.w.saved, ...res, of: this.print };
        }, SAVE);
    }

    async update(book) {
        await ctx().saveWorldInfo(book, await this.book(), true);
        await ctx().updateWorldInfoList?.();
        return { book };
    }

    downloadJson() {
        return this.run(t('run.downloading'), async () => {
            downloadFile(new TextEncoder().encode(JSON.stringify(await this.book(), null, 2)), fileName(this.w.saved?.book || this.name, 'json'), 'application/json');
        }, SAVE);
    }

    onClick(btn) {
        const act = btn.dataset.cact; const w = this.w;
        if (this.common(act)) return;
        // Writing again replaces every entry; after hand edits, ask for a second click first.
        if ((act === 'write' || act === 'fix') && w.lore.length && w.edited && this.confirming !== act) { this.confirming = act; this.render(); return; }
        this.confirming = '';
        if (act.startsWith('diff-')) this.diff.onClick(btn);
        else if (act === 'try-go') this.trial.go(Number(btn.dataset.i));
        else if (act === 'write') this.write();
        else if (act === 'fix') this.write(checkWorld(w.lore, { tokens: this.constTokens }).map(p => p.text));
        else if (act === 'save') this.saveIt();
        else if (act === 'json') this.downloadJson();
        else if (act === 'activate') this.run(t('run.turningOn'), async () => { await activateWorld(w.saved.book); w.saved.active = true; }, SAVE);
        else if (act === 'stale-ok') { w.from = { ...this.d.answers }; this.save(); this.render(); }
        else if (act === 'book') this.b.setKind('book');
        else if (act === 'notes') { this.allNotes = !this.allNotes; this.render(); }
        else if (act === 'fold') {
            const k = btn.dataset.type; if (!this.unfolded.delete(k)) this.unfolded.add(k);
            this.render(); this.el.querySelector(`[data-cact="fold"][data-type="${k}"]`)?.focus({ preventScroll: true });
        }
        else if (act === 'lore-add') {
            this.find = ''; this.unfolded.add('custom');
            w.lore.push({ type: 'custom', comment: t('lore.new'), keys: [], content: '', constant: false }); this.touched(); this.save(); this.render();
            // Entries are grouped by kind, so the new one may land above the button: take the user to it.
            const n = this.el.querySelector(`#cs-l-${w.lore.length - 1}-comment`); n?.focus({ preventScroll: true }); n?.select(); reveal(n?.closest('.cs-lore'), 'center');
        }
        else if (act === 'ev') {
            const e = w.lore[Number(btn.dataset.i)]; this.openEvidence(e);
            const b = this.el.querySelector(`[data-cact="ev"][data-i="${btn.dataset.i}"]`); b?.focus({ preventScroll: true }); reveal(b?.closest('.cs-lore'));
            if (this.b.wide) this.$('.cs-beside').scrollTop = 0;
        }
        else if (act === 'ev-close') { const i = btn.dataset.i; this.ev = null; this.render(); this.el.querySelector(`[data-cact="ev"][data-i="${i}"]`)?.focus({ preventScroll: true }); }
        else if (act === 'ev-rest') { this.ev.all = !this.ev.all; this.render(); }
        else if (act === 'ev-wide') {
            const n = Number(btn.dataset.n); if (!this.ev.wide.delete(n)) this.ev.wide.add(n);
            this.render(); this.$(`[data-cact="ev-wide"][data-n="${n}"]`)?.focus({ preventScroll: true });
        }
        else if (act === 'lore-del') { this.takeOut(Number(btn.dataset.i)); this.touched(); this.save(); this.render(); }
    }

    onInput(t) {
        // Only the list is drawn again, never the box being typed in: that would break a Chinese input method.
        if (t.dataset.lore === 'find') { this.find = t.value; this.el.querySelector('.cs-lorelist').innerHTML = this.listHtml(); this.watch(); return; }
        if (t.dataset.lore === 'try' || t.dataset.lore === 'try-rec') { this.trial.onInput(t); return; }
        if (t.dataset.lore === 'diff') { this.diff.onInput(t); return; }
        const e = this.w.lore[Number(t.dataset.lore)]; if (!e) return;
        this.touched(); this.past.fwd = [];
        // Edited by hand: reading the book again does not overwrite it unless the user ticks that change.
        e.mine = true;
        if (t.dataset.part === 'keys') e.keys = readKeywords(t.value);
        else if (t.dataset.part === 'constant') { e.constant = t.checked; this.save(); this.render(); return; }
        else if (t.dataset.part === 'type') {
            // Overview and rules are always on; moving an entry out of them makes it keyword-triggered again.
            const was = TYPES[e.type] && (e.type === 'overview' || e.type === 'rule');
            e.type = t.value;
            if (e.type === 'overview' || e.type === 'rule') e.constant = true; else if (was) e.constant = false;
            // A book's entries: places and powers bring in their people, the others bring in nothing (see bookLore).
            if (this.w.source === 'book') { delete e.noPull; delete e.noChain; if (!e.constant) e[e.type === 'place' || e.type === 'faction' ? 'noPull' : 'noChain'] = true; }
            this.unfolded.add(e.type); // it moves to another group: keep it in view
            this.save(); this.render(); return;
        }
        else e[t.dataset.part] = t.value;
        this.save();
    }

    /** The lorebook was changed by hand: an undo of the book's changes would take this back too. */
    touched() { this.w.edited = true; if (this.w.undoDiff) this.w.undoDiff.dirty = true; this.diff.forget(); }

    onIdle() { if (this.has) this.render(); }
}
