// Cardsmith: write a SillyTavern character card from a 10-chapter Story Bible, then playtest it,
// or build a world from a 10-chapter World Bible and save it as a lorebook.
// This file: the bible (chapters, margin notes, "Inspire me", filling blanks with the model).
// card-view.js: writing, checking, saving and the health check of a card. world-view.js: the same for a world.
import { chaptersOf, questionsOf } from './chapters.js';
import { suggestPrompt, fillPrompt, askJson, readItems, readAnswers } from './model.js';
import { CardStep } from './card-view.js';
import { WorldStep } from './world-view.js';
import { BookStep } from './book-view.js';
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
const words = (kind) => Object.fromEntries(['bible', 'name', 'last', 'write', 'make', 'thing', 'lastStep', 'skip', 'lastParts'].map(k => [k, t(`${kind}.${k}`)]).concat([['newBtn', t(`${kind}.new`)]]));

function settings() {
    const all = ctx().extensionSettings;
    all[ID] ??= structuredClone(DEFAULTS);
    for (const [k, v] of Object.entries(DEFAULTS)) all[ID][k] ??= structuredClone(v);
    for (const d of ['draft', 'world', 'book']) for (const [k, v] of Object.entries(DEFAULTS[d])) all[ID][d][k] ??= structuredClone(v);
    setLang(all[ID].showCn ? 'zh' : 'en'); // the whole UI is in one language: 中文 on means Chinese everywhere
    return all[ID];
}
const save = () => ctx().saveSettingsDebounced();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));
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
            <div class="cs-kind" role="radiogroup">
                <button class="menu_button" role="radio" data-act="kind" data-k="card"></button>
                <button class="menu_button" role="radio" data-act="kind" data-k="world"></button>
                <button class="menu_button" role="radio" data-act="kind" data-k="book"></button>
            </div>
            <div class="cs-head">
                <label class="cs-name"><span class="cs-name-label"></span>
                    <input class="text_pole" data-act="name" value="${esc(this.d.name)}">
                </label>
                <div class="cs-head-btns">
                    <button class="menu_button" data-act="fill-all"></button>
                    <button class="menu_button" data-act="copy"></button>
                    <button class="menu_button" data-act="new"></button>
                    <label class="cs-toggle" lang="zh"><input type="checkbox" data-act="cn" ${this.s.showCn ? 'checked' : ''}> 中文</label>
                </div>
            </div>
            <div class="cs-progress"></div>
            <div class="cs-status" role="status"></div>
            <div class="cs-body">
                <div class="cs-chapter"></div>
                <aside class="cs-margin" aria-live="polite"></aside>
            </div>`;
        this.root.classList.toggle('cs-nocn', !this.s.showCn);
        // One margin element for the life of the panel. On narrow screens it is moved under the
        // active question, inside the chapter, so it must survive the chapter being re-rendered.
        this.marginEl = this.root.querySelector('.cs-margin');
        this.steps = { card: new CardStep(this), world: new WorldStep(this), book: new BookStep(this) };
        this.root.addEventListener('click', e => this.onClick(e));
        this.root.addEventListener('input', e => this.onInput(e));
        this.root.addEventListener('compositionend', e => this.onInput(e));
        this.root.addEventListener('change', e => this.onChange(e));
        this.root.addEventListener('focusin', e => {
            const key = e.target.closest('[data-key]')?.dataset.key;
            if (key && key !== this.d.active) this.setActive(key);
        });
        new ResizeObserver(() => this.layout()).observe(this.root);
        // 中文 switches every word on screen at once: redraw everything in the new language.
        this.offLang = onLang(() => {
            this.root.querySelector('[data-act="cn"]').checked = this.s.showCn;
            this.status(''); this.renderKind(); this.renderChapter();
        });
        this.renderKind();
        this.renderChapter();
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
        this.root.querySelectorAll('[data-act="kind"]').forEach(b => { const on = b.dataset.k === this.kind; b.classList.toggle('cs-primary', on); b.setAttribute('aria-checked', on); label(b, t(`kind.${b.dataset.k}`), t(`kind.${b.dataset.k}.title`)); });
        $('.cs-name-label').textContent = this.w.name;
        $('[data-act="name"]').value = this.d.name ?? '';
        $('[data-act="name"]').placeholder = t('name.ph');
        label($('[data-act="fill-all"]'), t('fillAll'), t('fillAll.title'));
        label($('[data-act="copy"]'), t('copy'), t('copy.title'));
        label($('[data-act="new"]'), this.w.newBtn, t('new.title', { bible: this.w.bible }));
        $('.cs-toggle').title = t('cn.title');
        this.root.classList.toggle('cs-bookmode', this.kind === 'book');
        this.root.classList.toggle('cs-bookworld', this.kind === 'world' && this.d.world?.source === 'book');
    }

    /** Switch between making a character card and making a world. Each keeps its own draft. */
    setKind(kind) {
        if (kind === this.kind) return;
        if (this.filling || this.busy || this.cardStep.working) { this.status(t('wait'), true); return; }
        const other = this.d; const used = (d) => Object.values(d?.answers ?? {}).some(v => v?.trim()) || Boolean(d?.name?.trim());
        this.s.kind = kind; this.d = this.s[SLOT[kind]];
        this.margin = { key: null, mode: null, items: [], loading: false, error: '' }; this.undo = {};
        save(); this.renderKind(); this.renderChapter();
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

    get wide() { return this.root.clientWidth >= 900; } // 11 tabs need about 80px each

    layout() {
        const wide = this.wide;
        if (wide === this._wide) return;
        this._wide = wide;
        this.root.classList.toggle('cs-wide', wide);
        this.root.classList.toggle('cs-narrow', !wide);
        this.renderProgress();
        this.placeMargin();
    }

    // ----- progress -----
    renderProgress() {
        if (this.kind === 'book') { this.root.querySelector('.cs-progress').innerHTML = ''; return; }
        const d = this.d;
        const el = this.root.querySelector('.cs-progress');
        const CHAPTERS = this.chapters; const w = this.w;
        const stats = CHAPTERS.map(c => {
            const core = c.questions.filter(q => !q.advanced);
            return { core: core.length, done: core.filter(q => filled(d, q)).length, extra: c.questions.filter(q => q.advanced && filled(d, q)).length };
        });
        const totalCore = stats.reduce((a, x) => a + x.core, 0);
        const doneCore = stats.reduce((a, x) => a + x.done, 0);
        // Once there is something to build on, "Fill every blank" is the next thing to press.
        const started = this.kind === 'world' ? d.world?.lore?.length : d.card?.brief;
        this.root.querySelector('[data-act="fill-all"]')?.classList.toggle('cs-primary', doneCore >= 1 && doneCore < totalCore && !started);
        const last = this.kind === 'world'
            ? { pct: d.world?.saved ? 100 : d.world?.lore?.length ? 50 : 0, text: t(d.world?.saved ? 'prog.saved' : d.world?.lore?.length ? 'prog.written' : 'prog.last') }
            : { pct: d.card?.saved ? 100 : d.card?.fields?.description ? 66 : d.card?.brief ? 33 : 0, text: t(d.card?.saved ? 'prog.saved' : d.card?.fields?.description ? 'prog.written' : d.card?.brief ? 'prog.brief' : 'prog.last') };
        if (this.wide) {
            el.innerHTML = `<div class="cs-tabs" role="tablist">${CHAPTERS.map((c, i) => {
                const st = stats[i];
                const state = st.done === st.core ? 'done' : st.done ? 'part' : 'empty';
                return `<button role="tab" class="cs-tab cs-${state} ${i === d.chapter ? 'cs-on' : ''}" data-act="chapter" data-i="${i}" aria-selected="${i === d.chapter}"
                    title="${esc(t('tab.title', { name: chName(c), done: st.done, core: st.core }))}">
                    <span class="cs-tab-name">${i + 1}. ${esc(chName(c))}</span>
                    <span class="cs-bar"><i style="width:${Math.round(100 * st.done / st.core)}%"></i></span>
                    <span class="cs-tab-count">${st.done}/${st.core}</span>
                </button>`;
            }).join('')}<button role="tab" class="cs-tab cs-card-tab ${d.chapter === CARD ? 'cs-on' : ''}" data-act="chapter" data-i="${CARD}" aria-selected="${d.chapter === CARD}" title="${w.make}">
                    <span class="cs-tab-name">${w.last} &rarr;</span>
                    <span class="cs-bar"><i style="width:${last.pct}%"></i></span>
                    <span class="cs-tab-count">${last.text}</span>
                </button></div>
            <div class="cs-legend">${t('legend.wide', { done: doneCore, total: totalCore })}</div>`;
        } else {
            const c = CHAPTERS[d.chapter]; const st = stats[d.chapter] ?? null;
            el.innerHTML = `
                <div class="cs-where">
                    <button class="menu_button cs-icon" data-act="prev" ${d.chapter === 0 ? 'disabled' : ''} aria-label="${t('nav.prev')}">&lsaquo;</button>
                    <div class="cs-where-text">
                        <b>${st ? esc(t('nav.where', { n: d.chapter + 1, name: chName(c) })) : w.lastStep}</b>
                        <span>${st ? t('nav.answered', { done: st.done, core: st.core }) : w.lastParts}</span>
                    </div>
                    <button class="menu_button cs-icon" data-act="next" ${d.chapter === CARD ? 'disabled' : ''} aria-label="${t('nav.next')}">&rsaquo;</button>
                </div>
                ${doneCore && d.chapter !== CARD ? `<button class="cs-link cs-jump" data-act="chapter" data-i="${CARD}">${w.skip} &rarr;</button>` : ''}
                <div class="cs-segs" aria-hidden="true">${stats.map((x, i) => `<button tabindex="-1" class="cs-seg ${i === d.chapter ? 'cs-on' : ''}" data-act="chapter" data-i="${i}" title="${esc(chName(CHAPTERS[i]))}: ${x.done}/${x.core}"><i style="width:${Math.round(100 * x.done / x.core)}%"></i></button>`).join('')}</div>
                <div class="cs-legend">${t('legend.narrow', { done: doneCore, total: totalCore })}</div>`;
        }
    }

    // ----- chapter -----
    renderChapter() {
        const d = this.d;
        this.root.classList.toggle('cs-cardmode', this.kind === 'book' || d.chapter === CARD);
        if (this.kind === 'book' || d.chapter === CARD) {
            this.marginEl.remove();
            this.cardStep.render(this.root.querySelector('.cs-chapter'));
            this.renderProgress();
            return;
        }
        const CHAPTERS = this.chapters; const w = this.w;
        const c = CHAPTERS[d.chapter];
        if (!c.questions.some(q => q.key === d.active)) d.active = c.questions[0].key;
        const core = c.questions.filter(q => !q.advanced); const adv = c.questions.filter(q => q.advanced);
        const advOpen = adv.some(q => filled(d, q) || q.key === d.active);
        const fresh = !Object.values(d.answers).some(v => v?.trim());
        this.root.querySelector('.cs-chapter').innerHTML = `
            ${fresh ? `<div class="cs-callout cs-start">
                ${t('start.html', { q: esc(qLabel(c.questions[0])) })}
                ${this.kind === 'world' ? `<br>${t('start.world')}` : ''}
                ${ctx().onlineStatus === 'no_connection' ? `<br><span class="cs-error">${t('start.noModel')} ${t(ctx().standalone ? 'start.noModel.alone' : 'start.noModel.st')}</span>` : ''}
            </div>` : ''}
            <header class="cs-ch-head">
                <h3>${d.chapter + 1}. ${esc(chName(c))}</h3>
                <p>${esc(chSub(c))}${t('ch.subEnd')} <span class="cs-dim">${esc(t('ch.goes', { thing: w.thing, out: chOut(c) }))}</span></p>
            </header>
            ${core.map(q => this.questionHtml(q)).join('')}
            ${adv.length ? `<details class="cs-adv" ${advOpen ? 'open' : ''}><summary>${t('ch.more', { n: adv.length })} <span class="cs-dim">${t('ch.more.help')}</span></summary>${adv.map(q => this.questionHtml(q)).join('')}</details>` : ''}
            <footer class="cs-ch-foot">
                <button class="menu_button" data-act="fill" title="${t('ch.fill.title')}">${t('ch.fill')}</button>
                <span class="cs-grow"></span>
                <button class="menu_button" data-act="prev" ${d.chapter === 0 ? 'disabled' : ''}>${t('ch.back')}</button>
                <button class="menu_button cs-primary" data-act="next">${esc(t('ch.nextTo', { name: d.chapter === 9 ? w.write : chName(CHAPTERS[d.chapter + 1]) }))}</button>
            </footer>`;
        this.markActive();
        this.renderProgress();
        if (this.margin.key !== d.active) this.margin = { key: d.active, mode: null, items: [], loading: false, error: '' };
        this.renderMargin();
        this.placeMargin();
    }

    questionHtml(q) {
        const v = this.d.answers[q.key] ?? '';
        return `<section class="cs-q" data-key="${q.key}">
            <label for="cs-${q.key}"><b>${esc(qLabel(q))}</b>
                ${this.d.ai[q.key] ? `<span class="cs-tag" title="${t('q.aiTag.title')}">${t('q.aiTag')}</span>` : ''}
                ${this.d.src?.[q.key]?.length && !this.d.ai[q.key] ? `<span class="cs-tag cs-from">${t('src.tag')}</span>` : ''}
                ${this.undo[q.key] !== undefined ? `<button class="cs-link" data-act="undo">${t('undo')}</button>` : ''}
            </label>
            <span class="cs-hint" id="cs-h-${q.key}">${esc(qHint(q))}</span>
            <textarea id="cs-${q.key}" class="text_pole" rows="3" aria-describedby="cs-h-${q.key}" data-act="answer">${esc(v)}</textarea>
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
        tmp.innerHTML = this.questionHtml(this.questionOf(key));
        old.replaceWith(tmp.firstElementChild);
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
        const m = this.marginEl;
        if (this.wide) {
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
            <div class="cs-m-head"><b>${t('m.head')}</b> <span class="cs-dim">${esc(t('m.for', { label: qLabel(q) }))}</span></div>
            <div class="cs-m-btns">
                <button class="menu_button" data-act="notes" ${m.loading ? 'disabled' : ''} title="${t('m.notes.title')}">${t('m.notes')}</button>
                <span class="cs-inspire">
                    <button class="menu_button cs-primary" data-act="inspire" ${m.loading ? 'disabled' : ''}
                        title="${t(hasText ? 'm.inspire.has' : 'm.inspire.empty')}">${t('m.inspire')}</button>
                    <select class="text_pole" data-act="count" aria-label="${t('m.count')}">${COUNTS.map(n => `<option value="${n}" ${n === this.s.inspireCount ? 'selected' : ''}>${t('m.ideas', { n })}</option>`).join('')}</select>
                </span>
            </div>
            <p class="cs-dim cs-m-help">${t(hasText ? 'm.help.has' : 'm.help.empty')}</p>
            ${showing && m.loading ? `<div class="cs-loading"><i class="fa-solid fa-spinner fa-spin"></i> ${m.mode === 'inspire' ? t('m.askIdeas', { n: this.s.inspireCount }) : t('m.askNotes')} <button class="cs-link" data-act="stop">${t('stop')}</button></div>` : ''}
            ${showing && m.error ? `<div class="cs-error">${esc(m.error === 'Stopped.' ? t('stopped') : friendly(m.error))} <button class="cs-link" data-act="${m.mode || 'notes'}">${t('retry')}</button></div>` : ''}
            ${showing && m.items.length ? `<ol class="cs-items">${m.items.map((it, i) => `
                <li class="cs-item">
                    <b>${esc(it.label)}</b>
                    <p>${esc(it.text)}</p>
                    <div class="cs-item-btns">
                        <button class="menu_button" data-act="use" data-i="${i}" title="${t('m.use.title')}">${t('m.use')}</button>
                        <button class="menu_button" data-act="add" data-i="${i}" title="${t('m.add.title')}">${t('m.add')}</button>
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
            const items = await askJson(ctx(), p, raw => readItems(raw, count), signal);
            if (this.margin.key === key) this.margin = { key, mode, items, loading: false, error: '' };
        } catch (e) {
            if (this.margin.key === key) this.margin = { key, mode, items: [], loading: false, error: signal.aborted ? 'Stopped.' : String(e?.message || e) };
        }
        if (this.d.active === key) this.renderMargin();
    }

    applyItem(i, how) {
        const key = this.d.active; const it = this.margin.items[i];
        if (!it || this.margin.key !== key) return;
        const old = this.d.answers[key] ?? '';
        this.undo = { [key]: old };
        this.d.answers[key] = how === 'add' && old.trim() ? `${old.trim()} ${it.text}` : it.text;
        delete this.d.ai[key];
        save();
        this.refreshQuestion(key);
        this.renderProgress();
        this.renderMargin();
    }

    // ----- filling blanks -----
    async fillChapter(chapter, signal) {
        const p = fillPrompt({ chapter, answers: this.d.answers, name: this.d.name, kind: this.kind, book: this.d.book });
        if (!p.keys.length) return 0;
        const got = await askJson(ctx(), p, raw => readAnswers(raw, p.keys), signal);
        for (const [k, v] of Object.entries(got)) {
            if (this.d.answers[k]?.trim()) continue; // the writer typed something meanwhile
            this.d.answers[k] = v; this.d.ai[k] = true;
        }
        save();
        return Object.keys(got).length;
    }

    async runFill(all) {
        if (this.filling) return;
        this.fillCtl = new AbortController(); const signal = this.fillCtl.signal;
        this.filling = true; this.setButtons(true);
        const CHAPTERS = this.chapters;
        const chapters = all ? CHAPTERS.map((_, i) => i) : [this.d.chapter];
        let n = 0;
        try {
            for (const i of chapters) {
                if (signal.aborted) break;
                this.status(`<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> ${esc(all ? t('fill.all', { i: i + 1, name: chName(CHAPTERS[i]) }) : t('fill.one'))} <button class="cs-link" data-act="stop-fill">${t('stop')}</button>`);
                n += await this.fillChapter(i, signal);
                if (i === this.d.chapter) this.renderChapter(); else this.renderProgress();
            }
            this.status(esc(signal.aborted ? t('fill.stopped', { n }) : n ? t('fill.done', { n }) : t('fill.nothing')));
        } catch (e) {
            this.status(esc(signal.aborted ? t('fill.stopped', { n }) : t('fill.failed', { e: friendly(e) })), true);
        } finally {
            this.filling = false; this.setButtons(false);
            this.renderChapter();
        }
    }

    setButtons(disabled) {
        this.root.querySelectorAll('[data-act="fill"],[data-act="fill-all"]').forEach(b => { b.disabled = disabled; });
    }

    status(html, isError = false) {
        const el = this.root.querySelector('.cs-status');
        el.innerHTML = html; el.classList.toggle('cs-error', isError);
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
        this.root.querySelector(`.cs-q[data-key="${CSS.escape(key)}"] textarea`)?.focus();
    }

    onClick(e) {
        const cb = e.target.closest('[data-cact]');
        if (cb) { if (!cb.disabled) this.cardStep.onClick(cb); return; }
        const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
        const act = b.dataset.act; const d = this.d;
        if (act === 'chapter') { d.chapter = Number(b.dataset.i); save(); this.renderChapter(); }
        else if (act === 'prev' && d.chapter > 0) { d.chapter--; save(); this.renderChapter(); }
        else if (act === 'next' && d.chapter < CARD) { d.chapter++; save(); this.renderChapter(); this.root.querySelector('.cs-chapter').scrollIntoView({ block: 'start' }); }
        else if (act === 'notes' || act === 'inspire') this.suggest(act);
        else if (act === 'use' || act === 'add') this.applyItem(Number(b.dataset.i), act);
        else if (act === 'stop') this.busy?.abort();
        else if (act === 'stop-fill') this.fillCtl?.abort();
        else if (act === 'undo') {
            const key = b.closest('[data-key]').dataset.key;
            if (this.undo[key] !== undefined) { d.answers[key] = this.undo[key]; delete this.undo[key]; save(); this.refreshQuestion(key); this.renderProgress(); }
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
            this.cardStep.onInput(t);
            if (composing) return;
            this._idle = setTimeout(() => this.cardStep.onIdle(), 900);
            return;
        }
        if (t.dataset.act === 'answer') {
            const key = t.closest('[data-key]').dataset.key;
            this.d.answers[key] = t.value;
            if (this.d.ai[key]) { delete this.d.ai[key]; t.closest('.cs-q').querySelector('.cs-tag')?.remove(); }
            save(); this.renderProgress();
        } else if (t.dataset.act === 'name') { this.d.name = t.value; save(); }
    }

    onChange(e) {
        const t = e.target;
        if (t.dataset.act === 'count') { this.s.inspireCount = Number(t.value); save(); }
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
