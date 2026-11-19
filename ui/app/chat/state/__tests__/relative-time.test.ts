import { describe, expect, it } from 'vitest';

import { timeAgo } from '../relative-time';

const NOW = Date.UTC(2026, 10, 19, 15, 30);

describe('timeAgo', () => {
  it.each([0, 59_999])(
    "reads 'just now' for less than a minute (%i ms)",
    (elapsed) => {
      expect(timeAgo(NOW - elapsed, NOW)).toBe('just now');
    }
  );

  it.each([
    [60_000, '1 minute ago'],
    [3_599_999, '59 minutes ago'],
    [3_600_000, '1 hour ago'],
    [86_399_999, '23 hours ago'],
    [86_400_000, 'yesterday'],
    [172_800_000, '2 days ago'],
    [604_799_999, '6 days ago'],
    [604_800_000, 'last week'],
    [2_591_999_999, '4 weeks ago'],
    [2_592_000_000, 'last month'],
    [31_535_999_999, '12 months ago'],
    [31_536_000_000, 'last year'],
    [63_072_000_000, '2 years ago'],
  ])(
    'uses the largest whole unit that has elapsed, rounding down (%i ms)',
    (elapsed, expected) => {
      expect(timeAgo(NOW - elapsed, NOW)).toBe(expected);
    }
  );

  it("reads 'just now' for a timestamp slightly in the future", () => {
    expect(timeAgo(NOW + 5 * 60_000, NOW)).toBe('just now');
  });
});
