// "What the lorebook covers", on the book page once it is done: which chapters were read and what was noted in each,
// parts that were left out, and what was found but has no entry, with a way to add one.
import { coverage } from './review.js';
import { esc } from './ui.js';
import { t } from './i18n.js';

const SHOW = 10; // things without an entry shown before "more"

export class CoverView {
    constructor(book) { this.k = book; this.more = false; }

    /** The page: {title, intro, body}. */
    view(s, busy) {
        // Also while entries added here wait to be written (s.ov: the book was done before), so several can be added.
        const waiting = s.stage === 'write' && s.ov; const names = this.k.names;
        const c = coverage(s, names.all.length ? names.all : null); const off = busy ? 'disabled' : '';
        const list = (a, n = 12) => esc(a.slice(0, n).join(t('book.sep'))) + (a.length > n ? t('cover.andMore', { n: a.length - n }) : '');
        const title = (i) => s.chapters[i]?.title ?? `#${i + 1}`;
        const range = (x) => (x.from === x.to ? title(x.from) : `${title(x.from)} – ${title(x.to)}`);
        const left = this.more ? c.left.slice(0, 40) : c.left.slice(0, SHOW);
        return { title: t('cover.head'), body: `
            <p>${t('cover.read', { n: c.read, total: s.chapters.length, facts: (s.counts?.facts ?? 0).toLocaleString() })}${c.dropped ? ` <span class="cs-dim">${t('cover.dropped', { n: c.dropped })}</span>` : ''}</p>
            ${names.all.length ? this.stripHtml(c, title) : `<p class="cs-dim">${t('cover.old')}</p>`}
            ${c.gaps.length ? `<h4>${t('cover.gaps', { n: c.gaps.length })}</h4><p>${list(c.gaps.map(title))}</p><p class="cs-dim">${t('cover.gapsHelp')}</p>` : ''}
            ${c.skipped.length ? `<h4>${t('cover.skipped', { n: c.skipped.length })}</h4>
                <ul class="cs-cover-list">${c.skipped.map(x => `<li>${esc(range(x))} <span class="cs-dim">${esc(x.why)}</span></li>`).join('')}</ul>
                <p class="cs-dim">${t('cover.skippedHelp')}</p>` : ''}
            ${c.unwritten.length && !waiting ? `<h4>${t('cover.unwritten', { n: c.unwritten.length })}</h4><p>${list(c.unwritten.map(r => r.name))}</p>
                <div class="cs-row"><button class="menu_button" data-cact="cover-retry" ${off}>${t('cover.retry')}</button></div>` : ''}
            ${c.keyless.length ? `<h4>${t('cover.keyless', { n: c.keyless.length })}</h4><p>${list(c.keyless.map(r => r.name))}</p><p class="cs-dim">${t('cover.keylessHelp')}</p>` : ''}
            ${c.left.length ? `<h4>${t('cover.left', { n: c.left.length })}</h4>
                <p class="cs-dim">${t('cover.leftHelp')}</p>
                <ul class="cs-cover-list">${left.map(r => `<li><span><b>${esc(r.name)}</b>${r.aliases.length ? ` <span class="cs-dim">${esc(r.aliases.slice(0, 2).join(t('book.sep')))}</span>` : ''}
                    <span class="cs-dim">${esc(t(`rk.${r.kind}`))}${t('comma')}${t('cover.notes', { n: r.facts.length, parts: r.chunks })}</span></span>
                    <button class="menu_button" data-cact="cover-add" data-id="${r.id}" ${off}>${t('cover.add')}</button></li>`).join('')}</ul>
                ${c.left.length > SHOW ? `<button class="cs-link cs-foldbtn" data-cact="cover-more" aria-expanded="${this.more}">${t(this.more ? 'cover.fewer' : 'cover.more', { n: Math.min(40, c.left.length) - SHOW })}</button>` : ''}` : ''}
            ${waiting && this.k.names.undo.length ? `<p class="cs-dim">${t('cover.waiting')} <button class="cs-link" data-cact="who-undo" ${off}>${t('who.undo')}</button></p>` : ''}
            ${!c.gaps.length && !c.skipped.length && !c.unwritten.length && !waiting ? `<p class="cs-good">${t('cover.all')}</p>` : ''}` };
    }

    /** One small square per chapter: how much was noted there, and what was not read. */
    stripHtml(c, title) {
        const counts = c.chapters.filter(x => x.state === 'read' && x.facts).map(x => x.facts).sort((a, b) => a - b);
        const mid = counts[Math.floor(counts.length / 2)] || 1;
        const level = (x) => (x.state !== 'read' ? x.state : !x.facts ? 0 : x.facts < mid / 2 ? 1 : x.facts < mid * 2 ? 2 : 3);
        const tip = (x) => `${title(x.i)}: ${x.state === 'out' ? t('cover.tipOut') : x.state === 'skipped' ? t('cover.tipSkipped') : t('cover.tip', { n: x.facts, used: x.used })}`;
        const levels = c.chapters.map(level); const number = levels.length <= 60; // with more the blocks are too small for a number
        const key = [[3, 'Many'], [2, 'Some'], [1, 'Few'], [0, 'None'], ['skipped', 'Skipped'], ['out', 'Out']].filter(([l]) => levels.includes(l));
        return `<div class="cs-cover" aria-hidden="true">${c.chapters.map((x, i) => `<i class="cs-c-${levels[i]}" title="${esc(tip(x))}">${number ? i + 1 : ''}</i>`).join('')}</div>
            <p class="cs-dim cs-cover-key" ${key.length < 2 ? 'hidden' : ''}>${key.map(([l, name]) => `<i class="cs-c-${l}"></i> ${t(`cover.key${name}`)}`).join(' ')}</p>`;
    }

    async onClick(btn) {
        const act = btn.dataset.cact; const s = this.k.state;
        if (act === 'cover-more') { this.more = !this.more; this.k.render(); this.k.el.querySelector('[data-cact="cover-more"]')?.focus({ preventScroll: true }); return; }
        if (this.k.working || !s) return;
        try {
            if (act === 'cover-add') await this.k.names.apply(s, { recs: this.k.names.all, changed: [Number(btn.dataset.id)], gone: [] }, undefined, { who: false });
            else if (act === 'cover-retry') { await this.k.retry(); return; }
        } catch (e) { this.k.fail(e); }
        this.k.render();
    }
}
