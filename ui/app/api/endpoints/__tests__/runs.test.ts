import { describe, expect, it } from 'vitest';

import { ApiError } from '~/api/client/errors';
import {
  cancelRun,
  executeModelRun,
  isTerminalStatus,
  listModelRuns,
  listUserRuns,
} from '~/api/endpoints/runs';
import {
  buildModelRun,
  buildModelRunsResponse,
  buildRun,
  buildUserRun,
  buildUserRunsResponse,
} from '~/test/factories';
import { errorResponse, http, server } from '~/test/server';

function recordModelRunQueries() {
  const ids: string[] = [];
  const seen: Record<string, string>[] = [];
  const RUNS = buildModelRunsResponse([buildModelRun()]);
  server.use(
    http.get(
      '/api/v1/models/{model_id}/runs',
      ({ params, request, response }) => {
        ids.push(params.model_id);
        seen.push(Object.fromEntries(new URL(request.url).searchParams));
        return response(200).json(RUNS);
      }
    )
  );
  return { ids, seen, RUNS };
}

function recordUserRunQueries() {
  const seen: Record<string, string>[] = [];
  const RUNS = buildUserRunsResponse([buildUserRun()]);
  server.use(
    http.get('/api/v1/me/runs', ({ request, response }) => {
      seen.push(Object.fromEntries(new URL(request.url).searchParams));
      return response(200).json(RUNS);
    })
  );
  return { seen, RUNS };
}

describe('isTerminalStatus', () => {
  it.each([
    ['completed', true],
    ['failed', true],
    ['cancelled', true],
    ['registered', false],
    ['running', false],
  ])('treats %s as terminal: %s', (status, expected) => {
    expect(isTerminalStatus(status)).toBe(expected);
  });
});

describe('executeModelRun', () => {
  it("posts the launch request to the model's runs and resolves to the new run", async () => {
    const calls: Array<{ id: string; body: unknown }> = [];
    const STARTED = {
      id: 'run-9',
      model_id: 'model-1',
      model_version: '1.0.0',
      status: 'registered',
      created_at: '2026-01-01T00:00:00Z',
    };
    server.use(
      http.post(
        '/api/v1/models/{model_id}/runs',
        async ({ params, request, response }) => {
          calls.push({ id: params.model_id, body: await request.json() });
          return response(201).json(STARTED);
        }
      )
    );
    const launch = {
      notes: 'baseline',
      mode: 'batch' as const,
      entrypoint_index: 1,
      arguments: { steps: 100 },
      input_resource_ids: ['dataset-1'],
    };

    const result = await executeModelRun('model-1', launch);

    expect(calls).toEqual([{ id: 'model-1', body: launch }]);
    expect(result).toEqual(STARTED);
  });

  it("rejects with the API's sentence when a launch is refused", async () => {
    server.use(
      http.post('/api/v1/models/{model_id}/runs', ({ response }) =>
        response.untyped(
          errorResponse(409, {
            code: 'conflict',
            detail: 'This model has no approved container image.',
          })
        )
      )
    );

    const error = await executeModelRun('model-1', {
      notes: '',
      mode: 'batch',
    }).catch((error_: unknown) => error_);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 409,
      message: 'This model has no approved container image.',
    });
  });
});

describe('listModelRuns', () => {
  it("lists a model's runs without a status filter by default", async () => {
    const { ids, seen, RUNS } = recordModelRunQueries();

    const result = await listModelRuns('model-1');

    expect(ids).toEqual(['model-1']);
    expect(seen).toEqual([{}]);
    expect(result).toEqual(RUNS);
  });

  it("filters a model's runs by status when given one", async () => {
    const { seen } = recordModelRunQueries();

    await listModelRuns('model-1', { status: 'running' });

    expect(seen).toEqual([{ status: 'running' }]);
  });
});

describe('listUserRuns', () => {
  it("lists the signed-in user's runs without a status filter by default", async () => {
    const { seen, RUNS } = recordUserRunQueries();

    const result = await listUserRuns();

    expect(seen).toEqual([{}]);
    expect(result).toEqual(RUNS);
  });

  it("filters the user's runs by status when given one", async () => {
    const { seen } = recordUserRunQueries();

    await listUserRuns({ status: 'failed' });

    expect(seen).toEqual([{ status: 'failed' }]);
  });
});

describe('cancelRun', () => {
  it('cancels the run and resolves to its cancelled state', async () => {
    const ids: string[] = [];
    const CANCELLED = { run: buildRun({ status: 'cancelled' }) };
    server.use(
      http.delete('/api/v1/runs/{run_id}', ({ params, response }) => {
        ids.push(params.run_id);
        return response(200).json(CANCELLED);
      })
    );

    const result = await cancelRun('run-1');

    expect(ids).toEqual(['run-1']);
    expect(result).toEqual(CANCELLED);
  });
});
