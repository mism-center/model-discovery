import { QueryClient, dehydrate, type QueryKey } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { imageReviewQueueModelsQueryOptions } from '~/api/query/models';
import { buildUser } from '~/test/factories';
import { renderRoute } from '~/test/render';
import * as imageReviewRoute from '../image-review';

function dehydratedWith(entries: Array<[QueryKey, unknown]>) {
  const client = new QueryClient();
  for (const [key, value] of entries) client.setQueryData(key, value);
  return dehydrate(client);
}

describe('image-review route', () => {
  it("renders the image review queue from the loader's payload without fetching it", () => {
    const loaderData = {
      dehydratedState: dehydratedWith([
        [
          imageReviewQueueModelsQueryOptions().queryKey,
          { total: 0, results: [] },
        ],
      ]),
    } satisfies Awaited<ReturnType<typeof imageReviewRoute.loader>>;

    const { queryClient } = renderRoute(imageReviewRoute, {
      url: '/image-review',
      user: buildUser(),
      capabilities: { image_checker: true },
      loaderData,
    });

    expect(
      screen.getByRole('heading', {
        level: 3,
        name: 'No images awaiting review',
      })
    ).toBeInTheDocument();
    expect(queryClient.isFetching()).toBe(0);
  });
});
