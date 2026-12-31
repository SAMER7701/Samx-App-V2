import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import worker from '../worker.js';

function createMockD1() {
  const meta = new Map();
  const partitions = new Map();

  function makeStatement(sql) {
    const normalized = String(sql).replace(/\s+/g, ' ').trim();
    return {
      _sql: normalized,
      _args: [],
      bind(...args) {
        this._args = args;
        return this;
      },
      async first() {
        if (/SELECT value FROM samx_server_meta WHERE key = \?/i.test(this._sql)) {
          const val = meta.get(this._args[0]);
          return val === undefined ? null : { value: val };
        }
        if (/SELECT part_key FROM samx_cloud_partitions LIMIT 1/i.test(this._sql)) {
          const firstKey = partitions.keys().next().value;
          return firstKey === undefined ? null : { part_key: firstKey };
        }
        if (/SELECT payload, updated_at FROM samx_cloud_partitions WHERE part_key = \?/i.test(this._sql)) {
          const row = partitions.get(this._args[0]);
          return row ? { payload: row.payload, updated_at: row.updated_at } : null;
        }
        if (/FROM samx_cloud_state|FROM samx_sync/i.test(this._sql)) {
          return null;
        }
        return null;
      },
      async all() {
        if (/SELECT part_key, part_type, payload, updated_at FROM samx_cloud_partitions/i.test(this._sql)) {
          return {
            results: Array.from(partitions.values()).map(r => ({ ...r })),
          };
        }
        return { results: [] };
      },
      async run() {
        if (/^CREATE TABLE|^CREATE INDEX/i.test(this._sql)) {
          return { success: true };
        }
        if (/INSERT OR IGNORE INTO samx_server_meta/i.test(this._sql)) {
          const [key, value] = this._args;
          if (!meta.has(key)) meta.set(key, value);
          return { success: true };
        }
        if (/INSERT INTO samx_cloud_partitions/i.test(this._sql)) {
          const [part_key, part_type, payload, updated_at] = this._args;
          const doNothing = /DO NOTHING/i.test(this._sql);
          if (doNothing && partitions.has(part_key)) {
            return { success: true };
          }
          partitions.set(part_key, { part_key, part_type, payload, updated_at });
          return { success: true };
        }
        if (/DELETE FROM samx_cloud_partitions WHERE part_key = \?/i.test(this._sql)) {
          partitions.delete(this._args[0]);
          return { success: true };
        }
        return { success: true };
      },
    };
  }

  return {
    _meta: meta,
    _partitions: partitions,
    prepare(sql) {
      return makeStatement(sql);
    },
    async batch(stmts) {
      const results = [];
      for (const stmt of stmts) {
        results.push(await stmt.run());
      }
      return results;
    },
  };
}

function createEnv() {
  return {
    DB: createMockD1(),
    AUTH_SECRET: 'samx_test_secret_key_for_unit_tests_123456',
    BOOTSTRAP_ADMIN_USER: 'admin',
    BOOTSTRAP_ADMIN_PASS: 'AdminPass123!',
  };
}

async function reqJson(env, pathname, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const req = new Request(`https://samx.test${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const res = await worker.fetch(req, env, {});
  const data = await res.json();
  return { status: res.status, data };
}

async function login(env, username, password) {
  const res = await reqJson(env, '/api/auth/login', {
    method: 'POST',
    body: { username, password, rememberMe: false },
  });
  assert.equal(res.status, 200, `Login failed for ${username}: ${JSON.stringify(res.data)}`);
  assert.equal(res.data.success, true);
  assert.ok(res.data.token);
  return res.data.token;
}

test('all 6 files share unified version 25.7.0', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

  assert.equal(JSON.parse(read('package.json')).version, '25.7.0');
  assert.match(read('app.js'), /const APP_VERSION = '25\.7\.0';/);
  assert.match(read('worker.js'), /const WORKER_VERSION = '25\.7\.0';/);
  assert.match(read('server.js'), /const SERVER_VERSION = '25\.7\.0';/);
  assert.match(read('service-worker.js'), /const CACHE_VERSION = 'samx-v25\.7\.0';/);
  assert.doesNotMatch(read('worker.js'), /gemini-2\.(0|5)-/);
  assert.doesNotMatch(read('worker.js'), /thinkingConfig/);
  assert.match(read('worker.js'), /const POS_OCR_TIMEOUT_MS = 25000;/);
  assert.match(read('server.js'), /const POS_OCR_TIMEOUT_MS = 25000;/);
  assert.doesNotMatch(read('server.js'), /gemini-2\.0-flash/);
  const html = read('index.html');
  assert.match(html, /styles\.css\?v=25\.7\.0/);
  assert.match(html, /stats-engine\.js\?v=25\.7\.0/);
  assert.match(html, /app\.js\?v=25\.7\.0/);
  assert.doesNotMatch(html, /\?v=25\.6\.0\b/);
  assert.doesNotMatch(html, /\?v=25\.5\.1\b/);
  assert.doesNotMatch(html, /\?v=25\.5\.0\b/);
  assert.doesNotMatch(html, /\?v=25\.4\.22\b/);
  assert.doesNotMatch(html, /\?v=25\.4\.21\b/);
  assert.doesNotMatch(html, /\?v=25\.4\.20\b/);
  assert.doesNotMatch(html, /\?v=25\.4\.19\b/);
  assert.doesNotMatch(html, /\?v=25\.4\.17\b/);
  assert.doesNotMatch(html, /\?v=25\.4\.16\b/);
  assert.doesNotMatch(html, /\?v=25\.4\.15\b/);
  assert.doesNotMatch(html, /\?v=25\.4\.14\b/);
  assert.doesNotMatch(html, /\?v=25\.4\.13\b/);
  assert.doesNotMatch(html, /\?v=25\.4\.12\b/);
  assert.doesNotMatch(html, /\?v=25\.4\.11\b/);
  assert.doesNotMatch(html, /\?v=25\.4\.10\b/);
  assert.doesNotMatch(html, /\?v=25\.4\.9\b/);
  assert.doesNotMatch(html, /\?v=25\.4\.8\b/);
  assert.doesNotMatch(html, /25\.4\.7/);
  assert.doesNotMatch(html, /25\.4\.6/);
});

test('weighted target auto-distribution reconciles exact sums for 60%, 100%, 0%, and solo-manager safety', async () => {
  const root = path.resolve(import.meta.dirname, '..');
  const appCode = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const start = appCode.indexOf('function normalizeManagerTargetWeight(val)');
  const end = appCode.indexOf('const PERMISSION_LIST =', start);
  assert.ok(start !== -1 && end > start, 'Weighted target helpers must exist in app.js');

  const helpersSrc = appCode.slice(start, end);
  const { normalizeManagerTargetWeight, isBranchManagerStaff, computeWeightedTargetShares } = new Function(
    `${helpersSrc}; return { normalizeManagerTargetWeight, isBranchManagerStaff, computeWeightedTargetShares };`
  )();

  assert.equal(normalizeManagerTargetWeight(undefined), 60);
  assert.equal(normalizeManagerTargetWeight(-10), 0);
  assert.equal(normalizeManagerTargetWeight(150), 100);
  assert.equal(normalizeManagerTargetWeight(59.6), 60);

  assert.equal(isBranchManagerStaff({ jobTitle: 'مدير معرض' }), true);
  assert.equal(isBranchManagerStaff({ jobTitle: 'branch_manager' }), true);
  assert.equal(isBranchManagerStaff({ role: 'branch_manager', jobTitle: 'بائع' }), true);
  assert.equal(isBranchManagerStaff({ jobTitle: 'نائب مدير معرض' }), false);
  assert.equal(isBranchManagerStaff({ jobTitle: 'بائع' }), false);

  const team = [
    { id: 'm1', name: 'Manager', jobTitle: 'مدير معرض' },
    { id: 's1', name: 'Seller 1', jobTitle: 'بائع' },
    { id: 's2', name: 'Seller 2', jobTitle: 'بائع' },
    { id: 's3', name: 'Seller 3', jobTitle: 'بائع' },
  ];

  // 1) Default 60% weight on 8,996 SAR
  const w60 = computeWeightedTargetShares(team, 8996, 60);
  assert.deepEqual(w60, [1499, 2499, 2499, 2499]);
  assert.equal(w60.reduce((a, b) => a + b, 0), 8996);

  // 2) 100% equal split on 8,996 SAR
  const w100 = computeWeightedTargetShares(team, 8996, 100);
  assert.deepEqual(w100, [2249, 2249, 2249, 2249]);
  assert.equal(w100.reduce((a, b) => a + b, 0), 8996);

  // 3) 0% supervisory exemption on 8,996 SAR (diff -1 reconciled to first present seller)
  const w0 = computeWeightedTargetShares(team, 8996, 0);
  assert.equal(w0[0], 0);
  assert.deepEqual(w0, [0, 2998, 2999, 2999]);
  assert.equal(w0.reduce((a, b) => a + b, 0), 8996);

  // 4) Safety fallback: solo branch manager with 0% weight must NOT produce NaN or divide by zero
  const solo = computeWeightedTargetShares([team[0]], 8996, 0);
  assert.deepEqual(solo, [8996]);
  assert.equal(Number.isNaN(solo[0]), false);

  // 5) Guard: empty staff or zero target
  assert.deepEqual(computeWeightedTargetShares([], 8996, 60), []);
  assert.deepEqual(computeWeightedTargetShares(team, 0, 60), [0, 0, 0, 0]);
});

test('ar.js and en.js have 100% key parity including v25.4.10 manager weight keys', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const loadDict = (relPath, globalKey) => {
    const src = fs.readFileSync(path.join(root, relPath), 'utf8');
    const win = {};
    new Function('window', src)(win);
    const dict = win[globalKey];
    assert.ok(dict && typeof dict === 'object', `Could not load ${globalKey} from ${relPath}`);
    return dict;
  };
  const ar = loadDict('libs/i18n/ar.js', 'SAMX_i18n_ar');
  const en = loadDict('libs/i18n/en.js', 'SAMX_i18n_en');
  const arKeys = Object.keys(ar).sort();
  const enKeys = Object.keys(en).sort();
  const missingInEn = arKeys.filter(k => !Object.prototype.hasOwnProperty.call(en, k));
  const missingInAr = enKeys.filter(k => !Object.prototype.hasOwnProperty.call(ar, k));
  assert.deepEqual(missingInEn, [], `Keys missing in en.js: ${missingInEn.join(', ')}`);
  assert.deepEqual(missingInAr, [], `Keys missing in ar.js: ${missingInAr.join(', ')}`);
  assert.ok(ar['settings.branchManagerTargetWeight.label']);
  assert.ok(ar['settings.branchManagerTargetWeight.hint']);
  assert.ok(en['settings.branchManagerTargetWeight.label']);
  assert.ok(en['settings.branchManagerTargetWeight.hint']);
  // Verify v25.4.11 & v25.4.12 Retail Intelligence module keys exist in both locales
  for (const k of [
    'sic.brief.title',
    'sic.brief.copyBtn',
    'sic.brief.win.starLeader',
    'sic.brief.win.splitLeaders',
    'sic.brief.win.topSalesOnly',
    'sic.brief.dir.extraInvoicesDaily',
    'sic.brief.dir.extraInvoicesTotal',
    'sic.brief.wa.sales',
    'sic.brief.wa.quality',
    'sic.sim.title',
    'sic.sim.reset',
    'sic.opHealth.title',
    'sic.radar.title',
    'sic.radar.weakDay.title',
    'sic.radar.concentration.title',
    'sic.radar.qualityBleed.title',
    // v25.4.13 Period Report closing plan, triple badges, executive rows
    'pr.staff.badge.sales',
    'pr.staff.badge.ach',
    'pr.staff.badge.prod',
    'pr.staff.dailyProdShare',
    'pr.staff.sortHint',
    'pr.staff.branchAvgLabel',
    'pr.closing.title',
    'pr.closing.titleAchieved',
    'pr.closing.titleEnded',
    'pr.closing.endedBadge',
    'pr.closing.endedBanner',
    'pr.closing.daysLabel',
    'pr.closing.targetLabel',
    'pr.closing.surplusLabel',
    'pr.closing.dailyLabel',
    'pr.closing.achievedNote',
    'pr.stats.opHealthBadge',
    'pr.stats.row.win',
    'pr.stats.row.radar',
    'pr.stats.row.directive',
    'pr.stats.radarClear',
    // v25.4.14 Action-First Daily Ops keys
    'dailyOps.col.sales',
    'dailyOps.col.atv',
    'dailyOps.col.upt',
    'dailyOps.col.derived',
    'dailyOps.derivedInline',
    'dailyOps.derivedStrip.title',
    'dailyOps.derivedStrip.totalSales',
    'dailyOps.derivedStrip.invoices',
    'dailyOps.derivedStrip.pieces',
    'dailyOps.derivedStrip.branchAtv',
    'dailyOps.derivedStrip.branchUpt',
    'dailyOps.derivedStrip.autoBadge',
    'dailyOps.derivedStrip.legacyBadge',
    'dailyOps.return.addBtn',
    'dailyOps.return.removeBtn',
    'dailyOps.return.badge',
    'dailyOps.return.lockedHint',
    'dailyOps.offDay.badge',
    'dailyOps.targets.editPerStaffToggle',
    'dailyOps.targets.hidePerStaffToggle',
    'dailyOps.staffSheet.derivedNote',
    // v25.4.15 Per-Staff ATV/UPT integration keys
    'summary.staff.returnBadge',
    'summary.staff.topQualityBadge',
    'summary.staff.kpiLine',
    'pr.staff.badge.quality',
    'pr.staff.col.atv',
    'pr.staff.col.upt',
    'pr.staff.kpiInline',
    'sic.quality.title',
    'sic.quality.subtitle',
    'sic.quality.branchAvg',
    'sic.quality.topBadge',
    'sic.quality.quadrant.star',
    'sic.quality.quadrant.crossSell',
    'sic.quality.quadrant.upsell',
    'sic.quality.quadrant.coach',
    'sic.quality.tip.star',
    'sic.quality.tip.crossSell',
    'sic.quality.tip.upsell',
    'sic.quality.tip.coach',
    'sic.radar.staffBleed.title',
    'sic.radar.staffBleed.alert',
    'sic.radar.staffBleed.alertMulti',
    'sic.radar.staffBleed.ok',
    'sic.radar.staffBleed.insufficient',
    'sic.brief.dir.qualityStarSuffix',
    // v25.4.16 Daily Share Card 4:5 KPI upgrade keys
    'summary.staff.heroBadge',
    'summary.staff.heroesSubtitle',
    'summary.staff.kpiFullLine',
    'summary.staff.kpiAtvInvLine',
    'summary.quality.monthAvg',
    'summary.stat.invoicesUnit',
    'summary.stat.piecesUnit',
    // v25.4.18 Smart POS OCR + externalReturn keys
    'dailyOps.externalReturn.addBtn',
    'dailyOps.externalReturn.title',
    'dailyOps.externalReturn.clearBtn',
    'summary.externalReturnChip',
    'pr.externalReturnChip',
    'dailyOps.posOcr.openBtn',
    'dailyOps.posOcr.modalTitle',
    'dailyOps.posOcr.fallbackUnavailable',
    'dailyOps.posOcr.dateMismatchTitle',
    'dailyOps.posOcr.diffNegTitle',
    'dailyOps.posOcr.diffPosTitle',
    'dailyOps.posOcr.commitBtn',
    // v25.5.0 Living Help Center keys
    'helpUi.title',
    'helpUi.subtitle',
    'helpUi.roleBadgeLabel',
    'helpUi.readOnlyNoticeTitle',
    'helpUi.openDailyOpsBtn',
    'helpUi.cropCompareTitle',
    'helpUi.cropRightTitle',
    'helpUi.cropWrongTitle',
    'helpUi.atvCalloutTitle',
    'helpUi.atvCalloutBody',
    'helpUi.health.cardTitle',
    'helpUi.health.checkBtn',
    'helpUi.health.refreshCacheBtn',
    'helpUi.ctx.posOcrTitle',
    'helpUi.ctx.extReturnTitle',
  ]) {
    assert.ok(ar[k], `Missing ar key: ${k}`);
    assert.ok(en[k], `Missing en key: ${k}`);
  }
  // Ensure removed misleading phrases and total-vs-daily conflation never return
  assert.equal(ar['sic.brief.win.leadStaff'], undefined);
  assert.equal(en['sic.brief.win.leadStaff'], undefined);
  assert.doesNotMatch(ar['sic.brief.gap.deficitInvoices'], /يومياً/);
  assert.doesNotMatch(en['sic.brief.gap.deficitInvoices'], /daily|per day/i);
  assert.doesNotMatch(ar['sic.brief.dir.extraInvoicesTotal'], /يومياً/);
  assert.doesNotMatch(en['sic.brief.dir.extraInvoicesTotal'], /daily|per day/i);
  assert.match(ar['sic.brief.gap.deficitInvoices'], /إجمالية/);
  assert.match(ar['sic.brief.dir.extraInvoicesDaily'], /يومياً/);
});

test('v25.4.13 computeMonthlyClosingPlan handles active, achieved, ended, and invalid targets without NaN', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const appCode = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const start = appCode.indexOf('function computeMonthlyClosingPlan(');
  const end = appCode.indexOf('function computeStaffDerivedCounts(', start);
  assert.ok(start !== -1 && end > start, 'computeMonthlyClosingPlan must exist in app.js');

  const computeMonthlyClosingPlan = new Function(`${appCode.slice(start, end)}; return computeMonthlyClosingPlan;`)();

  // Active mode: Dec has 31 days; endDay = 21 => 10 remaining days; deficit = 25000 => 2500/day
  const active = computeMonthlyClosingPlan({
    monthKey: '2026-12',
    monthBasicTarget: 100000,
    monthSales: 75000,
    endDay: 21,
    recordedDaysInMonth: 20,
  });
  assert.equal(active.mode, 'active');
  assert.equal(active.daysInMonth, 31);
  assert.equal(active.remainingDays, 10);
  assert.equal(active.remainingTarget, 25000);
  assert.equal(active.requiredDaily, 2500);
  assert.equal(active.avgDailyCurrent, 3750);
  assert.equal(active.achieved, false);
  assert.equal(active.monthEnded, false);

  // Active rounding up check: 10001 / 10 => 1001
  const ceilCheck = computeMonthlyClosingPlan({
    monthKey: '2026-12',
    monthBasicTarget: 50001,
    monthSales: 40000,
    endDay: 21,
    recordedDaysInMonth: 21,
  });
  assert.equal(ceilCheck.requiredDaily, 1001);

  // Achieved mode: surplus > 0, requiredDaily = 0
  const achieved = computeMonthlyClosingPlan({
    monthKey: '2026-12',
    monthBasicTarget: 100000,
    monthSales: 112500,
    endDay: 25,
    recordedDaysInMonth: 25,
  });
  assert.equal(achieved.mode, 'achieved');
  assert.equal(achieved.achieved, true);
  assert.equal(achieved.surplus, 12500);
  assert.equal(achieved.remainingTarget, 0);
  assert.equal(achieved.requiredDaily, 0);
  assert.equal(Number.isFinite(achieved.requiredDaily), true);

  // Ended mode: remainingDays = 0, deficit > 0 => NO division by zero / NaN / Infinity
  const ended = computeMonthlyClosingPlan({
    monthKey: '2026-11',
    monthBasicTarget: 90000,
    monthSales: 82000,
    endDay: 30,
    recordedDaysInMonth: 30,
  });
  assert.equal(ended.mode, 'ended');
  assert.equal(ended.daysInMonth, 30);
  assert.equal(ended.remainingDays, 0);
  assert.equal(ended.monthEnded, true);
  assert.equal(ended.remainingTarget, 8000);
  assert.equal(ended.diff, -8000);
  assert.equal(ended.requiredDaily, 0);
  assert.equal(Number.isFinite(ended.requiredDaily), true);

  // Invalid / zero target guards
  assert.equal(computeMonthlyClosingPlan({ monthKey: '2026-12', monthBasicTarget: 0, monthSales: 5000, endDay: 10, recordedDaysInMonth: 10 }), null);
  assert.equal(computeMonthlyClosingPlan({ monthKey: '', monthBasicTarget: 10000, monthSales: 5000, endDay: 10, recordedDaysInMonth: 10 }), null);
});

test('v25.4.14 Action-First derived counts, off-day returns, weighted averages, and legacy preservation', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const appCode = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const start = appCode.indexOf('function computeStaffDerivedCounts(');
  const end = appCode.indexOf('const SAMX_HELP_CENTER =', start);
  assert.ok(start !== -1 && end > start, 'Action-First helpers must exist in app.js');

  const { computeStaffDerivedCounts, normalizeOffDayReturnSales, computeDailyBranchTotals } = new Function(
    `${appCode.slice(start, end)}; return { computeStaffDerivedCounts, normalizeOffDayReturnSales, computeDailyBranchTotals };`
  )();

  // 1) Derived counts with division-by-zero / NaN protection
  assert.deepEqual(computeStaffDerivedCounts(1000, 200, 2.5), { invoices: 5, pieces: 13, hasDerived: true });
  assert.deepEqual(computeStaffDerivedCounts(1000, 0, 2.5), { invoices: 0, pieces: 0, hasDerived: false });
  assert.deepEqual(computeStaffDerivedCounts(0, 200, 2.5), { invoices: 0, pieces: 0, hasDerived: false });
  assert.deepEqual(computeStaffDerivedCounts(-250, 200, 2.5), { invoices: 0, pieces: 0, hasDerived: false });
  assert.deepEqual(computeStaffDerivedCounts(NaN, NaN, NaN), { invoices: 0, pieces: 0, hasDerived: false });
  assert.deepEqual(computeStaffDerivedCounts(1200, 300, 0), { invoices: 4, pieces: 0, hasDerived: true });

  // 2) Off-day return normalization: both +250 and -250 become -250
  assert.equal(normalizeOffDayReturnSales('250'), -250);
  assert.equal(normalizeOffDayReturnSales('-250'), -250);
  assert.equal(normalizeOffDayReturnSales('1,250.5'), -1250.5);
  assert.equal(normalizeOffDayReturnSales('0'), 0);
  assert.equal(normalizeOffDayReturnSales(''), 0);

  // 3) True weighted branch totals + off-day return subtraction (NOT average of averages)
  const active = computeDailyBranchTotals([
    { present: true, sales: 1000, atv: 200, upt: 2 },   // 5 inv, 10 pcs
    { present: true, sales: 4000, atv: 400, upt: 3 },   // 10 inv, 30 pcs
    { present: false, sales: -250, atv: 999, upt: 99 }, // off-day return: MUST ignore atv/upt!
  ], 999, 999, 0);
  assert.equal(active.hasAnyDerived, true);
  assert.equal(active.isLegacy, false);
  assert.equal(active.invoices, 15);
  assert.equal(active.pieces, 40);
  assert.equal(active.totalSales, 4750);
  assert.ok(Math.abs(active.branchATV - (4750 / 15)) < 1e-6);
  assert.ok(Math.abs(active.branchUPT - (40 / 15)) < 1e-6);

  // 4) Legacy preservation: no present staff with atv > 0 keeps stored historical invoices/pieces
  const legacy = computeDailyBranchTotals([
    { present: true, sales: 5000, atv: 0, upt: 0 },
    { present: false, sales: 0, atv: 0, upt: 0 },
  ], 22, 55, 0);
  assert.equal(legacy.hasAnyDerived, false);
  assert.equal(legacy.isLegacy, true);
  assert.equal(legacy.invoices, 22);
  assert.equal(legacy.pieces, 55);
  assert.ok(Math.abs(legacy.branchATV - (5000 / 22)) < 1e-6);
  assert.ok(Math.abs(legacy.branchUPT - (55 / 22)) < 1e-6);

  // 5) Only off-day return, zero present sales => safe 0 ATV/UPT (no NaN/Infinity)
  const onlyReturn = computeDailyBranchTotals([
    { present: false, sales: -250, atv: 0, upt: 0 },
  ], 0, 0, 0);
  assert.equal(onlyReturn.totalSales, -250);
  assert.equal(onlyReturn.invoices, 0);
  assert.equal(onlyReturn.pieces, 0);
  assert.equal(onlyReturn.branchATV, 0);
  assert.equal(onlyReturn.branchUPT, 0);
});

test('v25.4.11 Retail Intelligence functions compute What-If, Operational Health, Pattern Radar, and Executive Brief accurately without NaN', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const engineSrc = fs.readFileSync(path.join(root, 'libs/stats-engine.js'), 'utf8');
  const win = {};
  new Function('window', engineSrc)(win);
  const engine = win.SAMXStatsEngine;
  assert.ok(engine, 'SAMXStatsEngine should attach to window');

  // 1) Empty / zero-data guards (no NaN)
  const emptyIntel = {
    period: { recordedDays: 0 },
    summary: { sales: 0, invoices: 0, pieces: 0, atv: 0, upt: 0, aur: 0 },
    forecast: { horizonType: 'month_end', remainingDays: 10, horizonTargets: { basic: 100000 } },
    targets: { basic: { target: 100000, achievementPct: 0, deficit: 100000, reached: false } },
    staff: { totalStaff: 0, activeStaff: 0, totalStaffSales: 0, concentrationTop1Pct: 0, members: [] },
    dailySeries: [],
    drivers: { hasPrevious: false },
    momentum: {},
  };
  const emptySim = engine.computeMonthEndWhatIf(emptyIntel, { atvDelta: 20, uptDelta: 0.3, extraInvoicesPerDay: 2 });
  assert.equal(emptySim.hasBaseline, false);
  assert.equal(Number.isNaN(emptySim.totalImpactSar), false);
  assert.equal(emptySim.totalImpactSar, 0);

  const emptyHealth = engine.computeOperationalHealthScore(emptyIntel);
  assert.equal(emptyHealth.hasData, false);
  assert.equal(emptyHealth.score, 0);
  assert.equal(emptyHealth.grade, 'none');
  assert.equal(
    emptyHealth.breakdown.target.max +
      emptyHealth.breakdown.quality.max +
      emptyHealth.breakdown.stability.max +
      emptyHealth.breakdown.balance.max,
    100
  );

  const emptyRadar = engine.computePatternRadar(emptyIntel);
  assert.equal(emptyRadar.weakestDay.status, 'insufficient');
  assert.equal(emptyRadar.concentration.status, 'insufficient');
  assert.equal(emptyRadar.qualityBleed.status, 'insufficient');
  assert.equal(emptyRadar.alertCount, 0);

  const emptyBrief = engine.computeExecutiveBrief(emptyIntel, emptyRadar);
  assert.equal(emptyBrief.hasData, false);
  assert.equal(emptyBrief.win.key, 'sic.brief.emptyWin');
  assert.equal(emptyBrief.gap.key, 'sic.brief.emptyGap');
  assert.equal(emptyBrief.directive.key, 'sic.brief.emptyDirective');

  // 2) Populated Month-End What-If Simulator
  const richIntel = {
    period: { recordedDays: 10 },
    summary: { sales: 50000, invoices: 200, pieces: 360, atv: 250, upt: 1.8, aur: 138.89 },
    forecast: { horizonType: 'month_end', remainingDays: 10, horizonTargets: { basic: 120000 } },
    targets: {
      basic: { target: 60000, achievementPct: 83.3, deficit: 10000, surplus: 0, reached: false },
      champions: { target: 80000, achievementPct: 62.5, deficit: 30000, surplus: 0, reached: false },
    },
    drivers: { hasPrevious: false, deltas: {} },
    momentum: { earlySlowdownWarning: false, dropCount: 0 },
    staff: {
      totalStaff: 3,
      activeStaff: 3,
      totalStaffSales: 50000,
      concentrationTop1Pct: 44,
      topSellerName: 'سالم',
      members: [
        { name: 'سالم', sales: 22000, target: 20000, achievementPct: 110 },
        { name: 'فهد', sales: 15000, target: 20000, achievementPct: 75 },
        { name: 'خالد', sales: 13000, target: 20000, achievementPct: 65 },
      ],
    },
    dailySeries: [
      { date: '2026-12-01', dow: 2, recorded: true, sales: 5000, invoices: 20, pieces: 40 }, // UPT 2.0
      { date: '2026-12-02', dow: 3, recorded: true, sales: 5200, invoices: 20, pieces: 38 }, // UPT 1.9
      { date: '2026-12-03', dow: 4, recorded: true, sales: 4900, invoices: 20, pieces: 34 }, // UPT 1.7
      { date: '2026-12-04', dow: 5, recorded: true, sales: 3200, invoices: 20, pieces: 30 }, // UPT 1.5 (3-day strict bleed + weak day)
    ],
  };

  const zeroSim = engine.computeMonthEndWhatIf(richIntel, { atvDelta: 0, uptDelta: 0, extraInvoicesPerDay: 0 });
  assert.equal(zeroSim.hasBaseline, true);
  assert.equal(zeroSim.totalImpactSar, 0);
  assert.equal(zeroSim.pctOfBasicTarget, 0);

  const liftedSim = engine.computeMonthEndWhatIf(richIntel, { atvDelta: 25, uptDelta: 0.2, extraInvoicesPerDay: 3 });
  assert.equal(liftedSim.horizonDays, 10);
  assert.ok(liftedSim.totalImpactSar > 10000, `Expected meaningful lift, got ${liftedSim.totalImpactSar}`);
  assert.ok(liftedSim.pctOfBasicTarget > 0);
  assert.ok(liftedSim.breakdown.atvSar > 0);
  assert.ok(liftedSim.breakdown.uptSar > 0);
  assert.ok(liftedSim.breakdown.invoicesSar > 0);

  // 3) Operational Health Score weights & valid bounds
  const health = engine.computeOperationalHealthScore(richIntel);
  assert.equal(health.hasData, true);
  assert.ok(health.score >= 0 && health.score <= 100);
  assert.ok(['excellent', 'veryGood', 'followUp', 'critical'].includes(health.grade));
  assert.equal(health.breakdown.target.max, 40);
  assert.equal(health.breakdown.quality.max, 25);
  assert.equal(health.breakdown.stability.max, 20);
  assert.equal(health.breakdown.balance.max, 15);

  // 4) Pattern Radar strict concentration boundary (44% ok vs 46% alert) + 3-day UPT bleed + weakest day
  const radar44 = engine.computePatternRadar(richIntel);
  assert.equal(radar44.concentration.status, 'ok', '44% must not alert (> 45% threshold)');
  assert.equal(radar44.qualityBleed.status, 'alert', '3 strictly declining UPT days must alert');
  assert.equal(radar44.qualityBleed.dropDelta, 0.4);
  assert.equal(radar44.weakestDay.status, 'alert', 'DOW 5 avg 3200 vs rest ~5033 should alert');
  assert.equal(radar44.weakestDay.dow, 5);

  const radar46 = engine.computePatternRadar({
    ...richIntel,
    staff: { ...richIntel.staff, concentrationTop1Pct: 46 },
  });
  assert.equal(radar46.concentration.status, 'alert', '46% must alert (> 45% threshold)');
  assert.equal(radar46.alertCount, 3);

  // 5) Executive Brief returns structured win, gap, directive
  const brief = engine.computeExecutiveBrief(richIntel, radar44);
  assert.equal(brief.hasData, true);
  assert.ok(brief.win && brief.win.key);
  assert.ok(brief.gap && brief.gap.key);
  assert.ok(brief.directive && brief.directive.key);
});

test('v25.4.12 Executive Brief fairly splits top sales vs top achievement % and separates total vs daily invoices', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const engineSrc = fs.readFileSync(path.join(root, 'libs/stats-engine.js'), 'utf8');
  const win = {};
  new Function('window', engineSrc)(win);
  const engine = win.SAMXStatsEngine;

  const baseIntel = {
    period: { recordedDays: 10 },
    summary: { sales: 80000, invoices: 320, pieces: 640, atv: 250, upt: 2.0, aur: 125 },
    forecast: { horizonType: 'month_end', remainingDays: 10 },
    targets: {
      basic: { target: 100000, achievementPct: 80, deficit: 20000, surplus: 0, reached: false },
      champions: { target: 130000, achievementPct: 61.5, deficit: 50000, surplus: 0, reached: false },
    },
    drivers: { hasPrevious: false },
    momentum: { earlySlowdownWarning: false },
    dailySeries: [
      { date: '2026-12-01', dow: 2, recorded: true, sales: 8000, invoices: 32, pieces: 64 },
      { date: '2026-12-02', dow: 3, recorded: true, sales: 8000, invoices: 32, pieces: 64 },
      { date: '2026-12-03', dow: 4, recorded: true, sales: 8000, invoices: 32, pieces: 64 },
    ],
  };

  // A) Different employees: Khaled has top sales (32,000 SAR, 80%), Salem has top achievement % (22,000 SAR, 110%)
  const splitIntel = {
    ...baseIntel,
    staff: {
      totalStaff: 3,
      activeStaff: 3,
      totalStaffSales: 80000,
      concentrationTop1Pct: 40,
      topSellerName: 'خالد',
      members: [
        { id: 's1', name: 'خالد', sales: 32000, target: 40000, achievementPct: 80 },
        { id: 's2', name: 'سالم', sales: 22000, target: 20000, achievementPct: 110 },
        { id: 's3', name: 'فهد', sales: 26000, target: 40000, achievementPct: 65 },
      ],
    },
  };
  const splitBrief = engine.computeExecutiveBrief(splitIntel);
  assert.equal(splitBrief.win.key, 'sic.brief.win.splitLeaders');
  assert.equal(splitBrief.win.params.salesName, 'خالد');
  assert.equal(splitBrief.win.params.salesAmount, 32000);
  assert.equal(splitBrief.win.params.achName, 'سالم');
  assert.equal(splitBrief.win.params.achPct, 110);

  // Gap shows TOTAL invoices (20000 / 250 = 80), Directive divides by remainingDays (10 => 2000 SAR/day & 8 inv/day)
  assert.equal(splitBrief.gap.key, 'sic.brief.gap.deficitInvoices');
  assert.equal(splitBrief.gap.params.deficit, 20000);
  assert.equal(splitBrief.gap.params.extraInv, 80);
  assert.equal(splitBrief.directive.key, 'sic.brief.dir.extraInvoicesDaily');
  assert.equal(splitBrief.directive.params.dailyDeficit, 2000);
  assert.equal(splitBrief.directive.params.count, 8);
  assert.equal(splitBrief.directive.params.days, 10);

  // B) Same employee leads both sales AND achievement %
  const starIntel = {
    ...baseIntel,
    staff: {
      totalStaff: 3,
      activeStaff: 3,
      totalStaffSales: 80000,
      concentrationTop1Pct: 40,
      topSellerName: 'سالم',
      members: [
        { id: 's2', name: 'سالم', sales: 34000, target: 30000, achievementPct: 113.3 },
        { id: 's1', name: 'خالد', sales: 26000, target: 35000, achievementPct: 74.3 },
        { id: 's3', name: 'فهد', sales: 20000, target: 35000, achievementPct: 57.1 },
      ],
    },
  };
  const starBrief = engine.computeExecutiveBrief(starIntel);
  assert.equal(starBrief.win.key, 'sic.brief.win.starLeader');
  assert.equal(starBrief.win.params.name, 'سالم');
  assert.equal(starBrief.win.params.salesAmount, 34000);
  assert.equal(starBrief.win.params.achPct, 113.3);

  // C) Finished period / 1 remaining day: directive uses total wording (NO daily division/wording)
  for (const daysLeft of [0, 1]) {
    const endBrief = engine.computeExecutiveBrief({
      ...splitIntel,
      forecast: { horizonType: 'month_end', remainingDays: daysLeft },
    });
    assert.equal(endBrief.gap.params.extraInv, 80);
    assert.equal(endBrief.directive.key, 'sic.brief.dir.extraInvoicesTotal');
    assert.equal(endBrief.directive.params.deficit, 20000);
    assert.equal(endBrief.directive.params.count, 80);
  }
});

test('v25.4.15 weighted per-staff ATV/UPT, legacy fallback, coaching quadrants, 3-day individual UPT drop radar, and qualityStar', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const engineSrc = fs.readFileSync(path.join(root, 'libs/stats-engine.js'), 'utf8');
  const win = {};
  new Function('window', engineSrc)(win);
  const engine = win.SAMXStatsEngine;

  // 1) All 4 coaching quadrants + invalid input guards
  assert.equal(engine.classifySellerQuality(350, 2.5, 300, 2.0), 'star');
  assert.equal(engine.classifySellerQuality(350, 1.5, 300, 2.0), 'crossSell');
  assert.equal(engine.classifySellerQuality(250, 2.5, 300, 2.0), 'upsell');
  assert.equal(engine.classifySellerQuality(250, 1.5, 300, 2.0), 'coach');
  assert.equal(engine.classifySellerQuality(0, 2.0, 300, 2.0), null);
  assert.equal(engine.classifySellerQuality(300, null, 300, 2.0), null);

  // 2) Full period analysis with per-staff ATV/UPT, off-day return exclusion, and 3-day individual UPT decline
  const branches = [{ id: 'br_1', name: 'الرياض' }];
  const staff = [
    { id: 's1', name: 'سالم', code: 'E01', branchId: 'br_1', jobTitle: 'بائع' },
    { id: 's2', name: 'فهد', code: 'E02', branchId: 'br_1', jobTitle: 'بائع' },
    { id: 's3', name: 'خالد', code: 'E03', branchId: 'br_1', jobTitle: 'بائع' },
  ];
  const daily = {
    '2026-12-01|br_1': {
      date: '2026-12-01', branchId: 'br_1', baseTarget: 9000, invoices: 30, pieces: 66,
      staffData: {
        s1: { sales: 2000, target: 3000, atv: 200, upt: 2.0 }, // 10 inv, 20 pcs
        s2: { sales: 4000, target: 3000, atv: 400, upt: 2.5 }, // 10 inv, 25 pcs
        s3: { sales: 2000, target: 3000, atv: 200, upt: 1.5 }, // 10 inv, 15 pcs
      },
    },
    '2026-12-02|br_1': {
      date: '2026-12-02', branchId: 'br_1', baseTarget: 9000, invoices: 30, pieces: 60,
      staffData: {
        s1: { sales: 6000, target: 3000, atv: 300, upt: 3.0 }, // 20 inv, 60 pcs
        s2: { sales: 4000, target: 3000, atv: 400, upt: 2.0 }, // 10 inv, 20 pcs (declining)
        s3: { sales: -500, target: 0, atv: 999, upt: 99, offDayReturn: true }, // off-day return MUST be ignored
      },
    },
    '2026-12-03|br_1': {
      date: '2026-12-03', branchId: 'br_1', baseTarget: 9000, invoices: 30, pieces: 60,
      staffData: {
        s1: { sales: 4000, target: 3000, atv: 400, upt: 3.0 }, // 10 inv, 30 pcs
        s2: { sales: 3200, target: 3000, atv: 400, upt: 1.5 }, // 8 inv, 12 pcs (3-day drop: 2.5 -> 2.0 -> 1.5)
        s3: { sales: 2000, target: 3000, atv: 200, upt: 1.5 }, // 10 inv, 15 pcs
      },
    },
  };
  const attendance = { '2026-12-02|s3': false };

  const intel = engine.analyzePeriod({
    startDate: '2026-12-01',
    endDate: '2026-12-03',
    branchId: 'br_1',
    branches,
    staff,
    daily,
    attendance,
  });

  assert.equal(intel.staff.hasQualityData, true);
  const s1 = intel.staff.members.find(m => m.id === 's1');
  const s2 = intel.staff.members.find(m => m.id === 's2');
  const s3 = intel.staff.members.find(m => m.id === 's3');

  // s1 weighted ATV = (2000+6000+4000)/(10+20+10) = 12000/40 = 300; weighted UPT = (20+60+30)/40 = 2.75
  assert.equal(s1.periodInvoices, 40);
  assert.equal(s1.periodPieces, 110);
  assert.equal(s1.weightedATV, 300);
  assert.equal(s1.weightedUPT, 2.75);
  assert.equal(s1.isTopQuality, true);
  assert.equal(intel.staff.topQualityId, 's1');

  // s3 off-day return MUST NOT inflate workingDays, ATV, or UPT
  assert.equal(s3.workingDays, 2);
  assert.equal(s3.periodInvoices, 20);
  assert.equal(s3.periodPieces, 30);
  assert.equal(s3.weightedATV, 200);
  assert.equal(s3.weightedUPT, 1.5);

  // s2 should trigger individual 3-day UPT decline alert (2.5 -> 2.0 -> 1.5, drop 1.0)
  const radar = engine.computePatternRadar(intel);
  assert.equal(radar.staffQualityBleed.status, 'alert');
  assert.equal(radar.staffQualityBleed.alerts.length, 1);
  assert.equal(radar.staffQualityBleed.alerts[0].id, 's2');
  assert.equal(radar.staffQualityBleed.alerts[0].dropDelta, 1);

  // Executive Brief exposes qualityStar pointing to s1
  const brief = engine.computeExecutiveBrief(intel, radar);
  assert.ok(brief.qualityStar);
  assert.equal(brief.qualityStar.name, 'سالم');
  assert.equal(brief.qualityStar.atv, 300);
  assert.equal(brief.qualityStar.upt, '2.75');

  // 3) Legacy period WITHOUT per-staff ATV/UPT => hasQualityData=false, null metrics, no NaN
  const legacyDaily = {
    '2026-10-01|br_1': {
      date: '2026-10-01', branchId: 'br_1', baseTarget: 5000, invoices: 20, pieces: 40,
      staffData: {
        s1: { sales: 3000, target: 2500 },
        s2: { sales: 2000, target: 2500 },
      },
    },
  };
  const legacyIntel = engine.analyzePeriod({
    startDate: '2026-10-01',
    endDate: '2026-10-01',
    branchId: 'br_1',
    branches,
    staff,
    daily: legacyDaily,
    attendance: {},
  });
  assert.equal(legacyIntel.staff.hasQualityData, false);
  assert.equal(legacyIntel.staff.avgQualityATV, null);
  assert.equal(legacyIntel.staff.avgQualityUPT, null);
  assert.equal(legacyIntel.staff.topQualityId, null);
  for (const m of legacyIntel.staff.members) {
    assert.equal(m.weightedATV, null);
    assert.equal(m.weightedUPT, null);
    assert.equal(m.isTopQuality, false);
    assert.equal(m.qualityQuadrant, null);
  }
  const legacyRadar = engine.computePatternRadar(legacyIntel);
  assert.equal(legacyRadar.staffQualityBleed.status, 'insufficient');
  const legacyBrief = engine.computeExecutiveBrief(legacyIntel, legacyRadar);
  assert.equal(legacyBrief.qualityStar, null);
});

test('auth refresh renews valid token with 30-day rememberMe TTL and rejects invalid/deleted users', async () => {
  const env = createEnv();

  // Login with rememberMe: true
  const loginRes = await reqJson(env, '/api/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'AdminPass123!', rememberMe: true },
  });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.data.success, true);
  const initialToken = loginRes.data.token;
  const initialExp = loginRes.data.expiresAt;
  assert.ok(initialExp - Date.now() > 25 * 24 * 60 * 60 * 1000, 'rememberMe token should have ~30-day TTL');

  // Refresh with valid token (preserves rememberMe: true even when omitted in body)
  const refreshRes = await reqJson(env, '/api/auth/refresh', {
    method: 'POST',
    token: initialToken,
    body: {},
  });
  assert.equal(refreshRes.status, 200);
  assert.equal(refreshRes.data.success, true);
  assert.equal(refreshRes.data.rememberMe, true);
  assert.ok(refreshRes.data.token);
  assert.ok(refreshRes.data.expiresAt >= initialExp);
  assert.ok(refreshRes.data.expiresAt - Date.now() > 25 * 24 * 60 * 60 * 1000);

  // Refreshed token works on /api/sync
  const syncRes = await reqJson(env, '/api/sync', { method: 'GET', token: refreshRes.data.token });
  assert.equal(syncRes.status, 200);

  // Invalid token returns 401
  const badRefresh = await reqJson(env, '/api/auth/refresh', {
    method: 'POST',
    token: 'invalid.token.sig',
    body: {},
  });
  assert.equal(badRefresh.status, 401);

  // Missing token returns 401
  const noTokenRefresh = await reqJson(env, '/api/auth/refresh', {
    method: 'POST',
    body: {},
  });
  assert.equal(noTokenRefresh.status, 401);

  // Deleted user cannot refresh even with an unexpired token
  const adminPull = await reqJson(env, '/api/sync', { method: 'GET', token: refreshRes.data.token });
  const existingAdmin = adminPull.data.data.users.find(u => u.username === 'admin');
  await reqJson(env, '/api/sync', {
    method: 'POST',
    token: refreshRes.data.token,
    body: {
      payload: {
        branches: [{ id: 'id_br_1', name: 'فرع 1' }],
        staff: [],
        users: [
          existingAdmin,
          { id: 'u_temp', username: 'tempuser', newPassword: 'TempPassword123!', fullName: 'مؤقت', role: 'branch_manager', branchId: 'id_br_1' },
        ],
      },
    },
  });
  const tempToken = await login(env, 'tempuser', 'TempPassword123!');
  // Delete tempuser from server
  await reqJson(env, '/api/sync', {
    method: 'POST',
    token: refreshRes.data.token,
    body: {
      payload: {
        branches: [{ id: 'id_br_1', name: 'فرع 1' }],
        staff: [],
        users: [existingAdmin],
      },
    },
  });
  const deletedUserRefresh = await reqJson(env, '/api/auth/refresh', {
    method: 'POST',
    token: tempToken,
    body: { rememberMe: true },
  });
  assert.equal(deletedUserRefresh.status, 401);
});

test('doLogout flushes pending queue before clearing cloud token and stops background retry timers first', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const appCode = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const logoutStart = appCode.indexOf('async doLogout() {');
  const logoutEnd = appCode.indexOf('async restoreSession() {', logoutStart);
  assert.ok(logoutStart !== -1 && logoutEnd > logoutStart);
  const logoutBody = appCode.slice(logoutStart, logoutEnd);

  const stopIdx = logoutBody.indexOf('this.stopSyncRetryLoop();');
  const flushIdx = logoutBody.indexOf("reason: 'logoutFlush'");
  const clearIdx = logoutBody.indexOf('this.clearCloudToken();');
  const skipDebounceIdx = logoutBody.indexOf('this.persistNow({ skipCloudDebounce: true });');
  const skipBioIdx = logoutBody.indexOf('this._skipAutoBiometricOnce = true;');

  assert.ok(stopIdx > 0, 'doLogout must stop retry loop');
  assert.ok(skipDebounceIdx > 0, 'doLogout must persist without scheduling debounced sync');
  assert.ok(flushIdx > stopIdx, 'doLogout must flush pending queue after stopping timers');
  assert.ok(clearIdx > flushIdx, 'doLogout must clear cloud token ONLY AFTER flush attempt');
  assert.ok(skipBioIdx > 0, 'doLogout must prevent immediate auto-biometric re-login');

  // Verify syncBadgeState never reports online when currentUser has no valid cloud token
  const badgeStart = appCode.indexOf('syncBadgeState() {');
  const badgeEnd = appCode.indexOf('syncBadgeLabel() {', badgeStart);
  const badgeBody = appCode.slice(badgeStart, badgeEnd);
  assert.match(badgeBody, /if \(this\.currentUser && !this\.hasValidCloudToken\(\)\) return 'reauth';/);
});

test('historical day close from mobile syncs to D1, survives newer empty placeholder, and pulls cleanly on desktop', async () => {
  const env = createEnv();
  const mobileToken = await login(env, 'admin', 'AdminPass123!');

  const histDate = '2026-12-20';
  const branchId = 'id_br_1';
  const dayKey = `${histDate}|${branchId}`;
  const closeTs = Date.UTC(2026, 11, 21, 8, 0, 0);

  // 1) Admin pulls current state and sets up branches + staff + branch_manager user (keeping admin)
  const initialPull = await reqJson(env, '/api/sync', { method: 'GET', token: mobileToken });
  assert.equal(initialPull.status, 200);
  const existingAdmin = initialPull.data.data.users.find(u => u.username === 'admin');
  assert.ok(existingAdmin);

  const setupRes = await reqJson(env, '/api/sync', {
    method: 'POST',
    token: mobileToken,
    body: {
      payload: {
        branches: [{ id: branchId, name: 'فرع الرياض' }, { id: 'id_br_2', name: 'فرع جدة' }],
        staff: [{ id: 'st_1', name: 'أحمد', branchId }],
        users: [
          existingAdmin,
          {
            id: 'u_mgr_1',
            username: 'mgr1',
            newPassword: 'MgrPassword123!',
            fullName: 'مدير فرع الرياض',
            role: 'branch_manager',
            branchId,
            permissions: { enterDailySales: true, editPastDays: true },
          },
        ],
        daily: {},
        closedDays: {},
      },
    },
  });
  assert.equal(setupRes.status, 200);
  assert.equal(setupRes.data.success, true);

  // 2) Mobile (branch manager) closes historical yesterday with sales, invoices, pieces
  const mgrToken = await login(env, 'mgr1', 'MgrPassword123!');
  const baseBranches = [{ id: branchId, name: 'فرع الرياض' }, { id: 'id_br_2', name: 'فرع جدة' }];
  const baseStaff = [{ id: 'st_1', name: 'أحمد', branchId }];

  const mgrPush = await reqJson(env, '/api/sync', {
    method: 'POST',
    token: mgrToken,
    body: {
      payload: {
        branches: baseBranches,
        staff: baseStaff,
        daily: {
          [dayKey]: {
            date: histDate,
            branchId,
            baseTarget: 5000,
            heroesTarget: 6000,
            championsTarget: 7500,
            invoices: 18,
            pieces: 42,
            staffData: { st_1: { sales: 5400, invoices: 18, pieces: 42 } },
            isClosed: true,
            closedBy: 'مدير فرع الرياض',
            closedAt: closeTs,
            updatedAt: closeTs,
          },
        },
        closedDays: {
          [dayKey]: {
            closedAt: closeTs,
            closedBy: 'مدير فرع الرياض',
            closedSales: 5400,
            closedInvoices: 18,
          },
        },
      },
    },
  });
  assert.equal(mgrPush.status, 200);
  assert.equal(mgrPush.data.success, true);
  assert.ok(env.DB._partitions.has('month:2026-12'));
  const monthPartAfterClose = env.DB._partitions.get('month:2026-12');
  const firstUpdatedAt = monthPartAfterClose.updated_at;
  assert.ok(firstUpdatedAt > 0);

  // 3) Desktop pulls in a second session and receives exact historical sales & close metadata
  const desktopToken = await login(env, 'admin', 'AdminPass123!');
  const pull1 = await reqJson(env, '/api/sync', { method: 'GET', token: desktopToken });
  assert.equal(pull1.status, 200);
  assert.equal(pull1.data.success, true);
  const pulledDay = pull1.data.data.daily[dayKey];
  assert.ok(pulledDay, 'Desktop must receive historical day record');
  assert.equal(pulledDay.isClosed, true);
  assert.equal(pulledDay.closedBy, 'مدير فرع الرياض');
  assert.equal(pulledDay.closedAt, closeTs);
  assert.equal(pulledDay.invoices, 18);
  assert.equal(pulledDay.pieces, 42);
  assert.equal(pulledDay.staffData.st_1.sales, 5400);
  assert.ok(pull1.data.data.closedDays[dayKey]);

  // 4) Newer empty auto-distributed placeholder from desktop must NOT overwrite real closed record
  const placeholderTs = closeTs + 60_000;
  const placeholderPush = await reqJson(env, '/api/sync', {
    method: 'POST',
    token: desktopToken,
    body: {
      payload: {
        branches: baseBranches,
        staff: baseStaff,
        daily: {
          [dayKey]: {
            date: histDate,
            branchId,
            baseTarget: 5000,
            heroesTarget: 6000,
            championsTarget: 7500,
            invoices: 0,
            pieces: 0,
            staffData: { st_1: { sales: 0 } },
            isClosed: false,
            updatedAt: placeholderTs,
          },
        },
        closedDays: {},
      },
    },
  });
  assert.equal(placeholderPush.status, 200);
  const pull2 = await reqJson(env, '/api/sync', { method: 'GET', token: desktopToken });
  assert.equal(pull2.data.data.daily[dayKey].isClosed, true);
  assert.equal(pull2.data.data.daily[dayKey].staffData.st_1.sales, 5400);
  assert.equal(pull2.data.data.daily[dayKey].invoices, 18);
  assert.ok(pull2.data.data.closedDays[dayKey]);

  // 5) Branch manager pushing unrelated stale local records for another branch / older day must NOT get 403
  const staleRes = await reqJson(env, '/api/sync', {
    method: 'POST',
    token: mgrToken,
    body: {
      payload: {
        branches: baseBranches,
        staff: baseStaff,
        daily: {
          '2026-12-20|id_br_2': {
            date: histDate,
            branchId: 'id_br_2',
            staffData: { st_other: { sales: 0 } },
            isClosed: false,
            updatedAt: placeholderTs + 1000,
          },
          [dayKey]: {
            date: histDate,
            branchId,
            staffData: { st_1: { sales: 0 } },
            isClosed: false,
            updatedAt: closeTs - 5000,
          },
        },
      },
    },
  });
  assert.equal(staleRes.status, 200);
  assert.equal(staleRes.data.success, true);

  // 6) Branch manager attempting a genuinely newer reopen MUST get 403
  const forbiddenReopen = await reqJson(env, '/api/sync', {
    method: 'POST',
    token: mgrToken,
    body: {
      payload: {
        branches: baseBranches,
        staff: baseStaff,
        daily: {
          [dayKey]: {
            date: histDate,
            branchId,
            staffData: { st_1: { sales: 5400 } },
            isClosed: false,
            reopenedAt: closeTs + 120_000,
            reopenedBy: 'مدير فرع الرياض',
            updatedAt: closeTs + 120_000,
          },
        },
      },
    },
  });
  assert.equal(forbiddenReopen.status, 403);

  // 7) Admin reopen propagates cleanly and clears closedDays entry
  const reopenTs = closeTs + 180_000;
  const adminReopen = await reqJson(env, '/api/sync', {
    method: 'POST',
    token: desktopToken,
    body: {
      payload: {
        branches: baseBranches,
        staff: baseStaff,
        daily: {
          [dayKey]: {
            date: histDate,
            branchId,
            staffData: { st_1: { sales: 5400, invoices: 18, pieces: 42 } },
            invoices: 18,
            pieces: 42,
            isClosed: false,
            reopenedAt: reopenTs,
            reopenedBy: 'المدير العام',
            updatedAt: reopenTs,
          },
        },
      },
    },
  });
  assert.equal(adminReopen.status, 200);
  assert.equal(adminReopen.data.success, true);
  assert.ok(env.DB._partitions.get('month:2026-12').updated_at > firstUpdatedAt);

  const pull3 = await reqJson(env, '/api/sync', { method: 'GET', token: mgrToken });
  assert.equal(pull3.status, 200);
  assert.equal(pull3.data.data.daily[dayKey].isClosed, false);
  assert.equal(pull3.data.data.daily[dayKey].reopenedAt, reopenTs);
  assert.equal(pull3.data.data.daily[dayKey].staffData.st_1.sales, 5400);
  assert.equal(pull3.data.data.closedDays[dayKey], undefined);

  // 8) Invalid token returns 401
  const unauth = await reqJson(env, '/api/sync', { method: 'GET', token: 'invalid.token.value' });
  assert.equal(unauth.status, 401);
});

test('v25.4.18 Arabic reversed name matching, diff detector, and externalReturn normalization', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const appCode = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const start = appCode.indexOf('function normalizeOffDayReturnSales(');
  const end = appCode.indexOf('const SAMX_HELP_CENTER =', start);
  assert.ok(start !== -1 && end > start, 'v25.4.18 helpers must exist in app.js');

  const {
    normalizeExternalReturn,
    normalizeArabicNameForMatch,
    matchPosPerformerToStaff,
    reconcilePosOcrDiff,
  } = new Function(
    `${appCode.slice(start, end)}; return { normalizeExternalReturn, normalizeArabicNameForMatch, matchPosPerformerToStaff, reconcilePosOcrDiff };`
  )();

  // 1) externalReturn normalization always <= 0
  assert.equal(normalizeExternalReturn('250'), -250);
  assert.equal(normalizeExternalReturn('-250'), -250);
  assert.equal(normalizeExternalReturn('0'), 0);
  assert.equal(normalizeExternalReturn(''), 0);

  // 2) Arabic normalization (hamza, diacritics, taa marbuta, yaa)
  assert.equal(normalizeArabicNameForMatch('أَحمَدُ الجيعان'), 'احمد الجيعان');
  assert.equal(normalizeArabicNameForMatch('نائف الجيعان'), 'نايف الجيعان');

  // 3) Reversed Arabic first/last name match ("الجيعان نايف" <-> "نائف الجيعان")
  const staff = [
    { id: 's1', name: 'نائف الجيعان' },
    { id: 's2', name: 'فاطمة العتيبي' },
    { id: 's3', name: 'محمد الدوسري' },
  ];
  const m1 = matchPosPerformerToStaff('الجيعان نايف', staff);
  assert.ok(m1, 'Must match reversed Arabic name');
  assert.equal(m1.staffId, 's1');
  assert.ok(m1.score >= 95);

  const m2 = matchPosPerformerToStaff('العتيبى فاطمه', staff);
  assert.ok(m2, 'Must match normalized taa marbuta and alif maqsura');
  assert.equal(m2.staffId, 's2');

  const mMiss = matchPosPerformerToStaff('موظف فرع آخر', staff);
  assert.equal(mMiss, null);

  // 4) Diff detector: negative, positive, match, unknown
  const neg = reconcilePosOcrDiff(9750, [{ netSales: 6000 }, { netSales: 4000 }]);
  assert.equal(neg.status, 'negative');
  assert.equal(neg.performersSum, 10000);
  assert.equal(neg.diff, -250);

  const pos = reconcilePosOcrDiff(11200, [{ netSales: 6000 }, { netSales: 4000 }]);
  assert.equal(pos.status, 'positive');
  assert.equal(pos.diff, 1200);

  const match = reconcilePosOcrDiff(10000, [{ netSales: 6000 }, { netSales: 4000 }]);
  assert.equal(match.status, 'match');
  assert.equal(match.diff, 0);

  const ignored = reconcilePosOcrDiff(6000, [{ netSales: 6000 }, { netSales: 500, mapping: 'ignore' }]);
  assert.equal(ignored.status, 'match');

  const unknown = reconcilePosOcrDiff(null, [{ netSales: 5000 }]);
  assert.equal(unknown.status, 'unknown');
  assert.equal(unknown.diff, null);
});

test('v25.4.18 /api/pos-ocr enforces auth, RBAC, MIME validation, graceful 503, and preserves externalReturn in D1 sync', async () => {
  const env = createEnv(); // GEMINI_API_KEY intentionally unset
  const tinyJpegB64 = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';

  // 1) Unauthenticated => 401
  const noAuth = await reqJson(env, '/api/pos-ocr', {
    method: 'POST',
    body: { imageBase64: tinyJpegB64, mimeType: 'image/jpeg' },
  });
  assert.equal(noAuth.status, 401);

  // 2) Admin login => missing GEMINI_API_KEY returns graceful 503 (never 500/key leak)
  const adminToken = await login(env, 'admin', 'AdminPass123!');
  const badMime = await reqJson(env, '/api/pos-ocr', {
    method: 'POST',
    token: adminToken,
    body: { imageBase64: tinyJpegB64, mimeType: 'image/svg+xml' },
  });
  assert.equal(badMime.status, 400);
  assert.equal(badMime.data.code, 'INVALID_MIME');

  const missingKey = await reqJson(env, '/api/pos-ocr', {
    method: 'POST',
    token: adminToken,
    body: { imageBase64: tinyJpegB64, mimeType: 'image/jpeg' },
  });
  assert.equal(missingKey.status, 503);
  assert.equal(missingKey.data.success, false);
  assert.equal(missingKey.data.code, 'OCR_UNAVAILABLE');
  assert.equal(missingKey.data.reason, 'MISSING_KEY');

  // 3) Viewer role => 403 forbidden
  const pull = await reqJson(env, '/api/sync', { method: 'GET', token: adminToken });
  const existingAdmin = pull.data.data.users.find(u => u.username === 'admin');
  await reqJson(env, '/api/sync', {
    method: 'POST',
    token: adminToken,
    body: {
      payload: {
        branches: [{ id: 'br_1', name: 'الرياض' }],
        staff: [{ id: 'st_1', name: 'سالم', branchId: 'br_1' }],
        users: [
          existingAdmin,
          { id: 'u_view', username: 'viewer1', newPassword: 'ViewerPass123!', fullName: 'مشاهد', role: 'viewer', branchId: 'br_1', permissions: { enterDailySales: false } },
        ],
        daily: {
          '2026-12-28|br_1': {
            date: '2026-12-28',
            branchId: 'br_1',
            externalReturn: -350,
            externalReturnNote: 'مرتجع فرع جدة',
            staffData: {},
            updatedAt: Date.UTC(2026, 11, 28, 12, 0, 0),
          },
        },
      },
    },
  });

  const viewerToken = await login(env, 'viewer1', 'ViewerPass123!');
  const viewerAttempt = await reqJson(env, '/api/pos-ocr', {
    method: 'POST',
    token: viewerToken,
    body: { imageBase64: tinyJpegB64, mimeType: 'image/jpeg' },
  });
  assert.equal(viewerAttempt.status, 403);
  assert.equal(viewerAttempt.data.code, 'FORBIDDEN');

  // 4) Record containing ONLY externalReturn < 0 must survive newer empty placeholder sync
  await reqJson(env, '/api/sync', {
    method: 'POST',
    token: adminToken,
    body: {
      payload: {
        branches: [{ id: 'br_1', name: 'الرياض' }],
        staff: [{ id: 'st_1', name: 'سالم', branchId: 'br_1' }],
        daily: {
          '2026-12-28|br_1': {
            date: '2026-12-28',
            branchId: 'br_1',
            staffData: {},
            updatedAt: Date.UTC(2026, 11, 28, 15, 0, 0),
          },
        },
      },
    },
  });
  const afterPull = await reqJson(env, '/api/sync', { method: 'GET', token: adminToken });
  assert.equal(afterPull.data.data.daily['2026-12-28|br_1'].externalReturn, -350);
  assert.equal(afterPull.data.data.daily['2026-12-28|br_1'].externalReturnNote, 'مرتجع فرع جدة');
});

test('v25.4.22 worker /api/pos-ocr uses active flash-latest models with 25s timeout, simplified generationConfig without thinkingConfig, single 503 retry on primary, scrubs secrets, and returns safe attempts on error', async () => {
  const fakeKey = 'AIzaSyFakeTestSecretKey1234567890';
  const env = createEnv();
  env.GEMINI_API_KEY = fakeKey;
  const adminToken = await login(env, 'admin', 'AdminPass123!');
  const tinyJpegB64 = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';
  const dataUrl = `data:image/jpeg;base64,${tinyJpegB64}`;

  const origFetch = globalThis.fetch;
  const origConsoleError = console.error;
  const origSetTimeout = globalThis.setTimeout;
  const calls = [];
  const logs = [];
  const timeoutDelays = [];
  console.error = (...args) => logs.push(args);
  // Skip real 1000ms wait while preserving abort timer semantics and recording timeout durations
  globalThis.setTimeout = (fn, ms, ...args) => {
    timeoutDelays.push(ms);
    return origSetTimeout(fn, ms === 1000 ? 1 : ms, ...args);
  };

  try {
    // A) gemini-flash-latest (503) -> retry gemini-flash-latest (503) -> gemini-flash-lite-latest (200 fenced JSON)
    globalThis.fetch = async (url, opts) => {
      const payload = JSON.parse(opts.body);
      calls.push({ url: String(url), payload, hasSignal: opts.signal instanceof AbortSignal });
      if (calls.length === 1 || calls.length === 2) {
        return new Response(JSON.stringify({ error: { message: 'Model overloaded' } }), { status: 503 });
      }
      return new Response(JSON.stringify({
        candidates: [{
          content: {
            parts: [{
              text: '```json\n{"reportDate":"2026-12-28","branchNetSales":1500,"performers":[{"name":"أحمد","upt":2.1,"atv":300,"netSales":1500}]}\n```',
            }],
          },
        }],
      }), { status: 200 });
    };

    const okRes = await reqJson(env, '/api/pos-ocr', {
      method: 'POST',
      token: adminToken,
      body: { imageBase64: dataUrl, mimeType: 'image/jpeg' },
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.data.success, true);
    assert.equal('attempts' in okRes.data, false);
    assert.equal(okRes.data.data.branchNetSales, 1500);
    assert.equal(okRes.data.data.performers.length, 1);
    assert.equal(calls.length, 3);
    assert.match(calls[0].url, /models\/gemini-flash-latest:generateContent/);
    assert.match(calls[1].url, /models\/gemini-flash-latest:generateContent/);
    assert.match(calls[2].url, /models\/gemini-flash-lite-latest:generateContent/);
    assert.ok(timeoutDelays.includes(25000), 'Expected 25000ms abort timeout per attempt');
    for (const c of calls) {
      assert.equal(c.hasSignal, true);
      assert.equal(c.payload.contents[0].parts[0].inlineData.data, tinyJpegB64);
      assert.ok(!c.payload.contents[0].parts[0].inlineData.data.startsWith('data:'));
      assert.deepEqual(c.payload.generationConfig, {
        responseMimeType: 'application/json',
        temperature: 0.1,
      });
    }

    // B) AbortError timeout falls back across both active models and returns safe attempts
    calls.length = 0;
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    };
    const timeoutRes = await reqJson(env, '/api/pos-ocr', {
      method: 'POST',
      token: adminToken,
      body: { imageBase64: dataUrl, mimeType: 'image/jpeg' },
    });
    assert.equal(timeoutRes.status, 503);
    assert.equal(timeoutRes.data.reason, 'UPSTREAM_TIMEOUT');
    assert.deepEqual(timeoutRes.data.attempts, [
      'gemini-flash-latest:timeout',
      'gemini-flash-lite-latest:timeout',
    ]);
    assert.equal(calls.length, 2);

    // C) 400 API_KEY_INVALID stops immediately without retrying, scrubs key, and includes attempts
    calls.length = 0;
    logs.length = 0;
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ error: { message: `API key not valid: ${fakeKey}` } }), { status: 400 });
    };
    const badKeyRes = await reqJson(env, '/api/pos-ocr', {
      method: 'POST',
      token: adminToken,
      body: { imageBase64: dataUrl, mimeType: 'image/jpeg' },
    });
    assert.equal(badKeyRes.status, 503);
    assert.equal(badKeyRes.data.reason, 'UPSTREAM_400');
    assert.deepEqual(badKeyRes.data.attempts, ['gemini-flash-latest:400']);
    assert.equal(calls.length, 1);
    assert.ok(!JSON.stringify(badKeyRes.data).includes(fakeKey));
    assert.ok(!JSON.stringify(logs).includes(fakeKey));

    // D) 403 => 503 UPSTREAM_403 (no fallback)
    calls.length = 0;
    logs.length = 0;
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ error: { message: `Permission denied for ${fakeKey}` } }), { status: 403 });
    };
    const forbiddenRes = await reqJson(env, '/api/pos-ocr', {
      method: 'POST',
      token: adminToken,
      body: { imageBase64: dataUrl, mimeType: 'image/jpeg' },
    });
    assert.equal(forbiddenRes.status, 503);
    assert.equal(forbiddenRes.data.reason, 'UPSTREAM_403');
    assert.deepEqual(forbiddenRes.data.attempts, ['gemini-flash-latest:403']);
    assert.equal(calls.length, 1);
    assert.ok(!JSON.stringify(logs).includes(fakeKey));

    // E) All 503 -> retries gemini-flash-latest once, then tries gemini-flash-lite-latest, returns exact attempts
    calls.length = 0;
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ error: { message: 'Overloaded' } }), { status: 503 });
    };
    const busyRes = await reqJson(env, '/api/pos-ocr', {
      method: 'POST',
      token: adminToken,
      body: { imageBase64: dataUrl, mimeType: 'image/jpeg' },
    });
    assert.equal(busyRes.status, 503);
    assert.equal(busyRes.data.reason, 'UPSTREAM_503');
    assert.deepEqual(busyRes.data.attempts, [
      'gemini-flash-latest:503',
      'gemini-flash-latest:503',
      'gemini-flash-lite-latest:503',
    ]);

    // F) All 429 => tries both active models and returns 429 UPSTREAM_429
    calls.length = 0;
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), { status: 429 });
    };
    const quotaRes = await reqJson(env, '/api/pos-ocr', {
      method: 'POST',
      token: adminToken,
      body: { imageBase64: dataUrl, mimeType: 'image/jpeg' },
    });
    assert.equal(quotaRes.status, 429);
    assert.equal(quotaRes.data.reason, 'UPSTREAM_429');
    assert.deepEqual(quotaRes.data.attempts, [
      'gemini-flash-latest:429',
      'gemini-flash-lite-latest:429',
    ]);

    // G) Invalid JSON => 422 PARSE_ERROR with attempts
    globalThis.fetch = async () => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'not valid json {' }] } }],
    }), { status: 200 });
    const parseRes = await reqJson(env, '/api/pos-ocr', {
      method: 'POST',
      token: adminToken,
      body: { imageBase64: dataUrl, mimeType: 'image/jpeg' },
    });
    assert.equal(parseRes.status, 422);
    assert.equal(parseRes.data.reason, 'PARSE_ERROR');
    assert.deepEqual(parseRes.data.attempts, ['gemini-flash-latest:parse_error']);
  } finally {
    globalThis.fetch = origFetch;
    console.error = origConsoleError;
    globalThis.setTimeout = origSetTimeout;
  }
});

test('v25.5.0 Living Help Center schema, role-aware filtering, white-label safety, and contextual triggers', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const appCode = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

  const start = appCode.indexOf('const SAMX_HELP_CENTER = Object.freeze(');
  const end = appCode.indexOf('// ⭐ v23.3:', start);
  assert.ok(start !== -1 && end > start, 'SAMX_HELP_CENTER must exist in app.js');

  const helpCenter = new Function(`${appCode.slice(start, end)}; return SAMX_HELP_CENTER;`)();
  assert.equal(helpCenter.version, '25.7.0');
  assert.deepEqual(helpCenter.categories.map(c => c.id), ['routine', 'exceptions', 'kpis', 'system']);

  // Tab 1: 4 routine steps, visual crop card, role-aware entry steps
  const routine = helpCenter.categories.find(c => c.id === 'routine');
  assert.equal(routine.topics.length, 4);
  assert.equal(routine.topics.find(t => t.id === 'routine-crop').hasVisualCropCard, true);
  assert.equal(routine.topics.find(t => t.id === 'routine-capture').requiresEntry, true);
  assert.equal(routine.topics.find(t => t.id === 'routine-review').requiresEntry, true);

  // Tab 2: Exceptions accordion + 2-column return comparison
  const exceptions = helpCenter.categories.find(c => c.id === 'exceptions');
  const returnDiff = exceptions.topics.find(t => t.id === 'exc-return-diff');
  assert.ok(returnDiff && returnDiff.comparison);
  assert.ok(returnDiff.comparison.rightPoints.ar.length >= 2);
  assert.ok(returnDiff.comparison.altPoints.ar.length >= 2);
  for (const id of ['exc-reversed-name', 'exc-date-mismatch', 'exc-ocr-unavailable', 'exc-wa-badge', 'exc-permissions']) {
    assert.ok(exceptions.topics.find(t => t.id === id), `Missing exception topic: ${id}`);
  }

  // Tab 3: KPIs + ATV fairness callout
  const kpis = helpCenter.categories.find(c => c.id === 'kpis');
  assert.equal(kpis.hasAtvFairnessCallout, true);
  for (const id of ['kpi-branch-net', 'kpi-achievement', 'kpi-atv', 'kpi-upt']) {
    const t = kpis.topics.find(x => x.id === id);
    assert.ok(t && t.formula && t.example && t.example.ar, `Missing KPI formula/example: ${id}`);
  }

  // Tab 4: What's New & live system health card
  const system = helpCenter.categories.find(c => c.id === 'system');
  assert.equal(system.hasSystemHealthCard, true);
  assert.ok(system.topics.find(t => t.id === 'rel-25-5'));

  // Required quick search keywords
  for (const kw of ['كاشير', 'صورة', 'قص', 'مرتجع', 'راحة', 'فروع أخرى', 'واتساب', 'ATV', 'UPT', 'تارجت', 'صلاحية', 'تحديث']) {
    assert.ok(helpCenter.quickKeywords.ar.includes(kw), `Missing quick keyword: ${kw}`);
  }

  // Dynamic White-Label check (no hardcoded SAMX in printable header/title template)
  const helpJson = JSON.stringify(helpCenter);
  assert.doesNotMatch(helpJson, /شركة\s|مؤسسة\s|سليمان/);

  // Contextual (?) triggers and key interactive hooks present in index.html
  assert.match(html, /data-testid="help-center-modal"/);
  assert.match(html, /data-testid="ctx-help-pos-ocr-btn"/);
  assert.match(html, /data-testid="ctx-help-ext-return-btn"/);
  assert.match(html, /data-testid="help-crop-compare-card"/);
  assert.match(html, /data-testid="help-atv-callout"/);
  assert.match(html, /data-testid="help-system-health-card"/);
  assert.match(html, /data-testid="help-open-daily-ops-btn"/);
  assert.match(html, /openHelpCenter\('routine',\s*'routine-crop'\)/);
  assert.match(html, /openHelpCenter\('exceptions',\s*'exc-return-diff'\)/);
});

test('v25.5.1 YoY 2027 vs 2026 read-only aggregation, dedupe, 0 manual override fallback, and restore UI', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const appCode = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const serverCode = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const arDict = new Function('window', fs.readFileSync(path.join(root, 'libs/i18n/ar.js'), 'utf8') + '; return window.SAMX_i18n_ar;')({});
  const enDict = new Function('window', fs.readFileSync(path.join(root, 'libs/i18n/en.js'), 'utf8') + '; return window.SAMX_i18n_en;')({});

  assert.equal(arDict['yoy.compare.restoreDaily'], 'استعادة من اليوميات');
  assert.ok(enDict['yoy.compare.restoreDaily']);
  assert.match(html, /data-testid="'yoy-adjust-restore-' \+ arow\.monthNum"/);
  assert.match(html, /data-testid="yoy-adjust-modal"/);

  // Check migration & direct #yoy branch selection & zero side-effects in getMonthCalculatedSales
  const migStart = appCode.indexOf('migrateFromShaka() {');
  const migEnd = appCode.indexOf('formatNum(n) {', migStart);
  assert.match(appCode.slice(migStart, migEnd), /'yoyManualTotals'/);
  assert.match(appCode, /if \(hash === 'yoy'\) \{\s*this\.ensureYoYDefaults\(\);/);

  const calcStart = appCode.indexOf('getMonthCalculatedSales(year, month, branchId) {');
  const calcEnd = appCode.indexOf('getMonthSales(year, month, branchId) {', calcStart);
  const calcSrc = appCode.slice(calcStart, calcEnd);
  assert.doesNotMatch(calcSrc, /getDayRecord/);
  assert.doesNotMatch(calcSrc, /ensureDailyRecordFromMonthly/);
  assert.match(calcSrc, /parseDailyKey/);

  // Extract pure date/key/merge helpers and YoY methods from app.js
  const dateHelpers = appCode.slice(
    appCode.indexOf('function normalizeDateStr(val) {'),
    appCode.indexOf('// ⭐ v25.3.3: استخراج الشهر القياسي')
  );
  const yoyMethodsStart = appCode.indexOf('getYoYMonthKey(year, month, branchId) {');
  const yoyMethodsEnd = appCode.indexOf('parseYoYInputNumber(rawVal) {', yoyMethodsStart);
  const yoyMethodsSrc = appCode.slice(yoyMethodsStart, yoyMethodsEnd);
  const calcDayStart = appCode.indexOf('calcDayRecordSales(rec) {');
  const calcDayEnd = appCode.indexOf('isDateBranchClosed(date, branchId) {', calcDayStart);
  const calcDaySrc = appCode.slice(calcDayStart, calcDayEnd);

  const vm = new Function(`
    ${dateHelpers}
    const methods = {
      ${calcDaySrc}
      ${yoyMethodsSrc}
    };
    return methods;
  `)();

  const daily = {
    '2026-01-10|br_1': { staffData: { s1: { sales: 3000 } }, manualExtra: 200, externalReturn: -100, updatedAt: 100 },
    '2026-01-10_br_1': { staffData: { s1: { sales: 3000 } }, manualExtra: 200, externalReturn: -100, updatedAt: 90 }, // duplicate legacy key!
    '2026-01-20_br_1': { staffData: { s1: { sales: 1900 } }, manualExtra: 0, externalReturn: 0 },
    '2026-02-05|br_1': { staffData: { s1: { sales: 4000 } }, manualExtra: 0, externalReturn: 0 },
    '2026-12-31|br_1': { staffData: { s1: { sales: 8000 } }, manualExtra: 0, externalReturn: 0 },
    '2027-01-01|br_1': { staffData: { s1: { sales: 6000 } }, manualExtra: 0, externalReturn: 0 },
  };
  const beforeKeys = Object.keys(daily).sort();
  const ctx = {
    ...vm,
    daily,
    branches: [{ id: 'br_1', name: 'Main' }],
    allowedBranches: [{ id: 'br_1', name: 'Main' }],
    yoyBranchId: 'br_1',
    yoyManualTotals: {
      '2026-01|br_1': 0,       // accidental 0 MUST NOT hide real 2026-01 sales (3100 + 1900 = 5000)
      '2026-02|br_1': 9500,    // intentional >0 manual total MUST keep priority
      '2026-12|br_1': null,    // tombstone MUST be treated as cleared
    },
    getDayRecord() { throw new Error('getDayRecord MUST NOT be called by getMonthCalculatedSales!'); },
  };

  assert.equal(ctx.getMonthCalculatedSales(2026, 1, 'br_1'), 5000);
  assert.deepEqual(Object.keys(daily).sort(), beforeKeys, 'this.daily must not be mutated or bloated');
  assert.equal(ctx.getMonthSales(2026, 1, 'br_1'), 5000, 'stray 0 must yield to calculated sales > 0');
  assert.equal(ctx.hasYoYManualTotal(2026, 1, 'br_1'), false);
  assert.equal(ctx.getMonthSales(2026, 2, 'br_1'), 9500, 'manual total > 0 keeps priority');
  assert.equal(ctx.hasYoYManualTotal(2026, 2, 'br_1'), true);
  assert.equal(ctx.getMonthSales(2026, 12, 'br_1'), 8000, 'null tombstone yields to calculated sales');
  assert.equal(ctx.getMonthSales(2027, 1, 'br_1'), 6000);

  // Verify server.js mergeYoYManualTotals deletes keys on null tombstone
  const smStart = serverCode.indexOf('function mergeYoYManualTotals(');
  const smEnd = serverCode.indexOf('function extractPartitionMonth(', smStart);
  const serverMerge = new Function(`${serverCode.slice(smStart, smEnd)}; return mergeYoYManualTotals;`)();
  assert.deepEqual(
    serverMerge({ '2026-01|br_1': 0, '2026-02|br_1': 9500 }, { '2026-01|br_1': null, '2026-03|br_1': 4200 }),
    { '2026-02|br_1': 9500, '2026-03|br_1': 4200 }
  );
});

test('v25.5.1 worker /api/sync keeps 2026 daily partitions in 2027 and permanently deletes yoyManualTotals keys on null tombstone', async () => {
  const env = createEnv();
  const adminToken = await login(env, 'admin', 'AdminPass123!');

  // 1) Push 2026 + 2027 daily sales and manual totals
  const push1 = await reqJson(env, '/api/sync', {
    method: 'POST',
    token: adminToken,
    body: {
      payload: {
        branches: [{ id: 'br_1', name: 'الرياض' }],
        staff: [{ id: 'st_1', name: 'سالم', branchId: 'br_1' }],
        daily: {
          '2026-01-15|br_1': { date: '2026-01-15', branchId: 'br_1', staffData: { st_1: { sales: 5000 } }, updatedAt: 1000 },
          '2026-12-31|br_1': { date: '2026-12-31', branchId: 'br_1', staffData: { st_1: { sales: 8000 } }, updatedAt: 2000 },
          '2027-01-02|br_1': { date: '2027-01-02', branchId: 'br_1', staffData: { st_1: { sales: 6500 } }, updatedAt: 3000 },
        },
        yoyManualTotals: {
          '2026-01|br_1': 0,
          '2026-02|br_1': 9500,
        },
      },
    },
  });
  assert.equal(push1.status, 200);
  assert.ok(env.DB._partitions.has('month:2026-01'));
  assert.ok(env.DB._partitions.has('month:2026-12'));
  assert.ok(env.DB._partitions.has('month:2027-01'));

  // 2) Send null tombstone for 2026-01|br_1
  const push2 = await reqJson(env, '/api/sync', {
    method: 'POST',
    token: adminToken,
    body: {
      payload: {
        branches: [{ id: 'br_1', name: 'الرياض' }],
        staff: [{ id: 'st_1', name: 'سالم', branchId: 'br_1' }],
        yoyManualTotals: {
          '2026-01|br_1': null,
          '2026-02|br_1': 9500,
        },
      },
    },
  });
  assert.equal(push2.status, 200);

  // 3) Pull full state — all 2026 + 2027 daily records present, deleted key GONE forever
  const pull = await reqJson(env, '/api/sync', { method: 'GET', token: adminToken });
  assert.equal(pull.status, 200);
  assert.equal(pull.data.data.daily['2026-01-15|br_1'].staffData.st_1.sales, 5000);
  assert.equal(pull.data.data.daily['2026-12-31|br_1'].staffData.st_1.sales, 8000);
  assert.equal(pull.data.data.daily['2027-01-02|br_1'].staffData.st_1.sales, 6500);
  assert.equal(Object.prototype.hasOwnProperty.call(pull.data.data.yoyManualTotals, '2026-01|br_1'), false);
  assert.equal(pull.data.data.yoyManualTotals['2026-02|br_1'], 9500);
});

test('v25.6.0 YoY Phase 1 pure helpers, governance rules, read-only lock, and UI hooks', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const appCode = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

  const dateHelpers = appCode.slice(
    appCode.indexOf('function normalizeDateStr(val) {'),
    appCode.indexOf('// ⭐ v25.3.3: استخراج الشهر القياسي')
  );
  const {
    YOY_ALL_BRANCHES_ID,
    buildYoYAvailableYears,
    normalizeYoYSelectedYears,
    resolveYoYBaseYear,
    isYoYMonthCompleted,
    getYoYDaysInMonth,
    getYoYGrowthHeatMeta,
    buildYoYSparklineMeta,
  } = new Function(`
    ${dateHelpers}
    return {
      YOY_ALL_BRANCHES_ID,
      buildYoYAvailableYears,
      normalizeYoYSelectedYears,
      resolveYoYBaseYear,
      isYoYMonthCompleted,
      getYoYDaysInMonth,
      getYoYGrowthHeatMeta,
      buildYoYSparklineMeta,
    };
  `)();

  assert.equal(YOY_ALL_BRANCHES_ID, '__ALL__');

  // Available years merges [now..now-5] + real years from daily & yoyManualTotals, unique descending
  const avail = buildYoYAvailableYears(
    2027,
    { '2019-06-01|br_1': {}, '2026-01-01_br_1': {} },
    { '2020-03|br_1': 5000, '2018-02|br_1': null, '2017-01|br_1': 0 }
  );
  assert.deepEqual(avail, [2027, 2026, 2025, 2024, 2023, 2022, 2020, 2019]);

  // Selection clamp: min 2, max 4, unique descending
  assert.deepEqual(normalizeYoYSelectedYears([], 2027), [2027, 2026]);
  assert.deepEqual(normalizeYoYSelectedYears([2025], 2027), [2025, 2024]);
  assert.deepEqual(normalizeYoYSelectedYears([2023, 2027, 2025, 2024, 2022, 2027], 2027), [2027, 2025, 2024, 2023]);

  // Base year resolution
  assert.equal(resolveYoYBaseYear([2027, 2026, 2025], null), 2026);
  assert.equal(resolveYoYBaseYear([2027, 2026, 2025], 2025), 2025);
  assert.equal(resolveYoYBaseYear([2027, 2026, 2025], 2027), 2026); // cannot be same as primary
  assert.equal(resolveYoYBaseYear([2027, 2025, 2024], 2026), 2025);

  // Completed month & days in month (including leap year)
  const ref = new Date(2027, 3, 15); // April 15, 2027
  assert.equal(isYoYMonthCompleted(2027, 3, ref), true);
  assert.equal(isYoYMonthCompleted(2027, 4, ref), false);
  assert.equal(isYoYMonthCompleted(2026, 12, ref), true);
  assert.equal(getYoYDaysInMonth(2024, 2), 29);
  assert.equal(getYoYDaysInMonth(2026, 2), 28);

  // Soft heatmap metadata
  assert.equal(getYoYGrowthHeatMeta(0, false).dir, 'zero');
  assert.equal(getYoYGrowthHeatMeta(35, true).level, 4);
  assert.equal(getYoYGrowthHeatMeta(35, true).dir, 'up');
  assert.equal(getYoYGrowthHeatMeta(-18, true).level, 3);
  assert.equal(getYoYGrowthHeatMeta(-18, true).dir, 'down');

  // Inline SVG sparkline
  const upSpark = buildYoYSparklineMeta([100, 150, 220]);
  assert.equal(upSpark.hasData, true);
  assert.equal(upSpark.trend, 'up');
  assert.ok(upSpark.points.split(' ').length === 3);
  const flatSpark = buildYoYSparklineMeta([0, 0, 0]);
  assert.equal(flatSpark.hasData, false);

  // Read-only lock: no inline editing input inside yoy-compare-table
  const tableStart = html.indexOf('data-testid="yoy-compare-table"');
  const tableEnd = html.indexOf('</table>', tableStart);
  assert.ok(tableStart > 0 && tableEnd > tableStart);
  assert.doesNotMatch(html.slice(tableStart, tableEnd), /<input\b/i);

  // All Phase 1 hooks present
  for (const tid of [
    'yoy-branch-select',
    'yoy-mode-monthly',
    'yoy-mode-quarterly',
    'yoy-open-adjust-btn',
    'yoy-reset-years-btn',
    'yoy-base-year-select',
    'yoy-ytd-card',
    'yoy-adjust-modal',
    'yoy-adjust-year-select',
    'yoy-adjust-save-btn',
  ]) {
    assert.ok(html.includes(tid), `Missing testid hook: ${tid}`);
  }
  assert.match(html, /value="__ALL__"/);
  assert.match(html, /yoy-spark-svg/);
  assert.match(html, /yoy-meta-incomplete/);
  assert.match(html, /yoy-meta-manual/);
});

test('v25.7.0 YoY Phase 2 local intelligence, What-If, anomaly exclusions, yoyNotes null-tombstone sync, dynamic White-Label WhatsApp summary, and UI hooks', async () => {
  const root = path.resolve(import.meta.dirname, '..');
  const appCode = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const serverCode = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const workerCode = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
  const swCode = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
  const pkgJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

  // 1) Unified version 25.7.0 across all 6 files
  assert.equal(pkgJson.version, '25.7.0');
  assert.match(appCode, /APP_VERSION\s*=\s*'25\.7\.0'/);
  assert.match(swCode, /CACHE_VERSION\s*=\s*'samx-v25\.7\.0'/);
  assert.match(workerCode, /WORKER_VERSION\s*=\s*'25\.7\.0'/);
  assert.match(serverCode, /SERVER_VERSION\s*=\s*'25\.7\.0'/);
  assert.match(html, /styles\.css\?v=25\.7\.0/);
  assert.match(html, /app\.js\?v=25\.7\.0/);

  // 2) Extract Phase 2 pure helpers from app.js
  const dateHelpers = appCode.slice(
    appCode.indexOf('function normalizeDateStr(val) {'),
    appCode.indexOf('// ⭐ v25.3.3: استخراج الشهر القياسي')
  );
  const {
    sanitizeYoYNoteText,
    mergeYoYNotesWithTombstones,
    computeYoYSeasonalityForecast,
    computeYoYRunRateToBeat,
    computeYoYMomentum,
    computeYoYCAGR,
    computeYoYDriversAndAnomalies,
    buildYoYExecutiveBrief,
    buildYoYWhatsAppSummary,
  } = new Function(`
    ${dateHelpers}
    return {
      sanitizeYoYNoteText,
      mergeYoYNotesWithTombstones,
      computeYoYSeasonalityForecast,
      computeYoYRunRateToBeat,
      computeYoYMomentum,
      computeYoYCAGR,
      computeYoYDriversAndAnomalies,
      buildYoYExecutiveBrief,
      buildYoYWhatsAppSummary,
    };
  `)();

  // Note sanitization & 120-char clamp
  assert.equal(sanitizeYoYNoteText('   عرض   رمضان  '), 'عرض رمضان');
  assert.equal(sanitizeYoYNoteText('أ'.repeat(150)).length, 120);
  assert.equal(sanitizeYoYNoteText('   '), '');

  // Local tombstone preservation on merge
  const mergedClient = mergeYoYNotesWithTombstones(
    { '2027-02|br_1': null, '2027-03|br_1': 'موسم افتتاح' },
    { '2027-02|br_1': 'ملاحظة قديمة', '2027-01|br_1': 'تصفية شتوية' }
  );
  assert.equal(mergedClient['2027-02|br_1'], null);
  assert.equal(mergedClient['2027-03|br_1'], 'موسم افتتاح');
  assert.equal(mergedClient['2027-01|br_1'], 'تصفية شتوية');

  // Build synthetic 12-month dataset anchored at 2027-04-15 (months 5..12 are future zeros)
  const refDate = new Date(2027, 3, 15);
  const monthlyRows = Array.from({ length: 12 }, (_, idx) => {
    const m = idx + 1;
    const base2026 = 10000;
    const base2025 = 9000;
    const cur2027 = m <= 3 ? (m === 2 ? 7000 : 12000) : (m === 4 ? 6000 : 0);
    return {
      monthNum: m,
      monthName: `شهر ${m}`,
      valuesByYear: { 2027: cur2027, 2026: base2026, 2025: base2025 },
      diff: cur2027 - base2026,
      growth: ((cur2027 - base2026) / base2026) * 100,
      hasBase: true,
    };
  });

  // Forecast + What-If (-20%, 0%, +30%)
  const fcOptsBase = {
    currentCalYear: 2027,
    baseYear: 2026,
    selectedYears: [2027, 2026, 2025],
    cutoffMonth: 4,
    cutoffDay: 15,
    ytdCurrent: 37000,
    ytdBase: 35000,
  };
  const fc0 = computeYoYSeasonalityForecast(monthlyRows, { ...fcOptsBase, whatIfPct: 0 });
  const fcMinus20 = computeYoYSeasonalityForecast(monthlyRows, { ...fcOptsBase, whatIfPct: -20 });
  const fcPlus30 = computeYoYSeasonalityForecast(monthlyRows, { ...fcOptsBase, whatIfPct: 30 });
  assert.equal(fc0.hasForecast, true);
  assert.ok(fc0.projectedTotal > 0);
  assert.ok(fcMinus20.projectedRemaining < fc0.projectedRemaining);
  assert.ok(fcPlus30.projectedRemaining > fc0.projectedRemaining);
  assert.ok(fcPlus30.projectedTotal > fc0.projectedTotal);

  // Run-Rate to beat
  const rr = computeYoYRunRateToBeat({
    currMonthSoFar: 6000,
    baseMonthTotal: 10000,
    ytdCurrent: 37000,
    baseYearTotal: 120000,
    refDate,
  });
  assert.equal(rr.month.remainingDays, 15);
  assert.ok(rr.month.needed0 > 0 && rr.month.needed10 > rr.month.needed0);
  assert.ok(rr.year.needed0 > 0 && rr.year.needed10 > rr.year.needed0);

  // Momentum & CAGR
  const mom = computeYoYMomentum(monthlyRows, 2027, 2027, 2026, refDate);
  assert.ok(['accelerating', 'stable', 'slowing'].includes(mom.status));
  const cagr = computeYoYCAGR({ 2027: 37000, 2026: 120000, 2025: 100000 }, [2027, 2026, 2025], 2027);
  assert.equal(cagr.available, true);
  assert.ok(Math.abs(cagr.value - 20) < 0.01); // 100k -> 120k = +20%

  // Drivers & Anomalies: future zero months (5..12) MUST NOT be flagged!
  const drv = computeYoYDriversAndAnomalies(monthlyRows, 2027, 2026, 2027, refDate, 20);
  assert.ok(drv.topGrowth.length > 0);
  assert.ok(drv.topDrop.length > 0);
  assert.ok(drv.anomalyMonthNums.includes(2)); // Feb 7000 vs 10000 = -30%
  assert.ok(drv.anomalyMonthNums.includes(1)); // Jan 12000 vs 10000 = +20%
  for (let futureM = 5; futureM <= 12; futureM++) {
    assert.equal(drv.anomalyMonthNums.includes(futureM), false, `Future zero month ${futureM} must NOT be flagged as anomaly`);
  }

  // Executive Brief & Dynamic White-Label WhatsApp summary
  const briefLines = buildYoYExecutiveBrief({
    lang: 'ar',
    primaryYear: 2027,
    baseYear: 2026,
    ytd: { hasBase: true, currentYear: 2027, baseYear: 2026, currentTotal: 37000, baseTotal: 35000, diff: 2000, growth: 5.7, dateLabel: '2027-04-15' },
    totalPrimary: 37000,
    totalBase: 120000,
    overallGrowth: -69.2,
    forecast: fc0,
    momentum: mom,
    cagr,
    drivers: drv,
    notesCount: 1,
    fmt: n => String(Math.round(n)),
  });
  assert.ok(briefLines.length >= 2 && briefLines.length <= 4);

  const wa = buildYoYWhatsAppSummary({
    lang: 'ar',
    companyName: 'متجر اليمامة',
    branchName: 'جميع الفروع',
    years: [2027, 2026, 2025],
    primaryYear: 2027,
    baseYear: 2026,
    totalPrimary: 37000,
    totalBase: 120000,
    overallGrowth: -69.2,
    ytd: { hasBase: true, currentTotal: 37000, baseTotal: 35000, growth: 5.7, dateLabel: '2027-04-15' },
    whatIfPct: 10,
    briefLines,
    notesList: [{ label: '2027-02', text: 'إغلاق مؤقت للصيانة' }],
    appVersion: '25.7.0',
    fmt: n => String(Math.round(n)),
  });
  assert.ok(wa.includes('متجر اليمامة'));
  assert.ok(wa.includes('25.7.0'));
  assert.ok(wa.includes('إغلاق مؤقت للصيانة'));
  assert.doesNotMatch(wa, /SAMX|سليمان/);

  // 3) server.js mergeYoYNotes deletes keys on null tombstone
  const snStart = serverCode.indexOf('const YOY_NOTE_MAX_LEN =');
  const snEnd = serverCode.indexOf('function extractPartitionMonth(', snStart);
  const serverMergeNotes = new Function(`${serverCode.slice(snStart, snEnd)}; return mergeYoYNotes;`)();
  assert.deepEqual(
    serverMergeNotes({ '2027-01|br_1': 'قديم', '2027-02|br_1': 'موسم' }, { '2027-01|br_1': null, '2027-03|br_1': '   عرض خاص  ' }),
    { '2027-02|br_1': 'موسم', '2027-03|br_1': 'عرض خاص' }
  );

  // 4) worker.js /api/sync persists yoyNotes in core partition and deletes permanently on null tombstone
  const env = createEnv();
  const adminToken = await login(env, 'admin', 'AdminPass123!');
  await reqJson(env, '/api/sync', {
    method: 'POST',
    token: adminToken,
    body: {
      payload: {
        branches: [{ id: 'br_1', name: 'الرياض' }],
        staff: [],
        yoyNotes: { '2027-01|br_1': 'افتتاح فرع', '2027-02|br_1': 'عرض نهاية الشتاء' },
      },
    },
  });
  await reqJson(env, '/api/sync', {
    method: 'POST',
    token: adminToken,
    body: {
      payload: {
        branches: [{ id: 'br_1', name: 'الرياض' }],
        staff: [],
        yoyNotes: { '2027-01|br_1': null, '2027-02|br_1': 'عرض نهاية الشتاء' },
      },
    },
  });
  const pullNotes = await reqJson(env, '/api/sync', { method: 'GET', token: adminToken });
  assert.equal(Object.prototype.hasOwnProperty.call(pullNotes.data.data.yoyNotes, '2027-01|br_1'), false);
  assert.equal(pullNotes.data.data.yoyNotes['2027-02|br_1'], 'عرض نهاية الشتاء');

  // 5) Required Phase 2 data-testid hooks present in index.html
  for (const tid of [
    'yoy-open-report-btn',
    'yoy-analytics-panel',
    'yoy-analytics-toggle',
    'yoy-whatif-slider',
    'yoy-runrate-card',
    'yoy-momentum-card',
    'yoy-drivers-section',
    'yoy-exec-brief',
    'yoy-note-modal',
    'yoy-note-input',
    'yoy-note-save-btn',
    'yoy-note-clear-btn',
    'yoy-report-modal',
    'yoy-report-wa-preview',
    'yoy-report-copy-wa',
    'yoy-report-print-btn',
    'yoy-print-sheet',
  ]) {
    assert.ok(html.includes(tid), `Missing Phase 2 testid hook: ${tid}`);
  }
});


