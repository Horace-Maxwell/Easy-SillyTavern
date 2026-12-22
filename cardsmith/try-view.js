// In the World step: type a message the way a player would and see which entries SillyTavern would send with it,
// what brought each one in, and roughly how many tokens that costs. Nothing is sent to a model.
import { simulate, keySpans } from './review.js';
import { scanSettings } from './compat.js';
import { entryFlags } from './world.js';
import { esc, reveal } from './ui.js';
import { t } from './i18n.js';

const ctx = () => SillyTavern.getContext();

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
        const st = this.st ?? { recursive: true, wholeWords: true, caseSensitive: false, maxSteps: 0, budget: null, cap: 0 };
        return { ...st, recursive: this.recursive ?? st.recursive };
    }

    html() {
        this.settings();
        return `<section class="cs-panel" id="cs-try">
            <h4>${t('try.head')}</h4>
            <p class="cs-dim">${t('try.help')}</p>
            <textarea class="text_pole" id="cs-try-text" data-lore="try" placeholder="${esc(this.example())}" aria-label="${t('try.head')}">${esc(this.text)}</textarea>
            <div class="cs-try-out" aria-live="polite">${this.resultHtml()}</div>
        </section>`;
    }

    /** An example in the user's own book: two of its keywords, so trying it shows a match. */
    example() {
        const keys = this.w.lore.filter(e => !e.constant && e.keys?.length && !entryFlags(e).delay).map(e => e.keys[0]);
        return keys.length >= 2 ? t('try.phKeys', { a: keys[0], b: keys[1] }) : t('try.ph');
    }

    resultHtml() {
        const lore = this.w.lore; const o = this.opts(); const st = this.st;
        const r = simulate(lore, this.text, o);
        const name = (i) => `<button class="cs-link" data-cact="try-go" data-i="${i}">${esc(lore[i].comment || t('lore.new'))}</button>`;
        const chip = (k) => `<span class="cs-key">${esc(k)}</span>`;
        const direct = r.hits.filter(h => h.by === null); const pulled = r.hits.filter(h => h.by !== null);
        // With recursive scan off, what it would add: the places that bring in their people.
        const more = o.recursive ? [] : simulate(lore, this.text, { ...o, recursive: true }).hits.filter(h => h.by !== null);
        // SillyTavern's budget: a share of the context, and no more than the cap when one is set.
        const ctxSize = Number(ctx().maxContext) || 0; const share = st?.budget && ctxSize ? Math.round(ctxSize * st.budget / 100) : 0;
        const budget = share && st.cap > 0 ? Math.min(share, st.cap) : share;
        // Trying recursive scan the other way than SillyTavern has it: say that this changes nothing there.
        const note = !st ? t('try.stUnknown') : o.recursive === st.recursive ? t(st.recursive ? 'try.stOn' : 'try.stOff') : t(o.recursive ? 'try.previewOn' : 'try.previewOff');
        const spans = keySpans(this.text, direct.map(h => h.key), o); let at = 0; let marked = '';
        for (const [a, z] of spans) { marked += `${esc(this.text.slice(at, a))}<mark>${esc(this.text.slice(a, z))}</mark>`; at = z; }
        marked += esc(this.text.slice(at));
        // Nothing typed: nothing to say yet. How the scan is set stays under "Details".
        if (!this.text.trim()) return '';
        return `${`${spans.length ? `<p class="cs-try-msg">${marked}</p>` : ''}
                ${direct.length ? `<p>${t('try.direct', { n: direct.length })}</p><ul class="cs-try-list">${direct.map(h => `<li>${name(h.i)} ${chip(h.key)}</li>`).join('')}</ul>` : `<p>${t('try.noHit')}</p>`}
                ${pulled.length ? `<p>${t('try.pulled', { n: pulled.length })}</p><ul class="cs-try-list">${pulled.map(h => `<li>${name(h.i)} <span class="cs-dim">${t('try.by', { by: esc(lore[h.by].comment) })}</span> ${chip(h.key)}</li>`).join('')}</ul>` : ''}
                ${more.length ? `<p class="cs-dim">${t('try.wouldPull', { names: esc(more.map(h => lore[h.i].comment).join(t('book.sep'))) })}</p>` : ''}`}
            ${r.heldHits.length ? `<p>${t('try.heldHit', { n: r.heldHits.length })}</p><ul class="cs-try-list">${r.heldHits.map(h => `<li>${name(h.i)} ${chip(h.key)}</li>`).join('')}</ul>` : ''}
            <details data-fold="try" ${this.more ? 'open' : ''}><summary class="cs-dim">${t('try.more')}</summary>
            <p class="cs-dim">${t('try.always', { n: r.always.length })}${r.held.length > r.heldHits.length ? ` ${t('try.held', { names: esc(r.held.filter(i => !r.heldHits.some(h => h.i === i)).map(i => lore[i].comment).join(t('book.sep'))) })}` : ''}
                ${t('try.tokens', { n: r.tokens })}${budget ? ` ${t(r.tokens > budget ? 'try.over' : 'try.budget', { b: budget })}` : ''} ${t('try.context')}</p>
            <label class="cs-toggle"><input type="checkbox" id="cs-try-rec" data-lore="try-rec" ${o.recursive ? 'checked' : ''}> ${t('try.recursive')}</label>
            <p class="cs-dim">${note}</p></details>`;
    }

    /** Only the result is drawn again, never the box being typed in. */
    paint() { const el = this.ws.$('.cs-try-out'); if (!el) return; const d = el.querySelector('details'); if (d) this.more = d.open; el.innerHTML = this.resultHtml(); }

    onInput(el) {
        if (el.dataset.lore === 'try') this.text = el.value;
        else this.recursive = el.checked;
        this.paint();
    }

    /** Take the user to an entry the message brought in. */
    go(i) {
        const e = this.w.lore[i]; if (!e) return;
        this.ws.find = ''; this.ws.unfolded.add(e.type); this.ws.render();
        const n = this.ws.el.querySelector(`#cs-l-${i}-content`); n?.focus({ preventScroll: true }); reveal(n?.closest('.cs-lore'), 'center');
    }
}
