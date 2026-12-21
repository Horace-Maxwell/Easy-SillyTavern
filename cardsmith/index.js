// Cardsmith: write a SillyTavern character card from a 10-chapter Story Bible, then playtest it,
// or build a world from a 10-chapter World Bible and save it as a lorebook.
// This file: the frame (what to make, the outline) and the bible (chapters, "Inspire me", filling blanks).
// card-view.js: writing, checking, saving and the health check of a card. world-view.js: the same for a world.
import { chaptersOf, questionsOf } from './chapters.js';
import { lateIn } from './checks.js';
import { suggestPrompt, fillPrompt, askJson, readItems, readAnswers } from './model.js';
import { CardStep } from './card-view.js';
import { WorldStep } from './world-view.js';
import { BookStep } from './book-view.js';
import { esc, spin, loading, pageHtml, draw, reveal, fit } from './ui.js';
import { t, setLang, onLang, errText, chName, chSub, chOut, qLabel, qHint } from './i18n.js';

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
const WIDE = 860;  // from here on the outline sits beside the page
const RAIL = 1080; // and from here on the ideas and checks do too
const filled = (d, q) => Boolean(d.answers[q.key]?.trim());
const KINDS = ['card', 'world', 'book'];
const SLOT = { card: 'draft', world: 'world', book: 'book' };

// ---------- the panel ----------

class StoryBible {
    constructor() {
        this.s = settings();
        this.d = this.s[SLOT[this.kind]];
        this.margin = { key: null, mode: null, items: [], loading: false, error: '' };
        this.busy = null; // AbortController of the running request
        this.undo = {};   // key -> previous text, after "Use this"
        this.root = document.createElement('div');
        this.root.className = 'cs-root';
        this.root.innerHTML = `
            <div class="cs-top">
                <div class="cs-kind" role="radiogroup">${KINDS.map(k => `<button role="radio" data-act="kind" data-k="${k}"></button>`).join('')}</div>
                <span class="cs-grow"></span>
                <label class="cs-toggle cs-lang" lang="zh"><input type="checkbox" data-act="cn" ${this.s.showCn ? 'checked' : ''}> 中文</label>
            </div>
            <div class="cs-side">
                <label class="cs-name"><span class="cs-name-label"></span>
                    <input class="text_pole" data-act="name" autocomplete="off" value="${esc(this.d.name)}">
                </label>
                <nav class="cs-progress"></nav>
                <details class="cs-more" open><summary></summary><div class="cs-more-in">
                    <button class="menu_button" data-act="fill-all"></button>
                    <button class="cs-link cs-quiet" data-act="copy"></button>
                    <button class="cs-link cs-quiet" data-act="new"></button>
                </div></details>
            </div>
            <div class="cs-work">
                <div class="cs-status" role="status"></div>
                <div class="cs-body">
                    <div class="cs-chapter"></div>
                    <aside class="cs-margin" aria-live="polite"></aside>
                </div>
            </div>`;
        // One margin element for the life of the panel. Without room beside the page it is moved under the
        // active question, inside the chapter, so it must survive the chapter being drawn again. The same goes for
        // "Fill every blank", which sits under the first question until there is something to build on.
        this.marginEl = this.root.querySelector('.cs-margin');
        this.fillEl = this.root.querySelector('[data-act="fill-all"]');
        this.steps = { card: new CardStep(this), world: new WorldStep(this), book: new BookStep(this) };
        this.root.addEventListener('click', e => this.onClick(e));
        this.root.addEventListener('input', e => this.onInput(e));
        this.root.addEventListener('compositionend', e => this.onInput(e));
        this.root.addEventListener('change', e => this.onChange(e));
        // The three kinds are one choice: arrow keys move through them, and Tab goes past.
        this.root.querySelector('.cs-kind').addEventListener('keydown', e => {
            const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!by) return;
            e.preventDefault(); e.stopPropagation();
            this.setKind(KINDS[(KINDS.indexOf(this.kind) + by + KINDS.length) % KINDS.length]); this.root.querySelector('.cs-kind [aria-checked="true"]').focus();
        });
        this.root.addEventListener('focusin', e => {
            const key = e.target.closest('[data-key]')?.dataset.key;
            if (key && key !== this.d.active) this.setActive(key);
        });
        // A book can be dropped on its page.
        const book = (e) => this.kind === 'book' && e.dataTransfer?.types?.includes('Files');
        this.root.addEventListener('dragover', e => { if (book(e)) { e.preventDefault(); this.root.querySelector('.cs-drop')?.classList.add('cs-over'); } });
        this.root.addEventListener('dragleave', e => { if (!e.relatedTarget?.closest?.('.cs-drop')) this.root.querySelector('.cs-drop')?.classList.remove('cs-over'); });
        this.root.addEventListener('drop', e => { if (book(e)) { e.preventDefault(); if (!this.steps.book.state) this.steps.book.pick(e.dataTransfer.files[0]); } });
        new ResizeObserver(() => requestAnimationFrame(() => this.layout())).observe(this.root);
        // 中文 switches every word on screen at once: redraw everything in the new language.
        this.offLang = onLang(() => {
            this.root.querySelector('[data-act="cn"]').checked = this.s.showCn;
            this.status(''); this.renderKind(); this.renderChapter();
        });
        this.layout();
        this.renderKind();
        this.renderChapter();
        requestAnimationFrame(() => this.showRow());
    }

    get kind() { return KINDS.includes(this.s.kind) ? this.s.kind : 'card'; }
    get chapters() { return chaptersOf(this.kind); }
    get w() { return this.kind === 'book' ? { name: t('book.name'), newBtn: t('book.new') } : words(this.kind); }
    /** The last step: CardStep or WorldStep. */
    get cardStep() { return this.steps[this.kind]; }

    renderKind() {
        const $ = (s) => this.root.querySelector(s);
        const label = (el, text, title) => { el.textContent = text; if (title) el.title = title; };
        $('.cs-kind').setAttribute('aria-label', t('kind.aria'));
        this.root.querySelectorAll('[data-act="kind"]').forEach(b => { b.setAttribute('aria-checked', b.dataset.k === this.kind); b.tabIndex = b.dataset.k === this.kind ? 0 : -1; label(b, t(`kind.${b.dataset.k}`), t(`kind.${b.dataset.k}.title`)); });
        $('.cs-name-label').textContent = this.w.name;
        $('[data-act="name"]').value = this.d.name ?? '';
        $('[data-act="name"]').placeholder = t('name.ph');
        label($('.cs-more summary'), '⋯', t('side.more')); $('.cs-more summary').setAttribute('aria-label', t('side.more'));
        label(this.fillEl, t('fillAll'), t('fillAll.title'));
        label($('[data-act="copy"]'), t('copy'), t('copy.title'));
        label($('[data-act="new"]'), this.w.newBtn, t('new.title', { bible: this.w.bible }));
        $('.cs-toggle').title = t('cn.title');
        this.root.classList.toggle('cs-bookmode', this.kind === 'book');
        this.root.classList.toggle('cs-bookworld', this.bookWorld);
    }

    /** A lorebook read out of a book: there are no questions to answer. */
    get bookWorld() { return this.kind === 'world' && this.d.world?.source === 'book'; }
    /** On the steps after the questions, or in a kind that has no questions. */
    get last() { return this.kind === 'book' || this.bookWorld || this.d.chapter === CARD; }

    /** Switch between making a character card and making a world. Each keeps its own draft. */
    setKind(kind) {
        if (kind === this.kind) return;
        if (this.filling || this.busy || this.cardStep.working) { this.status(t('wait'), true); return; }
        const other = this.d; const used = (d) => Object.values(d?.answers ?? {}).some(v => v?.trim()) || Boolean(d?.name?.trim());
        this.s.kind = kind; this.d = this.s[SLOT[kind]];
        this.margin = { key: null, mode: null, items: [], loading: false, error: '' }; this.undo = {};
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
        if (old?.lore?.length && !window.confirm(t('book.replaceWorld', { name: w.name || t('unnamed.world') }))) return;
        this.s.world = { ...structuredClone(DEFAULTS.world), name, chapter: CARD, world: { lore: structuredClone(lore), saved: null, edited: false, source: 'book', book: title, bookId: id, bookRev: rev } };
        open();
    }

    /** Would a card from the book take the place of one the user has begun? Asked before anything is spent on it. */
    mayReplaceCard() {
        const d = this.s.draft;
        return !Object.values(d.answers).some(v => v?.trim()) || window.confirm(t('cast.replace', { name: d.name || t('unnamed.card') }));
    }

    /** "From a book" has read a person out: their Story Bible becomes the card draft. */
    openBookCard({ name, answers, ai, src, book, note }) {
        this.s.draft = { ...structuredClone(DEFAULTS.draft), name, answers, ai, src, book };
        this.s.kind = 'book'; this.setKind('card'); this.status(note);
    }

    layout() {
        const w = this.root.clientWidth; if (!w && this.wide !== undefined) return;
        const wide = w >= WIDE; const railed = w >= RAIL;
        if (wide === this.wide && railed === this.railed) return;
        const first = this.wide === undefined;
        this.wide = wide; this.railed = railed;
        this.root.classList.toggle('cs-wide', wide);
        this.root.classList.toggle('cs-narrow', !wide);
        this.root.classList.toggle('cs-railed', railed);
        this.root.querySelector('.cs-more').open = wide; // a menu on narrow screens, always open beside the page
        if (first) return;
        if (this.last) this.cardStep.render(); else { this.renderProgress(); this.placeMargin(); }
    }

    // ----- the outline: every chapter, then every step after them -----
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
        if (stop.n) { if (this.kind !== 'book') this.d.chapter = CARD; this.cardStep.page = stop.n; this.cardStep.notice = ''; } else this.d.chapter = stop.i;
        save(); this.renderChapter(); this.moved();
    }
    step(by) { const all = this.stops(); this.open(all[all.findIndex(x => x.on) + by]); }

    /** Another page is open: start at its top, with the keyboard in it. */
    moved() {
        const h = this.root.querySelector('.cs-chapter h3');
        if (!this.wide) this.root.querySelector('.cs-progress').scrollIntoView({ block: 'start' });
        this.showRow();
        if (!this.root.querySelector('.cs-side').contains(document.activeElement)) h?.focus({ preventScroll: true });
    }

    /** Keep the open page's row in sight where the outline is longer than the window. */
    showRow() {
        const nav = this.root.querySelector('.cs-progress'); const on = nav.querySelector('.cs-on'); if (!this.wide || !on) return;
        const a = nav.getBoundingClientRect(); const b = on.getBoundingClientRect();
        if (b.bottom > a.bottom) nav.scrollTop += b.bottom - a.bottom + 8; else if (b.top < a.top) nav.scrollTop += b.top - a.top - 8;
    }

    renderProgress() {
        const el = this.root.querySelector('.cs-progress'); const all = this.stops(); const w = this.w;
        const asked = all.filter(x => x.i !== undefined); const pages = all.filter(x => x.n);
        const total = asked.reduce((a, x) => a + x.core, 0); const done = asked.reduce((a, x) => a + x.done, 0);
        // Once there is something to build on, "Fill every blank" is worth a look; after that it steps back.
        const started = pages.some(p => p.state === 'done' || p.state === 'warn');
        this.fillEl.classList.toggle('cs-call', done >= 1 && done < total && !started);
        this.fillEl.hidden = Boolean(asked.length) && this.chapters.every(c => c.questions.every(q => filled(this.d, q)));
        const online = ctx().onlineStatus !== 'no_connection';
        this.root.querySelector('.cs-start [data-act="fill-all"]')?.classList.toggle('cs-primary', online);
        const meter = asked.length ? `<div class="cs-meter"><span>${t('prog.count', { done, total })}</span><span class="cs-bar" aria-hidden="true"><i style="width:${Math.round(100 * done / total)}%"></i></span></div>` : '';
        const mark = (x) => (x.i !== undefined && x.i === this.fillAt ? spin
            : x.state === 'done' ? `<span class="cs-ok" aria-hidden="true">✓</span><span class="cs-sr">${t('sr.done')}</span>`
            : x.state === 'warn' ? `<span class="cs-warnmark">${x.badge || '!'}</span><span class="cs-sr">${t('sr.look')}</span>`
            : x.done ? `${x.done}/${x.core}` : '');
        if (this.wide) {
            const f = document.activeElement; const back = el.contains(f) ? (f.dataset.n ? `[data-n="${f.dataset.n}"]` : `[data-i="${f.dataset.i}"]`) : '';
            const row = (x, cls, attrs, n = '') => `<li><button class="cs-tab ${cls} ${x.on ? 'cs-on' : ''}" ${attrs} ${x.on ? 'aria-current="step"' : ''} ${x.state === 'off' ? 'disabled' : ''}>${n}<span class="cs-tab-name">${esc(x.name)}</span><span class="cs-tab-end">${mark(x)}</span></button></li>`;
            const showPages = this.last || started; // before the first brief, one row stands for all of them
            el.innerHTML = `${meter}<ol class="cs-tabs">
                ${asked.map(x => row(x, x.done ? '' : 'cs-empty', `data-act="chapter" data-i="${x.i}" title="${esc(t('tab.title', x))}"`, `<span class="cs-tab-n">${x.i + 1}</span>`)).join('')}
                ${asked.length ? `<li class="cs-tab-last"><button class="cs-tab cs-card-tab" data-act="chapter" data-i="${CARD}" title="${esc(w.make)}"><span class="cs-tab-name">${w.write}</span></button></li>` : ''}
                ${showPages ? pages.map(x => row(x, asked.length ? 'cs-sub' : '', `data-cact="goto" data-n="${x.n}"`)).join('') : ''}</ol>`;
            if (back) el.querySelector(`.cs-tab${back}`)?.focus({ preventScroll: true });
        } else {
            const at = all.findIndex(x => x.on); const x = all[at] ?? all[0];
            const open = (to) => all[to] && all[to].state !== 'off';
            el.innerHTML = `<div class="cs-where">
                    <button class="menu_button cs-icon" data-act="prev" ${open(at - 1) ? '' : 'disabled'} aria-label="${t('nav.prev')}">&lsaquo;</button>
                    <select class="text_pole" id="cs-goto" data-act="goto" aria-label="${t('nav.go')}">${all.map((s, i) => `<option value="${i}" ${s.on ? 'selected' : ''} ${s.state === 'off' ? 'disabled' : ''}>${s.i !== undefined ? `${s.i + 1}. ` : ''}${esc(s.name)}${s.state === 'done' ? ' ✓' : s.done ? ` ${s.done}/${s.core}` : ''}</option>`).join('')}</select>
                    <button class="menu_button cs-icon" data-act="next" ${open(at + 1) ? '' : 'disabled'} aria-label="${t('nav.next')}">&rsaquo;</button>
                </div>${x.i !== undefined ? meter : ''}`;
        }
    }

    // ----- chapter -----
    renderChapter() {
        const d = this.d; const box = this.root.querySelector('.cs-chapter');
        this.root.classList.toggle('cs-cardmode', this.last);
        this.marginEl.remove(); this.root.querySelector('.cs-more-in').prepend(this.fillEl); this.fillEl.classList.remove('cs-primary');
        if (this.last) { this.cardStep.render(box); return; }
        const CHAPTERS = this.chapters; const w = this.w;
        const c = CHAPTERS[d.chapter];
        if (!c.questions.some(q => q.key === d.active)) d.active = c.questions[0].key;
        const core = c.questions.filter(q => !q.advanced); const adv = c.questions.filter(q => q.advanced);
        const advOpen = adv.some(q => filled(d, q) || q.key === d.active);
        const list = (qs) => qs.map(q => this.questionHtml(q)).join('');
        // Nothing written yet: one question and one button, not a form.
        const start = d.chapter === 0 && !Object.values(d.answers).some(v => v?.trim());
        const next = `<button class="menu_button ${start ? '' : 'cs-primary'}" data-act="next">${esc(t('ch.nextTo', { name: d.chapter === 9 ? w.write : chName(CHAPTERS[d.chapter + 1]) }))}</button>`;
        draw(box, pageHtml(start ? {
            title: t('start.title'), intro: t(`start.${this.kind}`),
            body: `${ctx().onlineStatus === 'no_connection' ? `<p class="cs-callout cs-nomodel">${t('start.noModel')} ${t(ctx().standalone ? 'start.noModel.alone' : 'start.noModel.st')}</p>` : ''}
                <div class="cs-start">${this.questionHtml(core[0])}<div class="cs-start-act"><span class="cs-dim">${t('start.fill')}</span></div></div>
                <details class="cs-adv"><summary>${t('start.self')}</summary>${list([...core.slice(1), ...adv])}</details>`,
            right: next,
        } : {
            title: `${d.chapter + 1}. ${esc(chName(c))}`,
            intro: `${esc(chSub(c))}${t('ch.subEnd')} <span class="cs-dim">${esc(t('ch.goes', { thing: w.thing, out: chOut(c) }))}</span>`,
            body: `${list(core)}${adv.length ? `<details class="cs-adv" ${advOpen ? 'open' : ''}><summary>${t('ch.more', { n: adv.length })} <span class="cs-dim">${t('ch.more.help')}</span></summary>${list(adv)}</details>` : ''}`,
            left: `<button class="menu_button" data-act="fill" title="${t('ch.fill.title')}" ${this.filling ? 'disabled' : ''}>${t('ch.fill')}</button>`,
            right: `${d.chapter ? `<button class="menu_button cs-quiet" data-act="prev">${t('ch.back')}</button>` : ''}${next}`,
        }, this.railed), `${this.kind}-${d.chapter}-${start}`);
        if (start) box.querySelector('.cs-start-act').prepend(this.fillEl);
        this.markActive();
        this.renderProgress();
        if (this.margin.key !== d.active) this.margin = { key: d.active, mode: null, items: [], loading: false, error: '' };
        this.renderMargin();
        this.placeMargin();
    }

    questionHtml(q) {
        const v = this.d.answers[q.key] ?? '';
        return `<section class="cs-q" data-key="${q.key}">
            <div class="cs-q-head"><label for="cs-${q.key}">${esc(qLabel(q))}</label>
                ${this.undo[q.key] !== undefined ? `<button class="cs-link" data-act="undo">${t('undo')}</button>` : ''}
                ${this.d.ai[q.key] ? `<span class="cs-tag" title="${t('q.aiTag.title')}">${t('q.aiTag')}</span>` : ''}
                ${this.d.src?.[q.key]?.length && !this.d.ai[q.key] && !this.d.own?.[q.key] ? `<span class="cs-tag cs-from">${t('src.tag')}</span>` : ''}
            </div>
            <p class="cs-hint" id="cs-h-${q.key}">${esc(qHint(q))}</p>
            <textarea id="cs-${q.key}" class="text_pole" aria-describedby="cs-h-${q.key}" data-act="answer">${esc(v)}</textarea>
            ${this.sourceHtml(q.key)}
        </section>`;
    }

    /** What the book says that an answer rests on, for a card made from a person of a book. */
    sourceHtml(key) {
        const src = this.d.src?.[key]; if (!src?.length) return '';
        return `<details class="cs-src"><summary>${t('src.head', { n: src.length })}</summary><ul class="cs-ev-list">${src.map(f => `<li><span class="cs-dim">${esc(f.ch)}</span> ${esc(f.text)}${f.quote ? `<blockquote>${esc(f.quote)}</blockquote>` : ''}</li>`).join('')}</ul></details>`;
    }

    refreshQuestion(key) {
        const old = this.root.querySelector(`.cs-q[data-key="${CSS.escape(key)}"]`);
        if (!old) return;
        const tmp = document.createElement('div');
        tmp.innerHTML = this.questionHtml(this.questionOf(key)); const n = tmp.firstElementChild;
        old.replaceWith(n); fit(n);
        this.markActive();
        this.placeMargin();
    }

    markActive() {
        this.root.querySelectorAll('.cs-q').forEach(el => el.classList.toggle('cs-active', el.dataset.key === this.d.active));
    }

    questionOf(key) { return questionsOf(this.kind).find(q => q.key === key); }

    setActive(key) {
        this.d.active = key; save();
        this.markActive();
        if (this.margin.key !== key && !this.margin.loading) this.margin = { key, mode: null, items: [], loading: false, error: '' };
        this.renderMargin();
        this.placeMargin();
    }

    // ----- margin: notes and "Inspire me" -----
    placeMargin() {
        const m = this.marginEl; if (this.last) return;
        if (this.railed) {
            const body = this.root.querySelector('.cs-body');
            if (m.parentElement !== body) body.appendChild(m);
        } else {
            const q = this.root.querySelector('.cs-q.cs-active');
            if (q && q.nextElementSibling !== m) q.after(m);
        }
    }

    renderMargin() {
        const m = this.margin; const key = this.d.active; const q = this.questionOf(key);
        const showing = m.key === key;
        const hasText = Boolean(this.d.answers[key]?.trim());
        const el = this.marginEl;
        el.innerHTML = `
            <h4>${t('m.head')} <span class="cs-dim">${esc(t('m.for', { label: qLabel(q) }))}</span></h4>
            <div class="cs-m-btns">
                <span class="cs-inspire">
                    <button class="menu_button" data-act="inspire" ${m.loading ? 'disabled' : ''}
                        title="${t(hasText ? 'm.inspire.has' : 'm.inspire.empty')}">${t('m.inspire')}</button>
                    <select class="text_pole" data-act="count" aria-label="${t('m.count')}">${COUNTS.map(n => `<option value="${n}" ${n === this.s.inspireCount ? 'selected' : ''}>${t('m.ideas', { n })}</option>`).join('')}</select>
                </span>
                <button class="menu_button cs-quiet" data-act="notes" ${m.loading ? 'disabled' : ''} title="${t('m.notes.title')}">${t('m.notes')}</button>
            </div>
            ${showing && (m.loading || m.items.length) ? '' : `<p class="cs-dim">${t(hasText ? 'm.help.has' : 'm.help.empty')}</p>`}
            ${showing && m.loading ? loading(m.mode === 'inspire' ? t('m.askIdeas', { n: this.s.inspireCount }) : t('m.askNotes'), 'data-act="stop"') : ''}
            ${showing && m.error ? `<div class="cs-error">${esc(m.error === 'Stopped.' ? t('stopped') : friendly(m.error))} <button class="cs-link" data-act="${m.mode || 'notes'}">${t('retry')}</button></div>` : ''}
            ${showing && m.items.length ? `<ol class="cs-items">${m.items.map((it, i) => `
                <li class="cs-item">
                    <b>${esc(it.label)}</b>
                    <p>${esc(it.text)}</p>
                    <div class="cs-item-btns">
                        <button class="cs-link" data-act="use" data-i="${i}" title="${t('m.use.title')}">${t('m.use')}</button>
                        ${hasText ? `<button class="cs-link" data-act="add" data-i="${i}" title="${t('m.add.title')}">${t('m.add')}</button>` : ''}
                    </div>
                </li>`).join('')}</ol>` : ''}`;
    }

    async suggest(mode) {
        const key = this.d.active;
        const count = mode === 'inspire' ? this.s.inspireCount : 3;
        this.busy?.abort();
        this.busy = new AbortController();
        const signal = this.busy.signal;
        this.margin = { key, mode, items: [], loading: true, error: '' };
        this.renderMargin();
        try {
            const p = suggestPrompt({ mode, key, count, answers: this.d.answers, name: this.d.name, book: this.d.book });
            const got = await askJson(ctx(), p, raw => readItems(raw, count), signal);
            const items = got.filter(it => !lateIn(`${it.label} ${it.text}`, this.d.book?.late)); // nobody the book brings in later
            if (!items.length) throw new Error(t('cast.leaked', { n: got.length }));
            if (this.margin.key === key) this.margin = { key, mode, items, loading: false, error: '' };
        } catch (e) {
            if (this.margin.key === key) this.margin = { key, mode, items: [], loading: false, error: signal.aborted ? 'Stopped.' : String(e?.message || e) };
        } finally { if (this.busy?.signal === signal) this.busy = null; }
        if (this.d.active === key) this.renderMargin();
    }

    applyItem(i, how) {
        const key = this.d.active; const it = this.margin.items[i];
        if (!it || this.margin.key !== key) return;
        const old = this.d.answers[key] ?? '';
        this.undo = { [key]: { text: old, ai: this.d.ai[key], src: this.d.src?.[key], own: this.d.own?.[key] } };
        this.d.answers[key] = how === 'add' && old.trim() ? `${old.trim()} ${it.text}` : it.text;
        delete this.d.ai[key];
        if (how !== 'add') delete this.d.src?.[key]; // another answer: what the book says is not behind it
        this.changed(key);
        save();
        this.refreshQuestion(key);
        this.renderProgress();
        this.renderMargin();
    }

    /** This answer is no longer as it came from the book. */
    changed(key) { if (this.d.src?.[key]) (this.d.own ??= {})[key] = true; }

    // ----- filling blanks -----
    async fillChapter(chapter, signal) {
        const p = fillPrompt({ chapter, answers: this.d.answers, name: this.d.name, kind: this.kind, book: this.d.book });
        if (!p.keys.length) return 0;
        const got = await askJson(ctx(), p, raw => readAnswers(raw, p.keys), signal);
        let n = 0;
        for (const [k, v] of Object.entries(got)) {
            if (this.d.answers[k]?.trim()) continue; // the writer typed something meanwhile
            if (lateIn(v, this.d.book?.late)) { this.tooSoon++; continue; } // it names somebody the book brings in later
            this.d.answers[k] = v; this.d.ai[k] = true; delete this.d.src?.[k]; n++;
        }
        save();
        return n;
    }

    async runFill(all) {
        if (this.filling) return;
        this.fillCtl = new AbortController(); const signal = this.fillCtl.signal;
        this.filling = true; this.tooSoon = 0; this.setButtons(true);
        const CHAPTERS = this.chapters;
        const chapters = all ? CHAPTERS.map((_, i) => i) : [this.d.chapter];
        let n = 0;
        try {
            for (const i of chapters) {
                if (signal.aborted) break;
                this.fillAt = i; this.renderProgress(); // its row in the outline shows the spinner, and a check mark when it is done
                this.status(`${spin} ${esc(all ? t('fill.all', { i: i + 1, name: chName(CHAPTERS[i]) }) : t('fill.one'))} <button class="cs-link" data-act="stop-fill">${t('stop')}</button>`);
                n += await this.fillChapter(i, signal);
                if (i === this.d.chapter) this.renderChapter(); else this.renderProgress();
            }
            this.status(esc([signal.aborted ? t('fill.stopped', { n }) : n ? t('fill.done', { n }) : this.tooSoon ? '' : t('fill.nothing'), this.tooSoon ? t('cast.leaked', { n: this.tooSoon }) : ''].filter(Boolean).join(' ')));
        } catch (e) {
            this.status(esc(signal.aborted ? t('fill.stopped', { n }) : t('fill.failed', { e: friendly(e) })), true);
        } finally {
            this.filling = false; this.fillAt = null; this.setButtons(false);
            this.renderChapter();
        }
    }

    setButtons(disabled) {
        this.root.querySelectorAll('[data-act="fill"],[data-act="fill-all"]').forEach(b => { b.disabled = disabled; });
    }

    status(html, isError = false) {
        const el = this.root.querySelector('.cs-status');
        el.innerHTML = html ? `<span>${html}</span>${/data-act="stop-fill"/.test(html) ? '' : `<button class="cs-link cs-quiet" data-act="hide-status" aria-label="${t('close')}">✕</button>`}` : '';
        el.classList.toggle('cs-error', isError);
    }

    /** Start over with an empty bible. A card or lorebook already saved to SillyTavern stays there. */
    newCard() {
        if (this.filling || this.busy || this.cardStep.working) { this.status(t('wait'), true); return; }
        if (this.kind === 'book') { this.steps.book.forget(); return; }
        const d = this.d; const started = Object.values(d.answers).some(v => v?.trim()) || (this.kind === 'world' && Boolean(d.world?.lore?.length));
        if (started && this.kind === 'world') {
            const saved = d.world?.saved;
            const msg = saved ? t('new.world.saved', { book: saved.book, where: { t: ctx().standalone ? 'new.where.file' : 'new.where.st' } }) : t('new.world.unsaved');
            if (!window.confirm(msg)) return;
        } else if (started) {
            const saved = d.card?.saved;
            const msg = saved ? t('new.card.saved', { name: saved.name, where: { t: ctx().standalone ? 'new.where.file' : 'new.where.st' } }) : t('new.card.unsaved');
            if (!window.confirm(msg)) return;
        }
        const slot = this.kind === 'world' ? 'world' : 'draft';
        this.s[slot] = structuredClone(DEFAULTS[slot]); this.d = this.s[slot]; this.undo = {};
        this.margin = { key: null, mode: null, items: [], loading: false, error: '' };
        this.root.querySelector('[data-act="name"]').value = '';
        save(); this.status(''); this.renderKind(); this.renderChapter();
    }

    // ----- events -----
    /** Jump to a chapter and question, e.g. from the Card step's "Change them". */
    goTo(chapter, key) {
        this.d.chapter = chapter; this.d.active = key; save();
        this.renderChapter();
        const box = this.root.querySelector(`.cs-q[data-key="${CSS.escape(key)}"] textarea`); box?.focus({ preventScroll: true }); reveal(box?.closest('.cs-q'), 'center');
    }

    onClick(e) {
        if (!this.wide && !e.target.closest('.cs-more summary')) this.root.querySelector('.cs-more').open = false;
        const cb = e.target.closest('[data-cact]');
        if (cb?.dataset.cact === 'goto') { this.open(this.stops().find(x => x.n === Number(cb.dataset.n))); return; }
        if (cb) { if (!cb.disabled) this.cardStep.onClick(cb); return; }
        const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
        const act = b.dataset.act; const d = this.d;
        if (act === 'chapter') { d.chapter = Number(b.dataset.i); if (d.chapter === CARD) this.cardStep.page = null; save(); this.renderChapter(); this.moved(); }
        else if (act === 'prev') this.step(-1);
        else if (act === 'next') this.step(1);
        else if (act === 'hide-status') this.status('');
        else if (act === 'notes' || act === 'inspire') this.suggest(act);
        else if (act === 'use' || act === 'add') this.applyItem(Number(b.dataset.i), act);
        else if (act === 'stop') this.busy?.abort();
        else if (act === 'stop-fill') this.fillCtl?.abort();
        else if (act === 'undo') {
            const key = b.closest('[data-key]').dataset.key;
            if (this.undo[key] !== undefined) {
                const was = this.undo[key]; delete this.undo[key]; d.answers[key] = was.text;
                for (const f of ['ai', 'src', 'own']) { if (was[f] !== undefined) (d[f] ??= {})[key] = was[f]; else delete d[f]?.[key]; }
                save(); this.refreshQuestion(key); this.renderProgress();
            }
        }
        else if (act === 'fill') this.runFill(false);
        else if (act === 'fill-all') this.runFill(true);
        else if (act === 'new') this.newCard();
        else if (act === 'kind') this.setKind(b.dataset.k);
        else if (act === 'copy') navigator.clipboard.writeText(asText(d, this.kind)).then(() => this.status(esc(t('copied', { bible: this.w.bible }))), () => this.status(t('noClipboard'), true));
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
            delete this.d.ai[key]; this.changed(key); t.closest('.cs-q').querySelector('.cs-tag')?.remove();
            fit(t);
            save(); this.renderProgress();
        } else if (t.dataset.act === 'name') { this.d.name = t.value; save(); }
    }

    onChange(e) {
        const t = e.target;
        if (t.dataset.act === 'goto') this.open(this.stops()[Number(t.value)]);
        else if (t.dataset.act === 'count') { this.s.inspireCount = Number(t.value); save(); }
        else if (t.dataset.act === 'cn') { this.s.showCn = t.checked; save(); setLang(t.checked ? 'zh' : 'en'); }
    }
}


function friendly(e) {
    const m = String(e?.message || e);
    if (/not reply with JSON|no usable|filled none/.test(m)) return t('err.small', { m: errText(m) });
    if (/status 4\d\d|401|403|API key/i.test(m)) return t(ctx().standalone ? 'err.refused.alone' : 'err.refused.st', { m: errText(m) });
    return errText(m);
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
