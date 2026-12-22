// What every screen shares. One page per step, along the strip at the top; beside it what is being made (face.js) or what
// the page is about (a playtest, the book's own words); and a bar at the bottom whose right-hand button is the next step.
import { t, errText } from './i18n.js';
import { wordDiff } from './review.js';
import { busy, noKey, noMoney } from './ask.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));
export const spin = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>';

/** Spinner, what is happening, seconds so far, and Stop. */
export const loading = (text, stop = 'data-cact="stop"', secs = '') => `<div class="cs-loading" role="status">${spin} <span>${esc(text)}</span> <span class="cs-elapsed cs-dim">${secs}</span> <button class="cs-link" ${stop}>${t('stop')}</button></div>`;

/** What went wrong and what to do about it, in plain words, with what the service itself said after it. */
export function explain(e) {
    const m = String(e?.message || e); const said = errText(m); const own = SillyTavern.getContext().standalone;
    if (/not reply with JSON|no usable|filled none/.test(m)) return t('err.small', { m: said });
    if (noMoney(e)) return t('err.money', { m: said });
    if (noKey(e) || /status 403\b|api key/i.test(m)) return t(own ? 'err.key.alone' : 'err.key.st', { m: said });
    if (busy(e)) return t('err.busy', { m: said });
    return /status 4\d\d/.test(m) ? t(own ? 'err.refused.alone' : 'err.refused.st', { m: said }) : said;
}
/** Something about the connection: worth offering to look at it. */
export const aboutConnection = (e) => noMoney(e) || noKey(e) || /status 40[34]\b|api key|failed to fetch|networkerror|load failed|cors|could not reach|no model/i.test(String(e?.message || e));

/** What a rewrite changed, word by word. */
export const changesHtml = (was, now) => wordDiff(was ?? '', now ?? '').map(p => (p.op === 'same' ? esc(p.s) : `<${p.op}>${esc(p.s)}</${p.op}>`)).join('');

/** A page: heading, content (with what belongs beside it below, where there is no room), and the bar at the bottom. */
export function pageHtml({ id = '', title, intro = '', body, aside = '', left = '', right = '', size = '' }, wide) {
    return `<div class="cs-page" data-pane="main" ${id ? `id="${id}"` : ''}><div class="cs-col ${size}">
            <header class="cs-ch-head"><h3 tabindex="-1">${title}</h3>${intro ? `<p>${intro}</p>` : ''}</header>
            ${body}${aside && !wide ? `<div class="cs-below">${aside}</div>` : ''}
        </div></div>
        ${left || right ? `<footer class="cs-foot"><div class="${size}"><span class="cs-foot-l">${left}</span><span class="cs-foot-r">${right}</span></div></footer>` : ''}`;
}

/** Draw a page. Drawing the same page again (same key) keeps where the user had scrolled to and the cursor. */
export function draw(el, html, key) {
    const same = el._key === key; el._key = key;
    const f = document.activeElement; const sel = same && f && el.contains(f) ? handle(f) : '';
    const keep = sel ? { s: f.selectionStart, e: f.selectionEnd } : null;
    const panes = () => [...(el.matches('[data-pane]') ? [el] : []), ...el.querySelectorAll('[data-pane]')];
    const at = same ? Object.fromEntries(panes().map(p => [p.dataset.pane, p.scrollTop])) : {};
    el.innerHTML = html; fit(el);
    for (const p of panes()) p.scrollTop = at[p.dataset.pane] ?? 0;
    // The button that was pressed has made way for the progress line: the keyboard is on its "Stop", and goes back after.
    const stop = keep && el.querySelector('.cs-loading button');
    let n = keep && el.querySelector(sel); if (keep && (!n || n.disabled) && stop) { el._was ??= sel; n = stop; }
    else if (keep && !n && el._was) { n = el.querySelector(el._was); }
    if (!stop) el._was = null;
    if (keep && !n) n = el.querySelector('h3[tabindex]'); // what it was on is gone: not back to the top of the window
    if (n) { n.focus({ preventScroll: true }); try { n.setSelectionRange(keep.s, keep.e); } catch { /* not a text box */ } }
}
/** A way to find the same control after the page was drawn again. */
function handle(el) {
    if (el.id) return `#${CSS.escape(el.id)}`;
    const d = Object.entries(el.dataset); if (!d.length) return '';
    const own = d.map(([k, v]) => `[data-${k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}="${CSS.escape(v)}"]`).join('');
    const q = el.parentElement?.closest('[data-key]'); return q ? `[data-key="${CSS.escape(q.dataset.key)}"] ${own}` : own;
}

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/**
 * Bring something into view inside its own pane. scrollIntoView would also scroll the window behind the panes, which
 * must stay where it is; it is used only where the page itself is what scrolls (phones).
 */
export function reveal(el, block = 'nearest') {
    if (!el) return;
    const pane = el.closest('.cs-wide') && el.parentElement.closest('[data-pane]');
    if (!pane) { el.scrollIntoView({ block, behavior: still() ? 'auto' : 'smooth' }); return; }
    const a = pane.getBoundingClientRect(); const b = el.getBoundingClientRect(); const top = b.top - a.top; const gap = 20;
    let by = 0;
    if (block === 'center') by = top - Math.max(gap, (a.height - b.height) / 2);
    else if (block === 'start' || top < 0) by = top - gap;
    else if (b.bottom > a.bottom) by = Math.min(top - gap, b.bottom - a.bottom + gap);
    if (by) pane.scrollBy({ top: by, behavior: still() ? 'auto' : 'smooth' });
}

/** Text boxes as tall as their text, so nothing is cut off. Browsers that can do it by themselves are left to it. */
const sizesItself = globalThis.CSS?.supports?.('field-sizing', 'content');
export function fit(root) {
    if (sizesItself) return;
    const all = root.matches?.('textarea') ? [root] : [...root.querySelectorAll('textarea')];
    for (const x of all) x.style.height = 'auto';
    const h = all.map(x => x.scrollHeight);
    all.forEach((x, i) => { if (h[i]) x.style.height = `${h[i] + 2}px`; });
}

/** One lorebook entry: name, keywords and text, each edited where it stands; its tools step back until you reach for it. */
export function entryHtml(e, i, { head = '', below = '', noKeys = false } = {}) {
    return `<div class="cs-lore">
        <div class="cs-lore-top">
            <input class="text_pole cs-plain cs-lore-name" id="cs-l-${i}-comment" data-lore="${i}" data-part="comment" value="${esc(e.comment)}" aria-label="${t('lore.title')}">
            <span class="cs-tools">${head}<button class="cs-link cs-quiet" data-cact="lore-del" data-i="${i}">${t('lore.remove')}</button></span>
        </div>
        <label class="cs-lore-keys" ${noKeys && !e.keys.length ? 'hidden' : ''}><span>${t('lore.keysLabel')}</span>
            <input class="text_pole cs-plain" id="cs-l-${i}-keys" data-lore="${i}" data-part="keys" value="${esc(e.keys.join(', '))}" title="${t('lore.keys')}" placeholder="${t(noKeys ? 'lore.noKeys' : 'lore.keys')}"></label>
        <textarea class="text_pole cs-plain" id="cs-l-${i}-content" data-lore="${i}" data-part="content" aria-label="${t('lore.text')}">${esc(e.content)}</textarea>
        ${below}
    </div>`;
}
export const readKeywords = (s) => s.split(/[,，、]/).map(x => x.trim()).filter(Boolean);

// What the model rewrote or the user removed, kept so that it can be put back, for as long as the page is open:
// draft -> {back: [{what, vars, data}], fwd: [...]}. data: the parts as they were, by path ('lore', 'fields.note'); or, for
// an entry taken out of the lorebook, entry: {e, i, there}, so that what was typed in the others since stays.
const past = new WeakMap();
const KEEP = 12;
const at = (o, path) => path.split('.').reduce((x, k) => x?.[k], o);
function put(o, path, v) { const ks = path.split('.'); const last = ks.pop(); const x = ks.reduce((y, k) => y[k], o); if (v === undefined) delete x[last]; else x[last] = v; }

/** The steps after the questions (card, world) and the pages of a book: which page is open, and running a model call. */
export class Step {
    constructor(bible) {
        this.b = bible;
        this.ctl = null;
        this.working = '';    // text of the running step, '' when idle
        this.workingStep = 0; // the page it was started for, so its spinner shows where the user is looking
        this.notice = '';
        this._page = null; this._of = null;
    }
    get d() { return this.b.d; }
    /** Something on the page or beside it. */
    $(sel) { return this.b.root.querySelector(sel); }
    save() { SillyTavern.getContext().saveSettingsDebounced(); }

    /** The open page. For another draft, or when `home` is asked for, the page where that draft needs the user next. */
    get page() {
        if (this._of !== this.d) { this._of = this.d; this._page = null; this.fresh?.(); }
        return this._page ??= this.home();
    }
    set page(n) { this._of = this.d; this._page = n; }

    /** Is this what the user is looking at? Work goes on while they read or write in a chapter, and must not draw over it. */
    get here() { return this.b.last && this.b.cardStep === this; }

    render(el) {
        this.el = el ?? this.el; if (!this.el) return;
        if (!this.here) { this.b.renderProgress(); this.b.elsewhere(this); return; }
        if (this.b.held()) return;
        this.ended = '';
        const v = this.view();
        draw(this.el, pageHtml(v, this.b.wide), `${this.b.kind}-${this.page}`);
        this.b.renderCard(v.aside ?? '', v.compact);
        this.after?.();
        this.b.renderUndo(this);
        this.b.renderProgress();
    }

    // ----- undo -----
    /** What can be put back in this draft. */
    get past() { let p = past.get(this.d); if (!p) past.set(this.d, p = { back: [], fwd: [] }); return p; }
    snapshot(parts) { return structuredClone(Object.fromEntries(parts.map(k => [k, at(this.store, k)]))); }
    /** Keep these parts of the card or lorebook as they are now, before they are replaced. what: the words for what happens to them; vars: for those, or a function that gives them in the language of the moment. */
    keep(what, parts, vars) { this.kept({ what, vars, data: this.snapshot(parts) }); }
    /** Take an entry out of the lorebook; it can be put back where it was. */
    takeOut(i) { const e = this.store.lore[i]; this.kept({ what: 'undo.entry', vars: { name: e.comment || t('lore.new') }, entry: { e, i, there: false } }); this.store.lore.splice(i, 1); }
    kept(x) { const p = this.past; p.back.push(x); if (p.back.length > KEEP) p.back.shift(); p.fwd = []; p.hidden = false; }
    /** Put back what the last change replaced, or (again) what putting it back replaced: nothing is lost either way. */
    swap(again) {
        if (this.working) return;
        const p = this.past; const from = again ? p.fwd : p.back; const x = from.pop(); if (!x) return;
        const to = again ? p.back : p.fwd; const { lore } = this.store;
        if (x.entry) {
            const { e, i, there } = x.entry; to.push({ ...x, entry: { e, i, there: !there } });
            if (!there) lore.splice(Math.min(i, lore.length), 0, e); else if (lore.includes(e)) lore.splice(lore.indexOf(e), 1);
        } else {
            to.push({ ...x, data: this.snapshot(Object.keys(x.data)) });
            for (const [k, v] of Object.entries(x.data)) put(this.store, k, v);
        }
        this.swapped?.(); this.save(); this.render();
    }
    undoHtml() {
        const { back, fwd, hidden } = this.past; const did = back.at(-1); const undid = fwd.at(-1);
        if (hidden || this.working || !(did || undid) || !this.undoOn(this.page)) return '';
        const said = (x) => t(x.what, typeof x.vars === 'function' ? x.vars() : x.vars);
        return `<span>${esc(undid ? t('undo.done', { what: said(undid) }) : said(did))}</span>
            ${undid ? `<button class="cs-link" data-cact="redo">${t('redo')}</button>` : ''}${did ? `<button class="cs-link" data-cact="undo">${t(undid ? 'undo.more' : 'undo')}</button>` : ''}
            <button class="cs-link cs-quiet cs-x" data-cact="undo-hide" aria-label="${t('close')}">✕</button>`;
    }
    undoOn() { return true; }
    /** The name was changed: a page that shows it follows once the typing stops. */
    named() { clearTimeout(this._named); this._named = setTimeout(() => { if (this.here && this.showsName?.(this.page)) { if (this.d.name?.trim()) this.notice = ''; this.render(); } }, 500); }
    /** The clicks every step has. */
    common(act) {
        if (act === 'undo' || act === 'redo') { this.swap(act === 'redo'); this.b.$(`.cs-undo [data-cact="${act === 'redo' ? 'undo' : 'redo'}"]`)?.focus({ preventScroll: true }); }
        else if (act === 'undo-hide') { this.past.hidden = true; this.b.renderUndo(this); }
        else if (act === 'stop') this.ctl?.abort();
        else return false;
        return true;
    }

    btn(cact, label, { primary = false, off = false, title = '', extra = '', quiet = false } = {}) {
        return `<button class="menu_button ${primary ? 'cs-primary' : ''} ${quiet ? 'cs-quiet' : ''}" data-cact="${cact}" ${extra} ${off ? 'disabled' : ''} ${title ? `title="${esc(title)}"` : ''}>${label}</button>`;
    }
    /** "Next: ..." to another page of this step. */
    next(n, primary = true) { return `<button class="menu_button ${primary ? 'cs-primary' : ''}" data-cact="goto" data-n="${n}">${esc(t('ch.nextTo', { name: this.pages().find(p => p.n === n).name }))}</button>`; }
    back() { return `<button class="menu_button cs-quiet" data-act="prev">${t('ch.back')}</button>`; }
    /** Offered after an error that is about the connection; only the standalone page can open it from here. */
    connectBtn() { return this.badLink && SillyTavern.getContext().standalone ? `<button class="menu_button" data-act="connect">${t('sa.check')}</button>` : ''; }

    loadingHtml(n, at = '') {
        if (!this.working || this.workingStep !== n || this.workingAt !== at) return '';
        return loading(this.working, undefined, this.seconds());
    }
    seconds() { return `${Math.round((Date.now() - this.startedAt) / 1000)}s`; }
    noticeHtml() { return this.notice ? `<p class="cs-notice" role="alert">${this.notice}</p>` : ''; }

    /** `at` is the place on the page that shows the progress, when it is not the top. */
    async run(label, fn, page, at = '') {
        if (this.working) return;
        if (this.b.filling) { this.b.status(t('wait'), true); return; }
        this.ctl = new AbortController(); this.b.status('');
        this.notice = ''; this.badLink = false; this.workingStep = page; this.workingAt = at; this.page = page; this.startedAt = Date.now();
        // Model calls can take a minute without streaming: count the seconds so it never looks frozen.
        const tick = setInterval(() => { this.b.root.querySelectorAll(this.here ? '.cs-chapter .cs-elapsed' : '.cs-status .cs-elapsed').forEach(el => { el.textContent = this.seconds(); }); }, 1000);
        let failed = false;
        try { await fn(this.ctl.signal, (text) => { this.working = t('run.fmt', { label, step: text }); this.render(); }); }
        catch (e) {
            failed = true; const stopped = this.ctl.signal.aborted; this.badLink = !stopped && aboutConnection(e);
            this.notice = `<span class="cs-error">${esc(stopped ? t('stopped') : t('run.failed', { e: explain(e) }))}</span>`;
        }
        finally {
            clearInterval(tick); this.working = ''; this.ended = failed ? 'failed' : 'done'; this.save(); this.settle?.(); this.render();
            if (this.here) reveal(this.el?.querySelector('.cs-notice'));
        }
    }
}
