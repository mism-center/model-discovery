import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { runKeys } from '~/api/query/runs';
import { buildRun } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { TerminateRunModal } from '../terminate-run-modal';

describe('TerminateRunModal', () => {
  it('cancels the run, caches the response, and closes', async () => {
    const run = buildRun({ id: 'run-1', status: 'running' });
    const cancelled = { run: { ...run, status: 'cancelled' } };
    const cancelledIds: string[] = [];
    server.use(
      http.delete('/api/v1/runs/{run_id}', ({ params, response }) => {
        cancelledIds.push(params.run_id);
        return response(200).json(cancelled);
      })
    );
    const onClose = vi.fn();

    const { user, queryClient } = renderWithProviders(
      <TerminateRunModal run={run} isOpen onClose={onClose} />
    );
    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'Terminate run'
    );
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(cancelledIds).toEqual(['run-1']);
    expect(queryClient.getQueryData(runKeys.detail('run-1'))).toEqual(
      cancelled
    );
  });
});
