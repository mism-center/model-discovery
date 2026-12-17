import { QueryClient, dehydrate } from '@tanstack/react-query';
import { HttpResponse } from 'msw/http';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '~/api/client/errors';
import { serverApiClient } from '~/api/client/server-client';
import { buildErrorResponse, buildUser } from '~/test/factories';
import { hydrated } from '~/test/route';
import {
  TEST_ORIGIN,
  authHandlers,
  errorResponse,
  http,
  server,
} from '~/test/server';
import { deferred } from '~/test/deferred';
import {
  fetchUser,
  loginHref,
  prefetchUser,
  resolveUser,
  signOut,
  userQueryKey,
} from '../user';

const LOGOUT_URL =
  'https://auth.test/realms/mism/protocol/openid-connect/logout?id_token_hint=abc';
const MODEL_ID = '6f1c8d02-3b7e-4a5f-9c21-0d4e8b7a6c3f';

function freshRequest(cookie = 'mism_session=ada') {
  return new Request(`${TEST_ORIGIN}/runs`, { headers: { cookie } });
}

function countLookups() {
  const lookups: Array<string | null> = [];
  server.use(
    http.get('/api/auth/me', ({ request, response }) => {
      lookups.push(request.headers.get('cookie'));
      return response(200).json(buildUser());
    })
  );
  return lookups;
}

function parsed(href: string) {
  const url = new URL(href, TEST_ORIGIN);
  return {
    pathname: url.pathname,
    params: Object.fromEntries(url.searchParams),
  };
}

describe('fetchUser', () => {
  it('returns the signed-in user', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response(200).json(buildUser())
      )
    );

    expect(await fetchUser()).toEqual(buildUser());
  });

  it('returns null for a visitor who is not signed in', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response(401).json(buildErrorResponse({ code: 'unauthenticated' }))
      )
    );

    expect(await fetchUser()).toBeNull();
  });

  it('rejects other failures with the ApiError', async () => {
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

    const error = await fetchUser().catch((error_: unknown) => error_);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 500,
      code: 'upstream_unavailable',
      message: 'Upstream down',
    });
  });

  it('returns null when the session endpoint answers with no body', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 204 }))
      )
    );

    expect(await fetchUser()).toBeNull();
  });

  it('rejects when the request never reaches the server', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response.untyped(HttpResponse.error())
      )
    );

    await expect(fetchUser()).rejects.toBeInstanceOf(Error);
  });
});

describe('loginHref', () => {
  it.each([
    ['/search', 'search'],
    ['/chat', 'chat'],
    ['/runs', 'runs'],
    ['/upload', 'upload'],
    ['/annotation-review', 'annotation-review'],
  ])(
    'carries the route key for each static return-to route (%s)',
    (pathname, key) => {
      expect(loginHref(pathname)).toBe(`/api/auth/login?return_to_key=${key}`);
    }
  );

  it('carries the current query as a single return_to_query value', () => {
    expect(parsed(loginHref('/search', '?q=hiv&scale=cell'))).toEqual({
      pathname: '/api/auth/login',
      params: { return_to_key: 'search', return_to_query: 'q=hiv&scale=cell' },
    });
  });

  it('accepts a query without its leading ?', () => {
    expect(loginHref('/search', 'q=hiv')).toBe(
      '/api/auth/login?return_to_key=search&return_to_query=q%3Dhiv'
    );
  });

  it.each([['?q=what?'], ['q=what?']])(
    'keeps a question mark that is part of the query (%s)',
    (search) => {
      expect(loginHref('/search', search)).toBe(
        '/api/auth/login?return_to_key=search&return_to_query=q%3Dwhat%3F'
      );
    }
  );

  it('omits return_to_query when there is no query', () => {
    expect(loginHref('/runs', '?')).toBe('/api/auth/login?return_to_key=runs');
    expect(loginHref('/runs')).toBe('/api/auth/login?return_to_key=runs');
  });

  it('returns to a model detail page by key and id', () => {
    expect(parsed(loginHref(`/models/${MODEL_ID}`))).toEqual({
      pathname: '/api/auth/login',
      params: { return_to_key: 'model', return_to_id: MODEL_ID },
    });
  });

  it('carries the query when returning to a model detail page', () => {
    expect(parsed(loginHref(`/models/${MODEL_ID}`, '?tab=runs'))).toEqual({
      pathname: '/api/auth/login',
      params: {
        return_to_key: 'model',
        return_to_id: MODEL_ID,
        return_to_query: 'tab=runs',
      },
    });
  });

  it('leaves a nested path under /models/ unmapped', () => {
    expect(loginHref(`/models/${MODEL_ID}/runs`, '?x=1')).toBe(
      '/api/auth/login'
    );
  });

  it('leaves /models/ with no id unmapped', () => {
    expect(loginHref('/models/')).toBe('/api/auth/login');
  });

  it('sends neither key nor query for a route the server cannot return to', () => {
    expect(loginHref('/about', '?ref=nav')).toBe('/api/auth/login');
  });
});

function stubLocation() {
  const assign = vi.fn();
  vi.stubGlobal('location', { assign });
  return assign;
}

function silenceWarnings() {
  return vi.spyOn(console, 'warn').mockImplementation(() => {});
}

describe('signOut', () => {
  it("ends the session and navigates to the identity provider's end-session URL", async () => {
    const assign = stubLocation();
    let calls = 0;
    server.use(
      http.post('/api/auth/logout', ({ response }) => {
        calls += 1;
        return response(200).json({ end_session_url: LOGOUT_URL });
      })
    );

    await signOut();

    expect(calls).toBe(1);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(LOGOUT_URL);
  });

  it('navigates home when the provider has no end-session URL', async () => {
    const assign = stubLocation();
    server.use(
      http.post('/api/auth/logout', ({ response }) =>
        response(200).json({ end_session_url: null })
      )
    );

    await signOut();

    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('/');
  });

  it('navigates only after the logout request completes', async () => {
    const assign = stubLocation();
    const gate = deferred();
    let requested = false;
    server.use(
      http.post('/api/auth/logout', async ({ response }) => {
        requested = true;
        await gate.promise;
        return response(200).json({ end_session_url: null });
      })
    );

    const pending = signOut();
    await vi.waitFor(() => expect(requested).toBe(true));
    expect(assign).not.toHaveBeenCalled();

    gate.resolve();
    await pending;

    expect(assign).toHaveBeenCalledWith('/');
  });

  it('still navigates home when the logout request fails', async () => {
    const assign = stubLocation();
    silenceWarnings();
    server.use(
      http.post('/api/auth/logout', ({ response }) =>
        response.untyped(errorResponse(500))
      )
    );

    await expect(signOut()).resolves.toBeUndefined();

    expect(assign).toHaveBeenCalledWith('/');
  });

  it('warns when logout fails for a reason other than an expired session', async () => {
    stubLocation();
    const warn = silenceWarnings();
    server.use(
      http.post('/api/auth/logout', ({ response }) =>
        response.untyped(errorResponse(500))
      )
    );

    await signOut();

    expect(warn).toHaveBeenCalledWith(
      'logout request failed',
      expect.objectContaining({ status: 500 })
    );
  });

  it('does not warn when the session had already expired', async () => {
    const assign = stubLocation();
    const warn = silenceWarnings();
    server.use(
      http.post('/api/auth/logout', ({ response }) =>
        response.untyped(errorResponse(401, { code: 'unauthenticated' }))
      )
    );

    await signOut();

    expect(assign).toHaveBeenCalledWith('/');
    expect(warn).not.toHaveBeenCalled();
  });

  it('navigates home when the logout request never reaches the server', async () => {
    const assign = stubLocation();
    silenceWarnings();
    server.use(
      http.post('/api/auth/logout', ({ response }) =>
        response.untyped(HttpResponse.error())
      )
    );

    await signOut();

    expect(assign).toHaveBeenCalledWith('/');
  });
});

describe('resolveUser', () => {
  it('shares one session lookup across every call for the same request', async () => {
    const lookups = countLookups();
    const request = freshRequest();
    const client = serverApiClient(request);

    const [a, b] = await Promise.all([
      resolveUser(request, client),
      resolveUser(request, client),
    ]);
    const c = await resolveUser(request, client);

    expect(lookups).toHaveLength(1);
    expect(a).toEqual(buildUser());
    expect(b).toEqual(buildUser());
    expect(c).toEqual(buildUser());
  });

  it('looks the session up separately for each request', async () => {
    const users = {
      'mism_session=ada': buildUser({ sub: 'ada' }),
      'mism_session=grace': buildUser({ sub: 'grace', name: 'Grace Hopper' }),
    };
    const lookups: string[] = [];
    server.use(
      http.get('/api/auth/me', ({ request, response }) => {
        const cookie = request.headers.get('cookie') ?? '';
        lookups.push(cookie);
        return response(200).json(users[cookie as keyof typeof users]);
      })
    );
    const adaRequest = freshRequest('mism_session=ada');
    const graceRequest = freshRequest('mism_session=grace');

    const ada = await resolveUser(adaRequest, serverApiClient(adaRequest));
    const grace = await resolveUser(
      graceRequest,
      serverApiClient(graceRequest)
    );

    expect(ada).toEqual(buildUser({ sub: 'ada' }));
    expect(grace).toEqual(buildUser({ sub: 'grace', name: 'Grace Hopper' }));
    expect(lookups).toEqual(['mism_session=ada', 'mism_session=grace']);
  });
});

describe('prefetchUser', () => {
  it('caches the signed-in user for hydration', async () => {
    server.use(...authHandlers({ user: buildUser() }));
    const queryClient = new QueryClient();
    const request = freshRequest();

    await prefetchUser(queryClient, serverApiClient(request), request);

    expect(hydrated(dehydrate(queryClient)).getQueryData(userQueryKey)).toEqual(
      buildUser()
    );
  });

  it('caches a definite signed-out state for an anonymous visitor', async () => {
    server.use(...authHandlers());
    const queryClient = new QueryClient();
    const request = freshRequest();

    await prefetchUser(queryClient, serverApiClient(request), request);

    expect(
      hydrated(dehydrate(queryClient)).getQueryData(userQueryKey)
    ).toBeNull();
  });

  it('resolves without caching anything when the session lookup fails', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response.untyped(errorResponse(500))
      )
    );
    const queryClient = new QueryClient();
    const request = freshRequest();

    await expect(
      prefetchUser(queryClient, serverApiClient(request), request)
    ).resolves.toBeUndefined();

    expect(
      hydrated(dehydrate(queryClient)).getQueryState(userQueryKey)
    ).toBeUndefined();
  });

  it('shares its lookup with resolveUser for the same request', async () => {
    const lookups = countLookups();
    const request = freshRequest();
    const client = serverApiClient(request);

    await Promise.all([
      prefetchUser(new QueryClient(), client, request),
      resolveUser(request, client),
    ]);

    expect(lookups).toHaveLength(1);
  });
});
