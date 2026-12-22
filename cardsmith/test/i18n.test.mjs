import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STR, CHAPTER_ZH, ERR_ZH, t, setLang, errText } from '../i18n.js';
import { CHAPTERS, WORLD_CHAPTERS } from '../chapters.js';
import { CHECKS } from '../playtest.js';
import { TYPES } from '../world.js';
import { FIELDS } from '../card-view.js';
import { blockedMessage, unreachableMessage } from '../standalone/net.js';

// Latin words a Chinese screen may show: product names, and two names the user must type or find exactly
// (the CORS switch in LM Studio, Ollama's OLLAMA_ORIGINS setting). Token and AI are in SillyTavern's own Chinese.
const ALLOWED = ['SillyTavern', 'DeepSeek', 'Ollama', 'LM', 'Studio', 'PNG', 'JSON', 'API', 'Cardsmith', 'CORS', 'OLLAMA_ORIGINS', 'TXT', 'Token', 'AI'];
/** Latin words left in a Chinese string, after macros ({{char}}), placeholders ({name}), tags and addresses. */
export function latinWords(s) {
    const rest = String(s)
        .replace(/\{\{\w+\}\}|\{\w+\}|<[^>]*>|&\w+;|https?:\/\/\S*|\/v1\/chat\/completions/g, ' ');
    return (rest.match(/[A-Za-z][A-Za-z_'-]*/g) ?? []).filter(w => !ALLOWED.includes(w));
}
const BANNED = /代理|翻墙|proxy|OpenAI|Claude|Gemini/i;

const zhTexts = () => [
    ...Object.entries(STR).map(([k, v]) => [k, v.zh]),
    ...Object.entries(CHAPTER_ZH).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : [[`${k}.sub`, v.sub], [`${k}.out`, v.out]])),
    ...[...CHAPTERS, ...WORLD_CHAPTERS].flatMap(c => [[c.id, c.cn], ...c.questions.map(q => [q.key, q.cn])]),
    ...Object.entries(ERR_ZH).map(([k, v]) => [k, v]),
    ...['https://open.bigmodel.cn/v4', 'http://127.0.0.1:11434/v1', 'http://127.0.0.1:1234/v1', 'http://10.0.0.2/v1', 'https://x.com/v1']
        .flatMap(u => [[`blocked ${u}`, blockedMessage(u, true)], [`unreachable ${u}`, unreachableMessage(u, '', true)]]),
];

test('every UI string has English and Chinese', () => {
    for (const [k, v] of Object.entries(STR)) {
        assert.ok(typeof v.en === 'string' && v.en.trim(), `${k} has no English`);
        assert.ok(typeof v.zh === 'string' && v.zh.trim(), `${k} has no Chinese`);
        // The same placeholders in both ({s} and {entries} are English plurals, which Chinese does not need).
        const holes = (s) => [...new Set([...s.matchAll(/(?<!\{)\{(\w+)\}(?!\})/g)].map(m => m[1]).filter(x => x !== 's' && x !== 'entries'))].sort();
        assert.deepEqual(holes(v.zh), holes(v.en), `${k}: placeholders differ`);
    }
});

test('every chapter and question has Chinese', () => {
    for (const c of [...CHAPTERS, ...WORLD_CHAPTERS]) {
        assert.ok(c.cn && CHAPTER_ZH[c.id]?.sub && CHAPTER_ZH[c.id]?.out, `chapter ${c.id}`);
        for (const q of c.questions) assert.ok(q.cn && typeof CHAPTER_ZH[q.key] === 'string', `question ${q.key}`);
    }
});

test('Chinese text has no English words except product names', () => {
    for (const [k, s] of zhTexts()) {
        assert.deepEqual(latinWords(s), [], `${k}: ${s}`);
        assert.doesNotMatch(s, BANNED, `${k} mentions what it must not`);
    }
});

test('the English in the dictionary is the English the code uses', () => {
    for (const [id, c] of Object.entries(CHECKS)) {
        assert.equal(t(`pt.${id}`, null, 'en'), c.title, `pt.${id}`);
        assert.equal(t(`pt.${id}.fix`, null, 'en'), c.fix, `pt.${id}.fix`);
    }
    for (const [k, label, help] of FIELDS) {
        assert.equal(t(`field.${k}`, null, 'en'), label);
        assert.equal(t(`field.${k}.help`, null, 'en'), help);
    }
    for (const [k, v] of Object.entries(TYPES)) {
        assert.equal(t(`type.${k}`, null, 'en'), v.label);
        assert.equal(t(`type.${k}`, null, 'zh'), v.cn);
        assert.equal(t(`type.${k}.help`, null, 'en'), v.help);
    }
});

test('every error the code throws can be shown in Chinese', () => {
    const files = [...fs.readFileSync(new URL('../files.txt', import.meta.url), 'utf8').split('\n').filter(f => f.endsWith('.js')), 'standalone/host.js'];
    setLang('zh');
    try {
        for (const f of files) {
            const src = fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
            for (const m of src.matchAll(/throw new Error\((['`])((?:\\.|(?!\1).)*)\1\)/g)) {
                const msg = m[2].replace(/\\'/g, '\'').replace(/\$\{[^}]*\}/g, '401');
                if (/^Unknown question/.test(msg)) continue; // a bug in Cardsmith, not something a user can act on
                assert.notEqual(errText(msg), msg, `${f}: "${msg}" has no Chinese`);
            }
        }
        assert.equal(errText('Stopped.'), '已停止。');
        assert.match(errText('status 401: bad key'), /^接口返回错误 401：bad key$/);
        assert.equal(errText('status 413: The request is too large.'), `接口返回错误 413：${ERR_ZH['The request is too large.']}`); // Cardsmith's own words inside it
    } finally { setLang('en'); }
});

test('t fills placeholders, translates nested keys, and keeps macros', () => {
    assert.equal(t('chk.macroCase', { m: '{{Char}}', n: 'char' }, 'en'), '"{{Char}}" should be written in lower case: {{char}}.');
    assert.equal(t('chk.empty', { label: { t: 'field.first_mes' } }, 'zh'), '开场白是空的。');
    assert.equal(t('chk.singleBrace', {}, 'en'), 'Uses {char} or {user} with single braces; SillyTavern needs {{char}} and {{user}}.');
    assert.equal(t('no.such.key'), 'no.such.key');
});
