import { QueryClient, dehydrate } from '@tanstack/react-query';
import { HttpResponse } from 'msw/http';
import { describe, expect, it } from 'vitest';

import { ApiError } from '~/api/client/errors';
import { serverApiClient } from '~/api/client/server-client';
import {
  buildCapabilities,
  buildErrorResponse,
  buildUser,
} from '~/test/factories';
import { hydrated } from '~/test/route';
import {
  TEST_ORIGIN,
  authHandlers,
  errorResponse,
  http,
  server,
} from '~/test/server';
import {
  capabilitiesQueryKey,
  fetchCapabilities,
  prefetchCapabilities,
  resolveCapabilities,
} from '../capabilities';

function freshRequest(cookie = 'mism_session=ada') {
  return new Request(`${TEST_ORIGIN}/runs`, { headers: { cookie } });
}

describe('fetchCapabilities', () => {
  it('returns the granted capabilities', async () => {
    const granted = buildCapabilities({ uploader: true, executor: true });
    server.use(
      http.get('/api/auth/capabilities', ({ response }) =>
        response(200).json(granted)
      )
    );

    expect(await fetchCapabilities()).toEqual(granted);
  });

  it('treats a 401 as holding no capabilities', async () => {
    server.use(
      http.get('/api/auth/capabilities', ({ response }) =>
        response(401).json(buildErrorResponse({ code: 'unauthenticated' }))
      )
    );

    expect(await fetchCapabilities()).toEqual(buildCapabilities());
  });

  it('rejects other failures with the gateway error detail', async () => {
    server.use(
      http.get('/api/auth/capabilities', ({ response }) =>
        response.untyped(
          errorResponse(500, {
            code: 'upstream_unavailable',
            detail: 'Upstream down',
          })
        )
      )
    );

    const error = await fetchCapabilities().catch((error_: unknown) => error_);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 500,
      code: 'upstream_unavailable',
      message: 'Upstream down',
    });
  });

  it('reports no capabilities when the endpoint answers with no body', async () => {
    server.use(
      http.get('/api/auth/capabilities', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 204 }))
      )
    );

    expect(await fetchCapabilities()).toEqual(buildCapabilities());
  });

  it('rejects when the request never reaches the server', async () => {
    server.use(
      http.get('/api/auth/capabilities', ({ response }) =>
        response.untyped(HttpResponse.error())
      )
    );

    await expect(fetchCapabilities()).rejects.toBeInstanceOf(Error);
  });
});

describe('resolveCapabilities', () => {
  it('shares one lookup across every call for the same request', async () => {
    const lookups: Array<string | null> = [];
    server.use(
      http.get('/api/auth/capabilities', ({ request, response }) => {
        lookups.push(request.headers.get('cookie'));
        return response(200).json(buildCapabilities({ executor: true }));
      })
    );
    const request = freshRequest();
    const client = serverApiClient(request);

    const [a, b] = await Promise.all([
      resolveCapabilities(request, client),
      resolveCapabilities(request, client),
    ]);
    const c = await resolveCapabilities(request, client);

    expect(lookups).toHaveLength(1);
    expect(a).toEqual(buildCapabilities({ executor: true }));
    expect(b).toEqual(buildCapabilities({ executor: true }));
    expect(c).toEqual(buildCapabilities({ executor: true }));
  });

  it('looks capabilities up separately for each request', async () => {
    const grants = {
      'mism_session=ada': buildCapabilities({ executor: true }),
      'mism_session=grace': buildCapabilities(),
    };
    const lookups: string[] = [];
    server.use(
      http.get('/api/auth/capabilities', ({ request, response }) => {
        const cookie = request.headers.get('cookie') ?? '';
        lookups.push(cookie);
        return response(200).json(grants[cookie as keyof typeof grants]);
      })
    );
    const adaRequest = freshRequest('mism_session=ada');
    const graceRequest = freshRequest('mism_session=grace');

    const ada = await resolveCapabilities(
      adaRequest,
      serverApiClient(adaRequest)
    );
    const grace = await resolveCapabilities(
      graceRequest,
      serverApiClient(graceRequest)
    );

    expect(ada).toEqual(buildCapabilities({ executor: true }));
    expect(grace).toEqual(buildCapabilities());
    expect(lookups).toEqual(['mism_session=ada', 'mism_session=grace']);
  });
});

describe('prefetchCapabilities', () => {
  it('caches the granted capabilities for hydration', async () => {
    server.use(
      ...authHandlers({
        user: buildUser(),
        capabilities: { upload_reviewer: true },
      })
    );
    const queryClient = new QueryClient();
    const request = freshRequest();

    await prefetchCapabilities(queryClient, serverApiClient(request), request);

    expect(
      hydrated(dehydrate(queryClient)).getQueryData(capabilitiesQueryKey)
    ).toEqual(buildCapabilities({ upload_reviewer: true }));
  });

  it('caches no capabilities for an anonymous visitor', async () => {
    server.use(...authHandlers());
    const queryClient = new QueryClient();
    const request = freshRequest();

    await prefetchCapabilities(queryClient, serverApiClient(request), request);

    expect(
      hydrated(dehydrate(queryClient)).getQueryData(capabilitiesQueryKey)
    ).toEqual(buildCapabilities());
  });

  it('resolves without caching anything when the lookup fails', async () => {
    server.use(
      http.get('/api/auth/capabilities', ({ response }) =>
        response.untyped(errorResponse(500))
      )
    );
    const queryClient = new QueryClient();
    const request = freshRequest();

    await expect(
      prefetchCapabilities(queryClient, serverApiClient(request), request)
    ).resolves.toBeUndefined();

    expect(
      hydrated(dehydrate(queryClient)).getQueryState(capabilitiesQueryKey)
    ).toBeUndefined();
  });

  it('shares its lookup with resolveCapabilities for the same request', async () => {
    let lookups = 0;
    server.use(
      http.get('/api/auth/capabilities', ({ response }) => {
        lookups += 1;
        return response(200).json(buildCapabilities());
      })
    );
    const request = freshRequest();
    const client = serverApiClient(request);

    await Promise.all([
      prefetchCapabilities(new QueryClient(), client, request),
      resolveCapabilities(request, client),
    ]);

    expect(lookups).toBe(1);
  });
});
