import { setupServer } from 'msw/node';
import { createOpenApiHttp } from 'openapi-msw';

import type { paths } from '~/api/generated/schema';

/**
 * Origin of the page under test. The browser client calls the API at
 * same-origin relative URLs and the server client at `API_BASE_URL`; the test
 * setup points both here so one set of handlers serves either.
 */
export const TEST_ORIGIN = 'http://localhost:3000';

export const server = setupServer();

/** MSW's `http`, typed against the API schema: paths, params and bodies must exist in `paths`. */
export const http = createOpenApiHttp<paths>({ baseUrl: TEST_ORIGIN });
