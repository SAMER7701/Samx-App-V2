// ================================================================
//  SAMX Deterministic Financial Target & Rounding Helpers
//  Works in Browser Classic Script, ESM, and Node Unit Tests
// ================================================================
(function (root) {
  'use strict';

  function toFiniteNonNegative(val, fallback = 0) {
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0) return fallback;
    return num;
  }

  /**
   * Distribute `total` into `count` slots using deterministic integer/decimal
   * remainder allocation so sum(result) === rounded total with zero drift.
   *
   * Example: distributeExact(1000, 3, 0) -> [334, 333, 333] (sum = 1000)
   * Example: distributeExact(100, 3, 2) -> [33.34, 33.33, 33.33] (sum = 100)
   */
  function distributeExact(total, count, decimals = 0) {
    const n = Math.floor(Number(count) || 0);
    if (n <= 0) return [];
    const safeTotal = toFiniteNonNegative(total, 0);
    const factor = Math.pow(10, Math.max(0, Math.floor(Number(decimals) || 0)));
    const scaledTotal = Math.round(safeTotal * factor);
    const base = Math.floor(scaledTotal / n);
    const remainder = scaledTotal - base * n;
    const result = new Array(n);
    for (let i = 0; i < n; i++) {
      const units = i < remainder ? base + 1 : base;
      result[i] = units / factor;
    }
    return result;
  }

  function sumExact(values, decimals = 0) {
    if (!Array.isArray(values)) return 0;
    const factor = Math.pow(10, Math.max(0, Math.floor(Number(decimals) || 0)));
    let totalUnits = 0;
    for (const v of values) {
      totalUnits += Math.round((Number(v) || 0) * factor);
    }
    return totalUnits / factor;
  }

  const api = {
    toFiniteNonNegative,
    distributeExact,
    sumExact,
  };

  root.SAMXMath = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
