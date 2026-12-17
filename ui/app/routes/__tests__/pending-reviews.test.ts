import { describe, expect, it } from 'vitest';

import { pendingReviewModelsQueryOptions } from '~/api/query/models';
import {
  buildErrorResponse,
  buildModelListItem,
  buildModelListResponse,
  buildUser,
} from '~/test/factories';
import { authHandlers, errorResponse, http, server } from '~/test/server';
import { hydrated, loaderArgs } from '~/test/route';
import { loader, meta } from '../pending-reviews';

const MODEL_LIST = buildModelListResponse([
  buildModelListItem({ registration_status: 'pending_review' }),
]);

const meOk = () =>
  http.get('/api/auth/me', ({ response }) => response(200).json(buildUser()));
const listOk = () =>
  http.get('/api/v1/models', ({ response }) => response(200).json(MODEL_LIST));

describe('pending-reviews loader', () => {
  it('sends a signed-out visitor to login with a return to Annotation Review', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response(401).json(buildErrorResponse({ code: 'unauthenticated' }))
      )
    );

    const thrown = await loader(
      loaderArgs<typeof loader>('/pending-reviews')
    ).catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(302);
    expect((thrown as Response).headers.get('Location')).toBe(
      '/api/auth/login?return_to_key=pending-reviews'
    );
  });

  it('prefetches the models awaiting metadata review under the key PendingReviewsSection reads', async () => {
    server.use(meOk(), listOk());

    const result = await loader(loaderArgs<typeof loader>('/pending-reviews'));

    expect(
      hydrated(result.dehydratedState).getQueryData(
        pendingReviewModelsQueryOptions().queryKey
      )
    ).toEqual(MODEL_LIST);
  });

  it('admits a signed-in user who holds no review capability', async () => {
    server.use(...authHandlers({ user: buildUser() }), listOk());

    const result = await loader(loaderArgs<typeof loader>('/pending-reviews'));

    expect(
      hydrated(result.dehydratedState).getQueryData(
        pendingReviewModelsQueryOptions().queryKey
      )
    ).toEqual(MODEL_LIST);
  });

  it("forwards the visitor's cookie to the queue request", async () => {
    const cookies: Array<string | null> = [];
    server.use(
      meOk(),
      http.get('/api/v1/models', ({ request, response }) => {
        cookies.push(request.headers.get('cookie'));
        return response(200).json(MODEL_LIST);
      })
    );

    await loader(
      loaderArgs<typeof loader>('/pending-reviews', {
        headers: { cookie: 'mism_session=abc' },
      })
    );

    expect(cookies).toEqual(['mism_session=abc']);
  });

  it('still renders when the queue request fails', async () => {
    server.use(
      meOk(),
      http.get('/api/v1/models', ({ response }) =>
        response.untyped(errorResponse(500))
      )
    );

    const result = await loader(loaderArgs<typeof loader>('/pending-reviews'));

    expect(
      hydrated(result.dehydratedState).getQueryState(
        pendingReviewModelsQueryOptions().queryKey
      )
    ).toBeUndefined();
  });
});

describe('pending-reviews meta', () => {
  it('sets the Annotation Review title and description', () => {
    expect(meta()).toEqual([
      { title: 'Annotation Review | Multiscale Model Portal | MISM' },
      {
        name: 'description',
        content:
          'Multiscale Immune Systems Modeling - Multiscale Model Portal - Models awaiting metadata review',
      },
    ]);
  });
});
