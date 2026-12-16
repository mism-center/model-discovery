import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ArgumentDTO, EntryPointDTO } from '~/api';
import {
  buildResourceFile,
  buildResourceFilesResponse,
  buildResourceSummary,
  buildRun,
  buildUserRun,
} from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { formatTimestamp } from '../run-format';
import { RunRow } from '../run-row';

type Run = Parameters<typeof buildRun>[0];

const model = buildResourceSummary({
  id: 'model-1',
  name: 'HIV Latency Model',
});

const finishedRun = buildRun({
  id: 'run-7',
  status: 'completed',
  model_version: '2.1.0',
  created_at: '2026-03-15T09:58:00Z',
  started_at: '2026-03-15T10:00:00Z',
  completed_at: '2026-03-15T10:44:12Z',
});

const FINISHED = buildUserRun({ model, run: finishedRun });
const IN_PROGRESS = buildUserRun({
  model,
  run: { ...finishedRun, status: 'running', completed_at: undefined },
});

const arg = (
  name: string,
  overrides: Partial<ArgumentDTO> = {}
): ArgumentDTO => ({
  name,
  description: '',
  data_type: 'string',
  position: 0,
  ...overrides,
});

const entrypoint = (
  command: string,
  args: ArgumentDTO[] = [],
  purpose = ''
): EntryPointDTO => ({ command, purpose, arguments: args });

const finishedWith = (overrides: Run) =>
  buildUserRun({ model, run: { ...finishedRun, ...overrides } });

const toggle = () => screen.getByRole('button', { name: /run-7/ });

const fields = () => {
  const terms = screen.getAllByRole('term');
  const defs = screen.getAllByRole('definition');
  return terms.map((t, i) => [t.textContent, defs[i].textContent]);
};

async function expand(view: ReturnType<typeof renderWithProviders>) {
  await view.user.click(toggle());
}

function serveFiles() {
  const ids: string[] = [];
  server.use(
    http.get(
      '/api/v1/resources/{resource_id}/files',
      ({ params, response }) => {
        ids.push(params.resource_id);
        return response(200).json(
          buildResourceFilesResponse([buildResourceFile()])
        );
      }
    )
  );
  return ids;
}

const rerunItem = () =>
  buildUserRun({
    model: buildResourceSummary({
      id: 'model-1',
      name: 'HIV Latency Model',
      io_spec: {
        inputs: [{ name: 'dataset', required: true, description: '' }],
      },
      entry_points: [
        entrypoint('python a.py', [arg('steps', { default: 10 })]),
        entrypoint('python b.py', [arg('steps', { default: 5 })]),
      ],
    }),
    run: buildRun({
      id: 'run-7',
      status: 'completed',
      input_resource_ids: ['res-9'],
      entrypoint: entrypoint('python b.py', [arg('steps', { default: 5 })]),
      parameters: { steps: 250 },
    }),
  });

describe('RunRow', () => {
  describe('header', () => {
    it('heads the row with the model name, then the run id, duration, resource counts and status', () => {
      renderWithProviders(
        <RunRow
          item={buildUserRun({
            model,
            run: finishedRun,
            output_resources: [
              buildResourceSummary({ id: 'o1' }),
              buildResourceSummary({ id: 'o2' }),
            ],
            input_resources: [buildResourceSummary({ id: 'i1' })],
          })}
        />
      );

      expect(
        screen.getByRole('heading', { level: 3, name: 'HIV Latency Model' })
      ).toBeInTheDocument();
      const header = within(toggle());
      expect(header.getByText('run-7')).toBeInTheDocument();
      expect(header.getByText('44m 12s')).toBeInTheDocument();
      expect(header.getByText('2 out / 1 in')).toBeInTheDocument();
      expect(header.getByText('completed')).toBeInTheDocument();
    });

    it('shows Created and Started in the header, with — for a run that has not started', () => {
      renderWithProviders(
        <RunRow
          item={buildUserRun({
            model,
            run: buildRun({
              id: 'run-7',
              status: 'registered',
              created_at: '2026-03-15T09:58:00Z',
            }),
          })}
        />
      );

      expect(fields()).toEqual([
        ['Created', formatTimestamp('2026-03-15T09:58:00Z')],
        ['Started', '—'],
      ]);
    });

    it('in single-model context, heads the row with the run id and omits the model name', () => {
      renderWithProviders(<RunRow item={FINISHED} context="single-model" />);

      expect(
        screen.getByRole('heading', { level: 3, name: 'run-7' })
      ).toBeInTheDocument();
      expect(screen.queryByText('HIV Latency Model')).not.toBeInTheDocument();
      expect(screen.getAllByText('run-7')).toHaveLength(1);
    });

    it('shows a spinner in the status of a run that has not finished', () => {
      renderWithProviders(
        <RunRow
          item={finishedWith({ status: 'registered', completed_at: undefined })}
        />
      );

      expect(within(toggle()).getByLabelText('Loading')).toBeInTheDocument();
      expect(screen.getByText('registered')).toBeInTheDocument();
    });

    it('shows no spinner for a finished run', () => {
      renderWithProviders(<RunRow item={finishedWith({ status: 'failed' })} />);

      expect(
        within(toggle()).queryByLabelText('Loading')
      ).not.toBeInTheDocument();
      expect(screen.getByText('failed')).toBeInTheDocument();
    });

    it("counts a running run's duration up every second from started_at", () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
      vi.setSystemTime(new Date('2026-03-15T12:00:08Z'));
      renderWithProviders(
        <RunRow
          item={buildUserRun({
            model,
            run: buildRun({
              id: 'run-7',
              status: 'running',
              created_at: '2026-03-15T11:59:00Z',
              started_at: '2026-03-15T12:00:00Z',
            }),
          })}
        />
      );

      expect(within(toggle()).getByText('8s')).toBeInTheDocument();

      act(() => vi.advanceTimersByTime(1000));
      expect(within(toggle()).getByText('9s')).toBeInTheDocument();

      act(() => vi.advanceTimersByTime(60_000));
      expect(within(toggle()).getByText('1m 09s')).toBeInTheDocument();
    });

    it('shows 0 out / 0 in when the run carries no resource lists', async () => {
      const view = renderWithProviders(
        <RunRow
          item={buildUserRun({
            model,
            run: buildRun({ id: 'run-7' }),
            input_resources: undefined,
            output_resources: undefined,
          })}
        />
      );

      expect(screen.getByText('0 out / 0 in')).toBeInTheDocument();

      await expand(view);

      expect(
        screen.getByText('This run produced no outputs.')
      ).toBeInTheDocument();
    });
  });

  describe('expanding', () => {
    it('starts collapsed and expands the detail panel when the header is clicked', async () => {
      const view = renderWithProviders(<RunRow item={FINISHED} />);

      expect(toggle()).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByText('Model version')).not.toBeInTheDocument();

      await expand(view);

      expect(toggle()).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByText('Model version')).toBeInTheDocument();
    });

    it('collapses the panel on a second click', async () => {
      const view = renderWithProviders(<RunRow item={FINISHED} />);
      await expand(view);

      await expand(view);

      expect(toggle()).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByText('Model version')).not.toBeInTheDocument();
    });

    it("lists the run's created, started, completed, duration, model version and id", async () => {
      const view = renderWithProviders(<RunRow item={FINISHED} />);

      await expand(view);

      expect(fields().slice(2)).toEqual([
        ['Created', formatTimestamp('2026-03-15T09:58:00Z')],
        ['Started', formatTimestamp('2026-03-15T10:00:00Z')],
        ['Completed', formatTimestamp('2026-03-15T10:44:12Z')],
        ['Duration', '44m 12s'],
        ['Model version', 'v2.1.0'],
        ['Run ID', 'run-7'],
      ]);
    });

    it('shows — for a missing completed time, duration and model version', async () => {
      const view = renderWithProviders(
        <RunRow
          item={buildUserRun({
            model,
            run: buildRun({
              id: 'run-7',
              status: 'registered',
              model_version: '',
            }),
          })}
        />
      );

      await expand(view);

      expect(fields()).toEqual(
        expect.arrayContaining([
          ['Completed', '—'],
          ['Duration', '—'],
          ['Model version', '—'],
        ])
      );
    });

    it("shows the run's error message", async () => {
      const view = renderWithProviders(
        <RunRow
          item={finishedWith({
            status: 'failed',
            error_message: 'Container exited with code 137',
          })}
        />
      );

      await expand(view);

      expect(screen.getByText('Error')).toBeInTheDocument();
      expect(screen.getByRole('code')).toHaveTextContent(
        'Container exited with code 137'
      );
    });

    it('shows no error block when the run has no error message', async () => {
      const view = renderWithProviders(<RunRow item={FINISHED} />);

      await expand(view);

      expect(screen.queryByText('Error')).not.toBeInTheDocument();
    });

    it('lists the input resources by name', async () => {
      const view = renderWithProviders(
        <RunRow
          item={buildUserRun({
            model,
            run: finishedRun,
            input_resources: [
              buildResourceSummary({ id: 'in-1', name: 'patients.csv' }),
              buildResourceSummary({ id: 'in-2', name: 'cytokines.csv' }),
            ],
          })}
        />
      );

      await expand(view);

      expect(screen.getByText('Inputs')).toBeInTheDocument();
      expect(
        screen.getAllByRole('listitem').map((li) => li.textContent)
      ).toEqual(['patients.csv', 'cytokines.csv']);
    });

    it('shows no Inputs section when the run had no inputs', async () => {
      const view = renderWithProviders(<RunRow item={FINISHED} />);

      await expand(view);

      expect(screen.queryByText('Inputs')).not.toBeInTheDocument();
    });
  });

  describe('entry point', () => {
    it("shows the entry point's command and purpose", async () => {
      const view = renderWithProviders(
        <RunRow
          item={finishedWith({
            entrypoint: entrypoint(
              'python simulate.py --fast',
              [],
              'Simulate latency'
            ),
          })}
        />
      );

      await expand(view);

      expect(screen.getByText('Entry point')).toBeInTheDocument();
      expect(screen.getByRole('code')).toHaveTextContent(
        'python simulate.py --fast'
      );
      expect(screen.getByText('Simulate latency')).toBeInTheDocument();
    });

    it('shows — for a blank entry point command', async () => {
      const view = renderWithProviders(
        <RunRow item={finishedWith({ entrypoint: entrypoint('   ') })} />
      );

      await expand(view);

      expect(screen.getByRole('code')).toHaveTextContent('—');
    });

    it('shows the value the run used for a declared argument, untagged', async () => {
      const view = renderWithProviders(
        <RunRow
          item={finishedWith({
            entrypoint: entrypoint('python a.py', [
              arg('steps', { default: 10 }),
            ]),
            parameters: { steps: 250 },
          })}
        />
      );

      await expand(view);

      expect(fields()).toContainEqual(['steps', '250']);
      expect(screen.queryByText('(default)')).not.toBeInTheDocument();
    });

    it("falls back to an argument's declared default and tags it (default)", async () => {
      const view = renderWithProviders(
        <RunRow
          item={finishedWith({
            entrypoint: entrypoint('python a.py', [
              arg('steps', { default: 10 }),
            ]),
            parameters: {},
          })}
        />
      );

      await expand(view);

      expect(fields()).toContainEqual(['steps', '10']);
      expect(screen.getByText('(default)')).toBeInTheDocument();
    });

    it('shows — without a (default) tag for an argument with no value and no default', async () => {
      const view = renderWithProviders(
        <RunRow
          item={finishedWith({
            entrypoint: entrypoint('python a.py', [arg('seed')]),
            parameters: {},
          })}
        />
      );

      await expand(view);

      expect(fields()).toContainEqual(['seed', '—']);
      expect(screen.queryByText('(default)')).not.toBeInTheDocument();
    });

    it('shows an explicit null the run sent as —, not the declared default', async () => {
      const view = renderWithProviders(
        <RunRow
          item={finishedWith({
            entrypoint: entrypoint('python a.py', [
              arg('steps', { default: 10 }),
            ]),
            parameters: { steps: null },
          })}
        />
      );

      await expand(view);

      expect(fields()).toContainEqual(['steps', '—']);
      expect(screen.queryByText('(default)')).not.toBeInTheDocument();
    });

    it('shows an empty value the run sent as —', async () => {
      const view = renderWithProviders(
        <RunRow
          item={finishedWith({
            entrypoint: entrypoint('python a.py', [arg('label')]),
            parameters: { label: '' },
          })}
        />
      );

      await expand(view);

      expect(fields()).toContainEqual(['label', '—']);
    });

    it('lists the sent parameters when the entry point declares no arguments', async () => {
      const view = renderWithProviders(
        <RunRow
          item={finishedWith({
            entrypoint: { command: 'python a.py', purpose: '' },
            parameters: { steps: 5 },
          })}
        />
      );

      await expand(view);

      expect(fields().slice(-2)).toEqual([
        ['Run ID', 'run-7'],
        ['steps', '5'],
      ]);
    });

    it('formats object and boolean argument values', async () => {
      const view = renderWithProviders(
        <RunRow
          item={finishedWith({
            entrypoint: entrypoint('python a.py', [
              arg('config'),
              arg('verbose'),
            ]),
            parameters: { config: { a: 1 }, verbose: false },
          })}
        />
      );

      await expand(view);

      expect(fields()).toEqual(
        expect.arrayContaining([
          ['config', '{"a":1}'],
          ['verbose', 'false'],
        ])
      );
    });

    it("lists parameters the entry point doesn't declare after the declared ones", async () => {
      const view = renderWithProviders(
        <RunRow
          item={finishedWith({
            entrypoint: entrypoint('python a.py', [
              arg('steps', { default: 10 }),
            ]),
            parameters: { extra_flag: 'on', steps: 5 },
          })}
        />
      );

      await expand(view);

      expect(fields().slice(-2)).toEqual([
        ['steps', '5'],
        ['extra_flag', 'on'],
      ]);
    });

    it('shows no entry point section when the run has none', async () => {
      const view = renderWithProviders(<RunRow item={FINISHED} />);

      await expand(view);

      expect(screen.queryByText('Entry point')).not.toBeInTheDocument();
      expect(screen.queryByRole('code')).not.toBeInTheDocument();
    });
  });

  describe('outputs', () => {
    it("shows a finished run's output files", async () => {
      const ids = serveFiles();
      const view = renderWithProviders(
        <RunRow
          item={buildUserRun({
            model,
            run: finishedRun,
            output_resources: [
              buildResourceSummary({ id: 'out-1', name: 'simulation-output' }),
            ],
          })}
        />
      );

      await expand(view);

      expect(screen.getByText('Outputs')).toBeInTheDocument();
      expect(screen.getByText('simulation-output')).toBeInTheDocument();
      await screen.findByText('README.md');
      expect(ids).toEqual(['out-1']);
    });

    it('says a finished run produced no outputs', async () => {
      const view = renderWithProviders(<RunRow item={FINISHED} />);

      await expand(view);

      expect(
        screen.getByText('This run produced no outputs.')
      ).toBeInTheDocument();
    });

    it('shows no outputs section, and fetches no files, for a run still in progress', async () => {
      const ids = serveFiles();
      const view = renderWithProviders(
        <RunRow
          item={{
            ...IN_PROGRESS,
            output_resources: [buildResourceSummary({ id: 'out-1' })],
          }}
        />
      );

      await expand(view);

      expect(screen.queryByText('Outputs')).not.toBeInTheDocument();
      expect(ids).toEqual([]);
    });
  });

  describe('actions', () => {
    it("links View model to the run's model page", async () => {
      const view = renderWithProviders(<RunRow item={FINISHED} />);

      await expand(view);

      expect(screen.getByText('View model')).toHaveAttribute(
        'href',
        '/models/model-1'
      );
    });

    it('omits View model in single-model context', async () => {
      const view = renderWithProviders(
        <RunRow item={FINISHED} context="single-model" />
      );

      await expand(view);

      expect(screen.queryByText('View model')).not.toBeInTheDocument();
    });

    it('offers Rerun, not Abort, for a finished run', async () => {
      const view = renderWithProviders(
        <RunRow item={finishedWith({ status: 'cancelled' })} />
      );

      await expand(view);

      expect(screen.getByRole('button', { name: 'Rerun' })).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Abort' })
      ).not.toBeInTheDocument();
    });

    it('offers Abort, not Rerun, for a run in progress', async () => {
      const view = renderWithProviders(
        <RunRow
          item={finishedWith({ status: 'registered', completed_at: undefined })}
        />
      );

      await expand(view);

      expect(screen.getByRole('button', { name: 'Abort' })).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Rerun' })
      ).not.toBeInTheDocument();
    });

    it("Rerun opens the run dialog for the run's model", async () => {
      const view = renderWithProviders(<RunRow item={FINISHED} />);
      await expand(view);

      await view.user.click(screen.getByRole('button', { name: 'Rerun' }));

      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('Run model');
      expect(dialog).toHaveTextContent('HIV Latency Model');
    });

    describe('rerunning with a prior run', () => {
      it("Rerun relaunches with the prior run's inputs, entry point and arguments", async () => {
        const calls: { id: string; body: unknown }[] = [];
        server.use(
          http.post(
            '/api/v1/models/{model_id}/runs',
            async ({ params, request, response }) => {
              calls.push({ id: params.model_id, body: await request.json() });
              return response(201).json({
                id: 'run-8',
                model_id: 'model-1',
                model_version: '2.1.0',
                status: 'registered',
                created_at: '2026-03-15T11:00:00Z',
              });
            }
          )
        );
        const view = renderWithProviders(<RunRow item={rerunItem()} />);
        await expand(view);
        await view.user.click(screen.getByRole('button', { name: 'Rerun' }));
        await screen.findByRole('dialog');

        await view.user.click(
          screen.getByRole('button', { name: 'Launch run' })
        );

        await waitFor(() =>
          expect(calls).toEqual([
            {
              id: 'model-1',
              body: {
                input_resource_ids: ['res-9'],
                entrypoint_index: 1,
                arguments: { steps: '250' },
                notes: '',
                mode: 'batch',
              },
            },
          ])
        );
      });

      it('reopening Rerun discards edits from a cancelled attempt', async () => {
        const view = renderWithProviders(<RunRow item={rerunItem()} />);
        await expand(view);
        await view.user.click(screen.getByRole('button', { name: 'Rerun' }));
        await screen.findByRole('dialog');
        const steps = screen.getByRole('textbox', { name: 'steps' });
        await view.user.clear(steps);
        await view.user.type(steps, '7');
        await view.user.click(screen.getByRole('button', { name: 'Cancel' }));
        await waitFor(() =>
          expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        );

        await view.user.click(screen.getByRole('button', { name: 'Rerun' }));
        await screen.findByRole('dialog');

        expect(screen.getByRole('textbox', { name: 'steps' })).toHaveValue(
          '250'
        );
      });
    });

    it('Abort confirms, then cancels this run', async () => {
      const cancelled: string[] = [];
      server.use(
        http.delete('/api/v1/runs/{run_id}', ({ params, response }) => {
          cancelled.push(params.run_id);
          return response(200).json({
            run: buildRun({ id: 'run-7', status: 'cancelled' }),
          });
        })
      );
      const view = renderWithProviders(<RunRow item={IN_PROGRESS} />);
      await expand(view);

      await view.user.click(screen.getByRole('button', { name: 'Abort' }));
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('Terminate run');
      expect(dialog).toHaveTextContent('run-7');
      await view.user.click(
        within(dialog).getByRole('button', { name: 'Confirm' })
      );

      await waitFor(() => expect(cancelled).toEqual(['run-7']));
      await waitFor(() =>
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      );
    });
  });

  describe('deep link', () => {
    it('starts expanded and scrolls into view when deep-linked', () => {
      const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');

      renderWithProviders(<RunRow item={FINISHED} defaultExpanded />);

      expect(toggle()).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByText('Model version')).toBeInTheDocument();
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(scroll).toHaveBeenCalledWith({
        block: 'center',
        behavior: 'smooth',
      });
      expect(scroll.mock.contexts[0]).toContainElement(toggle());
    });

    it('does not scroll a row that is not deep-linked', () => {
      const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');

      renderWithProviders(<RunRow item={FINISHED} />);

      expect(scroll).not.toHaveBeenCalled();
      expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    });

    it('expands and scrolls when defaultExpanded turns true after mount', () => {
      const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
      const { rerender } = renderWithProviders(<RunRow item={FINISHED} />);

      rerender(<RunRow item={FINISHED} defaultExpanded />);

      expect(toggle()).toHaveAttribute('aria-expanded', 'true');
      expect(scroll).toHaveBeenCalledTimes(1);
    });

    it('lets the user collapse a deep-linked row', async () => {
      const view = renderWithProviders(
        <RunRow item={FINISHED} defaultExpanded />
      );

      await expand(view);

      expect(toggle()).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByText('Model version')).not.toBeInTheDocument();
    });
  });
});
