// Renders every logo image from the vector mark() in tools/brand.js, so icons always match the site:
//   icons/logo.svg, icons/icon-192.png, icons/icon-512.png (round emblem), icons/maskable-512.png and
//   icons/apple-touch-icon.png (edge to edge), and app/assets/* (phone app icon + splash sources).
// Run from the repo root: node tools/make_icons.mjs   (uses Playwright's Chromium to draw the SVG)
// For the phone app, then run in app/: npx capacitor-assets generate ... (see "icons" in app/package.json)
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
// Playwright may be installed globally (NODE_PATH) rather than in this repo
const { chromium } = createRequire(import.meta.url)('playwright');
const src = readFileSync(new URL('./brand.js', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('  // Mount LeConte'), src.indexOf('const wordmark'));
const mark = new Function('let uid = 0;\n' + body + '\nreturn mark;')();
const clean = s => s.replace(/<svg class="[^"]*"/, '<svg xmlns="http://www.w3.org/2000/svg"').replace(/ class="[^"]*"/g, '');
const SPLASH_BG = '#0e1612';
mkdirSync('icons', { recursive: true }); mkdirSync('app/assets', { recursive: true });
writeFileSync('icons/logo.svg', clean(mark(512)));

const browser = await chromium.launch();
const page = await browser.newPage();
async function shot(file, size, inner, bg = 'transparent') {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;width:${size}px;height:${size}px;background:${bg};display:flex;align-items:center;justify-content:center">${inner}</body></html>`);
  await page.screenshot({ path: file, omitBackground: bg === 'transparent' });
}
const round = px => clean(mark(px));
const full = px => clean(mark(px, { full: true }));
await shot('icons/icon-192.png', 192, round(192));
await shot('icons/icon-512.png', 512, round(512));
await shot('icons/maskable-512.png', 512, full(512));
await shot('icons/apple-touch-icon.png', 180, full(180));
await shot('app/assets/icon-only.png', 1024, full(1024));          // iOS + older Android
await shot('app/assets/icon-background.png', 1024, full(1024));    // Android adaptive: the whole scene is the background layer
await shot('app/assets/icon-foreground.png', 1024, '');            // ...and the foreground layer is left empty
for (const f of ['splash.png', 'splash-dark.png']) await shot('app/assets/' + f, 2732, round(760), SPLASH_BG);
await browser.close();
console.log('logo images built from the LeConte Sunset mark in tools/brand.js');
