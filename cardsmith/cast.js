// A character card for a person of the book: what the book says about them up to the chapter where the story opens,
// their own lines out of the text, and the prompts that turn both into Story Bible answers. Pure functions.
//
// Three things are done in code and not left to the model:
// - nothing after the chosen chapter is ever sent, and an answer that names someone the book has not named yet is dropped;
// - sample lines are copied from the book: the model only picks their numbers;
// - every answer says which notes it rests on; one that rests on none is marked as the model's own suggestion.
import { TELLS, namer, sides, spread, trueName } from './book.js';
import { hasCjk } from './card.js';
import { lateIn, occurs } from './checks.js';
import { questionByKey, readJson } from './model.js';

const uniq = (a) => [...new Set(a)];
const upTo = (facts, until) => facts.filter(f => (f.ch ?? 0) <= until);

// ---------- who can be made into a card, as far as the book has got ----------

/**
 * The people at the end of chapter `until` (0-based), most mentioned first. Someone whose other identity the book has
 * not given away by then is two people here, each with only what was noted under their own name.
 * known(name): whether the book has used this name by then; a name it has not is never shown.
 * @returns {{key: string, id: number, name: string, names: string[], facts: object[], later: number, apart: {names: string[], n: number}[]}[]}
 * later: how many notes about them come after; apart: the identities kept separate, as said above.
 */
export function castAt(recs, until, known = () => true) {
    const out = []; const whole = recs.every(r => r.facts.every(f => (f.ch ?? 0) <= until)); // by the end everything is out
    for (const r of recs) {
        if (r.kind !== 'person') continue;
        const facts = upTo(r.facts, until); if (!facts.length) continue;
        const groups = whole ? [[r.name, ...r.aliases]] : sides(r, until);
        const parts = groups.map(all => ({ all, names: all.filter(known), own: facts.filter(f => (all.includes(f.n) || (all === groups[0] && !groups.some(g => g.includes(f.n))))) }));
        const shown = parts.filter(p => p.names.length);
        // Noted under a name the book uses only later on: about the one the note itself names, else about nobody yet.
        for (const p of parts) if (!p.names.length) for (const f of p.own) { const to = shown.filter(o => o.names.some(n => occurs(f.text, n))); if (to.length === 1) to[0].own = [...to[0].own, f].sort((a, b) => (a.ch ?? 0) - (b.ch ?? 0)); }
        const used = (p, n) => p.own.filter(f => f.n === n).length;
        for (const p of shown) p.names.sort((a, b) => (b === r.name) - (a === r.name) || used(p, b) - used(p, a));
        const real = shown.filter(p => p.own.length);
        for (const p of real) {
            out.push({ key: p.all.includes(r.name) ? String(r.id) : `${r.id}:${p.all[0]}`, id: r.id, name: p.names[0], names: p.names, facts: p.own, later: r.facts.length - facts.length,
                apart: real.filter(o => o !== p).map(o => ({ names: o.names, n: o.own.length })) });
        }
    }
    return out.sort((a, b) => b.facts.length - a.facts.length);
}

/**
 * Names the book uses only after `end` (an offset in the text): a card that opens before that must not know them.
 * Only what is sure to be a name: an everyday word (鱼汤, 皇宫, 提灯人) proves nothing.
 */
export function lateNames(recs, text, end) {
    const before = text.slice(0, end); const after = text.slice(end); const out = [];
    for (const r of recs.slice(0, 600)) {
        if (!['person', 'place', 'faction'].includes(r.kind) && !(r.kind === 'item' && r.name.length > 2)) continue;
        for (const n of [r.name, ...r.aliases]) if (!occurs(before, n) && occurs(after, n) && trueName(n, r.kind, text)) out.push(n);
    }
    return uniq(out);
}

// ---------- their own lines, copied from the text ----------

const PAIRS = [['“', '”'], ['「', '」'], ['『', '』'], ['"', '"'], ['‘', '’'], ["'", "'"]];
const SAYS = /[说說问問答喊叫骂罵笑叹嘆歎嚷吼嘱囑劝勸](?![题題])|(?<![知味街河])道(?![路理士长長观觀])|开口|開口|低声|低聲|接话|接過話|接过话|\b(?:said|says|asked|replied|answered|whispered|muttered|cried|shouted|called|added|murmured|snapped|sighed|told|went on)\b/i;
// The name after one of these is who is spoken to. "asked Tom" right behind a line is Tom asking; "she asked Tom" is not.
const TO = /(?:对|對|向|跟|和|与|與|朝|冲|衝|问|問|叫|看着|看著|望着|望著|盯着|盯著|告诉|告訴|\b(?:to|at|with|for)|\w\s+(?:told|asked))\s*$/i;
const HE = /^[\s\p{P}]*(?:[他她它]|(?:he|she|they|it)\b)/iu;
const STOP = /[。！？!?…]|\.(?=\s|$)/;
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Where these people are named in a text. The longest name wins, so 沈白露 is not 沈白; and Latin names count only as
 * they are written, so "will" is not Will.
 * @returns {(text: string) => {at: number, end: number, mine: boolean}[]}
 */
export function spotter(mine, others = []) {
    const own = new Set(mine); const all = uniq([...mine, ...others]).filter(n => n?.length >= 2).sort((a, b) => b.length - a.length);
    if (!all.length) return () => [];
    const re = new RegExp(all.map(n => (hasCjk(n) ? escRe(n) : `(?<![\\p{L}\\p{N}])${escRe(n)}(?![\\p{L}\\p{N}])`)).join('|'), 'gu');
    return (text) => [...text.matchAll(re)].map(m => ({ at: m.index, end: m.index + m[0].length, mine: own.has(m[0]) }));
}

// 'I can't,' she said: opens where no letter stands before it, closes where none follows.
const STRAIGHT = /(?<![\p{L}\p{N}'])'(?=[\p{Lu}\p{N}“"….—-])((?:[^'\n]|'(?=\p{L})){1,300}?[,.!?…—-])'(?!\p{L})/gu;
/** Which quotation marks this book puts around speech: the pair used most. */
function marks(text) {
    const n = PAIRS.map(([o]) => text.split(o).length - 1); n[3] /= 2;
    n[5] = (text.match(STRAIGHT) ?? []).length; // most of these are apostrophes: only whole lines of speech count
    return PAIRS[n.indexOf(Math.max(...n))];
}

/**
 * Lines this person may be saying. score 3: the text says so right beside the line; 2: nobody else is named in the
 * paragraph; 1: only somebody close by, for the model to decide.
 * others: the names of everybody else. @returns {{text, at: [number, number], ch: number, score: number, para: string, prev: string}[]}
 */
export function linesOf(text, { names, others = [], chapters, from = 0, until }) {
    const start = chapters[from]?.start ?? 0; const end = chapters[until]?.end ?? text.length;
    const body = text.slice(start, end); const [o, c] = marks(body); const cjk = hasCjk(body.slice(0, 2000));
    // ’ is also an apostrophe: it closes a line only where no letter follows.
    const quoted = o === '‘' ? /‘((?:[^‘’\n]|’(?=\p{L})){1,300})’(?!\p{L})/gu : o === "'" ? STRAIGHT : new RegExp(`${o}([^${o}${c}\\n]{1,300})${c}`, 'gu');
    const rest = uniq(others).filter(n => !names.includes(n)); const near2 = (n) => names.some(m => n.includes(m));
    const spot = spotter(names, [...rest.filter(near2), ...rest.filter(n => !near2(n)).slice(0, 300)]);
    const me = (s) => spot(s).some(h => h.mine); const them = (s) => spot(s).some(h => !h.mine);
    /** Whose words this piece of narration announces: 'me', 'them', 'he' (a pronoun) or null. */
    const subject = (s) => {
        let to = false;
        for (const h of spot(s)) {
            if (/^(?:的(?![声聲语語嗓话話])|['’]s\b(?! voice))/.test(s.slice(h.end))) continue; // 陆舟的妹妹 is not 陆舟
            if (TO.test(s.slice(0, h.at))) { to ||= h.mine; continue; }
            return h.mine && !HE.test(s) ? 'me' : 'them'; // 她看了陆舟一眼 is her, and not 陆舟
        }
        return to ? 'them' : HE.test(s) ? 'he' : null;
    };
    const parts = (s) => s.split(/(?<=[，,；;])/).filter(x => /[\p{L}\p{N}]/u.test(x));
    /** Before a line the nearest subject counts (陆舟起身，沈秋问：), after it the first. */
    const before = (s) => parts(s).reverse().reduce((w, x) => w ?? subject(x), null);
    const after = (s) => parts(s).reduce((w, x) => w ?? subject(x), null);
    const max = cjk ? 110 : 260;
    const paras = []; let at = start;
    for (const line of body.split('\n')) { if (line.trim()) paras.push({ at, line }); at += line.length + 1; }
    let ch = from; const out = []; let near = 0; // how many paragraphs since this person was named in the narration
    paras.forEach((p, i) => {
        while (ch < until && p.at >= chapters[ch].end) ch++;
        if (!p.line.includes(o)) { near = me(p.line) ? 1 : near ? near + 1 : 0; return; }
        const said = [...p.line.matchAll(quoted)].map(m => ({ a: m.index, z: m.index + m[0].length, text: m[1].trim() }))
            // “三不渡” inside a sentence is a term, not speech: speech ends like a sentence, or follows a colon.
            .filter(s => /[。！？!?…—～~，,.;；]$/.test(s.text) || /[：:]\s*$/.test(p.line.slice(0, s.a)));
        const plain = said.reduceRight((l, s) => l.slice(0, s.a) + ' ' + l.slice(s.z), p.line);
        const here = me(plain); const someone = (here || (near && near <= 2)) && them(plain);
        let open2 = null; let last = 0; // the line before, when it may go on; and how sure it was
        said.forEach((s, k) => {
            const pre = p.line.slice(said[k - 1]?.z ?? 0, s.a).trim(); const post = p.line.slice(s.z, said[k + 1]?.a ?? p.line.length).trim();
            const lead = pre.split(STOP).at(-1).trim(); const tag = post.split(STOP)[0].trim().slice(0, cjk ? 40 : 90);
            const announced = /[：:]$/.test(lead);
            // “这条河，”陆师傅说，“我撑了十年。” is one line; “你先上船，”她摇头，“我不上。” is two people.
            const by = k ? before(pre) : null;
            if (open2 && open2.text.length + s.text.length <= max && !STOP.test(pre) && (by === 'me' || pre.length <= (cjk ? 16 : 48)) && by !== 'them' && !(by === 'he' && open2.led)
                && (/[，,]$/.test(open2.text) || /[，,：:]$/.test(pre))) { open2.text += (hasCjk(s.text) ? '' : ' ') + s.text; open2.at[1] = p.at + s.z - 1; return; }
            open2 = null;
            // Behind a line, a tag with a full stop, and the next line right after it: the same person goes on.
            const goesOn = k > 0 && !lead && SAYS.test(pre) && pre.split(STOP).filter(x => x.trim()).length === 1;
            const toNext = /[：:]$/.test(tag); // it announces the line that follows, and says little about this one
            const behind = SAYS.test(tag) ? after(tag) : null;
            const who = announced ? before(lead) : (toNext ? (behind === 'me' ? null : behind === 'them' ? null : behind) : behind) ?? (SAYS.test(lead) ? before(lead) : null);
            const alone = here && !someone;
            const score = goesOn ? last : who === 'me' ? 3 : who === 'them' ? 0 : who === 'he' || (k > 0 && HE.test(lead)) ? (alone && k === 0 ? 2 : here || (near && near <= 2) ? 1 : 0)
                : alone ? 2 : here ? 1 : !someone && near && near <= 2 ? 1 : 0;
            last = score;
            if (!score || s.text.length > max) return;
            const line = { text: s.text, at: [p.at + s.a + 1, p.at + s.z - 1], ch, score, para: p.line.trim(), prev: paras[i - 1]?.line.trim() ?? '', led: announced || (who !== null && !behind) };
            out.push(line); open2 = line;
        });
        near = here ? 1 : near ? near + 1 : 0;
    });
    const seen = new Set();
    return out.map(({ led, ...l }) => l).filter(l => { const k = l.text.replace(/[\s\p{P}]/gu, ''); if (k.length < (hasCjk(k) ? 3 : 8) || seen.has(k)) return false; seen.add(k); return true; });
}

const evenly = (list, n) => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.floor((i + 0.5) * list.length / n)]));
/** At most n lines to show the model, from all over the book, the surest first. */
export function pickLines(lines, n = 36) {
    const sure = lines.filter(l => l.score === 3); const likely = lines.filter(l => l.score === 2); const maybe = lines.filter(l => l.score === 1);
    const out = evenly(sure, n); for (const more of [likely, maybe]) if (out.length < n) out.push(...evenly(more, more === maybe ? Math.min(n - out.length, 14) : n - out.length));
    return out.sort((a, b) => a.at[0] - b.at[0]);
}

/** Without the model: a few lines the text itself gives to this person, as linesPrompt would have them picked. */
export const sureLines = (lines, n = 6) => evenly(lines.filter(l => l.score === 3), n).map(line => ({ line, when: '' }));

const cut = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);

export function linesPrompt({ name, names, lines, chapterTitle }) {
    const user = [
        'TASK: book_lines',
        `PERSON: ${name}${names.length > 1 ? ` (also called ${names.filter(n => n !== name).slice(0, 6).join(', ')})` : ''}`,
        'Below are numbered lines of speech from a book, each with the paragraph it stands in and the end of the one before.',
        'LINES:',
        ...lines.map((l, i) => `${i + 1}. (${chapterTitle(l.ch)}) "${l.text}"\n   before: ${l.prev.slice(-90) || '-'}\n   paragraph: ${cut(l.para, 220)}`),
        '',
        `Pick 5 to 8 lines that ${name} says and that together show best how ${name} talks: meeting someone, refusing, annoyed, being kind, speaking of what matters to them. No two alike. Leave out lines that only carry the plot, and every line somebody else says; when you cannot tell who speaks, leave it out. Fewer is fine; an empty list if ${name} never speaks.`,
        '"when": in at most eight words, in the language of the lines, the situation in which such a line is said ("when refusing", 拒绝别人时).',
        'Reply exactly in this shape: {"lines":[{"n":3,"when":"…"}]}',
    ].join('\n');
    return { system: 'You find out who is speaking in a passage. Reply with one JSON object and nothing else.', user, maxTokens: 900, temperature: 0 };
}

/** @returns {{line: object, when: string}[]} */
export function readLines(raw, lines) {
    const j = readJson(raw, { list: true }); const seen = new Set();
    const list = Array.isArray(j) ? j[0]?.lines ?? j : j.lines;
    if (!Array.isArray(list)) throw new Error('The model did not reply with JSON.');
    return list.flatMap(x => {
        const n = Number(x?.n ?? x); if (!lines[n - 1] || seen.has(n)) return [];
        seen.add(n); return [{ line: lines[n - 1], when: typeof x?.when === 'string' ? x.when.trim().replace(/[：:。.]+$/, '').slice(0, 40) : '' }];
    }).slice(0, 8);
}

/** The answer to "Sample lines": word for word from the book. */
export const linesAnswer = (picked) => picked.map(({ line, when }) => (hasCjk(line.text) ? `${when ? `${when}：` : ''}“${line.text}”` : `${when ? `${when}: ` : ''}"${line.text}"`)).join('\n');

// ---------- the evidence ----------

/** The last passage with this person in it before the story opens: where things stand, and how the book sounds. */
export function sceneBefore(text, { names, others = [], chapters, from = 0, until }) {
    const start = chapters[from]?.start ?? 0; const end = chapters[until]?.end ?? text.length;
    const spot = spotter(names, others.filter(n => !names.includes(n) && names.some(m => n.includes(m)))); let last = -1;
    for (let z = end; z > start && last < 0; z -= 50000) { const a = Math.max(start, z - 50050); const hit = spot(text.slice(a, z)).filter(h => h.mine).at(-1); if (hit) last = a + hit.at; }
    if (!(last >= start)) return null;
    const room = hasCjk(text.slice(last, last + 200)) ? 1000 : 2400;
    let z = Math.min(end, last + Math.round(room * 0.3)); let a = Math.max(start, z - room);
    const nl = text.indexOf('\n', a); if (a > start && nl >= 0 && nl < last) a = nl + 1;
    const back = text.lastIndexOf('\n', z - 1); if (z < end && back > last) z = back;
    return { text: text.slice(a, z).replace(/[ \t\u3000\r]*\n\s*/g, '\n').trim(), at: [a, z], ch: chapters.findIndex(c => last >= c.start && last < c.end) };
}

const LIMIT = { own: 36, said: 16, world: 40, you: 10 };

/**
 * The notes one card may rest on. who, you: from castAt (you: the person the player plays, or null); recs: every record;
 * late: from lateNames, so that a note which already knows better is left out.
 */
export function castNotes({ who, you = null, recs, until, late = [] }) {
    const ok = (f) => !lateIn(f.text, late);
    const own = who.facts.filter(ok); const spot = spotter(who.names, people(recs)); const mine = (s) => spot(s).some(h => h.mine);
    const elsewhere = recs.flatMap(r => (r.id === who.id ? [] : upTo(r.facts, until).filter(f => ok(f) && mine(f.text)).map(f => ({ ...f, about: nameThen(r, f, until, late) }))));
    const all = own.map(f => f.text).concat(elsewhere.map(f => f.text)).join('\n');
    const rules = recs.filter(r => r.kind === 'rule' || r.kind === 'term'); const stage = recs.filter(r => ['place', 'faction', 'item'].includes(r.kind));
    const named = (r) => namer([r.name, ...r.aliases].filter(n => n.length >= 2 && !late.includes(n)))(all);
    const world = [...rules.map(r => [r, 5]), ...stage.filter(named).map(r => [r, 3]), ...stage.filter(r => !named(r)).map(r => [r, 1])]
        .flatMap(([r, n]) => spread(upTo(r.facts, until).filter(ok), n).map(f => ({ ...f, about: nameThen(r, f, until, late) }))).slice(0, LIMIT.world);
    return { own: spread(own, LIMIT.own), said: spread(elsewhere.sort((a, b) => (a.ch ?? 0) - (b.ch ?? 0)), LIMIT.said), world, you: you ? spread(you.facts.filter(ok), LIMIT.you) : [] };
}
/** What the subject of a note is called by then: never by a name the book has not used yet ('' when there is no other). */
const nameThen = (r, f, until, late) => [f.n ?? r.name, ...upTo(r.facts, until).map(x => x.n), r.name, ...r.aliases].find(n => n && !late.includes(n)) ?? '';
/** Every name of every person, to tell 沈白 from 沈白露. */
const people = (recs) => recs.filter(r => r.kind === 'person').flatMap(r => [r.name, ...r.aliases]);

// ---------- the prompts ----------

// What the book can answer, asked of its notes. The rest of a chapter ("what the playtest should check") is the writer's.
const ASK_PERSON = {
    'character.looks': 'two or three things one remembers about how they look',
    'character.want_fear': 'what they want and what they fear, so that the two pull against each other',
    'character.flaw': 'what keeps making their life harder',
    'character.when_then': 'three pairs "when …, they …" taken from what they did, one of them for when they are cornered',
    'character.false_belief': 'what they have wrong about themselves or the world',
    'backstory.one_event': 'the one past event that made them, as a scene',
    'backstory.secret': 'what they hide by now, who knows it, and what would make it slip',
    'voice.register_shifts': 'how they talk by default (length, politeness, favourite turns), and what changes it',
    'voice.calls_you': 'how they address a person they do not know well and one they do, and how they refer to themselves',
    'voice.habits': 'small habits, each with what sets it off: one verbal, one physical, one reaction',
    'bonds.ally_rival': 'one person on their side and one against them, by name, and why',
};
const ASK_STAGE = {
    'spark.idea': 'who, where and what goes wrong, in one or two sentences, with the player in it',
    'spark.tone': 'tone and genre, as the passage reads',
    'spark.fun': 'what the player gets to do again and again',
    'contract.player': 'the player\'s one role, not a personality',
    'contract.narration': 'person and tense as in the passage, and two or three short paragraphs a reply',
    'world.core_rules': '3 to 5 things unlike our world',
    'world.limits_costs': 'what the special thing cannot do, and its price',
    'world.places': 'where scenes happen, with what one sees and hears there',
    'world.powers_taboos': 'who is in charge, what is forbidden',
    'moment.opening_moment': 'the moment the player and this person meet as the story opens',
    'moment.normal_life': 'their routine by now, and what has just broken it',
    'moment.unknown': 'what they do not know yet: only questions the notes leave open for them, never a hint at an answer',
    'bonds.him_you': 'how they see the player\'s role, their side only',
    'bonds.tie': 'why the two cannot simply walk away from each other',
    'hooks.wrong': 'what forces them to talk at the start',
    'hooks.three': 'three different ways the story can go, each out of something in the notes',
    'hooks.standing_dilemma': 'two things they want and cannot have together',
    'opening.already_happening': 'what is already going on when the first message begins',
    'opening.handoff': 'what the first message hands to the player: an event, a question or a choice',
};
// What nobody can read out of a book: the meeting, the hooks, the player. Always the model's proposal, whatever notes it grew from.
const PROPOSED = new Set(['spark.idea', 'spark.fun', 'contract.player', 'contract.narration', 'moment.opening_moment', 'moment.unknown', 'bonds.him_you', 'bonds.tie', 'hooks.wrong', 'hooks.three', 'hooks.standing_dilemma', 'opening.already_happening', 'opening.handoff']);
/** Is this answer the model's own, for the "AI draft" mark? facts: what it rests on. */
export const proposed = (key, facts) => PROPOSED.has(key) || !facts.length;
export const PERSON_KEYS = Object.keys(ASK_PERSON);
export const STAGE_KEYS = Object.keys(ASK_STAGE);

const rules = (name, chapter) => [
    `You turn what a book says about one person into the writer's notes for a SillyTavern roleplay character card. The person is ${name}.`,
    `The story opens right after "${chapter}". Nothing later has happened, and nobody knows of it. You may know this book: use none of it. All you may use is on this page.`,
    'Never hint at what is still to come. What the person hides may be told only as far as the notes show it by now.',
    'Be concrete: names, objects, places, what they did. No stacks of adjectives, and no judgement a fact does not carry.',
    'Never describe the player\'s personality, looks, thoughts or feelings, and never decide what the player says or does.',
    'Write as statements about the person and the world. Never mention the book, chapters, passages or notes in an answer.',
    'Write in the language of the notes.',
    'Reply with one JSON object and nothing else.',
].join('\n');

/** Numbers the notes of one prompt: `list` holds the note behind each number. */
function numbered(chapterTitle) {
    const list = [];
    return { list, block: (head, facts) => (facts.length ? ['', head, ...facts.map(f => `${list.push(f)}. (${chapterTitle(f.ch ?? 0)}${f.about ? `, on ${f.about}` : ''}) ${f.text}`)] : []) };
}
const asked = (ask) => Object.entries(ask).map(([k, what]) => `- "${k}" (${questionByKey(k).label}): ${what}`);
const SHAPE = (keys) => `Reply exactly in this shape: {"answers":{${keys.slice(0, 2).map(k => `"${k}":{"text":"…","from":[4,11]}`).join(',')},…}}`;

/** First call: the person. @returns the prompt, with `list`: the note behind each number */
export function personPrompt({ who, notes, lines = '', chapter, chapterTitle }) {
    const n = numbered(chapterTitle);
    const user = [
        'TASK: book_person', `KEYS: ${PERSON_KEYS.join(',')}`, `PERSON: ${who.name}`,
        ...(who.names.length > 1 ? [`Also called: ${who.names.filter(x => x !== who.name).slice(0, 6).join(', ')}`] : []),
        ...n.block('NOTES ON THIS PERSON:', notes.own), ...n.block('NOTES ON OTHERS THAT MENTION THEM:', notes.said),
        ...(lines ? ['', `LINES ${who.name} SAYS, WORD FOR WORD:`, lines] : []),
        '', 'Answer these from the notes, one to three sentences each:', ...asked(ASK_PERSON),
        '"from" lists the numbers of the notes an answer rests on. Where the notes say too little, you may draw a careful conclusion from what the person did; leave out a question they give no ground for at all.',
        'Where notes disagree, the later one holds; do not mention the disagreement.',
        SHAPE(PERSON_KEYS),
    ].join('\n');
    return { system: rules(who.name, chapter), user, maxTokens: 3200, temperature: 0.4, list: n.list, keys: PERSON_KEYS };
}

/** Second call: the world, the moment the story opens, the player. person: the answers of the first call, as text. */
export function stagePrompt({ who, you = null, notes, scene, person, chapter, chapterTitle }) {
    const n = numbered(chapterTitle);
    const user = [
        'TASK: book_stage', `KEYS: ${STAGE_KEYS.join(',')}`, `PERSON: ${who.name}`,
        you ? `THE PLAYER plays ${you.name}, a person of the book.` : 'THE PLAYER is somebody new who is not in the book: give them one plain role that would bring them to this person.',
        ...(person ? ['', `WHO ${who.name} IS:`, person] : []),
        ...n.block('NOTES ON THIS PERSON:', notes.own.slice(-14)), ...n.block('NOTES ON THE WORLD:', notes.world),
        ...(you ? n.block(`NOTES ON ${you.name} (THE PLAYER):`, notes.you) : []),
        ...(scene ? ['', `THE LAST PASSAGE WITH ${who.name} BEFORE THE STORY OPENS:`, '"""', scene.text, '"""'] : []),
        '', 'Answer these, one to three sentences each:', ...asked(ASK_STAGE),
        '"from" lists the numbers of the notes an answer rests on. The world and the routine come from the notes and the passage only. The meeting, the hooks and the opening are yours to propose: let them grow out of the notes, and start a new scene instead of retelling the passage.',
        SHAPE(STAGE_KEYS),
    ].join('\n');
    return { system: rules(who.name, chapter), user, maxTokens: 4000, temperature: 0.6, list: n.list, keys: STAGE_KEYS };
}

/**
 * Only when the user asks for it: what the book reveals later about this person that they already knew. The one call
 * that sees later notes; its answer goes to "Secret" and nowhere else.
 */
export function secretPrompt({ who, notes, later, chapter, chapterTitle }) {
    const n = numbered(chapterTitle);
    const user = [
        'TASK: book_secret', `PERSON: ${who.name}`,
        ...n.block(`KNOWN WHEN THE STORY OPENS (right after "${chapter}"):`, notes.own.slice(-14)),
        ...n.block('REVEALED LATER:', later),
        '', `Which of the later notes tell something that was already true when the story opens and that ${who.name} already knew and kept quiet (who they really are, what they did before, whom they serve)?`,
        'Write it in one to three sentences: the secret, who else knows it, and what would make it slip. Leave out everything that only happens later, and everything they themselves find out later. Leave "text" empty if there is no such secret.',
        'Never mention the book, chapters or notes. Write in the language of the notes.',
        'Reply exactly in this shape: {"answers":{"backstory.secret":{"text":"…","from":[4,11]}}}',
    ].join('\n');
    return { system: 'You find out what a person in a story is hiding. Reply with one JSON object and nothing else.', user, maxTokens: 700, temperature: 0.2, list: n.list, keys: ['backstory.secret'] };
}

/** The notes about this person after the story opens, those that say who someone really is first. */
export function laterNotes(rec, until, max = 24) {
    const later = rec.facts.filter(f => (f.ch ?? 0) > until); const tells = later.filter(f => TELLS.test(f.text)).slice(0, 8);
    const rest = spread(later.filter(f => !tells.includes(f)), max - tells.length);
    return later.filter(f => tells.includes(f) || rest.includes(f));
}

/**
 * Answers with the notes behind them. late: names that must not appear.
 * @returns {{answers: Object<string, {text: string, facts: object[]}>, leaked: {key: string, name: string}[]}}
 */
export function readCast(raw, { list, keys }, late = [], { empty = false } = {}) {
    const j = readJson(raw); const src = j.answers ?? j; const answers = {}; const leaked = [];
    for (const k of keys) {
        const v = src[k] ?? src[k.split('.')[1]]; const o = Array.isArray(v) || typeof v === 'string' ? { text: v } : v;
        const text = (Array.isArray(o?.text) ? o.text.map(x => String(x ?? '').trim()).filter(Boolean).join('\n') : typeof o?.text === 'string' ? o.text : '')
            .replace(/[ \t]*[[【](?=\s*\d)[\d\s,，、]+[\]】]/g, '').trim();
        if (!text) continue;
        const name = lateIn(text, late); if (name) { leaked.push({ key: k, name }); continue; }
        const from = uniq((Array.isArray(o.from) ? o.from : [o.from]).map(x => Number(String(x ?? '').match(/\d+/)?.[0])));
        answers[k] = { text, facts: from.map(n => list[n - 1]).filter(Boolean).slice(0, 6) };
    }
    if (!Object.keys(answers).length && !leaked.length && !empty) throw new Error('The model replied, but filled none of the blanks.');
    return { answers, leaked };
}

// ---------- the lorebook entries that go with the card ----------

/**
 * The entries of the book's lorebook this person has to do with, for the card's own lorebook: the world's rules
 * (always on), then what is named most in their notes. Not their own entry, nor that of the person the player plays.
 */
export function castLore(lore, recs, { who, you = null, max = 10 }) {
    const byId = new Map(recs.map(r => [r.id, r])); const spot = spotter(who.names, people(recs)); const me = (s) => spot(s).some(h => h.mine);
    const rated = lore.filter(e => e.type !== 'overview' && e.content && !e.constant && e.src !== who.id && e.src !== you?.id && e.keys?.length).map(e => {
        const r = byId.get(e.src); const it = namer([...(r ? [r.name, ...r.aliases] : []), ...e.keys].filter(n => n.length >= 2));
        return { e, score: 2 * who.facts.filter(f => it(f.text)).length + (r ? r.facts.filter(f => me(f.text)).length : 0) + (me(e.content) ? 1 : 0) };
    }).filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, max).map(x => x.e);
    return [...lore.filter(e => e.type === 'rule' && e.content), ...rated].map(e => ({ comment: e.comment, keys: [...(e.keys ?? [])], content: e.content,
        ...(e.constant ? { constant: true } : {}), ...(e.order !== undefined ? { order: e.order } : {}),
        // A rule never pulls in what it mentions, or with recursive scan on it would bring half the book every turn.
        ...(e.noPull ? { noPull: true } : {}), ...(e.noChain || e.type === 'rule' ? { noChain: true } : {}) }));
}
