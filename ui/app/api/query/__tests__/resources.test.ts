import { QueryClient, type FetchQueryOptions } from '@tanstack/react-query';

import { HttpResponse } from 'msw/http';
import { describe, expect, it, vi } from 'vitest';

import { serverApiClient } from '~/api/client/server-client';
import {
  resourceFilesQueryOptions,
  resourceFileTextQueryOptions,
} from '~/api/query/resources';
import { deferred } from '~/test/deferred';
import {
  buildResourceFile,
  buildResourceFilesResponse,
} from '~/test/factories';
import { http, server, TEST_ORIGIN } from '~/test/server';

const TEXT_BY_FILE: Record<string, string> = {
  'a.txt': 'alpha',
  'b.txt': 'bravo',
};

function bareClient() {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retryDelay: 0 } },
  });
}

function serveTextByFile() {
  server.use(
    http.get(
      '/api/v1/resources/{resource_id}/download',
      ({ request, response }) => {
        const file = new URL(request.url).searchParams.get('file') ?? '';
        return response.untyped(HttpResponse.text(TEXT_BY_FILE[file]));
      }
    )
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
      '/api/v1/resources/{resource_id}/files',
      async ({ request, response }) => {
        await hold(request.signal);
        return response(200).json(buildResourceFilesResponse());
      }
    ),
    http.get(
      '/api/v1/resources/{resource_id}/download',
      async ({ request, response }) => {
        await hold(request.signal);
        return response.untyped(HttpResponse.text('alpha'));
      }
    )
  );
  return { received, release, state };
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

describe('resourceFilesQueryOptions', () => {
  it("lists a resource's files through the SSR client it is given", async () => {
    const ids: string[] = [];
    const cookies: Array<string | null> = [];
    const FILES = buildResourceFilesResponse([buildResourceFile()]);
    server.use(
      http.get(
        '/api/v1/resources/{resource_id}/files',
        ({ params, request, response }) => {
          ids.push(params.resource_id);
          cookies.push(request.headers.get('cookie'));
          return response(200).json(FILES);
        }
      )
    );
    const ssrClient = serverApiClient(
      new Request(TEST_ORIGIN, { headers: { cookie: 'mism_session=abc' } })
    );

    const result = await bareClient().fetchQuery(
      resourceFilesQueryOptions('model-1', ssrClient)
    );

    expect(ids).toEqual(['model-1']);
    expect(cookies).toEqual(['mism_session=abc']);
    expect(result).toEqual(FILES);
  });
});

describe('resourceFileTextQueryOptions', () => {
  it("caches each file's text separately", async () => {
    serveTextByFile();
    const client = bareClient();

    await client.fetchQuery(resourceFileTextQueryOptions('run-out-1', 'a.txt'));
    const second = await client.fetchQuery(
      resourceFileTextQueryOptions('run-out-1', 'b.txt')
    );

    expect(second).toBe('bravo');
  });

  it('serves cached file text for five minutes before refetching', async () => {
    const T = Date.parse('2026-03-01T12:00:00Z');
    vi.setSystemTime(T);
    let requests = 0;
    server.use(
      http.get('/api/v1/resources/{resource_id}/download', ({ response }) => {
        requests += 1;
        return response.untyped(HttpResponse.text('alpha'));
      })
    );
    const client = bareClient();
    const options = resourceFileTextQueryOptions('run-out-1', 'a.txt');

    await client.fetchQuery(options);
    vi.setSystemTime(T + 4 * 60_000 + 59_000);
    await client.fetchQuery(options);
    const within = requests;
    vi.setSystemTime(T + 5 * 60_000 + 1000);
    await client.fetchQuery(options);

    expect(within).toBe(1);
    expect(requests).toBe(2);
  });
});

describe('resource query factories', () => {
  it.each<[string, () => Entry]>([
    [
      'resourceFilesQueryOptions',
      () => entry(resourceFilesQueryOptions('model-1')),
    ],
    [
      'resourceFileTextQueryOptions',
      () => entry(resourceFileTextQueryOptions('run-out-1', 'a.txt')),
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
