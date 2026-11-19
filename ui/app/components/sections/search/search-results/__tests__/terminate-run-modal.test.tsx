import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { cancelRun, type RunDetailItem } from '~/api';
import { runKeys } from '~/api/query/runs';
import { TerminateRunModal } from '../terminate-run-modal';

vi.mock('~/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/api')>()),
  cancelRun: vi.fn(),
}));

const run: RunDetailItem = {
  id: 'run-1',
  model_id: 'model-1',
  model_version: '1.0.0',
  status: 'running',
  error_message: '',
  log_uri: '',
  triggered_by: 'user-1',
  notes: '',
  created_at: '2026-01-01T00:00:00Z',
};

describe('TerminateRunModal', () => {
  it('cancels the run, caches the response, and closes', async () => {
    const response = { run: { ...run, status: 'cancelled' } };
    vi.mocked(cancelRun).mockResolvedValue(response);
    const queryClient = new QueryClient();
    const onClose = vi.fn();
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={queryClient}>
        <TerminateRunModal run={run} isOpen onClose={onClose} />
      </QueryClientProvider>
    );
    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'Terminate run'
    );
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(cancelRun).toHaveBeenCalledWith('run-1');
    expect(queryClient.getQueryData(runKeys.detail('run-1'))).toEqual(response);
  });
});
