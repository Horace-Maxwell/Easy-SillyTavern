// Undo on "Check names": the lorebook goes back with the names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NamesView } from '../names-view.js';
import { diffLore } from '../review.js';

const entry = (src, comment, rev = 0) => ({ type: 'npc', src, rev, comment, keys: [comment], content: `${comment}.` });

test('undoing a merge that was already written takes the lorebook back, and offers it to one opened since', async () => {
    const before = [entry(1, 'Ann'), entry(2, 'Bea'), entry(3, 'Cal')];
    const s = { recs: [1, 2, 3], written: { 1: 'a', 2: 'b', 3: 'c' }, revs: {}, rev: 0, stage: 'done', who: [], nextId: 4, lore: before };
    const names = new NamesView({ state: s, storeAll: async () => {} }); names.all = ['all'];
    names.snap(s);
    const merged = [{ ...entry(1, 'Ann', 1), keys: ['Ann', 'Bea'], content: 'Ann, also Bea.' }, entry(3, 'Cal')];
    Object.assign(s, { recs: [1, 3], written: { 1: 'ab', 3: 'c' }, revs: { 1: 1 }, rev: 1, lore: merged });
    await names.back(s);
    assert.deepEqual(s.lore.map(e => e.comment), ['Ann', 'Bea', 'Cal']);
    // The user had taken over the merged lorebook (round 1): Ann is as before, Bea is back, Cal is not touched.
    const d = diffLore(merged, s.lore, { same: true, rev: 1 });
    assert.deepEqual(d.map(x => [x.kind, x.new?.comment]), [['change', 'Ann'], ['add', 'Bea']]);
    // Someone still on the first lorebook has nothing to look at.
    assert.deepEqual(diffLore(before, s.lore, { same: true, rev: 0 }), []);
});

test('undoing a merge that was not written yet leaves the lorebook alone', async () => {
    const lore = [entry(1, 'Ann')]; const s = { recs: [1], written: {}, revs: {}, rev: 0, stage: 'done', who: [], nextId: 2, lore };
    const names = new NamesView({ state: s, storeAll: async () => {} }); names.all = []; names.snap(s);
    Object.assign(s, { stage: 'write', rev: 1 }); await names.back(s);
    assert.equal(s.lore, lore); assert.equal(s.rev, 0); assert.equal(s.stage, 'done');
});
