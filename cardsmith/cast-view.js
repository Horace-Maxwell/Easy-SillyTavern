// "Make a character card" on the finished book page: pick where the story opens, a person, and who the player is.
// Three model calls (a fourth for what the book reveals later) turn the book's notes and the person's own lines into
// Story Bible answers, which open as the character card draft; from there on it is a card like any other.
import { castAt, lateNames, linesOf, sureLines, pickLines, linesPrompt, readLines, linesAnswer, sceneBefore, castNotes, personPrompt, stagePrompt, secretPrompt, laterNotes, readCast, castLore, proposed } from './cast.js';
import { occurs } from './checks.js';
import { questionByKey } from './model.js';
import { esc, loading } from './ui.js';
import { t } from './i18n.js';

const SHOW = 80;       // people in the list
const cut = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);

export class CastView {
    constructor(book) { this.k = book; this.reset(); }
    reset() { this.until = null; this.who = ''; this.name = ''; this.you = ''; this.join = false; this.secret = false; this.on = false; this.notice = ''; this.c = null; this.got = null; }

    /** Every record when they are kept, else those with an entry. */
    recs(s) { return this.k.names.all?.length ? this.k.names.all : s.recs; }

    /** The people at the chosen chapter; worked out again only when the chapter or the records change. */
    cast(s) {
        const recs = this.recs(s); const last = s.cutoff - 1; const text = this.k.text;
        // Notes made before 1.5 do not say which name they were made under: identities the book has not given away
        // cannot be told apart, so only the end of the book is offered.
        const old = !recs.some(r => r.facts.some(f => f.n));
        const until = old ? last : Math.min(last, Math.max((s.from ?? 1) - 1, this.until ?? last));
        if (this.c?.recs === recs && this.c.until === until) return this.c;
        const end = s.chapters[until].end; const before = text?.slice(0, end) ?? '';
        const people = castAt(recs, until, n => !text || occurs(before, n)).slice(0, SHOW);
        this.c = { recs, until, old, last, people, end, lines: new Map() };
        return this.c;
    }

    /** The chosen person, with the notes on an identity kept apart when the user joined them; and who the player is. */
    chosen(c) {
        // Another chapter may tell people apart who were one, or the other way round: stay with the name that was chosen.
        const id = this.who.split(':')[0]; const same = this.name ? c.people.filter(p => String(p.id) === id) : [];
        const pick = c.people.find(p => p.key === this.who && (!this.name || p.names.includes(this.name))) ?? same.find(p => p.names.includes(this.name)) ?? c.people.find(p => p.key === this.who) ?? c.people[0];
        if (!pick) return {};
        const rest = this.join ? c.people.filter(p => p.id === pick.id && p !== pick) : [];
        const who = rest.length ? { ...pick, names: [...pick.names, ...rest.flatMap(p => p.names)], facts: [...pick.facts, ...rest.flatMap(p => p.facts)].sort((a, b) => a.ch - b.ch), apart: [] } : pick;
        const you = c.people.find(p => p.key === this.you && p.id !== who.id) ?? null;
        return { who, you, gone: this.name && !same.length ? this.name : '' };
    }

    /** What was answered before an error or Stop is not asked again for the same choice. */
    key(s, c, who, you) { return JSON.stringify([s.id, s.rev, c.until, who.names, you?.key ?? '', c.recs.length]); }

    /** Chapter titles start again in every volume: a title used twice gets its place in the book. */
    title(s, i) { const x = s.chapters[i]?.title; return !x ? `#${i + 1}` : s.chapters.some((o, k) => k !== i && o.title === x) ? `${x} (#${i + 1})` : x; }

    lines(s, c, who) {
        const key = who.names.join('|');
        if (!c.lines.has(key)) c.lines.set(key, this.k.text ? linesOf(this.k.text, { names: who.names, others: c.people.flatMap(p => p.names), chapters: s.chapters, from: (s.from ?? 1) - 1, until: c.until }) : []);
        return c.lines.get(key);
    }

    /** The page: {title, intro, body, right}. */
    view(s, busy) {
        const c = this.cast(s); const title = t('cast.head');
        if (!c.people.length) return { title, body: `<p>${t('cast.nobody')}</p>` };
        const { who, you, gone } = this.chosen(c); const off = busy ? 'disabled' : ''; const lines = this.lines(s, c, who);
        const sep = t('book.sep');
        const people = (on, list) => list.map(p => `<option value="${esc(p.key)}" ${p.key === on ? 'selected' : ''}>${esc(t('cast.opt', { names: p.names.slice(0, 3).join(sep), n: p.facts.length }))}</option>`).join('');
        const chapters = s.chapters.map((x, i) => (i >= (s.from ?? 1) - 1 && i <= c.last && (!c.old || i === c.last) ? `<option value="${i}" ${i === c.until ? 'selected' : ''}>${esc(this.title(s, i))}</option>` : '')).join('');
        const apart = c.people.find(p => p.key === who.key).apart; const secret = who.later && c.until < c.last;
        const pick = (id, label, options, help = '') => `<div class="cs-pick"><label for="cs-cast-${id}">${label}</label><select class="text_pole" id="cs-cast-${id}" data-cfield="cast-${id}" ${off}>${options}</select>${help ? `<p class="cs-hint">${help}</p>` : ''}</div>`;
        const calls = t('cast.calls', { n: 2 + (lines.length ? 1 : 0) + (this.secret && secret ? 1 : 0) });
        return {
            title, intro: t('cast.help'),
            body: `${this.notice ? `<p class="cs-notice" role="alert">${this.notice}</p>` : ''}${this.on ? loading(this.k.working) : ''}
                ${pick('who', t('cast.who'), people(who.key, c.people), `${t('cast.found', { name: esc(who.name), n: who.facts.length, lines: lines.length })}${who.facts.length < 5 ? ` <span class="cs-warntext">${t('cast.few')}</span>` : ''}${gone ? ` <span class="cs-warntext">${t('cast.gone', { name: esc(gone), now: esc(who.name) })}</span>` : ''}`)}
                ${apart.length ? `<label class="cs-toggle"><input type="checkbox" id="cs-cast-join" data-cfield="cast-join" ${this.join ? 'checked' : ''} ${off}> <span>${t('cast.join', { a: esc(who.name), b: esc(apart.flatMap(q => q.names).slice(0, 4).join(sep)), n: apart.reduce((n, q) => n + q.n, 0) })}</span></label>` : ''}
                ${pick('until', t('cast.until'), chapters, t(c.old ? 'cast.old' : 'cast.untilHelp'))}
                ${secret ? `<label class="cs-toggle"><input type="checkbox" id="cs-cast-secret" data-cfield="cast-secret" ${this.secret ? 'checked' : ''} ${off}> <span>${t('cast.secret', { name: esc(who.name) })}</span></label>` : ''}
                ${pick('you', t('cast.you'), `<option value="">${t('cast.new')}</option>${people(you?.key, c.people.filter(p => p.id !== who.id))}`)}`,
            aside: this.personHtml(who, lines) + (this.k.b.wide ? this.k.b.face.peopleHtml(who.id) : ''),
            right: `<span class="cs-dim">${calls}</span><button class="menu_button cs-primary" data-cact="cast-run" ${off}>${t(this.got?.person && this.got.key === this.key(s, c, who, you) ? 'cast.again' : 'cast.run', { name: esc(who.name) })}</button>`,
        };
    }

    /** The person as the book has them, beside the choices: a few lines of theirs, and what is told of them. */
    personHtml(who, lines) {
        const sure = lines.filter(l => l.score === 3 && l.text.length <= 60); const full = sure.filter(l => l.text.length >= 9); const said = full.length > 2 ? full : sure; // a bare name or a yes says little
        const some = [0.15, 0.5, 0.85].map(x => said[Math.floor(x * said.length)]).filter((l, i, a) => l && a.indexOf(l) === i);
        const told = who.facts.filter(f => f.text.length <= 90); const facts = [...new Set([0, 0.2, 0.4, 0.6, 0.8].map(x => told[Math.floor(x * told.length)]).filter(Boolean))];
        return `<section class="cs-person"><p class="cs-person-name"><b>${esc(who.name)}</b>${who.names.length > 1 ? ` <span class="cs-dim">${esc(who.names.slice(1, 5).join(t('book.sep')))}</span>` : ''}</p>
            ${some.length ? `<h4>${t('cast.says')}</h4>${some.map(l => `<p class="cs-said">“${esc(l.text)}”</p>`).join('')}` : ''}
            ${facts.length ? `<h4>${t('cast.knows')}</h4><ul class="cs-told">${facts.map(f => `<li>${esc(f.text)}</li>`).join('')}</ul>` : ''}</section>`;
    }

    /** A name on the panel beside the page: open the people page on them. */
    choose(id) {
        const k = this.k; if (k.working || k.state?.stage !== 'done') return;
        k.page = 2; k.b.renderChapter(); if (!k.names.all) { this.want = id; return; }
        const p = this.cast(k.state).people.find(x => String(x.id) === String(id)); if (p) { this.who = p.key; this.name = p.name; this.join = false; k.render(); }
        k.b.moved();
    }

    async run() {
        const k = this.k; const s = k.state; if (k.working || s?.stage !== 'done' || !k.b.mayReplaceCard()) return;
        const c = this.cast(s); const { who, you } = this.chosen(c); if (!who) return;
        k.ctl = new AbortController(); const signal = k.ctl.signal; const startedAt = Date.now();
        this.on = true; this.notice = ''; let failed = null;
        const tick = setInterval(() => { const el = k.el?.querySelector('.cs-elapsed'); if (el) el.textContent = `${Math.round((Date.now() - startedAt) / 1000)}s`; }, 1000);
        const step = (key) => { k.working = t(key, { name: who.name }); k.render(); };
        const chapterTitle = (i) => this.title(s, i); const chapter = chapterTitle(c.until); const key = this.key(s, c, who, you);
        if (this.got?.key !== key) this.got = { key };
        const got = this.got; const once = async (name, fn) => { got[name] ??= await fn(); if (signal.aborted) throw new Error('Stopped.'); return got[name]; };
        try {
            step('cast.step.lines');
            const text = await k.bookText(); const late = text ? lateNames(c.recs, text, c.end) : [];
            const notes = castNotes({ who, you, recs: c.recs, until: c.until, late });
            const shown = pickLines(this.lines(s, c, who));
            let unpicked = false; // the call failed: the lines the text itself gives to them stand in, and the user is told
            const picked = !shown.length ? [] : await once('lines', () => k.ask(linesPrompt({ name: who.name, names: who.names, lines: shown, chapterTitle }), raw => readLines(raw, shown), signal)).catch(e => {
                if (signal.aborted || k.fatal(e)) throw e;
                console.warn('[Cardsmith] lines not picked', e); unpicked = true; return sureLines(shown);
            });
            const said = linesAnswer(picked);
            step('cast.step.person');
            const person = await once('person', () => { const p = personPrompt({ who, notes, lines: said, chapter, chapterTitle }); return k.ask(p, raw => readCast(raw, p, late), signal); });
            const all = { ...person.answers }; let hidden = null;
            if (this.secret && who.later && c.until < c.last) {
                step('cast.step.secret');
                hidden = await once('secret', () => { const p = secretPrompt({ who, notes, later: laterNotes(c.recs.find(r => r.id === who.id), c.until), chapter, chapterTitle }); return k.ask(p, raw => readCast(raw, p, [], { empty: true }), signal); });
            }
            step('cast.step.stage');
            const told = Object.entries(all).map(([q, a]) => `- ${questionByKey(q).label}: ${a.text}`).join('\n');
            const scene = text ? sceneBefore(text, { names: who.names, others: c.people.flatMap(p => p.names), chapters: s.chapters, from: (s.from ?? 1) - 1, until: c.until }) : null;
            const stage = await once('stage', () => { const p = stagePrompt({ who, you, notes, scene, person: told, chapter, chapterTitle }); return k.ask(p, raw => readCast(raw, p, late), signal); });
            Object.assign(all, stage.answers);
            const reveal = hidden?.answers['backstory.secret'];
            if (reveal) all['backstory.secret'] = { text: [reveal.text, all['backstory.secret']?.text].filter(Boolean).join('\n'), facts: [...reveal.facts, ...(all['backstory.secret']?.facts ?? [])] };
            this.finish(s, c, { who, you, all, picked, unpicked, said, text, chapter, late: late.filter(n => !reveal?.text.includes(n)), leaked: [...person.leaked, ...stage.leaked] });
        } catch (e) { failed = e; } finally {
            clearInterval(tick); k.working = ''; this.on = false;
            if (failed) { const stopped = signal.aborted || failed?.message === 'Stopped.'; k.fail(failed); this.notice = stopped ? t('stopped') : k.notice; k.notice = ''; k.render(); }
        }
    }

    /** The answers become the card draft, each with what it rests on. */
    finish(s, c, { who, you, all, picked, unpicked, said, text, chapter, late, leaked }) {
        const title = (i) => this.title(s, i);
        const quote = (at) => (text && at ? cut(text.slice(at[0], at[1]).replace(/\s*\n\s*/g, ' '), 140) : undefined);
        const answers = {}; const ai = {}; const src = {};
        for (const [q, a] of Object.entries(all)) {
            answers[q] = a.text;
            if (a.facts.length) src[q] = a.facts.map(f => ({ ch: title(f.ch ?? 0), text: f.text, ...(f.at ? { quote: quote(f.at) } : {}) }));
            if (proposed(q, a.facts)) ai[q] = true;
        }
        if (said) { answers['voice.sample_lines'] = said; src['voice.sample_lines'] = picked.map(({ line }) => ({ ch: title(line.ch), text: line.text, quote: cut(line.para, 180) })); }
        // The book's own entries fit only a card that opens where the reading ends: they tell how things stand there.
        const w = this.k.b.s.world?.world; const lore = w?.source === 'book' && w.bookId === s.id && w.bookRev === (s.rev ?? 0) && w.lore?.length ? w.lore : s.lore;
        const whole = c.until === c.last && !who.apart.length;
        const n = Object.keys(answers).length; const own = Object.keys(answers).filter(q => !ai[q]).length;
        this.k.working = ''; this.on = false; this.got = null; // openBookCard leaves this page, which it may not while something runs
        this.k.b.openBookCard({
            name: who.name, answers, ai, src,
            book: { id: s.id, title: s.title, chapter, late: late.slice(0, 300), ...(you ? { you: you.name } : {}), ...(whole ? { lore: castLore(lore, c.recs, { who, you }) } : {}) },
            note: `${t('cast.done', { name: esc(who.name), n, own, ai: n - own })}${leaked.length ? ` ${t('cast.leaked', { n: leaked.length })}` : ''}${unpicked ? ` ${t(said ? 'cast.unpicked' : 'cast.noLines')}` : ''}${you ? ` ${t('cast.persona', { name: esc(you.name) })}` : ''}`,
        });
    }

    onClick(btn) { if (btn.dataset.cact === 'cast-run') this.run(); }

    onInput(el) {
        const f = el.dataset.cfield.slice(5);
        if (f === 'until' && !this.name) { const { who } = this.chosen(this.cast(this.k.state)); if (who) { this.who = who.key; this.name = who.name; } }
        if (f === 'join' || f === 'secret') this[f] = el.checked;
        else if (f === 'until') this.until = Number(el.value);
        else this[f] = el.value;
        if (f === 'who') this.name = this.cast(this.k.state).people.find(p => p.key === el.value)?.name ?? '';
        if (f === 'until' || f === 'who') this.join = false;
        this.notice = ''; this.k.render(); this.k.el.querySelector(`#${el.id}`)?.focus({ preventScroll: true });
    }
}
