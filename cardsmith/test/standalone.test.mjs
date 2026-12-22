import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { characterBook, cardJson, pngWithCard, cardFromPng, fileName } from '../export.js';
import { buildMessages, activeLore } from '../standalone/chat.js';

// A real 1x1 PNG, built here so the test needs no image file.
function tinyPng() {
    const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
    const crc = (b) => { let c = 0xFFFFFFFF; for (const x of b) c = crcT[(c ^ x) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
    const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
    const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.from([0, 255, 128, 0]))), chunk('IEND', Buffer.alloc(0))]);
}

const world = { entries: { 0: { uid: 0, key: ['Locker 14'], keysecondary: [], comment: 'Locker 14', content: 'A locker nobody opens.', order: 100, position: 0, disable: false }, 1: { uid: 1, key: [], comment: 'Core', content: 'Always.', constant: true } } };

test('character book keeps keywords, content and always-on entries', () => {
    const b = characterBook('Maren (Cardsmith)', world);
    assert.equal(b.name, 'Maren (Cardsmith)');
    assert.deepEqual(b.entries[0].keys, ['Locker 14']);
    assert.equal(b.entries[0].position, 'before_char');
    assert.equal(b.entries[1].constant, true);
});

test('PNG card round-trips, including non-Latin text, and replaces an old card', () => {
    const card = cardJson({ name: '玛伦 Holt', fields: { description: '描述 {{char}}', first_mes: 'Hi', note: 'Stay terse.' }, creatorNotes: 'n', book: characterBook('b', world), cardsmith: { version: 1 } });
    const once = pngWithCard(tinyPng(), card);
    const twice = pngWithCard(once, { ...card, name: 'Second' });
    assert.equal(cardFromPng(once).data.description, '描述 {{char}}');
    assert.equal(cardFromPng(twice).name, 'Second');
    assert.equal(Buffer.from(twice).toString('latin1').split('chara\0').length, 2, 'only one chara chunk');
    assert.equal(cardFromPng(once).spec, 'chara_card_v2');
    assert.equal(cardFromPng(once).data.extensions.depth_prompt.prompt, 'Stay terse.');
    assert.equal(cardFromPng(once).data.character_book.entries.length, 2);
});

test('a picture that already carries a card SillyTavern exported gets the new one', () => {
    // SillyTavern writes the card twice, as chara and as ccv3, and reads ccv3 first.
    const old = Buffer.from(pngWithCard(tinyPng(), { name: 'Old' })); const at = old.indexOf('chara\0'); const len = old.readUInt32BE(at - 8);
    const v3 = Buffer.concat([old.subarray(0, at - 8), old.subarray(at - 8, at + len + 4), Buffer.alloc(4), Buffer.from('tEXtccv3\0'), old.subarray(at + 6, at + len), Buffer.alloc(4), old.subarray(at + len + 4)]);
    v3.writeUInt32BE(len - 1, at + len + 4);
    assert.equal(cardFromPng(v3).name, 'Old', 'read from ccv3 too');
    const now = Buffer.from(pngWithCard(v3, { name: 'New' }));
    assert.equal(cardFromPng(now).name, 'New'); assert.equal(now.indexOf('ccv3'), -1);
});

test('file names are safe on every system', () => {
    assert.equal(fileName('A/B: "C"?', 'png'), 'A B C.png');
    assert.equal(fileName('', 'png'), 'character.png');
});

const card = { name: 'Maren', fields: { description: '{{char}} runs the lost-luggage office.', personality: 'dry', scenario: 'Night shift.', first_mes: 'Ticket?', mes_example: '<START>\n{{user}}: hi\n{{char}}: Ticket.', note: 'Short replies.' },
    lore: [{ comment: 'Locker 14', keys: ['locker 14'], content: 'Locker 14 holds Teodor\'s case.' }, { comment: 'Core', keys: [], content: 'The station is closing.', constant: true }] };

test('lorebook entries fire on their keyword, case-insensitively; always-on ones always', () => {
    assert.deepEqual(activeLore(card.lore, [{ content: 'What is in LOCKER 14?' }]).map(e => e.comment), ['Locker 14', 'Core']);
    assert.deepEqual(activeLore(card.lore, [{ content: 'Hello' }]).map(e => e.comment), ['Core']);
});

test('the playtest prompt follows SillyTavern defaults', () => {
    const history = [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Ticket.' }, { role: 'user', content: 'Open locker 14' }];
    const { messages, fired } = buildMessages(card, history, 'Traveler');
    assert.equal(messages[0].role, 'system');
    assert.match(messages[0].content, /Maren runs the lost-luggage office/);
    assert.match(messages[0].content, /Teodor/);
    assert.match(messages[0].content, /\[Example Chat\]\nTraveler: hi/);
    assert.ok(messages.some(m => m.role === 'assistant' && m.content === 'Ticket?'), 'first message opens the chat');
    assert.ok(fired.includes('Locker 14'));
    const note = messages.findIndex(m => m.content === 'Short replies.');
    assert.equal(messages.length - note - 1, 4, 'note sits 4 messages from the end');
});
