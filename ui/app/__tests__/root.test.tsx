import { render, screen } from '@testing-library/react';
import {
  Outlet,
  createRoutesStub,
  data,
  useParams,
  useRouteError,
} from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import App, { ErrorBoundary } from '../root';

function renderErrorAt(url: string, loader?: () => unknown) {
  const Stub = createRoutesStub([
    {
      id: 'root',
      path: '/',
      Component: Outlet,
      ErrorBoundary: () => (
        <ErrorBoundary error={useRouteError()} params={useParams()} />
      ),
      HydrateFallback: () => null,
      children: [{ path: 'boom', loader, Component: () => null }],
    },
  ]);
  render(<Stub initialEntries={[url]} />);
}

describe('App', () => {
  it('renders the page the URL matches', () => {
    const Stub = createRoutesStub([
      {
        path: '/',
        Component: App,
        children: [{ path: 'runs', Component: () => <p>My Runs page</p> }],
      },
    ]);

    render(<Stub initialEntries={['/runs']} />);

    expect(screen.getByText('My Runs page')).toBeInTheDocument();
  });
});

describe('ErrorBoundary', () => {
  it('shows a 404 page for a URL no route matches', async () => {
    renderErrorAt('/no-such-page');

    expect(
      await screen.findByRole('heading', { level: 1, name: '404' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('The requested page could not be found.')
    ).toBeInTheDocument();
  });

  it("shows an error response's status text", async () => {
    renderErrorAt('/boom', () => {
      throw data(null, { status: 503, statusText: 'Service Unavailable' });
    });

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Error' })
    ).toBeInTheDocument();
    expect(screen.getByText('Service Unavailable')).toBeInTheDocument();
  });

  it('falls back to a generic message when an error response has no status text', async () => {
    renderErrorAt('/boom', () => {
      throw new Response(null, { status: 500 });
    });

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Error' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('An unexpected error occurred.')
    ).toBeInTheDocument();
  });

  it("shows a thrown error's message and stack in development", async () => {
    vi.stubEnv('DEV', true);
    renderErrorAt('/boom', () => {
      throw new Error('Database exploded');
    });

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Oops!' })
    ).toBeInTheDocument();
    expect(screen.getByText('Database exploded')).toBeInTheDocument();
    expect(screen.getByRole('code')).toHaveTextContent(
      /^Error: Database exploded/
    );
  });

  it("hides a thrown error's message and stack in production", async () => {
    vi.stubEnv('DEV', false);
    renderErrorAt('/boom', () => {
      throw new Error('Database exploded');
    });

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Oops!' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('An unexpected error occurred.')
    ).toBeInTheDocument();
    expect(screen.queryByText('Database exploded')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/^Error: Database exploded/)
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('code')).not.toBeInTheDocument();
  });
});
