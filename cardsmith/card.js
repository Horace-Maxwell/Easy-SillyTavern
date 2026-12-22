// Stage 2: Story Bible -> brief -> card fields + lorebook. Pure: prompts, parsing, assembly.
import { asText, bibleText, bookLine, readJson } from './model.js';

const RULES = [
    'You write SillyTavern character cards from a Story Bible. Follow the brief; do not invent facts that contradict the bible.',
    'Write in the language the bible is written in.',
    'Refer to the player as {{user}} and to the character as {{char}} in every field.',
    'Never describe {{user}}\'s personality, looks, thoughts or feelings, and never decide what {{user}} says or does.',
    'Show traits through concrete behaviour. Write "when X, {{char}} does Y" rather than lists of adjectives.',
    'Selfish, deceptive or hostile traits are written as the method and the motive behind them, not softened.',
    'Instead of piling up "never" rules, say what {{char}} does instead.',
    'Do not make {{char}} guilt {{user}} for leaving or beg them to stay unless the bible asks for it.',
    'Reply with one JSON object and nothing else.',
];
const sys = () => RULES.join('\n');
// The bible's question labels are English, so a Chinese bible needs the language said outright.
const isZh = (s) => (String(s).match(/[㐀-鿿]/g) || []).length > (String(s).match(/[A-Za-z]{2,}/g) || []).length / 2;
const LANG_ZH = 'LANGUAGE: the story is in Chinese. Write every field in Chinese, headings included (外貌、背景、性格、说话方式、习惯、{{char}}与{{user}}); keep {{char}}, {{user}} and <START> as they are.';
export const answersZh = (answers) => isZh(Object.values(answers || {}).join(' '));
const ctxBlock = (bible, brief, zh, book) => ['THE STORY BIBLE:', bible, '', ...bookLine(book), 'THE BRIEF (the writer approved this):', brief || '(none)', ...(zh ? ['', LANG_ZH] : [])].join('\n');

export function briefPrompt({ answers, name, book }) {
    const user = [
        'TASK: brief',
        'THE STORY BIBLE:',
        bibleText(answers, name),
        '',
        ...bookLine(book),
        'Write a brief of 150 to 250 words that a card writer can follow. Cover, in this order:',
        '1. The premise in one sentence. 2. Tone and genre. 3. Who {{user}} is (one role). 4. Narration: person, tense, reply length, how much inner thought.',
        '5. Content limits. 6. The 5 to 8 facts that must make it into the card. 7. What the opening message must hand to {{user}}.',
        'Use short labelled lines, not prose paragraphs.',
        ...(answersZh(answers) ? [LANG_ZH] : []),
        'Reply exactly in this shape: {"brief":"..."}',
    ].join('\n');
    return { system: sys(), user, maxTokens: 700, temperature: 0.5 };
}

export function corePrompt({ answers, name, brief, book }) {
    const user = [
        'TASK: card_core',
        ctxBlock(bibleText(answers, name), brief, answersZh(answers), book),
        '',
        'Write these card fields:',
        '- "description": 250 to 450 words under these headings, each a short paragraph: Appearance, Background, Personality (with three "when X, {{char}} does Y" lines, one for when {{char}} is cornered), Voice (a summary of how {{char}} speaks and what changes it, because example dialogue is the first thing dropped when the context is full), Habits (three, each with its trigger), {{char}} and {{user}} ({{char}}\'s side only).',
        '- "personality": one line of the core traits.',
        '- "scenario": 2 to 4 sentences: where and when the story opens, what just broke the routine, and what {{char}} does not know yet.',
        '- "note": the character\'s note, 1 to 3 sentences kept near the end of the context: the core of the voice, the want and the fear, and one hard boundary phrased as what {{char}} does instead.',
        'Reply exactly in this shape: {"description":"...","personality":"...","scenario":"...","note":"..."}',
    ].join('\n');
    return { system: sys(), user, maxTokens: 1600, temperature: 0.7 };
}

export function openingPrompt({ answers, name, brief, core, book }) {
    const user = [
        'TASK: card_opening',
        ctxBlock(bibleText(answers, name), brief, answersZh(answers), book),
        '',
        'THE CARD SO FAR:', `Description: ${core?.description ?? ''}`, `Scenario: ${core?.scenario ?? ''}`,
        '',
        'Write the first message ("first_mes"). It sets the style of every later reply, so:',
        '- Use exactly the narration in the bible\'s "How it plays" chapter (person, tense, length, inner thoughts).',
        '- Start in the middle of something already happening.',
        '- {{char}} acts and speaks; {{user}} may be present but never acts, speaks or feels in it.',
        '- The last sentence hands {{user}} something: an event, a question or a choice.',
        'Reply exactly in this shape: {"first_mes":"..."}',
    ].join('\n');
    return { system: sys(), user, maxTokens: 900, temperature: 0.8 };
}

export function examplesPrompt({ answers, name, brief, core, book }) {
    const user = [
        'TASK: card_examples',
        ctxBlock(bibleText(answers, name), brief, answersZh(answers), book),
        '',
        'THE CARD SO FAR:', `Description: ${core?.description ?? ''}`,
        '',
        'Write the example dialogue ("mes_example"): 2 or 3 short exchanges. Each starts with a line "<START>", then one short neutral "{{user}}:" line and a "{{char}}:" reply in the bible\'s narration format.',
        ...(book && answers['voice.sample_lines']?.trim() ? ['The sample lines are {{char}}\'s own words from the book. Work at least three of them into the replies word for word, where they fit, and write the rest in the same voice.'] : []),
        'Between them, show: the default register and what shifts it, at least one habit with its trigger, how {{char}} refuses, and (if the bible has one) the selfish or hostile side in action once.',
        'Keep {{user}} lines short; they exist only to give {{char}} something to answer.',
        'Reply exactly in this shape: {"mes_example":"<START>\\n{{user}}: ...\\n{{char}}: ..."}',
    ].join('\n');
    return { system: sys(), user, maxTokens: 1200, temperature: 0.85 };
}

export function lorePrompt({ answers, name, brief, problems = [], book }) {
    const user = [
        'TASK: card_lore',
        ctxBlock(bibleText(answers, name), brief, answersZh(answers), book),
        '',
        'Write 4 to 10 lorebook entries for facts that only matter when they come up: world rules and their costs, places, powers and taboos, the secret, named allies and rivals, important objects.',
        'Each entry: "comment" (a short title), "keys" (2 to 4 keywords), "content" (1 to 3 sentences, written as fact, third person).',
        'Keywords decide when an entry is sent, so they must be specific to this story: names of people and places, invented terms, or two-word phrases such as "oil cellar". Never use ordinary words that come up in most messages of this story (boat, door, sea, letter, night, asking, walking).',
        'Keywords are matched word for word against the chat text, so use words someone would actually say or type in the story (a name, "oil cellar"), not descriptions of the fact ("his secret", "polite questions"). Each keyword belongs to one entry only.',
        ...(problems.length ? ['', 'A checker found these problems in the previous version; avoid them:', ...problems.map(p => `- ${p}`)] : []),
        'For a secret, say who knows it and when {{char}} would let it slip.',
        'The premise and anything present in almost every scene (the main place, the central power or ritual) belong in the description, not here: their keywords would be everyday words. Entries are for named people, specific places, past events and invented terms.',
        'Reply exactly in this shape: {"entries":[{"comment":"...","keys":["..."],"content":"..."}]}',
    ].join('\n');
    return { system: sys(), user, maxTokens: 1600, temperature: 0.6 };
}

/** The entries of a lorebook that these problems are about (by title; one that has none, by its number). */
export function flagged(lore, problems) {
    const about = new Set(problems.flatMap(p => [p.vars?.entry ?? p.vars?.name, p.vars?.a]).filter(Boolean).map(x => (typeof x === 'object' ? Number(x.v?.n) - 1 : x)));
    return lore.map((e, i) => i).filter(i => about.has(lore[i].comment || i));
}

/** Some entries of a lorebook again, one for one; the others are only shown so that keywords do not clash. */
export function loreFixPrompt({ lore, at, answers, name, brief, problems, book }) {
    const user = [
        'TASK: lore_fix',
        ctxBlock(bibleText(answers, name), brief, answersZh(answers), book),
        '',
        'ENTRIES TO CORRECT:',
        ...at.map((i, n) => `${n + 1}. ${JSON.stringify({ comment: lore[i].comment, keys: lore[i].keys, content: lore[i].content })}`),
        '',
        'PROBLEMS:', ...problems.map(p => `- ${p}`),
        '',
        `Correct only what the problems name and leave everything else in these entries as it is. Give all ${at.length} back, in the same order.`,
        'Keywords decide when an entry is sent: names, invented terms, or two-word phrases someone would type in the chat; no everyday words, no descriptions of the fact, and none that another entry has.',
        ...(lore.length > at.length ? [`Keywords the other entries have: ${lore.filter((_, i) => !at.includes(i)).flatMap(e => e.keys ?? []).join(', ')}`] : []),
        'Reply exactly in this shape: {"entries":[{"comment":"...","keys":["..."],"content":"..."}]}',
    ].join('\n');
    return { system: sys(), user, maxTokens: 300 + at.length * 260, temperature: 0.5 };
}

export function fixPrompt({ field, text, problems, answers, name, brief, book }) {
    const user = [
        'TASK: fix',
        `FIELD: ${field}`,
        ctxBlock(bibleText(answers, name), brief, answersZh(answers), book),
        '',
        `CURRENT "${field}":`, text,
        '',
        'A checker found these problems:', ...problems.map(p => `- ${p}`),
        'Rewrite the field to fix them. Keep everything else the same: facts, voice, length. If the fix means removing an instruction, remove it; do not fill the space with new material.',
        field === 'note' ? 'The character\'s note is sent with every message: keep it to 1 to 3 short sentences.' : null,
        'Reply exactly in this shape: {"text":"..."}',
    ].filter(s => s !== null).join('\n');
    return { system: sys(), user, maxTokens: 1400, temperature: 0.5 };
}

// ---- readers ----
const str = asText;
export const readBrief = (raw) => { const b = str(readJson(raw).brief); if (!b) throw new Error('The model returned an empty brief.'); return b; };
export function readCore(raw) {
    const j = readJson(raw);
    const out = { description: str(j.description), personality: str(j.personality), scenario: str(j.scenario), note: str(j.note) };
    if (!out.description) throw new Error('The model did not write a description.');
    return out;
}
export const readOpening = (raw) => { const t = str(readJson(raw).first_mes); if (!t) throw new Error('The model did not write a first message.'); return t; };
export const readExamples = (raw) => { const t = str(readJson(raw).mes_example); if (!t) throw new Error('The model did not write example dialogue.'); return t; };
export const readFix = (raw) => { const t = str(readJson(raw).text); if (!t) throw new Error('The model returned an empty rewrite.'); return t; };
export function readLore(raw) {
    const j = readJson(raw, { list: true });
    const list = Array.isArray(j) ? (Array.isArray(j[0]?.entries) ? j[0].entries : j) : (j.entries ?? []);
    const out = (Array.isArray(list) ? list : []).filter(e => e && typeof e === 'object').map(e => ({
        comment: str(e.comment ?? e.title),
        keys: (Array.isArray(e.keys) ? e.keys : String(e.keys ?? '').split(/[,，、]/)).map(k => String(k).trim()).filter(Boolean),
        content: str(e.content),
    })).filter(e => e.content && e.keys.length);
    if (!out.length) throw new Error('The model returned no usable lorebook entries.');
    return out;
}

// ---- assembly ----
/** Written without spaces between words, or with endings glued on (Chinese, Japanese, Korean): keywords match inside words. */
export const hasCjk = (s) => /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(s);

export function creatorNotes(answers) {
    const lines = [];
    if (answers['spark.idea']?.trim()) lines.push(answers['spark.idea'].trim());
    if (answers['spark.tone']?.trim()) lines.push(`Tone: ${answers['spark.tone'].trim()}`);
    if (answers['contract.player']?.trim()) lines.push(`You play: ${answers['contract.player'].trim()}`);
    if (answers['contract.content_limits']?.trim()) lines.push(`Content limits: ${answers['contract.content_limits'].trim()}`);
    lines.push('Made with Cardsmith.');
    return lines.join('\n\n');
}

/**
 * Lorebook entries in SillyTavern's format, starting from its own entry template.
 * Whole-word matching is decided per entry from its own keywords: Chinese ones match inside words, so they turn it off;
 * Latin ones keep it, so "Ark" does not fire on "dark". (The old book-wide cjk option is no longer needed.)
 * Entries that came from a book keep how the book placed them: their order, and whether they pull in others or are pulled in.
 */
export function loreEntries(lore, template) {
    const entries = {};
    lore.forEach((e, uid) => {
        entries[uid] = {
            ...structuredClone(template), uid, key: e.keys, comment: e.comment, content: e.content, addMemo: true,
            ...(e.keys?.some(hasCjk) ? { matchWholeWords: false } : {}),
            ...(e.constant ? { constant: true } : {}),
            ...(e.order !== undefined ? { order: e.order } : {}),
            ...(e.noChain ? { preventRecursion: true } : {}), ...(e.noPull ? { excludeRecursion: true } : {}),
            displayIndex: uid,
        };
    });
    return { entries };
}
