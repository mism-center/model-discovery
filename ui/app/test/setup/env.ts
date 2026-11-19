import { beforeEach, vi } from 'vitest';

// Tests see what production users see; opt into development-only UI with
// `vi.stubEnv('DEV', true)`.
beforeEach(() => {
  vi.stubEnv('DEV', false);
  vi.stubEnv('PROD', true);
});
