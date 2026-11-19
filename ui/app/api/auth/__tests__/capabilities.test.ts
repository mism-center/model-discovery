import { HttpResponse } from 'msw/http';
import { describe, expect, it } from 'vitest';

import { ApiError } from '~/api/client/errors';
import { buildCapabilities, buildErrorResponse } from '~/test/factories';
import { http, server } from '~/test/server';
import { fetchCapabilities } from '../capabilities';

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
          HttpResponse.json(
            buildErrorResponse({
              code: 'upstream_unavailable',
              detail: 'Upstream down',
            }),
            { status: 500 }
          )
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
});
