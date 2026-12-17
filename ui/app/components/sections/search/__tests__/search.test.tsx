import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { buildSearchResponse, buildSearchResult } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import SearchSection from '../search';

const HERO = { level: 1, name: 'Find models & data across scales' } as const;

beforeEach(() => {
  server.use(
    http.post('/api/v1/search', async ({ request, response }) => {
      const body = await request.json();
      return response(200).json(
        buildSearchResponse(
          body.query === 'hiv'
            ? [buildSearchResult({ id: 'model-1', name: 'HIV Latency Model' })]
            : [buildSearchResult({ id: 'model-a', name: 'Alpha Model' })]
        )
      );
    })
  );
});

describe('SearchSection', () => {
  it("shows the search hero, the filters and the results for the URL's search", async () => {
    renderWithProviders(<SearchSection />, { url: '/search' });

    expect(screen.getByRole('heading', HERO)).toBeVisible();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Filters' })
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { level: 3, name: 'Alpha Model' })
    ).toBeInTheDocument();
  });

  it('searching from the hero replaces the results', async () => {
    const { user } = renderWithProviders(<SearchSection />, {
      url: '/search',
    });
    await screen.findByRole('heading', { level: 3, name: 'Alpha Model' });

    await user.type(
      screen.getByRole('textbox', {
        name: 'Search for keywords, ontology terms, or authors...',
      }),
      'hiv{Enter}'
    );

    expect(
      await screen.findByRole('heading', {
        level: 3,
        name: 'HIV Latency Model',
      })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 3, name: 'Alpha Model' })
    ).not.toBeInTheDocument();
  });
});
