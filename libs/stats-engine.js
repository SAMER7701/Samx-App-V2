// ================================================================
//  SAMX — Unified Deterministic Local Statistical Engine
//  File: libs/stats-engine.js
//  Version: 25.3.18
//  100% Offline-First, Zero External Dependencies, Pure Math
//  Reusable across Statistical Intelligence Center & Branch Report
// ================================================================

(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof root !== 'undefined' && root) {
    root.SAMXStatsEngine = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const ENGINE_VERSION = '25.3.18';

  // ================================================================
  //  Safe Numeric & Rounding Guards (Zero NaN / Zero Infinity)
  // ================================================================
  function safeNum(val, fallback) {
    const fb = typeof fallback === 'number' && Number.isFinite(fallback) ? fallback : 0;
    if (val === null || val === undefined || val === '') return fb;
    const n = Number(val);
    return Number.isFinite(n) ? n : fb;
  }

  function safeDiv(numerator, denominator, fallback) {
    const fb = typeof fallback === 'number' && Number.isFinite(fallback) ? fallback : 0;
    const num = safeNum(numerator, 0);
    const den = safeNum(denominator, 0);
    if (den === 0) return fb;
    const res = num / den;
    return Number.isFinite(res) ? res : fb;
  }

  function clamp(val, min, max) {
    const n = safeNum(val, min);
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  function roundInt(val) {
    return Math.round(safeNum(val, 0));
  }

  function round1(val) {
    return Math.round(safeNum(val, 0) * 10) / 10;
  }

  function round2(val) {
    return Math.round(safeNum(val, 0) * 100) / 100;
  }

  // ================================================================
  //  Date & Calendar Utilities (Pure UTC — DST-Safe)
  // ================================================================
  function normalizeDigits(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/[\u0660-\u0669]/g, function (d) { return '0123456789'['\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669'.indexOf(d)]; })
      .replace(/[\u06F0-\u06F9]/g, function (d) { return '0123456789'['\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9'.indexOf(d)]; });
  }

  function normalizeDate(val) {
    if (!val) return null;
    if (val instanceof Date && !isNaN(val.getTime())) {
      const y = val.getFullYear();
      const m = String(val.getMonth() + 1).padStart(2, '0');
      const d = String(val.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    const str = normalizeDigits(val).trim();
    if (!str) return null;
    const ymd = str.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})/);
    if (ymd) {
      const y = Number(ymd[1]);
      const m = Number(ymd[2]);
      const d = Number(ymd[3]);
      if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
    const dmy = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})/);
    if (dmy) {
      const a = Number(dmy[1]);
      const b = Number(dmy[2]);
      const y = Number(dmy[3].length === 2 ? ('20' + dmy[3]) : dmy[3]);
      let day = a;
      let month = b;
      if (b > 12 && a <= 12) {
        day = b;
        month = a;
      }
      if (y >= 2000 && y <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
    }
    return null;
  }

  function parseYMD(dateStr) {
    const norm = normalizeDate(dateStr);
    if (!norm) return null;
    const parts = norm.split('-');
    return {
      y: Number(parts[0]),
      m: Number(parts[1]),
      d: Number(parts[2]),
      str: norm,
    };
  }

  function toUtcMs(dateStr) {
    const p = parseYMD(dateStr);
    if (!p) return NaN;
    return Date.UTC(p.y, p.m - 1, p.d, 12, 0, 0);
  }

  function fromUtcMs(ms) {
    if (!Number.isFinite(ms)) return null;
    const dt = new Date(ms);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function shiftDate(dateStr, deltaDays) {
    const ms = toUtcMs(dateStr);
    if (!Number.isFinite(ms)) return null;
    return fromUtcMs(ms + safeNum(deltaDays, 0) * 86400000);
  }

  function getDayOfWeek(dateStr) {
    const ms = toUtcMs(dateStr);
    if (!Number.isFinite(ms)) return 0;
    return new Date(ms).getUTCDay(); // 0=Sun .. 6=Sat
  }

  function getDaysInMonth(year, month1to12) {
    const y = safeNum(year, 2026);
    const m = clamp(safeNum(month1to12, 1), 1, 12);
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }

  function getMonthKey(dateStr) {
    const p = parseYMD(dateStr);
    if (!p) return '';
    return `${p.y}-${String(p.m).padStart(2, '0')}`;
  }

  function enumerateDates(startDate, endDate) {
    const s = normalizeDate(startDate);
    const e = normalizeDate(endDate);
    if (!s && !e) return [];
    const sNorm = s || e;
    const eNorm = e || s;
    let startMs = toUtcMs(sNorm);
    let endMs = toUtcMs(eNorm);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return [];
    if (startMs > endMs) {
      const tmp = startMs;
      startMs = endMs;
      endMs = tmp;
    }
    const maxDays = 3660;
    const out = [];
    for (let ms = startMs, i = 0; ms <= endMs && i < maxDays; ms += 86400000, i++) {
      out.push(fromUtcMs(ms));
    }
    return out;
  }

  // ================================================================
  //  Daily Record Indexing & Lookup (Mirroring SAMX Key Semantics)
  // ================================================================
  function parseDailyKeyLocal(key) {
    if (!key || typeof key !== 'string') return null;
    const trimmed = key.trim();
    if (!trimmed) return null;
    let rawDate = '';
    let rawBranchId = '';
    let m;
    if ((m = trimmed.match(/^(\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})\|(.+)$/)) ||
        (m = trimmed.match(/^(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})\|(.+)$/))) {
      rawDate = m[1];
      rawBranchId = m[2];
    } else if ((m = trimmed.match(/^(.+)\|(\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})$/)) ||
               (m = trimmed.match(/^(.+)\|(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})$/))) {
      rawBranchId = m[1];
      rawDate = m[2];
    } else if ((m = trimmed.match(/^(\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})_(.+)$/)) ||
               (m = trimmed.match(/^(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})_(.+)$/))) {
      rawDate = m[1];
      rawBranchId = m[2];
    } else if ((m = trimmed.match(/^(.+)_(\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})$/)) ||
               (m = trimmed.match(/^(.+)_(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})$/))) {
      rawBranchId = m[1];
      rawDate = m[2];
    } else {
      return null;
    }
    const normDate = normalizeDate(rawDate);
    const branchId = String(rawBranchId || '').trim();
    if (!normDate || !branchId) return null;
    return { normDate, branchId, canonicalKey: `${normDate}|${branchId}` };
  }

  function calcRecordSales(rec) {
    if (!rec || typeof rec !== 'object') return 0;
    let staffSales = 0;
    if (rec.staffData && typeof rec.staffData === 'object') {
      const vals = Object.values(rec.staffData);
      for (let i = 0; i < vals.length; i++) {
        staffSales += safeNum(vals[i] && vals[i].sales, 0);
      }
    }
    let total = staffSales + safeNum(rec.manualExtra, 0);
    if (total === 0 && safeNum(rec.sales, 0) > 0) {
      total = safeNum(rec.sales, 0);
    }
    return Math.max(0, total);
  }

  function buildNormalizedDailyMap(daily) {
    const map = Object.create(null);
    if (!daily || typeof daily !== 'object') return map;
    const keys = Object.keys(daily);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const rec = daily[k];
      if (!rec || typeof rec !== 'object') continue;
      const parsed = parseDailyKeyLocal(k);
      if (!parsed) continue;
      const ck = parsed.canonicalKey;
      if (!map[ck]) {
        map[ck] = rec;
      } else {
        const existingSales = calcRecordSales(map[ck]);
        const nextSales = calcRecordSales(rec);
        const exTs = safeNum(map[ck].updatedAt, 0);
        const nxTs = safeNum(rec.updatedAt, 0);
        if (nxTs > exTs || (nxTs === exTs && nextSales > existingSales)) {
          map[ck] = rec;
        }
      }
    }
    return map;
  }

  function getMonthlyTargetValue(targetMap, monthKey, branchId) {
    if (!targetMap || typeof targetMap !== 'object' || !monthKey || !branchId) return 0;
    const direct = safeNum(targetMap[`${monthKey}|${branchId}`], 0);
    if (direct > 0) return direct;
    const alt = safeNum(targetMap[`${branchId}|${monthKey}`], 0);
    if (alt > 0) return alt;
    const keys = Object.keys(targetMap);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k.indexOf(monthKey) !== -1 && k.indexOf(branchId) !== -1) {
        const v = safeNum(targetMap[k], 0);
        if (v > 0) return v;
      }
    }
    return 0;
  }

  function isRecordActive(rec) {
    if (!rec || typeof rec !== 'object') return false;
    if (calcRecordSales(rec) > 0) return true;
    if (safeNum(rec.invoices, 0) > 0 || safeNum(rec.pieces, 0) > 0) return true;
    if (rec.isClosed === true) return true;
    return false;
  }

  // ================================================================
  //  Day-by-Day Target Resolver (Supports Multi-Month Ranges)
  // ================================================================
  function resolveDailyTargetsForDate(dateStr, branchIds, dailyMap, monthlyTargets, monthlyHeroesTargets, monthlyChampionsTargets) {
    const p = parseYMD(dateStr);
    if (!p) return { basic: 0, challenge: 0, champions: 0 };
    const monthKey = `${p.y}-${String(p.m).padStart(2, '0')}`;
    const daysInMonth = getDaysInMonth(p.y, p.m);

    let basic = 0;
    let challenge = 0;
    let champions = 0;

    for (let i = 0; i < branchIds.length; i++) {
      const bId = branchIds[i];
      const rec = dailyMap[`${dateStr}|${bId}`] || null;

      let dayBasic = safeNum(rec && rec.baseTarget, 0);
      if (dayBasic <= 0) {
        const mBase = getMonthlyTargetValue(monthlyTargets, monthKey, bId);
        if (mBase > 0) dayBasic = safeDiv(mBase, daysInMonth, 0);
      }

      let dayChallenge = safeNum(rec && rec.heroesTarget, 0);
      if (dayChallenge <= 0) {
        const mChallenge = getMonthlyTargetValue(monthlyHeroesTargets, monthKey, bId);
        if (mChallenge > 0) dayChallenge = safeDiv(mChallenge, daysInMonth, 0);
      }

      let dayChampions = safeNum(rec && rec.championsTarget, 0);
      if (dayChampions <= 0) {
        const mChamp = getMonthlyTargetValue(monthlyChampionsTargets, monthKey, bId);
        if (mChamp > 0) dayChampions = safeDiv(mChamp, daysInMonth, 0);
      }

      basic += dayBasic;
      challenge += dayChallenge;
      champions += dayChampions;
    }

    return { basic, challenge, champions };
  }

  function buildTargetTierSummary(actual, target) {
    const t = Math.max(0, safeNum(target, 0));
    const a = Math.max(0, safeNum(actual, 0));
    const diff = a - t;
    const achievementPct = t > 0 ? round1(safeDiv(a * 100, t, 0)) : 0;
    return {
      target: roundInt(t),
      actual: roundInt(a),
      diff: roundInt(diff),
      deficit: roundInt(Math.max(0, t - a)),
      surplus: roundInt(Math.max(0, a - t)),
      achievementPct,
      reached: t > 0 && a >= t,
    };
  }

  // ================================================================
  //  Period Aggregation Helper
  // ================================================================
  function aggregateDates(dates, branchIds, dailyMap, monthlyTargets, monthlyHeroesTargets, monthlyChampionsTargets) {
    let totalSales = 0;
    let totalInvoices = 0;
    let totalPieces = 0;
    let basicTargetSum = 0;
    let challengeTargetSum = 0;
    let championsTargetSum = 0;
    let recordedDays = 0;

    const dailySeries = [];

    for (let i = 0; i < dates.length; i++) {
      const dateStr = dates[i];
      const dow = getDayOfWeek(dateStr);
      const dayOfMonth = Number(dateStr.slice(8, 10)) || 1;
      let daySales = 0;
      let dayInvoices = 0;
      let dayPieces = 0;
      let dayRecorded = false;

      for (let j = 0; j < branchIds.length; j++) {
        const bId = branchIds[j];
        const rec = dailyMap[`${dateStr}|${bId}`] || null;
        if (rec) {
          daySales += calcRecordSales(rec);
          dayInvoices += Math.max(0, safeNum(rec.invoices, 0));
          dayPieces += Math.max(0, safeNum(rec.pieces, 0));
          if (isRecordActive(rec)) dayRecorded = true;
        }
      }

      const t = resolveDailyTargetsForDate(
        dateStr,
        branchIds,
        dailyMap,
        monthlyTargets,
        monthlyHeroesTargets,
        monthlyChampionsTargets
      );

      basicTargetSum += t.basic;
      challengeTargetSum += t.challenge;
      championsTargetSum += t.champions;
      totalSales += daySales;
      totalInvoices += dayInvoices;
      totalPieces += dayPieces;
      if (dayRecorded) recordedDays++;

      dailySeries.push({
        date: dateStr,
        dow,
        dayOfMonth,
        sales: roundInt(daySales),
        invoices: roundInt(dayInvoices),
        pieces: roundInt(dayPieces),
        basicTarget: roundInt(t.basic),
        challengeTarget: roundInt(t.challenge),
        championsTarget: roundInt(t.champions),
        recorded: dayRecorded,
      });
    }

    const totalDays = dates.length;
    const atv = safeDiv(totalSales, totalInvoices, 0);
    const upt = safeDiv(totalPieces, totalInvoices, 0);
    const aur = safeDiv(totalSales, totalPieces, 0);
    const avgDailySales = recordedDays > 0 ? safeDiv(totalSales, recordedDays, 0) : 0;

    return {
      totalDays,
      recordedDays,
      completenessPct: totalDays > 0 ? round1(safeDiv(recordedDays * 100, totalDays, 0)) : 0,
      sales: roundInt(totalSales),
      invoices: roundInt(totalInvoices),
      pieces: roundInt(totalPieces),
      atv: round2(atv),
      upt: round2(upt),
      aur: round2(aur),
      avgDailySales: roundInt(avgDailySales),
      targets: {
        basic: buildTargetTierSummary(totalSales, basicTargetSum),
        challenge: buildTargetTierSummary(totalSales, challengeTargetSum),
        champions: buildTargetTierSummary(totalSales, championsTargetSum),
      },
      dailySeries,
    };
  }

  // ================================================================
  //  2. Triple Sales Driver Decomposition (Invoices x UPT x AUR)
  // ================================================================
  function computeTripleDrivers(current, previous) {
    const s1 = safeNum(current.sales, 0);
    const s0 = safeNum(previous.sales, 0);
    const i1 = safeNum(current.invoices, 0);
    const i0 = safeNum(previous.invoices, 0);
    const p1 = safeNum(current.pieces, 0);
    const p0 = safeNum(previous.pieces, 0);

    const atv1 = safeDiv(s1, i1, 0);
    const atv0 = safeDiv(s0, i0, 0);
    const upt1 = safeDiv(p1, i1, 0);
    const upt0 = safeDiv(p0, i0, 0);
    const aur1 = safeDiv(s1, p1, 0);
    const aur0 = safeDiv(s0, p0, 0);

    const hasPrevious = s0 > 0;
    const salesDeltaSar = roundInt(s1 - s0);
    const salesGrowthPct = hasPrevious ? round1(safeDiv((s1 - s0) * 100, s0, 0)) : null;

    const invoicesDeltaPct = i0 > 0 ? round1(safeDiv((i1 - i0) * 100, i0, 0)) : null;
    const uptDeltaPct = upt0 > 0 ? round1(safeDiv((upt1 - upt0) * 100, upt0, 0)) : null;
    const aurDeltaPct = aur0 > 0 ? round1(safeDiv((aur1 - aur0) * 100, aur0, 0)) : null;
    const atvDeltaPct = atv0 > 0 ? round1(safeDiv((atv1 - atv0) * 100, atv0, 0)) : null;

    let impactInvoicesSar = 0;
    let impactUptSar = 0;
    let impactAurSar = 0;

    if (s1 > 0 && s0 > 0 && i1 > 0 && i0 > 0 && upt1 > 0 && upt0 > 0 && aur1 > 0 && aur0 > 0) {
      // Exact LMDI (Logarithmic Mean Divisia Index) multiplicative decomposition
      const logMean = Math.abs(s1 - s0) < 1e-9 ? s1 : safeDiv(s1 - s0, Math.log(safeDiv(s1, s0, 1)), s1);
      impactInvoicesSar = roundInt(logMean * Math.log(safeDiv(i1, i0, 1)));
      impactUptSar = roundInt(logMean * Math.log(safeDiv(upt1, upt0, 1)));
      impactAurSar = roundInt(salesDeltaSar - impactInvoicesSar - impactUptSar);
    } else if (hasPrevious && i1 > 0 && i0 > 0) {
      // Partial fallback when pieces are missing
      impactInvoicesSar = roundInt((i1 - i0) * atv0);
      impactAurSar = roundInt(salesDeltaSar - impactInvoicesSar);
      impactUptSar = 0;
    }

    let primaryDriver = 'none';
    let driverDirection = 'flat';
    let diagnosticKey = 'no_comparison';

    if (hasPrevious && (i1 > 0 || p1 > 0)) {
      const candidates = [
        { key: 'invoices', abs: Math.abs(impactInvoicesSar), val: impactInvoicesSar, pct: safeNum(invoicesDeltaPct, 0) },
        { key: 'upt', abs: Math.abs(impactUptSar), val: impactUptSar, pct: safeNum(uptDeltaPct, 0) },
        { key: 'aur', abs: Math.abs(impactAurSar), val: impactAurSar, pct: safeNum(aurDeltaPct, 0) },
      ].sort(function (a, b) { return b.abs - a.abs; });

      const top = candidates[0];
      const totalAbs = candidates[0].abs + candidates[1].abs + candidates[2].abs;

      if (Math.abs(salesGrowthPct || 0) < 1.5 && totalAbs < Math.max(100, s0 * 0.02)) {
        primaryDriver = 'balanced';
        driverDirection = 'flat';
        diagnosticKey = 'balanced';
      } else if (top && top.abs > 0) {
        primaryDriver = top.key;
        driverDirection = top.val > 0 ? 'up' : (top.val < 0 ? 'down' : 'flat');
        diagnosticKey = `${primaryDriver}_${driverDirection}`;
      } else {
        primaryDriver = 'balanced';
        driverDirection = salesDeltaSar > 0 ? 'up' : (salesDeltaSar < 0 ? 'down' : 'flat');
        diagnosticKey = 'balanced';
      }
    }

    return {
      hasPrevious,
      salesDeltaSar,
      salesGrowthPct,
      current: {
        sales: roundInt(s1),
        invoices: roundInt(i1),
        pieces: roundInt(p1),
        atv: round2(atv1),
        upt: round2(upt1),
        aur: round2(aur1),
      },
      previous: {
        sales: roundInt(s0),
        invoices: roundInt(i0),
        pieces: roundInt(p0),
        atv: round2(atv0),
        upt: round2(upt0),
        aur: round2(aur0),
      },
      deltas: {
        invoicesPct: invoicesDeltaPct,
        uptPct: uptDeltaPct,
        aurPct: aurDeltaPct,
        atvPct: atvDeltaPct,
        invoicesDiff: roundInt(i1 - i0),
        uptDiff: round2(upt1 - upt0),
        aurDiff: round2(aur1 - aur0),
        atvDiff: round2(atv1 - atv0),
      },
      decomposition: {
        invoicesSar: impactInvoicesSar,
        uptSar: impactUptSar,
        aurSar: impactAurSar,
      },
      primaryDriver,
      driverDirection,
      diagnosticKey,
    };
  }

  // ================================================================
  //  3. Day-of-Week Weighted Forecast (3 Scenarios)
  // ================================================================
  function collectBranchHistory(branchIds, dailyMap, upToDate) {
    const byDate = Object.create(null);
    const keys = Object.keys(dailyMap);
    for (let i = 0; i < keys.length; i++) {
      const parsed = parseDailyKeyLocal(keys[i]);
      if (!parsed) continue;
      if (branchIds.indexOf(parsed.branchId) === -1) continue;
      if (upToDate && parsed.normDate > upToDate) continue;
      const rec = dailyMap[keys[i]];
      const sales = calcRecordSales(rec);
      if (sales <= 0) continue;
      if (!byDate[parsed.normDate]) {
        byDate[parsed.normDate] = {
          date: parsed.normDate,
          dow: getDayOfWeek(parsed.normDate),
          sales: 0,
        };
      }
      byDate[parsed.normDate].sales += sales;
    }
    return Object.values(byDate).sort(function (a, b) {
      return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0);
    });
  }

  function computeForecast(params) {
    const {
      startDate,
      endDate,
      branchIds,
      dailyMap,
      monthlyTargets,
      monthlyHeroesTargets,
      monthlyChampionsTargets,
      currentAgg,
    } = params;

    const history = collectBranchHistory(branchIds, dailyMap, endDate);
    // Keep most recent 120 recorded days for fresh seasonal weights
    const recentHistory = history.length > 120 ? history.slice(history.length - 120) : history;
    const totalHistoryDays = recentHistory.length;

    const dowBuckets = [[], [], [], [], [], [], []];
    let sumSales = 0;
    for (let i = 0; i < recentHistory.length; i++) {
      const h = recentHistory[i];
      dowBuckets[h.dow].push(h.sales);
      sumSales += h.sales;
    }
    const overallMean = totalHistoryDays > 0 ? safeDiv(sumSales, totalHistoryDays, 0) : 0;
    const useWeighted = totalHistoryDays >= 7 && overallMean > 0;

    const rawWeights = [1, 1, 1, 1, 1, 1, 1];
    const dowStats = [];

    if (useWeighted) {
      for (let d = 0; d < 7; d++) {
        const arr = dowBuckets[d];
        if (arr.length > 0) {
          const avg = safeDiv(arr.reduce(function (a, b) { return a + b; }, 0), arr.length, overallMean);
          const rawRatio = safeDiv(avg, overallMean, 1);
          // Bayesian shrinkage toward 1.0 when samples for a specific DOW are small
          const shrinkWeight = safeDiv(arr.length, arr.length + 1, 0.5);
          rawWeights[d] = clamp(shrinkWeight * rawRatio + (1 - shrinkWeight) * 1.0, 0.45, 2.2);
        } else {
          rawWeights[d] = 1.0;
        }
      }
      // Normalize weights so average across 7 days === 1.00
      const avgW = safeDiv(rawWeights.reduce(function (a, b) { return a + b; }, 0), 7, 1);
      for (let d = 0; d < 7; d++) {
        rawWeights[d] = avgW > 0 ? round2(rawWeights[d] / avgW) : 1;
      }
    }

    let maxWeight = 0;
    for (let d = 0; d < 7; d++) {
      if (rawWeights[d] > maxWeight) maxWeight = rawWeights[d];
    }

    for (let d = 0; d < 7; d++) {
      const arr = dowBuckets[d];
      const avg = arr.length > 0 ? safeDiv(arr.reduce(function (a, b) { return a + b; }, 0), arr.length, 0) : 0;
      dowStats.push({
        dow: d,
        weight: round2(rawWeights[d]),
        avgSales: roundInt(avg),
        sampleCount: arr.length,
        isPeak: useWeighted && rawWeights[d] >= Math.max(1.12, maxWeight - 0.05),
      });
    }

    // Determine remaining forecast horizon
    const endP = parseYMD(endDate);
    const endMonthDays = endP ? getDaysInMonth(endP.y, endP.m) : 30;
    const endMonthKey = endP ? `${endP.y}-${String(endP.m).padStart(2, '0')}` : '';
    const monthStartStr = endMonthKey ? `${endMonthKey}-01` : startDate;
    const monthEndStr = endMonthKey ? `${endMonthKey}-${String(endMonthDays).padStart(2, '0')}` : endDate;

    let horizonType = 'month_end';
    let remainingDates = [];
    if (endDate && monthEndStr && endDate < monthEndStr) {
      const nextDay = shiftDate(endDate, 1);
      remainingDates = enumerateDates(nextDay, monthEndStr);
    } else {
      // Closed month or period ending on month-end: project forward next 7 days (or same span up to 30 days)
      horizonType = 'next_period';
      const forwardLen = clamp(currentAgg.totalDays || 7, 7, 30);
      const nextDay = shiftDate(endDate, 1);
      const nextEnd = shiftDate(endDate, forwardLen);
      remainingDates = nextDay && nextEnd ? enumerateDates(nextDay, nextEnd) : [];
    }

    // Elapsed actuals for the anchor horizon
    let elapsedActual = currentAgg.sales;
    let horizonBasicTarget = currentAgg.targets.basic.target;
    let horizonChallengeTarget = currentAgg.targets.challenge.target;
    let horizonChampionsTarget = currentAgg.targets.champions.target;

    if (horizonType === 'month_end' && monthStartStr && endDate) {
      const mtdDates = enumerateDates(monthStartStr, endDate);
      const mtdAgg = aggregateDates(
        mtdDates,
        branchIds,
        dailyMap,
        monthlyTargets,
        monthlyHeroesTargets,
        monthlyChampionsTargets
      );
      const fullMonthDates = enumerateDates(monthStartStr, monthEndStr);
      const fullMonthAgg = aggregateDates(
        fullMonthDates,
        branchIds,
        dailyMap,
        monthlyTargets,
        monthlyHeroesTargets,
        monthlyChampionsTargets
      );
      elapsedActual = mtdAgg.sales;
      horizonBasicTarget = fullMonthAgg.targets.basic.target;
      horizonChallengeTarget = fullMonthAgg.targets.challenge.target;
      horizonChampionsTarget = fullMonthAgg.targets.champions.target;
    } else if (horizonType === 'next_period' && remainingDates.length > 0) {
      const nextAgg = aggregateDates(
        remainingDates,
        branchIds,
        dailyMap,
        monthlyTargets,
        monthlyHeroesTargets,
        monthlyChampionsTargets
      );
      elapsedActual = 0;
      horizonBasicTarget = nextAgg.targets.basic.target > 0 ? nextAgg.targets.basic.target : currentAgg.targets.basic.target;
      horizonChallengeTarget = nextAgg.targets.challenge.target > 0 ? nextAgg.targets.challenge.target : currentAgg.targets.challenge.target;
      horizonChampionsTarget = nextAgg.targets.champions.target > 0 ? nextAgg.targets.champions.target : currentAgg.targets.champions.target;
    }

    // Compute weighted daily baseline from active recorded days in current period (fallback to recentHistory)
    const recordedPeriodDays = currentAgg.dailySeries.filter(function (d) { return d.recorded && d.sales > 0; });
    const ratePool = recordedPeriodDays.length > 0 ? recordedPeriodDays : recentHistory.slice(-14);

    let weightedSalesSum = 0;
    let weightSum = 0;
    for (let i = 0; i < ratePool.length; i++) {
      weightedSalesSum += safeNum(ratePool[i].sales, 0);
      weightSum += rawWeights[ratePool[i].dow] || 1;
    }
    const baseDailyUnit = weightSum > 0 ? safeDiv(weightedSalesSum, weightSum, 0) : 0;

    // Residual volatility (CV of sales / weight)
    let cv = 0.12;
    if (ratePool.length >= 3 && baseDailyUnit > 0) {
      const normalized = ratePool.map(function (d) {
        return safeDiv(d.sales, rawWeights[d.dow] || 1, baseDailyUnit);
      });
      const meanNorm = safeDiv(normalized.reduce(function (a, b) { return a + b; }, 0), normalized.length, baseDailyUnit);
      const variance = safeDiv(
        normalized.reduce(function (acc, v) { return acc + Math.pow(v - meanNorm, 2); }, 0),
        normalized.length,
        0
      );
      const stdDev = Math.sqrt(Math.max(0, variance));
      cv = clamp(safeDiv(stdDev, meanNorm, 0.12), 0.06, 0.25);
    }

    let remainingWeightSum = 0;
    for (let i = 0; i < remainingDates.length; i++) {
      remainingWeightSum += rawWeights[getDayOfWeek(remainingDates[i])] || 1;
    }

    const remainingRealistic = baseDailyUnit * remainingWeightSum;
    const spread = clamp(cv * 0.85, 0.08, 0.20);
    const remainingConservative = remainingRealistic * (1 - spread);
    const remainingOptimistic = remainingRealistic * (1 + spread);

    function makeScenario(key, projectedRemaining) {
      const total = Math.max(0, roundInt(elapsedActual + projectedRemaining));
      return {
        key,
        projectedSales: total,
        remainingProjected: Math.max(0, roundInt(projectedRemaining)),
        basicPct: horizonBasicTarget > 0 ? round1(safeDiv(total * 100, horizonBasicTarget, 0)) : 0,
        challengePct: horizonChallengeTarget > 0 ? round1(safeDiv(total * 100, horizonChallengeTarget, 0)) : 0,
        championsPct: horizonChampionsTarget > 0 ? round1(safeDiv(total * 100, horizonChampionsTarget, 0)) : 0,
        diffFromBasic: roundInt(total - horizonBasicTarget),
      };
    }

    const conservative = makeScenario('conservative', remainingConservative);
    const realistic = makeScenario('realistic', remainingRealistic);
    const optimistic = makeScenario('optimistic', remainingOptimistic);

    // Statistical confidence (25% .. 95%)
    let confidencePct = 25;
    if (ratePool.length > 0) {
      const sampleScore = clamp(safeDiv(totalHistoryDays, 21, 0), 0, 1) * 45;
      const periodScore = clamp(safeDiv(recordedPeriodDays.length, 7, 0), 0, 1) * 20;
      const stabilityScore = clamp(1 - safeDiv(cv, 0.35, 0.3), 0, 1) * 30;
      confidencePct = roundInt(clamp(20 + sampleScore + periodScore + stabilityScore, 25, 95));
    }
    const confidenceLevel = confidencePct >= 75 ? 'high' : (confidencePct >= 50 ? 'medium' : 'low');

    const remainingDays = remainingDates.length;
    const remainingBasicDeficit = Math.max(0, horizonBasicTarget - elapsedActual);
    const requiredDailyRate = remainingDays > 0 ? roundInt(safeDiv(remainingBasicDeficit, remainingDays, 0)) : 0;

    return {
      method: useWeighted ? 'dow_weighted' : 'linear_fallback',
      horizonType,
      monthKey: endMonthKey,
      historyDaysUsed: totalHistoryDays,
      remainingDays,
      elapsedActual: roundInt(elapsedActual),
      horizonTargets: {
        basic: roundInt(horizonBasicTarget),
        challenge: roundInt(horizonChallengeTarget),
        champions: roundInt(horizonChampionsTarget),
      },
      requiredDailyRate,
      currentDailyAvg: roundInt(baseDailyUnit),
      confidencePct,
      confidenceLevel,
      spreadPct: round1(spread * 100),
      dayWeights: dowStats,
      scenarios: {
        conservative,
        realistic,
        optimistic,
      },
    };
  }

  // ================================================================
  //  4. Momentum & Anomaly Detection (Slope, Early Slowdown, Z-Score)
  // ================================================================
  function computeMomentumAndAnomalies(currentAgg, branchIds, dailyMap, endDate) {
    const recorded = currentAgg.dailySeries.filter(function (d) { return d.recorded && d.sales > 0; });
    const n = recorded.length;

    let slopePct = 0;
    let trendDirection = 'stable';

    if (n >= 2) {
      // Compare late window vs early window + OLS slope stability
      const half = Math.max(1, Math.floor(n / 2));
      const earlySlice = recorded.slice(0, half);
      const lateSlice = recorded.slice(n - half);
      const earlyAvg = safeDiv(earlySlice.reduce(function (s, d) { return s + d.sales; }, 0), earlySlice.length, 0);
      const lateAvg = safeDiv(lateSlice.reduce(function (s, d) { return s + d.sales; }, 0), lateSlice.length, 0);
      if (earlyAvg > 0) {
        slopePct = round1(clamp(safeDiv((lateAvg - earlyAvg) * 100, earlyAvg, 0), -99.9, 999.9));
      }
      if (slopePct >= 4) trendDirection = 'up';
      else if (slopePct <= -4) trendDirection = 'down';
      else trendDirection = 'stable';
    }

    // Early slowdown warning: last 3 consecutive recorded days declining (strictly downward streak)
    let earlySlowdownWarning = false;
    let slowdownStreak = [];
    let slowdownDropPct = 0;

    if (n >= 3) {
      const last3 = recorded.slice(n - 3);
      const d0 = last3[0].sales;
      const d1 = last3[1].sales;
      const d2 = last3[2].sales;
      const isDeclining3 = d0 > d1 && d1 > d2;
      const isDecliningFromPrev = n >= 4 && recorded[n - 4].sales > d0 && d0 > d1 && d1 > d2;
      if (isDecliningFromPrev || (isDeclining3 && safeDiv((d0 - d2) * 100, d0, 0) >= 2)) {
        earlySlowdownWarning = true;
        slowdownStreak = last3.map(function (d) { return { date: d.date, sales: d.sales }; });
        slowdownDropPct = round1(safeDiv((d0 - d2) * 100, d0, 0));
      }
    }

    // Z-Score Anomaly Detection against same Day-of-Week historical mean & stdDev
    const fullHistory = collectBranchHistory(branchIds, dailyMap, endDate);
    const dowHistory = [[], [], [], [], [], [], []];
    for (let i = 0; i < fullHistory.length; i++) {
      dowHistory[fullHistory[i].dow].push(fullHistory[i]);
    }

    const anomalies = [];
    for (let i = 0; i < recorded.length; i++) {
      const day = recorded[i];
      // Prefer same-DOW baseline (excluding the day itself); fallback to full history pool if < 3 same-DOW points
      let peers = dowHistory[day.dow].filter(function (h) { return h.date !== day.date; });
      let baselineScope = 'dow';
      if (peers.length < 3) {
        peers = fullHistory.filter(function (h) { return h.date !== day.date; });
        baselineScope = 'overall';
      }
      if (peers.length < 3) continue;

      const values = peers.map(function (p) { return p.sales; });
      const mean = safeDiv(values.reduce(function (a, b) { return a + b; }, 0), values.length, 0);
      const variance = safeDiv(
        values.reduce(function (acc, v) { return acc + Math.pow(v - mean, 2); }, 0),
        values.length,
        0
      );
      const stdDev = Math.sqrt(Math.max(0, variance));
      if (stdDev <= 1e-6) continue;

      const z = safeDiv(day.sales - mean, stdDev, 0);
      if (Math.abs(z) >= 2.0) {
        anomalies.push({
          date: day.date,
          dow: day.dow,
          sales: day.sales,
          expectedSales: roundInt(mean),
          zScore: round2(z),
          type: z >= 2.0 ? 'spike' : 'drop',
          baselineScope,
        });
      }
    }

    // Sort anomalies by largest absolute Z-Score first
    anomalies.sort(function (a, b) { return Math.abs(b.zScore) - Math.abs(a.zScore); });

    return {
      recordedCount: n,
      trendDirection,
      slopePct,
      earlySlowdownWarning,
      slowdownDropPct,
      slowdownStreak,
      anomalies,
      spikeCount: anomalies.filter(function (a) { return a.type === 'spike'; }).length,
      dropCount: anomalies.filter(function (a) { return a.type === 'drop'; }).length,
    };
  }

  // ================================================================
  //  5. Local Market Rhythm (Weekend Thu-Sat vs Sun-Wed & Salary 25-3 vs 4-24)
  // ================================================================
  function computeMarketRhythm(currentAgg) {
    const recorded = currentAgg.dailySeries.filter(function (d) { return d.recorded && d.sales > 0; });
    const totalSales = recorded.reduce(function (s, d) { return s + d.sales; }, 0);

    function summarizeBucket(items) {
      const sales = items.reduce(function (s, d) { return s + d.sales; }, 0);
      const days = items.length;
      return {
        days,
        totalSales: roundInt(sales),
        avgDailySales: days > 0 ? roundInt(safeDiv(sales, days, 0)) : 0,
        sharePct: totalSales > 0 ? round1(safeDiv(sales * 100, totalSales, 0)) : 0,
      };
    }

    // Weekend: Thu (4), Fri (5), Sat (6) vs Weekdays: Sun (0), Mon (1), Tue (2), Wed (3)
    const weekendItems = recorded.filter(function (d) { return d.dow === 4 || d.dow === 5 || d.dow === 6; });
    const weekdayItems = recorded.filter(function (d) { return d.dow === 0 || d.dow === 1 || d.dow === 2 || d.dow === 3; });

    const weekend = summarizeBucket(weekendItems);
    const weekdays = summarizeBucket(weekdayItems);
    const weekendLiftPct = weekdays.avgDailySales > 0
      ? round1(safeDiv((weekend.avgDailySales - weekdays.avgDailySales) * 100, weekdays.avgDailySales, 0))
      : null;

    // Salary Window: Days 25..31 and 1..3 vs Mid-Month: Days 4..24
    const salaryItems = recorded.filter(function (d) { return d.dayOfMonth >= 25 || d.dayOfMonth <= 3; });
    const midMonthItems = recorded.filter(function (d) { return d.dayOfMonth >= 4 && d.dayOfMonth <= 24; });

    const salaryWindow = summarizeBucket(salaryItems);
    const midMonth = summarizeBucket(midMonthItems);
    const salaryLiftPct = midMonth.avgDailySales > 0
      ? round1(safeDiv((salaryWindow.avgDailySales - midMonth.avgDailySales) * 100, midMonth.avgDailySales, 0))
      : null;

    return {
      hasData: recorded.length > 0,
      weekend,
      weekdays,
      weekendLiftPct,
      salaryWindow,
      midMonth,
      salaryLiftPct,
    };
  }

  // ================================================================
  //  6. Fair Staff Intelligence & Concentration Risk
  // ================================================================
  function computeStaffStatsForDates(dates, staffList, dailyMap, attendance) {
    const att = attendance && typeof attendance === 'object' ? attendance : {};
    const byBranch = Object.create(null);
    for (let i = 0; i < staffList.length; i++) {
      const s = staffList[i];
      if (!byBranch[s.branchId]) byBranch[s.branchId] = [];
      byBranch[s.branchId].push(s);
    }

    const accum = Object.create(null);
    for (let i = 0; i < staffList.length; i++) {
      const s = staffList[i];
      accum[s.id] = {
        staff: s,
        workingDays: 0,
        sales: 0,
        target: 0,
        dailySales: [],
        dailyTargetHits: 0,
        dailyTargetDays: 0,
        // v25.4.15: Weighted per-staff KPI accumulators (active positive sales days with ATV/UPT only)
        validQualitySales: 0,
        validUptInvoices: 0,
        periodInvoices: 0,
        periodPieces: 0,
        qualityDays: 0,
        dailyUptSeries: [],
      };
    }

    for (let dIdx = 0; dIdx < dates.length; dIdx++) {
      const dateStr = dates[dIdx];
      const bIds = Object.keys(byBranch);
      for (let bIdx = 0; bIdx < bIds.length; bIdx++) {
        const bId = bIds[bIdx];
        const rec = dailyMap[`${dateStr}|${bId}`] || null;
        if (!rec || !isRecordActive(rec)) continue;

        const bStaff = byBranch[bId];
        const sdMap = rec.staffData && typeof rec.staffData === 'object' ? rec.staffData : {};

        // Determine present staff on this active day (off-day returns stay excluded from working days & quality)
        const presentList = [];
        for (let i = 0; i < bStaff.length; i++) {
          const s = bStaff[i];
          const sRec = sdMap[s.id] || {};
          const rawSales = safeNum(sRec.sales, 0);
          const sSales = Math.max(0, rawSales);
          const isExplicitlyAbsent = att[`${dateStr}|${s.id}`] === false || Boolean(sRec.offDayReturn) || rawSales < 0;
          const present = !isExplicitlyAbsent || sSales > 0;
          if (present) presentList.push(s);
        }

        const anyExplicitTarget = presentList.some(function (ps) {
          return safeNum(sdMap[ps.id] && sdMap[ps.id].target, 0) > 0;
        });
        const baseDayTarget = Math.max(0, safeNum(rec.baseTarget, 0));

        for (let i = 0; i < presentList.length; i++) {
          const s = presentList[i];
          const sRec = sdMap[s.id] || {};
          const rawSales = safeNum(sRec.sales, 0);
          const sSales = Math.max(0, rawSales);
          let sTarget = Math.max(0, safeNum(sRec.target, 0));
          if (!anyExplicitTarget && sTarget === 0 && baseDayTarget > 0 && presentList.length > 0) {
            sTarget = safeDiv(baseDayTarget, presentList.length, 0);
          }

          const a = accum[s.id];
          a.workingDays++;
          a.sales += sSales;
          a.target += sTarget;
          a.dailySales.push(sSales);
          if (sTarget > 0) {
            a.dailyTargetDays++;
            if (sSales >= sTarget) a.dailyTargetHits++;
          }

          // v25.4.15: Weighted ATV/UPT accumulation (strictly active positive sales days, never off-day returns)
          if (rawSales > 0 && !sRec.offDayReturn) {
            const sAtv = safeNum(sRec.atv, 0);
            const sUpt = safeNum(sRec.upt, 0);
            if (sAtv > 0) {
              const dInv = Math.max(0, Math.round(rawSales / sAtv));
              if (dInv > 0) {
                a.validQualitySales += rawSales;
                a.periodInvoices += dInv;
                a.qualityDays++;
                if (sUpt > 0) {
                  const dPcs = Math.max(0, Math.round(dInv * sUpt));
                  a.validUptInvoices += dInv;
                  a.periodPieces += dPcs;
                  a.dailyUptSeries.push({ date: dateStr, upt: round2(sUpt) });
                }
              }
            }
          }
        }
      }
    }

    return accum;
  }

  function classifySellerQuality(atv, upt, avgAtv, avgUpt) {
    const a = Number(atv);
    const u = Number(upt);
    const ma = Number(avgAtv);
    const mu = Number(avgUpt);
    if (!Number.isFinite(a) || a <= 0 || !Number.isFinite(u) || u <= 0) return null;
    if (!Number.isFinite(ma) || ma <= 0 || !Number.isFinite(mu) || mu <= 0) return null;
    const highAtv = a >= ma;
    const highUpt = u >= mu;
    if (highAtv && highUpt) return 'star';
    if (highAtv && !highUpt) return 'crossSell';
    if (!highAtv && highUpt) return 'upsell';
    return 'coach';
  }

  function computeConsistencyScore(acc) {
    if (!acc || acc.workingDays <= 0) return 0;
    const vals = acc.dailySales;
    const mean = safeDiv(vals.reduce(function (a, b) { return a + b; }, 0), vals.length, 0);

    // Part A: Daily stability (50%)
    let stabilityPart = 0;
    if (vals.length === 1) {
      stabilityPart = mean > 0 ? 40 : 0;
    } else if (mean > 0) {
      const variance = safeDiv(
        vals.reduce(function (sum, v) { return sum + Math.pow(v - mean, 2); }, 0),
        vals.length,
        0
      );
      const cv = safeDiv(Math.sqrt(Math.max(0, variance)), mean, 1);
      stabilityPart = clamp(1 - cv, 0, 1) * 50;
    }

    // Part B: Target hit consistency on working days (50%)
    let hitPart = 0;
    if (acc.dailyTargetDays > 0) {
      const hitRate = safeDiv(acc.dailyTargetHits, acc.dailyTargetDays, 0);
      const overallAch = clamp(safeDiv(acc.sales, acc.target, 0), 0, 1.15) / 1.15;
      hitPart = (hitRate * 0.65 + overallAch * 0.35) * 50;
    } else if (mean > 0) {
      hitPart = 35;
    }

    return roundInt(clamp(stabilityPart + hitPart, 0, 100));
  }

  function computeStaffIntelligence(params) {
    const { dates, prevDates, branchIds, staff, dailyMap, attendance } = params;
    const relevantStaff = (Array.isArray(staff) ? staff : []).filter(function (s) {
      return s && branchIds.indexOf(s.branchId) !== -1;
    });

    const curAccum = computeStaffStatsForDates(dates, relevantStaff, dailyMap, attendance);
    const prevAccum = computeStaffStatsForDates(prevDates, relevantStaff, dailyMap, attendance);

    let totalStaffSales = 0;
    const items = [];

    for (let i = 0; i < relevantStaff.length; i++) {
      const s = relevantStaff[i];
      const cur = curAccum[s.id];
      const prev = prevAccum[s.id];
      totalStaffSales += cur.sales;
    }

    for (let i = 0; i < relevantStaff.length; i++) {
      const s = relevantStaff[i];
      const cur = curAccum[s.id];
      const prev = prevAccum[s.id];

      const salesPerWorkingDay = cur.workingDays > 0 ? roundInt(safeDiv(cur.sales, cur.workingDays, 0)) : 0;
      const prevSalesPerDay = prev.workingDays > 0 ? safeDiv(prev.sales, prev.workingDays, 0) : 0;

      let personalGrowthPct = null;
      if (prev.workingDays > 0 && prevSalesPerDay > 0 && cur.workingDays > 0) {
        personalGrowthPct = round1(safeDiv((salesPerWorkingDay - prevSalesPerDay) * 100, prevSalesPerDay, 0));
      } else if (prev.sales > 0 && cur.sales > 0) {
        personalGrowthPct = round1(safeDiv((cur.sales - prev.sales) * 100, prev.sales, 0));
      }

      const achievementPct = cur.target > 0 ? round1(safeDiv(cur.sales * 100, cur.target, 0)) : (cur.sales > 0 ? 100 : 0);
      const consistencyScore = computeConsistencyScore(cur);
      const sharePct = totalStaffSales > 0 ? round1(safeDiv(cur.sales * 100, totalStaffSales, 0)) : 0;

      let status = 'inactive';
      if (cur.workingDays === 0 && cur.sales === 0) status = 'inactive';
      else if (achievementPct >= 115) status = 'champions';
      else if (achievementPct >= 100) status = 'achieved';
      else if (achievementPct >= 80) status = 'on_track';
      else status = 'below';

      const hasAtvData = cur.periodInvoices > 0;
      const hasUptData = cur.validUptInvoices > 0 && cur.periodPieces > 0;
      const weightedATV = hasAtvData ? roundInt(safeDiv(cur.validQualitySales, cur.periodInvoices, 0)) : null;
      const weightedUPT = hasUptData ? round2(safeDiv(cur.periodPieces, cur.validUptInvoices, 0)) : null;

      items.push({
        id: s.id,
        name: s.name || '',
        code: s.code || '',
        jobTitle: s.jobTitle || '',
        branchId: s.branchId,
        workingDays: cur.workingDays,
        target: roundInt(cur.target),
        sales: roundInt(cur.sales),
        diff: roundInt(cur.sales - cur.target),
        achievementPct,
        salesPerWorkingDay,
        consistencyScore,
        personalGrowthPct,
        sharePct,
        status,
        periodInvoices: cur.periodInvoices,
        periodPieces: cur.periodPieces,
        validQualitySales: roundInt(cur.validQualitySales),
        validUptInvoices: cur.validUptInvoices,
        qualityDays: cur.qualityDays,
        hasQualityData: hasAtvData || hasUptData,
        weightedATV,
        weightedUPT,
        dailyUptSeries: cur.dailyUptSeries,
        isTopQuality: false,
        qualityQuadrant: null,
      });
    }

    items.sort(function (a, b) {
      return b.sales - a.sales || b.achievementPct - a.achievementPct;
    });

    // v25.4.15: Weighted branch quality averages + balanced top-quality seller + coaching quadrant
    let totalQualitySales = 0;
    let totalQualityInvoices = 0;
    let totalUptPieces = 0;
    let totalUptInvoices = 0;
    const bothQualityMembers = [];
    let maxAtv = 0;
    let maxUpt = 0;

    for (let i = 0; i < items.length; i++) {
      const m = items[i];
      if (m.periodInvoices > 0) {
        totalQualitySales += m.validQualitySales;
        totalQualityInvoices += m.periodInvoices;
      }
      if (m.validUptInvoices > 0 && m.periodPieces > 0) {
        totalUptPieces += m.periodPieces;
        totalUptInvoices += m.validUptInvoices;
      }
      if (m.weightedATV !== null && m.weightedATV > 0 && m.weightedUPT !== null && m.weightedUPT > 0) {
        bothQualityMembers.push(m);
        if (m.weightedATV > maxAtv) maxAtv = m.weightedATV;
        if (m.weightedUPT > maxUpt) maxUpt = m.weightedUPT;
      }
    }

    const hasQualityData = items.some(function (m) { return m.hasQualityData; });
    const avgQualityATV = totalQualityInvoices > 0 ? roundInt(safeDiv(totalQualitySales, totalQualityInvoices, 0)) : null;
    const avgQualityUPT = totalUptInvoices > 0 ? round2(safeDiv(totalUptPieces, totalUptInvoices, 0)) : null;

    let topQualityMember = null;
    let bestScore = -1;
    for (let i = 0; i < bothQualityMembers.length; i++) {
      const m = bothQualityMembers[i];
      const atvNorm = maxAtv > 0 ? m.weightedATV / maxAtv : 0;
      const uptNorm = maxUpt > 0 ? m.weightedUPT / maxUpt : 0;
      const score = (atvNorm * 0.5) + (uptNorm * 0.5);
      const isBetter = score > bestScore + 1e-9
        || (Math.abs(score - bestScore) <= 1e-9 && topQualityMember && (
          m.weightedUPT > topQualityMember.weightedUPT
          || (m.weightedUPT === topQualityMember.weightedUPT && m.weightedATV > topQualityMember.weightedATV)
          || (m.weightedUPT === topQualityMember.weightedUPT && m.weightedATV === topQualityMember.weightedATV && m.sales > topQualityMember.sales)
        ));
      if (!topQualityMember || isBetter) {
        topQualityMember = m;
        bestScore = score;
      }
    }

    for (let i = 0; i < items.length; i++) {
      const m = items[i];
      if (topQualityMember && m.id === topQualityMember.id) {
        m.isTopQuality = true;
      }
      if (m.weightedATV !== null && m.weightedUPT !== null && avgQualityATV !== null && avgQualityUPT !== null) {
        m.qualityQuadrant = classifySellerQuality(m.weightedATV, m.weightedUPT, avgQualityATV, avgQualityUPT);
      }
    }

    const topSeller = items.length > 0 ? items[0] : null;
    const concentrationTop1Pct = topSeller && totalStaffSales > 0
      ? round1(safeDiv(topSeller.sales * 100, totalStaffSales, 0))
      : 0;
    const concentrationRisk = items.length > 1 && totalStaffSales > 0 && concentrationTop1Pct > 50;

    const activeItems = items.filter(function (m) { return m.workingDays > 0 || m.sales > 0; });
    const avgConsistency = activeItems.length > 0
      ? roundInt(safeDiv(activeItems.reduce(function (s, m) { return s + m.consistencyScore; }, 0), activeItems.length, 0))
      : 0;

    return {
      totalStaff: items.length,
      activeStaff: activeItems.length,
      totalStaffSales: roundInt(totalStaffSales),
      concentrationTop1Pct,
      concentrationRisk,
      topSellerId: topSeller ? topSeller.id : null,
      topSellerName: topSeller ? topSeller.name : '',
      avgConsistency,
      hasQualityData,
      avgQualityATV,
      avgQualityUPT,
      topQualityId: topQualityMember ? topQualityMember.id : null,
      topQualityName: topQualityMember ? topQualityMember.name : '',
      topQualityATV: topQualityMember ? topQualityMember.weightedATV : null,
      topQualityUPT: topQualityMember ? topQualityMember.weightedUPT : null,
      members: items,
    };
  }

  // ================================================================
  //  7. Network Benchmark (RBAC-Respecting Peer Comparison)
  // ================================================================
  function computeNetworkBenchmark(params) {
    const { dates, selectedBranchId, branches, dailyMap, currentAgg } = params;
    const allowed = Array.isArray(branches) ? branches : [];

    if (!selectedBranchId || allowed.length <= 1) {
      return {
        available: false,
        peerBranchCount: 0,
        branch: { atv: currentAgg.atv, upt: currentAgg.upt, aur: currentAgg.aur },
        network: { atv: 0, upt: 0, aur: 0 },
        gaps: { atvPct: 0, uptPct: 0, aurPct: 0 },
        opportunitySar: 0,
        opportunityUptSar: 0,
        opportunityAurSar: 0,
      };
    }

    let peerSales = 0;
    let peerInvoices = 0;
    let peerPieces = 0;
    let activePeerCount = 0;

    for (let i = 0; i < allowed.length; i++) {
      const b = allowed[i];
      if (!b || b.id === selectedBranchId) continue;
      let bSales = 0;
      let bInv = 0;
      let bPcs = 0;
      for (let d = 0; d < dates.length; d++) {
        const rec = dailyMap[`${dates[d]}|${b.id}`];
        if (!rec) continue;
        bSales += calcRecordSales(rec);
        bInv += Math.max(0, safeNum(rec.invoices, 0));
        bPcs += Math.max(0, safeNum(rec.pieces, 0));
      }
      if (bSales > 0) {
        activePeerCount++;
        peerSales += bSales;
        peerInvoices += bInv;
        peerPieces += bPcs;
      }
    }

    if (activePeerCount === 0 || (peerInvoices === 0 && peerPieces === 0)) {
      return {
        available: false,
        peerBranchCount: activePeerCount,
        branch: { atv: currentAgg.atv, upt: currentAgg.upt, aur: currentAgg.aur },
        network: { atv: 0, upt: 0, aur: 0 },
        gaps: { atvPct: 0, uptPct: 0, aurPct: 0 },
        opportunitySar: 0,
        opportunityUptSar: 0,
        opportunityAurSar: 0,
      };
    }

    const netAtv = safeDiv(peerSales, peerInvoices, 0);
    const netUpt = safeDiv(peerPieces, peerInvoices, 0);
    const netAur = safeDiv(peerSales, peerPieces, 0);

    const brAtv = currentAgg.atv;
    const brUpt = currentAgg.upt;
    const brAur = currentAgg.aur;

    const atvGapPct = netAtv > 0 ? round1(safeDiv((brAtv - netAtv) * 100, netAtv, 0)) : 0;
    const uptGapPct = netUpt > 0 ? round1(safeDiv((brUpt - netUpt) * 100, netUpt, 0)) : 0;
    const aurGapPct = netAur > 0 ? round1(safeDiv((brAur - netAur) * 100, netAur, 0)) : 0;

    const oppAtv = brAtv < netAtv && currentAgg.invoices > 0 ? (netAtv - brAtv) * currentAgg.invoices : 0;
    const oppUpt = brUpt < netUpt && currentAgg.invoices > 0 && brAur > 0 ? (netUpt - brUpt) * brAur * currentAgg.invoices : 0;
    const oppAur = brAur < netAur && currentAgg.pieces > 0 ? (netAur - brAur) * currentAgg.pieces : 0;

    const opportunitySar = roundInt(Math.max(0, oppAtv));

    return {
      available: true,
      peerBranchCount: activePeerCount,
      branch: {
        atv: round2(brAtv),
        upt: round2(brUpt),
        aur: round2(brAur),
      },
      network: {
        atv: round2(netAtv),
        upt: round2(netUpt),
        aur: round2(netAur),
      },
      gaps: {
        atvPct: atvGapPct,
        uptPct: uptGapPct,
        aurPct: aurGapPct,
      },
      opportunitySar,
      opportunityUptSar: roundInt(Math.max(0, oppUpt)),
      opportunityAurSar: roundInt(Math.max(0, oppAur)),
    };
  }

  // ================================================================
  //  8. Unified Branch Health Score (0-100: 40 Pace / 25 Quality / 20 Team / 15 Momentum)
  // ================================================================
  function computeHealthScore(params) {
    const { currentAgg, drivers, staffIntel, momentum, networkBenchmark } = params;

    if (currentAgg.recordedDays === 0 || currentAgg.sales <= 0) {
      return {
        score: 0,
        grade: 'critical',
        hasData: false,
        breakdown: {
          pace: { score: 0, max: 40 },
          quality: { score: 0, max: 25 },
          team: { score: 0, max: 20 },
          momentum: { score: 0, max: 15 },
        },
      };
    }

    // 1. Pace (40 pts)
    let paceScore = 20;
    const basicTarget = currentAgg.targets.basic.target;
    const basicPct = currentAgg.targets.basic.achievementPct;
    if (basicTarget > 0) {
      const basePortion = clamp(safeDiv(basicPct, 100, 0), 0, 1) * 35;
      const bonusPortion = basicPct > 100 ? clamp(safeDiv(basicPct - 100, 20, 0), 0, 1) * 5 : 0;
      paceScore = clamp(basePortion + bonusPortion, 0, 40);
    } else if (currentAgg.sales > 0) {
      paceScore = 26;
    }

    // 2. Sales Quality: ATV / UPT / AUR (25 pts)
    let qualityScore = 0;
    if (currentAgg.invoices > 0 && currentAgg.pieces > 0) {
      // UPT depth (up to 13 pts — 1.8+ earns full)
      const uptPts = clamp(safeDiv(currentAgg.upt, 1.8, 0), 0, 1) * 13;
      // Quality momentum vs previous period or network benchmark (up to 12 pts)
      let relPts = 8;
      if (drivers.hasPrevious && drivers.deltas.atvPct !== null) {
        if (drivers.deltas.atvPct >= 3) relPts = 12;
        else if (drivers.deltas.atvPct >= -2) relPts = 9.5;
        else if (drivers.deltas.atvPct >= -8) relPts = 6.5;
        else relPts = 4;
      } else if (networkBenchmark && networkBenchmark.available) {
        if (networkBenchmark.gaps.atvPct >= 0) relPts = 12;
        else if (networkBenchmark.gaps.atvPct >= -10) relPts = 8.5;
        else relPts = 5;
      }
      qualityScore = clamp(uptPts + relPts, 0, 25);
    } else {
      // Partial credit when invoices/pieces not entered yet
      qualityScore = 10;
    }

    // 3. Team Balance & Consistency (20 pts)
    let teamScore = 10;
    if (staffIntel.activeStaff > 0) {
      const consistencyPts = clamp(safeDiv(staffIntel.avgConsistency, 100, 0), 0, 1) * 11;
      let balancePts = 9;
      if (staffIntel.totalStaff > 1) {
        if (staffIntel.concentrationTop1Pct > 65) balancePts = 2;
        else if (staffIntel.concentrationTop1Pct > 50) balancePts = 4.5;
        else if (staffIntel.concentrationTop1Pct > 42) balancePts = 7;
        else balancePts = 9;
      }
      teamScore = clamp(consistencyPts + balancePts, 0, 20);
    }

    // 4. Momentum & Stability (15 pts)
    let momentumScore = 9;
    if (momentum.trendDirection === 'up') momentumScore = 14;
    else if (momentum.trendDirection === 'stable') momentumScore = 10.5;
    else momentumScore = 6;

    if (momentum.earlySlowdownWarning) momentumScore -= 4.5;
    if (momentum.dropCount > 0) momentumScore -= Math.min(3, momentum.dropCount * 1.5);
    if (momentum.spikeCount > 0 && !momentum.earlySlowdownWarning) momentumScore += 1;
    momentumScore = clamp(momentumScore, 0, 15);

    const pace = round1(paceScore);
    const quality = round1(qualityScore);
    const team = round1(teamScore);
    const mom = round1(momentumScore);
    const total = roundInt(clamp(pace + quality + team + mom, 0, 100));

    let grade = 'critical';
    if (total >= 85) grade = 'excellent';
    else if (total >= 70) grade = 'good';
    else if (total >= 50) grade = 'watch';

    return {
      score: total,
      grade,
      hasData: true,
      breakdown: {
        pace: { score: pace, max: 40 },
        quality: { score: quality, max: 25 },
        team: { score: team, max: 20 },
        momentum: { score: mom, max: 15 },
      },
    };
  }

  // ================================================================
  //  9. Actionable Quantitative Recommendations (3 to 6 Structured Levers)
  // ================================================================
  function buildRecommendations(params) {
    const { currentAgg, drivers, forecast, momentum, rhythm, staffIntel, networkBenchmark } = params;
    const recs = [];

    if (currentAgg.recordedDays === 0) {
      recs.push({
        id: 'empty_period',
        priority: 'medium',
        category: 'data',
        icon: '📝',
        titleKey: 'sic.rec.noData.title',
        descKey: 'sic.rec.noData.desc',
        params: { totalDays: currentAgg.totalDays },
      });
      return recs;
    }

    const atv = currentAgg.atv;
    const upt = currentAgg.upt;
    const aur = currentAgg.aur;
    const invoices = currentAgg.invoices;
    const pieces = currentAgg.pieces;

    // 1. Target Gap Closure Lever (Basic / Challenge / Champions)
    const basic = currentAgg.targets.basic;
    const challenge = currentAgg.targets.challenge;
    const champions = currentAgg.targets.champions;

    if (basic.target > 0 && basic.deficit > 0) {
      if (atv > 0 && invoices > 0 && aur > 0) {
        const extraInvoices = Math.max(1, Math.ceil(safeDiv(basic.deficit, atv, 1)));
        const uptBoost = round2(safeDiv(basic.deficit, invoices * aur, 0));
        recs.push({
          id: 'close_basic_gap',
          priority: 'critical',
          category: 'target',
          icon: '🎯',
          titleKey: 'sic.rec.closeBasic.title',
          descKey: 'sic.rec.closeBasic.desc',
          params: {
            deficit: basic.deficit,
            extraInvoices,
            uptBoost: uptBoost > 0 ? uptBoost.toFixed(2) : '0.10',
          },
        });
      } else {
        recs.push({
          id: 'close_basic_gap_simple',
          priority: 'critical',
          category: 'target',
          icon: '🎯',
          titleKey: 'sic.rec.closeBasicSimple.title',
          descKey: 'sic.rec.closeBasicSimple.desc',
          params: {
            deficit: basic.deficit,
            pct: basic.achievementPct,
          },
        });
      }
    } else if (challenge.target > 0 && challenge.deficit > 0) {
      const extraInvoices = atv > 0 ? Math.max(1, Math.ceil(safeDiv(challenge.deficit, atv, 1))) : 0;
      const uptBoost = (invoices > 0 && aur > 0) ? round2(safeDiv(challenge.deficit, invoices * aur, 0)) : 0;
      recs.push({
        id: 'push_challenge',
        priority: 'high',
        category: 'target',
        icon: '🔥',
        titleKey: 'sic.rec.pushChallenge.title',
        descKey: 'sic.rec.pushChallenge.desc',
        params: {
          deficit: challenge.deficit,
          extraInvoices,
          uptBoost: uptBoost > 0 ? uptBoost.toFixed(2) : '0.15',
        },
      });
    } else if (champions.target > 0 && champions.deficit > 0) {
      const extraInvoices = atv > 0 ? Math.max(1, Math.ceil(safeDiv(champions.deficit, atv, 1))) : 0;
      recs.push({
        id: 'push_champions',
        priority: 'medium',
        category: 'target',
        icon: '🏆',
        titleKey: 'sic.rec.pushChampions.title',
        descKey: 'sic.rec.pushChampions.desc',
        params: {
          deficit: champions.deficit,
          extraInvoices,
        },
      });
    } else if (champions.target > 0 && champions.reached) {
      recs.push({
        id: 'champions_exceeded',
        priority: 'positive',
        category: 'target',
        icon: '👑',
        titleKey: 'sic.rec.championsReached.title',
        descKey: 'sic.rec.championsReached.desc',
        params: {
          surplus: champions.surplus,
          pct: champions.achievementPct,
        },
      });
    }

    // 2. Early Slowdown Warning
    if (momentum.earlySlowdownWarning) {
      recs.push({
        id: 'early_slowdown',
        priority: 'critical',
        category: 'momentum',
        icon: '📉',
        titleKey: 'sic.rec.earlySlowdown.title',
        descKey: 'sic.rec.earlySlowdown.desc',
        params: {
          dropPct: momentum.slowdownDropPct,
        },
      });
    }

    // 3. Staff Concentration Risk (> 50%)
    if (staffIntel.concentrationRisk) {
      recs.push({
        id: 'concentration_risk',
        priority: 'high',
        category: 'team',
        icon: '⚖️',
        titleKey: 'sic.rec.concentration.title',
        descKey: 'sic.rec.concentration.desc',
        params: {
          name: staffIntel.topSellerName,
          sharePct: staffIntel.concentrationTop1Pct,
        },
      });
    }

    // 4. Basket Depth (UPT) Quantitative Lever
    if (invoices > 0 && pieces > 0 && upt < 1.75) {
      const liftStep = 0.2;
      const estimatedGain = roundInt(liftStep * aur * invoices);
      recs.push({
        id: 'lift_upt',
        priority: upt < 1.35 ? 'high' : 'medium',
        category: 'quality',
        icon: '🛍️',
        titleKey: 'sic.rec.liftUpt.title',
        descKey: 'sic.rec.liftUpt.desc',
        params: {
          currentUpt: upt.toFixed(2),
          targetUpt: round2(upt + liftStep).toFixed(2),
          gainSar: estimatedGain,
        },
      });
    } else if (invoices > 0 && pieces > 0 && aur > 0) {
      const aurStep = Math.max(5, Math.round(aur * 0.05));
      const estimatedGain = roundInt(aurStep * pieces);
      recs.push({
        id: 'lift_aur',
        priority: 'medium',
        category: 'quality',
        icon: '💎',
        titleKey: 'sic.rec.liftAur.title',
        descKey: 'sic.rec.liftAur.desc',
        params: {
          currentAur: roundInt(aur),
          aurStep,
          gainSar: estimatedGain,
        },
      });
    }

    // 5. Network Benchmark Opportunity
    if (networkBenchmark && networkBenchmark.available && networkBenchmark.opportunitySar > 0) {
      recs.push({
        id: 'network_opportunity',
        priority: 'high',
        category: 'benchmark',
        icon: '🌐',
        titleKey: 'sic.rec.networkGap.title',
        descKey: 'sic.rec.networkGap.desc',
        params: {
          branchAtv: roundInt(networkBenchmark.branch.atv),
          networkAtv: roundInt(networkBenchmark.network.atv),
          opportunitySar: networkBenchmark.opportunitySar,
        },
      });
    }

    // 6. Z-Score Anomaly Investigation / Replication
    if (momentum.anomalies.length > 0) {
      const topAnom = momentum.anomalies[0];
      recs.push({
        id: topAnom.type === 'drop' ? 'anomaly_drop' : 'anomaly_spike',
        priority: topAnom.type === 'drop' ? 'high' : 'positive',
        category: 'anomaly',
        icon: topAnom.type === 'drop' ? '⚠️' : '⚡',
        titleKey: topAnom.type === 'drop' ? 'sic.rec.anomalyDrop.title' : 'sic.rec.anomalySpike.title',
        descKey: topAnom.type === 'drop' ? 'sic.rec.anomalyDrop.desc' : 'sic.rec.anomalySpike.desc',
        params: {
          date: topAnom.date,
          zScore: Math.abs(topAnom.zScore).toFixed(1),
          sales: topAnom.sales,
          expected: topAnom.expectedSales,
        },
      });
    }

    // 7. Market Rhythm Lever (Weekend vs Weekday)
    if (rhythm.hasData && rhythm.weekend.days > 0 && rhythm.weekdays.days > 0 && rhythm.weekendLiftPct !== null) {
      recs.push({
        id: 'market_rhythm',
        priority: 'medium',
        category: 'rhythm',
        icon: '📅',
        titleKey: 'sic.rec.rhythm.title',
        descKey: 'sic.rec.rhythm.desc',
        params: {
          weekendAvg: rhythm.weekend.avgDailySales,
          weekdayAvg: rhythm.weekdays.avgDailySales,
          liftPct: Math.abs(rhythm.weekendLiftPct),
        },
      });
    }

    // 8. Forecast Run-Rate Guidance (fallback to ensure 3-6 recommendations)
    if (recs.length < 3 && forecast && forecast.remainingDays > 0 && forecast.requiredDailyRate > 0) {
      recs.push({
        id: 'forecast_runrate',
        priority: forecast.requiredDailyRate > forecast.currentDailyAvg ? 'high' : 'positive',
        category: 'forecast',
        icon: '🚀',
        titleKey: 'sic.rec.runRate.title',
        descKey: 'sic.rec.runRate.desc',
        params: {
          requiredDaily: forecast.requiredDailyRate,
          currentDaily: forecast.currentDailyAvg,
          remainingDays: forecast.remainingDays,
        },
      });
    }

    // 9. Data Completeness Reminder (if needed)
    if (recs.length < 4 && currentAgg.totalDays > 1 && currentAgg.completenessPct < 80) {
      recs.push({
        id: 'data_completeness',
        priority: 'medium',
        category: 'data',
        icon: '📊',
        titleKey: 'sic.rec.completeness.title',
        descKey: 'sic.rec.completeness.desc',
        params: {
          recorded: currentAgg.recordedDays,
          total: currentAgg.totalDays,
          pct: currentAgg.completenessPct,
        },
      });
    }

    const rank = { critical: 0, high: 1, medium: 2, positive: 3 };
    recs.sort(function (a, b) {
      return (rank[a.priority] ?? 9) - (rank[b.priority] ?? 9);
    });

    return recs.slice(0, 6);
  }

  // ================================================================
  //  10. Pure What-If Simulator (simulateWhatIf)
  // ================================================================
  function simulateWhatIf(baseMetrics, adjustments) {
    const base = baseMetrics && typeof baseMetrics === 'object' ? baseMetrics : {};
    const adj = adjustments && typeof adjustments === 'object' ? adjustments : {};

    const baseSales = Math.max(0, safeNum(base.sales, 0));
    const baseInvoices = Math.max(0, safeNum(base.invoices, 0));
    const basePieces = Math.max(0, safeNum(base.pieces, 0));
    const baseUpt = baseInvoices > 0 ? safeDiv(basePieces, baseInvoices, 0) : Math.max(0, safeNum(base.upt, 0));
    const baseAur = basePieces > 0 ? safeDiv(baseSales, basePieces, 0) : Math.max(0, safeNum(base.aur, 0));
    const baseAtv = baseInvoices > 0 ? safeDiv(baseSales, baseInvoices, 0) : (baseUpt * baseAur);

    const invDeltaPct = clamp(safeNum(adj.invoicesDeltaPct, 0), -80, 200);
    const uptDelta = clamp(safeNum(adj.uptDelta, 0), -5, 10);
    const aurDelta = clamp(safeNum(adj.aurDelta, 0), -5000, 10000);

    let newInvoices = Math.max(0, baseInvoices * (1 + invDeltaPct / 100));
    let newUpt = Math.max(0, baseUpt + uptDelta);
    let newAur = Math.max(0, baseAur + aurDelta);

    let projectedSales = baseSales;
    let projectedPieces = basePieces;
    let projectedAtv = baseAtv;

    if (baseInvoices > 0 && basePieces > 0 && baseAur > 0) {
      projectedPieces = newInvoices * newUpt;
      projectedAtv = newUpt * newAur;
      projectedSales = newInvoices * projectedAtv;
    } else if (baseInvoices > 0 && baseSales > 0) {
      // No pieces logged: respond to invoices % and AUR delta as ATV delta
      projectedAtv = Math.max(0, baseAtv + aurDelta);
      projectedSales = newInvoices * projectedAtv;
    } else if (baseSales > 0) {
      // Only sales logged: respond gracefully to percentage traffic shift
      projectedSales = Math.max(0, baseSales * (1 + invDeltaPct / 100));
    }

    const projectedSalesInt = roundInt(projectedSales);
    const deltaSar = roundInt(projectedSalesInt - baseSales);
    const deltaPct = baseSales > 0 ? round1(safeDiv(deltaSar * 100, baseSales, 0)) : 0;

    const rawTargets = base.targets && typeof base.targets === 'object' ? base.targets : {};
    const basicTarget = Math.max(0, safeNum(rawTargets.basic && typeof rawTargets.basic === 'object' ? rawTargets.basic.target : rawTargets.basic, 0));
    const challengeTarget = Math.max(0, safeNum(rawTargets.challenge && typeof rawTargets.challenge === 'object' ? rawTargets.challenge.target : rawTargets.challenge, 0));
    const championsTarget = Math.max(0, safeNum(rawTargets.champions && typeof rawTargets.champions === 'object' ? rawTargets.champions.target : rawTargets.champions, 0));

    return {
      adjustments: {
        invoicesDeltaPct: round1(invDeltaPct),
        uptDelta: round2(uptDelta),
        aurDelta: roundInt(aurDelta),
      },
      baseSales: roundInt(baseSales),
      projectedSales: projectedSalesInt,
      deltaSar,
      deltaPct,
      projectedInvoices: roundInt(newInvoices),
      projectedPieces: roundInt(projectedPieces),
      projectedUpt: round2(newUpt),
      projectedAur: round2(newAur),
      projectedAtv: round2(projectedAtv),
      targets: {
        basic: buildTargetTierSummary(projectedSalesInt, basicTarget),
        challenge: buildTargetTierSummary(projectedSalesInt, challengeTarget),
        champions: buildTargetTierSummary(projectedSalesInt, championsTarget),
      },
    };
  }

  // ================================================================
  //  Preset Range Calculator Helper
  // ================================================================
  function getPresetRange(preset, referenceDateStr) {
    const ref = normalizeDate(referenceDateStr) || normalizeDate(new Date());
    const p = parseYMD(ref);
    if (!p) return { startDate: '', endDate: '' };
    const monthStr = `${p.y}-${String(p.m).padStart(2, '0')}`;

    if (preset === 'last7') {
      return { startDate: shiftDate(ref, -6), endDate: ref };
    }
    if (preset === 'last14') {
      return { startDate: shiftDate(ref, -13), endDate: ref };
    }
    if (preset === 'lastMonth') {
      let prevY = p.y;
      let prevM = p.m - 1;
      if (prevM < 1) {
        prevM = 12;
        prevY -= 1;
      }
      const prevDays = getDaysInMonth(prevY, prevM);
      const pmStr = `${prevY}-${String(prevM).padStart(2, '0')}`;
      return {
        startDate: `${pmStr}-01`,
        endDate: `${pmStr}-${String(prevDays).padStart(2, '0')}`,
      };
    }
    // Default: MTD
    return {
      startDate: `${monthStr}-01`,
      endDate: ref,
    };
  }

  // ================================================================
  //  Main Entry Point: analyzePeriod(input)
  // ================================================================
  function analyzePeriod(input) {
    const cfg = input && typeof input === 'object' ? input : {};
    const branches = Array.isArray(cfg.branches) ? cfg.branches : [];
    const staff = Array.isArray(cfg.staff) ? cfg.staff : [];
    const dailyMap = buildNormalizedDailyMap(cfg.daily);
    const monthlyTargets = cfg.monthlyTargets || {};
    const monthlyHeroesTargets = cfg.monthlyHeroesTargets || {};
    const monthlyChampionsTargets = cfg.monthlyChampionsTargets || {};
    const attendance = cfg.attendance || {};

    const todayNorm = normalizeDate(cfg.todayStr) || normalizeDate(new Date());
    let startNorm = normalizeDate(cfg.startDate);
    let endNorm = normalizeDate(cfg.endDate);

    if (!startNorm && !endNorm) {
      const defRange = getPresetRange(cfg.preset || 'mtd', todayNorm);
      startNorm = defRange.startDate;
      endNorm = defRange.endDate;
    } else if (!startNorm) {
      startNorm = endNorm;
    } else if (!endNorm) {
      endNorm = startNorm;
    }

    if (startNorm > endNorm) {
      const tmp = startNorm;
      startNorm = endNorm;
      endNorm = tmp;
    }

    const dates = enumerateDates(startNorm, endNorm);
    const totalDays = dates.length;
    const prevEndDate = totalDays > 0 ? shiftDate(startNorm, -1) : null;
    const prevStartDate = totalDays > 0 ? shiftDate(startNorm, -totalDays) : null;
    const prevDates = prevStartDate && prevEndDate ? enumerateDates(prevStartDate, prevEndDate) : [];

    // Resolve branch scope (respects RBAC-filtered branches provided by caller)
    const rawBranchId = cfg.branchId && cfg.branchId !== 'all' ? String(cfg.branchId).trim() : '';
    const selectedBranchObj = rawBranchId
      ? (branches.find(function (b) { return b && b.id === rawBranchId; }) || { id: rawBranchId, name: rawBranchId })
      : null;
    const branchIds = rawBranchId
      ? [rawBranchId]
      : branches.map(function (b) { return b && b.id; }).filter(Boolean);

    // 1. Current & Previous Period Aggregation + Targets
    const currentAgg = aggregateDates(
      dates,
      branchIds,
      dailyMap,
      monthlyTargets,
      monthlyHeroesTargets,
      monthlyChampionsTargets
    );
    const previousAgg = aggregateDates(
      prevDates,
      branchIds,
      dailyMap,
      monthlyTargets,
      monthlyHeroesTargets,
      monthlyChampionsTargets
    );

    // 2. Triple Sales Driver Decomposition
    const drivers = computeTripleDrivers(currentAgg, previousAgg);

    // 3. Day-of-Week Weighted Forecast (3 Scenarios)
    const forecast = computeForecast({
      startDate: startNorm,
      endDate: endNorm,
      branchIds,
      dailyMap,
      monthlyTargets,
      monthlyHeroesTargets,
      monthlyChampionsTargets,
      currentAgg,
    });

    // 4. Momentum & Z-Score Anomalies
    const momentum = computeMomentumAndAnomalies(currentAgg, branchIds, dailyMap, endNorm);

    // 5. Local Market Rhythm
    const rhythm = computeMarketRhythm(currentAgg);

    // 6. Fair Staff Intelligence & Concentration Risk
    const staffIntel = computeStaffIntelligence({
      dates,
      prevDates,
      branchIds,
      staff,
      dailyMap,
      attendance,
    });

    // 7. Network Benchmark
    const networkBenchmark = computeNetworkBenchmark({
      dates,
      selectedBranchId: rawBranchId,
      branches,
      dailyMap,
      currentAgg,
    });

    // 8. Unified Branch Health Score (0-100)
    const health = computeHealthScore({
      currentAgg,
      drivers,
      staffIntel,
      momentum,
      networkBenchmark,
    });

    // 9. Actionable Quantitative Recommendations
    const recommendations = buildRecommendations({
      currentAgg,
      drivers,
      forecast,
      momentum,
      rhythm,
      staffIntel,
      networkBenchmark,
    });

    return {
      engineVersion: ENGINE_VERSION,
      scope: {
        branchId: rawBranchId,
        branchName: selectedBranchObj ? selectedBranchObj.name : '',
        isSingleBranch: !!rawBranchId,
        branchCount: branchIds.length,
      },
      period: {
        startDate: startNorm,
        endDate: endNorm,
        totalDays: currentAgg.totalDays,
        recordedDays: currentAgg.recordedDays,
        completenessPct: currentAgg.completenessPct,
        previousStartDate: prevStartDate || '',
        previousEndDate: prevEndDate || '',
        previousRecordedDays: previousAgg.recordedDays,
      },
      summary: {
        sales: currentAgg.sales,
        invoices: currentAgg.invoices,
        pieces: currentAgg.pieces,
        atv: currentAgg.atv,
        upt: currentAgg.upt,
        aur: currentAgg.aur,
        avgDailySales: currentAgg.avgDailySales,
      },
      targets: currentAgg.targets,
      previousSummary: {
        sales: previousAgg.sales,
        invoices: previousAgg.invoices,
        pieces: previousAgg.pieces,
        atv: previousAgg.atv,
        upt: previousAgg.upt,
        aur: previousAgg.aur,
      },
      drivers,
      forecast,
      momentum,
      rhythm,
      staff: staffIntel,
      networkBenchmark,
      health,
      recommendations,
      dailySeries: currentAgg.dailySeries,
    };
  }

  // ================================================================
  //  11. v25.4.11: Month-End What-If Simulator (ATV / UPT / Extra Invoices per Day)
  // ================================================================
  function computeMonthEndWhatIf(intel, adjustments) {
    const data = intel && typeof intel === 'object' ? intel : {};
    const adj = adjustments && typeof adjustments === 'object' ? adjustments : {};
    const summary = data.summary || {};
    const period = data.period || {};
    const forecast = data.forecast || {};

    const atvDelta = clamp(safeNum(adj.atvDelta, 0), 0, 50);
    const uptDelta = round1(clamp(safeNum(adj.uptDelta, 0), 0, 1.0));
    const extraInvPerDay = roundInt(clamp(safeNum(adj.extraInvoicesPerDay, 0), 0, 10));

    const recordedDays = Math.max(0, safeNum(period.recordedDays, 0));
    const isMonthEndHorizon = forecast.horizonType === 'month_end' && safeNum(forecast.remainingDays, 0) > 0;
    const rawRemaining = Math.max(0, roundInt(safeNum(forecast.remainingDays, 0)));
    const horizonDays = isMonthEndHorizon ? rawRemaining : Math.max(1, rawRemaining || 7);

    const avgDailyInvoices = recordedDays > 0 ? safeDiv(summary.invoices, recordedDays, 0) : 0;
    const baseAtv = safeNum(summary.atv, 0) > 0
      ? safeNum(summary.atv, 0)
      : safeDiv(summary.sales, summary.invoices, 0);
    const baseUpt = safeNum(summary.upt, 0) > 0
      ? safeNum(summary.upt, 0)
      : safeDiv(summary.pieces, summary.invoices, 0);
    const baseAur = safeNum(summary.aur, 0) > 0
      ? safeNum(summary.aur, 0)
      : safeDiv(summary.sales, summary.pieces, 0);

    const newDailyInvoices = Math.max(0, avgDailyInvoices + extraInvPerDay);
    const uptValuePerInv = baseAur > 0 ? uptDelta * baseAur : (baseUpt > 0 && baseAtv > 0 ? uptDelta * safeDiv(baseAtv, baseUpt, 0) : 0);
    const ticketLift = atvDelta + uptValuePerInv;
    const newAtv = baseAtv + ticketLift;

    const baselineDailySales = avgDailyInvoices * baseAtv;
    const projectedDailySales = newDailyInvoices * newAtv;
    const dailyLift = Math.max(0, projectedDailySales - baselineDailySales);

    const hasBaseline = recordedDays > 0 && (avgDailyInvoices > 0 || safeNum(summary.sales, 0) > 0);
    const impactAtvSar = hasBaseline ? roundInt(Math.max(0, avgDailyInvoices * atvDelta * horizonDays)) : 0;
    const impactUptSar = hasBaseline ? roundInt(Math.max(0, avgDailyInvoices * uptValuePerInv * horizonDays)) : 0;
    const impactInvSar = hasBaseline ? roundInt(Math.max(0, extraInvPerDay * newAtv * horizonDays)) : 0;
    const totalImpactSar = hasBaseline ? roundInt(Math.max(0, dailyLift * horizonDays)) : 0;

    const horizonBasicTarget = safeNum(forecast.horizonTargets && forecast.horizonTargets.basic, 0);
    const periodBasicTarget = safeNum(data.targets && data.targets.basic && data.targets.basic.target, 0);
    const basicTarget = isMonthEndHorizon && horizonBasicTarget > 0 ? horizonBasicTarget : (periodBasicTarget > 0 ? periodBasicTarget : horizonBasicTarget);
    const pctOfBasicTarget = hasBaseline && basicTarget > 0 ? round1(safeDiv(totalImpactSar * 100, basicTarget, 0)) : 0;

    return {
      hasBaseline,
      isMonthEndHorizon,
      horizonDays,
      avgDailyInvoices: round1(avgDailyInvoices),
      baseAtv: round2(baseAtv),
      baseUpt: round2(baseUpt),
      baseAur: round2(baseAur),
      adjustments: {
        atvDelta: roundInt(atvDelta),
        uptDelta,
        extraInvoicesPerDay: extraInvPerDay,
      },
      totalImpactSar,
      pctOfBasicTarget,
      basicTarget: roundInt(basicTarget),
      breakdown: {
        atvSar: impactAtvSar,
        uptSar: impactUptSar,
        invoicesSar: impactInvSar,
      },
    };
  }

  // ================================================================
  //  12. v25.4.11: Operational Health Score (40 Target / 25 Quality / 20 Stability / 15 Balance)
  // ================================================================
  function computeOperationalHealthScore(intel) {
    const data = intel && typeof intel === 'object' ? intel : {};
    const summary = data.summary || {};
    const period = data.period || {};
    const targets = data.targets || {};
    const drivers = data.drivers || {};
    const momentum = data.momentum || {};
    const staffIntel = data.staff || {};
    const networkBenchmark = data.networkBenchmark || {};
    const dailySeries = Array.isArray(data.dailySeries) ? data.dailySeries : [];

    const recordedDays = safeNum(period.recordedDays, 0);
    const totalSales = safeNum(summary.sales, 0);

    if (recordedDays === 0 || totalSales <= 0) {
      return {
        score: 0,
        grade: 'none',
        hasData: false,
        breakdown: {
          target: { score: 0, max: 40, pct: 0 },
          quality: { score: 0, max: 25, pct: 0 },
          stability: { score: 0, max: 20, pct: 0 },
          balance: { score: 0, max: 15, pct: 0 },
        },
      };
    }

    // 1. Target Achievement (40 pts)
    let targetScore = 24;
    const basicTarget = safeNum(targets.basic && targets.basic.target, 0);
    const basicPct = safeNum(targets.basic && targets.basic.achievementPct, 0);
    if (basicTarget > 0) {
      const core = clamp(safeDiv(basicPct, 100, 0), 0, 1) * 36;
      const bonus = basicPct > 100 ? clamp(safeDiv(basicPct - 100, 15, 0), 0, 1) * 4 : 0;
      targetScore = clamp(core + bonus, 0, 40);
    }

    // 2. Sales Quality ATV / UPT (25 pts)
    let qualityScore = 10;
    if (safeNum(summary.invoices, 0) > 0 && safeNum(summary.pieces, 0) > 0) {
      const uptPts = clamp(safeDiv(summary.upt, 1.8, 0), 0, 1) * 13;
      let atvPts = 8.5;
      if (drivers.hasPrevious && drivers.deltas && drivers.deltas.atvPct !== null) {
        if (drivers.deltas.atvPct >= 3) atvPts = 12;
        else if (drivers.deltas.atvPct >= -2) atvPts = 9.5;
        else if (drivers.deltas.atvPct >= -8) atvPts = 6.5;
        else atvPts = 4;
      } else if (networkBenchmark && networkBenchmark.available) {
        if (safeNum(networkBenchmark.gaps && networkBenchmark.gaps.atvPct, 0) >= 0) atvPts = 12;
        else if (safeNum(networkBenchmark.gaps && networkBenchmark.gaps.atvPct, 0) >= -10) atvPts = 8.5;
        else atvPts = 5;
      } else if (safeNum(summary.atv, 0) >= 250) {
        atvPts = 10.5;
      }
      qualityScore = clamp(uptPts + atvPts, 0, 25);
    }

    // 3. Performance Stability & Low Volatility (20 pts)
    const activeSales = dailySeries
      .filter(function (d) { return d && d.recorded && safeNum(d.sales, 0) > 0; })
      .map(function (d) { return safeNum(d.sales, 0); });
    let stabilityScore = 14;
    if (activeSales.length >= 2) {
      const mean = safeDiv(activeSales.reduce(function (a, b) { return a + b; }, 0), activeSales.length, 0);
      if (mean > 0) {
        const variance = safeDiv(
          activeSales.reduce(function (acc, v) { return acc + Math.pow(v - mean, 2); }, 0),
          activeSales.length,
          0
        );
        const cv = safeDiv(Math.sqrt(Math.max(0, variance)), mean, 0);
        // CV 0 => 20, CV 0.6 => ~5, CV >= 0.8 => min 3
        stabilityScore = clamp((1 - clamp(cv / 0.8, 0, 1)) * 17 + 3, 0, 20);
      }
    }
    if (momentum.earlySlowdownWarning) stabilityScore = Math.max(0, stabilityScore - 4);
    if (safeNum(momentum.dropCount, 0) > 0) stabilityScore = Math.max(0, stabilityScore - Math.min(3, momentum.dropCount * 1.5));

    // 4. Team Sales Fairness / Balance (15 pts)
    let balanceScore = 11;
    const totalStaff = safeNum(staffIntel.totalStaff, 0);
    const activeStaff = safeNum(staffIntel.activeStaff, 0);
    const top1Pct = safeNum(staffIntel.concentrationTop1Pct, 0);
    if (activeStaff > 1 && totalStaff > 1) {
      if (top1Pct <= 35) balanceScore = 15;
      else if (top1Pct <= 45) balanceScore = 12.5;
      else if (top1Pct <= 55) balanceScore = 8.5;
      else if (top1Pct <= 65) balanceScore = 5;
      else balanceScore = 2.5;
    } else if (activeStaff === 1) {
      balanceScore = 12;
    } else {
      balanceScore = 0;
    }

    const sTarget = round1(targetScore);
    const sQuality = round1(qualityScore);
    const sStability = round1(stabilityScore);
    const sBalance = round1(balanceScore);
    const total = roundInt(clamp(sTarget + sQuality + sStability + sBalance, 0, 100));

    let grade = 'critical';
    if (total >= 85) grade = 'excellent';
    else if (total >= 70) grade = 'veryGood';
    else if (total >= 50) grade = 'followUp';

    return {
      score: total,
      grade,
      hasData: true,
      breakdown: {
        target: { score: sTarget, max: 40, pct: roundInt(clamp((sTarget / 40) * 100, 0, 100)) },
        quality: { score: sQuality, max: 25, pct: roundInt(clamp((sQuality / 25) * 100, 0, 100)) },
        stability: { score: sStability, max: 20, pct: roundInt(clamp((sStability / 20) * 100, 0, 100)) },
        balance: { score: sBalance, max: 15, pct: roundInt(clamp((sBalance / 15) * 100, 0, 100)) },
      },
    };
  }

  // ================================================================
  //  13. v25.4.11: Pattern Radar (Weakest Day, >45% Concentration, 3-Day UPT Bleed)
  // ================================================================
  function computePatternRadar(intel) {
    const data = intel && typeof intel === 'object' ? intel : {};
    const dailySeries = Array.isArray(data.dailySeries) ? data.dailySeries : [];
    const staffIntel = data.staff || {};

    // 1. Weakest Day Effect (compares weakest DOW avg vs avg of remaining DOWs)
    const activeDays = dailySeries.filter(function (d) { return d && d.recorded && safeNum(d.sales, 0) > 0; });
    const dowBuckets = [[], [], [], [], [], [], []];
    for (let i = 0; i < activeDays.length; i++) {
      const dow = clamp(roundInt(activeDays[i].dow), 0, 6);
      dowBuckets[dow].push(safeNum(activeDays[i].sales, 0));
    }
    const dowAvgs = [];
    for (let d = 0; d < 7; d++) {
      const arr = dowBuckets[d];
      if (arr.length > 0) {
        const sum = arr.reduce(function (a, b) { return a + b; }, 0);
        dowAvgs.push({ dow: d, avg: safeDiv(sum, arr.length, 0), count: arr.length });
      }
    }

    let weakestDay = {
      status: 'insufficient', // 'insufficient' | 'alert' | 'ok'
      dow: null,
      weakAvg: 0,
      restAvg: 0,
      diffPct: 0,
      sampleDays: activeDays.length,
    };

    if (activeDays.length >= 4 && dowAvgs.length >= 2) {
      const sorted = dowAvgs.slice().sort(function (a, b) { return a.avg - b.avg; });
      const weak = sorted[0];
      const restArr = sorted.slice(1);
      const restSum = restArr.reduce(function (s, x) { return s + x.avg; }, 0);
      const restAvg = safeDiv(restSum, restArr.length, 0);
      const diffPct = restAvg > 0 ? round1(safeDiv((weak.avg - restAvg) * 100, restAvg, 0)) : 0;
      weakestDay = {
        status: diffPct <= -15 ? 'alert' : 'ok',
        dow: weak.dow,
        weakAvg: roundInt(weak.avg),
        restAvg: roundInt(restAvg),
        diffPct,
        sampleDays: activeDays.length,
      };
    }

    // 2. Sales Concentration Risk (> 45% single employee share)
    const activeStaffCount = safeNum(staffIntel.activeStaff, 0);
    const totalStaffSales = safeNum(staffIntel.totalStaffSales, 0);
    const topSharePct = safeNum(staffIntel.concentrationTop1Pct, 0);
    const topSellerName = staffIntel.topSellerName || '';
    let concentration = {
      status: 'insufficient', // 'insufficient' | 'alert' | 'ok'
      sellerName: topSellerName,
      sharePct: topSharePct,
      thresholdPct: 45,
    };
    if (activeStaffCount > 1 && totalStaffSales > 0) {
      concentration.status = topSharePct > 45 ? 'alert' : 'ok';
    }

    // 3. Quality Bleed (UPT strictly declining for last 3 consecutive working days)
    const uptDays = activeDays
      .filter(function (d) { return safeNum(d.invoices, 0) > 0 && safeNum(d.pieces, 0) > 0; })
      .map(function (d) {
        return {
          date: d.date,
          upt: round2(safeDiv(d.pieces, d.invoices, 0)),
        };
      });

    let qualityBleed = {
      status: 'insufficient', // 'insufficient' | 'alert' | 'ok'
      streak: [],
      dropDelta: 0,
      sampleDays: uptDays.length,
    };

    if (uptDays.length >= 3) {
      const last3 = uptDays.slice(uptDays.length - 3);
      const isDropping = last3[0].upt > last3[1].upt && last3[1].upt > last3[2].upt;
      if (isDropping) {
        qualityBleed = {
          status: 'alert',
          streak: last3,
          dropDelta: round2(last3[0].upt - last3[2].upt),
          sampleDays: uptDays.length,
        };
      } else {
        qualityBleed = {
          status: 'ok',
          streak: last3,
          dropDelta: 0,
          sampleDays: uptDays.length,
        };
      }
    }

    // 4. v25.4.15: Individual Seller Quality Bleed (strictly declining UPT for last 3 working days)
    const staffMembers = Array.isArray(staffIntel.members) ? staffIntel.members : [];
    let eligibleStaffCount = 0;
    const staffBleedAlerts = [];
    for (let i = 0; i < staffMembers.length; i++) {
      const m = staffMembers[i];
      const series = Array.isArray(m && m.dailyUptSeries) ? m.dailyUptSeries : [];
      if (series.length >= 3) {
        eligibleStaffCount++;
        const last3 = series.slice(series.length - 3);
        if (last3[0].upt > last3[1].upt && last3[1].upt > last3[2].upt) {
          staffBleedAlerts.push({
            id: m.id,
            name: m.name || '',
            streak: last3,
            dropDelta: round2(last3[0].upt - last3[2].upt),
          });
        }
      }
    }
    staffBleedAlerts.sort(function (a, b) { return b.dropDelta - a.dropDelta; });
    const staffQualityBleed = {
      status: staffBleedAlerts.length > 0 ? 'alert' : (eligibleStaffCount > 0 ? 'ok' : 'insufficient'),
      alerts: staffBleedAlerts,
      sampleStaff: eligibleStaffCount,
    };

    return {
      weakestDay,
      concentration,
      qualityBleed,
      staffQualityBleed,
      alertCount: (weakestDay.status === 'alert' ? 1 : 0)
        + (concentration.status === 'alert' ? 1 : 0)
        + (qualityBleed.status === 'alert' ? 1 : 0)
        + (staffQualityBleed.status === 'alert' ? 1 : 0),
    };
  }

  // ================================================================
  //  14. v25.4.11: Executive Brief (Top Win / Top Gap / Today's Directive)
  // ================================================================
  function computeExecutiveBrief(intel, radar) {
    const data = intel && typeof intel === 'object' ? intel : {};
    const summary = data.summary || {};
    const period = data.period || {};
    const targets = data.targets || {};
    const drivers = data.drivers || {};
    const staffIntel = data.staff || {};
    const momentum = data.momentum || {};
    const rad = radar || computePatternRadar(data);

    const hasData = safeNum(period.recordedDays, 0) > 0 && safeNum(summary.sales, 0) > 0;
    if (!hasData) {
      return {
        hasData: false,
        win: { key: 'sic.brief.emptyWin', params: {} },
        gap: { key: 'sic.brief.emptyGap', params: {} },
        directive: { key: 'sic.brief.emptyDirective', params: {} },
      };
    }

    // 1. Top Win (Green Dot)
    let win = null;
    const basic = targets.basic || {};
    const champions = targets.champions || {};
    const members = Array.isArray(staffIntel.members) ? staffIntel.members : [];
    const topSalesLeader = members
      .filter(function (m) { return safeNum(m.sales, 0) > 0; })
      .sort(function (a, b) {
        return safeNum(b.sales, 0) - safeNum(a.sales, 0)
          || safeNum(b.achievementPct, 0) - safeNum(a.achievementPct, 0);
      })[0];
    const topAchiever = members
      .filter(function (m) { return safeNum(m.sales, 0) > 0 && safeNum(m.target, 0) > 0; })
      .sort(function (a, b) {
        return safeNum(b.achievementPct, 0) - safeNum(a.achievementPct, 0)
          || safeNum(b.sales, 0) - safeNum(a.sales, 0);
      })[0];
    const isSameLeader = !!(
      topSalesLeader
      && topAchiever
      && ((topSalesLeader.id && topAchiever.id && topSalesLeader.id === topAchiever.id)
        || (topSalesLeader.name && topSalesLeader.name === topAchiever.name))
    );

    if (champions.target > 0 && champions.reached) {
      win = {
        key: 'sic.brief.win.champions',
        params: { pct: champions.achievementPct, surplus: champions.surplus },
      };
    } else if (basic.target > 0 && basic.reached) {
      win = {
        key: 'sic.brief.win.basic',
        params: { pct: basic.achievementPct, surplus: basic.surplus },
      };
    } else if (topAchiever && topAchiever.achievementPct >= 100) {
      win = isSameLeader
        ? {
          key: 'sic.brief.win.starLeader',
          params: {
            name: topSalesLeader.name,
            salesAmount: roundInt(topSalesLeader.sales),
            achPct: topAchiever.achievementPct,
          },
        }
        : {
          key: 'sic.brief.win.splitLeaders',
          params: {
            salesName: topSalesLeader.name,
            salesAmount: roundInt(topSalesLeader.sales),
            achName: topAchiever.name,
            achPct: topAchiever.achievementPct,
          },
        };
    } else if (drivers.hasPrevious && safeNum(drivers.deltas && drivers.deltas.uptPct, 0) >= 3) {
      win = {
        key: 'sic.brief.win.uptJump',
        params: { pct: drivers.deltas.uptPct, upt: safeNum(summary.upt, 0).toFixed(2) },
      };
    } else if (drivers.hasPrevious && safeNum(drivers.deltas && drivers.deltas.atvPct, 0) >= 3) {
      win = {
        key: 'sic.brief.win.atvJump',
        params: { pct: drivers.deltas.atvPct, atv: roundInt(summary.atv) },
      };
    } else if (topSalesLeader && topAchiever) {
      win = isSameLeader
        ? {
          key: 'sic.brief.win.starLeader',
          params: {
            name: topSalesLeader.name,
            salesAmount: roundInt(topSalesLeader.sales),
            achPct: topAchiever.achievementPct,
          },
        }
        : {
          key: 'sic.brief.win.splitLeaders',
          params: {
            salesName: topSalesLeader.name,
            salesAmount: roundInt(topSalesLeader.sales),
            achName: topAchiever.name,
            achPct: topAchiever.achievementPct,
          },
        };
    } else if (topSalesLeader) {
      win = {
        key: 'sic.brief.win.topSalesOnly',
        params: {
          salesName: topSalesLeader.name,
          salesAmount: roundInt(topSalesLeader.sales),
        },
      };
    } else {
      win = {
        key: 'sic.brief.win.salesLogged',
        params: { sales: roundInt(summary.sales), days: safeNum(period.recordedDays, 0) },
      };
    }

    // Shared exact deficit / invoice math (never conflate total invoices with daily invoices)
    const basicDeficit = Math.max(0, roundInt(safeNum(basic.deficit, 0)));
    const currentAtv = safeNum(summary.atv, 0);
    const totalNeededInvoices = basicDeficit > 0 && currentAtv > 0
      ? Math.max(1, Math.ceil(safeDiv(basicDeficit, currentAtv, 1)))
      : 0;
    const rawRemainingDays = Math.max(0, roundInt(safeNum(data.forecast && data.forecast.remainingDays, 0)));

    // 2. Top Gap (Red/Coral Dot)
    let gap = null;
    if (drivers.hasPrevious && drivers.driverDirection === 'down' && drivers.primaryDriver === 'invoices') {
      gap = {
        key: 'sic.brief.gap.invoicesDown',
        params: {
          pct: Math.abs(safeNum(drivers.deltas && drivers.deltas.invoicesPct, 0)),
          impact: Math.abs(safeNum(drivers.decomposition && drivers.decomposition.invoicesSar, 0)),
        },
      };
    } else if (drivers.hasPrevious && drivers.driverDirection === 'down' && drivers.primaryDriver === 'upt') {
      gap = {
        key: 'sic.brief.gap.uptDown',
        params: {
          upt: safeNum(summary.upt, 0).toFixed(2),
          diff: Math.abs(safeNum(drivers.deltas && drivers.deltas.uptDiff, 0)).toFixed(2),
          impact: Math.abs(safeNum(drivers.decomposition && drivers.decomposition.uptSar, 0)),
        },
      };
    } else if (drivers.hasPrevious && drivers.driverDirection === 'down' && drivers.primaryDriver === 'aur') {
      gap = {
        key: 'sic.brief.gap.atvDown',
        params: {
          atv: roundInt(summary.atv),
          impact: Math.abs(safeNum(drivers.decomposition && drivers.decomposition.aurSar, 0)),
        },
      };
    } else if (rad.qualityBleed && rad.qualityBleed.status === 'alert') {
      gap = {
        key: 'sic.brief.gap.qualityBleed',
        params: { drop: rad.qualityBleed.dropDelta.toFixed(2) },
      };
    } else if (basic.target > 0 && basicDeficit > 0) {
      const invoices = safeNum(summary.invoices, 0);
      const upt = safeNum(summary.upt, 0);
      if (invoices > 0 && upt > 0 && upt < 1.65) {
        gap = {
          key: 'sic.brief.gap.deficitUpt',
          params: { deficit: basicDeficit, upt: upt.toFixed(2) },
        };
      } else if (invoices > 0 && totalNeededInvoices > 0) {
        gap = {
          key: 'sic.brief.gap.deficitInvoices',
          params: { deficit: basicDeficit, extraInv: totalNeededInvoices },
        };
      } else {
        gap = {
          key: 'sic.brief.gap.deficitGeneral',
          params: { deficit: basicDeficit, pct: basic.achievementPct },
        };
      }
    } else if (rad.concentration && rad.concentration.status === 'alert') {
      gap = {
        key: 'sic.brief.gap.concentration',
        params: { name: rad.concentration.sellerName, pct: rad.concentration.sharePct },
      };
    } else if (momentum.earlySlowdownWarning) {
      gap = {
        key: 'sic.brief.gap.slowdown',
        params: { pct: momentum.slowdownDropPct },
      };
    } else {
      gap = {
        key: 'sic.brief.gap.none',
        params: {},
      };
    }

    // 3. Actionable Directive for Today (Gold Dot)
    let directive = null;
    if (rad.qualityBleed && rad.qualityBleed.status === 'alert') {
      directive = {
        key: 'sic.brief.dir.crossSell',
        params: { targetUpt: round2(safeNum(summary.upt, 1.2) + 0.2).toFixed(2) },
      };
    } else if (drivers.primaryDriver === 'invoices' && drivers.driverDirection === 'down') {
      directive = {
        key: 'sic.brief.dir.traffic',
        params: {},
      };
    } else if (rad.concentration && rad.concentration.status === 'alert') {
      directive = {
        key: 'sic.brief.dir.balanceTeam',
        params: { name: rad.concentration.sellerName },
      };
    } else if (basic.target > 0 && basicDeficit > 0 && safeNum(summary.invoices, 0) > 0 && safeNum(summary.upt, 0) < 1.8) {
      directive = {
        key: 'sic.brief.dir.liftUpt',
        params: { targetUpt: round2(safeNum(summary.upt, 1.2) + 0.2).toFixed(2) },
      };
    } else if (basic.target > 0 && basicDeficit > 0 && totalNeededInvoices > 0) {
      if (rawRemainingDays > 1) {
        const dailyDeficit = Math.max(1, Math.ceil(safeDiv(basicDeficit, rawRemainingDays, 1)));
        const dailyInv = Math.max(1, Math.ceil(safeDiv(totalNeededInvoices, rawRemainingDays, 1)));
        directive = {
          key: 'sic.brief.dir.extraInvoicesDaily',
          params: {
            dailyDeficit,
            count: dailyInv,
            days: rawRemainingDays,
          },
        };
      } else {
        directive = {
          key: 'sic.brief.dir.extraInvoicesTotal',
          params: {
            deficit: basicDeficit,
            count: totalNeededInvoices,
          },
        };
      }
    } else {
      directive = {
        key: 'sic.brief.dir.sustain',
        params: {},
      };
    }

    const qualityStar = (
      staffIntel.hasQualityData
      && staffIntel.topQualityName
      && safeNum(staffIntel.topQualityATV, 0) > 0
      && safeNum(staffIntel.topQualityUPT, 0) > 0
    )
      ? {
        id: staffIntel.topQualityId || null,
        name: staffIntel.topQualityName,
        atv: roundInt(staffIntel.topQualityATV),
        upt: Number(staffIntel.topQualityUPT).toFixed(2),
      }
      : null;

    return {
      hasData: true,
      win,
      gap,
      directive,
      qualityStar,
    };
  }

  return {
    version: ENGINE_VERSION,
    analyzePeriod,
    simulateWhatIf,
    computeMonthEndWhatIf,
    computeOperationalHealthScore,
    computePatternRadar,
    computeExecutiveBrief,
    classifySellerQuality,
    getPresetRange,
    // Pure helpers exported for testing & report reuse
    normalizeDate,
    enumerateDates,
    shiftDate,
    getDayOfWeek,
    getDaysInMonth,
    safeDiv,
  };
});
