import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { deferred } from '~/test/deferred';
import { buildCapabilities, buildUser } from '~/test/factories';
import { renderHookWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { capabilitiesQueryKey, useCapabilities } from '../capabilities';

describe('useCapabilities', () => {
  it('returns the hydrated capabilities without requesting them again', () => {
    const { result } = renderHookWithProviders(() => useCapabilities(), {
      user: buildUser(),
      capabilities: { upload_reviewer: true, executor: true },
    });

    expect(result.current.capabilities).toEqual(
      buildCapabilities({ upload_reviewer: true, executor: true })
    );
    expect(result.current.isLoading).toBe(false);
  });

  it('answers can(role) from the same capabilities', () => {
    const { result } = renderHookWithProviders(() => useCapabilities(), {
      user: buildUser(),
      capabilities: { upload_reviewer: true },
    });

    expect(result.current.can('upload_reviewer')).toBe(true);
    expect(result.current.can('uploader')).toBe(false);
  });

  it('reports no capabilities, never undefined, while the request is in flight', async () => {
    const gate = deferred();
    server.use(
      http.get('/api/auth/capabilities', async ({ response }) => {
        await gate.promise;
        return response(200).json(buildCapabilities({ executor: true }));
      })
    );
    const { result, queryClient } = renderHookWithProviders(
      () => useCapabilities(),
      { user: buildUser(), capabilities: { executor: true } }
    );

    act(() => {
      void queryClient.resetQueries({ queryKey: capabilitiesQueryKey });
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(true);
      expect(result.current.capabilities).toEqual(buildCapabilities());
      expect(result.current.can('executor')).toBe(false);
    });
    gate.resolve();
  });

  it('returns capabilities from GET /api/auth/capabilities on a cold start', async () => {
    server.use(
      http.get('/api/auth/capabilities', ({ response }) =>
        response(200).json(buildCapabilities({ uploader: true }))
      )
    );
    const { result, queryClient } = renderHookWithProviders(
      () => useCapabilities(),
      { user: buildUser() }
    );

    act(() => {
      void queryClient.resetQueries({ queryKey: capabilitiesQueryKey });
    });

    await waitFor(() => {
      expect(result.current.capabilities).toEqual(
        buildCapabilities({ uploader: true })
      );
      expect(result.current.isLoading).toBe(false);
    });
  });
});
