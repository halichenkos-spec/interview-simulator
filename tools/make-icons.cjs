// Створює PNG-іконки з site/icons/icon.svg. Запуск: node tools/make-icons.cjs site/icons (потрібен Playwright)
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const dir = process.argv[2];
  const svg = fs.readFileSync(dir + '/icon.svg', 'utf8');
  const b = await chromium.launch();
  const p = await b.newPage();
  for (const [name, size, pad, solid] of [['icon-180', 180, 0, true], ['icon-192', 192, 0], ['icon-512', 512, 0], ['icon-maskable-512', 512, 0.12]]) {
    await p.setViewportSize({ width: size, height: size });
    const inner = Math.round(size * (1 - 2 * pad));
    const src = solid ? svg.replace(' rx="112"', '') : svg;
    const body = pad
      ? `<div style="width:${size}px;height:${size}px;background:#0b3d6e;display:grid;place-items:center">${svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div>`
      : src.replace('<svg ', `<svg width="${size}" height="${size}" `);
    await p.setContent(`<html><body style="margin:0;background:transparent">${body}</body></html>`);
    await p.screenshot({ path: `${dir}/${name}.png`, omitBackground: true });
  }
  await b.close();
})();
