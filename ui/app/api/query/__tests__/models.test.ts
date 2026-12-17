import { QueryClient, type FetchQueryOptions } from '@tanstack/react-query';

import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '~/api/client/errors';
import { serverApiClient } from '~/api/client/server-client';
import {
  imageReviewQueueModelsQueryOptions,
  modelAnnotationPackageQueryOptions,
  modelDetailQueryOptions,
  modelKeys,
  pendingReviewModelsQueryOptions,
} from '~/api/query/models';
import { deferred } from '~/test/deferred';
import {
  buildModelDetail,
  buildModelListItem,
  buildModelListResponse,
} from '~/test/factories';
import { errorResponse, http, server, TEST_ORIGIN } from '~/test/server';

function bareClient() {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retryDelay: 0 } },
  });
}

function ssrClient() {
  return serverApiClient(
    new Request(TEST_ORIGIN, { headers: { cookie: 'mism_session=abc' } })
  );
}

function recordCookies(cookies: Array<string | null>) {
  server.use(
    http.get('/api/v1/models/{model_id}', ({ request, response }) => {
      cookies.push(request.headers.get('cookie'));
      return response(200).json(buildModelDetail());
    }),
    http.get(
      '/api/v1/models/{model_id}/metadata-package/raw',
      ({ request, response }) => {
        cookies.push(request.headers.get('cookie'));
        return response(200).json({ model_id: 'model-7', files: [] });
      }
    ),
    http.get('/api/v1/models', ({ request, response }) => {
      cookies.push(request.headers.get('cookie'));
      return response(200).json(buildModelListResponse());
    })
  );
}

function holdOpen() {
  const received = deferred();
  const release = deferred();
  const state = { aborted: false };
  const hold = async (signal: AbortSignal) => {
    received.resolve();
    await Promise.race([
      new Promise<void>((resolve) => {
        signal.addEventListener('abort', () => {
          state.aborted = true;
          resolve();
        });
      }),
      release.promise,
    ]);
  };
  server.use(
    http.get('/api/v1/models/{model_id}', async ({ request, response }) => {
      await hold(request.signal);
      return response(200).json(buildModelDetail());
    }),
    http.get(
      '/api/v1/models/{model_id}/metadata-package/raw',
      async ({ request, response }) => {
        await hold(request.signal);
        return response(200).json({ model_id: 'model-7', files: [] });
      }
    ),
    http.get('/api/v1/models', async ({ request, response }) => {
      await hold(request.signal);
      return response(200).json(buildModelListResponse());
    })
  );
  return { received, release, state };
}

function countPackageRequests(
  counter: { requests: number },
  status: number,
  error: Parameters<typeof errorResponse>[1]
) {
  server.use(
    http.get(
      '/api/v1/models/{model_id}/metadata-package/raw',
      ({ response }) => {
        counter.requests += 1;
        return response.untyped(errorResponse(status, error));
      }
    )
  );
}

function entry<T>(options: FetchQueryOptions<T>) {
  return {
    queryKey: options.queryKey,
    fetch: (client: QueryClient) => client.fetchQuery(options),
  };
}

type Entry = ReturnType<typeof entry>;

async function cancelOnceReceived(
  { queryKey, fetch }: Entry,
  received: Promise<void>
) {
  const client = bareClient();
  const pending = fetch(client).catch(() => {});
  await received;
  await client.cancelQueries({ queryKey });
  return pending;
}

describe('modelDetailQueryOptions', () => {
  it('fetches the model and caches it under modelKeys.detail', async () => {
    const ids: string[] = [];
    const DETAIL = buildModelDetail({ id: 'model-7' });
    server.use(
      http.get('/api/v1/models/{model_id}', ({ params, response }) => {
        ids.push(params.model_id);
        return response(200).json(DETAIL);
      })
    );
    const client = bareClient();

    await client.fetchQuery(modelDetailQueryOptions('model-7'));

    expect(ids).toEqual(['model-7']);
    expect(client.getQueryData(modelKeys.detail('model-7'))).toEqual(DETAIL);
  });
});

describe('pendingReviewModelsQueryOptions', () => {
  it('lists models pending metadata review under modelKeys.pendingReview', async () => {
    const seen: Record<string, string>[] = [];
    const QUEUE = buildModelListResponse([
      buildModelListItem({ registration_status: 'pending_review' }),
    ]);
    server.use(
      http.get('/api/v1/models', ({ request, response }) => {
        seen.push(Object.fromEntries(new URL(request.url).searchParams));
        return response(200).json(QUEUE);
      })
    );
    const client = bareClient();

    await client.fetchQuery(pendingReviewModelsQueryOptions());

    expect(seen).toEqual([
      { registration_status: 'pending_review', limit: '100' },
    ]);
    expect(client.getQueryData(modelKeys.pendingReview())).toEqual(QUEUE);
  });
});

describe('imageReviewQueueModelsQueryOptions', () => {
  it('lists models awaiting image review under its own key', async () => {
    const seen: Record<string, string>[] = [];
    const QUEUE = buildModelListResponse([
      buildModelListItem({ image_review_status: 'pending_image_check' }),
    ]);
    server.use(
      http.get('/api/v1/models', ({ request, response }) => {
        seen.push(Object.fromEntries(new URL(request.url).searchParams));
        return response(200).json(QUEUE);
      })
    );
    const client = bareClient();

    await client.fetchQuery(imageReviewQueueModelsQueryOptions());

    expect(seen).toEqual([
      { image_review_status: 'pending_image_check', limit: '100' },
    ]);
    expect(client.getQueryData(modelKeys.imageReviewQueue())).toEqual(QUEUE);
    expect(client.getQueryData(modelKeys.pendingReview())).toBeUndefined();
  });
});

describe('modelAnnotationPackageQueryOptions', () => {
  it('retries a missing annotation package four times before failing', async () => {
    const counter = { requests: 0 };
    countPackageRequests(counter, 404, {
      code: 'not_found',
      detail: 'Metadata package not found',
    });
    const client = bareClient();

    const error = await client
      .fetchQuery(modelAnnotationPackageQueryOptions('model-7'))
      .catch((error_: unknown) => error_);

    expect(counter.requests).toBe(5);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404 });
  });

  it('retries any other annotation-package failure only once', async () => {
    const counter = { requests: 0 };
    countPackageRequests(counter, 500, {});
    const client = bareClient();

    const error = await client
      .fetchQuery(modelAnnotationPackageQueryOptions('model-7'))
      .catch((error_: unknown) => error_);

    expect(counter.requests).toBe(2);
    expect(error).toMatchObject({ status: 500 });
  });
});

describe('model query factories', () => {
  it.each<[string, (client: ReturnType<typeof ssrClient>) => Promise<unknown>]>(
    [
      [
        'modelDetailQueryOptions',
        (c) => bareClient().fetchQuery(modelDetailQueryOptions('model-7', c)),
      ],
      [
        'modelAnnotationPackageQueryOptions',
        (c) =>
          bareClient().fetchQuery(
            modelAnnotationPackageQueryOptions('model-7', c)
          ),
      ],
      [
        'pendingReviewModelsQueryOptions',
        (c) => bareClient().fetchQuery(pendingReviewModelsQueryOptions(c)),
      ],
      [
        'imageReviewQueueModelsQueryOptions',
        (c) => bareClient().fetchQuery(imageReviewQueueModelsQueryOptions(c)),
      ],
    ]
  )('%s fetches through the SSR client it is given', async (_name, run) => {
    const cookies: Array<string | null> = [];
    recordCookies(cookies);

    await run(ssrClient());

    expect(cookies).toEqual(['mism_session=abc']);
  });

  it.each<[string, () => Entry]>([
    [
      'modelDetailQueryOptions',
      () => entry(modelDetailQueryOptions('model-7')),
    ],
    [
      'modelAnnotationPackageQueryOptions',
      () => entry(modelAnnotationPackageQueryOptions('model-7')),
    ],
    [
      'pendingReviewModelsQueryOptions',
      () => entry(pendingReviewModelsQueryOptions()),
    ],
    [
      'imageReviewQueueModelsQueryOptions',
      () => entry(imageReviewQueueModelsQueryOptions()),
    ],
  ])(
    '%s aborts its request when the query is cancelled',
    async (_name, target) => {
      const { received, release, state } = holdOpen();

      const pending = cancelOnceReceived(target(), received.promise);

      await vi.waitFor(() => {
        expect(state.aborted).toBe(true);
      });
      release.resolve();
      await pending;
    }
  );
});
