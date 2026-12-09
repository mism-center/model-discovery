import { describe, expect, it, vi } from 'vitest';

import { formatBytes, formatDateTime, formatMonthYear } from '../format';

describe('formatMonthYear', () => {
  it("shows a date-only value's own month for a viewer west of UTC", () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    expect(formatMonthYear('2024-01-01')).toBe('Jan 2024');
  });

  it('formats a timestamp as abbreviated month and year', () => {
    vi.stubEnv('TZ', 'UTC');
    expect(formatMonthYear('2024-03-15T12:00:00Z')).toBe('Mar 2024');
  });

  it("renders a full timestamp's month in the viewer's zone", () => {
    vi.stubEnv('TZ', 'America/New_York');
    expect(formatMonthYear('2024-01-01T00:30:00Z')).toBe('Dec 2023');
  });

  it.each(['unpublished', ''])(
    'returns unparseable input unchanged (%j)',
    (value) => {
      expect(formatMonthYear(value)).toBe(value);
    }
  );
});

describe('formatDateTime', () => {
  it('formats a timestamp as short month, day, year, hour and minute', () => {
    vi.stubEnv('TZ', 'UTC');
    expect(formatDateTime('2024-01-05T14:30:00Z')).toMatch(
      /^Jan 5, 2024, 2:30\sPM$/
    );
  });

  it('returns unparseable input unchanged', () => {
    expect(formatDateTime('not a date')).toBe('not a date');
  });
});

describe('formatBytes', () => {
  it.each([
    [0, '0 B'],
    [999, '999 B'],
  ])('shows %d bytes as whole bytes', (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected);
  });

  it.each([
    [1000, '1.0 KB'],
    [1_500_000, '1.5 MB'],
    [1_000_000_000, '1.0 GB'],
    [1_000_000_000_000, '1.0 TB'],
  ])('uses decimal units for %d bytes', (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected);
  });

  it.each([
    [1500, '1.5 KB'],
    [9900, '9.9 KB'],
    [10_000, '10 KB'],
    [123_400, '123 KB'],
  ])(
    'shows one decimal below 10 units and whole numbers from 10 (%d)',
    (bytes, expected) => {
      expect(formatBytes(bytes)).toBe(expected);
    }
  );

  it('stops at TB for very large sizes', () => {
    expect(formatBytes(1_000_000_000_000_000)).toBe('1000 TB');
  });
});
