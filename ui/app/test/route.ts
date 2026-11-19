import {
  QueryClient,
  dehydrate,
  hydrate,
  type DehydratedState,
  type QueryKey,
} from '@tanstack/react-query';
import type { ShouldRevalidateFunctionArgs } from 'react-router';

import { TEST_ORIGIN } from './server';

type ArgsOf<Fn> = Fn extends (args: infer Args) => unknown ? Args : never;

/**
 * Arguments for calling a route's `loader` or `action` directly:
 * `loader(loaderArgs<typeof loader>('/models/m1', { params: { id: 'm1' } }))`.
 */
export function loaderArgs<Fn extends (args: never) => unknown>(
  path: string,
  options: {
    params?: Record<string, string>;
    headers?: HeadersInit;
    method?: string;
    body?: BodyInit;
    pattern?: string;
  } = {}
): ArgsOf<Fn> {
  const url = new URL(path, TEST_ORIGIN);
  const args = {
    request: new Request(url, {
      headers: options.headers,
      method: options.method,
      body: options.body,
    }),
    params: options.params ?? {},
    context: {},
    unstable_pattern: options.pattern ?? url.pathname,
  };
  return args as ArgsOf<Fn>;
}

/** Arguments for calling a route's `shouldRevalidate` directly. */
export function revalidateArgs(
  from: string,
  to: string,
  defaultShouldRevalidate: boolean
): ShouldRevalidateFunctionArgs {
  return {
    currentUrl: new URL(from, TEST_ORIGIN),
    nextUrl: new URL(to, TEST_ORIGIN),
    currentParams: {},
    nextParams: {},
    defaultShouldRevalidate,
  };
}

/** A query client holding what the browser ends up with after hydrating `state`. */
export function hydrated(state: DehydratedState): QueryClient {
  const client = new QueryClient();
  hydrate(client, state);
  return client;
}

/** A dehydrated cache holding `entries`, as a loader would hand to `renderRoute`. */
export function dehydratedWith(
  entries: Array<[QueryKey, unknown]>
): DehydratedState {
  const client = new QueryClient();
  for (const [key, value] of entries) client.setQueryData(key, value);
  return dehydrate(client);
}
