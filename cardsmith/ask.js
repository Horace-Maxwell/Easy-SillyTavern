// Asking the model, and what its errors mean. Services say the same thing in many ways, and inside SillyTavern
// the status code is often lost ("Payment Required" is all that is left of a 402), so the words count too.
import { askJson } from './model.js';

const text = (e) => String(e?.message ?? e ?? '');
const NO_KEY = /status 401\b|unauthori[sz]ed|authentication.{0,10}fail|(?:invalid|incorrect|wrong|missing).{0,20}api key/i;
const NO_MONEY = /status 402\b|payment required|insufficient.{0,20}(quota|balance|credit)|(account|low|no|out of) balance|余额/i;
const BUSY = /status (?:429|503)\b|rate limit|too many|too busy|overloaded/i;
// A gateway or the network hiccuped: worth trying again, once something has worked.
const BLIP = /status 50[0234]\b|internal server error|bad gateway|service unavailable|gateway time-?out|failed to fetch|networkerror|load failed|fetch failed|econnreset|timed? ?out/i;

export const noMoney = (e) => NO_MONEY.test(text(e));
export const noKey = (e) => NO_KEY.test(text(e));
/** Too many requests, or too many people: it passes. */
export const busy = (e) => BUSY.test(text(e)) && !noMoney(e);
/** Every other call will fail the same way (no model, wrong key, no money left): stop at once. */
export const fatal = (e) => noKey(e) || noMoney(e) || /no model|not connected/i.test(text(e));
/** It may well work when asked again: nothing is wrong with what was asked. */
export const passing = (e) => busy(e) || BLIP.test(text(e));

const sleep = (ms, signal) => new Promise((ok, fail) => { const id = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(id); fail(new Error('Stopped.')); }, { once: true }); });

/**
 * askJson that waits and asks again when the service is busy or, with `blips`, when it is briefly out of reach.
 * tries: how often it asks again; wait: how long before the first of those, longer each time.
 */
export async function ask(ctx, prompt, parse, signal, { blips = false, tries = 2, wait = 5000 } = {}) {
    for (let i = 0; ; i++) {
        try { return await askJson(ctx, prompt, parse, signal); } catch (e) {
            if (signal?.aborted || i >= tries || fatal(e) || !(blips ? passing(e) : busy(e))) throw e;
            await sleep(wait * (i + 1), signal);
        }
    }
}
