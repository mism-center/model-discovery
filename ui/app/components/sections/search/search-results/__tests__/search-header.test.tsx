import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SearchProvider } from '~/search/context/search-context';
import { deferred } from '~/test/deferred';
import { buildSearchResponse, buildSearchResult } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { SearchResultsHeader } from '../search-header';

const rows = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    buildSearchResult({ id: `model-${i}`, name: `Model ${i}` })
  );

function serveSearch(response = buildSearchResponse()) {
  server.use(
    http.post('/api/v1/search', ({ response: reply }) =>
      reply(200).json(response)
    )
  );
}

function renderHeader(url: string) {
  return renderWithProviders(
    <SearchProvider>
      <SearchResultsHeader />
    </SearchProvider>,
    { url }
  );
}

const found = (text: string) =>
  screen.getByText((_, element) => element?.textContent === text);

const sortTrigger = () => screen.getByRole('button', { name: /Sort by:/ });

async function chooseSort(
  user: ReturnType<typeof renderHeader>['user'],
  name: string
) {
  await user.click(sortTrigger());
  await user.click(await screen.findByRole('option', { name }));
}

describe('SearchResultsHeader', () => {
  describe('layout', () => {
    it('shows the landing header when there is no query or filter', async () => {
      serveSearch(buildSearchResponse(rows(3), { total: 3 }));
      renderHeader('/search');

      await screen.findByRole('tab', { name: 'Models 3' });

      expect(
        screen.getByRole('heading', { level: 1, name: 'Featured Submissions' })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('navigation', { name: 'Breadcrumbs' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /Sort by:/ })
      ).not.toBeInTheDocument();
      expect(screen.queryByText(/^Found/)).not.toBeInTheDocument();
    });

    it("switches to 'Search Results' with Home > Search breadcrumbs once there is a query", () => {
      serveSearch();
      renderHeader('/search?q=hiv');

      expect(
        screen.getByRole('heading', { level: 1, name: 'Search Results' })
      ).toBeInTheDocument();
      const crumbs = screen.getByRole('navigation', { name: 'Breadcrumbs' });
      expect(
        within(crumbs).getByRole('link', { name: 'Home' })
      ).toHaveAttribute('href', '/');
      expect(within(crumbs).getByText('Search')).toHaveAttribute(
        'aria-current',
        'page'
      );
    });

    it('offers the sort control, set to Relevance by default, once there is a query', () => {
      serveSearch();
      renderHeader('/search?q=hiv');

      expect(sortTrigger()).toHaveTextContent('Relevance');
    });
  });

  describe('result count', () => {
    it('says how many results were found for the query', async () => {
      serveSearch(buildSearchResponse(rows(3), { total: 3 }));
      renderHeader('/search?q=hiv');

      await screen.findByRole('tab', { name: 'Models 3' });

      expect(found('Found 3 results for "hiv"')).toBeInTheDocument();
    });

    it('uses the singular for one result', async () => {
      serveSearch(buildSearchResponse(rows(1), { total: 1 }));
      renderHeader('/search?q=hiv');

      await screen.findByRole('tab', { name: 'Models 1' });

      expect(found('Found 1 result for "hiv"')).toBeInTheDocument();
    });

    it("says 'Found 0 results' when nothing matches", async () => {
      serveSearch(buildSearchResponse([], { total: 0 }));
      renderHeader('/search?q=zzz');

      await screen.findByRole('tab', { name: 'Models 0' });

      expect(found('Found 0 results for "zzz"')).toBeInTheDocument();
    });

    it("counts the server's total, not the rows on this page", async () => {
      serveSearch(buildSearchResponse(rows(1), { total: 42 }));
      renderHeader('/search?q=hiv');

      await screen.findByRole('tab', { name: 'Models 42' });

      expect(found('Found 42 results for "hiv"')).toBeInTheDocument();
    });

    it("omits the 'for' clause on a filter-only search", async () => {
      serveSearch(buildSearchResponse(rows(2), { total: 2 }));
      renderHeader('/search?model_scales=cellular');

      await screen.findByRole('tab', { name: 'Models 2' });

      expect(
        screen.getByRole('heading', { level: 1, name: 'Search Results' })
      ).toBeInTheDocument();
      expect(found('Found 2 results')).toBeInTheDocument();
    });

    it('shows no count until the search responds', async () => {
      const gate = deferred();
      server.use(
        http.post('/api/v1/search', async ({ response }) => {
          await gate.promise;
          return response(200).json(buildSearchResponse(rows(1), { total: 1 }));
        })
      );
      renderHeader('/search?q=hiv');

      expect(screen.getByRole('tab', { name: 'Models' })).toBeInTheDocument();
      expect(screen.queryByText(/^Found/)).not.toBeInTheDocument();

      gate.resolve();
      await screen.findByRole('tab', { name: 'Models 1' });
    });
  });

  describe('tabs', () => {
    it('shows the count on the active Models tab only', async () => {
      serveSearch(buildSearchResponse(rows(1), { total: 42 }));
      renderHeader('/search?q=hiv');

      const models = await screen.findByRole('tab', { name: 'Models 42' });

      expect(models).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: 'Datasets' })).toHaveAttribute(
        'aria-selected',
        'false'
      );
    });

    it('selects Datasets and shows its count when the URL is on the Datasets tab', async () => {
      serveSearch(buildSearchResponse(rows(1), { total: 7 }));
      renderHeader('/search?q=hiv&type=dataset');

      const datasets = await screen.findByRole('tab', { name: 'Datasets 7' });

      expect(datasets).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: 'Models' })).toBeInTheDocument();
    });

    it("labels the tab list 'Result types', with Models before Datasets", async () => {
      serveSearch(buildSearchResponse([], { total: 0 }));
      renderHeader('/search?q=hiv');

      await screen.findByRole('tab', { name: 'Models 0' });

      const tabs = within(
        screen.getByRole('tablist', { name: 'Result types' })
      ).getAllByRole('tab');
      expect(tabs).toHaveLength(2);
      expect(tabs[0]).toHaveAccessibleName(/^Models/);
      expect(tabs[1]).toHaveAccessibleName(/^Datasets/);
    });

    it('choosing Datasets switches to the Datasets tab and keeps the query and sort', async () => {
      serveSearch();
      const { user, location } = renderHeader('/search?q=hiv&sort=created_at');

      await user.click(screen.getByRole('tab', { name: /^Datasets/ }));

      await waitFor(() => {
        const params = new URLSearchParams(location().search);
        expect(params.get('type')).toBe('dataset');
        expect(params.get('q')).toBe('hiv');
        expect(params.get('sort')).toBe('created_at');
      });
    });

    it('choosing Models returns to the default tab', async () => {
      serveSearch();
      const { user, location } = renderHeader('/search?q=hiv&type=dataset');

      await user.click(screen.getByRole('tab', { name: /^Models/ }));

      await waitFor(() => {
        const params = new URLSearchParams(location().search);
        expect(params.has('type')).toBe(false);
        expect(params.get('q')).toBe('hiv');
      });
    });
  });

  describe('sort', () => {
    it("shows the URL's sort as the selected option", () => {
      serveSearch();
      renderHeader('/search?q=hiv&sort=updated_at');

      expect(sortTrigger()).toHaveTextContent('Recently updated');
    });

    it('offers Relevance, Newest, Recently updated and Name, in that order', async () => {
      serveSearch();
      const { user } = renderHeader('/search?q=hiv');

      await user.click(sortTrigger());
      await screen.findByRole('listbox');

      expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
        'Relevance',
        'Newest',
        'Recently updated',
        'Name',
      ]);
    });

    it.each([
      ['Newest', 'created_at'],
      ['Recently updated', 'updated_at'],
    ])(
      'choosing %s writes its field to the URL, newest first',
      async (label, field) => {
        serveSearch();
        const { user, location } = renderHeader('/search?q=hiv');

        await chooseSort(user, label);

        await waitFor(() => {
          const params = new URLSearchParams(location().search);
          expect(params.get('sort')).toBe(field);
          expect(params.has('order')).toBe(false);
          expect(params.get('q')).toBe('hiv');
        });
      }
    );

    it('choosing Name sorts by name', async () => {
      serveSearch();
      const { user, location } = renderHeader('/search?q=hiv');

      await chooseSort(user, 'Name');

      await waitFor(() =>
        expect(new URLSearchParams(location().search).get('sort')).toBe('name')
      );
    });

    it('choosing Relevance clears the sort', async () => {
      serveSearch();
      const { user, location } = renderHeader('/search?q=hiv&sort=name');

      await chooseSort(user, 'Relevance');

      await waitFor(() => {
        const params = new URLSearchParams(location().search);
        expect(params.has('sort')).toBe(false);
        expect(params.get('q')).toBe('hiv');
      });
    });

    it('re-choosing the current sort leaves the URL alone', async () => {
      serveSearch();
      const { user, location } = renderHeader(
        '/search?q=hiv&sort=name&offset=25'
      );

      await chooseSort(user, 'Name');

      await waitFor(() =>
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
      );
      expect(location().search).toBe('?q=hiv&sort=name&offset=25');
    });
  });
});
