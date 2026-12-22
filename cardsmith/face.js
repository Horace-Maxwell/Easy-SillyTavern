// What is being made, beside the page where it is written: the character (picture, name, a line of theirs, who they are,
// and the opening as a SillyTavern chat shows it), the world, or the book. Every fact on it leads to where it was written.
import { chaptersOf, questionsOf } from './chapters.js';
import { TYPE_ORDER } from './world.js';
import { esc } from './ui.js';
import { t, chName, qLabel } from './i18n.js';

/** The answers that tell most about it, in the order they are worth knowing. */
const FACTS = {
    card: ['character.looks', 'character.want_fear', 'backstory.one_event', 'bonds.him_you', 'opening.already_happening'],
    world: ['w_rules.differences', 'w_places.list', 'w_powers.factions', 'w_people.npcs', 'w_opening.scene'],
};
const FIRST = { card: 'spark.idea', world: 'w_spark.pitch' };
const cut = (s, n) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

/** The first letter of a name, large: the face of a card without a picture. */
export const initial = (name) => [...String(name ?? '').trim()][0]?.toUpperCase() ?? '';

/** Something they say, out of the sample lines or, once there is one, the first message: 4 to 60 letters between quotes. */
export function lineOf(d) {
    for (const s of [d.answers['voice.sample_lines'], d.card?.fields?.first_mes]) {
        const m = /[“「"]([^“”「」"\n]{4,60})[”」"]/.exec(s ?? ''); if (m) return m[1];
    }
    return '';
}

/** Text the way a SillyTavern chat shows it: *actions* slanted, "speech" in the theme's quote colour, names filled in. */
export function chatText(text, { char, user }) {
    return String(text ?? '').replace(/\{\{char\}\}/gi, char).replace(/\{\{user\}\}/gi, user).split(/\n{1,}/).filter(s => s.trim())
        .map(p => `<p>${esc(p).replace(/(&quot;.+?&quot;|“[^”]+”|「[^」]+」)/g, '<q>$1</q>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<em>$1</em>')}</p>`).join('');
}
export const message = (name, html, { mine = false, art = '', attrs = '' } = {}) => `<div class="cs-msg ${mine ? 'cs-mine' : ''}" ${attrs}>
    <span class="cs-ava" aria-hidden="true">${art ? `<img src="${art}" alt="">` : esc(initial(name))}</span><div class="cs-msg-in"><b>${esc(name)}</b>${html}</div></div>`;

/** Someone about to answer. */
export const thinking = '<p class="cs-typing" aria-hidden="true"><i></i><i></i><i></i></p>';

/** The example dialogue as messages. */
function examples(text, names) {
    const out = [];
    for (const line of String(text ?? '').split('\n')) {
        if (/^\s*<START>\s*$/i.test(line)) { out.push(null); continue; }
        const m = /^\s*\{\{(char|user)\}\}\s*[:：]\s*(.*)$/i.exec(line);
        if (m) out.push({ who: m[1].toLowerCase(), text: m[2] }); else if (out.at(-1)) out.at(-1).text += `\n${line}`;
    }
    return out.filter((x, i) => x || (out[i + 1] && i));
}

export class Face {
    constructor(bible) { this.b = bible; this.look = null; this.was = {}; }
    get d() { return this.b.d; }
    get name() { return this.d.name?.trim() || t(this.b.kind === 'world' ? 'unnamed.world' : 'unnamed.card'); }
    get user() { const c = SillyTavern.getContext(); return c.standalone ? t('face.you') : c.name1 || t('face.you'); }

    html() {
        const b = this.b;
        if (b.kind === 'book') return this.bookHtml();
        if (b.kind === 'world') return this.d.world?.lore?.length ? this.indexHtml() : this.factsHtml();
        if (!this.d.card?.fields?.description) return this.factsHtml();
        const look = this.look ?? (b.last ? 'chat' : 'face');
        return `<div class="cs-switch" role="radiogroup" aria-label="${t('face.aria')}">${['face', 'chat'].map(v => `<button role="radio" data-act="look" data-v="${v}" aria-checked="${v === look}">${t(`face.${v}`)}</button>`).join('')}</div>
            ${look === 'chat' ? this.chatHtml() : this.factsHtml()}`;
    }

    // ----- who they are, from the answers -----
    factsHtml() {
        const { d, b } = this; const kind = b.kind; const a = (k) => d.answers[k]?.trim() ?? '';
        const all = questionsOf(kind); const first = FIRST[kind]; const line = kind === 'card' ? lineOf(d) : '';
        const now = {}; const fresh = (k) => { now[k] = a(k); return this.of === d && this.was[k] !== undefined && this.was[k] !== now[k] ? 'cs-fresh' : ''; };
        const none = !a(first) && !Object.values(d.answers).some(v => v?.trim());
        const html = `${a(first) ? `<button class="cs-idea ${fresh(first)}" data-act="edit" data-q="${first}" title="${t('face.edit')}">${esc(cut(a(first), 170))}</button>` : `<p class="cs-dim">${t(none ? `face.empty.${kind}` : 'face.noIdea')}</p>`}
            ${line ? `<button class="cs-line" data-act="edit" data-q="voice.sample_lines" title="${t('face.edit')}">“${esc(line)}”</button>` : ''}
            <div class="cs-facts">${FACTS[kind].map(k => `<button class="cs-fact ${a(k) ? '' : 'cs-none'} ${fresh(k)}" data-act="edit" data-q="${k}" title="${t('face.edit')}"><b>${esc(kind === 'world' ? chName(chaptersOf(kind).find(c => c.questions.some(q => q.key === k))) : qLabel(all.find(q => q.key === k)))}</b><span>${a(k) ? esc(cut(a(k).replace(/\s*\n\s*/g, ' '), 120)) : `<i class="cs-skel" aria-hidden="true"></i><span class="cs-sr">${t('face.blank')}</span>`}</span></button>`).join('')}</div>`;
        this.of = d; this.was = now;
        return html;
    }

    // ----- as the chat will look -----
    chatHtml() {
        const f = this.d.card.fields; const char = this.name; const user = this.user; const art = this.d.art ?? ''; const names = { char, user };
        const talk = examples(f.mes_example, names);
        return `<div class="cs-chat">${message(char, chatText(f.first_mes, names), { art })}</div>
            ${talk.length ? `<h4>${t('field.mes_example')}</h4><div class="cs-chat">${talk.map(x => (x ? message(x.who === 'char' ? char : user, chatText(x.text, names), { mine: x.who === 'user', art: x.who === 'char' ? art : '' }) : '<hr>')).join('')}</div>` : ''}
            <p class="cs-dim">${t('face.chatHelp')}</p>`;
    }

    // ----- a world: what its lorebook holds -----
    indexHtml() {
        const lore = this.d.world.lore;
        return `<p class="cs-dim">${t('face.entries', { n: lore.length })}</p>${TYPE_ORDER.map(type => {
            const of = lore.map((e, i) => [e, i]).filter(([e]) => e.type === type); if (!of.length) return '';
            return `<div class="cs-index"><b>${esc(t(`type.${type}`))}</b> <span class="cs-dim">${of.length}</span><p>${of.slice(0, 14).map(([e, i]) => `<button class="cs-name-chip" data-act="entry" data-i="${i}">${esc(e.comment || t('lore.new'))}</button>`).join('')}${of.length > 14 ? `<span class="cs-dim">${t('cover.andMore', { n: of.length - 14 })}</span>` : ''}</p></div>`;
        }).join('')}`;
    }

    // ----- a book: what has been found in it so far -----
    bookHtml() {
        const k = this.b.steps.book; const s = k.state;
        if (!s) return `<h4>${t('book.what')}</h4><ol class="cs-plan">${['book.what1', 'book.what2', 'book.what3'].map(x => `<li>${t(x)}</li>`).join('')}</ol>`;
        const { done, facts } = k.counts(s); const people = k.found();
        const num = (n, label) => `<div><b>${Number(n).toLocaleString()}</b><span>${label}</span></div>`;
        return `<div class="cs-nums">${num(s.chapters.length, t('face.chapters'))}${num(s.found ?? 0, t('face.names'))}${num(facts, t('face.notes'))}</div>
            ${people.length ? this.peopleHtml() : `<p class="cs-dim">${t(done ? 'face.nobody' : 'face.unread')}</p>`}`;
    }
    /** The people of the book, most spoken of first; in a finished book each is one press away from a card. */
    peopleHtml(on) {
        const k = this.b.steps.book; const s = k.state; const people = k.found(); const ready = k.finished && s.stage === 'done';
        return `<h4>${t(s.stage === 'read' ? 'face.soFar' : 'face.found')}</h4><p class="cs-people">${people.map(p => `<button class="cs-name-chip ${!this.seen || this.seen.has(p.name) ? '' : 'cs-fresh'} ${on !== undefined && p.id === on ? 'cs-on' : ''}" data-act="person" data-id="${p.id ?? ''}" ${p.id !== undefined && ready ? '' : 'disabled'}>${esc(p.name)} <span class="cs-dim">${p.n}</span></button>`).join('')}</p>${ready && on === undefined ? `<p class="cs-dim">${t('face.pick')}</p>` : ''}`;
    }
    /** Remember which names were on screen, so that the ones a new part brings in stand out. */
    drawn() { if (this.b.kind === 'book') this.seen = new Set(this.b.steps.book.found().map(p => p.name)); }
}

/** A picture the user chose, small enough to keep with the draft: at most 600 pixels wide, as a JPEG data address. */
export async function readPicture(file) {
    const img = await createImageBitmap(file); const k = Math.min(1, 600 / img.width, 1200 / img.height);
    const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(img.width * k)); cv.height = Math.max(1, Math.round(img.height * k));
    const g = cv.getContext('2d'); g.fillStyle = '#26241f'; g.fillRect(0, 0, cv.width, cv.height); // a JPEG has no transparency
    g.drawImage(img, 0, 0, cv.width, cv.height); img.close?.();
    return cv.toDataURL('image/jpeg', 0.86);
}
