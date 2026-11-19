import {
  QueryClient,
  hydrate,
  type DehydratedState,
} from '@tanstack/react-query';
import { HttpResponse } from 'msw/http';
import { describe, expect, it } from 'vitest';

import type { AuthCapabilities } from '~/api/auth/capabilities';
import { imageReviewQueueModelsQueryOptions } from '~/api/query/models';
import {
  buildCapabilities,
  buildErrorResponse,
  buildModelListItem,
  buildUser,
} from '~/test/factories';
import { TEST_ORIGIN, http, server } from '~/test/server';
import { loader, meta } from '../image-review';

const QUEUE = {
  total: 1,
  results: [buildModelListItem({ image_review_status: 'pending_image_check' })],
};

function loaderArgs(
  path: string,
  { headers }: { headers?: Record<string, string> } = {}
): Parameters<typeof loader>[0] {
  return {
    request: new Request(new URL(path, TEST_ORIGIN), { headers }),
    params: {},
    context: {},
    unstable_pattern: '/image-review',
  };
}

function hydrated(state: DehydratedState): QueryClient {
  const client = new QueryClient();
  hydrate(client, state);
  return client;
}

const meOk = () =>
  http.get('/api/auth/me', ({ response }) => response(200).json(buildUser()));
const capabilities = (overrides: Partial<AuthCapabilities>) =>
  http.get('/api/auth/capabilities', ({ response }) =>
    response(200).json(buildCapabilities(overrides))
  );
const queueOk = () =>
  http.get('/api/v1/models', ({ response }) => response(200).json(QUEUE));

describe('image-review loader', () => {
  it('sends a signed-out visitor to login with a return to Image Review', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response(401).json(buildErrorResponse({ code: 'unauthenticated' }))
      )
    );

    const thrown = await loader(loaderArgs('/image-review')).catch(
      (error: unknown) => error
    );

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(302);
    expect((thrown as Response).headers.get('Location')).toBe(
      '/api/auth/login?return_to_key=image-review'
    );
  });

  it('sends a signed-in user without image_checker home', async () => {
    server.use(
      meOk(),
      capabilities({ uploader: true, upload_reviewer: true, executor: true })
    );

    const thrown = await loader(loaderArgs('/image-review')).catch(
      (error: unknown) => error
    );

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(302);
    expect((thrown as Response).headers.get('Location')).toBe('/');
  });

  it('prefetches the image review queue for an image checker under the key ImageReviewSection reads', async () => {
    server.use(meOk(), capabilities({ image_checker: true }), queueOk());

    const result = await loader(loaderArgs('/image-review'));

    expect(
      hydrated(result.dehydratedState).getQueryData(
        imageReviewQueueModelsQueryOptions().queryKey
      )
    ).toEqual(QUEUE);
  });

  it("forwards the visitor's cookie to the queue request", async () => {
    const cookies: Array<string | null> = [];
    server.use(
      meOk(),
      capabilities({ image_checker: true }),
      http.get('/api/v1/models', ({ request, response }) => {
        cookies.push(request.headers.get('cookie'));
        return response(200).json(QUEUE);
      })
    );

    await loader(
      loaderArgs('/image-review', { headers: { cookie: 'mism_session=abc' } })
    );

    expect(cookies).toEqual(['mism_session=abc']);
  });

  it('still renders when the queue request fails', async () => {
    server.use(
      meOk(),
      capabilities({ image_checker: true }),
      http.get('/api/v1/models', ({ response }) =>
        response.untyped(
          HttpResponse.json(buildErrorResponse(), { status: 500 })
        )
      )
    );

    const result = await loader(loaderArgs('/image-review'));

    expect(
      hydrated(result.dehydratedState).getQueryState(
        imageReviewQueueModelsQueryOptions().queryKey
      )
    ).toBeUndefined();
  });
});

describe('image-review meta', () => {
  it('sets the Image Review title and description', () => {
    expect(meta()).toEqual([
      { title: 'Image Review | Multiscale Model Portal | MISM' },
      {
        name: 'description',
        content:
          'Multiscale Immune Systems Modeling - Multiscale Model Portal - Models awaiting container image review',
      },
    ]);
  });
});
