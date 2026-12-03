// Typeset the equations shown in the overview animation with KaTeX and save them as transparent PNGs
// in media/eq-*.png, where hero.js loads them. Needs Google Chrome and puppeteer-core:
//   node research/soundweaver/video/formulas.mjs
import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const here = path.dirname(fileURLToPath(import.meta.url));
const media = args.media || path.join(here, '..', 'media');
const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// Equations of the paper: the path objective (Eq. 4) and the reward of the Skip Gater (Eq. 6) with
// its terms labelled. hero.js assumes a font size of 80 px.
const L = (...lines) => String.raw`\textcolor{#8b94a5}{\footnotesize\begin{gathered}${lines.map(s => String.raw`\textsf{${s}}`).join(String.raw`\\[-4pt]`)}\end{gathered}}`;
const EQ = {
  objective: String.raw`\begin{aligned}\max_{v_1\to\cdots\to v_n}\;&(1-\alpha)\sum_{m=1}^{n}\rho(v_m)\\[6pt] &+\;\alpha\sum_{m=2}^{n}\omega(v_{m-1},v_m)\end{aligned}`,
  reward: String.raw`r(x,k)=\underbrace{\Delta E(x,k)}_{${L('serving benefit', 'of skipping')}}+\;\beta\,\underbrace{\widetilde Q(x,k)}_{${L('quality of', 'the output')}}`,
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
