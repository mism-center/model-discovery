import { act, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';

import type { SearchRequest } from '~/api';
import { SearchProvider } from '~/search/context/search-context';
import { buildSearchResponse } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { SearchBar } from '../search-bar';

const HERO = { level: 1, name: 'Find models & data across scales' } as const;
const BOX = { name: 'Search for keywords, ontology terms, or authors...' };

let bodies: SearchRequest[] = [];

beforeEach(() => {
  bodies = [];
  server.use(
    http.post('/api/v1/search', async ({ request, response }) => {
      bodies.push(await request.json());
      return response(200).json(buildSearchResponse());
    })
  );
});

function renderBar(url: string, beside?: ReactNode) {
  const view = renderWithProviders(
    <SearchProvider>
      <SearchBar />
      {beside}
    </SearchProvider>,
    { url }
  );
  const params = () => new URLSearchParams(view.location().search);
  return { ...view, params };
}

const box = () => screen.getByRole('textbox', BOX);
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('SearchBar', () => {
  it('shows the landing hero with an empty search box, suggested searches and the AI Mode card', () => {
    renderBar('/search');

    expect(screen.getByRole('heading', HERO)).toBeVisible();
    expect(box()).toHaveValue('');
    for (const name of [
      'Cardiac',
      'Pulmonary Fibrosis',
      'Carcinoma',
      'Protein Folding',
    ]) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(
      screen.getByRole('link', { name: /Launch Assistant/ })
    ).toHaveAttribute('href', '/chat');
  });

  it('links the Home breadcrumb to / and marks Search as the current page', () => {
    renderBar('/search');
    const nav = within(screen.getByRole('navigation', { name: 'Breadcrumbs' }));

    expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute(
      'href',
      '/'
    );
    const current = nav.getByText('Search');
    expect(current).toHaveAttribute('aria-current', 'page');
    expect(current).not.toHaveAttribute('href');
  });

  it('pressing Enter searches for the typed text and returns to the first page', async () => {
    const { user, params } = renderBar('/search?offset=25');

    await user.type(box(), 'hiv{Enter}');

    await waitFor(() => {
      expect(params().get('q')).toBe('hiv');
      expect(params().has('offset')).toBe(false);
    });
  });

  it('cancels the native form submission, so Enter does not reload the page', async () => {
    const cancelled: boolean[] = [];
    const record = (event: Event) => cancelled.push(event.defaultPrevented);
    document.addEventListener('submit', record);
    onTestFinished(() => document.removeEventListener('submit', record));
    const { user } = renderBar('/search');

    await user.type(box(), 'hiv{Enter}');

    expect(cancelled).toEqual([true]);
  });

  it('the Search button searches for the typed text', async () => {
    const { user, params } = renderBar('/search');

    await user.type(box(), 'hiv');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => expect(params().get('q')).toBe('hiv'));
  });

  it('typing alone does not search', async () => {
    const { user, location } = renderBar('/search');
    await waitFor(() => expect(bodies).toHaveLength(1));

    await user.type(box(), 'hiv');
    await flush();

    expect(location().search).toBe('');
    expect(bodies).toHaveLength(1);
    expect(box()).toHaveValue('hiv');
  });

  it('collapses the hero once a query is submitted', async () => {
    const { user } = renderBar('/search');
    expect(screen.getByRole('heading', HERO)).toBeVisible();

    await user.type(box(), 'hiv{Enter}');

    await waitFor(() =>
      expect(screen.getByRole('heading', HERO)).not.toBeVisible()
    );
  });

  it('re-opens the hero with an empty box when the query is cleared elsewhere', async () => {
    const { user } = renderBar(
      '/search?q=hiv',
      <Link to="/search">Clear search</Link>
    );
    expect(screen.getByRole('heading', HERO)).not.toBeVisible();

    await user.click(screen.getByRole('link', { name: 'Clear search' }));

    await waitFor(() =>
      expect(screen.getByRole('heading', HERO)).toBeVisible()
    );
    expect(box()).toHaveValue('');
  });

  it('keeps an unsubmitted draft when only the tab changes', async () => {
    const { user, location } = renderBar(
      '/search',
      <Link to="/search?type=dataset">Datasets</Link>
    );
    await user.type(box(), 'hiv');

    await user.click(screen.getByRole('link', { name: 'Datasets' }));
    await waitFor(() => expect(location().search).toBe('?type=dataset'));

    expect(box()).toHaveValue('hiv');
    expect(screen.getByRole('heading', HERO)).toBeVisible();
  });

  it('a suggested term searches for that term, replacing an unsubmitted draft', async () => {
    const { user, params } = renderBar('/search');
    await user.type(box(), 'draft');

    await user.click(
      screen.getByRole('button', { name: 'Pulmonary Fibrosis' })
    );

    await waitFor(() => expect(params().get('q')).toBe('Pulmonary Fibrosis'));
  });
});
