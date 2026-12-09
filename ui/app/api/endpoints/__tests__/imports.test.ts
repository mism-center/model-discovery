import { describe, expect, it } from 'vitest';

import { ApiError } from '~/api/client/errors';
import { importBioModelsModel } from '~/api/endpoints/imports';
import { buildErrorResponse } from '~/test/factories';
import { http, server } from '~/test/server';

describe('importBioModelsModel', () => {
  it('posts the BioModels accession as model_id and resolves to the new registry model', async () => {
    const bodies: unknown[] = [];
    const IMPORTED = {
      model_id: 'model-42',
      registration_status: 'annotating',
      source_identifier: 'BIOMD0000000663',
      files_extracted: 3,
      size_bytes: 20_480,
      annotation_started: true,
    };
    server.use(
      http.post('/api/v1/imports/biomodels', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(IMPORTED);
      })
    );

    const result = await importBioModelsModel('BIOMD0000000663');

    expect(bodies).toEqual([{ model_id: 'BIOMD0000000663' }]);
    expect(result).toEqual(IMPORTED);
  });

  it("rejects with the API's detail when the caller is signed out", async () => {
    server.use(
      http.post('/api/v1/imports/biomodels', ({ response }) =>
        response(401).json(
          buildErrorResponse({
            code: 'unauthenticated',
            detail: 'Sign in to import models.',
          })
        )
      )
    );

    const error = await importBioModelsModel('BIOMD0000000663').catch(
      (error_: unknown) => error_
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 401,
      message: 'Sign in to import models.',
    });
  });
});
