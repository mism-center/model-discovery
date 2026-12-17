import { describe, expect, it, vi } from 'vitest';

import { capabilitiesQueryKey } from '~/api/auth/capabilities';
import { userQueryKey } from '~/api/auth/user';
import { modelDetailQueryOptions } from '~/api/query/models';
import { createQueryClient, getQueryClient } from '~/api/query/query-client';
import {
  buildCapabilities,
  buildModelDetail,
  buildUser,
} from '~/test/factories';
import { errorResponse, http, server } from '~/test/server';

function seededClient() {
  const client = createQueryClient();
  client.setQueryData(userQueryKey, buildUser());
  client.setQueryData(
    capabilitiesQueryKey,
    buildCapabilities({ uploader: true, executor: true })
  );
  return client;
}

function failWith(status: number, code: string) {
  server.use(
    http.get('/api/v1/models/{model_id}', ({ response }) =>
      response.untyped(errorResponse(status, { code }))
    )
  );
}

describe('createQueryClient', () => {
  it('signs the session out when a data query gets a 401', async () => {
    const client = seededClient();
    failWith(401, 'unauthenticated');

    await client
      .fetchQuery({ ...modelDetailQueryOptions('model-1'), retry: false })
      .catch(() => {});

    expect(client.getQueryData(userQueryKey)).toBeNull();
    expect(client.getQueryData(capabilitiesQueryKey)).toEqual(
      buildCapabilities()
    );
  });

  it('keeps the session when a data query gets a 403', async () => {
    const client = seededClient();
    failWith(403, 'forbidden');

    await client
      .fetchQuery({ ...modelDetailQueryOptions('model-1'), retry: false })
      .catch(() => {});

    expect(client.getQueryData(userQueryKey)).toEqual(buildUser());
    expect(client.getQueryData(capabilitiesQueryKey)).toEqual(
      buildCapabilities({ uploader: true, executor: true })
    );
  });

  it('serves data fetched in the last 30 seconds from cache', async () => {
    const T = Date.parse('2026-03-01T12:00:00Z');
    vi.setSystemTime(T);
    let requests = 0;
    server.use(
      http.get('/api/v1/models/{model_id}', ({ response }) => {
        requests += 1;
        return response(200).json(buildModelDetail());
      })
    );
    const client = createQueryClient();

    await client.fetchQuery(modelDetailQueryOptions('model-1'));
    vi.setSystemTime(T + 29_000);
    await client.fetchQuery(modelDetailQueryOptions('model-1'));
    const within = requests;
    vi.setSystemTime(T + 31_000);
    await client.fetchQuery(modelDetailQueryOptions('model-1'));

    expect(within).toBe(1);
    expect(requests).toBe(2);
  });

  it('retries a failed query once', async () => {
    let requests = 0;
    server.use(
      http.get('/api/v1/models/{model_id}', ({ response }) => {
        requests += 1;
        return response.untyped(errorResponse(500));
      })
    );
    const client = createQueryClient();

    await client
      .fetchQuery({ ...modelDetailQueryOptions('model-1'), retryDelay: 0 })
      .catch(() => {});

    expect(requests).toBe(2);
  });

  it("doesn't refetch on window focus and keeps unused data for five minutes", () => {
    const defaults = createQueryClient().getDefaultOptions().queries;

    expect(defaults).toMatchObject({
      refetchOnWindowFocus: false,
      gcTime: 300_000,
    });
  });
});

describe('getQueryClient', () => {
  it('gives each server-side call its own client', () => {
    const first = getQueryClient();
    first.setQueryData(['models', 'detail', 'model-1'], buildModelDetail());
    const second = getQueryClient();

    expect(
      second.getQueryData(['models', 'detail', 'model-1'])
    ).toBeUndefined();
    expect(second.getDefaultOptions().queries?.staleTime).toBe(30_000);
  });

  it('reuses one client in the browser', async () => {
    vi.stubGlobal('window', {});
    vi.resetModules();
    const { getQueryClient: getBrowserQueryClient } =
      await import('../query-client');

    const first = getBrowserQueryClient();
    const second = getBrowserQueryClient();

    expect(second).toBe(first);
    expect(first.getDefaultOptions().queries?.staleTime).toBe(30_000);
  });
});
