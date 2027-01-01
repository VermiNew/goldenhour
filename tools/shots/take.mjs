/*
  `npm run shots`: screenshots of the garden from its fixed viewpoints, for
  checking how it looks after a change.

  Needs a running dev server (`npm run dev`) and Chrome or Chromium:
    CHROME=/path/to/chrome npm run shots -- --preset=high --shots=0,1,2 --size=1600x900

  Pictures go to shots/ (git-ignored). In a machine without a graphics card the
  browser draws with a software renderer: slow, but the picture is the same.
*/
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const args = new Map(process.argv.slice(2).map(a => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
const base = args.get('url') ?? 'http://localhost:5180/';
const preset = args.get('preset') ?? 'high';
const shots = (args.get('shots') ?? '0,1,2,3,4,5').split(',');
const [width, height] = (args.get('size') ?? '1600x900').split('x').map(Number);
const time = args.get('time') ?? '12.5';
const executablePath = process.env.CHROME ?? '/usr/bin/google-chrome';

mkdirSync('shots', { recursive: true });
const browser = await chromium.launch({
  executablePath,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--font-render-hinting=none'],
});
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
page.on('console', msg => {
  if (msg.type() === 'error' || msg.type() === 'warning') console.log(`[browser ${msg.type()}] ${msg.text()}`);
});
page.on('pageerror', err => console.log(`[page error] ${err.message}`));

for (const shot of shots) {
  // --extra="player&avatar=Female_Adult_01&view=front" adds URL parameters (see src/main.ts).
  const extra = args.get('extra') ? `&${args.get('extra')}` : '';
  const url = `${base}?preset=${preset}&shot=${shot}&time=${time}${extra}`;
  const started = Date.now();
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.goldenhour?.ready === true, null, { timeout: 600_000, polling: 1000 });
  // Let the loading screen fade and a few frames settle.
  await page.waitForTimeout(Number(args.get('settle') ?? 4000));
  const file = `shots/${preset}-${shot}${args.get('name') ? `-${args.get('name')}` : ''}.png`;
  await page.screenshot({ path: file });
  const info = await page.evaluate(() => {
    const r = window.goldenhour?.renderer?.info;
    return r ? `${r.render.calls} draw calls, ${(r.render.triangles / 1e6).toFixed(2)} M triangles (last pass)` : '';
  });
  console.log(`✓ ${file} (${Math.round((Date.now() - started) / 1000)} s) ${info}`);
}
await browser.close();
