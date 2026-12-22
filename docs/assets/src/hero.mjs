// docs/assets/hero.webp and hero-en.webp from hero.html:   node docs/assets/src/hero.mjs
// Needs Playwright, which cardsmith/ already has (npm ci in cardsmith/).
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '../../../cardsmith/node_modules/playwright/index.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const browser = await chromium.launch();
for (const [lang, name] of [['zh', 'hero'], ['en', 'hero-en']]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
    await page.goto(`file://${here}/hero.html#${lang}`); await page.locator('#tavern img').evaluate(im => im.decode());
    const png = (await page.screenshot({ omitBackground: true })).toString('base64');
    const webp = await page.evaluate(async (b) => {
        const im = new Image(); im.src = `data:image/png;base64,${b}`; await im.decode();
        const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height; cv.getContext('2d').drawImage(im, 0, 0);
        return cv.toDataURL('image/webp', 0.92).split(',')[1];
    }, png);
    fs.writeFileSync(path.join(here, '..', `${name}.webp`), Buffer.from(webp, 'base64')); await page.close();
}
await browser.close();
