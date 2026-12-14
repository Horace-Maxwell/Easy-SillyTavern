// A small stand-in for SillyTavern's prompt, used by the playtest when Cardsmith runs on its own.
// It follows SillyTavern's defaults: the main prompt, lorebook entries, description, personality,
// scenario, example dialogue, the chat, and the character's note 4 messages from the end.
// Pure functions, so they run under Node tests.

const MAIN = 'Write {{char}}\'s next reply in a fictional chat between {{char}} and {{user}}.';
const SCAN_DEPTH = 2; // SillyTavern's default: the last 2 messages are scanned for keywords
const NOTE_DEPTH = 4;

export function macros(text, char, user) {
    return String(text ?? '').replace(/\{\{char\}\}|<BOT>/gi, char).replace(/\{\{user\}\}|<USER>/gi, user);
}

/** Entries whose keyword appears in the last messages (case-insensitive), plus the always-on ones. */
export function activeLore(lore, history) {
    const text = history.slice(-SCAN_DEPTH).map(m => m.content).join('\n').toLowerCase();
    return (lore ?? []).filter(e => e.content?.trim() && (e.constant || (e.keys ?? []).some(k => k.trim() && text.includes(k.trim().toLowerCase()))));
}

/** "<START>" blocks of example dialogue, the way SillyTavern sends them in chat completion. */
function examples(mes, char, user) {
    const blocks = macros(mes, char, user).split(/<START>/i).map(b => b.trim()).filter(Boolean);
    return blocks.map(b => `[Example Chat]\n${b}`).join('\n\n');
}

/**
 * @param card {name, fields:{description, personality, scenario, first_mes, mes_example, note}, lore:[{comment, keys, content, constant}]}
 * @param history [{role:'user'|'assistant', content}], starting after the first message
 * @returns {{messages: Array, fired: string[]}}
 */
export function buildMessages(card, history, user) {
    const char = card.name?.trim() || 'Character'; const f = card.fields ?? {};
    const m = (s) => macros(s, char, user);
    const chat = [{ role: 'assistant', content: m(f.first_mes) }, ...history.map(x => ({ role: x.role, content: m(x.content) }))].filter(x => x.content.trim());
    const fired = activeLore(card.lore, chat);
    const sys = [
        m(MAIN),
        fired.length ? fired.map(e => m(e.content)).join('\n') : '',
        m(f.description),
        f.personality?.trim() ? `${char}'s personality: ${m(f.personality)}` : '',
        f.scenario?.trim() ? `Scenario: ${m(f.scenario)}` : '',
        f.mes_example?.trim() ? examples(f.mes_example, char, user) : '',
        '[Start a new Chat]',
    ].filter(s => s.trim()).join('\n\n');
    const messages = [{ role: 'system', content: sys }, ...chat];
    if (f.note?.trim()) messages.splice(Math.max(1, messages.length - NOTE_DEPTH), 0, { role: 'system', content: m(f.note) });
    return { messages, fired: fired.map(e => e.comment) };
}
