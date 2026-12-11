import type { Client } from 'openapi-fetch';

import type { components, paths } from '~/api/generated/schema';
import { apiClient } from '~/api/client/client';

type ApiClientType = Client<paths>;

export type ExecuteRunRequest = components['schemas']['ExecuteRunRequest'];
export type ExecuteRunResponse = components['schemas']['ExecuteRunResponse'];
export type ModelRunDetailsResponse =
  components['schemas']['ModelRunDetailsResponse'];
export type ModelRunDetailItem = components['schemas']['ModelRunDetailItem'];
export type RunDetailResponse = components['schemas']['RunDetailResponse'];
export type RunDetailItem = components['schemas']['RunDetailItem'];
export type RunStatus = components['schemas']['RunStatus'];
export type ResourceSummaryItem = components['schemas']['ResourceSummaryItem'];
export type UserRunsResponse = components['schemas']['UserRunsResponse'];
export type UserRunItem = components['schemas']['UserRunItem'];

/**
 * The subset of a model the launch affordances (RunControls / RunModelModal)
 * actually read. `ModelDetailResponse`, a search result's `run` (with the
 * record's id and name) and a run's `ResourceSummaryItem` all satisfy it, so
 * any of them can drive a launch without coupling the components to one shape.
 */
/**
 * The subset of a model the launch flow needs.
 *
 * `entry_points` is required, not incidental: the run modal lets the user pick
 * one, so narrowing this type without it silently breaks launching from search.
 *
 * `can_execute` is the server-authoritative OpenFGA answer for whether the
 * requesting principal may run this model. Populated by the search and detail
 * endpoints via a batch check so the UI never needs to approximate it
 * client-side.
 */
export type RunnableModel = Pick<
  components['schemas']['ModelDetailResponse'],
  'id' | 'name' | 'execution_type' | 'io_spec' | 'entry_points' | 'can_execute'
> & {
  /**
   * Backs `RunModelModal`'s image-review blocking message (MISM-291).
   * Optional because a rerun's `ResourceSummaryItem` doesn't carry it.
   * `undefined` is treated the same as `'not_applicable'` — unknown, so don't
   * block on it.
   */
  image_review_status?: string;
  /**
   * Backs `RunModelModal`'s registration-review blocking message (MISM-291).
   * Optional because neither a search result's `run` nor a rerun's
   * `ResourceSummaryItem` carries it; the gateway only attaches `run` to
   * approved models, so there is nothing to block there. `undefined` is treated
   * as not blocked (best-effort); the server-side `validate_registration_approved`
   * check in `prepare_run` remains authoritative either way.
   */
  registration_status?: string;
};

export const TERMINAL_RUN_STATUSES: ReadonlySet<RunStatus> = new Set([
  'completed',
  'failed',
  'cancelled',
]);

export function isTerminalStatus(status: string): boolean {
  return TERMINAL_RUN_STATUSES.has(status as RunStatus);
}

export async function executeModelRun(
  modelId: string,
  body: ExecuteRunRequest,
  options: { signal?: AbortSignal } = {}
): Promise<ExecuteRunResponse> {
  const { data } = await apiClient.POST('/api/v1/models/{model_id}/runs', {
    params: { path: { model_id: modelId } },
    body,
    signal: options.signal,
  });
  return data as ExecuteRunResponse;
}

export async function listModelRuns(
  modelId: string,
  options: {
    status?: RunStatus;
    signal?: AbortSignal;
    client?: ApiClientType;
  } = {}
): Promise<ModelRunDetailsResponse> {
  const { data } = await (options.client ?? apiClient).GET(
    '/api/v1/models/{model_id}/runs',
    {
      params: {
        path: { model_id: modelId },
        query: options.status ? { status: options.status } : {},
      },
      signal: options.signal,
    }
  );
  return data as ModelRunDetailsResponse;
}

export async function listUserRuns(
  options: {
    status?: RunStatus;
    signal?: AbortSignal;
    client?: ApiClientType;
  } = {}
): Promise<UserRunsResponse> {
  const { data } = await (options.client ?? apiClient).GET('/api/v1/me/runs', {
    params: {
      query: options.status ? { status: options.status } : {},
    },
    signal: options.signal,
  });
  return data as UserRunsResponse;
}

export async function getRun(
  runId: string,
  options: { refresh?: boolean; signal?: AbortSignal } = {}
): Promise<RunDetailResponse> {
  const { data } = await apiClient.GET('/api/v1/runs/{run_id}', {
    params: {
      path: { run_id: runId },
      query: options.refresh === undefined ? {} : { refresh: options.refresh },
    },
    signal: options.signal,
  });
  return data as RunDetailResponse;
}

/**
 * Cancel (terminate) a run.
 */
export async function cancelRun(
  runId: string,
  options: { signal?: AbortSignal } = {}
): Promise<RunDetailResponse> {
  const { data } = await apiClient.DELETE('/api/v1/runs/{run_id}', {
    params: { path: { run_id: runId } },
    signal: options.signal,
  });
  return data as RunDetailResponse;
}
