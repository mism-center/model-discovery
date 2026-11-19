import {
  QueryClient,
  hydrate,
  type DehydratedState,
} from '@tanstack/react-query';
import { HttpResponse } from 'msw/http';
import type { ShouldRevalidateFunctionArgs } from 'react-router';
import { describe, expect, it } from 'vitest';

import { modelDetailQueryOptions } from '~/api/query/models';
import { modelRunsQueryOptions } from '~/api/query/runs';
import { resourceFilesQueryOptions } from '~/api/query/resources';
import { loader as rootLoader } from '~/root';
import {
  buildCapabilities,
  buildErrorResponse,
  buildModelDetail,
  buildResourceFile,
  buildResourceSummary,
  buildRun,
  buildUser,
} from '~/test/factories';
import { TEST_ORIGIN, http, server } from '~/test/server';
import { loader, meta, shouldRevalidate } from '../model-details';

type LoaderArgs = Parameters<typeof loader>[0];
type LoaderData = Awaited<ReturnType<typeof loader>>['data'];

const FILES = {
  resource_id: 'model-1',
  location_uri: 'irods://mism/models/model-1',
  files: [buildResourceFile()],
  total: 1,
};

const RUNS = {
  model: buildResourceSummary(),
  runs: [{ run: buildRun({ status: 'completed' }) }],
  total: 1,
};

const DOCUMENT = { 'sec-fetch-mode': 'navigate' };
const NAVIGATION = { 'sec-fetch-mode': 'cors' };

function loaderArgs(
  path: string,
  {
    params = { id: 'model-1' },
    headers,
  }: { params?: { id: string }; headers?: Record<string, string> } = {}
): LoaderArgs {
  return {
    request: new Request(new URL(path, TEST_ORIGIN), { headers }),
    params,
    context: {},
    unstable_pattern: '/models/:id',
  };
}

function hydrated(state: DehydratedState): QueryClient {
  const client = new QueryClient();
  hydrate(client, state);
  return client;
}

function metaArgs(data?: LoaderData) {
  return { data, loaderData: data } as Parameters<typeof meta>[0];
}

function revalidateArgs(
  from: string,
  to: string,
  defaultShouldRevalidate: boolean
): ShouldRevalidateFunctionArgs {
  return {
    currentUrl: new URL(from, TEST_ORIGIN),
    nextUrl: new URL(to, TEST_ORIGIN),
    currentParams: {},
    nextParams: {},
    defaultShouldRevalidate,
  };
}

const baseData: LoaderData = {
  dehydratedState: { mutations: [], queries: [] },
  modelId: 'model-1',
  modelName: 'HIV Latency Model',
  notFound: false,
};

const modelOk = () =>
  http.get('/api/v1/models/{model_id}', ({ response }) =>
    response(200).json(buildModelDetail())
  );
const filesOk = () =>
  http.get('/api/v1/resources/{resource_id}/files', ({ response }) =>
    response(200).json(FILES)
  );
const runsOk = () =>
  http.get('/api/v1/models/{model_id}/runs', ({ response }) =>
    response(200).json(RUNS)
  );
const meOk = () =>
  http.get('/api/auth/me', ({ response }) => response(200).json(buildUser()));
const meSignedOut = () =>
  http.get('/api/auth/me', ({ response }) =>
    response(401).json(buildErrorResponse({ code: 'unauthenticated' }))
  );
const notFound = () =>
  HttpResponse.json(
    buildErrorResponse({ code: 'not_found', detail: 'Model not found' }),
    { status: 404 }
  );
const serverError = () =>
  HttpResponse.json(buildErrorResponse(), { status: 500 });

describe('model-details loader', () => {
  it('loads the model named in the URL and answers 200 with its id and name', async () => {
    const requested: string[] = [];
    server.use(
      http.get('/api/v1/models/{model_id}', ({ params, response }) => {
        requested.push(params.model_id);
        return response(200).json(
          buildModelDetail({ id: 'model-42', name: 'HIV Latency Model' })
        );
      })
    );

    const result = await loader(
      loaderArgs('/models/model-42', {
        params: { id: 'model-42' },
        headers: NAVIGATION,
      })
    );

    expect(requested).toEqual(['model-42']);
    expect(result.init?.status).toBe(200);
    expect(result.data).toMatchObject({
      modelId: 'model-42',
      modelName: 'HIV Latency Model',
      notFound: false,
    });
  });

  it('hands the model to the page under the key ModelDetailsSection reads', async () => {
    const body = buildModelDetail({
      id: 'model-42',
      name: 'HIV Latency Model',
    });
    server.use(
      http.get('/api/v1/models/{model_id}', ({ response }) =>
        response(200).json(body)
      )
    );

    const { data: loaded } = await loader(
      loaderArgs('/models/model-42', {
        params: { id: 'model-42' },
        headers: NAVIGATION,
      })
    );
    const client = hydrated(loaded.dehydratedState);

    expect(
      client.getQueryData(modelDetailQueryOptions('model-42').queryKey)
    ).toEqual(body);
  });

  it('answers 404 with notFound for a model the API does not have', async () => {
    server.use(
      http.get('/api/v1/models/{model_id}', ({ response }) =>
        response.untyped(notFound())
      )
    );

    const result = await loader(
      loaderArgs('/models/missing', {
        params: { id: 'missing' },
        headers: NAVIGATION,
      })
    );

    expect(result.init?.status).toBe(404);
    expect(result.data.notFound).toBe(true);
    expect(result.data.modelName).toBeUndefined();
  });

  it('answers 200 without notFound when the model request fails for another reason', async () => {
    server.use(
      http.get('/api/v1/models/{model_id}', ({ response }) =>
        response.untyped(serverError())
      )
    );

    const result = await loader(
      loaderArgs('/models/model-1', { headers: NAVIGATION })
    );

    expect(result.init?.status).toBe(200);
    expect(result.data.notFound).toBe(false);
  });

  it('prefetches exactly the model, its files and its runs for a signed-in document request', async () => {
    server.use(meOk(), modelOk(), filesOk(), runsOk());

    const result = await loader(
      loaderArgs('/models/model-1', { headers: DOCUMENT })
    );
    const keys = result.data.dehydratedState.queries.map((q) => q.queryKey);
    const client = hydrated(result.data.dehydratedState);

    expect(keys).toHaveLength(3);
    expect(keys).toEqual(
      expect.arrayContaining([
        modelDetailQueryOptions('model-1').queryKey,
        resourceFilesQueryOptions('model-1').queryKey,
        modelRunsQueryOptions('model-1').queryKey,
      ])
    );
    expect(
      client.getQueryData(resourceFilesQueryOptions('model-1').queryKey)
    ).toEqual(FILES);
    expect(
      client.getQueryData(modelRunsQueryOptions('model-1').queryKey)
    ).toEqual(RUNS);
  });

  it('does not request run history for a signed-out visitor', async () => {
    server.use(meSignedOut(), modelOk(), filesOk());

    const result = await loader(
      loaderArgs('/models/model-1', { headers: DOCUMENT })
    );

    expect(result.init?.status).toBe(200);
    expect(
      hydrated(result.data.dehydratedState).getQueryData(
        modelRunsQueryOptions('model-1').queryKey
      )
    ).toBeUndefined();
  });

  it('treats a request without Sec-Fetch-Mode as a document request', async () => {
    let fileRequests = 0;
    server.use(
      meSignedOut(),
      modelOk(),
      http.get('/api/v1/resources/{resource_id}/files', ({ response }) => {
        fileRequests += 1;
        return response(200).json(FILES);
      })
    );

    const result = await loader(loaderArgs('/models/model-1'));

    expect(fileRequests).toBe(1);
    expect(
      hydrated(result.data.dehydratedState).getQueryData(
        resourceFilesQueryOptions('model-1').queryKey
      )
    ).toEqual(FILES);
  });

  it('fetches only the model on a client-side navigation', async () => {
    server.use(modelOk());

    const result = await loader(
      loaderArgs('/models/model-1', { headers: NAVIGATION })
    );

    expect(result.data.dehydratedState.queries.map((q) => q.queryKey)).toEqual([
      modelDetailQueryOptions('model-1').queryKey,
    ]);
  });

  it('still renders when the file listing fails on a document request', async () => {
    server.use(
      meSignedOut(),
      http.get('/api/v1/models/{model_id}', ({ response }) =>
        response(200).json(buildModelDetail({ name: 'HIV Latency Model' }))
      ),
      http.get('/api/v1/resources/{resource_id}/files', ({ response }) =>
        response.untyped(serverError())
      )
    );

    const result = await loader(
      loaderArgs('/models/model-1', { headers: DOCUMENT })
    );

    expect(result.init?.status).toBe(200);
    expect(result.data.modelName).toBe('HIV Latency Model');
    expect(
      hydrated(result.data.dehydratedState).getQueryState(
        resourceFilesQueryOptions('model-1').queryKey
      )
    ).toBeUndefined();
  });

  it('still renders when run history fails for a signed-in visitor', async () => {
    server.use(
      meOk(),
      modelOk(),
      filesOk(),
      http.get('/api/v1/models/{model_id}/runs', ({ response }) =>
        response.untyped(serverError())
      )
    );

    const result = await loader(
      loaderArgs('/models/model-1', { headers: DOCUMENT })
    );

    expect(result.init?.status).toBe(200);
    expect(
      hydrated(result.data.dehydratedState).getQueryState(
        modelRunsQueryOptions('model-1').queryKey
      )
    ).toBeUndefined();
  });

  it("forwards the visitor's cookie on every request it makes", async () => {
    const cookies: Record<string, string | null> = {};
    server.use(
      http.get('/api/auth/me', ({ request, response }) => {
        cookies.me = request.headers.get('cookie');
        return response(200).json(buildUser());
      }),
      http.get('/api/v1/models/{model_id}', ({ request, response }) => {
        cookies.model = request.headers.get('cookie');
        return response(200).json(buildModelDetail());
      }),
      http.get(
        '/api/v1/resources/{resource_id}/files',
        ({ request, response }) => {
          cookies.files = request.headers.get('cookie');
          return response(200).json(FILES);
        }
      ),
      http.get('/api/v1/models/{model_id}/runs', ({ request, response }) => {
        cookies.runs = request.headers.get('cookie');
        return response(200).json(RUNS);
      })
    );

    await loader(
      loaderArgs('/models/model-1', {
        headers: { ...DOCUMENT, cookie: 'mism_session=abc' },
      })
    );

    expect(cookies).toEqual({
      me: 'mism_session=abc',
      model: 'mism_session=abc',
      files: 'mism_session=abc',
      runs: 'mism_session=abc',
    });
  });

  it("shares root's /api/auth/me request for the same document request", async () => {
    let meRequests = 0;
    server.use(
      http.get('/api/auth/me', ({ response }) => {
        meRequests += 1;
        return response(200).json(buildUser());
      }),
      http.get('/api/auth/capabilities', ({ response }) =>
        response(200).json(buildCapabilities())
      ),
      modelOk(),
      filesOk(),
      runsOk()
    );
    const args = loaderArgs('/models/model-1', { headers: DOCUMENT });

    await Promise.all([
      rootLoader({
        request: args.request,
        params: {},
        context: {},
        unstable_pattern: '',
      }),
      loader(args),
    ]);

    expect(meRequests).toBe(1);
  });
});

describe('model-details meta', () => {
  it("titles the page with the model's name", () => {
    expect(
      meta(
        metaArgs({
          ...baseData,
          modelName: 'HIV Latency Model',
          notFound: false,
        })
      )
    ).toContainEqual({ title: 'HIV Latency Model | Model | MISM' });
  });

  it("titles a missing model 'Model not found'", () => {
    expect(
      meta(metaArgs({ ...baseData, modelName: undefined, notFound: true }))
    ).toContainEqual({ title: 'Model not found | MISM' });
  });

  it('uses the generic model title when the name is unknown', () => {
    expect(
      meta(metaArgs({ ...baseData, modelName: undefined, notFound: false }))
    ).toContainEqual({ title: 'Model | Multiscale Model Portal | MISM' });
  });

  it('uses the generic model title without loader data', () => {
    const tags = meta(metaArgs());

    expect(tags).toContainEqual({
      title: 'Model | Multiscale Model Portal | MISM',
    });
  });

  it('describes the page as model details', () => {
    expect(meta(metaArgs(baseData))).toContainEqual({
      name: 'description',
      content:
        'Multiscale Immune Systems Modeling - Multiscale Model Portal - Model details',
    });
  });
});

describe('model-details shouldRevalidate', () => {
  it('skips the loader when only the query string changes', () => {
    expect(
      shouldRevalidate(
        revalidateArgs('/models/model-1', '/models/model-1?section=files', true)
      )
    ).toBe(false);
  });

  it("defers to the router's default when moving to another model", () => {
    expect(
      shouldRevalidate(
        revalidateArgs('/models/model-1', '/models/model-2', true)
      )
    ).toBe(true);
    expect(
      shouldRevalidate(
        revalidateArgs('/models/model-1', '/models/model-2', false)
      )
    ).toBe(false);
  });
});
