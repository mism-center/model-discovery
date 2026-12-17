import { describe, expect, it } from 'vitest';

import { userRunsQueryOptions } from '~/api/query/runs';
import {
  buildErrorResponse,
  buildRun,
  buildUser,
  buildUserRun,
  buildUserRunsResponse,
} from '~/test/factories';
import { errorResponse, http, server } from '~/test/server';
import { hydrated, loaderArgs, revalidateArgs } from '~/test/route';
import { loader, meta, shouldRevalidate } from '../runs';

const USER_RUNS = buildUserRunsResponse([
  buildUserRun({ run: buildRun({ status: 'completed' }) }),
]);

const meOk = () =>
  http.get('/api/auth/me', ({ response }) => response(200).json(buildUser()));

describe('runs loader', () => {
  it('sends a signed-out visitor to login with a return to My Runs', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response(401).json(buildErrorResponse({ code: 'unauthenticated' }))
      )
    );

    const thrown = await loader(loaderArgs<typeof loader>('/runs')).catch(
      (error: unknown) => error
    );

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(302);
    expect((thrown as Response).headers.get('Location')).toBe(
      '/api/auth/login?return_to_key=runs'
    );
  });

  it("prefetches all of the user's runs under the key MyRunsSection reads, whatever the status filter", async () => {
    const statuses: Array<string | null> = [];
    server.use(
      meOk(),
      http.get('/api/v1/me/runs', ({ request, response }) => {
        statuses.push(new URL(request.url).searchParams.get('status'));
        return response(200).json(USER_RUNS);
      })
    );

    const result = await loader(
      loaderArgs<typeof loader>('/runs?status=failed')
    );

    expect(statuses).toEqual([null]);
    expect(
      hydrated(result.dehydratedState).getQueryData(
        userRunsQueryOptions().queryKey
      )
    ).toEqual(USER_RUNS);
  });

  it("forwards the visitor's cookie to the runs request", async () => {
    const cookies: Array<string | null> = [];
    server.use(
      meOk(),
      http.get('/api/v1/me/runs', ({ request, response }) => {
        cookies.push(request.headers.get('cookie'));
        return response(200).json(USER_RUNS);
      })
    );

    await loader(
      loaderArgs<typeof loader>('/runs', {
        headers: { cookie: 'mism_session=abc' },
      })
    );

    expect(cookies).toEqual(['mism_session=abc']);
  });

  it('still renders when the runs request fails', async () => {
    server.use(
      meOk(),
      http.get('/api/v1/me/runs', ({ response }) =>
        response.untyped(errorResponse(500))
      )
    );

    const result = await loader(loaderArgs<typeof loader>('/runs'));

    expect(
      hydrated(result.dehydratedState).getQueryState(
        userRunsQueryOptions().queryKey
      )
    ).toBeUndefined();
  });
});

describe('runs meta', () => {
  it('sets the My Runs title and description', () => {
    expect(meta()).toEqual([
      { title: 'My Runs | Multiscale Model Portal | MISM' },
      {
        name: 'description',
        content:
          'Multiscale Immune Systems Modeling - Multiscale Model Portal - Your model runs',
      },
    ]);
  });
});

describe('runs shouldRevalidate', () => {
  it('skips the loader when only the status filter changes', () => {
    expect(
      shouldRevalidate(revalidateArgs('/runs', '/runs?status=failed', true))
    ).toBe(false);
  });

  it("defers to the router's default when the pathname changes", () => {
    expect(shouldRevalidate(revalidateArgs('/runs', '/runs/', true))).toBe(
      true
    );
    expect(shouldRevalidate(revalidateArgs('/runs', '/runs/', false))).toBe(
      false
    );
  });
});
