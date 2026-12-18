// In the World step, after the book was read again (or names were merged or split): every change it would make to
// the lorebook the user has open, word by word, ticked or not, and an undo once applied.
import { diffLore, applyDiff, wordDiff } from './review.js';
import { t } from './i18n.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));

export class DiffView {
    constructor(world) { this.ws = world; this.c = null; }
    get w() { return this.ws.w; }

    /** The changes for the pending reading, worked out once; quiet ones (only the record id moved) are not listed. */
    changes() {
        const p = this.w.pending;
        if (this.c?.for !== p || this.c.lore !== this.w.lore) {
            const all = diffLore(this.w.lore, p.lore, { same: p.same, rev: p.since, waiting: new Set(p.waiting ?? []) });
            this.c = { for: p, lore: this.w.lore, all, list: all.filter(c => !c.quiet) };
        }
        return this.c.list;
    }

    /** The entries were edited by hand: work the changes out again, so a tick never stands for an edit just made. */
    forget() { this.c = null; }

    html(busy) {
        const w = this.w; const off = busy ? 'disabled' : '';
        if (!w.pending) {
            return w.undoDiff ? `<p class="cs-notice" role="status">${w.undoDiff.drop ? t('diff.dropped') : t('diff.applied', w.undoDiff.n)} <button class="cs-link" data-cact="diff-undo" ${off}>${t('diff.undo')}</button></p>` : '';
        }
        const list = this.changes(); const n = { add: 0, change: 0, remove: 0 }; for (const c of list) n[c.kind]++;
        const edited = list.filter(c => c.old?.mine).length;
        return `<section class="cs-step cs-current" id="cs-diff">
            <h4>${t(this.w.pending.same ? 'diff.headSame' : 'diff.head')}</h4>
            ${list.length ? `<p>${t('diff.intro', n)}${edited ? ` <span class="cs-error">${t('diff.edited', { n: edited })}</span>` : ''}</p>
                <div class="cs-row">
                    <button class="menu_button cs-primary" data-cact="diff-apply" ${off}>${t('diff.apply', { n: list.filter(c => c.on).length })}</button>
                    <button class="menu_button" data-cact="diff-drop" ${off}>${t('diff.drop')}</button>
                    <button class="cs-link" data-cact="diff-all" ${off}>${t(list.every(c => c.on) ? 'diff.none' : 'diff.all')}</button>
                </div>
                <ul class="cs-diff">${list.map((c, i) => this.itemHtml(c, i, off)).join('')}</ul>`
            : `<p>${t('diff.nothing')}</p><div class="cs-row"><button class="menu_button cs-primary" data-cact="diff-apply" ${off}>${t('diff.ok')}</button></div>`}
        </section>`;
    }

    itemHtml(c, i, off) {
        const e = c.old ?? c.new;
        const body = c.kind === 'change' ? wordDiff(c.old.content, c.new.content).map(p => (p.op === 'same' ? esc(p.s) : `<${p.op}>${esc(p.s)}</${p.op}>`)).join('')
            : c.kind === 'add' ? `<ins>${esc(c.new.content)}</ins>` : `<del>${esc(c.old.content)}</del>`;
        const keys = c.kind === 'change' && c.old.keys.join(', ') !== c.new.keys.join(', ') ? `<p class="cs-dim">${t('diff.keys', { a: esc(c.old.keys.join(', ') || '—'), b: esc(c.new.keys.join(', ') || '—') })}</p>` : '';
        const name = c.kind === 'change' && c.old.comment !== c.new.comment ? `${esc(c.old.comment)} → ${esc(c.new.comment)}` : esc(e.comment);
        return `<li class="cs-diff-${c.kind}">
            <label class="cs-toggle"><input type="checkbox" id="cs-diff-${i}" data-lore="diff" data-n="${i}" ${c.on ? 'checked' : ''} ${off}>
                <b>${t(`diff.${c.kind}`)}</b> ${name} <span class="cs-dim">${esc(t(`type.${e.type}`))}</span></label>
            ${c.old?.mine ? `<span class="cs-error">${t('diff.mine')}</span>` : ''}
            ${keys}<div class="cs-diff-text">${body}</div>
        </li>`;
    }

    onClick(btn) {
        const act = btn.dataset.cact; const w = this.w;
        if (act === 'diff-undo') {
            if (w.undoDiff.dirty && !window.confirm(t('diff.undoConfirm'))) return;
            Object.assign(w, w.undoDiff.was); delete w.undoDiff; this.c = null; this.ws.save(); this.ws.render(); return;
        }
        if (!w.pending) return;
        const list = this.changes();
        if (act === 'diff-all') { const on = !list.every(c => c.on); for (const c of list) c.on = on; }
        else if (act === 'diff-apply' || act === 'diff-drop') {
            const p = w.pending; const drop = act === 'diff-drop';
            // Kept as it is, the lorebook still answers to this reading (applyDiff points its entries at it): the next
            // change is measured from here.
            const take = drop ? this.c.all.map(c => ({ ...c, on: false })) : this.c.all;
            const n = { add: 0, change: 0, remove: 0 }; for (const c of take) if (c.on && !c.quiet) n[c.kind]++;
            w.undoDiff = { was: structuredClone({ lore: w.lore, bookId: w.bookId, bookRev: w.bookRev, book: w.book, pending: p, edited: w.edited }), n, drop, dirty: false };
            w.lore = applyDiff(w.lore, take); Object.assign(w, { bookId: p.id, bookRev: p.rev, book: p.title }); delete w.pending;
            if (take.some(c => c.on && !c.quiet)) w.edited = true;
            this.c = null; this.ws.save();
        }
        this.ws.render();
        this.ws.el.querySelector('#cs-diff, .cs-lorelist')?.scrollIntoView({ block: 'nearest' });
    }

    onInput(el) {
        const c = this.changes()[Number(el.dataset.n)]; if (!c) return;
        c.on = el.checked; this.ws.render();
    }
}
