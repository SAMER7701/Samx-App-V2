import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function runBrowserScript(relPath) {
  const code = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
  const ctx = { window: {}, globalThis: {} };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.runInNewContext(code, ctx, { filename: relPath });
  return ctx;
}

describe('SAMX Financial Math, Offline Asset Integrity, i18n & Accessibility CSS', () => {
  it('distributes daily/staff targets without rounding drift across prime denominators', () => {
    const ctx = runBrowserScript('libs/samx-math.js');
    const { distributeExact, sumExact, toFiniteNonNegative } = ctx.SAMXMath;

    const split3 = Array.from(distributeExact(10000, 3, 0));
    assert.deepEqual(split3, [3334, 3333, 3333]);
    assert.equal(sumExact(split3, 0), 10000);

    const split7 = Array.from(distributeExact(50000, 7, 0));
    assert.equal(split7.length, 7);
    assert.equal(sumExact(split7, 0), 50000);

    const split31 = Array.from(distributeExact(123975, 31, 0));
    assert.equal(sumExact(split31, 0), 123975);

    const decimalSplit = Array.from(distributeExact(100, 3, 2));
    assert.deepEqual(decimalSplit, [33.34, 33.33, 33.33]);
    assert.equal(sumExact(decimalSplit, 2), 100);

    assert.equal(toFiniteNonNegative(-50, 0), 0);
    assert.equal(toFiniteNonNegative(NaN, 0), 0);
    assert.equal(toFiniteNonNegative('420.5', 0), 420.5);
  });

  it('maintains 100% key parity between ar.js and en.js i18n bundles', () => {
    const arCtx = runBrowserScript('libs/i18n/ar.js');
    const enCtx = runBrowserScript('libs/i18n/en.js');
    const arKeys = new Set(Object.keys(arCtx.SAMX_i18n_ar || {}));
    const enKeys = new Set(Object.keys(enCtx.SAMX_i18n_en || {}));

    const missingInEn = [...arKeys].filter(k => !enKeys.has(k));
    const missingInAr = [...enKeys].filter(k => !arKeys.has(k));

    assert.deepEqual(missingInEn, [], `Keys missing in en.js: ${missingInEn.join(', ')}`);
    assert.deepEqual(missingInAr, [], `Keys missing in ar.js: ${missingInAr.join(', ')}`);
    assert.ok(arKeys.has('auth.setup.title'));
    assert.ok(arKeys.has('auth.rotate.title'));
    assert.ok(arKeys.has('sync.conflictTitle'));
  });

  it('ensures seed-data.js contains zero production users/credentials and app.js has no hardcoded 7701 fallback', () => {
    const seedCtx = runBrowserScript('seed-data.js');
    assert.equal(seedCtx.SAMX_SEED.isCleanDefault, true);
    assert.deepEqual(Array.from(seedCtx.SAMX_SEED.data.users), []);
    assert.deepEqual(Array.from(seedCtx.SAMX_SEED.data.branches), []);
    assert.deepEqual(Array.from(seedCtx.SAMX_SEED.data.staff), []);

    const appJs = fs.readFileSync(path.join(rootDir, 'app.js'), 'utf8');
    assert.equal(appJs.includes("'7701'"), false, 'Legacy fallback PIN 7701 must not exist in app.js');
  });

  it('bundles all libraries locally with zero external CDNs and precaches every local asset in service-worker.js', () => {
    const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
    const dbJs = fs.readFileSync(path.join(rootDir, 'db.js'), 'utf8');
    const appJs = fs.readFileSync(path.join(rootDir, 'app.js'), 'utf8');
    const swJs = fs.readFileSync(path.join(rootDir, 'service-worker.js'), 'utf8');

    assert.equal(/https?:\/\//i.test(html), false, 'index.html must not contain external http/https URLs');
    assert.equal(/https?:\/\//i.test(dbJs), false, 'db.js must not load Dexie from external CDN');
    assert.equal(/https?:\/\/[^\s'"]*(cdn|unpkg|jsdelivr|cloudflare)/i.test(appJs), false, 'app.js must not point to external CDNs');

    const swMatch = swJs.match(/const\s+STATIC_ASSETS\s*=\s*\[([\s\S]*?)\];/);
    assert.ok(swMatch, 'service-worker.js must define STATIC_ASSETS');
    const swAssets = new Set(
      Array.from(swMatch[1].matchAll(/'([^']+)'/g)).map(m => m[1].replace(/^\.\//, '').replace(/^\//, ''))
    );

    const localLibRefs = [
      'libs/vue.global.prod.js',
      'libs/chart.umd.min.js',
      'libs/dexie.min.js',
      'libs/samx-math.js',
      'libs/xlsx.bundle.js',
      'libs/html-to-image.min.js',
      'libs/html2canvas.min.js',
      'libs/jspdf.umd.min.js',
      'libs/jspdf.plugin.autotable.min.js',
      'libs/Amiri-Regular.ttf',
      'libs/cairo-base64.css',
      'libs/saudi-riyal-font.css',
      'libs/i18n/ar.js',
      'libs/i18n/en.js',
      'libs/i18n/index.js',
      'seed-data.js',
      'styles.css',
      'app.js',
      'db.js',
      'manifest.json',
      'samx-logo.svg',
      'icon-192.png',
      'icon-512.png',
      'icon-maskable-512.png',
    ];

    for (const rel of localLibRefs) {
      assert.equal(fs.existsSync(path.join(rootDir, rel)), true, `Missing local asset on disk: ${rel}`);
      assert.equal(swAssets.has(rel), true, `Missing asset in service-worker.js STATIC_ASSETS: ${rel}`);
    }
  });

  it('enforces WCAG / iOS zoom / reduced-motion / semantic modal accessibility rules', () => {
    const css = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');
    const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

    assert.match(css, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)/);
    assert.match(css, /\.modal-close-btn[\s\S]*width:\s*44px[\s\S]*height:\s*44px/);
    assert.match(css, /font-size:\s*16px\s*!important/);
    assert.match(css, /inset-inline-start:/);

    assert.equal(html.includes('role="dialog"'), true);
    assert.equal(html.includes('aria-modal="true"'), true);
  });
});
