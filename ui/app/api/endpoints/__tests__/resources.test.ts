import { HttpResponse } from 'msw/http';
import { describe, expect, it, vi } from 'vitest';

import {
  fetchResourceFileText,
  listResourceFiles,
  resourceDownloadUrl,
} from '~/api/endpoints/resources';
import {
  buildResourceFile,
  buildResourceFilesResponse,
} from '~/test/factories';
import { errorResponse, http, server } from '~/test/server';

function serveMissingFile() {
  server.use(
    http.get('/api/v1/resources/{resource_id}/download', ({ response }) =>
      response.untyped(
        errorResponse(404, { code: 'not_found', detail: 'File not found' })
      )
    )
  );
}

describe('listResourceFiles', () => {
  it("fetches a resource's file listing", async () => {
    const ids: string[] = [];
    const FILES = buildResourceFilesResponse(
      [buildResourceFile({ path: 'outputs/result.csv', name: 'result.csv' })],
      { resource_id: 'run-out-1' }
    );
    server.use(
      http.get(
        '/api/v1/resources/{resource_id}/files',
        ({ params, response }) => {
          ids.push(params.resource_id);
          return response(200).json(FILES);
        }
      )
    );

    const result = await listResourceFiles('run-out-1');

    expect(ids).toEqual(['run-out-1']);
    expect(result).toEqual(FILES);
  });
});

describe('resourceDownloadUrl', () => {
  it('returns a root-relative zip URL when there is no browser origin', () => {
    expect(resourceDownloadUrl('model-1')).toBe(
      '/api/v1/resources/model-1/download'
    );
  });

  it('encodes the resource id into the path', () => {
    expect(resourceDownloadUrl('a/b c')).toBe(
      '/api/v1/resources/a%2Fb%20c/download'
    );
  });

  it('names a single file in an encoded file parameter with no disposition', () => {
    expect(resourceDownloadUrl('model-1', 'outputs/result data.csv')).toBe(
      '/api/v1/resources/model-1/download?file=outputs%2Fresult+data.csv'
    );
  });

  it('asks for inline disposition when previewing a single file', () => {
    expect(
      resourceDownloadUrl('model-1', 'plots/fig.png', { inline: true })
    ).toBe(
      '/api/v1/resources/model-1/download?file=plots%2Ffig.png&disposition=inline'
    );
  });

  it('ignores inline for the whole-resource zip', () => {
    expect(resourceDownloadUrl('model-1', undefined, { inline: true })).toBe(
      '/api/v1/resources/model-1/download'
    );
  });

  it('returns an absolute URL on the current origin in the browser', () => {
    vi.stubGlobal('location', { origin: 'https://mism.example.org' });

    expect(resourceDownloadUrl('model-1', 'README.md')).toBe(
      'https://mism.example.org/api/v1/resources/model-1/download?file=README.md'
    );
  });
});

describe('fetchResourceFileText', () => {
  it("fetches the file's inline variant and resolves to its text", async () => {
    const ids: string[] = [];
    const queries: Record<string, string>[] = [];
    server.use(
      http.get(
        '/api/v1/resources/{resource_id}/download',
        ({ params, request, response }) => {
          ids.push(params.resource_id);
          queries.push(Object.fromEntries(new URL(request.url).searchParams));
          return response.untyped(HttpResponse.text('time,value 0,1'));
        }
      )
    );

    const text = await fetchResourceFileText('run-out-1', 'outputs/result.csv');

    expect(text).toBe('time,value 0,1');
    expect(ids).toEqual(['run-out-1']);
    expect(queries).toEqual([
      { file: 'outputs/result.csv', disposition: 'inline' },
    ]);
  });

  it('rejects instead of resolving an error body as file text', async () => {
    serveMissingFile();

    const pending = fetchResourceFileText('run-out-1', 'missing.txt');

    await expect(pending).rejects.toBeInstanceOf(Error);
  });
});
