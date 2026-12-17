import { setGlobalOrigin } from 'undici';
import { afterAll, afterEach, vi } from 'vitest';

import { server, TEST_ORIGIN } from '../server';

const unhandled: Promise<string>[] = [];

// Must run at import, not in `beforeAll`: openapi-fetch captures `fetch` and
// `Request` when `apiClient` is created, which happens when the test file's
// imports load, before any hook runs.
server.listen({
  onUnhandledFrame({ frame, defaults }) {
    unhandled.push(frame.getUnhandledMessage());
    defaults.error();
  },
});

// Node's fetch has no document to resolve the browser client's relative URLs against.
setGlobalOrigin(TEST_ORIGIN);
process.env.API_BASE_URL = TEST_ORIGIN;

afterEach(async () => {
  vi.useRealTimers();
  server.resetHandlers();
  if (unhandled.length > 0) {
    const messages = await Promise.all(unhandled.splice(0));
    throw new Error(messages.join('\n\n'));
  }
});

afterAll(() => server.close());
