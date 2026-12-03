// Render the SoundWeaver overview animation (hero.js) to media/soundweaver-overview.mp4.
//
// Needs Google Chrome, ffmpeg, and puppeteer-core (npm i puppeteer-core). From the repo root:
//   node research/soundweaver/video/render.mjs [--fps 30] [--still 17.5]
// --still T writes a single PNG of time T (for checking a frame) instead of the video.
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const fps = +(args.fps || 30);
const here = args.here || path.dirname(fileURLToPath(import.meta.url));
const media = args.media || path.join(here, '..', 'media');
const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--force-color-profile=srgb'] });
const page = await browser.newPage();
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(path.join(here, 'render.html')).href, { waitUntil: 'networkidle0' });
await page.waitForFunction('window.READY === true');
// The fonts come from Google Fonts. Without them the canvas falls back silently, so stop instead.
const fonts = await page.evaluate(() => document.fonts.check('60px "Instrument Serif"') && document.fonts.check('500 20px "IBM Plex Mono"'));
if (!fonts) { console.error('fonts did not load (network?); not rendering'); await browser.close(); process.exit(1); }
const duration = await page.evaluate('SWHero.DURATION');
const canvas = await page.$('canvas');

if (args.still) {
  await page.evaluate(t => window.renderAt(t), +args.still);
  const out = args.out || path.join(here, `still-${args.still}.png`);
  await canvas.screenshot({ path: out });
  console.log('wrote', out);
  await browser.close();
  process.exit(0);
}

const out = path.join(media, 'soundweaver-overview.mp4');
const ff = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });

const total = Math.round(duration * fps);
for (let f = 0; f < total; f++) {
  await page.evaluate(t => window.renderAt(t), f / fps);
  const buf = await canvas.screenshot({ type: 'png' });
  if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  if (f % fps === 0) process.stdout.write(`\r${f}/${total}`);
}
ff.stdin.end();
await new Promise(r => ff.on('close', r));
await page.evaluate(() => window.renderAt(SWHero.POSTER)); // the composed path and its prior
await canvas.screenshot({ path: path.join(media, 'soundweaver-overview-poster.jpg'), type: 'jpeg', quality: 85 });
console.log(`\nwrote ${out}`);
await browser.close();
