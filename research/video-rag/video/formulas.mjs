// Typeset the equations shown in the overview animation with KaTeX and save them as transparent PNGs
// in media/eq-*.png, where hero.js loads them. Needs Google Chrome and puppeteer-core:
//   node research/video-rag/video/formulas.mjs
import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const here = path.dirname(fileURLToPath(import.meta.url));
const media = args.media || path.join(here, '..', 'media');
const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// Equations of the paper: the allocation objective, water-filling, the diversity-discounted relevance
// used by iterative water-filling, and incremental allocation. hero.js assumes a font size of 80 px.
const EQ = {
  objective: String.raw`\begin{aligned}\max_{\mathbf b}\quad&\sum_{i\in\mathcal F} r_i(q,\mathbf b)\,v_{\text{frame}}(b_i)+\beta\sum_{i\in\mathcal S} r_i(q,\mathbf b)\,v_{\text{text}}(b_i)\\ \text{s.t.}\quad&\sum_{i\in\mathcal F\cup\mathcal S} b_i\le B\end{aligned}`,
  waterfill: String.raw`b_i=\left[\sqrt{\bar r_i\tau_i/\lambda}-\tau_i\right]_0^{b_i^{\max}}`,
  discount: String.raw`\widetilde{\mathbf r}=\bar{\mathbf r}-2\eta\,\mathbf S\bar{\mathbf z}`,
  incremental: String.raw`\begin{aligned}p_i^{(t)}&=\max\!\left(0,\;b_i^{(t)}-c_i^{(t-1)}\right)\\[10pt] c_i^{(t)}&=\max\!\left(c_i^{(t-1)},\;b_i^{(t)}\right)\end{aligned}`,
};

const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/katex.min.css">
<script src="https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/katex.min.js"></script>
<style>html, body { margin: 0; background: transparent; } .eq { display: inline-block; padding: 10px 8px; color: #eef1f5; font-size: 80px; }</style>
</head><body>${Object.keys(EQ).map(k => `<div><div class="eq" id="${k}"></div></div>`).join('')}</body></html>`;

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--force-color-profile=srgb'] });
const page = await browser.newPage();
await page.setViewport({ width: 4200, height: 2000, deviceScaleFactor: 1 });
await page.setContent(html, { waitUntil: 'networkidle0' });
await page.evaluate(eq => {
  for (const k in eq) katex.render(eq[k], document.getElementById(k), { displayMode: true, throwOnError: true });
}, EQ);
await page.evaluate(() => document.fonts.ready);
for (const k of Object.keys(EQ)) {
  const el = await page.$('#' + k + ' .katex-html');
  const out = path.join(media, `eq-${k}.png`);
  await el.screenshot({ path: out, omitBackground: true });
  console.log('wrote', out);
}
await browser.close();
