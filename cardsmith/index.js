// Cardsmith: write a SillyTavern character card from a 10-chapter Story Bible, then playtest it,
// or build a world from a 10-chapter World Bible and save it as a lorebook.
// This file: the frame (what to make, the steps, the card beside the page) and the bible (chapters, ideas, filling blanks).
// card-view.js: writing, checking, saving and the health check of a card. world-view.js: the same for a world.
import { chaptersOf, questionsOf } from './chapters.js';
import { lateIn } from './checks.js';
import { suggestPrompt, namesPrompt, fillPrompt, readItems, readAnswers, cleanName } from './model.js';
import { ask } from './ask.js';
import { CardStep, FIELDS } from './card-view.js';
import { WorldStep } from './world-view.js';
import { BookStep } from './book-view.js';
import { Face, initial, readPicture } from './face.js';
import { updateSavedPicture } from './compat.js';
import { esc, spin, loading, pageHtml, draw, reveal, fit, explain, aboutConnection } from './ui.js';
import { t, setLang, onLang, chName, chSub, chOut, qLabel, qHint } from './i18n.js';

const CARD = 10; // the step after the 10 chapters

const ID = 'cardsmith';
const ctx = () => SillyTavern.getContext();
const COUNTS = [3, 5, 8, 10];
const DEFAULTS = {
    draft: { name: '', answers: {}, ai: {}, chapter: 0, active: 'spark.idea' },       // the character card
    world: { name: '', answers: {}, ai: {}, chapter: 0, active: 'w_spark.pitch' },  // the world
    book: { name: '' },                                                               // a lorebook read out of a book
    kind: 'card', showCn: /^zh/i.test(navigator.language || ''), inspireCount: 5,
};
// Words that change with what is being made, in the UI language.
const words = (kind) => Object.fromEntries(['bible', 'name', 'write', 'make', 'thing'].map(k => [k, t(`${kind}.${k}`)]).concat([['newBtn', t(`${kind}.new`)]]));

function settings() {
    const all = ctx().extensionSettings;
    all[ID] ??= structuredClone(DEFAULTS);
    for (const [k, v] of Object.entries(DEFAULTS)) all[ID][k] ??= structuredClone(v);
    for (const d of ['draft', 'world', 'book']) for (const [k, v] of Object.entries(DEFAULTS[d])) all[ID][d][k] ??= structuredClone(v);
    setLang(all[ID].showCn ? 'zh' : 'en'); // the whole UI is in one language: 中文 on means Chinese everywhere
    return all[ID];
}
const save = () => ctx().saveSettingsDebounced();
const WIDE = 960;  // from here on the card sits beside the page
const filled = (d, q) => Boolean(d.answers[q.key]?.trim());
const started = (d) => Object.values(d.answers ?? {}).some(v => v?.trim()) || Boolean(d.art); // something of the user's would be lost
const KINDS = ['card', 'world', 'book'];
const SLOT = { card: 'draft', world: 'world', book: 'book' };
// What needs a model: pressed without one, the way to connect it opens first, and then the button does its work.
const ASKS = new Set(['inspire', 'notes', 'names', 'fill', 'fill-all', 'begin']);
const STEP_ASKS = new Set(['brief', 'write', 'rewrite', 'update-card', 'fix', 'health', 'apply', 'run', 'skip', 'cast-run', 'cover-retry']);
const EXAMPLES = { card: ['start.ex.card1', 'start.ex.card2', 'start.ex.card3'], world: ['start.ex.world1', 'start.ex.world2', 'start.ex.world3'] };

// ---------- the panel ----------

class StoryBible {
    constructor() {
        this.s = settings();
        this.d = this.s[SLOT[this.kind]];
        this.ideas = { key: null, mode: null, items: [], loading: false, error: '' }; // asked for one question, shown under it
        this.busy = null; // AbortController of the running request
        this.undo = {};   // key -> previous text, after "Use this"
        this.root = document.createElement('div');
        this.root.className = 'cs-root';
        this.root.innerHTML = `
            <div class="cs-top">
                <div class="cs-kind" role="radiogroup">${KINDS.map(k => `<button role="radio" data-act="kind" data-k="${k}"></button>`).join('')}</div>
                <span class="cs-grow"></span>
                <label class="cs-lang" lang="zh"><input type="checkbox" class="cs-sr" data-act="cn" ${this.s.showCn ? 'checked' : ''}><span>中文</span><span lang="en">EN</span></label>
            </div>
            <nav class="cs-progress"></nav>
            <div class="cs-work">
                <div class="cs-status" role="status"></div>
                <div class="cs-undo" role="status"></div>
                <div class="cs-chapter"></div>
            </div>
            <aside class="cs-card">
                <div class="cs-face">
                    <div class="cs-portrait" aria-hidden="true"></div>
                    <label class="cs-name"><span class="cs-name-label"></span><textarea class="text_pole" rows="1" data-act="name" autocomplete="off" spellcheck="false"></textarea></label>
                    <label class="cs-picture"><input type="file" accept="image/*" class="cs-sr" data-act="picture"><span class="menu_button"></span></label>
                    <button class="cs-link cs-peek" data-act="peek" aria-expanded="false"></button>
                </div>
                <div class="cs-beside" data-pane="beside"></div>
                <div class="cs-more"><button class="cs-link cs-quiet" data-act="copy"></button><button class="cs-link cs-quiet" data-act="new"></button></div>
            </aside>`;
        this.face = new Face(this);
        this.steps = { card: new CardStep(this), world: new WorldStep(this), book: new BookStep(this) };
        this.root.addEventListener('click', e => this.onClick(e));
        this.root.addEventListener('input', e => this.onInput(e));
        this.root.addEventListener('compositionstart', () => { this.composing = true; });
        this.root.addEventListener('compositionend', e => { this.composing = false; this.onInput(e); if (this.redraw) { this.redraw = false; this.renderChapter(); } });
        this.root.addEventListener('change', e => this.onChange(e));
        // A choice of one: arrow keys move through it, and Tab goes past.
        this.root.addEventListener('keydown', e => {
            if (e.key === 'Enter' && e.target.dataset.act === 'name' && !e.isComposing) { e.preventDefault(); e.target.blur(); return; } // a name is one line
            const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; const group = by && e.target.closest('button[role="radio"]')?.parentElement; if (!group) return;
            e.preventDefault(); e.stopPropagation();
            const all = [...group.children]; const cls = group.classList[0]; const at = all.indexOf(e.target); all[(at + by + all.length) % all.length].click();
            this.$(`.${cls} [aria-checked="true"]`)?.focus();
        });
        this.root.addEventListener('focusin', e => { const key = e.target.closest('.cs-q')?.dataset.key; if (key && key !== this.d.active) this.setActive(key); });
        // A book can be dropped on its page, and a picture on the card.
        const mine = (e) => { e.preventDefault(); e.stopPropagation(); }; // SillyTavern imports what is dropped on it
        const book = (e) => this.kind === 'book' && e.dataTransfer?.types?.includes('Files');
        const onCard = (e) => this.kind === 'card' && e.dataTransfer?.types?.includes('Files') && e.target.closest('.cs-card');
        this.root.addEventListener('dragover', e => { if (book(e)) { mine(e); this.$('.cs-drop')?.classList.add('cs-over'); } else if (onCard(e)) { mine(e); this.$('.cs-face').classList.add('cs-over'); } });
        this.root.addEventListener('dragleave', e => { if (!e.relatedTarget?.closest?.('.cs-drop')) this.$('.cs-drop')?.classList.remove('cs-over'); if (!e.relatedTarget?.closest?.('.cs-card')) this.$('.cs-face').classList.remove('cs-over'); });
        this.root.addEventListener('drop', e => {
            if (book(e)) { mine(e); if (!this.steps.book.state) this.steps.book.pick(e.dataTransfer.files[0]); }
            else if (onCard(e)) { mine(e); this.$('.cs-face').classList.remove('cs-over'); this.setPicture(e.dataTransfer.files[0]); }
        });
        new ResizeObserver(() => requestAnimationFrame(() => { this.layout(); const w = this.root.clientWidth; if (w !== this.fitted) { this.fitted = w; fit(this.root); } })).observe(this.root);
        // 中文 switches every word on screen at once: redraw everything in the new language.
        this.offLang = onLang(() => {
            this.$('[data-act="cn"]').checked = this.s.showCn;
            this.status(''); this.renderKind(); this.renderChapter(); this.filled();
        });
        this.layout();
        this.renderKind();
        this.renderChapter();
    }
    $(sel) { return this.root.querySelector(sel); }

    get kind() { return KINDS.includes(this.s.kind) ? this.s.kind : 'card'; }
    get chapters() { return chaptersOf(this.kind); }
    get w() { return this.kind === 'book' ? { name: t('book.name'), newBtn: t('book.new') } : words(this.kind); }
    /** The last step: CardStep or WorldStep. */
    get cardStep() { return this.steps[this.kind]; }

    renderKind() {
        const $ = (s) => this.$(s);
        const label = (el, text, title) => { el.textContent = text; if (title) el.title = title; };
        $('.cs-kind').setAttribute('aria-label', t('kind.aria'));
        this.root.querySelectorAll('[data-act="kind"]').forEach(b => { b.setAttribute('aria-checked', b.dataset.k === this.kind); b.tabIndex = b.dataset.k === this.kind ? 0 : -1; label(b, t(`kind.${b.dataset.k}`), t(`kind.${b.dataset.k}.title`)); });
        $('.cs-name textarea').placeholder = t(this.kind === 'book' ? 'name.none' : 'name.ph');
        this.renderName();
        label($('[data-act="new"]'), this.w.newBtn, t('new.title', { bible: this.w.bible }));
        $('.cs-lang').title = t('cn.title');
        this.root.classList.toggle('cs-bookmode', this.kind === 'book');
        this.renderPicture();
    }

    // ----- the name -----
    /** In the panel beside the page and, where the page asks for it, there too. */
    renderName() {
        const name = this.d.name ?? '';
        const own = this.d.ai?.name && name; this.$('.cs-name-label').innerHTML = `${esc(this.w.name)}${own ? ` <span class="cs-tag" title="${t('q.aiTag.title')}">${t('q.aiTag')}</span>` : ''}`;
        for (const box of this.root.querySelectorAll('[data-act="name"]')) if (box.value !== name) box.value = name;
        const box = this.$('.cs-name textarea'); fit(box); this.$('.cs-face').classList.toggle('cs-long', [...name].reduce((n, c) => n + (c > '\u2e80' ? 2 : 1), 0) > 18);
        this.renderPicture();
    }
    setName(name, byModel = false) {
        this.d.name = name; if (byModel) (this.d.ai ??= {}).name = true; else delete this.d.ai?.name;
        save(); this.renderName();
    }

    /** Asked on the page where the name is about to be used, when there is none: SillyTavern shows it on every message. */
    nameHtml() {
        if (!this.d.name?.trim()) this.naming = this.d; // and stays while it is typed
        if (this.naming !== this.d) return '';
        return `<section class="cs-naming"><div class="cs-q-head"><label for="cs-name-now">${t(`name.ask.${this.kind}`)}</label><button class="cs-link" data-act="names">${t('name.suggest')}</button></div>
            <input class="text_pole" id="cs-name-now" data-act="name" autocomplete="off" spellcheck="false" value="${esc(this.d.name ?? '')}">
            <div class="cs-name-ideas" aria-live="polite">${this.namesHtml()}</div></section>`;
    }
    namesHtml() {
        const m = this.names; if (m?.d !== this.d) return '';
        if (m.loading) return loading(t('name.asking'), 'data-act="stop"');
        if (m.error) return `<p class="cs-error">${esc(m.error)}</p>`;
        return m.items.map((x, i) => `<button class="cs-name-chip" data-act="name-use" data-i="${i}"><b>${esc(x.label)}</b> <span class="cs-dim">${esc(x.text)}</span></button>`).join('');
    }
    paintNames() { const el = this.$('.cs-name-ideas'); if (el) el.innerHTML = this.namesHtml(); }
    async suggestNames() {
        this.busy?.abort(); this.busy = new AbortController(); const signal = this.busy.signal; const mine = this.names = { d: this.d, loading: true, items: [], error: '' }; this.paintNames();
        try {
            const got = await ask(ctx(), namesPrompt({ answers: this.d.answers, kind: this.kind, book: this.d.book }), raw => readItems(raw, 6), signal);
            mine.items = got.map(x => ({ label: cleanName(x.label), text: x.text })).filter(x => x.label);
        } catch (e) { mine.error = signal.aborted ? t('stopped') : explain(e); } finally { mine.loading = false; if (this.busy?.signal === signal) this.busy = null; }
        if (this.names === mine) this.paintNames();
    }
    /** Nothing leaves here without a name. @returns true when it had to be asked for, on that page of the step */
    askName(page) {
        if (this.d.name?.trim()) return false;
        const s = this.cardStep; s.page = page; s.notice = esc(t(`name.first.${this.kind}`)); s.render(); this.$('#cs-name-now')?.focus({ preventScroll: true }); reveal(this.$('.cs-naming'));
        return true;
    }

    // ----- the card beside the page -----
    /** beside: what the open page puts there instead (a playtest, checks); '' for the card itself. */
    renderCard(beside = '', compact = false) {
        this.beside = beside; this.small = compact; const el = this.$('.cs-beside'); const own = this.wide && beside;
        this.root.classList.toggle('cs-compact', !this.wide || compact || Boolean(beside));
        draw(el, own ? beside : this.face.html(), `${this.kind}-${own ? this.cardStep.page : 'face'}`);
        if (!own) this.face.drawn();
        const peek = this.$('.cs-peek'); const open = this.root.classList.contains('cs-peeked');
        peek.textContent = t(open ? 'face.close' : `face.peek.${this.kind}`); peek.setAttribute('aria-expanded', open);
        this.$('.cs-more').hidden = !started(this.d) && !this.written;
        const copy = this.$('[data-act="copy"]'); copy.textContent = t(this.written ? `copy.${this.kind}` : 'copy');
    }
    renderPicture() {
        const art = this.kind === 'card' ? this.d.art : ''; const el = this.$('.cs-portrait');
        el.innerHTML = art ? `<img src="${esc(art)}" alt="">` : `<span>${esc(initial(this.d.name))}</span>`;
        this.root.classList.toggle('cs-pictured', Boolean(art));
        this.$('.cs-picture').hidden = this.kind !== 'card'; this.$('.cs-picture .menu_button').textContent = t(art ? 'face.picture.other' : 'face.picture');
    }
    async setPicture(file) {
        if (!file) return;
        const d = this.d; const old = d.art;
        try { d.art = await readPicture(file); } catch (e) { console.warn('[Cardsmith] picture', e); this.status(t('face.picture.bad'), true); return; }
        // The picture is by far the largest thing kept in the browser: when it does not fit, everything else still must.
        if (ctx().standalone?.fits?.() === false) { if (old) d.art = old; else delete d.art; save(); this.status(t('face.picture.full'), true); return; }
        save(); this.renderPicture(); this.renderChapter();
        if (d.card?.saved?.avatar) try { await updateSavedPicture(d.card.saved.avatar, d.name, d.art); this.status(t('face.picture.saved')); } catch (e) { console.warn('[Cardsmith] picture', e); this.status(t('cs.avatar'), true); }
    }

    /** A lorebook read out of a book: there are no questions to answer. */
    get bookWorld() { return this.kind === 'world' && this.d.world?.source === 'book'; }
    /** Is there a card or lorebook already, and not only answers? */
    get written() { return this.kind === 'card' ? Boolean(this.d.card?.fields?.description) : this.kind === 'world' && Boolean(this.d.world?.lore?.length); }
    /** On the steps after the questions, or in a kind that has no questions. */
    get last() { return this.kind === 'book' || this.bookWorld || this.d.chapter === CARD; }

    /** Switch between making a character card and making a world. Each keeps its own draft. */
    setKind(kind) {
        if (kind === this.kind) return;
        if (this.filling || this.busy || this.cardStep.working) { this.status(t('wait'), true); clearTimeout(this._wait); this._wait = setTimeout(() => this.filled(), 2500); return; }
        const other = this.d; const used = (d) => Object.values(d?.answers ?? {}).some(v => v?.trim()) || Boolean(d?.name?.trim());
        this.s.kind = kind; this.d = this.s[SLOT[kind]];
        this.ideas = { key: null, items: [] }; this.undo = {}; this.naming = null; this.root.classList.remove('cs-peeked');
        save(); this.renderKind(); this.renderChapter(); this.moved();
        // Switching to an empty page looks as if the other draft is gone; say where it is.
        this.status(kind !== 'book' && other.answers && !used(this.d) && used(other) ? esc(t(kind === 'world' ? 'kind.keptCard' : 'kind.keptWorld')) : '');
    }

    /** "From a book" is done: put its lorebook into the world draft and open the World step on it. */
    openBookWorld({ name, lore, title, id, rev, waiting = [] }) {
        const w = this.s.world; const open = () => { this.s.kind = 'book'; this.setKind('world'); };
        const old = w.world;
        // A lorebook from this book is open already, from this reading (names were merged or split since) or an
        // earlier one: list what would change, for the user to tick, instead of replacing their edits.
        if (old?.lore?.length && old.source === 'book' && ((id && old.bookId === id) || old.book === title)) {
            const same = Boolean(id) && old.bookId === id;
            if (same && old.bookRev === rev) { open(); return; }
            old.pending = { lore: structuredClone(lore), id, rev, title, same, since: old.bookRev ?? 0, waiting: [...waiting] };
            w.chapter = CARD; open(); return;
        }
        if ((old?.lore?.length || started(w)) && !window.confirm(t(old?.lore?.length ? 'book.replaceWorld' : 'book.replaceAnswers', { name: w.name || t('unnamed.world') }))) return;
        this.s.world = { ...structuredClone(DEFAULTS.world), name, chapter: CARD, world: { lore: structuredClone(lore), saved: null, edited: false, source: 'book', book: title, bookId: id, bookRev: rev } };
        open();
    }

    /** Would a card from the book take the place of one the user has begun? Asked before anything is spent on it. */
    mayReplaceCard() {
        const d = this.s.draft;
        return !started(d) || window.confirm(t('cast.replace', { name: d.name || t('unnamed.card') }));
    }

    /** "From a book" has read a person out: their Story Bible becomes the card draft. */
    openBookCard({ name, answers, ai, src, book, note }) {
        this.s.draft = { ...structuredClone(DEFAULTS.draft), name, answers, ai, src, book };
        this.s.kind = 'book'; this.setKind('card'); this.status(note);
    }

    layout() {
        const w = this.root.clientWidth; if (!w && this.wide !== undefined) return;
        const wide = w >= WIDE; if (wide === this.wide) return;
        const first = this.wide === undefined; this.wide = wide;
        this.root.classList.toggle('cs-wide', wide);
        this.root.classList.toggle('cs-narrow', !wide);
        if (!first) this.renderChapter();
        // The first page is ready to type in; on a phone that would put the keyboard over it.
        if (w && !this.met) { this.met = true; if (wide && !this.$(':is(input, textarea, select):focus')) this.$('.cs-start textarea')?.focus({ preventScroll: true }); }
    }

    // ----- the steps: every chapter, then every page after them -----
    stats() {
        return this.chapters.map(c => {
            const core = c.questions.filter(q => !q.advanced);
            return { core: core.length, done: core.filter(q => filled(this.d, q)).length };
        });
    }

    /** Every page in order, with where it leads. */
    stops() {
        const pages = this.cardStep.pages().map(p => ({ ...p, on: this.last && p.n === this.cardStep.page }));
        if (this.kind === 'book' || this.bookWorld) return pages;
        const d = this.d; const stats = this.stats();
        return [...this.chapters.map((c, i) => ({ i, name: chName(c), ...stats[i], on: d.chapter === i, state: stats[i].done === stats[i].core ? 'done' : 'todo' })), ...pages];
    }
    open(stop) {
        if (!stop || stop.state === 'off') return;
        if (!this.filling) this.status(''); // what was said about the page before
        this.build = null; this.naming = null;
        if (stop.n) { if (this.kind !== 'book') this.d.chapter = CARD; this.cardStep.page = stop.n; if (this.cardStep.unseen) this.cardStep.unseen = false; else this.cardStep.notice = ''; } else this.d.chapter = stop.i;
        save(); this.renderChapter(); this.moved();
        if (this.cardStep.working && !this.cardStep.here) this.elsewhere(this.cardStep);
    }
    step(by) { const all = this.stops(); this.open(all[all.findIndex(x => x.on) + by]); }

    /** Another page is open: start at its top, with the keyboard in it. */
    moved() {
        if (!this.wide) this.$('.cs-progress').scrollIntoView({ block: 'start' });
        if (!this.$('.cs-progress').contains(document.activeElement)) this.$('.cs-chapter h3')?.focus({ preventScroll: true });
    }

    /** A step is at work, or has just finished, while another page is open: one line says so, with the way there. */
    elsewhere(step) {
        const go = `<button class="cs-link" data-cact="goto" data-n="${step.workingStep}">${t('away.go')}</button>`;
        if (step.working) this.status(`${spin} ${esc(step.working)} <span class="cs-elapsed cs-dim">${step.seconds()}</span> ${go} <button class="cs-link" data-cact="stop">${t('stop')}</button>`);
        else if (step.ended) { const ok = step.ended === 'done'; step.ended = ''; step.unseen = !ok; this.status(`${ok ? t('away.done') : step.notice} ${go}`, !ok); }
    }
    /** A Chinese input method is choosing a word: nothing may be drawn over it. What was held back is drawn when it is done. */
    held() { if (this.composing) this.redraw = true; return Boolean(this.composing); }
    renderUndo(step) { const el = this.$('.cs-undo'); const html = step?.undoHtml() ?? ''; if (this._undo !== html) { this._undo = html; el.innerHTML = html; } }

    renderProgress() {
        const el = this.$('.cs-progress'); const all = this.stops();
        const asked = all.filter(x => x.i !== undefined);
        const total = asked.reduce((a, x) => a + x.core, 0); const done = asked.reduce((a, x) => a + x.done, 0);
        const blank = asked.length > 0 && this.chapters.some(c => c.questions.some(q => !filled(this.d, q)));
        this.root.querySelectorAll('.cs-foot [data-act="fill-all"]').forEach(b => { b.hidden = !blank; });
        const count = t('prog.count', { done, total });
        el.setAttribute('aria-label', t('nav.aria'));
        const at = this.cardStep.working ? this.cardStep.workingStep : 0;
        const part = (x) => (x.share !== undefined ? Math.round(100 * x.share) : x.state === 'done' || x.state === 'warn' ? 100 : x.core ? Math.round(100 * x.done / x.core) : 0);
        const cls = (x, i) => [x.on ? 'cs-on' : '', x.state === 'done' ? 'cs-done' : '', (x.i !== undefined && x.i === this.fillAt) || (x.n && x.n === at) ? 'cs-writing' : '', asked.length && i === asked.length ? 'cs-then' : ''].join(' ');
        const said = (x) => (x.state === 'done' ? t('sr.done') : x.state === 'warn' ? t('sr.look') : x.core ? t('prog.count', { done: x.done, total: x.core }) : '');
        const bars = `<ol class="cs-steps" ${this.wide ? '' : 'aria-hidden="true"'}>${all.map((x, i) => {
            const bar = `<i class="cs-seg"><i style="width:${part(x)}%"></i></i>`;
            if (!this.wide) return `<li class="${cls(x, i)}">${bar}</li>`;
            return `<li class="${cls(x, i)}"><button class="cs-step" ${x.i !== undefined ? `data-act="chapter" data-i="${x.i}"` : `data-cact="goto" data-n="${x.n}"`} ${x.on ? 'aria-current="step"' : ''} ${x.state === 'off' ? 'disabled' : ''} ${x.why ? `title="${esc(x.why)}"` : ''}>${bar}<span class="cs-step-n" aria-hidden="true">${i + 1}</span><span class="cs-step-name">${esc(x.name)}</span>${x.badge ? `<span class="cs-badge">${x.badge}</span>` : ''}${said(x) ? `<span class="cs-sr">${said(x)}</span>` : ''}</button></li>`;
        }).join('')}</ol>`;
        if (this.wide) {
            const f = document.activeElement; const back = el.contains(f) ? (f.dataset.n ? `[data-n="${f.dataset.n}"]` : `[data-i="${f.dataset.i}"]`) : '';
            el.innerHTML = bars + (asked.length ? `<span class="cs-sr cs-meter">${count}</span>` : '');
            if (back) el.querySelector(`.cs-step${back}`)?.focus({ preventScroll: true });
        } else {
            const at = all.findIndex(x => x.on); const open = (to) => all[to] && all[to].state !== 'off';
            const f = document.activeElement?.closest?.('.cs-progress') && document.activeElement;
            const back = !f ? '' : f.id ? `#${f.id}` : `[data-act="${f.dataset.act}"]`;
            el.innerHTML = `<div class="cs-where">
                    <button class="menu_button cs-icon" data-act="prev" ${open(at - 1) ? '' : 'disabled'} aria-label="${t('nav.prev')}">&lsaquo;</button>
                    <select class="text_pole" id="cs-goto" data-act="goto" aria-label="${t('nav.go')}">${all.map((s, i) => `<option value="${i}" ${s.on ? 'selected' : ''} ${s.state === 'off' ? 'disabled' : ''}>${i + 1}. ${esc(s.name)}${s.state === 'done' ? ' ✓' : s.done ? ` ${s.done}/${s.core}` : ''}</option>`).join('')}</select>
                    <button class="menu_button cs-icon" data-act="next" ${open(at + 1) ? '' : 'disabled'} aria-label="${t('nav.next')}">&rsaquo;</button>
                </div>${bars}${asked.length ? `<span class="cs-sr cs-meter">${count}</span>` : ''}`;
            if (back) el.querySelector(back)?.focus({ preventScroll: true });
        }
    }

    // ----- chapter -----
    /** The list of the ten chapters being answered, or just answered, from the first page. */
    get building() { return this.build?.d === this.d && !this.last; }

    renderChapter() {
        if (this.held()) return;
        const d = this.d; const box = this.$('.cs-chapter');
        const CHAPTERS = this.chapters; const w = this.w; const first = this.last ? '' : CHAPTERS[0].questions[0].key; const building = this.building;
        // Nothing but the first sentence yet: one question and one button, not a form.
        const start = !this.last && !building && d.chapter === 0 && this.myself !== d && !this.written && !Object.entries(d.answers).some(([k, v]) => v?.trim() && k !== first);
        this.root.classList.toggle('cs-starting', start || (building && !this.build.end));
        if (this.last) { this.cardStep.render(box); return; }
        this.renderUndo(null);
        if (building) { draw(box, pageHtml(this.buildPage(), this.wide), `building-${this.build.end ?? ''}`); this.renderCard(); this.renderProgress(); return; }
        const c = CHAPTERS[d.chapter];
        if (!c.questions.some(q => q.key === d.active)) d.active = c.questions[0].key;
        const core = c.questions.filter(q => !q.advanced); const adv = c.questions.filter(q => q.advanced);
        const advOpen = adv.some(q => filled(d, q) || q.key === d.active);
        const list = (qs) => qs.map(q => this.questionHtml(q)).join('');
        const next = t('ch.nextTo', { name: d.chapter === 9 ? this.cardStep.pages()[0].name : chName(CHAPTERS[d.chapter + 1]) });
        draw(box, pageHtml(start ? {
            size: 'cs-col-start', title: t(`start.head.${this.kind}`), intro: t(`start.${this.kind}`), body: this.startHtml(core[0]),
        } : {
            title: esc(chName(c)),
            intro: `${esc(chSub(c))}${t('ch.subEnd')} <span class="cs-dim">${esc(t('ch.goes', { thing: w.thing, out: chOut(c) }))}</span>`,
            body: `<p class="cs-ai-note cs-dim" hidden>${t('ch.allAi')}</p>${list(core)}${adv.length ? `<details class="cs-adv" ${advOpen ? 'open' : ''}><summary>${t('ch.more', { n: adv.length })} <span class="cs-dim">${t('ch.more.help')}</span></summary>${list(adv)}</details>` : ''}`,
            left: `${d.chapter ? `<button class="menu_button cs-quiet" data-act="prev">${t('ch.back')}</button>` : ''}${c.questions.every(q => filled(d, q)) ? '' : `<button class="menu_button" data-act="fill" title="${t('ch.fill.title')}" ${this.filling ? 'disabled' : ''}>${t('ch.fill')}</button>`}<button class="menu_button cs-quiet" data-act="fill-all" title="${t('fillAll.title')}" ${this.filling ? 'disabled' : ''}>${t('fillAll')}</button>`,
            right: `<button class="menu_button cs-primary" data-act="next">${esc(next)}</button>`,
        }, this.wide), `${this.kind}-${d.chapter}-${start}`);
        this.markActive(); this.markAi();
        this.renderCard();
        this.renderProgress();
    }

    /** When the model wrote every answer here, one line says so; a mark on each is for telling them from the user's own. */
    markAi() {
        const note = this.$('.cs-ai-note'); if (!note) return;
        const has = this.chapters[this.d.chapter].questions.filter(q => filled(this.d, q)); const all = has.length > 0 && has.every(q => this.d.ai[q.key]);
        note.hidden = !all; this.$('.cs-chapter').classList.toggle('cs-all-ai', all);
    }

    /** The first page: one sentence, sentences to borrow, and one button that makes the whole thing out of it. */
    startHtml(q) {
        const offline = ctx().onlineStatus === 'no_connection' && !ctx().standalone;
        return `${offline ? `<p class="cs-callout cs-nomodel">${t('start.noModel')} ${t('start.noModel.st')}</p>` : ''}
            <section class="cs-q cs-start" data-key="${q.key}">
                <label class="cs-sr" for="cs-${q.key}">${esc(qLabel(q))}</label>
                <textarea id="cs-${q.key}" class="text_pole" data-act="answer" placeholder="${esc(t(`start.ph.${this.kind}`))}">${esc(this.d.answers[q.key] ?? '')}</textarea>
                <div class="cs-start-act"><button class="menu_button cs-primary cs-big" data-act="fill-all" ${this.filling ? 'disabled' : ''}>${t(`start.go.${this.kind}`)}</button>
                    <button class="menu_button" data-act="inspire" title="${t('m.inspire.empty')}">${t('m.inspire')}</button><button class="cs-link cs-quiet" data-act="next">${t('start.self')}</button></div>
                ${this.undo[q.key] !== undefined ? `<p class="cs-swapped">${t('start.replaced')} <button class="cs-link" data-act="undo">${t('start.mine')}</button></p>` : `<p class="cs-dim">${t('start.fill')}</p>`}
                <div class="cs-ideas" aria-live="polite">${this.ideasHtml(q.key)}</div>
            </section>
            <section class="cs-examples"><h4>${t('start.examples')}</h4>${EXAMPLES[this.kind].map(k => `<button data-act="example" data-k="${k}">${t(k)}</button>`).join('')}${this.kind === 'card' ? `<button class="cs-from-book" data-act="kind" data-k="book">${t('start.book')}</button>` : ''}</section>`;
    }

    /** All ten chapters while the model answers them, each as it comes in with the first thing it says; then the way on. */
    buildPage() {
        const { at, end, error, link } = this.build; const first = this.chapters[0].questions[0].key; const d = this.d;
        const rows = this.chapters.map((c, i) => {
            const got = i < at || end === 'done' ? c.questions.map(q => (q.key === first ? '' : d.answers[q.key]?.trim())).find(Boolean) : ''; const now = i === at && !end;
            const text = `<b>${esc(chName(c))}</b><span>${got ? esc(got.replace(/\s*\n\s*/g, ' ').slice(0, 220)) : now ? spin : ''}</span>`;
            return `<li class="${got ? 'cs-done' : now ? 'cs-now' : ''} ${i === at - 1 && !end ? 'cs-fresh' : ''}">${end ? `<button data-act="chapter" data-i="${i}">${text}</button>` : text}</li>`;
        }).join('');
        return {
            id: 'cs-p-build', title: end === 'done' ? t('build.done') : end ? t('build.stopped', { i: at + 1 }) : t(`build.head.${this.kind}`), intro: t(end === 'done' ? `build.done.${this.kind}` : end ? 'build.kept' : 'build.wait'),
            body: `${error ? `<p class="cs-notice" role="alert"><span class="cs-error">${esc(error)}</span></p>` : ''}<ol class="cs-build ${end ? 'cs-pressable' : ''}">${rows}</ol>`,
            left: end ? `<button class="menu_button cs-quiet" data-act="chapter" data-i="0">${t('build.look')}</button>` : '',
            right: !end ? '' : end === 'done' ? `<button class="menu_button cs-primary" data-act="begin">${t(`${this.kind}.write`)}</button>`
                : `${link && ctx().standalone ? `<button class="menu_button" data-act="connect">${t('sa.check')}</button>` : ''}<button class="menu_button cs-primary" data-act="fill-all">${t('book.continue')}</button>`,
        };
    }
    /** From the list straight to the work after it. */
    begin() { this.open(this.stops().find(x => x.n === 1)); this.cardStep.begin(); }

    questionHtml(q) {
        const v = this.d.answers[q.key] ?? ''; const has = Boolean(v.trim()); const off = this.ideas.loading ? 'disabled' : '';
        return `<section class="cs-q" data-key="${q.key}">
            <div class="cs-q-head"><label for="cs-${q.key}">${esc(qLabel(q))}</label>
                ${this.d.ai[q.key] ? `<span class="cs-tag cs-ai" title="${t('q.aiTag.title')}">${t('q.aiTag')}</span>` : ''}
                ${this.d.src?.[q.key]?.length && !this.d.ai[q.key] && !this.d.own?.[q.key] ? `<span class="cs-tag cs-from">${t('src.tag')}</span>` : ''}
                <span class="cs-tools">
                    ${this.undo[q.key] !== undefined ? `<button class="cs-link" data-act="undo">${t('undo')}</button>` : ''}
                    <button class="cs-link" data-act="inspire" ${off} title="${t(has ? 'm.inspire.has' : 'm.inspire.empty')}">${t('m.inspire')}</button>
                    <button class="cs-link" data-act="notes" ${off} title="${t('m.notes.title')}">${t('m.notes')}</button>
                </span>
            </div>
            <span class="cs-sr" id="cs-h-${q.key}">${esc(qHint(q))}</span>
            <textarea id="cs-${q.key}" class="text_pole cs-plain" aria-describedby="cs-h-${q.key}" data-act="answer" placeholder="${esc(qHint(q))}">${esc(v)}</textarea>
            <div class="cs-ideas" aria-live="polite">${this.ideasHtml(q.key)}</div>
            ${this.sourceHtml(q.key)}
        </section>`;
    }

    /** What the book says that an answer rests on, for a card made from a person of a book. */
    sourceHtml(key) {
        const src = this.d.src?.[key]; if (!src?.length) return '';
        return `<details class="cs-src"><summary>${t('src.head', { n: src.length })}</summary><ul class="cs-ev-list">${src.map(f => `<li><span class="cs-dim">${esc(f.ch)}</span> ${esc(f.text)}${f.quote ? `<blockquote>${esc(f.quote)}</blockquote>` : ''}</li>`).join('')}</ul></details>`;
    }

    refreshQuestion(key) {
        const old = this.$(`.cs-q[data-key="${CSS.escape(key)}"]`); if (!old) return;
        if (old.classList.contains('cs-start')) { this.renderChapter(); return; }
        const tmp = document.createElement('div');
        tmp.innerHTML = this.questionHtml(this.questionOf(key)); const n = tmp.firstElementChild;
        old.replaceWith(n); fit(n);
        this.markActive(); this.markAi();
    }

    markActive() {
        this.root.querySelectorAll('.cs-q').forEach(el => el.classList.toggle('cs-active', el.dataset.key === this.d.active));
    }

    questionOf(key) { return questionsOf(this.kind).find(q => q.key === key); }

    setActive(key) { this.d.active = key; save(); this.markActive(); }

    // ----- ideas, under the question they are for -----
    ideasHtml(key) {
        const m = this.ideas; if (m.key !== key || !(m.loading || m.error || m.items.length)) return '';
        const hasText = Boolean(this.d.answers[key]?.trim());
        if (m.loading) return loading(m.mode === 'inspire' ? t('m.askIdeas', { n: this.s.inspireCount }) : t('m.askNotes'), 'data-act="stop"');
        if (m.error) return `<p class="cs-error">${esc(m.error === 'Stopped.' ? t('stopped') : explain(m.error))} <button class="cs-link" data-act="${m.mode || 'notes'}">${t('retry')}</button></p>`;
        return `<ol class="cs-items">${m.items.map((it, i) => `<li><div><b>${esc(it.label)}</b><p>${esc(it.text)}</p></div>
                <span><button class="menu_button" data-act="use" data-i="${i}" title="${t('m.use.title')}">${t('m.use')}</button>${hasText ? `<button class="cs-link cs-quiet" data-act="add" data-i="${i}" title="${t('m.add.title')}">${t('m.add')}</button>` : ''}</span></li>`).join('')}</ol>
            <div class="cs-row">${m.mode === 'inspire' ? `<button class="cs-link" data-act="inspire">${t('m.again')}</button><select class="text_pole" id="cs-count" data-act="count" aria-label="${t('m.count')}">${COUNTS.map(n => `<option value="${n}" ${n === this.s.inspireCount ? 'selected' : ''}>${t('m.ideas', { n })}</option>`).join('')}</select>` : ''}
                <button class="cs-link cs-quiet" data-act="ideas-close">${t('m.close')}</button></div>`;
    }
    /** Draw the ideas again, and every button that asks for more. */
    renderIdeas() {
        for (const q of this.root.querySelectorAll('.cs-q')) {
            q.querySelector('.cs-ideas').innerHTML = this.ideasHtml(q.dataset.key);
            q.querySelectorAll('[data-act="inspire"],[data-act="notes"]').forEach(b => { b.disabled = Boolean(this.ideas.loading); });
        }
        // The button that was pressed is off or gone: the keyboard goes on from what came in its place.
        if (this.ideas.key && document.activeElement === document.body) this.$('.cs-ideas button')?.focus({ preventScroll: true });
    }

    async suggest(mode, key = this.d.active) {
        const count = mode === 'inspire' ? this.s.inspireCount : 3;
        this.busy?.abort();
        this.busy = new AbortController();
        const signal = this.busy.signal; const mine = { key, mode, items: [], loading: true, error: '' };
        this.ideas = mine; if (key !== this.d.active) this.setActive(key);
        this.renderIdeas(); this.showIdeas(key);
        try {
            const p = suggestPrompt({ mode, key, count, answers: this.d.answers, name: this.d.name, book: this.d.book });
            const got = await ask(ctx(), p, raw => readItems(raw, count), signal);
            mine.items = got.filter(it => !lateIn(`${it.label} ${it.text}`, this.d.book?.late)); // nobody the book brings in later
            if (!mine.items.length) throw new Error(t('cast.leaked', { n: got.length }));
        } catch (e) { mine.error = signal.aborted ? 'Stopped.' : String(e?.message || e); } finally { mine.loading = false; if (this.busy?.signal === signal) this.busy = null; }
        if (this.ideas === mine) { this.renderIdeas(); this.showIdeas(key); }
    }

    /** The ideas with their question above them, unless a long answer would push them out of sight. */
    showIdeas(key) {
        const q = this.$(`.cs-q[data-key="${CSS.escape(key)}"]`); const ideas = q?.querySelector('.cs-ideas'); if (!ideas) return;
        reveal(ideas.getBoundingClientRect().top - q.getBoundingClientRect().top < innerHeight / 3 ? q : ideas);
    }

    applyItem(i, how) {
        const { key, items } = this.ideas; const it = items[i]; if (!it) return;
        const old = this.d.answers[key] ?? '';
        this.undo = { [key]: { text: old, ai: this.d.ai[key], src: this.d.src?.[key], own: this.d.own?.[key], ideas: this.ideas } };
        this.d.answers[key] = how === 'add' && old.trim() ? `${old.trim()} ${it.text}` : it.text;
        delete this.d.ai[key];
        if (how !== 'add') { delete this.d.src?.[key]; this.ideas = { key: null, items: [] }; } // another answer: what the book says is not behind it
        this.changed(key);
        save();
        this.refreshQuestion(key);
        this.renderProgress(); this.renderCard();
        const box = this.$(`#cs-${CSS.escape(key)}`); box?.focus({ preventScroll: true }); reveal(box?.closest('.cs-q'));
    }

    /** This answer is no longer as it came from the book. */
    changed(key) { if (this.d.src?.[key]) (this.d.own ??= {})[key] = true; }

    // ----- filling blanks -----
    async fillChapter(chapter, signal) {
        const d = this.d;
        const p = fillPrompt({ chapter, answers: d.answers, name: d.name, kind: this.kind, book: d.book, naming: !d.name?.trim() });
        if (!p.keys.length) return 0;
        const got = await ask(ctx(), p, raw => readAnswers(raw, p.keys), signal);
        let n = 0;
        const name = cleanName(got.name); delete got.name;
        if (name && !d.name?.trim() && !lateIn(name, d.book?.late)) { d.name = name; d.ai.name = true; this.renderName(); }
        for (const [k, v] of Object.entries(got)) {
            if (d.answers[k]?.trim()) continue; // the writer typed something meanwhile
            if (lateIn(v, d.book?.late)) { this.tooSoon++; continue; } // it names somebody the book brings in later
            d.answers[k] = v; d.ai[k] = true; delete d.src?.[k]; n++;
        }
        save();
        return n;
    }

    /** Which chapter is being filled, with Stop. Also after another message took its place. */
    filled() {
        if (!this.filling) return; const i = this.fillAt ?? 0;
        this.status(`${spin} ${esc(this.fillAll ? t('fill.all', { i: i + 1, name: chName(this.chapters[i]) }) : t('fill.one'))} <button class="cs-link" data-act="stop-fill">${t('stop')}</button>`);
    }

    async runFill(all) {
        if (this.filling) return;
        if (this.cardStep.working) { this.status(t('wait'), true); return; }
        this.fillCtl = new AbortController(); const signal = this.fillCtl.signal;
        // From the first page the user watches the chapters come in, and the list of them stays when they are there.
        this.build = all && (this.$('.cs-start') || this.building) ? { d: this.d, at: 0 } : null;
        this.filling = true; this.tooSoon = 0; this.setButtons(true); this.root.classList.add('cs-filling');
        const CHAPTERS = this.chapters;
        const chapters = all ? CHAPTERS.map((_, i) => i) : [this.d.chapter];
        let n = 0; let error = null;
        const paint = (i) => { if (this.building || i === this.d.chapter) this.renderChapter(); else { this.renderProgress(); if (!this.last) this.renderCard(); } };
        try {
            for (const i of chapters) {
                if (signal.aborted) break;
                this.fillAt = i; if (this.build) this.build.at = i; if (this.building) this.renderChapter(); else this.renderProgress(); // light runs along its step, and the step fills when it is done
                this.fillAll = all; this.filled();
                n += await this.fillChapter(i, signal);
                if (this.build && !signal.aborted) this.build.at = i + 1;
                paint(i);
            }
        } catch (e) { if (!signal.aborted) error = e; }
        this.filling = false; this.fillAt = null; this.setButtons(false); this.root.classList.remove('cs-filling');
        const soon = this.tooSoon ? t('cast.leaked', { n: this.tooSoon }) : ''; const b = this.build;
        if (b) {
            b.end = error ? 'failed' : signal.aborted ? 'stopped' : 'done'; b.at = Math.min(b.at, CHAPTERS.length - 1); b.error = error ? explain(error) : ''; b.link = error && aboutConnection(error);
            this.status(esc(soon)); this.renderChapter(); this.moved(); return;
        }
        const onward = all && !signal.aborted && !error && this.chapters.every(c => c.questions.some(q => filled(this.d, q))) ? ` <button class="cs-link" data-cact="goto" data-n="1">${t(`fill.next.${this.kind}`)}</button>` : '';
        if (error) this.status(esc(t('fill.failed', { e: explain(error) })), true);
        else this.status(esc([signal.aborted ? t('fill.stopped', { n }) : n ? t('fill.done', { n }) : this.tooSoon ? '' : t('fill.nothing'), soon].filter(Boolean).join(' ')) + onward);
        this.renderChapter();
    }

    setButtons(disabled) {
        this.root.querySelectorAll('[data-act="fill"],[data-act="fill-all"]').forEach(b => { b.disabled = disabled; });
    }

    status(html, isError = false) {
        const el = this.root.querySelector('.cs-status');
        el.innerHTML = html ? `<span>${html}</span>${/data-act="stop-fill"|data-cact="stop"/.test(html) ? '' : `<button class="cs-link cs-quiet cs-x" data-act="hide-status" aria-label="${t('close')}">✕</button>`}` : '';
        el.classList.toggle('cs-error', isError);
    }

    /** Start over with an empty bible. A card or lorebook already saved to SillyTavern stays there. */
    newCard() {
        if (this.filling || this.busy || this.cardStep.working) { this.status(t('wait'), true); return; }
        if (this.kind === 'book') { this.steps.book.forget(); return; }
        const d = this.d; const begun = started(d) || (this.kind === 'world' && Boolean(d.world?.lore?.length));
        if (begun && this.kind === 'world') {
            const saved = d.world?.saved;
            const msg = saved ? t('new.world.saved', { book: saved.book, where: { t: ctx().standalone ? 'new.where.file' : 'new.where.st' } }) : t('new.world.unsaved');
            if (!window.confirm(msg)) return;
        } else if (begun) {
            const saved = d.card?.saved;
            const msg = saved ? t('new.card.saved', { name: saved.name, where: { t: ctx().standalone ? 'new.where.file' : 'new.where.st' } }) : t('new.card.unsaved');
            if (!window.confirm(msg)) return;
        }
        const slot = this.kind === 'world' ? 'world' : 'draft';
        this.s[slot] = structuredClone(DEFAULTS[slot]); this.d = this.s[slot]; this.undo = {};
        this.ideas = { key: null, items: [] }; this.face.look = null; this.build = this.naming = this.names = null;
        save(); this.status(''); this.renderKind(); this.renderChapter();
    }

    // ----- events -----
    /** Jump to a chapter and question, e.g. from a fact on the card. */
    goTo(chapter, key) {
        this.d.chapter = chapter; this.d.active = key; this.build = null; this.root.classList.remove('cs-peeked'); save();
        this.renderChapter();
        const box = this.$(`.cs-q[data-key="${CSS.escape(key)}"] textarea`); box?.focus({ preventScroll: true }); reveal(box?.closest('.cs-q'), 'center');
    }

    /** Run something that needs a model; without one, connect it first (the standalone page) or say how to (SillyTavern). */
    async withModel(fn) {
        const c = ctx();
        if (c.onlineStatus !== 'no_connection' || !c.standalone) return fn(); // SillyTavern can write without having tested its connection; if it cannot, the error says so
        return await c.standalone.connect?.() ? fn() : undefined;
    }

    onClick(e) {
        const cb = e.target.closest('[data-cact]');
        if (cb?.dataset.cact === 'goto') { this.open(this.stops().find(x => x.n === Number(cb.dataset.n))); return; }
        if (cb) {
            if (cb.disabled) return;
            if (STEP_ASKS.has(cb.dataset.cact)) this.withModel(() => this.cardStep.onClick(cb)); else this.cardStep.onClick(cb);
            return;
        }
        const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
        const act = b.dataset.act; const d = this.d; const key = b.closest('.cs-q')?.dataset.key;
        if (ASKS.has(act)) { this.withModel(() => (act === 'fill' ? this.runFill(false) : act === 'fill-all' ? this.runFill(true) : act === 'names' ? this.suggestNames() : act === 'begin' ? this.begin() : this.suggest(act, key))); return; }
        if (act === 'chapter') this.open(this.stops().find(x => x.i === Number(b.dataset.i)));
        else if (act === 'connect') ctx().standalone?.connect?.();
        else if (act === 'name-use') { const x = this.names?.items[Number(b.dataset.i)]; if (x) { this.setName(x.label); this.names = null; this.paintNames(); this.$('#cs-name-now')?.focus({ preventScroll: true }); } }
        else if (act === 'prev') this.step(-1);
        else if (act === 'next') this.next();
        else if (act === 'hide-status') this.status('');
        else if (act === 'use' || act === 'add') this.applyItem(Number(b.dataset.i), act);
        else if (act === 'ideas-close') { const at = this.ideas.key; this.ideas = { key: null, items: [] }; this.renderIdeas(); this.$(`.cs-q[data-key="${CSS.escape(at)}"] [data-act="inspire"]`)?.focus({ preventScroll: true }); }
        else if (act === 'stop') this.busy?.abort();
        else if (act === 'stop-fill') this.fillCtl?.abort();
        else if (act === 'undo') {
            if (this.undo[key] !== undefined) {
                const was = this.undo[key]; delete this.undo[key]; d.answers[key] = was.text; if (was.ideas) this.ideas = was.ideas;
                for (const f of ['ai', 'src', 'own']) { if (was[f] !== undefined) (d[f] ??= {})[key] = was[f]; else delete d[f]?.[key]; }
                save(); this.refreshQuestion(key); this.renderProgress(); this.renderCard();
            }
        }
        else if (act === 'example') {
            const q = this.chapters[0].questions[0].key; let box = this.$('.cs-start textarea');
            const old = box.value; this.undo = old.trim() && old !== t(b.dataset.k) ? { [q]: { text: old, ai: d.ai[q] } } : {};
            d.answers[q] = t(b.dataset.k); save(); this.renderChapter(); box = this.$('.cs-start textarea'); this.renderProgress(); this.renderCard(); box.focus(); box.setSelectionRange(box.value.length, box.value.length);
        }
        else if (act === 'new') this.newCard();
        else if (act === 'kind') this.setKind(b.dataset.k);
        else if (act === 'copy') navigator.clipboard.writeText(this.written ? writtenText(d, this.kind) : asText(d, this.kind)).then(() => this.status(esc(t('copied', { what: { t: this.written ? `${this.kind}.thing` : 'copy.answers' } }))), () => this.status(t('noClipboard'), true));
        // on the card
        else if (act === 'edit') { const q = b.dataset.q; this.goTo(this.chapters.findIndex(c => c.questions.some(x => x.key === q)), q); }
        else if (act === 'look') { this.face.look = b.dataset.v; this.renderCard(this.beside, this.small); }
        else if (act === 'peek') { this.root.classList.toggle('cs-peeked'); this.renderCard(this.beside, this.small); }
        else if (act === 'entry') { d.chapter = CARD; this.root.classList.remove('cs-peeked'); this.cardStep.page = 1; this.renderChapter(); this.steps.world.trial.go(Number(b.dataset.i)); }
        else if (act === 'person') { this.root.classList.remove('cs-peeked'); this.steps.book.cast.choose(b.dataset.id); }
    }
    /** From the first page, "next" is the rest of that chapter; everywhere else it is the next page. */
    next() {
        if (!this.$('.cs-start')) { this.step(1); return; }
        this.myself = this.d; this.goTo(0, this.chapters[0].questions[0].key);
    }

    onInput(e) {
        const t = e.target;
        if (t.dataset.cfield || t.dataset.lore != null) {
            clearTimeout(this._idle);
            // While a Chinese input method is choosing a word, nothing may be drawn again: that would throw the word away.
            const composing = e.type === 'input' && e.isComposing;
            if (t.dataset.lore === 'find' || t.dataset.lore === 'try') { if (!composing) this.cardStep.onInput(t); return; } // searching and trying change nothing to check
            if (t.tagName === 'TEXTAREA') fit(t);
            this.cardStep.onInput(t);
            if (composing) return;
            this._idle = setTimeout(() => this.cardStep.onIdle(), 900);
            return;
        }
        if (t.dataset.act === 'answer') {
            const key = t.closest('[data-key]').dataset.key;
            this.d.answers[key] = t.value;
            delete this.d.ai[key]; this.changed(key); t.closest('.cs-q').querySelectorAll('.cs-tag').forEach(x => x.remove()); this.markAi();
            fit(t);
            save(); this.renderProgress(); this.renderCard();
        } else if (t.dataset.act === 'name') { if (/\n/.test(t.value)) t.value = t.value.replace(/\s*\n\s*/g, ' '); if (e.isComposing && e.type === 'input') { this.d.name = t.value; return; } this.setName(t.value); if (!this.beside) this.renderCard('', this.small); this.cardStep.named?.(); }
    }

    onChange(e) {
        const t = e.target;
        if (t.dataset.act === 'goto') this.open(this.stops()[Number(t.value)]);
        else if (t.dataset.act === 'count') { this.s.inspireCount = Number(t.value); save(); }
        else if (t.dataset.act === 'picture') { this.setPicture(t.files?.[0]); t.value = ''; }
        else if (t.dataset.act === 'cn') { this.s.showCn = t.checked; save(); setLang(t.checked ? 'zh' : 'en'); }
    }
}


/** The card or the lorebook as text, the way someone would paste it somewhere. */
function writtenText(d, kind) {
    const lore = (kind === 'card' ? d.card.lore : d.world.lore).map(e => `### ${e.comment}${e.keys?.length ? ` (${e.keys.join(', ')})` : ''}\n${e.content}`).join('\n\n');
    if (kind === 'world') return `# ${d.name || t('untitled.world')}\n\n${lore}`;
    return [`# ${d.name || t('untitled.card')}`, ...FIELDS.filter(([k]) => d.card.fields[k]?.trim()).map(([k]) => `## ${t(`field.${k}`)}\n${d.card.fields[k].trim()}`), ...(lore ? [`## ${t('field.lore')}\n${lore}`] : [])].join('\n\n');
}

export function asText(d, kind = 'card') {
    const out = [`# ${d.name || t(kind === 'world' ? 'untitled.world' : 'untitled.card')}`];
    // A lorebook read out of a book has no answers: its text is the entries.
    if (kind === 'world' && d.world?.source === 'book') {
        for (const e of d.world.lore ?? []) out.push(`\n## ${e.comment}${e.keys?.length ? ` (${e.keys.join(', ')})` : ''}\n${e.content}`);
        return out.join('\n');
    }
    for (const c of chaptersOf(kind)) {
        const qs = c.questions.filter(q => d.answers[q.key]?.trim());
        if (!qs.length) continue;
        out.push(`\n## ${chName(c)}`);
        for (const q of qs) out.push(`**${qLabel(q)}${t('ch.colon').trim()}** ${d.answers[q.key].trim()}`);
    }
    return out.join('\n');
}

// ---------- entry points ----------

export async function openStoryBible() {
    const c = ctx();
    const view = new StoryBible();
    window.__cardsmith = view; // handy for debugging from the console
    await c.callGenericPopup(view.root, c.POPUP_TYPE.DISPLAY, '', { large: true, wide: true, allowVerticalScrolling: true, onClose: () => { view.offLang(); view.busy?.abort(); view.fillCtl?.abort(); view.cardStep.ctl?.abort(); } });
}

// Inside SillyTavern: add the menu item. On its own, standalone/host.js opens the panel instead.
if (!globalThis.SillyTavern?.getContext?.().standalone) jQuery(() => {
    settings();
    // A playtest that was interrupted (tab closed, crash) left a recovery log: put the user's things back first.
    const c = ctx();
    c.eventSource.on(c.eventTypes.APP_READY, async () => {
        if (!settings().recovery) return;
        const { restoreFromLog } = await import('./compat.js');
        if (await restoreFromLog()) toastr.info(t('restored'));
    });
    const item = $(`<div id="cardsmith_open" class="list-group-item flex-container flexGap5" title="${t('menu.title')}">
        <div class="fa-solid fa-feather extensionsMenuExtensionButton"></div><span>${t('menu.item')}</span></div>`);
    onLang(() => { item.attr('title', t('menu.title')); item.find('span').text(t('menu.item')); });
    item.on('click', openStoryBible);
    $('#extensionsMenu').append(item);
});
