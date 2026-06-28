/**
 * utils/date.ts
 *
 * Date utilities used across adapters and services.
 * All dates in this system are ISO 8601 strings (YYYY-MM-DD).
 */

import { config } from "../config/index.js";

/**
 * Returns an ISO date string N days ago from today.
 */
export function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return toISODate(d);
}

/**
 * Returns today's date as an ISO date string.
 */
export function today(): string {
  return toISODate(new Date());
}

/**
 * Formats a Date object as YYYY-MM-DD.
 */
export function toISODate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Returns the default date range to use when a tool is called without
 * explicit dates.
 *
 * Priority:
 *   1. DEFAULT_DATE_FROM / DEFAULT_DATE_TO from .env  (your explicit fallback)
 *   2. Last N days rolling window (N defaults to 30)
 */
export function defaultDateRange(days = 30): { start: string; end: string } {
  return {
    start: config.defaultDates.from ?? daysAgo(days),
    end: config.defaultDates.to ?? today(),
  };
}

/**
 * Generates an array of ISO date strings between start and end (inclusive).
 * Used by mock adapters to generate per-day rows.
 */
export function datesBetween(start: string, end: string): string[] {
  const dates: string[] = [];
  const current = new Date(start);
  const last = new Date(end);

  while (current <= last) {
    dates.push(toISODate(current));
    current.setDate(current.getDate() + 1);
  }

  return dates;
}
