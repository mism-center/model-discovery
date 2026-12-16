import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { deferred } from '~/test/deferred';
import { buildUser } from '~/test/factories';
import { renderHookWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { useUser, userQueryKey } from '../user';

describe('useUser', () => {
  it('returns the hydrated user without requesting it again', () => {
    const { result } = renderHookWithProviders(() => useUser(), {
      user: buildUser(),
    });

    expect(result.current).toEqual({ user: buildUser(), isLoading: false });
  });

  it('reports a known signed-out session as signed out, not loading', () => {
    const { result } = renderHookWithProviders(() => useUser());

    expect(result.current).toEqual({ user: null, isLoading: false });
  });

  it('reports no user and loading while the session request is in flight', async () => {
    const gate = deferred();
    server.use(
      http.get('/api/auth/me', async ({ response }) => {
        await gate.promise;
        return response(200).json(buildUser());
      })
    );
    const { result, queryClient } = renderHookWithProviders(() => useUser(), {
      user: buildUser(),
    });

    act(() => {
      void queryClient.resetQueries({ queryKey: userQueryKey });
    });

    await waitFor(() =>
      expect(result.current).toEqual({ user: null, isLoading: true })
    );
    gate.resolve();
  });

  it('returns the user from GET /api/auth/me on a cold start', async () => {
    const grace = buildUser({ name: 'Grace Hopper' });
    server.use(
      http.get('/api/auth/me', ({ response }) => response(200).json(grace))
    );
    const { result, queryClient } = renderHookWithProviders(() => useUser());

    act(() => {
      void queryClient.resetQueries({ queryKey: userQueryKey });
    });

    await waitFor(() =>
      expect(result.current).toEqual({ user: grace, isLoading: false })
    );
  });
});
