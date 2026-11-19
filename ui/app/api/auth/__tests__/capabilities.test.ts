import createClient from 'openapi-fetch';
import { describe, expect, it } from 'vitest';

import { errorMiddleware } from '~/api/client/client';
import { ApiError } from '~/api/client/errors';
import type { paths } from '~/api/generated/schema';
import { fetchCapabilities } from '../capabilities';

function clientResponding(status: number, body: unknown) {
  const client = createClient<paths>({
    baseUrl: 'http://api.test',
    fetch: async () => Response.json(body, { status }),
  });
  client.use(errorMiddleware);
  return client;
}

describe('fetchCapabilities', () => {
  it('returns the granted capabilities', async () => {
    const granted = {
      uploader: true,
      upload_reviewer: false,
      image_checker: false,
      executor: true,
    };
    expect(await fetchCapabilities(clientResponding(200, granted))).toEqual(
      granted
    );
  });

  it('treats a 401 as holding no capabilities', async () => {
    expect(await fetchCapabilities(clientResponding(401, {}))).toEqual({
      uploader: false,
      upload_reviewer: false,
      image_checker: false,
      executor: false,
    });
  });

  it('rejects other failures with the gateway error detail', async () => {
    const client = clientResponding(500, {
      error: { code: 'upstream_unavailable', detail: 'Upstream down' },
    });
    const error = await fetchCapabilities(client).catch(
      (error_: unknown) => error_
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 500,
      code: 'upstream_unavailable',
      message: 'Upstream down',
    });
  });
});
