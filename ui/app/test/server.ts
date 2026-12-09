import { HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { delay } from 'msw/utils/delay';
import { createOpenApiHttp } from 'openapi-msw';

import type { AuthCapabilities } from '~/api/auth/capabilities';
import type { CurrentUser } from '~/api/auth/user';
import type { components } from '~/api/generated/schema';
import type { paths } from '~/api/generated/schema';
import { buildCapabilities, buildErrorResponse, buildUser } from './factories';

/**
 * Origin of the page under test. The browser client calls the API at
 * same-origin relative URLs and the server client at `API_BASE_URL`; the test
 * setup points both here so one set of handlers serves either.
 */
export const TEST_ORIGIN = 'http://localhost:3000';

export const server = setupServer();

/** MSW's `http`, typed against the API schema: paths, params and bodies must exist in `paths`. */
export const http = createOpenApiHttp<paths>({ baseUrl: TEST_ORIGIN });

/**
 * An error response for a status the endpoint's schema doesn't declare:
 * `response.untyped(errorResponse(500))`.
 */
export function errorResponse(
  status: number,
  error: Partial<components['schemas']['ErrorResponse']['error']> = {}
) {
  return HttpResponse.json(buildErrorResponse(error), { status });
}

/**
 * Handlers for the session endpoints, for code that fetches the session
 * itself (route loaders, or the root layout without loader data). Components
 * rendered with the render helpers get the session seeded instead.
 */
export function authHandlers({
  user = null,
  capabilities = {},
}: {
  user?: CurrentUser | null;
  capabilities?: Partial<AuthCapabilities>;
} = {}) {
  const unauthenticated = buildErrorResponse({ code: 'unauthenticated' });
  return [
    http.get('/api/auth/me', ({ response }) =>
      user ? response(200).json(user) : response(401).json(unauthenticated)
    ),
    http.get('/api/auth/capabilities', ({ response }) =>
      user
        ? response(200).json(buildCapabilities(capabilities))
        : response(401).json(unauthenticated)
    ),
  ];
}

/** Session endpoint handlers that never answer, for a session still being resolved. */
export function pendingAuthHandlers() {
  return [
    http.get('/api/auth/me', async ({ response }) => {
      await delay('infinite');
      return response(200).json(buildUser());
    }),
    http.get('/api/auth/capabilities', async ({ response }) => {
      await delay('infinite');
      return response(200).json(buildCapabilities());
    }),
  ];
}
