import { screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SearchRequest, SearchResponse } from '~/api';
import { SearchProvider } from '~/search/context/search-context';
import { deferred } from '~/test/deferred';
import { buildSearchResponse } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { SearchSidebar } from '../search-sidebar';

let bodies: SearchRequest[] = [];
let style: HTMLStyleElement;

beforeEach(() => {
  bodies = [];
  style = document.createElement('style');
  style.textContent = '.invisible { visibility: hidden; }';
  document.head.append(style);
});

afterEach(() => {
  style.remove();
});

function serve(body: SearchResponse) {
  server.use(
    http.post('/api/v1/search', async ({ request, response }) => {
      bodies.push(await request.json());
      return response(200).json(body);
    })
  );
}

const aggs = (
  fields: Record<string, Record<string, number>>
): SearchResponse['aggs'] =>
  Object.fromEntries(
    Object.entries(fields).map(([field, buckets]) => [
      field,
      {
        buckets: Object.entries(buckets).map(([key, count]) => ({
          key,
          count,
        })),
      },
    ])
  );

function renderSidebar(url: string, beside?: ReactNode) {
  const view = renderWithProviders(
    <SearchProvider>
      <SearchSidebar />
      {beside}
    </SearchProvider>,
    { url }
  );
  const params = () => new URLSearchParams(view.location().search);
  return { ...view, params };
}

const trigger = (name: string | RegExp) => screen.getByRole('button', { name });
const region = (name: string | RegExp) => screen.getByRole('region', { name });
const clearIn = (el: HTMLElement) =>
  within(el).queryByRole('button', { name: 'Clear' });
const created = () => region(/^Created/);
const spinners = (name: RegExp) =>
  within(created()).getAllByRole('spinbutton', { name });
const valueNow = (els: HTMLElement[]) =>
  els.map((e) => e.getAttribute('aria-valuenow'));
const calendarButtons = () =>
  screen.getAllByRole('button', { name: /^Calendar/ });

const MODEL_FACETS = [
  'Model Source',
  'Model Scales',
  'Model Class',
  'Formalism',
  'Organisms',
  'Biological Processes',
  'Molecular Entities',
  'Infectious Agents',
  'Health Conditions',
  'Proteins / Genes',
  'Domains',
  'Execution Type',
  'Owner',
  'Created',
];

const SCALES = aggs({ model_scales: { cellular: 3, tissue_level: 1 } });

describe('SearchSidebar', () => {
  describe('facet list', () => {
    it('lists the models-tab facets in order, leaving out the URL-only status facets', () => {
      serve(buildSearchResponse());
      renderSidebar('/search');

      const headings = screen.getAllByRole('heading', { level: 2 });
      expect(headings).toHaveLength(15);
      for (const [i, name] of ['Filters', ...MODEL_FACETS].entries()) {
        expect(headings[i]).toHaveAccessibleName(name);
      }
      expect(
        screen.queryByRole('heading', { name: 'Registration Status' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'Image Review Status' })
      ).not.toBeInTheDocument();
    });

    it('lists the datasets-tab facets on ?type=dataset', () => {
      serve(buildSearchResponse());
      renderSidebar('/search?type=dataset');

      const headings = screen.getAllByRole('heading', { level: 2 });
      expect(headings).toHaveLength(12);
      for (const [i, name] of [
        'Filters',
        'Model Scales',
        'Organisms',
        'Biological Processes',
        'Molecular Entities',
        'Infectious Agents',
        'Health Conditions',
        'Proteins / Genes',
        'Domains',
        'Formats',
        'Owner',
        'Created',
      ].entries()) {
        expect(headings[i]).toHaveAccessibleName(name);
      }
    });

    it('switches to the datasets-tab facets when the tab changes', async () => {
      serve(buildSearchResponse());
      const { user } = renderSidebar(
        '/search',
        <Link to="/search?type=dataset">Datasets</Link>
      );

      await user.click(screen.getByRole('link', { name: 'Datasets' }));

      expect(
        await screen.findByRole('heading', { level: 2, name: 'Formats' })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { level: 2, name: 'Model Source' })
      ).not.toBeInTheDocument();
    });

    it('starts with every facet expanded', () => {
      serve(buildSearchResponse());
      renderSidebar('/search');

      for (const label of MODEL_FACETS) {
        expect(trigger(label)).toHaveAttribute('aria-expanded', 'true');
      }
    });
  });

  describe('terms facets', () => {
    it('shows each terms facet as loading until the first response lands, then its options', async () => {
      const gate = deferred();
      server.use(
        http.post('/api/v1/search', async ({ response }) => {
          await gate.promise;
          return response(200).json(
            buildSearchResponse([], {
              aggs: {
                model_scales: { buckets: [{ key: 'cellular', count: 3 }] },
              },
            })
          );
        })
      );
      renderSidebar('/search');

      const scales = region(/^Model Scales/);
      expect(within(scales).queryByRole('checkbox')).not.toBeInTheDocument();
      expect(
        within(scales).queryByText('No options available.')
      ).not.toBeInTheDocument();
      expect(
        within(scales).queryByRole('textbox', {
          name: 'Filter model scales...',
        })
      ).not.toBeInTheDocument();

      gate.resolve();

      expect(
        await within(scales).findByRole('checkbox', { name: /^Cellular\s*3$/ })
      ).toBeInTheDocument();
    });

    it("says 'No options available.' when a facet's aggregation is empty", async () => {
      serve(
        buildSearchResponse([], { aggs: { model_scales: { buckets: [] } } })
      );
      renderSidebar('/search');

      const scales = region(/^Model Scales/);
      expect(
        await within(scales).findByText('No options available.')
      ).toBeInTheDocument();
      expect(within(scales).queryByRole('checkbox')).not.toBeInTheDocument();
    });

    it('lists one option per bucket, labelled in title case with its count', async () => {
      serve(buildSearchResponse([], { aggs: SCALES }));
      renderSidebar('/search');

      const scales = region(/^Model Scales/);
      expect(
        await within(scales).findByRole('checkbox', { name: /^Cellular\s*3$/ })
      ).toBeInTheDocument();
      expect(
        within(scales).getByRole('checkbox', { name: /^Tissue Level\s*1$/ })
      ).toBeInTheDocument();
      expect(within(scales).getAllByRole('checkbox')).toHaveLength(2);
    });

    it('ticks the options the URL selects', async () => {
      serve(buildSearchResponse([], { aggs: SCALES }));
      renderSidebar('/search?model_scales=cellular');

      const scales = region(/^Model Scales/);
      expect(
        await within(scales).findByRole('checkbox', { name: /^Cellular/ })
      ).toBeChecked();
      expect(
        within(scales).getByRole('checkbox', { name: /^Tissue Level/ })
      ).not.toBeChecked();
    });

    it('ticking an option adds it to that facet in the URL', async () => {
      serve(buildSearchResponse([], { aggs: SCALES }));
      const { user, params } = renderSidebar('/search?model_scales=cellular');

      await user.click(
        await within(region(/^Model Scales/)).findByRole('checkbox', {
          name: /^Tissue Level/,
        })
      );

      await waitFor(() =>
        expect(params().getAll('model_scales')).toEqual([
          'cellular',
          'tissue_level',
        ])
      );
    });

    it("names each facet's option filter after the facet", async () => {
      serve(
        buildSearchResponse([], {
          aggs: aggs({
            model_scales: { cellular: 3 },
            proteins_genes: { tp53: 1 },
          }),
        })
      );
      renderSidebar('/search');

      expect(
        await within(region(/^Model Scales/)).findByRole('textbox', {
          name: 'Filter model scales...',
        })
      ).toBeInTheDocument();
      expect(
        within(region(/^Proteins \/ Genes/)).getByRole('textbox', {
          name: 'Filter proteins / genes...',
        })
      ).toBeInTheDocument();
    });
  });

  describe('Clear', () => {
    it('shows Clear only on facets with a selection', async () => {
      serve(
        buildSearchResponse([], {
          aggs: aggs({ model_scales: { cellular: 3 } }),
        })
      );
      renderSidebar('/search?model_scales=cellular');
      await screen.findByRole('checkbox', { name: /^Cellular/ });

      expect(clearIn(trigger(/^Model Scales/))).toBeInTheDocument();
      expect(clearIn(trigger(/^Formalism/))).toBeNull();
    });

    it("removes that facet's selection and keeps the others", async () => {
      serve(
        buildSearchResponse([], {
          aggs: aggs({
            model_scales: { cellular: 3 },
            organisms: { homo_sapiens: 2 },
          }),
        })
      );
      const { user, params } = renderSidebar(
        '/search?model_scales=cellular&organisms=homo_sapiens'
      );
      await screen.findByRole('checkbox', { name: /^Cellular/ });

      await user.click(clearIn(trigger(/^Model Scales/))!);

      await waitFor(() => {
        expect(params().has('model_scales')).toBe(false);
        expect(params().get('organisms')).toBe('homo_sapiens');
      });
    });
  });

  describe('Model Source', () => {
    it('adds a MISM option counting the results no repository bucket accounts for', async () => {
      serve(
        buildSearchResponse([], {
          total: 10,
          aggs: aggs({ source_repository: { biomodels: 7 } }),
        })
      );
      renderSidebar('/search');

      const source = region(/^Model Source/);
      expect(
        await within(source).findByRole('checkbox', { name: /^Biomodels\s*7$/ })
      ).toBeInTheDocument();
      expect(
        within(source).getByRole('checkbox', { name: /^MISM\s*3$/ })
      ).toBeInTheDocument();
    });

    it('offers no MISM option when every result came from a repository', async () => {
      serve(
        buildSearchResponse([], {
          total: 7,
          aggs: aggs({ source_repository: { biomodels: 7 } }),
        })
      );
      renderSidebar('/search');

      const source = region(/^Model Source/);
      expect(
        await within(source).findByRole('checkbox', { name: /^Biomodels\s*7$/ })
      ).toBeInTheDocument();
      expect(
        within(source).queryByRole('checkbox', { name: /^MISM/ })
      ).not.toBeInTheDocument();
    });

    it('ticking MISM narrows the search to models authored here', async () => {
      serve(
        buildSearchResponse([], {
          total: 10,
          aggs: aggs({ source_repository: { biomodels: 7 } }),
        })
      );
      const { user, params } = renderSidebar('/search');

      await user.click(
        await within(region(/^Model Source/)).findByRole('checkbox', {
          name: /^MISM/,
        })
      );

      await waitFor(() => {
        expect(params().get('source_repository')).toBe('MISM');
        expect(bodies.at(-1)?.filters).toContainEqual({
          field: 'source_repository',
          op: 'in',
          value: [''],
        });
      });
    });
  });

  describe('Created', () => {
    it("shows the URL's Created bounds in the From and To pickers", () => {
      serve(buildSearchResponse());
      renderSidebar(
        '/search?created_at_from=2024-01-05&created_at_to=2024-12-31'
      );

      expect(valueNow(spinners(/month/i))).toEqual(['1', '12']);
      expect(valueNow(spinners(/day/i))).toEqual(['5', '31']);
      expect(valueNow(spinners(/year/i))).toEqual(['2024', '2024']);
    });

    it('picking a From date writes it and keeps the To date', async () => {
      vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
      serve(buildSearchResponse());
      const { user, params } = renderSidebar(
        '/search?created_at_to=2026-03-31'
      );

      await user.click(calendarButtons()[0]);
      await user.click(
        await screen.findByRole('button', { name: /March 1, 2026/ })
      );

      await waitFor(() => {
        expect(params().get('created_at_from')).toBe('2026-03-01');
        expect(params().get('created_at_to')).toBe('2026-03-31');
      });
    });

    it('picking a To date writes it and keeps the From date', async () => {
      vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
      serve(buildSearchResponse());
      const { user, params } = renderSidebar(
        '/search?created_at_from=2026-03-01'
      );

      await user.click(calendarButtons()[1]);
      await user.click(
        await screen.findByRole('button', { name: /March 20, 2026/ })
      );

      await waitFor(() => {
        expect(params().get('created_at_from')).toBe('2026-03-01');
        expect(params().get('created_at_to')).toBe('2026-03-20');
      });
    });

    it('clearing the From date removes it and keeps the To date', async () => {
      serve(buildSearchResponse());
      const { user, params } = renderSidebar(
        '/search?created_at_from=2024-01-05&created_at_to=2024-12-31'
      );

      const month = spinners(/month/i)[0];
      await user.click(month);
      await user.click(month);
      await user.keyboard('{Backspace}');

      await waitFor(() => {
        expect(params().has('created_at_from')).toBe(false);
        expect(params().get('created_at_to')).toBe('2024-12-31');
      });
    });

    it('clearing the To date removes it and keeps the From date', async () => {
      serve(buildSearchResponse());
      const { user, params } = renderSidebar(
        '/search?created_at_from=2024-01-05&created_at_to=2024-06-30'
      );

      const month = spinners(/month/i)[1];
      await user.click(month);
      await user.click(month);
      await user.keyboard('{Backspace}');

      await waitFor(() => {
        expect(params().has('created_at_to')).toBe(false);
        expect(params().get('created_at_from')).toBe('2024-01-05');
      });
    });

    it('picking a From date with no To date set writes only the From date', async () => {
      vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
      serve(buildSearchResponse());
      const { user, params } = renderSidebar('/search');

      await user.click(calendarButtons()[0]);
      await user.click(
        await screen.findByRole('button', { name: /March 1, 2026/ })
      );

      await waitFor(() =>
        expect(params().get('created_at_from')).toBe('2026-03-01')
      );
      expect(params().has('created_at_to')).toBe(false);
    });

    it('picking a To date with no From date set writes only the To date', async () => {
      vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
      serve(buildSearchResponse());
      const { user, params } = renderSidebar('/search');

      await user.click(calendarButtons()[1]);
      await user.click(
        await screen.findByRole('button', { name: /March 20, 2026/ })
      );

      await waitFor(() =>
        expect(params().get('created_at_to')).toBe('2026-03-20')
      );
      expect(params().has('created_at_from')).toBe(false);
    });

    it("the To calendar won't offer days before the From date", async () => {
      vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
      serve(buildSearchResponse());
      const { user } = renderSidebar('/search?created_at_from=2026-03-10');

      await user.click(calendarButtons()[1]);
      await screen.findByRole('dialog');

      expect(
        screen.getByRole('button', { name: /March 9, 2026/ })
      ).toHaveAttribute('aria-disabled', 'true');
      expect(
        screen.getByRole('button', { name: /March 10, 2026/ })
      ).not.toHaveAttribute('aria-disabled', 'true');
    });

    it("the From calendar won't offer days after the To date", async () => {
      vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
      serve(buildSearchResponse());
      const { user } = renderSidebar('/search?created_at_to=2026-03-20');

      await user.click(calendarButtons()[0]);
      await screen.findByRole('dialog');

      expect(
        screen.getByRole('button', { name: /March 21, 2026/ })
      ).toHaveAttribute('aria-disabled', 'true');
      expect(
        screen.getByRole('button', { name: /March 20, 2026/ })
      ).not.toHaveAttribute('aria-disabled', 'true');
    });
  });
});
