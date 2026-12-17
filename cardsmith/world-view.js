// The last step of the World Bible: write the lorebook -> check -> save it into SillyTavern or download it.
import { askJson } from './model.js';
import { TYPES, TYPE_ORDER, worldCorePrompt, worldPeoplePrompt, readWorld, worldBook, checkWorld } from './world.js';
import { saveWorld, activateWorld, entryTemplate } from './compat.js';
import { downloadFile, fileName } from './export.js';
import { nearest } from './book.js';
import { DiffView } from './diff-view.js';
import { TryView } from './try-view.js';
import { t, errText } from './i18n.js';

const ctx = () => SillyTavern.getContext();
const alone = () => Boolean(ctx().standalone);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));

const LONG = 25; // more entries than this are folded by kind, with a box to find one
const NOTES = 8;  // warnings shown before the rest are folded away

export class WorldStep {
    constructor(bible) {
        this.b = bible;
        this.ctl = null;
        this.working = '';
        this.workingStep = 0;
        this.notice = '';
        this.constTokens = null;
        this.diff = new DiffView(this);
        this.trial = new TryView(this);
        this.listFor(null);
    }
    /** Another lorebook: forget what was searched and unfolded in the last one. */
    listFor(lore) { this.of = lore; this.find = ''; this.allNotes = false; this.ev = null; this.unfolded = new Set(['overview', 'rule']); }
    get d() { return this.b.d; }
    get w() {
        this.d.world ??= { lore: [], saved: null };
        return this.d.world;
    }
    get name() { return this.d.name?.trim() || t('unnamed.world'); }
    save() { ctx().saveSettingsDebounced(); }

    render(el) {
        this.el = el ?? this.el;
        const f = document.activeElement; const keep = f && this.el.contains(f) && f.id ? { id: f.id, s: f.selectionStart, e: f.selectionEnd } : null;
        const at = this.el.querySelector('.cs-ev')?.scrollTop;
        this.paint(); this.watch();
        if (at) { const ev = this.el.querySelector('.cs-ev'); if (ev) ev.scrollTop = at; }
        if (keep) { const n = document.getElementById(keep.id); if (n) { n.focus({ preventScroll: true }); try { n.setSelectionRange(keep.s, keep.e); } catch { /* checkbox */ } } }
    }

    paint() {
        if (this.of !== this.w.lore) this.listFor(this.w.lore);
        const w = this.w; const has = w.lore.length > 0; const busy = Boolean(this.working); const solo = alone();
        const fromBook = w.source === 'book'; // read out of a book: the World Bible is empty on purpose
        const empty = !fromBook && !Object.values(this.d.answers).some(v => v?.trim());
        const problems = has ? checkWorld(w.lore, { tokens: this.constTokens }) : [];
        const next = !has ? 1 : !w.saved ? 3 : 0;
        const steps = [[t('step.lore'), has ? 'done' : 'todo'], [t('step.check'), !has ? 'todo' : problems.length ? 'warn' : 'done'], [t(solo ? 'step.download' : 'step.save'), w.saved ? 'done' : 'todo']];
        const cur = (n) => (n === next ? 'cs-current' : '');
        this.el.innerHTML = `
            <header class="cs-ch-head">
                <h3>${t('world.write')}</h3>
                <p>${fromBook ? t('ws.fromBook', { title: esc(w.book || this.name) }) : `${t('ws.intro')} <span class="cs-dim">${t('ws.calls')}</span>`}</p>
            </header>
            <ol class="cs-steps" aria-label="${t('steps.aria')}">${steps.map(([name, st], i) => `<li class="cs-st-${st} ${i + 1 === next ? 'cs-st-next' : ''}">
                <button type="button" class="cs-st-btn" data-cact="goto" data-n="${i + 1}" ${i + 1 === next ? 'aria-current="step"' : ''}>
                <span class="cs-st-mark" aria-hidden="true">${st === 'done' ? '✓' : st === 'warn' ? '!' : i + 1}</span>${name}</button></li>`).join('')}</ol>
            ${empty ? `<p class="cs-error">${t('ws.empty')}</p>` : ''}
            ${fromBook ? this.diff.html(busy) : ''}

            <section class="cs-step ${cur(1)}" id="cs-step-1">
                <h4>1. ${t('step.lore')}</h4>
                <div class="cs-row">
                    ${fromBook ? `<button class="menu_button" data-cact="book" ${busy ? 'disabled' : ''}>${t('book.back')}</button>`
                        : `<button class="menu_button ${has ? '' : 'cs-primary'}" data-cact="write" ${busy || empty ? 'disabled' : ''}>${t(has ? 'cs.again' : 'world.write')}</button>`}
                    ${has ? `<span class="cs-dim">${t('ws.count', { n: w.lore.length, tok: this.constTokens ?? '…' })}</span>` : ''}
                </div>
                ${this.loadingHtml(1)}
                ${this.notice ? `<p class="cs-notice" role="alert">${this.notice}</p>` : ''}
                ${this.confirming ? `<p class="cs-notice" role="alert">${t('ws.confirmRewrite')}</p>` : ''}
                ${has ? this.entriesHtml() : ''}
            </section>

            ${has ? `<section class="cs-step ${problems.some(p => p.level === 'error') ? 'cs-current' : ''}" id="cs-step-2">
                <h4>2. ${t('step.check')}</h4>
                ${problems.length ? `${this.problemsHtml(problems)}
                    ${fromBook ? `<p class="cs-dim">${t('ws.fixBook')}</p>` : `<div class="cs-row"><button class="menu_button" data-cact="fix" ${busy ? 'disabled' : ''}>${t('ws.fix')}</button> <span class="cs-dim">${t('ws.fixHelp')}</span></div>`}`
                    : `<p class="cs-good">${t('p.none')}</p>`}
                <p class="cs-dim">${t('ws.checksHelp')}</p>
            </section>

            ${this.trial.html()}

            <section class="cs-step ${cur(3)}" id="cs-step-3">
                <h4>3. ${t(solo ? 'step.download' : 'step.save')}</h4>
                ${solo ? `${w.saved ? `<p class="cs-good">${t('ws.downloaded', { file: esc(w.saved.file) })}</p>` : ''}
                    <p class="cs-dim">${t('ws.importHelp')}</p>
                    <div class="cs-row"><button class="menu_button ${w.saved ? '' : 'cs-primary'}" data-cact="save" ${busy ? 'disabled' : ''}>${t(w.saved ? 'dlAgain' : 'ws.dl')}</button></div>`
                : w.saved ? `<p class="cs-good">${t('ws.saved', { book: esc(w.saved.book), on: w.saved.active ? t('ws.on') : '' })}</p>
                    <p class="cs-dim">${t(w.saved.active ? 'ws.activeHelp' : 'ws.inactiveHelp')} ${t('ws.saveAgain')}</p>
                    <div class="cs-row">${w.saved.active ? '' : `<button class="menu_button cs-primary" data-cact="activate">${t('ws.activate')}</button>`}
                    <button class="menu_button" data-cact="json" ${busy ? 'disabled' : ''}>${t('ws.json')}</button>
                    <button class="menu_button" data-cact="save" ${busy ? 'disabled' : ''}>${t('ws.saveChanges')}</button></div>`
                : `<div class="cs-row"><button class="menu_button cs-primary" data-cact="save" ${busy || !has ? 'disabled' : ''}>${t('saveToST')}</button>
                    <button class="menu_button" data-cact="json" ${busy || !has ? 'disabled' : ''}>${t('ws.json')}</button>
                    ${!has ? `<span class="cs-dim">${t('ws.writeFirst')}</span>` : problems.some(p => p.level === 'error') ? `<span class="cs-dim">${t('p.stillSave')}</span>` : ''}</div>`}
                ${this.loadingHtml(3)}
            </section>` : ''}`;
        if (has) this.countTokens();
    }

    /** What must be fixed, then the first few notes; a book can have a hundred, and those are folded away. */
    problemsHtml(problems) {
        const li = (p) => `<li class="cs-${p.level}"><b>${t(p.level === 'error' ? 'p.fix' : 'p.look')}</b> ${esc(p.key ? t(p.key, p.vars) : p.text)}</li>`;
        const errors = problems.filter(p => p.level === 'error'); const notes = problems.filter(p => p.level !== 'error');
        const rest = notes.length > NOTES + 2 ? notes.slice(NOTES) : [];
        return `<ul class="cs-problems">${[...errors, ...notes.slice(0, notes.length - rest.length)].map(li).join('')}</ul>
            ${rest.length ? `<button class="cs-link cs-fold" data-cact="notes" aria-expanded="${Boolean(this.allNotes)}">${this.allNotes ? '▾' : '▸'} ${t('p.more', { n: rest.length })}</button>
                ${this.allNotes ? `<ul class="cs-problems">${rest.map(li).join('')}</ul>` : ''}` : ''}`;
    }

    entriesHtml() {
        const long = this.w.lore.length > LONG;
        if (!long) this.find = '';
        return `${long ? `<input type="search" class="text_pole cs-find" id="cs-lore-find" data-lore="find" value="${esc(this.find)}" placeholder="${t('lore.find')}" aria-label="${t('lore.find')}">` : ''}
            <div class="cs-lorelist">${this.listHtml()}</div>
            <div class="cs-row"><button class="menu_button" data-cact="lore-add">${t('lore.add')}</button></div>`;
    }

    listHtml() {
        const lore = this.w.lore; const long = lore.length > LONG; const find = this.find.trim().toLowerCase();
        const match = (e) => !find || [e.comment, ...e.keys, e.content].some(s => String(s).toLowerCase().includes(find));
        const html = TYPE_ORDER.map(type => {
            const idx = lore.map((e, i) => (e.type === type && match(e) ? i : -1)).filter(i => i >= 0);
            if (!idx.length) return '';
            const open = !long || find || this.unfolded.has(type);
            const label = `${esc(t(`type.${type}`))}${long ? ` (${idx.length})` : ''}`;
            return `<h5 class="cs-group">${long && !find ? `<button class="cs-link cs-fold" data-cact="fold" data-type="${type}" aria-expanded="${open}">${open ? '▾' : '▸'} ${label}</button>` : label} <span class="cs-dim">${esc(t(`type.${type}.help`))}</span></h5>
                ${!open ? '' : idx.map(i => { const e = lore[i]; const src = this.ev?.e === e; return `<div class="cs-lore ${src ? 'cs-lore-ev' : ''}">
                    <input class="text_pole" id="cs-l-${i}-comment" data-lore="${i}" data-part="comment" value="${esc(e.comment)}" aria-label="${t('lore.title')}">
                    <select class="text_pole cs-type" id="cs-l-${i}-type" data-lore="${i}" data-part="type" aria-label="${t('lore.type')}">${TYPE_ORDER.map(k => `<option value="${k}" ${k === e.type ? 'selected' : ''}>${esc(t(`type.${k}`))}</option>`).join('')}</select>
                    <input class="text_pole" id="cs-l-${i}-keys" data-lore="${i}" data-part="keys" value="${esc(e.keys.join(', '))}" aria-label="${t('lore.keys')}" title="${t('lore.keys')}" placeholder="${t(e.constant ? 'lore.noKeys' : 'lore.keys')}">
                    <textarea class="text_pole" rows="${src ? 12 : 3}" id="cs-l-${i}-content" data-lore="${i}" data-part="content" aria-label="${t('lore.text')}">${esc(e.content)}</textarea>
                    ${src ? this.evidenceHtml() : ''}
                    <label class="cs-toggle" title="${t('lore.always.title')}"><input type="checkbox" id="cs-l-${i}-constant" data-lore="${i}" data-part="constant" ${e.constant ? 'checked' : ''}> ${t('lore.always')}</label>
                    <span class="cs-lore-btns">${this.w.source === 'book' ? `<button class="cs-link" data-cact="ev" data-i="${i}" aria-expanded="${src}">${t(src ? 'ev.close' : 'ev.open')}</button>` : ''}
                    <button class="cs-link" data-cact="lore-del" data-i="${i}">${t('lore.remove')}</button></span>
                </div>`; }).join('')}`;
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

    evidenceHtml() {
        const { found, list, wide, all } = this.ev;
        const box = (html) => `<div class="cs-ev" role="region" tabindex="0" aria-label="${t('ev.open')}">${html}</div>`;
        if (found === undefined) return box('<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>');
        if (!found) return box(`<p class="cs-dim">${t('ev.gone')}</p>`);
        const { shown, rest, here, own } = found; const li = (f, n, label) => this.reader.factHtml(f, { n, wide: wide.has(n), label });
        const quotes = list.some(f => f.at) && this.reader.text;
        return box(`<p class="cs-dim">${t(!own ? (shown.length ? 'ev.closest' : 'ev.none') : 'ev.help')}${quotes || !list.length ? '' : ` ${t('ev.old')}`}</p>
            <ul class="cs-ev-list">${shown.map((f, i) => li(f, i)).join('')}</ul>
            ${here.length ? `<p class="cs-dim">${t('ev.here')}</p><ul class="cs-ev-list">${here.map((h, i) => li(h.fact, shown.length + i, h.name)).join('')}</ul>` : ''}
            ${rest.length ? `<button class="cs-link cs-fold" data-cact="ev-rest" aria-expanded="${all}">${all ? '▾' : '▸'} ${t('ev.rest', { n: rest.length })}</button>
                ${all ? `<ul class="cs-ev-list">${rest.map((f, i) => li(f, shown.length + here.length + i)).join('')}</ul>` : ''}` : ''}`);
    }

    /** Put the cursor in a sentence of the entry: the notes closest to it light up beside it. */
    watch() {
        const box = this.el.querySelector('.cs-ev'); const ta = this.el.querySelector('.cs-lore-ev textarea'); if (!box || !ta) return;
        const look = () => {
            if (!this.ev?.list) return;
            const near = new Set(nearest(ta.value, ta.selectionStart, this.ev.list)); let first = null;
            for (const li of box.querySelectorAll('[data-ev]')) { const on = near.has(Number(li.dataset.ev)); li.classList.toggle('cs-near', on); if (on) first ??= li; }
            if (first) box.scrollTop += first.getBoundingClientRect().top - box.getBoundingClientRect().top - 8;
        };
        ta.addEventListener('click', look); ta.addEventListener('keyup', (e) => { if (/^(Arrow|Home|End|Page)/.test(e.key)) look(); });
    }

    loadingHtml(n) {
        if (!this.working || this.workingStep !== n) return '';
        const s = Math.round((Date.now() - this.startedAt) / 1000);
        return `<div class="cs-loading" role="status"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> <span>${esc(this.working)}</span> <span class="cs-elapsed cs-dim">${s}s</span> <button class="cs-link" data-cact="stop">${t('stop')}</button></div>`;
    }

    async countTokens() {
        const text = this.w.lore.filter(e => e.constant).map(e => e.content).join('\n');
        if (this._tokFor === text) return;
        this._tokFor = text;
        try { this.constTokens = await ctx().getTokenCountAsync(text); } catch { this.constTokens = Math.ceil(text.length / 4); }
        this.render();
    }

    async run(label, fn, stepNo) {
        if (this.working) return;
        this.ctl = new AbortController();
        this.notice = ''; this.workingStep = stepNo; this.startedAt = Date.now();
        const tick = setInterval(() => { const el = this.el?.querySelector('.cs-elapsed'); if (el) el.textContent = `${Math.round((Date.now() - this.startedAt) / 1000)}s`; }, 1000);
        try { await fn(this.ctl.signal, (text) => { this.working = t('run.fmt', { label, step: text }); this.render(); }); }
        catch (e) { this.notice = `<span class="cs-error">${esc(this.ctl.signal.aborted ? t('stopped') : t('run.failed', { e: errText(e.message || e) }))}</span>`; }
        finally {
            clearInterval(tick); this.working = ''; this.save(); this.render();
            this.el?.querySelector('.cs-current, .cs-notice')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
    }

    write(problems = []) {
        return this.run(t('run.writing'), async (signal, step) => {
            const base = { answers: this.d.answers, name: this.d.name, problems };
            step(t('run.worldCore'));
            const core = await askJson(ctx(), worldCorePrompt(base), readWorld, signal);
            step(t('run.worldPeople'));
            const rest = await askJson(ctx(), worldPeoplePrompt({ ...base, core }), readWorld, signal);
            // The second call writes triggered entries only; an overview or rule from it would add another always-on entry.
            const more = rest.filter(e => e.type !== 'overview').map(e => (e.type === 'rule' ? { ...e, type: 'custom', constant: false } : e)).filter(e => e.keys.length);
            this.w.lore = [...core, ...more];
            this.w.saved = null; this.w.edited = false;
        }, 1);
    }

    async book() { return worldBook(this.w.lore, await entryTemplate(), { name: this.w.saved?.book || this.name }); }

    saveIt() {
        // Saving now would save the lorebook without the changes listed above, which the user may not have seen.
        if (this.w.pending) { this.notice = `<span class="cs-error">${t('diff.first')}</span>`; this.render(); this.el.querySelector('#cs-diff')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
        return this.run(t('run.saving'), async (_signal, step) => {
            step(t(alone() ? 'run.file' : 'run.createLore'));
            const keepName = !alone() && this.w.saved?.book; // saving again updates the same lorebook
            const res = keepName ? await this.update(keepName) : await saveWorld({ name: this.name, data: await this.book() });
            this.w.saved = { ...this.w.saved, ...res };
        }, 3);
    }

    async update(book) {
        await ctx().saveWorldInfo(book, await this.book(), true);
        await ctx().updateWorldInfoList?.();
        return { book };
    }

    downloadJson() {
        return this.run(t('run.downloading'), async () => {
            downloadFile(new TextEncoder().encode(JSON.stringify(await this.book(), null, 2)), fileName(this.w.saved?.book || this.name, 'json'), 'application/json');
        }, 3);
    }

    onClick(btn) {
        const act = btn.dataset.cact; const w = this.w;
        // Writing again replaces every entry; after hand edits, ask for a second click first.
        if ((act === 'write' || act === 'fix') && w.lore.length && w.edited && this.confirming !== act) { this.confirming = act; this.render(); return; }
        if (act !== 'stop') this.confirming = '';
        if (act.startsWith('diff-')) this.diff.onClick(btn);
        else if (act === 'try-go') this.trial.go(Number(btn.dataset.i));
        else if (act === 'write') this.write();
        else if (act === 'fix') this.write(checkWorld(w.lore, { tokens: this.constTokens }).map(p => p.text));
        else if (act === 'save') this.saveIt();
        else if (act === 'json') this.downloadJson();
        else if (act === 'activate') this.run(t('run.turningOn'), async () => { await activateWorld(w.saved.book); w.saved.active = true; }, 3);
        else if (act === 'stop') this.ctl?.abort();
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
            const n = this.el.querySelector(`#cs-l-${w.lore.length - 1}-comment`); n?.scrollIntoView({ block: 'center', behavior: 'smooth' }); n?.focus({ preventScroll: true }); n?.select();
        }
        else if (act === 'ev') {
            const e = w.lore[Number(btn.dataset.i)]; this.openEvidence(e);
            const b = this.el.querySelector(`[data-cact="ev"][data-i="${btn.dataset.i}"]`); b?.focus({ preventScroll: true }); b?.closest('.cs-lore').scrollIntoView({ block: 'nearest' });
        }
        else if (act === 'ev-rest') { this.ev.all = !this.ev.all; this.render(); }
        else if (act === 'ev-wide') {
            const n = Number(btn.dataset.n); if (!this.ev.wide.delete(n)) this.ev.wide.add(n);
            this.render(); this.el.querySelector(`[data-cact="ev-wide"][data-n="${n}"]`)?.focus({ preventScroll: true });
        }
        else if (act === 'lore-del') { w.lore.splice(Number(btn.dataset.i), 1); this.touched(); this.save(); this.render(); }
        else if (act === 'goto') this.el.querySelector(`#cs-step-${btn.dataset.n}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }

    onInput(t) {
        // Only the list is drawn again, never the box being typed in: that would break a Chinese input method.
        if (t.dataset.lore === 'find') { this.find = t.value; this.el.querySelector('.cs-lorelist').innerHTML = this.listHtml(); this.watch(); return; }
        if (t.dataset.lore === 'try' || t.dataset.lore === 'try-rec') { this.trial.onInput(t); return; }
        if (t.dataset.lore === 'diff') { this.diff.onInput(t); return; }
        const e = this.w.lore[Number(t.dataset.lore)]; if (!e) return;
        this.touched();
        // Edited by hand: reading the book again does not overwrite it unless the user ticks that change.
        e.mine = true;
        if (t.dataset.part === 'keys') e.keys = t.value.split(/[,，、]/).map(s => s.trim()).filter(Boolean);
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

    onIdle() { if (this.w.lore.length) this.render(); }
}
