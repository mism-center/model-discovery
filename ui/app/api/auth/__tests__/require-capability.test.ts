import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { ApiError } from '~/api/client/errors';
import { serverApiClient } from '~/api/client/server-client';
import { buildCapabilities, buildUser } from '~/test/factories';
import {
  TEST_ORIGIN,
  authHandlers,
  errorResponse,
  http,
  server,
} from '~/test/server';
import { capabilitiesQueryKey, prefetchCapabilities } from '../capabilities';
import { requireCapability } from '../require-capability';
import { prefetchUser, userQueryKey } from '../user';

function freshRequest(path = '/runs') {
  return new Request(`${TEST_ORIGIN}${path}`, {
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

describe('requireCapability', () => {
  it('redirects an anonymous visitor to login, not home', async () => {
    server.use(...authHandlers());

    const thrown = await requireCapability(
      freshRequest('/image-review?page=2'),
      'image_checker',
      { returnToKey: 'image-review' }
    ).catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(Response);
    const response = thrown as Response;
    expect(response.status).toBe(302);
    expect(parsed(response.headers.get('Location') ?? '')).toEqual({
      pathname: '/api/auth/login',
      params: { return_to_key: 'image-review', return_to_query: 'page=2' },
    });
  });

  it('sends a signed-in user who lacks the named capability home', async () => {
    server.use(
      ...authHandlers({
        user: buildUser(),
        capabilities: { uploader: true, image_checker: true, executor: true },
      })
    );

    const thrown = await requireCapability(
      freshRequest(),
      'upload_reviewer'
    ).catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(Response);
    const response = thrown as Response;
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('/');
  });

  it('admits a user holding the named capability and returns their user and capabilities', async () => {
    server.use(
      ...authHandlers({ user: buildUser(), capabilities: { executor: true } })
    );

    const result = await requireCapability(freshRequest(), 'executor');

    expect(result.user).toEqual(buildUser());
    expect(result.capabilities).toEqual(buildCapabilities({ executor: true }));
  });

  it('returns a query client that already holds the user and capabilities', async () => {
    server.use(
      ...authHandlers({ user: buildUser(), capabilities: { executor: true } })
    );

    const { queryClient } = await requireCapability(freshRequest(), 'executor');

    expect(queryClient.getQueryData(userQueryKey)).toEqual(buildUser());
    expect(queryClient.getQueryData(capabilitiesQueryKey)).toEqual(
      buildCapabilities({ executor: true })
    );
  });

  it("forwards the visitor's cookie to both lookups", async () => {
    const cookies: { me?: string | null; capabilities?: string | null } = {};
    server.use(
      http.get('/api/auth/me', ({ request, response }) => {
        cookies.me = request.headers.get('cookie');
        return response(200).json(buildUser());
      }),
      http.get('/api/auth/capabilities', ({ request, response }) => {
        cookies.capabilities = request.headers.get('cookie');
        return response(200).json(buildCapabilities({ executor: true }));
      })
    );

    await requireCapability(freshRequest(), 'executor');

    expect(cookies).toEqual({
      me: 'mism_session=ada',
      capabilities: 'mism_session=ada',
    });
  });

  it('rejects with the ApiError when the capabilities lookup fails', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response(200).json(buildUser())
      ),
      http.get('/api/auth/capabilities', ({ response }) =>
        response.untyped(
          errorResponse(500, {
            code: 'upstream_unavailable',
            detail: 'Upstream down',
          })
        )
      )
    );

    const thrown = await requireCapability(freshRequest(), 'executor').catch(
      (error: unknown) => error
    );

    expect(thrown).toBeInstanceOf(ApiError);
    expect(thrown).toMatchObject({ status: 500 });
  });

  it("shares the root loader's lookups for the same request", async () => {
    const lookups = { me: 0, capabilities: 0 };
    server.use(
      http.get('/api/auth/me', ({ response }) => {
        lookups.me += 1;
        return response(200).json(buildUser());
      }),
      http.get('/api/auth/capabilities', ({ response }) => {
        lookups.capabilities += 1;
        return response(200).json(buildCapabilities({ executor: true }));
      })
    );
    const request = freshRequest();
    const queryClient = new QueryClient();
    const client = serverApiClient(request);

    await Promise.all([
      prefetchUser(queryClient, client, request),
      prefetchCapabilities(queryClient, client, request),
      requireCapability(request, 'executor'),
    ]);

    expect(lookups).toEqual({ me: 1, capabilities: 1 });
  });
});
