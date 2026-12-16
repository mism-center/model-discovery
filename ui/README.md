# MISM Discovery Portal UI

The frontend for the Multiscale Immune Systems Modeling (MISM) discovery portal, providing a search/upload interface for multiscale models.

## Tech Stack

- **Framework**: [React Router 7](https://reactrouter.com/) with server-side rendering
- **React**: v19
- **TypeScript**: v5.9
- **Styling**: [TailwindCSS v4](https://tailwindcss.com/) with a custom theme plugin
- **Component Library**: [HeroUI v2.8](https://www.heroui.com/)
- **Build Tool**: [Vite v7](https://vite.dev/)

## Getting Started

### Prerequisites

- Node.js (LTS recommended)
- npm

### Installation

```bash
npm install
```

### Development

Start the development server with HMR:

```bash
npm run dev
```

The application will be available at `http://localhost:5173`.

### Available Scripts

| Command                 | Description                        |
| ----------------------- | ---------------------------------- |
| `npm run dev`           | Start dev server with HMR          |
| `npm run build`         | Create a production build          |
| `npm start`             | Run the production server          |
| `npm run typecheck`     | Generate route types and run `tsc` |
| `npm test`              | Run the unit tests                 |
| `npm run test:watch`    | Run the unit tests in watch mode   |
| `npm run test:coverage` | Run the unit tests with coverage   |
| `npm run test:mutation` | Run mutation testing (Stryker)     |
| `npm run lint`          | Run ESLint                         |
| `npm run lint:fix`      | Run ESLint with auto-fix           |
| `npm run format`        | Format code with Prettier          |

## Testing

Unit tests use [Vitest](https://vitest.dev/) and [Testing Library](https://testing-library.com/docs/react-testing-library/intro/), with HTTP mocked by [MSW](https://mswjs.io/). A module's tests go in a `__tests__` directory beside it:

```
app/search/state/
├── __tests__/
│   └── url-codec.test.ts
└── url-codec.ts
```

`*.test.ts` files run in Node; `*.test.tsx` files run in jsdom. `npm run test:coverage` writes a browsable HTML report to `coverage/index.html`.

Coverage shows what ran; mutation testing shows what the tests would catch. `npm run test:mutation -- --mutate app/search/state/url-codec.ts` makes small changes to that file and reports each one no test failed on. Mutants inside class names are skipped.

### Helpers

Shared helpers live in `app/test/`:

| Import                                                                 | Use                                                                                                                                                           |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `renderWithProviders`                                                  | Render a component inside React Query, a memory router and HeroUI. Returns Testing Library's result plus `user` (user-event), `queryClient` and `location()`. |
| `renderHookWithProviders`                                              | `renderHook` inside the same providers.                                                                                                                       |
| `renderRoute`                                                          | Render a route module's component with given `loaderData`.                                                                                                    |
| `server`, `http`                                                       | The MSW server, and an `http` typed against the OpenAPI schema.                                                                                               |
| `errorResponse`                                                        | An error response for a status the endpoint's schema doesn't declare: `response.untyped(errorResponse(500))`.                                                 |
| `authHandlers`                                                         | Session endpoint handlers, for code that fetches the session itself, such as route loaders.                                                                   |
| `build*` factories                                                     | Valid API payloads and chat state; pass overrides for the fields the test is about.                                                                           |
| `stubLocationAssign`, `installFakeTimers` (`browser`)                  | Observe full-page navigation; fake timers that Testing Library and user-event can advance.                                                                    |
| `deferred`                                                             | A promise you settle yourself, for holding a response open to test pending states.                                                                            |
| `loaderArgs`, `revalidateArgs`, `hydrated`, `dehydratedWith` (`route`) | Call route loaders and `shouldRevalidate` directly, read what a loader dehydrated, and build `loaderData` for `renderRoute`.                                  |

The render helpers take `url` and `path` (for components that read route params), and `user` and `capabilities`, which seed the session the way the root loader does. Sessions default to signed out; `user: 'loading'` leaves the session unresolved. `routes` mounts more routes beside the one under test, for example a navigation target with a loader the test holds open.

```tsx
const cancelled: string[] = [];
server.use(
  http.delete('/api/v1/runs/{run_id}', ({ params, response }) => {
    cancelled.push(params.run_id);
    return response(200).json({ run: buildRun({ status: 'cancelled' }) });
  })
);
const { user } = renderWithProviders(
  <TerminateRunModal run={buildRun()} isOpen onClose={vi.fn()} />,
  { user: buildUser(), capabilities: { executor: true } }
);
await user.click(screen.getByRole('button', { name: 'Confirm' }));
await waitFor(() => expect(cancelled).toEqual(['run-1']));
```

### Conventions

- **Test behaviour, not implementation.** Assert what a user sees and can do, or what a function returns. Query by role, label or text; test ids, `container` and DOM traversal are lint errors, and class names are not behaviour.
- **Mock at the network.** Give every request the test triggers a handler with `server.use(...)`; a request without one fails the test. Don't `vi.mock` app modules. Where the request itself is the behaviour, record `params` or the body in the handler and assert on them. Build responses with `response(status).json(...)` so they are checked against the schema; `response.untyped(...)` is for statuses the schema doesn't declare.
- **Interact with `user`**, not `fireEvent`, and use `findBy*` for UI that appears asynchronously.
- **Route loaders and actions run on the server.** Test them by calling them directly in a `.test.ts` file. Test the route component with `renderRoute`.
- **One behaviour per test**, with the `it` title saying what it is (`'disables Confirm while the request is pending'`). No snapshot tests.
- **Time.** `vi.setSystemTime` pins `Date`. For fake timers in a rendering test, use `installFakeTimers()` and pass what it returns to the render helper as `userEventOptions`. Real timers, the URL and React Query's online state are restored after every test.
- **Production by default.** `import.meta.env.DEV` is `false` in tests, so they see what users see. Opt into development-only UI with `vi.stubEnv('DEV', true)`.
- **IndexedDB.** Give each test an empty database: `beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()))`, with `IDBFactory` from `fake-indexeddb`.
- **Module state.** A module that keeps state at module scope (such as the chat store) leaks it between tests. Re-import it per test: `vi.resetModules()` then `await import(...)` in `beforeEach`.

## Project Structure

```
app/
├── api/               # API hooks and service clients
├── components/
│   ├── layout/        # Global layout components
│   └── sections/
│       └── search/    # Search UI
├── contexts/          # React context providers
├── routes/            # File-based route components
├── styles/            # TailwindCSS config and custom plugins
├── root.tsx           # Root layout, providers, and error boundary
└── routes.ts          # Route definitions
```

## Building for Production

```bash
npm run build
```

The build outputs to `build/`:

```
build/
├── client/    # Static assets
└── server/    # Server-side rendering code
```

Start the production server:

```bash
npm start
```
