import { describe, expect, it } from 'vitest';

import { buildErrorResponse } from '~/test/factories';
import { TEST_ORIGIN } from '~/test/server';
import { ApiError } from '../errors';

describe('ApiError', () => {
  it.each([
    [0, 'network_error'],
    [399, 'unknown'],
    [400, 'client_error'],
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [422, 'validation_error'],
    [499, 'client_error'],
    [500, 'server_error'],
  ])(
    'derives code from the HTTP status when the server supplies none (%i -> %s)',
    (status, expectedCode) => {
      const error = new ApiError({ message: 'Request failed', status });

      expect(error.code).toBe(expectedCode);
    }
  );

  it('keeps a server-supplied code over the status-derived one', () => {
    const error = new ApiError({
      message: 'Model not found',
      status: 404,
      code: 'model_not_found',
    });

    expect(error.code).toBe('model_not_found');
  });

  it.each([
    [0, false, false, false, true],
    [400, false, false, true, false],
    [401, true, true, false, false],
    [403, false, true, false, false],
    [404, false, false, false, false],
    [422, false, false, true, false],
    [500, false, false, false, false],
  ])(
    'classifies a status as unauthenticated, auth, validation or network failure (%i)',
    (
      status,
      isUnauthenticated,
      isAuthError,
      isValidationError,
      isNetworkError
    ) => {
      const error = new ApiError({ message: 'x', status });

      expect({
        isUnauthenticated: error.isUnauthenticated,
        isAuthError: error.isAuthError,
        isValidationError: error.isValidationError,
        isNetworkError: error.isNetworkError,
      }).toEqual({
        isUnauthenticated,
        isAuthError,
        isValidationError,
        isNetworkError,
      });
    }
  );

  it('is an Error named ApiError that carries the fields it was built with', () => {
    const cause = new TypeError('fetch failed');
    const body = buildErrorResponse({
      code: 'upstream_unavailable',
      detail: 'Upstream down',
    });

    const error = new ApiError({
      message: 'Upstream down',
      status: 502,
      code: 'upstream_unavailable',
      body,
      url: `${TEST_ORIGIN}/api/v1/search`,
      cause,
    });

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.name).toBe('ApiError');
    expect(error.message).toBe('Upstream down');
    expect(error.status).toBe(502);
    expect(error.body).toEqual(body);
    expect(error.url).toBe(`${TEST_ORIGIN}/api/v1/search`);
    expect(error.cause).toBe(cause);
  });
});
