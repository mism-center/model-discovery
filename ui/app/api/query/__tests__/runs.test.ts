import { QueryClient } from '@tanstack/react-query';
import type { FetchQueryOptions, Query } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { serverApiClient } from '~/api/client/server-client';
import {
  modelRunsQueryOptions,
  runKeys,
  userRunsQueryOptions,
} from '~/api/query/runs';
import { deferred } from '~/test/deferred';
import {
  buildModelRun,
  buildModelRunsResponse,
  buildResourceSummary,
  buildRun,
  buildUserRun,
  buildUserRunsResponse,
} from '~/test/factories';
import { http, server, TEST_ORIGIN } from '~/test/server';

type Recorded = { cookie: string | null; query: Record<string, string> };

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

function pollInterval(
  options: {
    queryKey: readonly unknown[];
    refetchInterval?: unknown;
  },
  data?: unknown
) {
  const client = new QueryClient();
  if (data !== undefined) client.setQueryData(options.queryKey, data);
  const query = client
    .getQueryCache()
    .build(client, { queryKey: options.queryKey });
  const { refetchInterval } = options;
  if (typeof refetchInterval !== 'function') {
    throw new TypeError('expected a polling query');
  }
  return (refetchInterval as (query: Query) => number | false)(query);
}

function recordRuns(recorded: Recorded[]) {
  server.use(
    http.get('/api/v1/models/{model_id}/runs', ({ request, response }) => {
      recorded.push({
        cookie: request.headers.get('cookie'),
        query: Object.fromEntries(new URL(request.url).searchParams),
      });
      return response(200).json(buildModelRunsResponse());
    }),
    http.get('/api/v1/me/runs', ({ request, response }) => {
      recorded.push({
        cookie: request.headers.get('cookie'),
        query: Object.fromEntries(new URL(request.url).searchParams),
      });
      return response(200).json(buildUserRunsResponse());
    })
  );
}

const FAILED_RUN = buildRun({ id: 'run-2', status: 'failed' });
const USER_RUNS_BY_STATUS = {
  all: buildUserRunsResponse([
    buildUserRun(),
    buildUserRun({ run: FAILED_RUN }),
  ]),
  failed: buildUserRunsResponse([buildUserRun({ run: FAILED_RUN })]),
};

function serveUserRunsByStatus(seen: Record<string, string>[]) {
  server.use(
    http.get('/api/v1/me/runs', ({ request, response }) => {
      const query = Object.fromEntries(new URL(request.url).searchParams);
      seen.push(query);
      return response(200).json(
        query.status === 'failed'
          ? USER_RUNS_BY_STATUS.failed
          : USER_RUNS_BY_STATUS.all
      );
    })
  );
}

function countRunRequests(counter: { requests: number }) {
  server.use(
    http.get('/api/v1/models/{model_id}/runs', ({ response }) => {
      counter.requests += 1;
      return response(200).json(buildModelRunsResponse());
    }),
    http.get('/api/v1/me/runs', ({ response }) => {
      counter.requests += 1;
      return response(200).json(buildUserRunsResponse());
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
    http.get(
      '/api/v1/models/{model_id}/runs',
      async ({ request, response }) => {
        await hold(request.signal);
        return response(200).json(buildModelRunsResponse());
      }
    ),
    http.get('/api/v1/me/runs', async ({ request, response }) => {
      await hold(request.signal);
      return response(200).json(buildUserRunsResponse());
    })
  );
  return { received, release, state };
}

const STATUSES = ['completed', 'failed', 'cancelled'] as const;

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

describe('run list query factories', () => {
  it.each<[string, (client: ReturnType<typeof ssrClient>) => Promise<unknown>]>(
    [
      [
        'modelRunsQueryOptions',
        (c) => bareClient().fetchQuery(modelRunsQueryOptions('model-1', c)),
      ],
      [
        'userRunsQueryOptions',
        (c) => bareClient().fetchQuery(userRunsQueryOptions(undefined, c)),
      ],
    ]
  )(
    '%s lists runs through the SSR client it is given, unfiltered',
    async (_name, run) => {
      const recorded: Recorded[] = [];
      recordRuns(recorded);

      await run(ssrClient());

      expect(recorded).toEqual([{ cookie: 'mism_session=abc', query: {} }]);
    }
  );

  it('caches a status-filtered list apart from the unfiltered one', async () => {
    const seen: Record<string, string>[] = [];
    serveUserRunsByStatus(seen);
    const client = bareClient();

    await client.fetchQuery(userRunsQueryOptions('failed'));
    const all = await client.fetchQuery(userRunsQueryOptions());

    expect(seen).toEqual([{ status: 'failed' }, {}]);
    expect(all).toEqual(USER_RUNS_BY_STATUS.all);
  });

  it.each<[string, () => Entry]>([
    ['modelRunsQueryOptions', () => entry(modelRunsQueryOptions('model-1'))],
    ['userRunsQueryOptions', () => entry(userRunsQueryOptions())],
    [
      "userRunsQueryOptions('failed')",
      () => entry(userRunsQueryOptions('failed')),
    ],
  ])('%s refetches after runKeys.all is invalidated', async (_name, target) => {
    const counter = { requests: 0 };
    countRunRequests(counter);
    const client = bareClient();
    const { fetch } = target();

    await fetch(client);
    await fetch(client);
    const beforeInvalidation = counter.requests;
    await client.invalidateQueries({ queryKey: runKeys.all });
    await fetch(client);

    expect(beforeInvalidation).toBe(1);
    expect(counter.requests).toBe(2);
  });

  it.each([
    [
      'modelRunsQueryOptions',
      () => modelRunsQueryOptions('model-1'),
      buildModelRunsResponse([
        buildModelRun(),
        buildModelRun({ run: buildRun({ id: 'run-2', status: 'running' }) }),
      ]),
    ],
    [
      'userRunsQueryOptions',
      () => userRunsQueryOptions(),
      buildUserRunsResponse([
        buildUserRun(),
        buildUserRun({ run: buildRun({ id: 'run-2', status: 'registered' }) }),
      ]),
    ],
  ])(
    '%s polls every 5 seconds while any run is still active',
    (_name, options, data) => {
      expect(pollInterval(options(), data)).toBe(5000);
    }
  );

  it.each([
    [
      'modelRunsQueryOptions',
      () => modelRunsQueryOptions('model-1'),
      buildModelRunsResponse(
        STATUSES.map((status, index) =>
          buildModelRun({ run: buildRun({ id: `run-${index}`, status }) })
        )
      ),
    ],
    [
      'userRunsQueryOptions',
      () => userRunsQueryOptions(),
      buildUserRunsResponse(
        STATUSES.map((status, index) =>
          buildUserRun({ run: buildRun({ id: `run-${index}`, status }) })
        )
      ),
    ],
  ])('%s stops polling once every run is terminal', (_name, options, data) => {
    expect(pollInterval(options(), data)).toBe(false);
  });

  it("doesn't poll, or throw, when the response omits the runs list", () => {
    const data = { model: buildResourceSummary(), total: 0 };

    expect(pollInterval(modelRunsQueryOptions('model-1'), data)).toBe(false);
  });

  it.each([
    ['modelRunsQueryOptions', () => modelRunsQueryOptions('model-1')],
    ['userRunsQueryOptions', () => userRunsQueryOptions()],
  ])(
    "%s doesn't poll, or throw, before its first response arrives",
    (_name, options) => {
      expect(pollInterval(options())).toBe(false);
    }
  );

  it.each<[string, () => Entry]>([
    ['modelRunsQueryOptions', () => entry(modelRunsQueryOptions('model-1'))],
    ['userRunsQueryOptions', () => entry(userRunsQueryOptions())],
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
