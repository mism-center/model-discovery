import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { SearchRequest } from '~/api';
import { SearchProvider } from '~/search/context/search-context';
import { buildSearchResponse, buildSearchResult } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { errorResponse, http, server } from '~/test/server';
import { SearchResults } from '../search-results';

const A = buildSearchResult({ id: 'model-1', name: 'HIV Latency Model' });
const B = buildSearchResult({ id: 'model-2', name: 'TB Granuloma Model' });

function serveSearch(response = buildSearchResponse()) {
  const bodies: SearchRequest[] = [];
  server.use(
    http.post('/api/v1/search', async ({ request, response: reply }) => {
      bodies.push(await request.json());
      return reply(200).json(response);
    })
  );
  return bodies;
}

function failSearch() {
  server.use(
    http.post('/api/v1/search', ({ response }) =>
      response.untyped(errorResponse(500))
    )
  );
}

function renderResults(url: string) {
  return renderWithProviders(
    <SearchProvider>
      <SearchResults />
    </SearchProvider>,
    { url }
  );
}

const modelHeading = (name: string) =>
  screen.findByRole('heading', { level: 3, name });

describe('SearchResults', () => {
  it('lists each result in the order the search returned them', async () => {
    serveSearch(buildSearchResponse([A, B]));
    renderResults('/search?q=hiv');

    await modelHeading('HIV Latency Model');

    expect(
      screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    ).toEqual(['HIV Latency Model', 'TB Granuloma Model']);
  });

  it("shows 'Search failed' with the service-unavailable copy and keeps the header when the search fails", async () => {
    failSearch();
    renderResults('/search?q=hiv');

    const alert = await screen.findByRole('alert');

    expect(
      within(alert).getByRole('heading', { name: 'Search failed' })
    ).toBeInTheDocument();
    expect(alert).toHaveTextContent(
      'The service is temporarily unavailable. Please try again in a moment.'
    );
    expect(
      within(alert).getByRole('button', { name: 'Try again' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Search Results' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: 'pagination navigation' })
    ).not.toBeInTheDocument();
  });

  it('Try again re-sends the search and shows the results once it succeeds', async () => {
    failSearch();
    const { user } = renderResults('/search?q=hiv');
    await screen.findByRole('alert');
    const bodies = serveSearch(buildSearchResponse([A]));

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    await modelHeading('HIV Latency Model');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(bodies).toHaveLength(1);
    expect(bodies[0].query).toBe('hiv');
  });

  it('shows no pagination when every result fits on one page', async () => {
    serveSearch(buildSearchResponse([A], { total: 25 }));
    renderResults('/search?q=hiv');

    await modelHeading('HIV Latency Model');

    expect(
      screen.queryByRole('navigation', { name: 'pagination navigation' })
    ).not.toBeInTheDocument();
  });

  it('rounds the page count up', async () => {
    serveSearch(buildSearchResponse([A], { total: 26 }));
    renderResults('/search?q=hiv');

    await screen.findByRole('navigation', { name: 'pagination navigation' });

    expect(
      screen.getByRole('button', { name: 'pagination item 2' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'pagination item 3' })
    ).not.toBeInTheDocument();
  });

  it('marks the page that the offset and limit in the URL point to', async () => {
    serveSearch(buildSearchResponse([A], { total: 100 }));
    renderResults('/search?q=hiv&limit=10&offset=30');

    await screen.findByRole('navigation', { name: 'pagination navigation' });

    expect(
      screen.getByRole('button', { name: 'pagination item 4 active' })
    ).toHaveAttribute('aria-current', 'true');
  });

  it('choosing a page sets the offset for that page and keeps the query', async () => {
    serveSearch(buildSearchResponse([A], { total: 100 }));
    const { user, location } = renderResults('/search?q=hiv&limit=10');

    await user.click(
      await screen.findByRole('button', { name: 'pagination item 3' })
    );

    await waitFor(() => {
      const params = new URLSearchParams(location().search);
      expect(params.get('offset')).toBe('20');
      expect(params.get('limit')).toBe('10');
      expect(params.get('q')).toBe('hiv');
    });
  });

  it('shows the Annotation Review section instead of the generic list for registration_status=pending_review', async () => {
    serveSearch(buildSearchResponse([A, B]));
    renderResults('/search?registration_status=pending_review');

    await modelHeading('TB Granuloma Model');

    expect(screen.getByText('Annotation Review')).toBeInTheDocument();
    expect(screen.getAllByText('Annotation Pending Review')).toHaveLength(2);
    expect(
      screen.getByRole('heading', { level: 3, name: 'HIV Latency Model' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Non-executable')).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Search Results' })
    ).toBeInTheDocument();
  });

  it('shows the Image Pending Review section instead of the generic list for image_review_status=pending_image_check', async () => {
    serveSearch(buildSearchResponse([A, B]));
    renderResults('/search?image_review_status=pending_image_check');

    await modelHeading('TB Granuloma Model');

    expect(screen.getAllByText('Image Pending Review')).toHaveLength(3);
    expect(screen.queryByText('Non-executable')).not.toBeInTheDocument();
    expect(screen.queryByText('Annotation Review')).not.toBeInTheDocument();
  });

  it.each([
    ['registration_status=pending_review', 'Annotation Review'],
    ['image_review_status=pending_image_check', 'Image Pending Review'],
  ])(
    'shows no section for %s when nothing is pending',
    async (filter, label) => {
      serveSearch(buildSearchResponse([]));
      renderResults(`/search?${filter}`);

      await screen.findByText(
        (_, element) => element?.textContent === 'Found 0 results'
      );

      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
  );

  it('keeps the generic list on the Datasets tab even with registration_status=pending_review', async () => {
    serveSearch(
      buildSearchResponse([
        buildSearchResult({
          id: 'dataset-1',
          name: 'CD4 Counts',
          resource_type: 'dataset',
        }),
      ])
    );
    renderResults('/search?type=dataset&registration_status=pending_review');

    await modelHeading('CD4 Counts');

    expect(screen.queryByText('Annotation Review')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Annotation Pending Review')
    ).not.toBeInTheDocument();
  });

  it('keeps the generic list for registration_status values other than pending_review', async () => {
    serveSearch(buildSearchResponse([A]));
    renderResults('/search?registration_status=approved');

    await modelHeading('HIV Latency Model');

    expect(screen.getByText('Non-executable')).toBeInTheDocument();
    expect(screen.queryByText('Annotation Review')).not.toBeInTheDocument();
  });
});
