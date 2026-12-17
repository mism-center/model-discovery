import { describe, expect, it } from 'vitest';

import { ApiError } from '~/api/client/errors';
import {
  deleteModel,
  getModel,
  getModelAnnotationPackage,
  listModels,
  reviewModelContainerImage,
  reviewModelMetadata,
  submitModelContainerImage,
} from '~/api/endpoints/models';
import {
  buildErrorResponse,
  buildModelDetail,
  buildModelListItem,
  buildModelListResponse,
  buildRegisterModelResponse,
} from '~/test/factories';
import { http, server } from '~/test/server';

function recordListQueries() {
  const seen: Record<string, string>[] = [];
  const LIST = buildModelListResponse([buildModelListItem()]);
  server.use(
    http.get('/api/v1/models', ({ request, response }) => {
      seen.push(Object.fromEntries(new URL(request.url).searchParams));
      return response(200).json(LIST);
    })
  );
  return { seen, LIST };
}

describe('listModels', () => {
  it('lists up to 100 models with no filters by default', async () => {
    const { seen, LIST } = recordListQueries();

    const result = await listModels();

    expect(seen).toEqual([{ limit: '100' }]);
    expect(result).toEqual(LIST);
  });

  it('sends each filter it is given', async () => {
    const { seen } = recordListQueries();

    await listModels({
      registration_status: 'pending_review',
      owner: 'user-1',
      image_review_status: 'pending_image_check',
    });

    expect(seen).toEqual([
      {
        registration_status: 'pending_review',
        owner: 'user-1',
        image_review_status: 'pending_image_check',
        limit: '100',
      },
    ]);
  });

  it('leaves out filters given as empty strings', async () => {
    const { seen } = recordListQueries();

    await listModels({
      registration_status: '',
      owner: '',
      image_review_status: '',
    });

    expect(seen).toEqual([{ limit: '100' }]);
  });
});

describe('getModel', () => {
  it("fetches one model's detail by id", async () => {
    const ids: string[] = [];
    const DETAIL = buildModelDetail({ id: 'model-7', name: 'Sepsis ABM' });
    server.use(
      http.get('/api/v1/models/{model_id}', ({ params, response }) => {
        ids.push(params.model_id);
        return response(200).json(DETAIL);
      })
    );

    const result = await getModel('model-7');

    expect(ids).toEqual(['model-7']);
    expect(result).toEqual(DETAIL);
  });
});

describe('deleteModel', () => {
  it('deletes the model and resolves with nothing', async () => {
    const deleted: string[] = [];
    server.use(
      http.delete('/api/v1/models/{model_id}', ({ params, response }) => {
        deleted.push(params.model_id);
        return response(204).empty();
      })
    );

    const result = await deleteModel('model-7');

    expect(result).toBeUndefined();
    expect(deleted).toEqual(['model-7']);
  });

  it('rejects when the API refuses the delete', async () => {
    server.use(
      http.delete('/api/v1/models/{model_id}', ({ response }) =>
        response(401).json(
          buildErrorResponse({
            code: 'unauthenticated',
            detail: 'Sign in to delete models.',
          })
        )
      )
    );

    const error = await deleteModel('model-7').catch(
      (error_: unknown) => error_
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 401,
      message: 'Sign in to delete models.',
    });
  });
});

describe('getModelAnnotationPackage', () => {
  it("fetches the model's raw annotation package", async () => {
    const ids: string[] = [];
    const PACKAGE = {
      model_id: 'model-7',
      files: [{ filename: 'metadata.yaml', content: 'name: Sepsis ABM' }],
      warnings: [],
    };
    server.use(
      http.get(
        '/api/v1/models/{model_id}/metadata-package/raw',
        ({ params, response }) => {
          ids.push(params.model_id);
          return response(200).json(PACKAGE);
        }
      )
    );

    const result = await getModelAnnotationPackage('model-7');

    expect(ids).toEqual(['model-7']);
    expect(result).toEqual(PACKAGE);
  });
});

describe('reviewModelMetadata', () => {
  it('posts a metadata review decision to the review endpoint', async () => {
    const calls: Array<{ id: string; body: unknown }> = [];
    const REVIEWED = buildRegisterModelResponse({
      id: 'model-7',
      registration_status: 'rejected',
      metadata_rejection_reason: 'Missing license',
    });
    server.use(
      http.post(
        '/api/v1/models/{model_id}/review',
        async ({ params, request, response }) => {
          calls.push({ id: params.model_id, body: await request.json() });
          return response(200).json(REVIEWED);
        }
      )
    );

    const result = await reviewModelMetadata('model-7', {
      approve: false,
      reason: 'Missing license',
    });

    expect(calls).toEqual([
      { id: 'model-7', body: { approve: false, reason: 'Missing license' } },
    ]);
    expect(result).toEqual(REVIEWED);
  });
});

describe('submitModelContainerImage', () => {
  it('posts a container image for review to the image endpoint', async () => {
    const calls: Array<{ id: string; body: unknown }> = [];
    const SUBMITTED = buildRegisterModelResponse({
      id: 'model-7',
      image_review_status: 'pending_image_check',
    });
    server.use(
      http.post(
        '/api/v1/models/{model_id}/image',
        async ({ params, request, response }) => {
          calls.push({ id: params.model_id, body: await request.json() });
          return response(200).json(SUBMITTED);
        }
      )
    );
    const image = {
      kind: 'docker',
      file: 'Dockerfile',
      image_name: 'ghcr.io/mism/sepsis:1.0.0',
      registry: 'ghcr.io',
    };

    const result = await submitModelContainerImage('model-7', image);

    expect(calls).toEqual([{ id: 'model-7', body: image }]);
    expect(result).toEqual(SUBMITTED);
  });
});

describe('reviewModelContainerImage', () => {
  it('posts an image review decision to the image-review endpoint', async () => {
    const calls: Array<{ id: string; body: unknown }> = [];
    const IMAGE_APPROVED = buildRegisterModelResponse({
      id: 'model-7',
      image_review_status: 'approved',
    });
    server.use(
      http.post(
        '/api/v1/models/{model_id}/image-review',
        async ({ params, request, response }) => {
          calls.push({ id: params.model_id, body: await request.json() });
          return response(200).json(IMAGE_APPROVED);
        }
      )
    );

    const result = await reviewModelContainerImage('model-7', {
      approve: true,
      reason: '',
    });

    expect(calls).toEqual([
      { id: 'model-7', body: { approve: true, reason: '' } },
    ]);
    expect(result).toEqual(IMAGE_APPROVED);
  });
});
