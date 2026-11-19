import '@testing-library/jest-dom/vitest';
import { closeAll } from '@heroui/react';
import { act, cleanup } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterEach } from 'vitest';

MotionGlobalConfig.skipAnimations = true;

// jsdom does no layout, so nothing it renders can ever resize.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// Present so tests can `vi.spyOn` them; jsdom lacks the first and logs a
// "not implemented" error for the second.
Element.prototype.scrollIntoView = () => {};
globalThis.scrollTo = () => {};

afterEach(async () => {
  // Let requests the test started reach MSW before unmounting aborts them, so
  // one with no handler still fails the test.
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  // Testing Library only registers this itself when Vitest globals are enabled.
  cleanup();
  // HeroUI's toast queue is module state and outlives the provider.
  closeAll();
  localStorage.clear();
});
