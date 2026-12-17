import { createOpenApiHttp } from 'openapi-msw';
import { describe, expect, it, vi } from 'vitest';

import type { paths } from '~/api/generated/schema';
import { buildUser } from '~/test/factories';
import { TEST_ORIGIN, errorResponse, http, server } from '~/test/server';
import { ApiError } from '../errors';
import { serverApiClient } from '../server-client';

function recordCookies() {
  const cookies: Array<string | null> = [];
  server.use(
    http.get('/api/auth/me', ({ request, response }) => {
      cookies.push(request.headers.get('cookie'));
      return response(200).json(buildUser());
    })
  );
  return cookies;
}

function requestWithCookie(cookie: string) {
  return new Request(`${TEST_ORIGIN}/runs`, { headers: { cookie } });
}

describe('serverApiClient', () => {
  it('forwards the inbound Cookie header to the API', async () => {
    const cookies = recordCookies();
    const request = requestWithCookie('mism_session=ada; theme=light');

    await serverApiClient(request).GET('/api/auth/me');

    expect(cookies).toEqual(['mism_session=ada; theme=light']);
  });

  it('sends no Cookie header when the visitor has none', async () => {
    const cookies = recordCookies();

    await serverApiClient(new Request(`${TEST_ORIGIN}/runs`)).GET(
      '/api/auth/me'
    );

    expect(cookies).toEqual([null]);
  });

  it('calls the API at API_BASE_URL', async () => {
    vi.stubEnv('API_BASE_URL', 'http://gateway.test:8000');
    const gateway = createOpenApiHttp<paths>({
      baseUrl: 'http://gateway.test:8000',
    });
    const urls: string[] = [];
    server.use(
      gateway.get('/api/auth/me', ({ request, response }) => {
        urls.push(request.url);
        return response(200).json(buildUser());
      })
    );

    await serverApiClient(new Request(`${TEST_ORIGIN}/`)).GET('/api/auth/me');

    expect(urls).toEqual(['http://gateway.test:8000/api/auth/me']);
  });

  it('rejects non-2xx responses with ApiError', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response.untyped(
          errorResponse(500, {
            code: 'upstream_unavailable',
            detail: 'Upstream down',
          })
        )
      )
    );

    const error = await serverApiClient(requestWithCookie('mism_session=ada'))
      .GET('/api/auth/me')
      .catch((error_: unknown) => error_);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 500,
      code: 'upstream_unavailable',
      message: 'Upstream down',
    });
  });

  it("keeps each request's cookie on its own client", async () => {
    const cookies = recordCookies();
    const ada = serverApiClient(requestWithCookie('mism_session=ada'));
    const grace = serverApiClient(requestWithCookie('mism_session=grace'));

    await grace.GET('/api/auth/me');
    await ada.GET('/api/auth/me');

    expect(cookies).toEqual(['mism_session=grace', 'mism_session=ada']);
  });
});
