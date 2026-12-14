// Cardsmith: write a SillyTavern character card from a 10-chapter Story Bible, then playtest it,
// or build a world from a 10-chapter World Bible and save it as a lorebook.
// This file: the bible (chapters, margin notes, "Inspire me", filling blanks with the model).
// card-view.js: writing, checking, saving and the health check of a card. world-view.js: the same for a world.
import { chaptersOf, questionsOf } from './chapters.js';
import { suggestPrompt, fillPrompt, askJson, readItems, readAnswers } from './model.js';
import { CardStep } from './card-view.js';
import { WorldStep } from './world-view.js';

const CARD = 10; // the step after the 10 chapters

const ID = 'cardsmith';
const ctx = () => SillyTavern.getContext();
const COUNTS = [3, 5, 8, 10];
const DEFAULTS = {
    draft: { name: '', answers: {}, ai: {}, chapter: 0, active: 'spark.idea' },       // the character card
    world: { name: '', answers: {}, ai: {}, chapter: 0, active: 'w_spark.pitch' },  // the world
    kind: 'card', showCn: /^zh/i.test(navigator.language || ''), inspireCount: 5,
};
// Words that change with what is being made.
const WORDS = {
    card: { bible: 'Story Bible', name: 'Character name', last: 'Card', lastCn: '出卡', write: 'Write the card', make: 'Turn the Story Bible into a card', thing: 'card', newBtn: 'New card' },
    world: { bible: 'World Bible', name: 'World name', last: 'Lorebook', lastCn: '出世界书', write: 'Write the lorebook', make: 'Turn the World Bible into a lorebook', thing: 'lorebook', newBtn: 'New world' },
};

function settings() {
    const all = ctx().extensionSettings;
    all[ID] ??= structuredClone(DEFAULTS);
    for (const [k, v] of Object.entries(DEFAULTS)) all[ID][k] ??= structuredClone(v);
    for (const d of ['draft', 'world']) for (const [k, v] of Object.entries(DEFAULTS[d])) all[ID][d][k] ??= structuredClone(v);
    return all[ID];
}
const save = () => ctx().saveSettingsDebounced();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));
const filled = (d, q) => Boolean(d.answers[q.key]?.trim());

// ---------- the panel ----------

class StoryBible {
    constructor() {
        this.s = settings();
        this.d = this.s.kind === 'world' ? this.s.world : this.s.draft;
        this.margin = { key: null, mode: null, items: [], loading: false, error: '' };
        this.busy = null; // AbortController of the running request
        this.undo = {};   // key -> previous text, after "Use this"
        this.root = document.createElement('div');
        this.root.className = 'cs-root';
        this.root.innerHTML = `
            <div class="cs-kind" role="radiogroup" aria-label="What to make">
                <button class="menu_button" role="radio" data-act="kind" data-k="card" title="One character you chat with, as a character card">Character card <small class="cs-cn">角色卡</small></button>
                <button class="menu_button" role="radio" data-act="kind" data-k="world" title="A setting with places, powers and people, as a lorebook any character can use">World <small class="cs-cn">世界</small></button>
            </div>
            <div class="cs-head">
                <label class="cs-name"><span class="cs-name-label"></span>
                    <input class="text_pole" data-act="name" placeholder="You can change it any time" value="${esc(this.d.name)}">
                </label>
                <div class="cs-head-btns">
                    <button class="menu_button" data-act="fill-all" title="Ask the model to answer every empty question, chapter by chapter">Fill every blank</button>
                    <button class="menu_button" data-act="copy" title="Copy the whole bible as text">Copy as text</button>
                    <button class="menu_button" data-act="new"></button>
                    <label class="cs-toggle" title="Show the Chinese names of chapters and questions"><input type="checkbox" data-act="cn" ${this.s.showCn ? 'checked' : ''}> 中文</label>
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
        this.steps = { card: new CardStep(this), world: new WorldStep(this) };
        this.root.addEventListener('click', e => this.onClick(e));
        this.root.addEventListener('input', e => this.onInput(e));
        this.root.addEventListener('change', e => this.onChange(e));
        this.root.addEventListener('focusin', e => {
            const key = e.target.closest('[data-key]')?.dataset.key;
            if (key && key !== this.d.active) this.setActive(key);
        });
        new ResizeObserver(() => this.layout()).observe(this.root);
        this.renderKind();
        this.renderChapter();
    }

    get kind() { return this.s.kind === 'world' ? 'world' : 'card'; }
    get chapters() { return chaptersOf(this.kind); }
    get w() { return WORDS[this.kind]; }
    /** The last step: CardStep or WorldStep. */
    get cardStep() { return this.steps[this.kind]; }

    renderKind() {
        this.root.querySelectorAll('[data-act="kind"]').forEach(b => { const on = b.dataset.k === this.kind; b.classList.toggle('cs-primary', on); b.setAttribute('aria-checked', on); });
        this.root.querySelector('.cs-name-label').textContent = this.w.name;
        this.root.querySelector('[data-act="name"]').value = this.d.name ?? '';
        const nb = this.root.querySelector('[data-act="new"]'); nb.textContent = this.w.newBtn; nb.title = `Start over with an empty ${this.w.bible}`;
    }

    /** Switch between making a character card and making a world. Each keeps its own draft. */
    setKind(kind) {
        if (kind === this.kind) return;
        if (this.filling || this.busy || this.cardStep.working) { this.status('Wait for the model to finish, or press Stop first.', true); return; }
        this.s.kind = kind; this.d = kind === 'world' ? this.s.world : this.s.draft;
        this.margin = { key: null, mode: null, items: [], loading: false, error: '' }; this.undo = {};
        save(); this.status(''); this.renderKind(); this.renderChapter();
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
            ? { pct: d.world?.saved ? 100 : d.world?.lore?.length ? 50 : 0, text: d.world?.saved ? 'saved' : d.world?.lore?.length ? 'written' : 'last step' }
            : { pct: d.card?.saved ? 100 : d.card?.fields?.description ? 66 : d.card?.brief ? 33 : 0, text: d.card?.saved ? 'saved' : d.card?.fields?.description ? 'written' : d.card?.brief ? 'brief' : 'last step' };
        if (this.wide) {
            el.innerHTML = `<div class="cs-tabs" role="tablist">${CHAPTERS.map((c, i) => {
                const st = stats[i];
                const state = st.done === st.core ? 'done' : st.done ? 'part' : 'empty';
                return `<button role="tab" class="cs-tab cs-${state} ${i === d.chapter ? 'cs-on' : ''}" data-act="chapter" data-i="${i}" aria-selected="${i === d.chapter}"
                    title="${esc(c.name)}: ${st.done} of ${st.core} core questions answered">
                    <span class="cs-tab-name">${i + 1}. ${esc(c.name)}<small class="cs-cn">${esc(c.cn)}</small></span>
                    <span class="cs-bar"><i style="width:${Math.round(100 * st.done / st.core)}%"></i></span>
                    <span class="cs-tab-count">${st.done}/${st.core}</span>
                </button>`;
            }).join('')}<button role="tab" class="cs-tab cs-card-tab ${d.chapter === CARD ? 'cs-on' : ''}" data-act="chapter" data-i="${CARD}" aria-selected="${d.chapter === CARD}" title="${w.make}">
                    <span class="cs-tab-name">${w.last} &rarr;<small class="cs-cn">${w.lastCn}</small></span>
                    <span class="cs-bar"><i style="width:${last.pct}%"></i></span>
                    <span class="cs-tab-count">${last.text}</span>
                </button></div>
            <div class="cs-legend">${doneCore} of ${totalCore} core questions answered. The bar under each chapter fills as you answer its core questions.</div>`;
        } else {
            const c = CHAPTERS[d.chapter] ?? { name: w.write, cn: w.lastCn }; const st = stats[d.chapter] ?? null;
            el.innerHTML = `
                <div class="cs-where">
                    <button class="menu_button cs-icon" data-act="prev" ${d.chapter === 0 ? 'disabled' : ''} aria-label="Previous chapter">&lsaquo;</button>
                    <div class="cs-where-text">
                        <b>${st ? `Chapter ${d.chapter + 1} of 10: ${esc(c.name)}` : `Last step: ${w.write.toLowerCase()}`}</b><small class="cs-cn">${esc(c.cn)}</small>
                        <span>${st ? `${st.done} of ${st.core} questions in this chapter answered` : this.kind === 'world' ? 'Lorebook, checks, save' : 'Brief, card, checks, save'}</span>
                    </div>
                    <button class="menu_button cs-icon" data-act="next" ${d.chapter === CARD ? 'disabled' : ''} aria-label="Next">&rsaquo;</button>
                </div>
                ${doneCore && d.chapter !== CARD ? `<button class="cs-link cs-jump" data-act="chapter" data-i="${CARD}">Skip to ${w.write.toLowerCase().replace('write', 'writing')} &rarr;</button>` : ''}
                <div class="cs-segs" aria-hidden="true">${stats.map((x, i) => `<button tabindex="-1" class="cs-seg ${i === d.chapter ? 'cs-on' : ''}" data-act="chapter" data-i="${i}" title="${esc(CHAPTERS[i].name)}: ${x.done}/${x.core}"><i style="width:${Math.round(100 * x.done / x.core)}%"></i></button>`).join('')}</div>
                <div class="cs-legend">Each bar is one chapter, filled by how many of its questions you have answered. Whole bible: ${doneCore} of ${totalCore}.</div>`;
        }
    }

    // ----- chapter -----
    renderChapter() {
        const d = this.d;
        this.root.classList.toggle('cs-cardmode', d.chapter === CARD);
        if (d.chapter === CARD) {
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
                <b>Start small.</b> Write one sentence in <i>${esc(c.questions[0].label)}</i> below (or press <i>Inspire me</i> for options), then press <i>Fill every blank</i> at the top.
                You don't have to answer all ten chapters yourself: the model fills the rest, and you change whatever you like.
                ${this.kind === 'world' ? '<br>A world becomes a <b>lorebook</b>: facts about places, powers and people that SillyTavern adds to the chat when they come up. Use it with any character, or on its own for every chat.' : ''}
                ${ctx().onlineStatus === 'no_connection' ? `<br><span class="cs-error">No model is connected yet. ${ctx().standalone ? 'Press <i>Model</i> at the top of the page to connect one.' : 'Connect one with the plug icon at the top of SillyTavern first.'}</span>` : ''}
            </div>` : ''}
            <header class="cs-ch-head">
                <h3>${d.chapter + 1}. ${esc(c.name)} <small class="cs-cn">${esc(c.cn)}</small></h3>
                <p>${esc(c.sub)}. <span class="cs-dim">Goes into the ${w.thing} as ${esc(c.out)}.</span></p>
            </header>
            ${core.map(q => this.questionHtml(q)).join('')}
            ${adv.length ? `<details class="cs-adv" ${advOpen ? 'open' : ''}><summary>More questions (${adv.length}) <span class="cs-dim">optional; "Fill" covers them too</span></summary>${adv.map(q => this.questionHtml(q)).join('')}</details>` : ''}
            <footer class="cs-ch-foot">
                <button class="menu_button" data-act="fill" title="Answer this chapter's empty questions from what you have written so far">Fill this chapter's blanks</button>
                <span class="cs-grow"></span>
                <button class="menu_button" data-act="prev" ${d.chapter === 0 ? 'disabled' : ''}>Back</button>
                <button class="menu_button cs-primary" data-act="next">${d.chapter === 9 ? `Next: ${w.write}` : `Next: ${esc(CHAPTERS[d.chapter + 1].name)}`}</button>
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
            <label for="cs-${q.key}"><b>${esc(q.label)}</b><small class="cs-cn">${esc(q.cn)}</small>
                ${this.d.ai[q.key] ? '<span class="cs-tag" title="Written by the model. Edit it and the tag goes away.">AI draft</span>' : ''}
                ${this.undo[q.key] !== undefined ? '<button class="cs-link" data-act="undo">Undo</button>' : ''}
            </label>
            <span class="cs-hint" id="cs-h-${q.key}">${esc(q.hint)}</span>
            <textarea id="cs-${q.key}" class="text_pole" rows="3" aria-describedby="cs-h-${q.key}" data-act="answer">${esc(v)}</textarea>
        </section>`;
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
            <div class="cs-m-head"><b>Editor's margin</b> <span class="cs-dim">for "${esc(q.label)}"</span></div>
            <div class="cs-m-btns">
                <button class="menu_button" data-act="notes" ${m.loading ? 'disabled' : ''} title="Three short suggestions you can add to your answer">Get notes</button>
                <span class="cs-inspire">
                    <button class="menu_button cs-primary" data-act="inspire" ${m.loading ? 'disabled' : ''}
                        title="${hasText ? 'Several different versions of what you wrote, each changing one big thing' : 'Several different answers to pick from'}">Inspire me</button>
                    <select class="text_pole" data-act="count" aria-label="How many ideas">${COUNTS.map(n => `<option value="${n}" ${n === this.s.inspireCount ? 'selected' : ''}>${n} ideas</option>`).join('')}</select>
                </span>
            </div>
            <p class="cs-dim cs-m-help">${hasText ? '"Inspire me" keeps your idea and tries it different ways.' : 'Nothing written yet: "Inspire me" offers different answers to start from.'}</p>
            ${showing && m.loading ? `<div class="cs-loading"><i class="fa-solid fa-spinner fa-spin"></i> Asking the model for ${m.mode === 'inspire' ? `${this.s.inspireCount} ideas` : 'notes'}… <button class="cs-link" data-act="stop">Stop</button></div>` : ''}
            ${showing && m.error ? `<div class="cs-error">${esc(m.error)} <button class="cs-link" data-act="${m.mode || 'notes'}">Try again</button></div>` : ''}
            ${showing && m.items.length ? `<ol class="cs-items">${m.items.map((it, i) => `
                <li class="cs-item">
                    <b>${esc(it.label)}</b>
                    <p>${esc(it.text)}</p>
                    <div class="cs-item-btns">
                        <button class="menu_button" data-act="use" data-i="${i}" title="Replace your answer with this">Use this</button>
                        <button class="menu_button" data-act="add" data-i="${i}" title="Add this to the end of your answer">Add to mine</button>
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
            const p = suggestPrompt({ mode, key, count, answers: this.d.answers, name: this.d.name });
            const items = await askJson(ctx(), p, raw => readItems(raw, count), signal);
            if (this.margin.key === key) this.margin = { key, mode, items, loading: false, error: '' };
        } catch (e) {
            if (this.margin.key === key) this.margin = { key, mode, items: [], loading: false, error: signal.aborted ? 'Stopped.' : friendly(e) };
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
        const p = fillPrompt({ chapter, answers: this.d.answers, name: this.d.name, kind: this.kind });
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
                this.status(`<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Filling ${all ? `chapter ${i + 1} of 10 (${CHAPTERS[i].name})` : 'this chapter'}… <button class="cs-link" data-act="stop-fill">Stop</button>`);
                n += await this.fillChapter(i, signal);
                if (i === this.d.chapter) this.renderChapter(); else this.renderProgress();
            }
            this.status(signal.aborted ? `Stopped. Filled ${n} answers before stopping.` : n ? `Filled ${n} answers. They are marked "AI draft" until you edit them.` : 'Nothing to fill: every question here already has an answer.');
        } catch (e) {
            this.status(signal.aborted ? `Stopped. Filled ${n} answers before stopping.` : `Could not fill: ${esc(friendly(e))}`, true);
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
        if (this.filling || this.busy || this.cardStep.working) { this.status('Wait for the model to finish, or press Stop first.', true); return; }
        const d = this.d; const started = Object.values(d.answers).some(v => v?.trim());
        if (started && this.kind === 'world') {
            const saved = d.world?.saved;
            const msg = saved
                ? `Start a new world? The lorebook "${saved.book}" stays ${ctx().standalone ? 'in the file you downloaded' : 'in SillyTavern'}. This World Bible will be cleared; copy it first with "Copy as text" if you want to keep it.`
                : 'Start a new world? This World Bible has not been saved as a lorebook yet, and it will be cleared.';
            if (!window.confirm(msg)) return;
        } else if (started) {
            const saved = d.card?.saved;
            const msg = saved
                ? `Start a new card? "${saved.name}" stays saved ${ctx().standalone ? 'in the file you downloaded' : 'in SillyTavern'}. This Story Bible will be cleared; copy it first with "Copy as text" if you want to keep it.`
                : 'Start a new card? This Story Bible has not been saved as a card yet, and it will be cleared.';
            if (!window.confirm(msg)) return;
        }
        const slot = this.kind === 'world' ? 'world' : 'draft';
        this.s[slot] = structuredClone(DEFAULTS[slot]); this.d = this.s[slot]; this.undo = {};
        this.margin = { key: null, mode: null, items: [], loading: false, error: '' };
        this.root.querySelector('[data-act="name"]').value = '';
        save(); this.status(''); this.renderChapter();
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
        else if (act === 'copy') navigator.clipboard.writeText(asText(d, this.kind)).then(() => this.status(`Copied the ${this.w.bible} to the clipboard.`), () => this.status('Could not reach the clipboard.', true));
    }

    onInput(e) {
        const t = e.target;
        if (t.dataset.cfield || t.dataset.lore != null) {
            this.cardStep.onInput(t);
            clearTimeout(this._idle); this._idle = setTimeout(() => this.cardStep.onIdle(), 900);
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
        else if (t.dataset.act === 'cn') { this.s.showCn = t.checked; this.root.classList.toggle('cs-nocn', !t.checked); save(); }
    }
}


function friendly(e) {
    const m = String(e?.message || e);
    if (/not reply with JSON|no usable|filled none/.test(m)) return `${m} Some small models struggle with this; try again or use a larger model.`;
    if (/status 4\d\d|401|403|API key/i.test(m)) return `The connection refused the request (${m}). Check the API connection${ctx().standalone ? ' (Model, at the top of the page)' : ' in SillyTavern'}.`;
    return m;
}

export function asText(d, kind = 'card') {
    const out = [`# ${d.name || (kind === 'world' ? 'Untitled world' : 'Untitled character')}`];
    for (const c of chaptersOf(kind)) {
        const qs = c.questions.filter(q => d.answers[q.key]?.trim());
        if (!qs.length) continue;
        out.push(`\n## ${c.name}`);
        for (const q of qs) out.push(`**${q.label}:** ${d.answers[q.key].trim()}`);
    }
    return out.join('\n');
}

// ---------- entry points ----------

export async function openStoryBible() {
    const c = ctx();
    const view = new StoryBible();
    window.__cardsmith = view; // handy for debugging from the console
    await c.callGenericPopup(view.root, c.POPUP_TYPE.DISPLAY, '', { large: true, wide: true, allowVerticalScrolling: true, onClose: () => { view.busy?.abort(); view.fillCtl?.abort(); view.cardStep.ctl?.abort(); } });
}

// Inside SillyTavern: add the menu item. On its own, standalone/host.js opens the panel instead.
if (!globalThis.SillyTavern?.getContext?.().standalone) jQuery(() => {
    settings();
    // A playtest that was interrupted (tab closed, crash) left a recovery log: put the user's things back first.
    const c = ctx();
    c.eventSource.on(c.eventTypes.APP_READY, async () => {
        if (!settings().recovery) return;
        const { restoreFromLog } = await import('./compat.js');
        if (await restoreFromLog()) toastr.info('Cardsmith put back your persona, lorebooks and chat after an interrupted playtest.');
    });
    const item = $(`<div id="cardsmith_open" class="list-group-item flex-container flexGap5" title="Write a character card with a Story Bible">
        <div class="fa-solid fa-feather extensionsMenuExtensionButton"></div><span>Cardsmith: Story Bible</span></div>`);
    item.on('click', openStoryBible);
    $('#extensionsMenu').append(item);
});
