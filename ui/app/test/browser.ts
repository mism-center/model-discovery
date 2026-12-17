import { vi } from 'vitest';

import { TEST_ORIGIN } from './server';

/**
 * Replaces `location` so a full-page navigation (`location.assign`) can be
 * observed, which jsdom doesn't allow spying on. Returns the `assign` spy.
 */
export function stubLocationAssign() {
  const assign = vi.fn();
  const url = new URL(globalThis.location?.href ?? TEST_ORIGIN);
  vi.stubGlobal('location', {
    href: url.href,
    origin: url.origin,
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
    assign,
  });
  return assign;
}

/**
 * Fake timers that Testing Library's async utilities can advance. Pass the
 * returned options to a render helper as `userEventOptions`.
 */
export function installFakeTimers(
  config?: Parameters<typeof vi.useFakeTimers>[0]
) {
  vi.useFakeTimers(config);
  const advanceTimers = (ms: number) => {
    vi.advanceTimersByTime(ms);
  };
  // Testing Library only advances fake timers through a global `jest`.
  vi.stubGlobal('jest', { advanceTimersByTime: advanceTimers });
  return { advanceTimers };
}
