import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { ApiError } from '~/api/client/errors';
import { serverApiClient } from '~/api/client/server-client';
import { buildModelListResponse, buildUser } from '~/test/factories';
import {
  TEST_ORIGIN,
  authHandlers,
  errorResponse,
  http,
  server,
} from '~/test/server';
import { buildLoginUrl, requireUser } from '../require-user';
import { prefetchUser, userQueryKey } from '../user';

function freshRequest() {
  return new Request(`${TEST_ORIGIN}/runs?status=failed`, {
    headers: { cookie: 'mism_session=ada' },
  });
}

function parsed(href: string) {
  const url = new URL(href, TEST_ORIGIN);
  return {
    pathname: url.pathname,
    params: Object.fromEntries(url.searchParams),
  };
}

describe('requireUser', () => {
  it('redirects an anonymous visitor to login, returning to the route and its query', async () => {
    server.use(...authHandlers());

    const thrown = await requireUser(freshRequest(), {
      returnToKey: 'runs',
    }).catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(Response);
    const response = thrown as Response;
    expect(response.status).toBe(302);
    expect(parsed(response.headers.get('Location') ?? '')).toEqual({
      pathname: '/api/auth/login',
      params: { return_to_key: 'runs', return_to_query: 'status=failed' },
    });
  });

  it('returns the signed-in user', async () => {
    server.use(...authHandlers({ user: buildUser() }));

    const result = await requireUser(freshRequest(), { returnToKey: 'runs' });

    expect(result.user).toEqual(buildUser());
  });

  it('returns a query client that already holds the user', async () => {
    server.use(...authHandlers({ user: buildUser() }));

    const { queryClient } = await requireUser(freshRequest());

    expect(queryClient.getQueryData(userQueryKey)).toEqual(buildUser());
  });

  it("forwards the visitor's cookie to the session lookup", async () => {
    const cookies: Array<string | null> = [];
    server.use(
      http.get('/api/auth/me', ({ request, response }) => {
        cookies.push(request.headers.get('cookie'));
        return response(200).json(buildUser());
      })
    );

    await requireUser(freshRequest());

    expect(cookies).toEqual(['mism_session=ada']);
  });

  it('returns a client that forwards the cookie on later requests', async () => {
    const cookies: Array<string | null> = [];
    server.use(
      ...authHandlers({ user: buildUser() }),
      http.get('/api/v1/models', ({ request, response }) => {
        cookies.push(request.headers.get('cookie'));
        return response(200).json(buildModelListResponse());
      })
    );

    const { client } = await requireUser(freshRequest());
    await client.GET('/api/v1/models');

    expect(cookies).toEqual(['mism_session=ada']);
  });

  it('rejects with the ApiError when the session lookup fails for another reason', async () => {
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

    const thrown = await requireUser(freshRequest(), {
      returnToKey: 'runs',
    }).catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(ApiError);
    expect(thrown).toMatchObject({ status: 500 });
  });

  it("shares the root loader's session lookup for the same request", async () => {
    let lookups = 0;
    server.use(
      http.get('/api/auth/me', ({ response }) => {
        lookups += 1;
        return response(200).json(buildUser());
      })
    );
    const request = freshRequest();

    await Promise.all([
      prefetchUser(new QueryClient(), serverApiClient(request), request),
      requireUser(request, { returnToKey: 'runs' }),
    ]);

    expect(lookups).toBe(1);
  });
});

describe('buildLoginUrl', () => {
  it('carries the route key and the whole query as one return_to_query value', () => {
    const request = new Request(`${TEST_ORIGIN}/search?q=hiv&scale=cell`);

    expect(parsed(buildLoginUrl(request, 'search'))).toEqual({
      pathname: '/api/auth/login',
      params: { return_to_key: 'search', return_to_query: 'q=hiv&scale=cell' },
    });
  });

  it('carries only the key when the route has no query', () => {
    const request = new Request(`${TEST_ORIGIN}/runs`);

    expect(buildLoginUrl(request, 'runs')).toBe(
      '/api/auth/login?return_to_key=runs'
    );
  });

  it('sends neither key nor query without a route key', () => {
    const request = new Request(`${TEST_ORIGIN}/runs?status=failed`);

    expect(buildLoginUrl(request)).toBe('/api/auth/login');
  });
});
