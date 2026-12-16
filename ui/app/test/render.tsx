import { HeroUIProvider, ToastProvider } from '@heroui/react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import {
  render,
  renderHook,
  type RenderOptions,
  type RenderHookOptions,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  createContext,
  use,
  useEffect,
  type ComponentType,
  type ReactNode,
} from 'react';
import {
  createRoutesStub,
  useHref,
  useLocation,
  useNavigate,
  type Location,
} from 'react-router';

import {
  capabilitiesQueryKey,
  type AuthCapabilities,
} from '~/api/auth/capabilities';
import { userQueryKey, type CurrentUser } from '~/api/auth/user';
import { createQueryClient } from '~/api/query/query-client';
import { buildCapabilities } from './factories';
import { pendingAuthHandlers, server, TEST_ORIGIN } from './server';

export interface ProviderOptions {
  /** URL the router starts at. Defaults to `/`. */
  url?: string;
  /**
   * Route pattern the UI is mounted at, such as `/models/:id` for a component
   * that reads params. Defaults to the pathname of `url`.
   */
  path?: string;
  /**
   * Signed-in user, or `null` (the default) for signed out. Seeded into the
   * cache as the root loader hydrates it in the app, so no auth request is made.
   * `'loading'` leaves the session unresolved: its requests never answer.
   */
  user?: CurrentUser | null | 'loading';
  /** Capabilities granted; any not listed are `false`. */
  capabilities?: Partial<AuthCapabilities>;
  queryClient?: QueryClient;
  /**
   * More routes beside the one under test, such as a navigation target whose
   * loader the test holds open to observe a pending navigation.
   */
  routes?: StubRoute[];
}

type StubRoute = Parameters<typeof createRoutesStub>[0][number];

interface UserEventOptions {
  /** Options for the returned `user`, e.g. `{ advanceTimers: vi.advanceTimersByTime }` under fake timers. */
  userEventOptions?: Parameters<typeof userEvent.setup>[0];
}

/** The app's query client, minus retries so a failing request fails at once. */
export function createTestQueryClient(): QueryClient {
  const client = createQueryClient();
  client.setDefaultOptions({
    queries: { ...client.getDefaultOptions().queries, retry: false },
    mutations: { retry: false },
  });
  return client;
}

/**
 * Render `ui` inside the app's providers: React Query, a memory router, and
 * HeroUI wired to that router.
 *
 * `location()` returns where the router is now, for asserting navigation.
 */
export function renderWithProviders(
  ui: ReactNode,
  options: ProviderOptions &
    UserEventOptions &
    Omit<RenderOptions, 'wrapper' | 'queries'> = {}
) {
  const {
    url,
    path,
    user,
    capabilities,
    queryClient,
    routes,
    userEventOptions,
    ...renderOptions
  } = options;
  const userEvents = userEvent.setup(userEventOptions);
  const app = createApp(SlotContent, {
    url,
    path,
    user,
    capabilities,
    queryClient,
    routes,
  });
  const result = render(ui, { ...renderOptions, wrapper: app.Wrapper });
  return {
    ...result,
    user: userEvents,
    queryClient: app.queryClient,
    location: app.location,
  };
}

/** `renderHook` inside the same providers as `renderWithProviders`. */
export function renderHookWithProviders<Result, Props>(
  hook: (props: Props) => Result,
  options: ProviderOptions &
    Omit<RenderHookOptions<Props>, 'wrapper' | 'queries'> = {}
) {
  const { url, path, user, capabilities, queryClient, routes, ...hookOptions } =
    options;
  const app = createApp(SlotContent, {
    url,
    path,
    user,
    capabilities,
    queryClient,
    routes,
  });
  const result = renderHook(hook, { ...hookOptions, wrapper: app.Wrapper });
  return { ...result, queryClient: app.queryClient, location: app.location };
}

interface RouteModule {
  // `never` admits any route component's props; the router supplies them.
  default: ComponentType<never>;
}

/**
 * Render a route module's component as the router would, handing it
 * `loaderData` as though its loader had already run.
 *
 * Loaders run on the server: test them by calling them directly in a
 * `.test.ts` file, not through this.
 */
export function renderRoute(
  route: RouteModule,
  options: ProviderOptions & UserEventOptions & { loaderData?: unknown } = {}
) {
  const { loaderData, userEventOptions, ...providerOptions } = options;
  const userEvents = userEvent.setup(userEventOptions);
  const app = createApp(
    route.default as ComponentType<Record<string, unknown>>,
    providerOptions,
    loaderData
  );
  const result = render(<app.Wrapper />);
  return {
    ...result,
    user: userEvents,
    queryClient: app.queryClient,
    location: app.location,
  };
}

const ROUTE_ID = 'under-test';

const Slot = createContext<ReactNode>(null);

function SlotContent() {
  return use(Slot);
}

function createApp(
  Component: ComponentType<Record<string, unknown>>,
  options: ProviderOptions,
  loaderData?: unknown
) {
  const queryClient = options.queryClient ?? createTestQueryClient();
  if (options.user === 'loading') {
    server.use(...pendingAuthHandlers());
  } else {
    queryClient.setQueryData(userQueryKey, options.user ?? null);
    queryClient.setQueryData(
      capabilitiesQueryKey,
      buildCapabilities(options.capabilities)
    );
  }

  const url = options.url ?? '/';
  let current: Location | undefined;
  const track = (location: Location) => {
    current = location;
  };

  const Stub = createRoutesStub([
    {
      id: ROUTE_ID,
      path: options.path ?? new URL(url, TEST_ORIGIN).pathname,
      Component: (props: Record<string, unknown>) => (
        <RouterBoundProviders>
          <LocationTracker onChange={track} />
          <Component {...props} />
        </RouterBoundProviders>
      ),
    },
    ...(options.routes ?? []).map((route) => withProviders(route, track)),
    { path: '*', Component: () => <LocationTracker onChange={track} /> },
  ]);

  const hydrationData =
    loaderData === undefined
      ? undefined
      : { loaderData: { [ROUTE_ID]: loaderData } };

  function Wrapper({ children }: { children?: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <Slot value={children}>
          <Stub initialEntries={[url]} hydrationData={hydrationData} />
        </Slot>
      </QueryClientProvider>
    );
  }

  function location(): Location {
    if (!current) throw new Error('The router has not rendered yet.');
    return current;
  }

  return { Wrapper, queryClient, location };
}

function withProviders(
  route: StubRoute,
  track: (location: Location) => void
): StubRoute {
  if (!route.Component) return route;
  const Component = route.Component as ComponentType<Record<string, unknown>>;
  return {
    ...route,
    Component: (props: Record<string, unknown>) => (
      <RouterBoundProviders>
        <LocationTracker onChange={track} />
        <Component {...props} />
      </RouterBoundProviders>
    ),
  };
}

function RouterBoundProviders({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  return (
    <HeroUIProvider navigate={navigate} useHref={useHref}>
      <ToastProvider />
      {children}
    </HeroUIProvider>
  );
}

function LocationTracker({
  onChange,
}: {
  onChange: (location: Location) => void;
}) {
  const location = useLocation();
  useEffect(() => onChange(location), [location, onChange]);
  return null;
}
