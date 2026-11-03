import { describe, expect, it } from 'vitest';
import { getDailyZenQuote, getDayOfYear, ZEN_QUOTES } from './zenQuotes.js';

describe('daily zen quotes', () => {
  it('keeps a substantial non-empty curated pool', () => {
    expect(ZEN_QUOTES.length).toBeGreaterThanOrEqual(48);
    const unique = new Set(ZEN_QUOTES);
    expect(unique.size).toBe(ZEN_QUOTES.length);
    ZEN_QUOTES.forEach((quote) => {
      expect(quote.length).toBeGreaterThan(12);
      expect(quote.length).toBeLessThan(120);
    });
  });

  it('is deterministic for a given calendar day', () => {
    const morning = new Date(2026, 8, 20, 8, 15);
    const evening = new Date(2026, 8, 20, 22, 40);
    expect(getDailyZenQuote(morning)).toBe(getDailyZenQuote(evening));
    expect(getDailyZenQuote(morning)).toBe(ZEN_QUOTES[getDayOfYear(morning) % ZEN_QUOTES.length]);
  });

  it('changes across days rather than remaining stuck on one line', () => {
    const dayA = getDailyZenQuote(new Date(2026, 2, 1));
    const dayB = getDailyZenQuote(new Date(2026, 2, 2));
    expect(dayA).not.toBe(dayB);
  });
});
