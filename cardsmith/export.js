// A character card as a file: Character Card V2 JSON inside a PNG, the format SillyTavern imports
// (Characters > Import). Pure functions, so they run under Node tests too.
import { t } from './i18n.js';

/** SillyTavern lorebook entries ({entries:{uid: entry}}) -> a V2 character_book. */
export function characterBook(name, world) {
    const entries = Object.values(world.entries ?? {}).map((e, i) => ({
        id: e.uid ?? i,
        keys: e.key ?? [],
        secondary_keys: e.keysecondary ?? [],
        comment: e.comment ?? '',
        content: e.content ?? '',
        constant: Boolean(e.constant),
        selective: e.selective ?? true,
        insertion_order: e.order ?? 100,
        enabled: !e.disable,
        position: e.position === 1 ? 'after_char' : 'before_char',
        use_regex: true,
        extensions: {
            position: e.position ?? 0, depth: e.depth ?? 4, probability: e.probability ?? 100, useProbability: e.useProbability ?? true,
            selectiveLogic: e.selectiveLogic ?? 0, exclude_recursion: Boolean(e.excludeRecursion), prevent_recursion: Boolean(e.preventRecursion),
            display_index: i, group: e.group ?? '', scan_depth: e.scanDepth ?? null, case_sensitive: e.caseSensitive ?? null,
            match_whole_words: e.matchWholeWords ?? null, role: e.role ?? 0, vectorized: false,
        },
    }));
    return { name, entries };
}

/** Character Card V2, with the V1 fields repeated at the top level as SillyTavern's own exports do. */
export function cardJson({ name, fields, creatorNotes, book, cardsmith }) {
    const f = (k) => fields[k] ?? '';
    const data = {
        name, description: f('description'), personality: f('personality'), scenario: f('scenario'),
        first_mes: f('first_mes'), mes_example: f('mes_example'), creator_notes: creatorNotes ?? '',
        system_prompt: '', post_history_instructions: '', alternate_greetings: [], tags: [], creator: 'Cardsmith', character_version: '',
        extensions: { talkativeness: '0.5', fav: false, world: book?.name ?? '', depth_prompt: { prompt: f('note'), depth: 4, role: 'system' }, cardsmith },
        ...(book?.entries?.length ? { character_book: book } : {}),
    };
    return {
        name, description: data.description, personality: data.personality, scenario: data.scenario, first_mes: data.first_mes,
        mes_example: data.mes_example, creatorcomment: data.creator_notes, avatar: 'none', talkativeness: '0.5', fav: false, tags: [],
        spec: 'chara_card_v2', spec_version: '2.0', data, create_date: new Date().toISOString(),
    };
}

const CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
})();
function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (const b of bytes) c = CRC[(c ^ b) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
}

function toBase64(str) {
    const bytes = new TextEncoder().encode(str);
    if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
    let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
}

const CARD = /^(?:chara|ccv3)\0/i;
/** Put the card into a PNG as a tEXt chunk named "chara" (base64 JSON), just before IEND. Drops the card it had: SillyTavern writes "ccv3" beside "chara" and reads that one first. */
export function pngWithCard(png, card) {
    const src = new Uint8Array(png);
    const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
    const parts = [src.subarray(0, 8)];
    let iend = null;
    for (let p = 8; p < src.length;) {
        const len = view.getUint32(p); const type = String.fromCharCode(...src.subarray(p + 4, p + 8));
        const chunk = src.subarray(p, p + 12 + len);
        const isChara = type === 'tEXt' && CARD.test(String.fromCharCode(...src.subarray(p + 8, p + 14)));
        if (type === 'IEND') iend = chunk; else if (!isChara) parts.push(chunk);
        p += 12 + len;
    }
    if (!iend) throw new Error('Not a PNG file.');
    const text = new TextEncoder().encode(`chara\0${toBase64(JSON.stringify(card))}`);
    const chunk = new Uint8Array(12 + text.length); const cv = new DataView(chunk.buffer);
    cv.setUint32(0, text.length); chunk.set([0x74, 0x45, 0x58, 0x74], 4); chunk.set(text, 8);
    cv.setUint32(8 + text.length, crc32(chunk.subarray(4, 8 + text.length)));
    parts.push(chunk, iend);
    const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
    let o = 0; for (const x of parts) { out.set(x, o); o += x.length; }
    return out;
}

/** Read the card back out of a PNG (used by the tests, and handy for checking a download). */
export function cardFromPng(png) {
    const src = new Uint8Array(png); const view = new DataView(src.buffer, src.byteOffset, src.byteLength); let found = null;
    for (let p = 8; p < src.length;) {
        const len = view.getUint32(p); const type = String.fromCharCode(...src.subarray(p + 4, p + 8));
        if (type === 'tEXt') {
            const body = new TextDecoder('latin1').decode(src.subarray(p + 8, p + 8 + len));
            if (CARD.test(body)) {
                const v3 = /^ccv3/i.test(body); const b64 = body.slice(v3 ? 5 : 6);
                const bytes = typeof Buffer !== 'undefined' ? Buffer.from(b64, 'base64') : Uint8Array.from(atob(b64), ch => ch.charCodeAt(0));
                found = JSON.parse(new TextDecoder().decode(bytes)); if (v3) return found; // the one SillyTavern goes by
            }
        }
        p += 12 + len;
    }
    return found;
}

/** A file name that works on every system. */
export function fileName(name, ext) {
    const base = String(name || 'character').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').slice(0, 80).trim() || 'character';
    // Windows keeps these names for devices, with or without an extension: "Con.png" cannot be created.
    return `${/^(con|prn|aux|nul|com[1-9]|lpt[1-9])\s*(\.|$)/i.test(base) ? `_${base}` : base}.${ext}`;
}

/** Browser only: the card's picture with the card inside. art: a data address of the user's own picture, if there is one. */
export async function cardPng(name, card, art) {
    return pngWithCard(await cardImage(name, art), card);
}
/** The picture alone, as PNG bytes. */
export async function cardImage(name, art) {
    const cv = await cardPicture(name, art); const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
}

/** What the card looks like among SillyTavern's characters, 2:3: the user's picture, or the name's first letter, large. */
export async function cardPicture(name, art) {
    const cv = document.createElement('canvas'); cv.width = 400; cv.height = 600; const g = cv.getContext('2d');
    if (art) {
        const img = new Image(); img.src = art; await img.decode();
        const k = Math.max(400 / img.width, 600 / img.height); const w = img.width * k; const h = img.height * k;
        g.drawImage(img, (400 - w) / 2, (600 - h) * 0.18, w, h); // a tall picture loses more at the bottom: faces are at the top
        return cv;
    }
    const FONT = '"Noto Sans", system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
    const bg = g.createLinearGradient(0, 0, 0, 600); bg.addColorStop(0, 'rgb(58, 42, 25)'); bg.addColorStop(1, 'rgb(23, 22, 21)'); g.fillStyle = bg; g.fillRect(0, 0, 400, 600);
    g.fillStyle = 'rgb(225, 138, 36)'; g.textBaseline = 'middle'; g.textAlign = 'center'; g.font = `700 400px ${FONT}`; g.globalAlpha = 0.9;
    g.fillText([...name.trim()][0]?.toUpperCase() ?? '?', 200, 262);
    g.globalAlpha = 1; g.fillStyle = 'rgb(236, 232, 222)'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    let size = 44; do { g.font = `700 ${size}px ${FONT}`; } while (g.measureText(name).width > 344 && --size > 20);
    g.fillText(name, 28, 562, 344);
    return cv;
}

/**
 * Browser only: save bytes as a file in the Downloads folder. In the desktop app (Tauri), where a link
 * download is unreliable, it asks where to save instead and returns a promise of the path (null if closed).
 */
export function downloadFile(bytes, name, type) {
    const app = globalThis.__TAURI__;
    if (app?.dialog && app.fs) return saveInApp(app, bytes, name, type);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

async function saveInApp(app, bytes, name, type) {
    let defaultPath = name;
    try { defaultPath = await app.path.join(await app.path.downloadDir(), name); } catch { /* the dialog picks a folder */ }
    const ext = name.split('.').pop();
    const path = await app.dialog.save({ defaultPath, filters: [{ name: t(type === 'image/png' ? 'save.png' : 'save.json'), extensions: [ext] }] });
    if (path) await app.fs.writeFile(path, new Uint8Array(bytes));
    return path ?? null;
}
