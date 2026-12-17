// In the World step: type a message the way a player would and see which entries SillyTavern would send with it,
// what brought each one in, and roughly how many tokens that costs. Nothing is sent to a model.
import { simulate, keySpans } from './review.js';
import { scanSettings } from './compat.js';
import { t } from './i18n.js';

const ctx = () => SillyTavern.getContext();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));

export class TryView {
    constructor(world) { this.ws = world; this.text = ''; this.st = undefined; this.recursive = null; }
    get w() { return this.ws.w; }

    async settings() {
        if (this.st !== undefined) return;
        this.st = null; // asked once per page
        this.st = await scanSettings();
        if (this.st) this.ws.render();
    }

    /**
     * The scan settings in use: SillyTavern's own, with recursive scan switched as the user tries it here. Without
     * SillyTavern (the standalone page), those a new SillyTavern ships with (default/content/settings.json).
     */
    opts() {
        const st = this.st ?? { recursive: true, wholeWords: true, caseSensitive: false, maxSteps: 0, budget: null };
        return { ...st, recursive: this.recursive ?? st.recursive };
    }

    html() {
        this.settings();
        return `<section class="cs-step" id="cs-try">
            <h4>${t('try.head')}</h4>
            <p class="cs-dim">${t('try.help')}</p>
            <textarea class="text_pole" rows="2" id="cs-try-text" data-lore="try" placeholder="${t('try.ph')}" aria-label="${t('try.head')}">${esc(this.text)}</textarea>
            <div class="cs-try-out" aria-live="polite">${this.resultHtml()}</div>
        </section>`;
    }

    resultHtml() {
        const lore = this.w.lore; const o = this.opts(); const st = this.st;
        const r = simulate(lore, this.text, o);
        const name = (i) => `<button class="cs-link" data-cact="try-go" data-i="${i}">${esc(lore[i].comment || t('lore.new'))}</button>`;
        const chip = (k) => `<span class="cs-cause">${esc(k)}</span>`;
        const direct = r.hits.filter(h => h.by === null); const pulled = r.hits.filter(h => h.by !== null);
        // With recursive scan off, what it would add: the places that bring in their people.
        const more = o.recursive ? [] : simulate(lore, this.text, { ...o, recursive: true }).hits.filter(h => h.by !== null);
        const ctxSize = Number(ctx().maxContext) || 0; const budget = st?.budget && ctxSize ? Math.round(ctxSize * st.budget / 100) : 0;
        const spans = keySpans(this.text, direct.map(h => h.key), o); let at = 0; let marked = '';
        for (const [a, z] of spans) { marked += `${esc(this.text.slice(at, a))}<mark>${esc(this.text.slice(a, z))}</mark>`; at = z; }
        marked += esc(this.text.slice(at));
        return `<label class="cs-toggle"><input type="checkbox" id="cs-try-rec" data-lore="try-rec" ${o.recursive ? 'checked' : ''}> ${t('try.recursive')}</label>
            <span class="cs-dim">${st ? t(st.recursive ? 'try.stOn' : 'try.stOff') : t('try.stUnknown')}</span>
            ${this.text.trim() ? `${spans.length ? `<p class="cs-try-msg">${marked}</p>` : ''}
                ${direct.length ? `<p>${t('try.direct', { n: direct.length })}</p><ul class="cs-try-list">${direct.map(h => `<li>${name(h.i)} ${chip(h.key)}</li>`).join('')}</ul>` : `<p>${t('try.noHit')}</p>`}
                ${pulled.length ? `<p>${t('try.pulled', { n: pulled.length })}</p><ul class="cs-try-list">${pulled.map(h => `<li>${name(h.i)} <span class="cs-dim">${t('try.by', { by: esc(lore[h.by].comment) })}</span> ${chip(h.key)}</li>`).join('')}</ul>` : ''}
                ${more.length ? `<p class="cs-dim">${t('try.wouldPull', { names: esc(more.map(h => lore[h.i].comment).join(t('book.sep'))) })}</p>` : ''}` : ''}
            <p class="cs-dim">${t('try.always', { n: r.always.length })}${r.held.length ? ` ${t('try.held', { names: esc(r.held.map(i => lore[i].comment).join(t('book.sep'))) })}` : ''}
                ${t('try.tokens', { n: r.tokens })}${budget ? ` ${t(r.tokens > budget ? 'try.over' : 'try.budget', { b: budget })}` : ''}</p>`;
    }

    /** Only the result is drawn again, never the box being typed in. */
    paint() { const el = this.ws.el.querySelector('.cs-try-out'); if (el) el.innerHTML = this.resultHtml(); }

    onInput(el) {
        if (el.dataset.lore === 'try') this.text = el.value;
        else this.recursive = el.checked;
        this.paint();
    }

    /** Take the user to an entry the message brought in. */
    go(i) {
        const e = this.w.lore[i]; if (!e) return;
        this.ws.find = ''; this.ws.unfolded.add(e.type); this.ws.render();
        const n = this.ws.el.querySelector(`#cs-l-${i}-content`); n?.scrollIntoView({ block: 'center', behavior: 'smooth' }); n?.focus({ preventScroll: true });
    }
}
