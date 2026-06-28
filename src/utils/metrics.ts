/**
 * utils/metrics.ts
 *
 * Pure functions for computing derived ad metrics.
 *
 * These are centralized here so that both mock adapters and future real
 * adapters compute rates consistently. The real APIs return raw counts;
 * derived metrics are always computed on our side.
 */

/**
 * Click-through rate: clicks / impressions.
 * Returns 0 if impressions is 0 to avoid division by zero.
 */
export function computeCTR(clicks: number, impressions: number): number {
  if (impressions === 0) return 0;
  return round4(clicks / impressions);
}

/**
 * Cost per click: spend / clicks.
 * Returns 0 if clicks is 0.
 */
export function computeCPC(spend: number, clicks: number): number {
  if (clicks === 0) return 0;
  return round2(spend / clicks);
}

/**
 * Cost per mille: (spend / impressions) * 1000.
 * Returns 0 if impressions is 0.
 */
export function computeCPM(spend: number, impressions: number): number {
  if (impressions === 0) return 0;
  return round2((spend / impressions) * 1000);
}

/**
 * Cost per acquisition: spend / conversions.
 * Returns 0 if conversions is 0.
 */
export function computeCPA(spend: number, conversions: number): number {
  if (conversions === 0) return 0;
  return round2(spend / conversions);
}

/**
 * Return on ad spend: conversion_value / spend.
 * Returns 0 if spend is 0.
 */
export function computeROAS(conversionValue: number, spend: number): number {
  if (spend === 0) return 0;
  return round2(conversionValue / spend);
}

// ── Rounding helpers ─────────────────────────────────────────────────────────

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Aggregate an array of metric objects by summing raw counts,
 * then recomputing all derived rates. Useful for cross-channel rollups.
 */
export function aggregateMetrics(items: {
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  conversion_value: number;
}[]): {
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  conversion_value: number;
  ctr: number;
  cpc: number;
  cpm: number;
  cpa: number;
  roas: number;
} {
  const totals = items.reduce(
    (acc, item) => ({
      impressions: acc.impressions + item.impressions,
      clicks: acc.clicks + item.clicks,
      spend: acc.spend + item.spend,
      conversions: acc.conversions + item.conversions,
      conversion_value: acc.conversion_value + item.conversion_value,
    }),
    { impressions: 0, clicks: 0, spend: 0, conversions: 0, conversion_value: 0 }
  );

  return {
    ...totals,
    spend: round2(totals.spend),
    conversions: round2(totals.conversions),
    conversion_value: round2(totals.conversion_value),
    ctr: computeCTR(totals.clicks, totals.impressions),
    cpc: computeCPC(totals.spend, totals.clicks),
    cpm: computeCPM(totals.spend, totals.impressions),
    cpa: computeCPA(totals.spend, totals.conversions),
    roas: computeROAS(totals.conversion_value, totals.spend),
  };
}
