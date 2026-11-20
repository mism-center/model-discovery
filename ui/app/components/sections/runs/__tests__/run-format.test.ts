import { describe, expect, it, vi } from 'vitest';

import {
  formatDuration,
  formatElapsed,
  formatSeconds,
  formatTimestamp,
} from '../run-format';

const START = '2026-01-05T10:00:00Z';
const END = '2026-01-05T10:44:12Z';

describe('formatTimestamp', () => {
  it.each([null, undefined, ''])(
    'shows an em dash for a missing timestamp (%j)',
    (value) => {
      expect(formatTimestamp(value)).toBe('—');
    }
  );

  it('returns an unparseable value unchanged', () => {
    expect(formatTimestamp('pending')).toBe('pending');
  });

  it('renders a timestamp as a locale date-time of that instant', () => {
    vi.stubEnv('TZ', 'UTC');
    expect(formatTimestamp('2026-01-05T14:30:00Z')).toBe(
      new Date(Date.UTC(2026, 0, 5, 14, 30)).toLocaleString()
    );
  });
});

describe('formatSeconds', () => {
  it.each([
    [0, '0s'],
    [8, '8s'],
    [59, '59s'],
  ])('shows %d as bare seconds', (seconds, expected) => {
    expect(formatSeconds(seconds)).toBe(expected);
  });

  it.each([
    [60, '1m 00s'],
    [61, '1m 01s'],
    [2652, '44m 12s'],
    [3599, '59m 59s'],
  ])('shows %d as minutes with zero-padded seconds', (seconds, expected) => {
    expect(formatSeconds(seconds)).toBe(expected);
  });

  it.each([
    [3600, '1h 00m'],
    [3840, '1h 04m'],
    [3659, '1h 00m'],
  ])(
    'shows %d as hours with zero-padded minutes and no seconds',
    (seconds, expected) => {
      expect(formatSeconds(seconds)).toBe(expected);
    }
  );

  it.each([
    [59.4, '59s'],
    [59.5, '1m 00s'],
  ])('rounds %d to the nearest second', (seconds, expected) => {
    expect(formatSeconds(seconds)).toBe(expected);
  });

  it('clamps a negative duration to 0s', () => {
    expect(formatSeconds(-5)).toBe('0s');
  });
});

describe('formatDuration', () => {
  it('shows the time between two timestamps', () => {
    expect(formatDuration(START, END)).toBe('44m 12s');
  });

  it.each([
    [null, END],
    [START, null],
    [undefined, END],
    [START, undefined],
  ])('is 0s when either bound is missing (%j, %j)', (start, end) => {
    expect(formatDuration(start, end)).toBe('0s');
  });

  it.each([
    ['soon', END],
    [START, 'later'],
  ])('is 0s when either bound is unparseable (%j, %j)', (start, end) => {
    expect(formatDuration(start, end)).toBe('0s');
  });
});

describe('formatElapsed', () => {
  it('shows the time from the start until now', () => {
    expect(formatElapsed(START, Date.UTC(2026, 0, 5, 10, 44, 12))).toBe(
      '44m 12s'
    );
  });

  it.each([null, undefined, '', 'soon'])(
    'is 0s when the start is missing or unparseable (%j)',
    (start) => {
      expect(formatElapsed(start, Date.UTC(2026, 0, 5, 10, 0, 0))).toBe('0s');
    }
  );
});
