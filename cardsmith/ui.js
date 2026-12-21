// What every screen shares. One page per step, listed in the outline on the left; what helps with it (ideas, checks,
// the book's own words) on the right; and a bar at the bottom whose right-hand button is always the next thing to do.
import { t, errText } from './i18n.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));
export const spin = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>';

/** Spinner, what is happening, seconds so far, and Stop. */
export const loading = (text, stop = 'data-cact="stop"', secs = '') => `<div class="cs-loading" role="status">${spin} <span>${esc(text)}</span> <span class="cs-elapsed cs-dim">${secs}</span> <button class="cs-link" ${stop}>${t('stop')}</button></div>`;

/** A page: heading, content, the panel beside it (below it when there is no room), and the bar at the bottom. */
export function pageHtml({ id = '', title, intro = '', body, rail = '', left = '', right = '', wide = false }, railed) {
    const side = rail ? `<aside class="cs-rail" data-pane="rail">${rail}</aside>` : '';
    return `<div class="cs-page" data-pane="main" ${id ? `id="${id}"` : ''}><div class="cs-col ${wide ? 'cs-col-wide' : ''}">
            <header class="cs-ch-head"><h3 tabindex="-1">${title}</h3>${intro ? `<p>${intro}</p>` : ''}</header>
            ${body}${railed ? '' : side}
        </div></div>${railed ? side : ''}
        ${left || right ? `<footer class="cs-foot"><div class="${wide ? 'cs-col-wide' : ''}"><span class="cs-foot-l">${left}</span><span class="cs-foot-r">${right}</span></div></footer>` : ''}`;
}

/** Draw a page. Drawing the same page again (same key) keeps where the user had scrolled to and the cursor. */
export function draw(el, html, key) {
    const same = el._key === key; el._key = key;
    const f = document.activeElement; const sel = same && f && el.contains(f) ? handle(f) : '';
    const keep = sel ? { s: f.selectionStart, e: f.selectionEnd } : null;
    const at = same ? Object.fromEntries([...el.querySelectorAll('[data-pane]')].map(p => [p.dataset.pane, p.scrollTop])) : {};
    el.innerHTML = html; fit(el);
    for (const p of el.querySelectorAll('[data-pane]')) if (at[p.dataset.pane]) p.scrollTop = at[p.dataset.pane];
    const n = keep && el.querySelector(sel);
    if (n) { n.focus({ preventScroll: true }); try { n.setSelectionRange(keep.s, keep.e); } catch { /* not a text box */ } }
}
/** A way to find the same control after the page was drawn again. */
function handle(el) {
    if (el.id) return `#${CSS.escape(el.id)}`;
    const d = Object.entries(el.dataset); if (!d.length) return '';
    return d.map(([k, v]) => `[data-${k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}="${CSS.escape(v)}"]`).join('');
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

/** One lorebook entry: name, keywords and text, each edited where it stands. */
export function entryHtml(e, i, { head = '', below = '', noKeys = false } = {}) {
    return `<div class="cs-lore">
        <div class="cs-lore-top">
            <input class="text_pole cs-ghost cs-lore-name" id="cs-l-${i}-comment" data-lore="${i}" data-part="comment" value="${esc(e.comment)}" aria-label="${t('lore.title')}">
            ${head}
            <button class="cs-link cs-quiet" data-cact="lore-del" data-i="${i}">${t('lore.remove')}</button>
        </div>
        <label class="cs-lore-keys"><span>${t('lore.keysLabel')}</span>
            <input class="text_pole cs-ghost" id="cs-l-${i}-keys" data-lore="${i}" data-part="keys" value="${esc(e.keys.join(', '))}" title="${t('lore.keys')}" placeholder="${t(noKeys ? 'lore.noKeys' : 'lore.keys')}"></label>
        <textarea class="text_pole" id="cs-l-${i}-content" data-lore="${i}" data-part="content" aria-label="${t('lore.text')}">${esc(e.content)}</textarea>
        ${below}
    </div>`;
}
export const readKeywords = (s) => s.split(/[,，、]/).map(x => x.trim()).filter(Boolean);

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
    save() { SillyTavern.getContext().saveSettingsDebounced(); }

    /** The open page. For another draft, or when `home` is asked for, the page where that draft needs the user next. */
    get page() {
        if (this._of !== this.d) { this._of = this.d; this._page = null; this.fresh?.(); }
        return this._page ??= this.home();
    }
    set page(n) { this._of = this.d; this._page = n; }

    render(el) {
        this.el = el ?? this.el; if (!this.el) return;
        const v = this.view();
        draw(this.el, pageHtml(v, this.b.railed), `${this.b.kind}-${this.page}`);
        this.after?.();
        this.b.renderProgress();
    }

    btn(cact, label, { primary = false, off = false, title = '', extra = '' } = {}) {
        return `<button class="menu_button ${primary ? 'cs-primary' : ''}" data-cact="${cact}" ${extra} ${off ? 'disabled' : ''} ${title ? `title="${esc(title)}"` : ''}>${label}</button>`;
    }
    /** "Next: ..." to another page of this step. */
    next(n, primary = true) { return `<button class="menu_button ${primary ? 'cs-primary' : ''}" data-cact="goto" data-n="${n}">${esc(t('ch.nextTo', { name: this.pages().find(p => p.n === n).name }))}</button>`; }
    back() { return `<button class="menu_button cs-quiet" data-act="prev">${t('ch.back')}</button>`; }

    loadingHtml(n) {
        if (!this.working || this.workingStep !== n) return '';
        return loading(this.working, undefined, `${Math.round((Date.now() - this.startedAt) / 1000)}s`);
    }
    noticeHtml() { return this.notice ? `<p class="cs-notice" role="alert">${this.notice}</p>` : ''; }

    async run(label, fn, page) {
        if (this.working) return;
        this.ctl = new AbortController();
        this.notice = ''; this.workingStep = page; this.page = page; this.startedAt = Date.now();
        // Model calls can take a minute without streaming: count the seconds so it never looks frozen.
        const tick = setInterval(() => { const el = this.el?.querySelector('.cs-elapsed'); if (el) el.textContent = `${Math.round((Date.now() - this.startedAt) / 1000)}s`; }, 1000);
        try { await fn(this.ctl.signal, (text) => { this.working = t('run.fmt', { label, step: text }); this.render(); }); }
        catch (e) { this.notice = `<span class="cs-error">${esc(this.ctl.signal.aborted ? t('stopped') : t('run.failed', { e: errText(e.message || e) }))}</span>`; }
        finally {
            clearInterval(tick); this.working = ''; this.save(); this.settle?.(); this.render();
            reveal(this.el?.querySelector('.cs-notice'));
        }
    }
}
