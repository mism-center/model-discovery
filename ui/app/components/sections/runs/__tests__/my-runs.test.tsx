import { screen, waitFor, within } from '@testing-library/react';
import { useNavigate } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buildResourceSummary,
  buildRun,
  buildUser,
  buildUserRun,
  buildUserRunsResponse,
} from '~/test/factories';
import { deferred } from '~/test/deferred';
import { renderWithProviders } from '~/test/render';
import { errorResponse, http, server } from '~/test/server';
import MyRunsSection from '../my-runs';

const alpha = buildResourceSummary({ id: 'model-a', name: 'Alpha Model' });
const beta = buildResourceSummary({ id: 'model-b', name: 'Beta Model' });

const RUN_1 = buildUserRun({
  model: alpha,
  run: buildRun({
    id: 'run-1',
    model_id: 'model-a',
    status: 'completed',
    created_at: '2026-03-14T09:00:00Z',
    output_resource_ids: ['out-1'],
  }),
  output_resources: [
    buildResourceSummary({ id: 'out-1', name: 'results.csv' }),
  ],
});
const RUN_2 = buildUserRun({
  model: beta,
  run: buildRun({
    id: 'run-2',
    model_id: 'model-b',
    status: 'failed',
    created_at: '2026-03-10T09:00:00Z',
  }),
});
const RUN_3 = buildUserRun({
  model: alpha,
  run: buildRun({
    id: 'run-3',
    model_id: 'model-a',
    status: 'cancelled',
    created_at: '2026-02-01T09:00:00Z',
  }),
});
const RUNS = [RUN_1, RUN_2, RUN_3];

let seen: Record<string, string>[] = [];

beforeEach(() => {
  seen = [];
});

function serveRuns(items: typeof RUNS) {
  server.use(
    http.get('/api/v1/me/runs', ({ request, response }) => {
      seen.push(Object.fromEntries(new URL(request.url).searchParams));
      return response(200).json(buildUserRunsResponse(items));
    })
  );
}

function failRuns() {
  server.use(
    http.get('/api/v1/me/runs', ({ response }) => {
      seen.push({});
      return response.untyped(errorResponse(500));
    })
  );
}

function BackButton() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(-1)}>
      Back
    </button>
  );
}

function renderRuns(url = '/runs') {
  return renderWithProviders(<MyRunsSection />, { url, user: buildUser() });
}

const listedRunIds = () =>
  screen.queryAllByText(/^run-\d+$/).map((el) => el.textContent);
const rowHeader = (id: string) =>
  screen.getByRole('button', { name: new RegExp(id) });
const tab = (label: string) =>
  screen.getByRole('tab', { name: new RegExp('^' + label) });
const tabCount = (label: string) =>
  within(tab(label)).getByText(/^\d+$/).textContent;
const sidebar = () => within(screen.getByRole('complementary'));
const searchBox = () =>
  screen.getByRole('textbox', { name: 'Search your runs' });

describe('MyRunsSection', () => {
  describe('page header', () => {
    it('shows the Run History heading with a Home breadcrumb linking to /', async () => {
      serveRuns(RUNS);
      renderRuns();

      await screen.findByText('run-1');

      expect(
        screen.getByRole('heading', { level: 1, name: 'Run History' })
      ).toBeInTheDocument();
      expect(
        screen.getByText('Manage and review your latest model executions.')
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute(
        'href',
        '/'
      );
      expect(screen.getByText('My Runs')).toHaveAttribute(
        'aria-current',
        'page'
      );
    });
  });

  describe('fetching', () => {
    it('fetches the full run list once, unfiltered, and changing tabs does not refetch', async () => {
      serveRuns(RUNS);
      const { user, location, queryClient } = renderRuns(
        '/runs?status=failed&q=beta'
      );

      await screen.findByText('run-2');
      await user.click(tab('Completed'));
      await waitFor(() =>
        expect(new URLSearchParams(location().search).get('status')).toBe(
          'completed'
        )
      );
      await screen.findByRole('heading', { name: 'No matching runs' });

      expect(seen).toEqual([{}]);
      expect(queryClient.isFetching()).toBe(0);
    });

    it('shows a busy placeholder, and no empty, error or list state, while the runs load', async () => {
      const gate = deferred();
      server.use(
        http.get('/api/v1/me/runs', async ({ response }) => {
          await gate.promise;
          return response(200).json(buildUserRunsResponse(RUNS));
        })
      );
      renderRuns();

      expect(screen.getByRole('generic', { busy: true })).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('heading', {
          name: "You haven't run any models yet",
        })
      ).not.toBeInTheDocument();
      expect(listedRunIds()).toEqual([]);

      gate.resolve();
      await screen.findByText('run-1');
      expect(
        screen.queryByRole('generic', { busy: true })
      ).not.toBeInTheDocument();
    });

    it('lists the runs in the order the API returns them', async () => {
      serveRuns([RUN_2, RUN_3, RUN_1]);
      renderRuns();

      await screen.findByText('run-1');

      expect(listedRunIds()).toEqual(['run-2', 'run-3', 'run-1']);
    });
  });

  describe('empty and error states', () => {
    it('shows the no-runs state with a Browse models link to /search', async () => {
      serveRuns([]);
      const { user, location } = renderRuns();

      await screen.findByRole('heading', {
        level: 3,
        name: "You haven't run any models yet",
      });
      expect(
        screen.getByText(
          'Find an executable model in the catalog and launch it — your runs and their outputs will show up here.'
        )
      ).toBeInTheDocument();
      expect(screen.getByText('Browse models')).toHaveAttribute(
        'href',
        '/search'
      );

      await user.click(screen.getByText('Browse models'));

      await waitFor(() => expect(location().pathname).toBe('/search'));
    });

    it("shows the no-runs state, not 'No matching runs', when filters are set but the user has no runs", async () => {
      serveRuns([]);
      renderRuns('/runs?status=failed');

      await screen.findByRole('heading', {
        name: "You haven't run any models yet",
      });

      expect(
        screen.queryByRole('heading', { name: 'No matching runs' })
      ).not.toBeInTheDocument();
    });

    it('treats a response without a runs list as no runs', async () => {
      server.use(
        http.get('/api/v1/me/runs', ({ response }) =>
          response(200).json({ total: 0 })
        )
      );
      renderRuns();

      await screen.findByRole('heading', {
        name: "You haven't run any models yet",
      });

      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('shows "Couldn\'t load your runs" with Try again when the request fails', async () => {
      failRuns();
      renderRuns();

      const alert = await screen.findByRole('alert');

      expect(
        within(alert).getByRole('heading', { name: "Couldn't load your runs" })
      ).toBeInTheDocument();
      expect(
        within(alert).getByRole('button', { name: 'Try again' })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', {
          name: "You haven't run any models yet",
        })
      ).not.toBeInTheDocument();
    });

    it('Try again refetches and shows the runs', async () => {
      failRuns();
      const { user } = renderRuns();
      await screen.findByRole('alert');
      serveRuns(RUNS);

      await user.click(screen.getByRole('button', { name: 'Try again' }));

      await screen.findByText('run-1');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(listedRunIds()).toEqual(['run-1', 'run-2', 'run-3']);
      expect(seen).toHaveLength(2);
    });

    it("shows 'No matching runs' when the filters exclude every run", async () => {
      serveRuns(RUNS);
      renderRuns('/runs?status=registered');

      await screen.findByRole('heading', { name: 'No matching runs' });

      expect(
        screen.getByText(
          'No runs match your current filters. Try widening or clearing them.'
        )
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Clear filters' })
      ).toBeInTheDocument();
      expect(listedRunIds()).toEqual([]);
    });

    it('Clear filters removes the filter params and lists every run', async () => {
      serveRuns(RUNS);
      const { user, location } = renderRuns('/runs?status=registered&q=alpha');
      await screen.findByRole('heading', { name: 'No matching runs' });

      await user.click(screen.getByRole('button', { name: 'Clear filters' }));

      await waitFor(() => {
        const params = new URLSearchParams(location().search);
        expect(params.has('status')).toBe(false);
        expect(params.has('q')).toBe(false);
      });
      await screen.findByText('run-1');
      expect(listedRunIds()).toEqual(['run-1', 'run-2', 'run-3']);
    });
  });

  describe('status tabs', () => {
    it('offers All, Registered, Running, Completed, Failed and Cancelled tabs in that order', async () => {
      serveRuns(RUNS);
      renderRuns();

      await screen.findByText('run-1');

      const tabs = within(
        screen.getByRole('tablist', { name: 'Filter runs by status' })
      ).getAllByRole('tab');
      expect(tabs.map((t) => t.textContent.replace(/\d+$/, ''))).toEqual([
        'All',
        'Registered',
        'Running',
        'Completed',
        'Failed',
        'Cancelled',
      ]);
    });

    it('counts each status tab over the runs the other filters leave, ignoring the selected status', async () => {
      serveRuns(RUNS);
      renderRuns('/runs?model=model-a&status=completed');

      await screen.findByText('run-1');

      expect(tabCount('All')).toBe('2');
      expect(tabCount('Completed')).toBe('1');
      expect(tabCount('Cancelled')).toBe('1');
      expect(tabCount('Failed')).toBe('0');
      expect(tabCount('Registered')).toBe('0');
      expect(tabCount('Running')).toBe('0');
    });

    it('selects the tab named by ?status= and lists only runs with that status', async () => {
      serveRuns(RUNS);
      renderRuns('/runs?status=failed');

      await screen.findByText('run-2');

      expect(tab('Failed')).toHaveAttribute('aria-selected', 'true');
      expect(tab('All')).toHaveAttribute('aria-selected', 'false');
      expect(listedRunIds()).toEqual(['run-2']);
    });

    it('treats an unknown ?status= as All, with no result count', async () => {
      serveRuns(RUNS);
      renderRuns('/runs?status=bogus');

      await screen.findByText('run-1');

      expect(tab('All')).toHaveAttribute('aria-selected', 'true');
      expect(listedRunIds()).toEqual(['run-1', 'run-2', 'run-3']);
      expect(screen.queryByText(/of 3 runs/)).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Clear all' })
      ).not.toBeInTheDocument();
    });

    it('choosing a status tab writes ?status= and narrows the list', async () => {
      serveRuns(RUNS);
      const { user, location } = renderRuns();
      await screen.findByText('run-1');

      await user.click(tab('Cancelled'));

      await waitFor(() =>
        expect(new URLSearchParams(location().search).get('status')).toBe(
          'cancelled'
        )
      );
      expect(listedRunIds()).toEqual(['run-3']);
      expect(tab('Cancelled')).toHaveAttribute('aria-selected', 'true');
    });

    it('replaces the history entry when a filter changes, so Back does not step through filters', async () => {
      serveRuns(RUNS);
      const { user, location } = renderWithProviders(
        <>
          <BackButton />
          <MyRunsSection />
        </>,
        { url: '/runs', user: buildUser() }
      );
      await screen.findByText('run-1');
      await user.click(tab('Cancelled'));
      await waitFor(() =>
        expect(new URLSearchParams(location().search).get('status')).toBe(
          'cancelled'
        )
      );

      await user.click(screen.getByRole('button', { name: 'Back' }));

      expect(location().search).toBe('?status=cancelled');
    });

    it('choosing All removes ?status=', async () => {
      serveRuns(RUNS);
      const { user, location } = renderRuns('/runs?status=failed');
      await screen.findByText('run-2');

      await user.click(tab('All'));

      await waitFor(() =>
        expect(new URLSearchParams(location().search).has('status')).toBe(false)
      );
      expect(listedRunIds()).toEqual(['run-1', 'run-2', 'run-3']);
    });
  });

  describe('result count and Clear all', () => {
    it("shows 'N of M runs' and Clear all while any filter is active", async () => {
      serveRuns(RUNS);
      renderRuns('/runs?status=failed');

      await screen.findByText('run-2');

      expect(screen.getByText('1 of 3 runs')).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Clear all' })
      ).toBeInTheDocument();
    });

    it("uses the singular 'run' when the user has exactly one run", async () => {
      serveRuns([RUN_1]);
      renderRuns('/runs?status=failed');

      await screen.findByRole('heading', { name: 'No matching runs' });

      expect(screen.getByText('0 of 1 run')).toBeInTheDocument();
    });

    it('Clear all removes every filter param but keeps ?run=', async () => {
      serveRuns(RUNS);
      const { user, location } = renderRuns(
        '/runs?status=failed&q=beta&model=model-b&from=2026-03-01&to=2026-03-31&outputs=1&run=run-2'
      );
      await screen.findByRole('button', { name: 'Clear all' });

      await user.click(screen.getByRole('button', { name: 'Clear all' }));

      await waitFor(() =>
        expect(new URLSearchParams(location().search).toString()).toBe(
          'run=run-2'
        )
      );
      expect(rowHeader('run-2')).toBeVisible();
      expect(rowHeader('run-2')).toHaveAttribute('aria-expanded', 'true');
    });

    it('Clear all empties the search box', async () => {
      serveRuns(RUNS);
      const { user, location } = renderRuns('/runs?q=beta');
      await screen.findByText('run-2');
      expect(searchBox()).toHaveValue('beta');

      await user.click(screen.getByRole('button', { name: 'Clear all' }));

      await waitFor(() => {
        expect(searchBox()).toHaveValue('');
        expect(new URLSearchParams(location().search).has('q')).toBe(false);
      });
    });
  });

  describe('search', () => {
    it('fills the search box from ?q= and lists only matching runs', async () => {
      serveRuns(RUNS);
      renderRuns('/runs?q=beta');

      await screen.findByText('run-2');

      expect(searchBox()).toHaveValue('beta');
      expect(listedRunIds()).toEqual(['run-2']);
      expect(screen.getByText('1 of 3 runs')).toBeInTheDocument();
    });

    it('typing in the search box writes ?q= and narrows the list', async () => {
      serveRuns(RUNS);
      const { user, location } = renderRuns();
      await screen.findByText('run-1');

      await user.type(searchBox(), 'beta');

      await waitFor(() =>
        expect(new URLSearchParams(location().search).get('q')).toBe('beta')
      );
      expect(listedRunIds()).toEqual(['run-2']);
      expect(searchBox()).toHaveValue('beta');
    });

    it('clearing the search box removes ?q=', async () => {
      serveRuns(RUNS);
      const { user, location } = renderRuns('/runs?q=beta');
      await screen.findByText('run-2');

      await user.click(screen.getByRole('button', { name: 'clear input' }));

      await waitFor(() =>
        expect(new URLSearchParams(location().search).has('q')).toBe(false)
      );
      expect(searchBox()).toHaveValue('');
      expect(listedRunIds()).toEqual(['run-1', 'run-2', 'run-3']);
    });
  });

  describe('deep link', () => {
    it('expands only the run named by ?run=, without filtering the list', async () => {
      serveRuns(RUNS);
      renderRuns('/runs?run=run-2');

      await screen.findByText('Run ID');

      expect(rowHeader('run-2')).toHaveAttribute('aria-expanded', 'true');
      expect(rowHeader('run-1')).toHaveAttribute('aria-expanded', 'false');
      expect(rowHeader('run-3')).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByText(/of 3 runs/)).not.toBeInTheDocument();
    });
  });

  describe('sidebar wiring', () => {
    it('passes the full run list to the Model facet, so other models stay listed while one is ticked', async () => {
      serveRuns(RUNS);
      renderRuns('/runs?model=model-a');

      await screen.findByText('run-1');

      expect(
        sidebar().getByRole('checkbox', { name: /^Alpha Model/ })
      ).toBeChecked();
      expect(
        sidebar().getByRole('checkbox', { name: /^Beta Model/ })
      ).not.toBeChecked();
    });

    it('ticking a model adds a ?model= param, keeping the others, and widens the list', async () => {
      serveRuns(RUNS);
      const { user, location } = renderRuns(
        '/runs?model=model-a&to=2026-12-31'
      );
      await screen.findByText('run-1');

      await user.click(
        sidebar().getByRole('checkbox', { name: /^Beta Model/ })
      );

      await waitFor(() =>
        expect(new URLSearchParams(location().search).getAll('model')).toEqual([
          'model-a',
          'model-b',
        ])
      );
      expect(new URLSearchParams(location().search).get('to')).toBe(
        '2026-12-31'
      );
      expect(listedRunIds()).toEqual(['run-1', 'run-2', 'run-3']);
    });

    it('clearing the Model facet removes every ?model= param', async () => {
      serveRuns(RUNS);
      const { user, location } = renderRuns(
        '/runs?model=model-a&model=model-b&status=completed'
      );
      await screen.findByText('run-1');

      await user.click(
        within(sidebar().getByRole('button', { name: /^Model/ })).getByRole(
          'button',
          { name: 'Clear' }
        )
      );

      await waitFor(() =>
        expect(new URLSearchParams(location().search).getAll('model')).toEqual(
          []
        )
      );
      expect(new URLSearchParams(location().search).get('status')).toBe(
        'completed'
      );
    });

    it('a Created preset writes ?from= and drops a custom ?to=', async () => {
      vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
      serveRuns(RUNS);
      const { user, location } = renderRuns('/runs?to=2026-03-12');
      await screen.findByText('run-2');

      await user.click(sidebar().getByRole('button', { name: '7 days' }));

      await waitFor(() => {
        const params = new URLSearchParams(location().search);
        expect(params.get('from')).toBe('2026-03-08');
        expect(params.has('to')).toBe(false);
      });
      expect(listedRunIds()).toEqual(['run-1', 'run-2']);
    });

    it('clicking the active Created preset again removes ?from=', async () => {
      vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
      serveRuns(RUNS);
      const { user, location } = renderRuns();
      await screen.findByText('run-1');
      await user.click(sidebar().getByRole('button', { name: '7 days' }));
      await waitFor(() =>
        expect(new URLSearchParams(location().search).get('from')).toBe(
          '2026-03-08'
        )
      );

      await user.click(sidebar().getByRole('button', { name: '7 days' }));

      await waitFor(() =>
        expect(new URLSearchParams(location().search).has('from')).toBe(false)
      );
      expect(listedRunIds()).toEqual(['run-1', 'run-2', 'run-3']);
    });

    it('picking a To date writes ?to=, keeping ?from=, and narrows the list', async () => {
      vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
      serveRuns(RUNS);
      const { user, location } = renderRuns('/runs?from=2026-03-01');
      await screen.findByText('run-1');

      await user.click(
        sidebar().getAllByRole('button', { name: /^Calendar/ })[1]
      );
      await user.click(
        await screen.findByRole('button', { name: /March 12, 2026/ })
      );

      await waitFor(() =>
        expect(new URLSearchParams(location().search).get('to')).toBe(
          '2026-03-12'
        )
      );
      expect(new URLSearchParams(location().search).get('from')).toBe(
        '2026-03-01'
      );
      expect(listedRunIds()).toEqual(['run-2']);
    });

    it('clearing the Created facet removes ?from= and ?to=', async () => {
      serveRuns(RUNS);
      const { user, location } = renderRuns(
        '/runs?from=2026-03-01&to=2026-03-31&status=completed'
      );
      await screen.findByText('run-1');

      await user.click(
        within(sidebar().getByRole('button', { name: /^Created/ })).getByRole(
          'button',
          { name: 'Clear' }
        )
      );

      await waitFor(() =>
        expect(new URLSearchParams(location().search).toString()).toBe(
          'status=completed'
        )
      );
    });

    it('switching Has outputs on writes ?outputs=1 and lists only runs with outputs', async () => {
      serveRuns(RUNS);
      const { user, location } = renderRuns();
      await screen.findByText('run-1');

      await user.click(screen.getByRole('switch', { name: 'Has outputs' }));

      await waitFor(() =>
        expect(new URLSearchParams(location().search).get('outputs')).toBe('1')
      );
      expect(listedRunIds()).toEqual(['run-1']);
    });

    it('switching Has outputs off removes ?outputs=', async () => {
      serveRuns(RUNS);
      const { user, location } = renderRuns('/runs?outputs=1');
      await screen.findByText('run-1');

      await user.click(screen.getByRole('switch', { name: 'Has outputs' }));

      await waitFor(() =>
        expect(new URLSearchParams(location().search).has('outputs')).toBe(
          false
        )
      );
      expect(listedRunIds()).toEqual(['run-1', 'run-2', 'run-3']);
    });
  });
});
