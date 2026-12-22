// "Who is who" on the book page: the names that were joined into one person and the people who may be the same,
// each with what the book says, for the user to merge or split. A change writes only the entries it touches again.
import { joinedNames, maybeSame, mergeTwo, splitNames, repick } from './book.js';
import { esc } from './ui.js';
import { t } from './i18n.js';


export class NamesView {
    constructor(book) { this.k = book; this.reset(); }
    reset() { this.all = null; this.undo = []; this.hand = false; this.a = this.b = this.of = ''; this.out = new Set(); this.q = null; }

    /** Every record, also those without an entry. Kept apart from the state: it is large and seldom changes. */
    async load() {
        if (this.all || this.loading) return;
        this.loading = true;
        try { this.all = (await this.k.loadAll()) ?? []; await this.k.bookText(); } catch (e) { console.warn('[Cardsmith] names not loaded', e); this.all = []; }
        this.loading = false; this.k.render(); if (this.k.cast.want) { const id = this.k.cast.want; this.k.cast.want = ''; this.k.cast.choose(id); }
    }

    questions(s) {
        if (this.q?.recs === s.recs && this.q.who === s.who) return this.q;
        const done = new Set(s.who);
        const joined = joinedNames(s.recs).filter(q => !done.has(q.key)).sort((x, y) => x.told - y.told);
        const maybe = maybeSame(this.all, new Set(s.recs.map(r => r.id))).filter(q => !done.has(q.key));
        this.q = { recs: s.recs, who: s.who, joined, maybe };
        return this.q;
    }

    /** Pairs still to look over, for the outline; null while the records are not here yet. */
    get left() { const s = this.k.state; if (!s?.who || !s.recs || !this.all) return null; const q = this.questions(s); return q.joined.length + q.maybe.length; }

    /** The page: {title, intro, body}. */
    view(s, busy) {
        const off = busy ? 'disabled' : ''; const { joined, maybe } = this.questions(s);
        const list = (a) => esc(a.join(t('book.sep')));
        const facts = (fs) => `<ul class="cs-ev-list">${fs.map(f => this.k.factHtml(f)).join('')}</ul>`;
        const btn = (act, key, label) => `<button class="menu_button" data-cact="${act}" data-k="${esc(key)}" ${off}>${label}</button>`;
        return { title: t('who.head'), intro: t('who.help'), body: `
            ${s.unmerged ? `<p class="cs-callout">${t('who.unmerged')}</p>` : ''}
            ${!joined.length && !maybe.length && !s.unmerged ? `<p class="cs-good">${t('who.none')}</p>` : ''}
            ${joined.length ? `<h4>${t('who.joined', { n: joined.length })}</h4>${joined.map(q => `<div class="cs-who">
                <p>${t('who.isAlso', { a: `<b>${esc(q.name)}</b>`, b: `<b>${list(q.names)}</b>` })}${q.told ? '' : ` <span class="cs-warntext">${t('who.untold')}</span>`}</p>
                ${facts(q.facts)}
                <p class="cs-dim">${q.noted ? t('who.noted', { n: q.noted, b: list(q.names) }) : t('who.notedNone', { b: list(q.names) })}</p>
                <div class="cs-row">${btn('who-ok', q.key, t('who.same'))}${btn('who-split', q.key, t('who.split'))}</div>
            </div>`).join('')}` : ''}
            ${maybe.length ? `<h4>${t('who.maybe', { n: maybe.length })}</h4>${maybe.map(q => `<div class="cs-who">
                <p>${t('who.isMaybe', { a: `<b>${list([q.a.name, ...q.a.aliases.slice(0, 3)])}</b>`, b: `<b>${list([q.b.name, ...q.b.aliases.slice(0, 3)])}</b>` })}</p>
                ${facts(q.facts)}
                <div class="cs-row">${btn('who-merge', q.key, t('who.merge'))}${btn('who-ok', q.key, t('who.differ'))}</div>
            </div>`).join('')}` : ''}
            <div class="cs-row">
                <button class="cs-link cs-foldbtn" data-cact="who-hand" aria-expanded="${this.hand}">${t('who.hand')}</button>
                ${this.undo.length ? `<button class="cs-link" data-cact="who-undo" ${off}>${t('who.undo')}</button>` : ''}
            </div>
            ${this.hand ? this.handHtml(s, off) : ''}` };
    }

    /** Merge any two, or take any name away from a record. */
    handHtml(s, off) {
        const opts = (on, list) => `<option value="">…</option>${list.map(r => `<option value="${r.id}" ${String(r.id) === on ? 'selected' : ''}>${esc([r.name, ...r.aliases.slice(0, 2)].join(t('book.sep')))}</option>`).join('')}`;
        const many = s.recs.filter(r => r.aliases.length); const r = many.find(x => String(x.id) === this.of);
        const sel = (field, label, list) => `<select class="text_pole" id="cs-${field}" data-cfield="${field}" aria-label="${t(label)}" ${off}>${opts(this[field.slice(4)], list)}</select>`;
        const two = this.a && this.b && this.a !== this.b;
        return `<div class="cs-row">${t('who.handMerge')} ${sel('who-a', 'who.first', s.recs)} ${sel('who-b', 'who.second', s.recs)}
                <button class="menu_button" data-cact="who-merge2" ${off || (two ? '' : 'disabled')}>${t('who.mergeBtn')}</button></div>
            ${many.length ? `<div class="cs-row">${t('who.handSplit')} ${sel('who-of', 'who.handSplit', many)}
                ${r ? [r.name, ...r.aliases].map((n, i) => `<label class="cs-toggle"><input type="checkbox" id="cs-who-n${i}" data-cfield="who-name" data-n="${esc(n)}" ${this.out.has(n) ? 'checked' : ''} ${off}> ${esc(n)} <span class="cs-dim">(${r.facts.filter(f => f.n === n).length})</span></label>`).join('') : ''}
                <button class="menu_button" data-cact="who-split2" ${off || (r && this.out.size && this.out.size <= r.aliases.length ? '' : 'disabled')}>${t('who.splitBtn')}</button></div>
                <p class="cs-dim">${t('who.handHelp')}</p>` : ''}`;
    }

    /** One step back: everything a merge, a split or a "this is right" changes. */
    snap(s) {
        const { recs, written, revs, rev, stage, who, nextId, found, unwritten, lore } = s;
        this.undo.push({ all: this.all, s: { recs, written, revs, rev, stage, who, nextId, found, unwritten, lore } });
    }

    /** Back to before the last one. What was written since goes back too, as a newer round: a lorebook opened from it is then offered the change. */
    async back(s) {
        const u = this.undo.pop(); const was = u.s;
        if (s.lore && s.lore !== was.lore) {
            const said = (e) => JSON.stringify([e.comment, e.type, e.keys, e.content]); const now = new Map(s.lore.map(e => [e.src, said(e)]));
            const rev = (s.rev ?? 0) + 1; const other = (was.lore ?? []).filter(e => e.src !== undefined && now.get(e.src) !== said(e)).map(e => e.src);
            Object.assign(was, { rev, revs: { ...was.revs, ...Object.fromEntries(other.map(id => [id, rev])) }, lore: was.lore?.map(e => (other.includes(e.src) ? { ...e, rev } : e)) });
        }
        this.all = u.all; Object.assign(s, was); await this.k.storeAll(this.all);
    }

    /** A merge, a split, or (who: false) an entry added for something found: the entries it touches are written again. */
    async apply(s, res, newId, { who = true } = {}) {
        if (!res.changed.length) return;
        this.snap(s);
        // The user has just answered these: do not ask whether the two that were split are one, or the merged ones are.
        const keys = (recs) => joinedNames(recs.filter(r => res.changed.includes(r.id))).map(q => q.key);
        const before = new Set(keys(this.all)); const [x, y] = res.changed;
        if (who) s.who = [...s.who, ...(res.gone.length ? keys(res.recs).filter(k => !before.has(k)) : [`${x}+${y}`, `${y}+${x}`])];
        this.all = res.recs;
        s.recs = repick(res.recs, s.recs, res.changed, { chunks: s.todo.length });
        s.written = { ...s.written }; for (const id of [...res.changed, ...res.gone]) delete s.written[id];
        // A finished lorebook may be open by now: what is written from here on belongs to the next round (see diffLore).
        if (s.stage === 'done') s.rev = (s.rev ?? 0) + 1;
        s.revs = { ...s.revs }; for (const id of res.changed) s.revs[id] = s.rev ?? 0;
        if (newId !== undefined) s.nextId = newId + 1;
        s.stage = 'write'; s.found = s.recs.length;
        this.a = this.b = this.of = ''; this.out = new Set();
        await this.k.storeAll(this.all);
    }

    async onClick(btn) {
        const s = this.k.state; const act = btn.dataset.cact; const key = btn.dataset.k;
        if (act === 'who-hand') { this.hand = !this.hand; this.k.render(); return; }
        if (this.k.working || !this.all) return;
        const { joined, maybe } = this.questions(s);
        const split = (id, names) => this.apply(s, splitNames(this.all, id, names, s.nextId), s.nextId);
        const merge = (a, b) => this.apply(s, mergeTwo(this.all, a, b));
        try {
            if (act === 'who-ok') { this.snap(s); s.who = [...s.who, key]; await this.k.storeAll(); }
            else if (act === 'who-split') { const q = joined.find(x => x.key === key); await split(q.id, q.names); }
            else if (act === 'who-merge') { const q = maybe.find(x => x.key === key); await merge(q.a.id, q.b.id); }
            else if (act === 'who-merge2') await merge(Number(this.a), Number(this.b));
            else if (act === 'who-split2') await split(Number(this.of), [...this.out]);
            else if (act === 'who-undo') await this.back(s);
        } catch (e) { this.k.fail(e); }
        this.k.render();
    }

    onInput(el) {
        const f = el.dataset.cfield.slice(4);
        if (f === 'name') { if (el.checked) this.out.add(el.dataset.n); else this.out.delete(el.dataset.n); }
        else { this[f] = el.value; if (f === 'of') this.out = new Set(); }
        const id = el.id; this.k.render();
        this.k.el.querySelector(`#${id}`)?.focus({ preventScroll: true });
    }
}
