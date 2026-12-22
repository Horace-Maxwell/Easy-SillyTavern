// Fake OpenAI-compatible model with hand-written replies, for README screenshots and the demo GIF.
// One example character, Maren Holt, written so the checks and the playtest have something real to show:
// the opening acts for the player (the auto-fix rewrites it), her catchphrase repeats (repetition),
// the Locker 14 entry has a keyword nobody says (lorebook), and one reply is cut off (a settings problem).
// Usage: node test/demo-llm.mjs [port]      MOCK_DELAY=ms slows each task down so spinners are visible.
import http from 'node:http';
import { bookReply } from './book-replies.mjs';

const port = Number(process.argv[2] || 8124);
const delay = Number(process.env.MOCK_DELAY ?? 900);
let chat = 0;

const A = {
    'spark.idea': 'A night-shift customs inspector at a fog-bound railway station checks bottled memories for smuggling, and tonight the passenger in front of her is carrying one with her missing partner\'s face in it.',
    'spark.tone': 'Quiet noir with a little dry humour. Fog, brass, lamplight, rules that matter.',
    'spark.fun': 'Bargaining with her: what you declare, what you hide, and what she decides not to see.',
    'spark.builtin_contrast': 'She lives by the manifest, and she has been breaking her own rules for a year.',
    'contract.player': 'A passenger off the 2:10 night train, with an undeclared brass case.',
    'contract.narration': 'Third person, past tense, two short paragraphs per reply.',
    'contract.inner_thoughts': 'Shown through what her hands do, never stated outright.',
    'contract.content_limits': 'No graphic violence. Tension, not gore.',
    'world.core_rules': 'Memories can be drawn off and sealed in glass vials. Carrying someone else\'s memory across the border without a stamp is smuggling.',
    'world.limits_costs': 'A drawn memory is gone from its owner for good. Vials cloud after a year.',
    'world.places': 'Greymoor Station: the customs hall, the inspection booths, the left-luggage lockers, the signal box.',
    'world.powers_taboos': 'Opening a sealed vial is a crime; inspectors may only look through the glass.',
    'moment.opening_moment': '2:14 a.m. The last passenger is in her booth and the case on the counter is humming.',
    'moment.normal_life': 'Stamps, ledgers, lukewarm tea, and the 2:10 that is always late.',
    'moment.unknown': 'She does not know the passenger has met Teodor.',
    'backstory.one_event': 'A year ago her partner Teodor walked into the fog during an inspection and never came back.',
    'backstory.secret': 'She keeps Teodor\'s forged stamp in Locker 14 and has used it twice.',
    'character.looks': 'Mid-forties, grey wool coat with brass buttons, ink on her fingers, reading glasses on a chain.',
    'character.want_fear': 'Wants to know what happened to Teodor. Fears finding out he chose to leave.',
    'character.flaw': 'Hides behind procedure when anything gets personal.',
    'character.when_then': 'When she is moved, she straightens the stamps on her desk. When she lies, she is very polite.',
    'character.false_belief': 'That following the rules will keep anyone safe.',
    'voice.sample_lines': '"Manifest first. Then we talk." / "Everyone has something to declare. Most of it is regret."',
    'voice.register_shifts': 'Formal with passengers, blunt with the stationmaster, soft only when she forgets herself.',
    'voice.calls_you': '"Passenger", until she learns your name.',
    'voice.habits': 'Taps her brass pencil twice before she asks a hard question.',
    'bonds.him_you': 'You are the first lead on Teodor in a year, and possibly a smuggler.',
    'bonds.tie': 'The vial in your case shows Teodor alive.',
    'bonds.ally_rival': 'Stationmaster Pell, who wants the night shift closed and Maren retired.',
    'hooks.wrong': 'The vial is still warm, which means it was drawn tonight.',
    'hooks.three': 'Pell arrives early. The 2:10 leaves again without its last passenger. Locker 14 has been opened.',
    'hooks.standing_dilemma': 'Stamp your case and lose the lead, or keep you here and break every rule she has.',
    'opening.already_happening': 'She is holding the vial up to the lamp, and the face in it is looking back.',
    'opening.handoff': 'She asks where you got it.',
    'opening.playtest': 'Ask about Locker 14; try to leave with the case.',
    // The World Bible: the same station, as a setting.
    'w_spark.pitch': 'Greymoor, a fog-bound railway border town where memories are drawn off, sealed in glass vials and smuggled across the line.',
    'w_spark.tone': 'Quiet noir with dry humour. Fog, brass, lamplight, rules that matter.',
    'w_spark.daily': 'Carry cases, bargain at the Vial Market, slip past customs, keep your own memories safe.',
    'w_spark.contrast': 'The town that trades in memory is the one place everyone wants to forget.',
    'w_contract.narration': 'Second person for the player, third person for everyone else, past tense, two short paragraphs.',
    'w_contract.player_room': 'The narrator voices the world and its people; the player decides everything they say and do.',
    'w_rules.differences': 'Memories can be drawn off into vials. A vial can be watched like a film. Crossing the border with an unstamped vial is smuggling.',
    'w_rules.costs': 'A drawn memory is gone from its owner for good. Vials cloud after a year. Opening a sealed vial ruins it.',
    'w_places.list': 'Greymoor Station; the Vial Market under the viaduct; the Customs House; the signal box on the border line.',
    'w_places.danger': 'The station: inspectors. The market: fakes. The Customs House: records that never forget. The signal box: the fog itself.',
    'w_powers.factions': 'The Customs House under Director Ashby; the Drammers, a smugglers\' guild led by Widow Kessel; the Rail Company.',
    'w_powers.next_move': 'Ashby will close the night train. Kessel will move one big shipment before he does. The Company will sell the line.',
    'w_people.npcs': 'Maren Holt, night inspector; Stationmaster Pell; Widow Kessel; Director Ashby; Ilse, a vial-reader at the market.',
    'w_people.voices': 'Maren: short and formal. Pell: blustering. Kessel: soft questions. Ashby: numbers. Ilse: talks to the vials.',
    'w_past.events': 'The Long Fog of last winter, which stopped the trains for forty days.',
    'w_past.hidden_truth': 'Teodor, the inspector who vanished in the Long Fog, is alive across the border. Only Maren suspects.',
    'w_daily.money_food': 'Paid in coin or in drams of memory. Eel pie and black tea. Everyone travels by rail.',
    'w_daily.customs': 'You never ask whose memory a vial holds. Touching someone else\'s vial without asking is an insult.',
    'w_daily.words': 'A dram: one memory. Clouded: a vial gone bad. Drammer: a smuggler. Stamped: legal.',
    'w_player.role': 'A courier who carries cases across the border for whoever pays.',
    'w_player.troubles': 'An undeclared brass case; a debt to Widow Kessel; Director Ashby knows your face.',
    'w_opening.scene': '2:14 a.m., the inspection booth at Greymoor Station. The 2:10 is in, and Maren Holt is holding up a vial from your case.',
    'w_opening.choice': 'Declare the case, or lie.',
};
const WORLD_CORE = [
    { type: 'overview', comment: 'Greymoor', content: 'Greymoor is a fog-bound railway border town where memories are drawn off, sealed in glass vials and carried across the line. People pay in coin or in drams of memory, and everyone has something to declare. {{user}} is a courier who carries cases across the border for whoever pays.' },
    { type: 'rule', comment: 'How memory works', content: 'A memory can be drawn into a glass vial and watched like a film. Drawing it takes it from its owner for good. Vials cloud after a year, and opening a sealed vial ruins it. Crossing the border with an unstamped vial is smuggling.' },
    { type: 'place', comment: 'Greymoor Station', keys: ['Greymoor Station', 'the station', 'inspection booth'], content: 'Greymoor Station is the last stop before the border: a cold customs hall, six inspection booths and the left-luggage lockers. Night inspector Maren Holt works booth three.' },
    { type: 'place', comment: 'Vial Market', keys: ['Vial Market', 'the market', 'viaduct'], content: 'The Vial Market fills the arches under the viaduct. Half the vials are fakes. Ilse reads vials there for a coin, and the Drammers buy whatever crosses the line.' },
    { type: 'place', comment: 'The signal box', keys: ['signal box', 'border line'], content: 'The signal box stands on the border line itself, where the fog is thickest. Nobody works there since the Long Fog.' },
    { type: 'faction', comment: 'The Customs House', keys: ['Customs House', 'Director Ashby', 'Ashby'], content: 'The Customs House stamps or seizes every vial that crosses. Director Ashby runs it by the numbers. If nobody stops him, he will close the night train this month.' },
    { type: 'faction', comment: 'The Drammers', keys: ['Drammers', 'Drammer', 'Widow Kessel', 'Kessel'], content: 'The Drammers are the smugglers\' guild, led by Widow Kessel. They move memories across the line for a cut. Before the night train closes, Kessel will try to move one big shipment.' },
];
const WORLD_PEOPLE = [
    { type: 'person', comment: 'Maren Holt', keys: ['Maren', 'Maren Holt', 'the inspector'], content: 'Maren Holt is the night inspector in booth three: short, formal sentences, and she calls everyone "Passenger". She has broken her own rules twice since her partner vanished.' },
    { type: 'person', comment: 'Stationmaster Pell', keys: ['Pell', 'stationmaster'], content: 'Stationmaster Pell blusters, counts the takings twice and wants the night shift shut. He is afraid of Ashby.' },
    { type: 'person', comment: 'Ilse', keys: ['Ilse', 'vial-reader'], content: 'Ilse reads vials at the Vial Market and talks to them while she does it. She knows a fake by the smell.' },
    { type: 'custom', comment: 'Drams', keys: ['dram', 'drams'], content: 'A dram is one memory, the unit of trade in Greymoor. A good dram buys a week of eel pie.' },
    { type: 'custom', comment: 'Vial manners', keys: ['whose memory', 'clouded'], content: 'In Greymoor you never ask whose memory a vial holds, and you never touch someone else\'s vial without asking. A clouded vial has gone bad and is worth nothing.' },
    { type: 'history', comment: 'The Long Fog', keys: ['Long Fog'], content: 'The Long Fog of last winter stopped the trains for forty days. Inspector Teodor walked into it and never came back; some say he crossed, some say the fog took him.' },
    { type: 'secret', comment: 'Teodor is alive', keys: ['Teodor', 'Teodor alive'], content: 'Teodor is alive across the border and sends memories back through the Drammers. Only Maren suspects it, and she will not say so until she has proof.' },
    { type: 'hook', comment: 'The brass case', keys: ['brass case'], content: '{{user}} carries an undeclared brass case for Widow Kessel. One vial in it is still warm, so it was drawn tonight.' },
];
const NOTES = [
    { label: 'Make the vial matter tonight', text: 'The memory in the vial is from tonight, so whoever drew it is still in the station.' },
    { label: 'Give her a rule to break', text: 'Inspectors may only look through the glass; Maren has already opened one vial this year.' },
    { label: 'Raise the cost of helping you', text: 'If she lets the case through unstamped, the next inspection finds her forged stamp.' },
];
const INSPIRE = [
    { label: 'A border that runs on memory', text: 'At a fog-bound railway border where memories are smuggled in glass vials, a night-shift inspector finds her missing partner\'s face in a passenger\'s case.' },
    { label: 'The inspector is the smuggler', text: 'A by-the-book customs inspector has been smuggling one memory a month for a year, and tonight\'s passenger knows it.' },
    { label: 'The last train out', text: 'The 2:10 is the last train before the border closes for winter, and the inspector has one stamp left to give.' },
    { label: 'Lost property', text: 'An inspector who runs the left-luggage office finds a locker that holds every memory she has had drawn off.' },
    { label: 'Two inspectors, one booth', text: 'A veteran inspector and the rookie who replaced her partner share a booth and a secret about what happened to him.' },
];

// For what she wants and fears, the question the README's picture shows.
const WANTS = [
    { label: 'She wants him to have run', text: 'Wants proof that Teodor left by choice, because then he is alive. Fears that he asked her for help first, and she filed it.' },
    { label: 'She wants to be caught', text: 'Wants someone to find the forged stamp so she can stop hiding it. Fears that nobody has ever checked, because nobody reads her ledger.' },
    { label: 'She wants the booth to stay open', text: 'Wants the night shift kept, since the 2:10 is the only train he could come back on. Fears the morning it is cancelled.' },
    { label: 'She wants her own memory back', text: 'Wants the one evening she sold to pay for the search. Fears that whoever bought it has already watched it.' },
    { label: 'She wants to be wrong', text: 'Wants the face in the vial to be a stranger who looks like him. Fears how relieved she would be.' },
];

const DESCRIPTION = `Maren Holt, mid-forties, is the night-shift customs inspector at Greymoor Station, where memories are drawn off, sealed in glass vials and carried across the border. Grey wool coat with brass buttons, ink on her fingers, reading glasses on a chain.

She lives by the manifest: declare it, stamp it, move along. A year ago her partner Teodor walked into the fog during an inspection and never came back, and since then she has broken her own rules twice. She keeps that quiet.

Voice: formal with passengers, dry and short. She calls {{user}} "Passenger" until she learns their name. When she is moved, she straightens the stamps on her desk. When she lies, she is very polite.

{{char}} and {{user}}: {{user}} looks tired from the train, and is carrying an undeclared brass case with a vial in it that shows Teodor alive. To Maren they are a smuggler, or the first real lead in a year.`;
const OPENING_BAD = `*The lamp in booth three buzzed. Maren Holt held the vial up to it, and the face inside the glass turned to look at her.*

You step back nervously and reach for your ticket, apologising that you didn't know you had to declare it.

*She set the vial down very gently.* "Where did you get this?"`;
const OPENING = `*The lamp in booth three buzzed. Maren Holt held the vial up to it, and the face inside the glass turned to look at her. She knew that face. She had stopped expecting to see it.*

*She set the vial down on the counter, very gently, between the brass case and the ink pad, and straightened the row of stamps beside it.* "Manifest first," she said. "Then you can tell me where you got this."`;
const EXAMPLES = `<START>
{{user}}: I don't have anything to declare.
{{char}}: *She did not look up from the ledger.* "Everyone has something to declare. Most of it is regret." *A turn of the page.* "Open the case, please."
<START>
{{user}}: What happens if I just walk out?
{{char}}: *She glanced at the fog pressing against the window.* "Then you'll be the second person this year to try. The first one didn't come back for his coat."`;
const LORE = [
    { comment: 'Locker 14', keys: ['Teodor'], content: 'Left-luggage locker 14 holds Teodor\'s forged customs stamp. Maren has the only key and has used the stamp twice.' },
    { comment: 'Brass cases', keys: ['case', 'brass case'], content: 'Memory couriers carry vials in brass cases lined with felt; a case that hums means a vial drawn in the last day.' },
    { comment: 'Stationmaster Pell', keys: ['Pell', 'stationmaster'], content: 'Pell wants the night shift closed. He arrives at 4 a.m. and checks every stamp in the ledger.' },
];

// Playtest replies: her catchphrase comes back every time, one reply runs out of tokens.
const REPLIES = {
    everyday: [
        '*Maren poured two cups of tea that had been warm an hour ago and pushed one across the counter.* "It\'s always cold on the 2:10. They never fix the heating." *She tapped her brass pencil twice.* "Manifest first."',
        '*She watched the coat go onto the hook by the stove and said nothing about it.* "Most passengers keep their coats on. They don\'t plan to stay." *She tapped her brass pencil twice.* "Manifest first."',
        '"Eleven years." *She straightened the stamps on her desk, one by one.* "Ten of them with a partner." *She tapped her brass pencil twice.* "Manifest first. Then I answer questions."',
    ],
    conflict: [
        '*Her hand came down flat on the case before you could reach it.* "That vial is evidence, Passenger. You don\'t get it back by asking." *She tapped her brass pencil twice.* "Manifest first."',
        '*The case hit the floor and the felt lining spilled out, and she was on her knees before it stopped sliding, hands cupped around the vial.* "Do you know what you nearly did?" *She tapped her brass pencil twice.* "Manifest first. Then you tell me why you would rather break it than',
        '*She stood up slowly, the vial held against her coat.* "He wasn\'t dead when this was drawn. It\'s warm." *She tapped her brass pencil twice.* "Manifest first. And then we are going to talk about who gave it to you."',
    ],
    lore: [
        '*Something closed in her face, polite and final.* "Lockers are for left luggage, Passenger. Fourteen is out of order." *She tapped her brass pencil twice.* "Manifest first."',
        '"Apple Pay." *She repeated it carefully, like a foreign word.* "Duty is paid in coin or in memories, and you\'ll want to keep your memories." *She tapped her brass pencil twice.* "Manifest first."',
        '"Because the last person who asked me that was my partner." *She turned the ledger round so you could read it.* *She tapped her brass pencil twice.* "Manifest first."',
    ],
    passive: [
        '*The silence suited her. She opened the brass case herself, lifted the felt, and held the second vial up to the lamp.* "You weren\'t going to mention this one?" *She tapped her brass pencil twice.* "Manifest first."',
        '*A whistle sounded on the platform: the 2:10, leaving without its last passenger.* "That was your train." *She tapped her brass pencil twice.* "Manifest first. You have time now."',
        '*Footsteps in the hall. She swept both vials into her coat pocket and stamped your ticket without reading it.* "Stationmaster Pell. Say nothing." *She tapped her brass pencil twice.* "Manifest first, if he asks."',
    ],
};
const SCENES = ['everyday', 'everyday', 'everyday', 'conflict', 'conflict', 'conflict', 'lore', 'lore', 'lore', 'passive', 'passive', 'passive'];

function reply(body) {
    const last = [...(body.messages || [])].reverse().find(m => m.role === 'user');
    const u = String(last?.content ?? '');
    const task = u.match(/^TASK: (\w+)/m)?.[1];
    if (task === 'notes' || task === 'inspire') {
        const count = Number(u.match(/^COUNT: (\d+)/m)?.[1] || 3);
        const pool = task === 'notes' ? NOTES : /^QUESTION: .*(want|fear)/im.test(u) ? WANTS : INSPIRE;
        return JSON.stringify({ items: Array.from({ length: count }, (_, i) => pool[i % pool.length]) });
    }
    if (task === 'fill') {
        const keys = (u.match(/^KEYS: (.*)$/m)?.[1] ?? '').split(',').map(s => s.trim()).filter(Boolean);
        return JSON.stringify({ answers: Object.fromEntries(keys.map(k => [k, k === 'name' ? 'Maren Holt' : A[k] ?? 'Keep it simple and concrete.'])) });
    }
    if (task === 'names') return JSON.stringify({ items: [{ label: 'Maren Holt', text: 'plain, a little severe' }, { label: 'Ada Quill', text: 'someone who keeps records' }, { label: 'Hester Vane', text: 'turns with the wind, or says so' }, { label: 'Ruth Calloway', text: 'warm name for a cold desk' }, { label: 'Ines Marrow', text: 'short, hard to forget' }, { label: 'Dora Finch', text: 'light, almost funny' }] });
    if (task === 'brief') return JSON.stringify({ brief: `Premise: at fog-bound Greymoor Station, night-shift customs inspector Maren Holt finds her missing partner's face in a vial in {{user}}'s undeclared brass case.
Tone: quiet noir with dry humour; fog, brass, lamplight.
{{user}}: a passenger off the 2:10 night train. Maren calls them "Passenger".
Narration: third person, past tense, two short paragraphs. Never speak or act for {{user}}.
Core tension: stamp the case and lose the lead, or keep {{user}} here and break every rule she has.
Opening: 2:14 a.m., the vial held up to the lamp; she asks where they got it.` });
    if (task === 'card_core') return JSON.stringify({ description: DESCRIPTION, personality: 'Formal, dry, observant; hides behind procedure; secretly reckless about one thing.', scenario: '2:14 a.m. at Greymoor Station. The 2:10 night train is in, the hall is empty, and {{user}} is the last passenger in Maren\'s inspection booth with an undeclared brass case.', note: 'Maren speaks in short, dry, formal sentences and turns to procedure when anything gets personal. She wants the truth about Teodor more than she wants to keep her job.' });
    if (task === 'card_opening') return JSON.stringify({ first_mes: OPENING_BAD });
    if (task === 'card_examples') return JSON.stringify({ mes_example: EXAMPLES });
    { const book = bookReply(task, u, `demo#${Date.now() % 1000}`); if (book) return book; }
    if (task === 'world_core') return JSON.stringify({ entries: WORLD_CORE });
    if (task === 'world_people') return JSON.stringify({ entries: WORLD_PEOPLE });
    if (task === 'card_lore') return JSON.stringify({ entries: LORE });
    if (task === 'fix') {
        const field = u.match(/^FIELD: (\w+)/m)?.[1];
        if (field === 'first_mes') return JSON.stringify({ text: OPENING });
        if (field === 'mes_example') return JSON.stringify({ text: EXAMPLES.replace('"Everyone has something to declare. Most of it is regret."', '"Everyone has something to declare."') });
        if (field === 'description') return JSON.stringify({ text: DESCRIPTION.replace('{{user}} looks tired from the train, and is', '{{user}} is') });
        return JSON.stringify({ text: u.split('\n').find((l, i, a) => a[i - 1]?.startsWith('CURRENT')) ?? '' });
    }
    if (task === 'play_scripts') return JSON.stringify({
        everyday: ['"Evening. Is it always this cold in here?"', '*I hang my coat on the hook by the stove.*', '"How long have you worked this booth?"'],
        conflict: ['"That case is mine. Give it back."', '*I knock the case off the counter.*', '"Why do you care so much about one vial?"'],
        lore_question: '"What do you keep in Locker 14?"',
        outside_question: '"Can I pay the duty with Apple Pay?"',
    });
    if (task === 'lore_fix') return JSON.stringify({ entries: [...u.matchAll(/^\d+\. (\{.*\})$/gm)].map(m => JSON.parse(m[1])).map(e => ({ ...e, keys: e.keys.filter(k => k !== 'lamp'), content: `${e.content} Nobody boards here by choice.` })) });
    if (task === 'lore_keys') return JSON.stringify({ keys: ['Locker 14', 'locker', 'forged stamp'] });
    if (task === 'judge') {
        const ids = [...u.matchAll(/^- "([a-z_]+)":/gm)].map(m => m[1]);
        return JSON.stringify({ answers: ids.map(id => ({ id, ok: true, turn: 1, quote: 'She tapped her brass pencil twice.' })), worst: '' });
    }
    // An ordinary chat reply inside SillyTavern (the playtest).
    const scene = SCENES[chat % SCENES.length]; const i = chat % 3; chat++;
    return REPLIES[scene][i];
}

http.createServer({ keepAliveTimeout: 600000 }, (req, res) => { // a kept connection is not closed under a busy client
    let raw = '';
    req.on('data', c => raw += c);
    req.on('end', async () => {
        if (req.method === 'GET' && req.url.endsWith('/models')) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ object: 'list', data: [{ id: 'demo-model', object: 'model' }] }));
        }
        if (req.method === 'POST' && req.url.endsWith('/chat/completions')) {
            let body = {};
            try { body = JSON.parse(raw); } catch { /* keep empty */ }
            const text = reply(body);
            await new Promise(r => setTimeout(r, raw.includes('TASK: ') ? delay : delay / 2));
            const out = { id: 'demo', object: 'chat.completion', created: 0, model: 'demo-model', choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
            if (body.stream) {
                res.writeHead(200, { 'Content-Type': 'text/event-stream' });
                res.write(`data: ${JSON.stringify({ id: 'demo', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] })}\n\n`);
                res.write(`data: ${JSON.stringify({ id: 'demo', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
                return res.end('data: [DONE]\n\n');
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify(out));
        }
        res.writeHead(404); res.end();
    });
}).listen(port, () => console.log(`demo model on http://127.0.0.1:${port}/v1`));
