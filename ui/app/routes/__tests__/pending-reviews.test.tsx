import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { pendingReviewModelsQueryOptions } from '~/api/query/models';
import { buildUser } from '~/test/factories';
import { renderRoute } from '~/test/render';
import { dehydratedWith } from '~/test/route';
import * as pendingReviewsRoute from '../pending-reviews';

describe('pending-reviews route', () => {
  it("renders the review queue from the loader's payload without fetching it", () => {
    const loaderData = {
      dehydratedState: dehydratedWith([
        [pendingReviewModelsQueryOptions().queryKey, { total: 0, results: [] }],
      ]),
    } satisfies Awaited<ReturnType<typeof pendingReviewsRoute.loader>>;

    const { queryClient } = renderRoute(pendingReviewsRoute, {
      url: '/pending-reviews',
      user: buildUser(),
      loaderData,
    });

    expect(
      screen.getByRole('heading', { level: 3, name: 'No annotation review' })
    ).toBeInTheDocument();
    expect(queryClient.isFetching()).toBe(0);
  });
});
