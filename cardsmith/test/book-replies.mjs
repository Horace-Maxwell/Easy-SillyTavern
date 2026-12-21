// Fake model replies for "From a book" (book.js), shared by mock-llm.mjs and demo-llm.mjs.
export function bookReply(task, u, tag) {
    // From a book: names are the 2-3 character words before 说/道/在 in the passage, and each fact quotes the
    // sentence it comes from, so the quote check passes; one fact carries a made-up quote that must be dropped.
    if (task === 'book_extract') {
        const passage = u.split('"""')[1] ?? '';
        const found = new Map();
        for (const m of passage.matchAll(/([\u4e00-\u9fff]{2,3})(?:说|道|在|是)([^。\n]{2,20})/g)) if (!found.has(m[1])) found.set(m[1], m[0]);
        const entries = [...found].slice(0, 6).map(([name, quote], i) => ({ name, kind: i % 3 === 2 ? 'place' : 'person', aliases: [], facts: [{ text: `${name}的事（${tag}）`, quote }, { text: '编出来的', quote: '这句话不在书里出现过' }] }));
        return `<think>reading</think>${JSON.stringify({ entries })}`;
    }
    // Wrong on purpose: the watchman and the girl looking for her brother are two people, for "Who is who" to split.
    if (task === 'book_aliases') {
        const ids = ['沈砚', '林晚'].map(n => u.match(new RegExp(`^(\\d+)\\. ${n}(?=（| )`, 'm'))?.[1]);
        return JSON.stringify({ same: ids.every(Boolean) ? [ids.map(Number)] : [] });
    }
    if (task === 'book_entries') {
        const ids = [...u.matchAll(/^## id (\d+): (\S+?)(?:（|\s)/gm)].map(m => ({ id: Number(m[1]), name: m[2] }));
        return JSON.stringify({ entries: ids.map(({ id, name }) => ({ id, content: `${name}是书里的人（${tag}）。` })) });
    }
    // A card from the book: the first lines offered; answers that rest on the first note, and a few that rest on none.
    if (task === 'book_lines') return JSON.stringify({ lines: [...u.matchAll(/^(\d+)\. \(/gm)].slice(0, 3).map(m => ({ n: Number(m[1]), when: '平时' })) });
    if (task === 'book_person' || task === 'book_stage') {
        const who = u.match(/^PERSON: (.*)$/m)[1]; const keys = u.match(/^KEYS: (.*)$/m)[1].split(',');
        return `<think>notes</think>${JSON.stringify({ answers: Object.fromEntries(keys.map(k => [k, { text: `${who}的回答（${tag}）。`, from: k.startsWith('hooks') || k.startsWith('opening') ? [] : [1] }])) })}`;
    }
    if (task === 'book_secret') return JSON.stringify({ answers: { 'backstory.secret': { text: `后来才说破的事（${tag}）。`, from: [1] } } });
    if (task === 'book_overview') return JSON.stringify({ overview: `这是一个雾气笼罩的小镇（${tag}）。`, rules: [{ title: '雾', content: '雾里不能点火。' }] });
    return null;
}
