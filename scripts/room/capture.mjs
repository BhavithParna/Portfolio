// Headless capture of the running dev server (port 3123).
//   node scripts/room/capture.mjs <outDir> [query] [WxH]
// Shots: loader, home, a hovered/selected prop, pages. SwiftShader: not performance numbers.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..').replace(/%20/g, ' ');
const require = createRequire(path.join(ROOT, '.work/tools/package.json'));
const { chromium } = require('playwright-core');
const out = path.resolve(process.argv[2] ?? path.join(ROOT, '.work/shots'));
const query = process.argv[3] ?? 'room=1';
const [W, H] = (process.argv[4] ?? '2000x1125').split('x').map(Number);
const select = process.argv[5] ?? 'reaction_timer';
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await context.route(/fonts\.(googleapis|gstatic)\.com/, async (route) => {
  try {
    const r = await fetch(route.request().url(), { headers: { 'user-agent': route.request().headers()['user-agent'] ?? '' } });
    await route.fulfill({ status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'text/css', 'access-control-allow-origin': '*' }, body: Buffer.from(await r.arrayBuffer()) });
  } catch { await route.fulfill({ status: 200, contentType: 'text/css', body: '' }); }
});
const page = await context.newPage();
const log = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => log.push(`pageerror: ${e}`));
await page.goto(`http://localhost:3123/?${query}`);
await page.waitForFunction(() => window.__roomApp?.handle(), null, { timeout: 60000 });
await sleep(400);
await page.screenshot({ path: path.join(out, 'loading.png') });
await page.evaluate(() => window.__roomApp.handle().ready);
await sleep(1500);
await page.screenshot({ path: path.join(out, 'loader-ready.png') });
await page.keyboard.press('Enter');
await sleep(3500);
await page.screenshot({ path: path.join(out, 'home.png') });
await page.evaluate((id) => window.__roomApp.handle().select(id), select);
await sleep(4000);
await page.screenshot({ path: path.join(out, 'sheet.png') });
await page.keyboard.press('Escape');
await sleep(3000);
await page.goto('http://localhost:3123/?plain=1');
await sleep(1500);
await page.screenshot({ path: path.join(out, 'pages.png') });
await browser.close();
console.log(log.length ? log.join('\n') : 'no console errors or warnings');
