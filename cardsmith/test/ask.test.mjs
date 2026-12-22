// What the model's errors mean, with and without a status code (SillyTavern often passes on the words only).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ask, busy, fatal, noKey, noMoney, passing } from '../ask.js';

test('errors are told apart by their words too', () => {
    for (const m of ['status 401: x', 'Authentication Fails (no such user)', 'Unauthorized', 'Incorrect API key provided']) assert.ok(noKey(m) && fatal(m) && !passing(m), m);
    for (const m of ['status 402: x', 'Payment Required', 'Insufficient Balance', '余额不足']) assert.ok(noMoney(m) && fatal(m), m);
    for (const m of ['status 429: slow down', 'Too Many Requests', 'Service is too busy']) assert.ok(busy(m) && passing(m) && !fatal(m), m);
    assert.ok(!busy('status 429: insufficient_quota, check your balance: insufficient quota'), 'no money is not "busy"');
    for (const m of ['Internal Server Error', 'Bad Gateway', 'status 504: x', 'Failed to fetch']) assert.ok(passing(m) && !fatal(m), m);
    for (const m of ['The model replied, but with no usable options.', 'status 400: bad request']) assert.ok(!passing(m) && !fatal(m), m);
});

test('a busy service is asked again; anything else is said at once', async () => {
    const run = async (errors, opts) => {
        let calls = 0; const ctx = { cardsmithCall: async () => { const e = errors[calls++]; if (e) throw new Error(e); return '{"a":1}'; } };
        try { return [calls, await ask(ctx, { system: '', user: '' }, JSON.parse, undefined, { wait: 1, ...opts }), calls]; } catch (e) { return [e.message, calls]; }
    };
    assert.deepEqual((await run(['status 429: x', 'status 429: x'])).slice(1), [{ a: 1 }, 3]);
    assert.deepEqual(await run(['status 429: x', 'status 429: x', 'status 429: x']), ['status 429: x', 3]);
    assert.deepEqual(await run(['status 500: x']), ['status 500: x', 1]);
    assert.equal((await run(['status 500: x'], { blips: true }))[2], 2);
    assert.deepEqual(await run(['status 401: x'], { blips: true }), ['status 401: x', 1]);
});
