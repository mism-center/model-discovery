import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Outlet, createRoutesStub } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deferred } from '~/test/deferred';
import { NavigationProgress } from '../navigation-progress';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime });
});

afterEach(() => {
  vi.useRealTimers();
});

type Gate = ReturnType<typeof deferred<null>>;

function setup() {
  const slow = deferred<null>();
  const other = deferred<null>();
  const filter = deferred<null>();
  const Stub = createRoutesStub([
    {
      path: '/',
      Component: () => (
        <>
          <section aria-label="Navigation progress">
            <NavigationProgress />
          </section>
          <Outlet />
        </>
      ),
      children: [
        {
          id: 'home',
          index: true,
          loader: ({ request }) =>
            new URL(request.url).searchParams.has('q') ? filter.promise : null,
          Component: () => (
            <>
              <Link to="/slow">Slow page</Link>
              <Link to="/?q=hiv">Filter</Link>
            </>
          ),
        },
        {
          path: 'slow',
          loader: () => slow.promise,
          Component: () => <Link to="/other-slow">Other slow page</Link>,
        },
        {
          path: 'other-slow',
          loader: () => other.promise,
          Component: () => <p>Arrived</p>,
        },
      ],
    },
  ]);
  render(
    <Stub
      initialEntries={['/']}
      hydrationData={{ loaderData: { home: null } }}
    />
  );
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  return { user, slow, other, filter };
}

const elapse = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const settle = (gate: Gate) =>
  act(async () => {
    gate.resolve(null);
    await vi.advanceTimersByTimeAsync(0);
  });

function bar() {
  return screen.getByRole('region', { name: 'Navigation progress' });
}

async function clickLink(user: ReturnType<typeof setup>['user'], name: string) {
  await user.click(screen.getByRole('link', { name }));
  await elapse(0);
}

describe('NavigationProgress', () => {
  it('shows nothing when no navigation is in flight', async () => {
    setup();

    await elapse(1000);

    expect(bar()).toBeEmptyDOMElement();
  });

  it('appears once a route change has been in flight for 80ms', async () => {
    const { user } = setup();

    await clickLink(user, 'Slow page');
    await elapse(79);
    expect(bar()).toBeEmptyDOMElement();
    await elapse(1);
    expect(bar()).not.toBeEmptyDOMElement();
  });

  it('never shows for a route change that finishes within 80ms', async () => {
    const { user, slow } = setup();

    await clickLink(user, 'Slow page');
    await elapse(79);
    await settle(slow);
    expect(bar()).toBeEmptyDOMElement();
    await elapse(1000);
    expect(bar()).toBeEmptyDOMElement();
  });

  it('stays visible for at least 320ms when the route change ends sooner', async () => {
    const { user, slow } = setup();

    await clickLink(user, 'Slow page');
    await elapse(80);
    await elapse(100);
    await settle(slow);
    expect(bar()).not.toBeEmptyDOMElement();
    await elapse(219);
    expect(bar()).not.toBeEmptyDOMElement();
    await elapse(1);
    expect(bar()).toBeEmptyDOMElement();
  });

  it('hides as soon as the route change ends once it has been visible 320ms', async () => {
    const { user, slow } = setup();

    await clickLink(user, 'Slow page');
    await elapse(80);
    await elapse(320);
    await settle(slow);

    expect(bar()).toBeEmptyDOMElement();
  });

  it('stays visible through a second route change that starts during the hold', async () => {
    const { user, slow } = setup();

    await clickLink(user, 'Slow page');
    await elapse(80);
    await elapse(100);
    await settle(slow);
    await clickLink(user, 'Other slow page');
    await elapse(400);

    expect(bar()).not.toBeEmptyDOMElement();
  });

  it('ignores navigations that change only the query string', async () => {
    const { user, filter } = setup();

    await clickLink(user, 'Filter');
    await elapse(1000);

    expect(bar()).toBeEmptyDOMElement();
    await settle(filter);
  });
});
