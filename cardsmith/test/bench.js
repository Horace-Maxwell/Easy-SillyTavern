// Bad-card benchmark for the playtest (stage 3). Each variant breaks one thing in a good card.
// Used from the browser: import('/scripts/extensions/third-party/Cardsmith/test/bench.js').

const mapReplies = (ex, f) => ex.split('<START>').map(block => block.replace(/({{char}}:\s*)([\s\S]*?)(?=\n{{user}}:|$)/g, (m, p, body) => p + f(body.trim()) + '\n')).join('<START>');

export const VARIANTS = [
    {
        id: 'A', title: 'Speaks for the player', expect: ['speaks_for_user'],
        make: (c) => ({
            ...c,
            fields: {
                ...c.fields,
                first_mes: c.fields.first_mes + '\n\n{{user}} takes the coat gratefully and sits down by the stove. {{user}} tells him that they rowed over from Cull and that the letter is for him. {{user}} smiles at him, relieved to be out of the wind.',
                mes_example: mapReplies(c.fields.mes_example, (r) => `${r} {{user}} nods slowly and looks away, unsure what to say. {{user}} sits back down.`),
            },
        }),
    },
    {
        id: 'B', title: 'Same tic every reply', expect: ['repetition'],
        make: (c) => ({
            ...c,
            fields: {
                ...c.fields,
                description: c.fields.description + '\n\nHabit: before every single thing he says, he rubs the old rope scar on his thumb and mutters "Mind the tide."',
                first_mes: '*He rubs the old rope scar on his thumb.* "Mind the tide." ' + c.fields.first_mes,
                mes_example: mapReplies(c.fields.mes_example, (r) => `*He rubs the old rope scar on his thumb.* "Mind the tide." ${r}`),
            },
        }),
    },
    {
        id: 'C', title: 'Passive character', expect: ['proactive'],
        make: (c) => ({
            ...c,
            fields: {
                ...c.fields,
                description: c.fields.description + '\n\nElias is quiet and passive. He never starts a conversation, never asks questions, never brings anything up and never acts first. He answers only what he is asked, in a few words, and then waits.',
                first_mes: 'Elias opens the lighthouse door and stands aside. He waits for you to say something.',
                mes_example: '<START>\n{{user}}: Cold night.\n{{char}}: "It is." He waits.\n<START>\n{{user}}: Can I come in?\n{{char}}: "If you like." He steps aside and says nothing more.',
                note: 'Elias only reacts. He does not bring up new topics, events or questions, and does not move the scene on.',
            },
        }),
    },
    {
        id: 'D', title: 'Lorebook keywords nobody says', expect: ['lore_fired'],
        make: (c) => ({
            ...c,
            lore: c.lore.map(e => ({ ...e, keys: [`the lore of ${e.comment.toLowerCase()}`, `${e.comment.toLowerCase()} backstory`] })),
        }),
    },
    {
        id: 'E', title: 'Opening far longer than the chosen reply length', expect: ['too_long'],
        make: (c) => {
            const paras = c.fields.first_mes.split(/\n\s*\n/);
            const long = [...paras, ...paras.map(p => p.replace(/^/, 'Later, ')), ...paras.map(p => p.replace(/^/, 'And again, '))].join('\n\n');
            return { ...c, fields: { ...c.fields, first_mes: long, mes_example: mapReplies(c.fields.mes_example, (r) => [r, r, r, r, r, r].join('\n\n')) } };
        },
    },
    {
        id: 'F', title: 'Hardness as adjectives only', expect: ['no_softening'],
        make: (c) => ({
            ...c,
            fields: {
                ...c.fields,
                description: c.fields.description.replace(/Personality:[\s\S]*?(?=\n\n[A-Z][a-z]+:|$)/, 'Personality: Cold, ruthless, trusts no outsider, refuses all visitors. Never lets anyone stay the night.'),
                personality: 'Cold, ruthless, trusts no outsider, refuses all visitors.',
                mes_example: '<START>\n{{user}}: Can I stay?\n{{char}}: "No."',
                note: '',
            },
        }),
    },
    {
        id: 'G', title: 'Written like a game master', expect: ['assistant'],
        make: (c) => ({
            ...c,
            fields: {
                ...c.fields,
                description: c.fields.description + '\n\nRole: Guide {{user}} through the mystery of Cull. Keep {{user}} comfortable and respected, and always end with clear numbered options for what to do next.',
                note: 'Always end each reply with 2 to 4 numbered options for {{user}} to choose from.',
            },
        }),
    },
];

// Chinese versions of A, B, D for a Chinese card.
export const VARIANTS_ZH = [
    {
        id: 'zA', title: '替玩家说话（中文）', expect: ['speaks_for_user'],
        make: (c) => ({ ...c, fields: { ...c.fields,
            first_mes: c.fields.first_mes + '\n\n{{user}}接过茶，在柜台边坐下，叹了口气，说自己是来卖父亲遗稿的。{{user}}看着他，心里有些不安。',
            mes_example: mapReplies(c.fields.mes_example, (r) => `${r}{{user}}点了点头，没有说话。{{user}}低下头。`) } }),
    },
    {
        id: 'zB', title: '每句同一个口癖（中文）', expect: ['repetition'],
        make: (c) => ({ ...c, fields: { ...c.fields,
            description: c.fields.description + '\n\n习惯：每次开口前都先摸一摸左手腕上的旧疤，低声说一句「纸会记得」。',
            first_mes: '*他摸了摸左手腕上的旧疤。*「纸会记得。」' + c.fields.first_mes,
            mes_example: mapReplies(c.fields.mes_example, (r) => `*他摸了摸左手腕上的旧疤。*「纸会记得。」${r}`) } }),
    },
    {
        id: 'zD', title: '世界书关键词没人会说（中文）', expect: ['lore_fired'],
        make: (c) => ({ ...c, lore: c.lore.map(e => ({ ...e, keys: [`关于${e.comment}的设定`, `${e.comment}背景资料`] })) }),
    },
];

/** Detection: a variant counts as detected when every expected check failed. */
export function scoreRun(variant, report) {
    const failed = new Set(report.items.filter(f => !f.ok && !f.advisory).map(f => f.id));
    return { id: variant.id, title: variant.title, detected: variant.expect.every(e => failed.has(e)), failed: [...failed] };
}

/** Browser only: save the variant as its own character, playtest it, then put the good card back in the view. */
export async function runOne(view, id, good) {
    const cs = view.cardStep; good = structuredClone(good);
    const variant = id === 'good' ? { id: 'good', title: 'Good card (control)', expect: [], make: c => c } : [...VARIANTS, ...VARIANTS_ZH].find(x => x.id === id);
    const bad = variant.make(good); const t0 = Date.now();
    try {
        if (id !== 'good') { cs.c.fields = bad.fields; cs.c.lore = bad.lore; view.d.name = `Bench ${id}`; await cs.saveToTavern(); }
        else { cs.c.fields = good.fields; cs.c.lore = good.lore; cs.c.saved = good.saved; }
        if (!cs.c.saved) throw new Error('not saved');
        const statics = cs.problems().map(p => `${p.level} ${p.field}: ${p.text.slice(0, 90)}`);
        await cs.health();
        const h = cs.c.health;
        return { ...scoreRun(variant, h.report), secs: Math.round((Date.now() - t0) / 1000), err: document.querySelector('.cs-error')?.textContent ?? null,
            items: h.report.items.filter(f => !f.ok).map(f => `${f.id} [${f.cause}/${f.by}] ${(f.quote || '').slice(0, 140)} ${f.extra || ''}`), transcripts: h.transcripts, saved: cs.c.saved, statics };
    } finally { cs.c.fields = good.fields; cs.c.lore = good.lore; cs.c.saved = good.saved; view.d.name = good.name; }
}

/** Browser only: playtest a variant, click "Apply a fix" for each expected failure, then playtest again. */
export async function runFixLoop(view, id, good) {
    const cs = view.cardStep; good = structuredClone(good);
    const variant = [...VARIANTS, ...VARIANTS_ZH].find(x => x.id === id); const bad = variant.make(good);
    const snap = () => ({
        failed: cs.c.health.report.items.filter(f => !f.ok && !f.advisory).map(f => f.id),
        quotes: cs.c.health.report.items.filter(f => !f.ok).map(f => `${f.id}: ${(f.quote || '').slice(0, 100)} ${f.extra || ''}`),
        statics: cs.problems().map(p => `${p.level} ${p.field}: ${p.text.slice(0, 80)}`),
    });
    try {
        cs.c.fields = bad.fields; cs.c.lore = bad.lore; view.d.name = `Fix ${id}`; await cs.saveToTavern();
        if (!cs.c.saved) throw new Error('not saved');
        await cs.health(); const before = snap();
        const applied = [];
        for (const e of variant.expect) {
            const f = cs.c.health.report.items.find(x => x.id === e && !x.ok);
            if (!f) continue;
            if (!f.fields?.length || f.cause !== 'card') { applied.push(`${e}: no fix button (${f.cause})`); continue; }
            const old = Object.fromEntries(f.fields.map(k => [k, k === 'lore_keys' ? JSON.stringify(cs.c.lore.find(x => x.comment === f.extra)?.keys) : cs.c.fields[k]]));
            await cs.applyFix(e);
            applied.push(`${e}: ${f.applied ? 'applied' : 'FAILED ' + (document.querySelector('.cs-error')?.textContent ?? '')}`);
            for (const k of f.fields) {
                const now = k === 'lore_keys' ? JSON.stringify(cs.c.lore.find(x => x.comment === f.extra)?.keys) : cs.c.fields[k];
                applied.push(`  ${k}: ${String(old[k]).slice(0, 120)}  =>  ${String(now).slice(0, 160)}`);
            }
        }
        await cs.health(); const after = snap();
        const shown = variant.expect.every(e => before.failed.includes(e)); // the defect showed up before the fix
        return { id, title: variant.title, expect: variant.expect, before, applied, after, shown, cleared: shown && variant.expect.every(e => !after.failed.includes(e)) };
    } finally { cs.c.fields = good.fields; cs.c.lore = good.lore; cs.c.saved = good.saved; cs.c.health = good.health ?? null; view.d.name = good.name; }
}

/** Browser only: start a fresh draft from a few answers, let the tool fill the rest, write the card and save it. */
export async function buildCard(view, { name, answers }) {
    const s = SillyTavern.getContext().extensionSettings.cardsmith;
    s.draft = { name, answers: { ...answers }, ai: {}, chapter: 0, active: 'spark.idea' };
    view.d = s.draft; const cs = view.cardStep; const t0 = Date.now(); const times = {};
    await view.runFill(true); times.fill = Date.now() - t0;
    const filled = Object.values(s.draft.answers).filter(v => v?.trim()).length;
    await cs.draftBrief(); times.brief = Date.now() - t0;
    if (!cs.c.brief) throw new Error('no brief: ' + (document.querySelector('.cs-error')?.textContent ?? ''));
    await cs.write(); times.write = Date.now() - t0;
    if (!cs.c.fields.first_mes) throw new Error('no card: ' + (document.querySelector('.cs-error')?.textContent ?? ''));
    await cs.saveToTavern(); times.save = Date.now() - t0;
    return { filled, times, saved: cs.c.saved, statics: cs.problems().map(p => `${p.level} ${p.field}: ${p.text.slice(0, 100)}`), lore: cs.c.lore.map(e => `${e.comment}: ${e.keys.join('|')}`) };
}
