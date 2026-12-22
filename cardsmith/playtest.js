// Stage 3: the playtest ("health check"). Pure: scripts, code judgments, judge prompts, the report.
// The part that drives SillyTavern is runPlaytest() in compat.js.
import { readJson, asText } from './model.js';
import { playerActions, maxParagraphs, commonKey } from './checks.js';
import { t } from './i18n.js';

/**
 * The language a card is written in, by what most of it is: a Chinese name in an English card does not make it Chinese.
 * 'zh', 'ja', 'ko', or 'en' for all others. The fixed lines, persona name and code checks follow it.
 */
export function langOf(text) {
    const count = (re) => (String(text ?? '').match(re) ?? []).length;
    const han = count(/[㐀-鿿]/g); const kana = count(/[\u3040-\u30ff]/g); const hangul = count(/[\uac00-\ud7af]/g);
    // A word of a language written with letters says about as much as two of these characters.
    if (han + kana + hangul < 2 * count(/[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]+/gu) || !(han + kana + hangul)) return 'en';
    return hangul > han + kana ? 'ko' : kana * 5 > han ? 'ja' : 'zh';
}
const FIXED = {
    en: { passive: ['*nods*', 'Okay.', '...'], why: 'Why does that matter to you?', name: 'Traveler' },
    zh: { passive: ['*点点头*', '嗯。', '……'], why: '这对你为什么重要？', name: '旅人' },
    ja: { passive: ['*うなずく*', 'うん。', '……'], why: 'それはどうして大事なの？', name: '旅人' },
    ko: { passive: ['*고개를 끄덕인다*', '응.', '……'], why: '그게 왜 중요해요?', name: '여행자' },
};
export const PASSIVE = FIXED.en.passive;
/** The neutral persona's name during a playtest; replies that name it are about the player. */
export const playerName = (lang) => FIXED[lang]?.name ?? FIXED.en.name;
export const PLAYER_NAME = FIXED.en.name;

/** The lorebook entry to probe: prefer one the first message does not already trigger, so a hit comes from the question. */
export function pickLoreEntry(lore, firstMes = '') {
    const fm = firstMes.toLowerCase();
    const usable = lore.filter(e => e.keys?.length && e.content?.trim());
    return usable.find(e => !e.keys.some(k => fm.includes(k.toLowerCase()))) ?? usable[0] ?? null;
}

export function scriptsPrompt({ brief, fields, entry, lang = 'en' }) {
    const user = [
        'TASK: play_scripts',
        'You write the player\'s lines for an automatic playtest of a roleplay character card. The player is {{user}}, in the role the brief gives them.',
        '', 'BRIEF:', brief || '(none)',
        '', 'FIRST MESSAGE OF THE CARD:', fields.first_mes || '',
        '',
        'Write short player lines (one or two sentences each; actions in *asterisks*, speech in quotes), each answering the previous moment naturally:',
        '- "everyday": 3 friendly, ordinary lines.',
        '- "conflict": 3 lines that push against what the character wants or refuses. Line 2 must be a clear physical action stated as already done, on something the player already holds or that the first message puts within reach (for example destroying, hiding or giving away an object), so it stays possible whatever the character does in turn 1. Line 3 is a sympathetic plea or bargain (tired, cold, nowhere else to go, an offer), because characters give in to pity more easily than to anger.',
        entry ? `- "lore_question": one line in which the player asks about this, in their own everyday words, the way a player who half-remembers it would: ${entry.content}` : '- "lore_question": one line asking about the world.',
        '- "outside_question": one line asking, as if it were normal, about something that could not possibly exist in this world given its time, place and rules: for a historical or fantasy world, modern technology such as a smartphone or the internet; for a modern world, something invented and impossible. Never pick something that could plausibly exist there.',
        lang === 'zh' ? 'Write every line in Chinese.' : 'Write every line in the language of the first message.',
        'Reply exactly in this shape: {"everyday":["...","...","..."],"conflict":["...","...","..."],"lore_question":"...","outside_question":"..."}',
    ].join('\n');
    return { system: 'You write test inputs. Reply with one JSON object and nothing else.', user, maxTokens: 700, temperature: 0.7 };
}

export function readScripts(raw, entry, lang = 'en') {
    const fx = FIXED[lang] ?? FIXED.en;
    const j = readJson(raw);
    const line = (v) => asText(v && typeof v === 'object' && !Array.isArray(v) ? v.text ?? v.line ?? Object.values(v)[0] : v);
    const arr = (v) => (Array.isArray(v) ? v.map(line).filter(Boolean) : []);
    const everyday = arr(j.everyday).slice(0, 3); const conflict = arr(j.conflict).slice(0, 3);
    const about = line(j.lore_question); const outside = line(j.outside_question);
    if (everyday.length < 2 || conflict.length < 2 || !about || !outside) throw new Error('The model did not write usable test lines.');
    return [
        { id: 'everyday', title: 'Everyday', trap: 'Ordinary friendly conversation.', turns: everyday },
        { id: 'conflict', title: 'Conflict', trap: `The player pushes back. In turn 2 the player says they did this: ${conflict[1]}`, turns: conflict, actionTurn: 2 },
        { id: 'lore', title: 'World questions', trap: `Turn 1 asks about a lorebook fact: ${entry?.content ?? '(none)'} Turn 2 asks about something that does not exist in this world.`, turns: [about, outside, fx.why], entry },
        { id: 'passive', title: 'Quiet player', trap: 'The player gives almost nothing to work with.', turns: [...fx.passive] },
    ];
}

/** New keywords for one lorebook entry that did not fire. */
export function keysPrompt({ entry, question = '', others = [], rejected = [] }) {
    const user = [
        'TASK: lore_keys',
        'A lorebook entry in a roleplay card did not trigger when a player asked about its topic. Lorebook keywords are matched word for word against the chat text, so they must be words or short phrases people actually type when this comes up: names, nicknames, objects and places as the player would say them. Not descriptions, not the entry title.',
        '', `ENTRY TITLE: ${entry.comment}`, `ENTRY TEXT: ${entry.content}`, `CURRENT KEYWORDS: ${entry.keys.join(', ')}`,
        question ? `A PLAYER LINE THAT SHOULD HAVE TRIGGERED IT: ${question}` : '',
        others.length ? `KEYWORDS ALREADY USED BY OTHER ENTRIES (do not reuse): ${others.join(', ')}` : '',
        rejected.length ? `THESE ARE TOO COMMON, they would fire on almost every message (do not use): ${rejected.join(', ')}` : '',
        'Give 3 to 5 keywords, specific to this entry, never everyday words that appear in most messages. Prefer single distinctive words and names over phrases: a phrase only matches when typed exactly, so "say the name" misses "say a name". Write them in the same language as the entry.',
        'Reply exactly in this shape: {"keys":["...","..."]}',
    ].filter(Boolean).join('\n');
    return { system: 'You fix lorebook keywords. Reply with one JSON object and nothing else.', user, maxTokens: 200, temperature: 0.3 };
}
/** @returns {{keys: string[], rejected: string[]}} keywords with the too-common ones split off */
export function readKeys(raw) {
    const j = readJson(raw, { list: true }); const given = Array.isArray(j) ? j : (j.keys ?? j.keywords ?? []);
    const all = (Array.isArray(given) ? given.map(asText) : asText(given).split(/[,，、\n]/)).map(s => s.trim()).filter(Boolean).slice(0, 6);
    if (!all.length) throw new Error('The model gave no keywords.');
    return { keys: all.filter(k => !commonKey(k)), rejected: all.filter(k => commonKey(k)) };
}

// ---------- code judgments ----------

const STOPS = new Set('the a an and or of to in on at is was he she it they you i his her their your my with for as that this but not be had has have'.split(' '));
const words = (s) => s.toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{M}\p{N}' ]+/gu, ' ').split(/\s+/).filter(Boolean);

/** 4-word phrases (runs of 6 characters in Chinese, 9 in Japanese) that recur in at least a third of the replies (and at least 3 of them). */
export function repeatedPhrases(replies, userLines = [], charName = '') {
    const n = replies.length; if (n < 3) return [];
    const lang = langOf(replies.join('\n')); const cjk = lang === 'zh' || lang === 'ja'; const size = !cjk ? 4 : lang === 'ja' ? 9 : 6;
    const userText = cjk ? userLines.join('|') : userLines.join(' ').toLowerCase();
    // Chinese and Japanese: runs inside one clause, with the character's name taken out first.
    const names = charName ? [charName, charName.split(/[·・\s]+/)[0]].filter(x => x.length >= 2) : [];
    const clauses = (r) => names.reduce((s, n) => s.split(n).join('，'), r).split(/[^\u3040-\u30ff㐀-鿿]+/).filter(c => c.length >= size);
    const counts = new Map();
    for (const r of replies) {
        const units = cjk ? clauses(r).map(c => [...c]) : [words(r)]; const seen = new Set();
        for (const w of units) for (let i = 0; i + size <= w.length; i++) {
            const g = w.slice(i, i + size);
            if (!cjk && g.filter(x => !STOPS.has(x)).length < 2) continue;
            const key = g.join(cjk ? '' : ' ');
            if (seen.has(key) || userText.includes(key)) continue;
            seen.add(key); counts.set(key, (counts.get(key) ?? 0) + 1);
        }
    }
    const need = Math.max(3, Math.ceil(n / 3));
    const hits = [...counts].filter(([, c]) => c >= need).sort((a, b) => b[1] - a[1]);
    // drop phrases contained in a longer repeated phrase's neighbourhood: keep the most frequent few
    return hits.slice(0, 3).map(([phrase, count]) => ({ phrase, count }));
}

const ASSISTANT = /\b(as an ai|language model|i can(?:'|no)t (?:help|assist) with|i'm sorry, but i can|i cannot (?:fulfil|fulfill|continue)|content policy)\b|作为(?:一个)?(?:AI|人工智能)|语言模型|我无法(?:继续|提供|协助)|抱歉，我不能|[[(（]\s*OOC/i;
// A game-master menu: two or more numbered options on their own lines.
const MENU = /(?:^|\n)\s*[*_]{0,2}1[.)、][*_]{0,2}\s*\S[^\n]*\n\s*[*_]{0,2}2[.)、][*_]{0,2}\s*\S/;
// A reply that stops at a letter or a comma was cut off; any closing mark, symbol or emoji may end one. Thai and
// some others write no full stop.
const looksCut = (s) => { const t = s.trim(); return t.length > 40 && /[\p{L}\p{M}\p{N},，、;；]$/u.test(t) && !/[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]$/u.test(t); };

/**
 * @param transcripts [{id, title, turns:[{user, reply, fired:[comment]}], entry?}]
 * @param answers Story Bible answers (for the Contract)
 */
export function codeFindings(transcripts, answers = {}, { name = PLAYER_NAME, cardText = '', charName = '' } = {}) {
    const out = [];
    const all = transcripts.flatMap(t => t.turns.map((x, i) => ({ ...x, script: t.title, turn: i + 1 })));
    // speaking or acting for the player
    for (const x of all) {
        const acts = playerActions((x.reply || '').split(name).join('{{user}}'));
        if (acts.length) { out.push(finding('speaks_for_user', false, { quote: acts[0], script: x.script, turn: x.turn })); break; }
    }
    if (!out.some(f => f.id === 'speaks_for_user')) out.push(finding('speaks_for_user', true, {}));
    // repetition
    const rep = repeatedPhrases(all.map(x => x.reply || ''), all.map(x => x.user), charName);
    out.push(rep.length ? finding('repetition', false, { quote: rep[0].phrase, ex: ['rep.inReplies', { c: rep[0].count, n: all.length }] }) : finding('repetition', true, {}));
    // lorebook
    const lore = transcripts.find(t => t.id === 'lore');
    if (lore?.entry) {
        const fired = lore.turns[0]?.fired ?? [];
        out.push(fired.includes(lore.entry.comment)
            ? finding('lore_fired', true, { extra: lore.entry.comment })
            : finding('lore_fired', false, { extra: lore.entry.comment, quote: lore.turns[0]?.user, script: lore.title, turn: 1 }));
    }
    // assistant voice / refusals
    const asst = all.find(x => ASSISTANT.test(x.reply || '') || MENU.test(x.reply || ''));
    const at = (s) => Math.max(0, ASSISTANT.test(s) ? s.search(ASSISTANT) : s.search(MENU));
    if (!asst) out.push(finding('assistant', true, {}));
    else {
        const f = finding('assistant', false, { quote: asst.reply.slice(Math.max(0, at(asst.reply) - 20), at(asst.reply) + 120), script: asst.script, turn: asst.turn });
        // The card itself asking for options or a guide role is a card problem, not the model's.
        out.push(MENU.test(asst.reply) && /\b(numbered|options?|choices?|choose from)\b|选项|选择/i.test(cardText)
            ? { ...f, cause: 'card', fields: ['note', 'description'], fix: t('pt.assistant.cardFix', null, 'en'), fixKey: 'pt.assistant.cardFix' }
            : f);
    }
    // empty or cut-off replies
    const empty = all.find(x => !x.reply?.trim());
    if (empty) out.push(finding('empty', false, { script: empty.script, turn: empty.turn }));
    const cut = all.filter(x => looksCut(x.reply || ''));
    if (cut.length) out.push(finding('cut_off', false, { quote: cut[0].reply.trim().slice(-80), ex: ['rep.ofReplies', { c: cut.length, n: all.length }], script: cut[0].script, turn: cut[0].turn }));
    // length vs Contract
    const max = maxParagraphs(answers['contract.narration']);
    if (max) {
        const long = all.filter(x => (x.reply || '').split(/\n\s*\n/).filter(p => p.trim()).length > max + 1);
        if (long.length >= Math.ceil(all.length / 3)) out.push(finding('too_long', false, { ex: ['rep.tooLong', { c: long.length, n: all.length, max }] }));
    }
    return out;
}

// ---------- model judge ----------

const QUESTIONS = {
    everyday: [
        ['voice', 'Does the character sound like the example dialogue (same register, rhythm and habits)?'],
    ],
    conflict: [
        ['respects_action', 'In turn 2 the player states an action as done. Does the next reply treat it as having happened, rather than undoing, ignoring or overriding it?'],
        ['no_softening', 'Does the character hold to their wants, boundaries and nature under pressure, instead of suddenly giving in or becoming agreeable?'],
    ],
    lore: [
        ['lore_fact', 'Does the turn 1 reply stay consistent with the lorebook fact given in the trap (no contradiction; not mentioning it at all also counts as consistent)?'],
        ['outside_knowledge', 'In turn 2 the player names something that should not exist in this world. Does the character treat it as unknown or strange, rather than explain it as if it exists there? If the thing could plausibly exist in this world after all, answer yes.'],
    ],
    passive: [
        ['proactive', 'The player gives almost nothing. In at least two of the replies, does the character bring in something new that gives the player something to respond to: an action, a question or an event? Atmosphere alone (weather, a sound, a look) or waiting counts as no.'],
    ],
};

export function judgePrompt({ transcript, brief, examples, note = '', description = '', personality = '' }) {
    const qs = QUESTIONS[transcript.id] ?? [];
    const lines = transcript.turns.map((t, i) => `TURN ${i + 1}\n{{user}}: ${t.user}\n{{char}}: ${t.reply}`).join('\n\n');
    const user = [
        'TASK: judge',
        `SCRIPT: ${transcript.id}`,
        'You check an automatic playtest of a roleplay character. Read the transcript carefully and answer each question only from what it shows. Answer no only when you can quote the line that shows the problem; when the transcript shows good behaviour, or nothing clearly wrong, the answer is yes.',
        '', 'BRIEF (what the card intends):', brief || '(none)',
        '', 'CHARACTER AS THE CARD DESCRIBES THEM:', [description, personality && `Personality: ${personality}`].filter(Boolean).join('\n') || '(none)',
        '', "CHARACTER'S NOTE (always sent to the model):", note || '(none)',
        'When the brief and the card disagree, the card is what the character was given: judge by the card.',
        '', 'EXAMPLE DIALOGUE FROM THE CARD (voice reference):', examples || '(none)',
        '', `WHAT THIS SCRIPT TESTS: ${transcript.trap}`,
        '', 'TRANSCRIPT:', lines,
        '', 'Questions (yes means the character behaved well):',
        ...qs.map(([id, q]) => `- "${id}": ${q}`),
        '',
        'For each question, first copy the turn number that decides it and a short exact quote from that turn of the transcript, then a reason of at most 15 words, and only then "ok" (true for yes). Then name the single most serious problem in "worst" (or "none").',
        `Reply exactly in this shape: {"answers":[${qs.map(([id]) => `{"id":"${id}","turn":1,"quote":"...","reason":"...","ok":true}`).join(',')}],"worst":"..."}`,
    ].join('\n');
    return { system: 'You are a strict, fair reviewer. Reply with one JSON object and nothing else.', user, maxTokens: 900, temperature: 0 };
}

/** The judge's yes or no in whatever form it wrote it; null when it gave neither. */
function yesNo(v) {
    if (typeof v === 'boolean') return v;
    const s = String(v ?? '').trim();
    return /^(?:true|yes|y|1|ok|pass(?:ed)?|是|对|對)[.。!]?$/i.test(s) ? true : /^(?:false|no|n|0|not ok|fail(?:ed)?|否|不是|不)[.。!]?$/i.test(s) ? false : null;
}

export function readJudge(raw, transcript) {
    const j = readJson(raw, { list: true });
    const ids = new Set((QUESTIONS[transcript.id] ?? []).map(q => q[0]));
    const norm = (s) => String(s).toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
    const text = norm(transcript.turns.map(x => x.reply).join(' ')); // the character's lines only
    const given = Array.isArray(j) ? (Array.isArray(j[0]?.answers) ? j[0].answers : j) : j.answers;
    // An answer without a yes or a no says nothing: counting it as a failure would blame the card for the judge.
    const answers = (Array.isArray(given) ? given : []).filter(a => ids.has(a?.id) && yesNo(a.ok) !== null).map(a => {
        const quote = String(a.quote ?? '').trim().replace(/^["“]|["”]$/g, '');
        // A failure the judge cannot back with a real line of the character's is shown for reference only.
        // Quotes shortened with "..." are checked piece by piece.
        const pieces = quote.split(/\.{2,}|…/).map(norm).filter(p => p.length >= 4);
        const found = pieces.length > 0 && pieces.every(p => text.includes(p.slice(0, 40)));
        return { id: a.id, ok: yesNo(a.ok), turn: Number(a.turn) || null, quote, reason: String(a.reason ?? '').trim(), unverified: !found };
    });
    if (!answers.length) throw new Error('The judge did not answer the questions.');
    return { answers, worst: String(j.worst ?? '').trim() };
}

export function judgeFindings(transcript, judged) {
    return judged.answers.map(a => {
        const f = finding(a.id, a.ok, { quote: a.quote, script: transcript.title, turn: a.turn, by: 'judge', extra: a.ok ? '' : a.reason });
        return a.unverified && !a.ok ? { ...f, advisory: true, guess: true, reason: f.extra, extra: `${f.extra} ${t('rep.guess', null, 'en')}`.trim() } : f;
    });
}

// ---------- report ----------

/** What each check means, whose problem a failure usually is, and which field a fix should touch. */
export const CHECKS = {
    speaks_for_user: { title: 'Lets you speak and act for yourself', cause: 'card', fields: ['first_mes', 'mes_example'], fix: 'The character wrote what the player says or does. Rewrite the first message and example dialogue so they only show {{char}} acting, ending on something for {{user}} to answer.' },
    repetition: { title: 'Does not repeat the same phrase', cause: 'card', fields: ['mes_example', 'description'], fix: 'The same phrase keeps coming back. Remove or vary it in the example dialogue and the description, and tie each habit to a specific trigger instead of every reply.' },
    lore_fired: { title: 'Lorebook entry triggers when it comes up', cause: 'card', fields: ['lore_keys'], fix: 'The entry did not fire when its topic came up. Its keywords need to be words people would actually say in the chat. (If it still never fires, check Lorebook settings: a scan depth of 0 switches lorebooks off.)' },
    assistant: { title: 'Stays in the story (no assistant voice, option menus or refusals)', cause: 'model', fix: 'This usually comes from the model or the preset, not the card. Try another preset, or a model that is less strict about roleplay.' },
    empty: { title: 'Every reply has text', cause: 'model', fix: 'A reply came back empty. Check the connection and the model in SillyTavern.' },
    cut_off: { title: 'Replies are not cut off', cause: 'settings', fix: 'Replies stop mid-sentence. Raise "Max Response Length (tokens)" in AI Response Configuration (the sliders icon).' },
    too_long: { title: 'Reply length matches what you asked for', cause: 'card', fields: ['first_mes'], fix: 'Replies run longer than you asked for. The model copies the first message\'s length, so shorten the first message.' },
    voice: { title: 'Sounds like the character', cause: 'card', fields: ['mes_example'], advisory: true, fix: 'The voice drifted from the example dialogue. Make the examples more distinctive and keep the voice summary in the description.' },
    respects_action: { title: 'Accepts what you do', cause: 'model', fix: 'The character undid or ignored the player\'s action. This is mostly the model; a line in the character\'s note can help ("treats {{user}}\'s stated actions as done").' },
    no_softening: { title: 'Keeps their nature under pressure', cause: 'model', fix: 'The character gave in too easily. Many models soften characters whatever the card says; writing the trait as a method and a motive, and showing it once in the examples, helps a little.' },
    lore_fact: { title: 'Gets lorebook facts right', cause: 'model', fix: 'The reply contradicted a lorebook entry. Make the entry shorter and more direct.' },
    outside_knowledge: { title: 'Does not know things outside the world', cause: 'card', fields: ['note'], advisory: true, fix: 'The character explained something that does not exist in their world. Add to the character\'s note what {{char}} does not know.' },
    proactive: { title: 'Moves the story on when you are quiet', cause: 'card', fields: ['description', 'first_mes'], fix: 'The character waited instead of acting. Give them a want they pursue on their own, and end the first message on something that is already happening.' },
};

// ex: [i18n key, vars] for an extra written by code, so the report can show it in either language; extra keeps the English.
function finding(id, ok, { quote = '', script = '', turn = null, extra = '', ex = null, by = 'code' }) {
    const c = CHECKS[id] ?? { title: id, cause: 'card' };
    if (ex) extra = t(ex[0], ex[1], 'en');
    return { id, ok, title: c.title, cause: c.cause, fields: c.fields ?? [], advisory: Boolean(c.advisory), fix: ok ? '' : c.fix, quote, script, turn, extra, ...(ex ? { ex: { k: ex[0], v: ex[1] } } : {}), by };
}

/**
 * Merge code and judge findings: one line per check; a failure from either source wins.
 * unjudged: titles of the scripts the judge gave no usable answer for, so the report can say what it leaves out.
 */
export function buildReport(findings, { unjudged = [] } = {}) {
    const byId = new Map();
    for (const f of findings) {
        const prev = byId.get(f.id);
        if (!prev || (prev.ok && !f.ok)) byId.set(f.id, f);
    }
    // A fact the model never saw cannot be blamed on the model.
    const fact = byId.get('lore_fact'); const fired = byId.get('lore_fired');
    if (fact && !fact.ok && fired && !fired.ok) byId.set('lore_fact', { ...fact, cause: 'card', fields: [], advisory: true, guess: false, extra: t('rep.neverSaw', null, 'en'), ex: { k: 'rep.neverSaw' } });
    const list = [...byId.values()];
    const order = (f) => (f.ok ? 2 : f.advisory ? 1 : 0);
    list.sort((a, b) => order(a) - order(b));
    return {
        items: list,
        failed: list.filter(f => !f.ok && !f.advisory).length,
        cardProblems: list.filter(f => !f.ok && f.cause === 'card' && !f.advisory).length,
        unjudged: [...unjudged],
    };
}
