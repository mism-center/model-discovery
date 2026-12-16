import { HttpResponse } from 'msw/http';
import { describe, expect, it } from 'vitest';

import { buildErrorResponse } from '~/test/factories';
import { TEST_ORIGIN, errorResponse, http, server } from '~/test/server';
import { apiClient } from '../client';
import { ApiError } from '../errors';

async function meFailure() {
  return apiClient.GET('/api/auth/me').catch((error: unknown) => error);
}

describe('apiClient', () => {
  it('passes a non-200 success response through without throwing', async () => {
    server.use(
      http.delete('/api/v1/models/{model_id}', ({ response }) =>
        response(204).empty()
      )
    );

    const { data, response } = await apiClient.DELETE(
      '/api/v1/models/{model_id}',
      { params: { path: { model_id: 'model-1' } } }
    );

    expect(response.status).toBe(204);
    expect(data).toBeUndefined();
  });

  it('turns a gateway error body into an ApiError with its code, detail, status, body and URL', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response.untyped(
          errorResponse(503, {
            code: 'upstream_unavailable',
            detail: 'Session store unavailable',
          })
        )
      )
    );

    const error = await meFailure();

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 503,
      code: 'upstream_unavailable',
      message: 'Session store unavailable',
      body: buildErrorResponse({
        code: 'upstream_unavailable',
        detail: 'Session store unavailable',
      }),
      url: `${TEST_ORIGIN}/api/auth/me`,
    });
  });

  it('prefers the nested error detail over a top-level message or detail', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response.untyped(
          HttpResponse.json(
            {
              error: { code: 'model_invalid', detail: 'Nested detail' },
              message: 'Top-level message',
              detail: 'Top-level detail',
            },
            { status: 400 }
          )
        )
      )
    );

    const error = await meFailure();

    expect(error).toMatchObject({
      message: 'Nested detail',
      code: 'model_invalid',
    });
  });

  it('uses the first message of a FastAPI validation error', async () => {
    server.use(
      http.get('/api/v1/models', ({ response }) =>
        response(422).json({
          detail: [
            {
              loc: ['query', 'limit'],
              msg: 'Input should be less than or equal to 100',
              type: 'less_than_equal',
            },
            {
              loc: ['query', 'offset'],
              msg: 'Input should be greater than or equal to 0',
              type: 'greater_than_equal',
            },
          ],
        })
      )
    );

    const error = await apiClient
      .GET('/api/v1/models', { params: { query: { limit: 1000 } } })
      .catch((error_: unknown) => error_);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 422,
      code: 'validation_error',
      message: 'Input should be less than or equal to 100',
    });
  });

  it('uses a top-level string detail', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response.untyped(
          HttpResponse.json({ detail: 'Not Found' }, { status: 404 })
        )
      )
    );

    const error = await meFailure();

    expect(error).toMatchObject({
      status: 404,
      code: 'not_found',
      message: 'Not Found',
    });
  });

  it('uses a top-level message', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response.untyped(
          HttpResponse.json({ message: 'Too many requests' }, { status: 429 })
        )
      )
    );

    const error = await meFailure();

    expect(error).toMatchObject({
      status: 429,
      code: 'client_error',
      message: 'Too many requests',
    });
  });

  it('derives the code from the status when the nested code is empty', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response.untyped(
          errorResponse(409, {
            code: '',
            detail: 'A model with that name already exists',
          })
        )
      )
    );

    const error = await meFailure();

    expect(error).toMatchObject({
      code: 'client_error',
      message: 'A model with that name already exists',
    });
  });

  it('ignores nested code and detail values that are not strings', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response.untyped(
          HttpResponse.json(
            { error: { code: 409, detail: { reason: 'duplicate_name' } } },
            { status: 409 }
          )
        )
      )
    );

    const error = await meFailure();

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 409,
      code: 'client_error',
      message: 'HTTP 409',
    });
  });

  it.each([[{}], [{ error: null }], [{ error: 'invalid_token' }], [null]])(
    'falls back to HTTP <status> when a JSON error body carries no message (%j)',
    async (body) => {
      server.use(
        http.get('/api/auth/me', ({ response }) =>
          response.untyped(HttpResponse.json(body, { status: 500 }))
        )
      );

      const error = await meFailure();

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 500,
        code: 'server_error',
        message: 'HTTP 500',
        body,
      });
    }
  );

  it('falls back to HTTP <status> and keeps the raw text for a non-JSON error page', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response.untyped(
          new HttpResponse('<html><body>502 Bad Gateway</body></html>', {
            status: 502,
            headers: { 'Content-Type': 'text/html' },
          })
        )
      )
    );

    const error = await meFailure();

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 502,
      code: 'server_error',
      message: 'HTTP 502',
      body: '<html><body>502 Bad Gateway</body></html>',
    });
  });

  it('still throws an ApiError when a JSON error body is malformed', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response.untyped(
          new HttpResponse('{"error": ', {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          })
        )
      )
    );

    const error = await meFailure();

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 500,
      code: 'server_error',
      message: 'HTTP 500',
      body: '{"error": ',
    });
  });
});
