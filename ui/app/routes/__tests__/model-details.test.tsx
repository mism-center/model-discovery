import { QueryClient, dehydrate, type QueryKey } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { modelDetailQueryOptions } from '~/api/query/models';
import { resourceFilesQueryOptions } from '~/api/query/resources';
import { buildModelDetail, buildResourceFile } from '~/test/factories';
import { renderRoute } from '~/test/render';
import * as modelDetailsRoute from '../model-details';

function dehydratedWith(entries: Array<[QueryKey, unknown]>) {
  const client = new QueryClient();
  for (const [key, value] of entries) client.setQueryData(key, value);
  return dehydrate(client);
}

type LoaderData = Awaited<ReturnType<typeof modelDetailsRoute.loader>>['data'];

describe('model-details route', () => {
  it("renders the model from the loader's payload without fetching it", () => {
    const loaderData = {
      dehydratedState: dehydratedWith([
        [
          modelDetailQueryOptions('model-1').queryKey,
          buildModelDetail({ id: 'model-1', name: 'HIV Latency Model' }),
        ],
        [
          resourceFilesQueryOptions('model-1').queryKey,
          {
            resource_id: 'model-1',
            location_uri: 'irods://mism/models/model-1',
            files: [buildResourceFile()],
            total: 1,
          },
        ],
      ]),
      modelId: 'model-1',
      modelName: 'HIV Latency Model',
      notFound: false,
    } satisfies LoaderData;

    const { queryClient } = renderRoute(modelDetailsRoute, {
      url: '/models/model-1',
      path: '/models/:id',
      loaderData,
    });

    expect(
      screen.getByRole('heading', { level: 1, name: 'HIV Latency Model' })
    ).toBeInTheDocument();
    expect(queryClient.isFetching()).toBe(0);
  });
});
