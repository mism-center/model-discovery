import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { userRunsQueryOptions } from '~/api/query/runs';
import { buildUser } from '~/test/factories';
import { renderRoute } from '~/test/render';
import { dehydratedWith } from '~/test/route';
import * as runsRoute from '../runs';

describe('runs route', () => {
  it("renders the user's runs from the loader's payload without fetching them", () => {
    const loaderData = {
      dehydratedState: dehydratedWith([
        [userRunsQueryOptions().queryKey, { runs: [], total: 0 }],
      ]),
    } satisfies Awaited<ReturnType<typeof runsRoute.loader>>;

    const { queryClient } = renderRoute(runsRoute, {
      url: '/runs',
      user: buildUser(),
      loaderData,
    });

    expect(
      screen.getByRole('heading', {
        level: 3,
        name: "You haven't run any models yet",
      })
    ).toBeInTheDocument();
    expect(queryClient.isFetching()).toBe(0);
  });
});
