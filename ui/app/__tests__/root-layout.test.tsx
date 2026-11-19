import { addToast, Link } from '@heroui/react';
import { QueryClient, dehydrate } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { Outlet, createRoutesStub, type MetaFunction } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { capabilitiesQueryKey } from '~/api/auth/capabilities';
import { userQueryKey, type CurrentUser } from '~/api/auth/user';
import { getQueryClient } from '~/api/query/query-client';
import {
  buildCapabilities,
  buildErrorResponse,
  buildUser,
} from '~/test/factories';
import { http, server } from '~/test/server';
import { Layout } from '../root';

afterEach(() => getQueryClient().clear());

// Layout renders <html>, so these tests mount it on `document`. Keep them in a
// file of their own: once any root has mounted in a div, React marks `document`
// as listening and attaches no event handlers for a root mounted on it later,
// so clicks never reach the page.
function renderLayout({
  url = '/',
  user = null,
  page = <p>Page body</p>,
  pageMeta,
}: {
  url?: string;
  user?: CurrentUser | null;
  page?: ReactNode;
  pageMeta?: MetaFunction;
} = {}) {
  const source = new QueryClient();
  source.setQueryData(userQueryKey, user);
  source.setQueryData(capabilitiesQueryKey, buildCapabilities());
  const Stub = createRoutesStub([
    {
      id: 'root',
      path: '/',
      Component: () => (
        <Layout>
          <Outlet />
        </Layout>
      ),
      children: [
        { index: true, Component: () => page, meta: pageMeta },
        { path: 'search', Component: () => <p>Search page</p> },
      ],
    },
  ]);
  const events = userEvent.setup();
  render(
    <Stub
      initialEntries={[url]}
      hydrationData={{
        loaderData: { root: { dehydratedState: dehydrate(source) } },
      }}
    />,
    { container: document }
  );
  return { user: events };
}

describe('Layout', () => {
  it('renders the page inside the site chrome', () => {
    renderLayout();

    expect(screen.getByText('Page body')).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
  });

  it("shows the signed-in header on first paint from root's loader data", () => {
    renderLayout({ user: buildUser() });

    expect(
      screen.getByRole('button', { name: 'Account menu' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Sign in' })
    ).not.toBeInTheDocument();
    expect(getQueryClient().isFetching()).toBe(0);
  });

  it("renders the site chrome without root's loader data, as on a 404 page", async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response(401).json(buildErrorResponse({ code: 'unauthenticated' }))
      ),
      http.get('/api/auth/capabilities', ({ response }) =>
        response(401).json(buildErrorResponse({ code: 'unauthenticated' }))
      )
    );
    const Stub = createRoutesStub([
      {
        id: 'root',
        path: '/',
        Component: () => (
          <Layout>
            <p>Page not found</p>
          </Layout>
        ),
      },
    ]);

    render(<Stub />, { container: document });

    expect(screen.getByText('Page not found')).toBeInTheDocument();
    expect(
      await screen.findByRole('link', { name: 'Sign in' })
    ).toBeInTheDocument();
  });

  it('shows the sign-in failure banner on any page', () => {
    renderLayout({
      url: '/?auth_error=access_denied&auth_error_description=Login%20cancelled',
    });

    expect(screen.getByText('Sign-in failed')).toBeInTheDocument();
    expect(screen.getByText('Login cancelled')).toBeInTheDocument();
  });

  it('lets pages raise toasts', async () => {
    const { user } = renderLayout({
      page: (
        <button
          type="button"
          onClick={() => addToast({ title: 'Run started' })}
        >
          Notify
        </button>
      ),
    });

    await user.click(screen.getByRole('button', { name: 'Notify' }));

    expect(await screen.findByText('Run started')).toBeInTheDocument();
  });

  it('routes HeroUI links through the client router', async () => {
    const { user } = renderLayout({
      page: <Link href="/search">Go to search</Link>,
    });

    await user.click(screen.getByRole('link', { name: 'Go to search' }));

    expect(await screen.findByText('Search page')).toBeInTheDocument();
  });

  it("puts the page's title in the document head", () => {
    renderLayout({ pageMeta: () => [{ title: 'My Runs | MISM' }] });

    expect(document.title).toBe('My Runs | MISM');
  });

  it('declares the document language as English', () => {
    renderLayout();

    expect(document.documentElement).toHaveAttribute('lang', 'en');
  });
});
