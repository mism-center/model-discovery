import { describe, expect, it, vi } from 'vitest';

import type { RunStatus } from '~/api/endpoints/runs';
import { buildResourceSummary, buildRun, buildUserRun } from '~/test/factories';

import {
  activeFilterCount,
  applyFilters,
  modelBuckets,
  parseRunFilters,
  type RunFilters,
} from '../run-filters';

const noFilters: RunFilters = { q: '', models: [], hasOutputs: false };

const filters = (overrides: Partial<RunFilters> = {}): RunFilters => ({
  ...noFilters,
  ...overrides,
});

interface RunItemOptions {
  id: string;
  modelId?: string;
  modelName?: string;
  status?: RunStatus;
  createdAt?: string;
  notes?: string;
  outputIds?: string[];
  inputs?: string[];
  outputs?: string[];
}

const runItem = ({
  id,
  modelId = 'm-alpha',
  modelName = 'Alpha',
  status = 'completed',
  createdAt = '2026-01-05T12:00:00Z',
  notes = '',
  outputIds,
  inputs = [],
  outputs = [],
}: RunItemOptions) =>
  buildUserRun({
    model: buildResourceSummary({ id: modelId, name: modelName }),
    run: buildRun({
      id,
      status,
      created_at: createdAt,
      notes,
      output_resource_ids: outputIds,
    }),
    input_resources: inputs.map((name) =>
      buildResourceSummary({ id: `in-${name}`, name })
    ),
    output_resources: outputs.map((name) =>
      buildResourceSummary({ id: `out-${name}`, name })
    ),
  });

const ids = (items: ReturnType<typeof runItem>[]) =>
  items.map((item) => item.run.id);

describe('parseRunFilters', () => {
  it('reads no filters from empty params', () => {
    expect(parseRunFilters(new URLSearchParams())).toEqual({
      status: undefined,
      q: '',
      models: [],
      from: undefined,
      to: undefined,
      hasOutputs: false,
    });
  });

  it('reads every facet, including repeated models', () => {
    const params = new URLSearchParams(
      'status=failed&q=hiv&model=m-alpha&model=m-beta&from=2026-01-01&to=2026-01-31&outputs=1'
    );
    expect(parseRunFilters(params)).toEqual({
      status: 'failed',
      q: 'hiv',
      models: ['m-alpha', 'm-beta'],
      from: '2026-01-01',
      to: '2026-01-31',
      hasOutputs: true,
    });
  });

  it.each(['registered', 'running', 'completed', 'failed', 'cancelled'])(
    'accepts the known run status %s',
    (status) => {
      expect(parseRunFilters(new URLSearchParams({ status })).status).toBe(
        status
      );
    }
  );

  it.each(['pending', 'FAILED', ''])(
    'treats an unknown, mis-cased or empty status (%j) as all',
    (status) => {
      expect(
        parseRunFilters(new URLSearchParams({ status })).status
      ).toBeUndefined();
    }
  );

  it.each(['0', 'true', 'yes'])(
    'enables the outputs filter only for outputs=1 (not %j)',
    (outputs) => {
      expect(parseRunFilters(new URLSearchParams({ outputs })).hasOutputs).toBe(
        false
      );
    }
  );

  it('keeps the free-text query verbatim, untrimmed', () => {
    expect(parseRunFilters(new URLSearchParams('q=hiv%20')).q).toBe('hiv ');
  });
});

describe('activeFilterCount', () => {
  it('is 0 with no filters', () => {
    expect(activeFilterCount(filters())).toBe(0);
  });

  it('counts a multi-model selection and a two-ended date range once each', () => {
    expect(
      activeFilterCount(
        filters({
          q: 'hiv',
          models: ['m-alpha', 'm-beta'],
          from: '2026-01-01',
          to: '2026-01-31',
          hasOutputs: true,
        })
      )
    ).toBe(4);
  });

  it.each([{ from: '2026-01-01' }, { to: '2026-01-31' }])(
    'counts a date range with only one bound (%j)',
    (bound) => {
      expect(activeFilterCount(filters(bound))).toBe(1);
    }
  );

  it('ignores a whitespace-only query', () => {
    expect(activeFilterCount(filters({ q: '   ' }))).toBe(0);
  });
});

describe('applyFilters', () => {
  it('returns every run in the given order when no filter is active', () => {
    const runs = [
      runItem({ id: 'run-c', modelName: 'Zeta', notes: 'third pass' }),
      runItem({ id: 'run-a', modelName: 'Alpha', notes: 'first pass' }),
      runItem({ id: 'run-b', modelName: 'Mu', notes: 'second pass' }),
    ];
    expect(ids(applyFilters(runs, filters()))).toEqual([
      'run-c',
      'run-a',
      'run-b',
    ]);
  });

  it('keeps only runs with the selected status', () => {
    const runs = [
      runItem({ id: 'run-1', status: 'failed' }),
      runItem({ id: 'run-2', status: 'completed' }),
      runItem({ id: 'run-3', status: 'failed' }),
    ];
    expect(ids(applyFilters(runs, filters({ status: 'failed' })))).toEqual([
      'run-1',
      'run-3',
    ]);
  });

  it('keeps runs of any selected model', () => {
    const runs = [
      runItem({ id: 'run-1', modelId: 'm-alpha' }),
      runItem({ id: 'run-2', modelId: 'm-beta', modelName: 'Beta' }),
      runItem({ id: 'run-3', modelId: 'm-gamma', modelName: 'Gamma' }),
    ];
    expect(
      ids(applyFilters(runs, filters({ models: ['m-alpha', 'm-gamma'] })))
    ).toEqual(['run-1', 'run-3']);
  });

  it('includes runs created on the from date', () => {
    const runs = [
      runItem({ id: 'run-early', createdAt: '2026-01-04T23:59:59Z' }),
      runItem({ id: 'run-on', createdAt: '2026-01-05T00:00:00Z' }),
      runItem({ id: 'run-late', createdAt: '2026-01-06T12:00:00Z' }),
    ];
    expect(ids(applyFilters(runs, filters({ from: '2026-01-05' })))).toEqual([
      'run-on',
      'run-late',
    ]);
  });

  it('includes the whole of the to date', () => {
    const runs = [
      runItem({ id: 'run-on', createdAt: '2026-01-05T23:59:59Z' }),
      runItem({ id: 'run-after', createdAt: '2026-01-06T00:00:00Z' }),
    ];
    expect(ids(applyFilters(runs, filters({ to: '2026-01-05' })))).toEqual([
      'run-on',
    ]);
  });

  it("compares the UTC calendar date of created_at whatever the viewer's zone", () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    const runs = [
      runItem({ id: 'run-utc-5th', createdAt: '2026-01-05T02:00:00Z' }),
      runItem({ id: 'run-utc-4th', createdAt: '2026-01-04T20:00:00Z' }),
    ];
    expect(
      ids(applyFilters(runs, filters({ from: '2026-01-05', to: '2026-01-05' })))
    ).toEqual(['run-utc-5th']);
  });

  it('with hasOutputs keeps only runs that produced outputs', () => {
    const runs = [
      runItem({ id: 'run-with', outputIds: ['r1'], outputs: ['result.csv'] }),
      runItem({ id: 'run-empty', outputIds: [], outputs: [] }),
      runItem({ id: 'run-missing' }),
    ];
    expect(ids(applyFilters(runs, filters({ hasOutputs: true })))).toEqual([
      'run-with',
    ]);
  });

  it.each([
    [
      'model name',
      runItem({ id: 'run-hit', modelName: 'Zebrafish Fin Regeneration' }),
    ],
    ['run id', runItem({ id: 'zebrafish-run' })],
    ['notes', runItem({ id: 'run-hit', notes: 'zebrafish baseline' })],
    [
      'input resource name',
      runItem({ id: 'run-hit', inputs: ['zebrafish-params.csv'] }),
    ],
    [
      'output resource name',
      runItem({ id: 'run-hit', outputs: ['zebrafish-out.csv'] }),
    ],
  ])('free text searches the %s', (_field, hit) => {
    const runs = [
      runItem({ id: 'run-decoy', modelName: 'Lung Fibrosis' }),
      hit,
    ];
    expect(ids(applyFilters(runs, filters({ q: 'zebrafish' })))).toEqual([
      hit.run.id,
    ]);
  });

  it('free text ranks closer matches first, case-insensitively', () => {
    const runs = [
      runItem({
        id: 'run-notes',
        modelName: 'Influenza Spread',
        notes: 'compare with HIV baseline',
      }),
      runItem({ id: 'run-name', modelName: 'HIV Latency Model' }),
      runItem({ id: 'run-none', modelName: 'Lung Fibrosis' }),
    ];
    expect(ids(applyFilters(runs, filters({ q: 'hiv' })))).toEqual([
      'run-name',
      'run-notes',
    ]);
  });

  it('ignores whitespace around the query', () => {
    const runs = [
      runItem({ id: 'run-decoy', modelName: 'Lung Fibrosis' }),
      runItem({ id: 'run-hit', inputs: ['zebrafish-params.csv'] }),
    ];
    expect(ids(applyFilters(runs, filters({ q: '  zebrafish  ' })))).toEqual([
      'run-hit',
    ]);
  });

  it('free text searches runs that have no input or output resource lists', () => {
    const runs = [
      runItem({ id: 'run-decoy', modelName: 'Lung Fibrosis' }),
      runItem({ id: 'run-hit', modelName: 'Zebrafish Fin Regeneration' }),
    ].map((item) => ({
      ...item,
      input_resources: undefined,
      output_resources: undefined,
    }));
    expect(ids(applyFilters(runs, filters({ q: 'zebrafish' })))).toEqual([
      'run-hit',
    ]);
  });

  it('applies no text filter and keeps order for a whitespace-only query', () => {
    const runs = [
      runItem({ id: 'run-zeta', modelName: 'Zeta', notes: 'rerun' }),
      runItem({ id: 'run-alpha', modelName: 'Alpha', notes: 'baseline' }),
    ];
    expect(ids(applyFilters(runs, filters({ q: '   ' })))).toEqual([
      'run-zeta',
      'run-alpha',
    ]);
  });

  it('requires a run to pass every active facet', () => {
    const base = {
      modelId: 'm-alpha',
      status: 'failed' as const,
      createdAt: '2026-01-05T12:00:00Z',
      outputIds: ['r1'],
      outputs: ['result.csv'],
      notes: 'zebrafish',
    };
    const target = runItem({ id: 'run-target', ...base });
    const decoys = [
      runItem({ id: 'run-status', ...base, status: 'completed' }),
      runItem({
        id: 'run-model',
        ...base,
        modelId: 'm-beta',
        modelName: 'Beta',
      }),
      runItem({ id: 'run-date', ...base, createdAt: '2026-02-01T12:00:00Z' }),
      runItem({ id: 'run-outputs', ...base, outputIds: [], outputs: [] }),
      runItem({ id: 'run-text', ...base, notes: 'baseline' }),
    ];
    expect(
      ids(
        applyFilters(
          [...decoys, target],
          filters({
            status: 'failed',
            models: ['m-alpha'],
            from: '2026-01-01',
            to: '2026-01-31',
            hasOutputs: true,
            q: 'zebrafish',
          })
        )
      )
    ).toEqual(['run-target']);
  });

  it("does not reorder the caller's array when ranking", () => {
    const runs = [
      runItem({
        id: 'run-notes',
        modelName: 'Influenza Spread',
        notes: 'compare with HIV baseline',
      }),
      runItem({ id: 'run-name', modelName: 'HIV Latency Model' }),
    ];
    applyFilters(runs, filters({ q: 'hiv' }));
    expect(ids(runs)).toEqual(['run-notes', 'run-name']);
  });
});

describe('modelBuckets', () => {
  it('lists each model once with its run count and name', () => {
    const runs = [
      runItem({ id: 'run-1', modelId: 'm-alpha', modelName: 'Alpha' }),
      runItem({ id: 'run-2', modelId: 'm-alpha', modelName: 'Alpha' }),
      runItem({ id: 'run-3', modelId: 'm-beta', modelName: 'Beta' }),
    ];
    expect(modelBuckets(runs, filters())).toEqual([
      { id: 'm-alpha', name: 'Alpha', count: 2 },
      { id: 'm-beta', name: 'Beta', count: 1 },
    ]);
  });

  it('keeps models that share a name separate', () => {
    const runs = [
      runItem({ id: 'run-1', modelId: 'm-1', modelName: 'HIV Latency Model' }),
      runItem({ id: 'run-2', modelId: 'm-2', modelName: 'HIV Latency Model' }),
    ];
    const buckets = modelBuckets(runs, filters());
    expect(buckets).toHaveLength(2);
    expect(buckets).toEqual(
      expect.arrayContaining([
        { id: 'm-1', name: 'HIV Latency Model', count: 1 },
        { id: 'm-2', name: 'HIV Latency Model', count: 1 },
      ])
    );
  });

  it('lists the model with the most runs first', () => {
    const runs = [
      runItem({ id: 'run-a', modelId: 'm-alpha', modelName: 'Alpha' }),
      runItem({ id: 'run-z1', modelId: 'm-zeta', modelName: 'Zeta' }),
      runItem({ id: 'run-z2', modelId: 'm-zeta', modelName: 'Zeta' }),
      runItem({ id: 'run-z3', modelId: 'm-zeta', modelName: 'Zeta' }),
    ];
    expect(modelBuckets(runs, filters()).map((b) => b.id)).toEqual([
      'm-zeta',
      'm-alpha',
    ]);
  });

  it('breaks count ties by name A to Z', () => {
    const runs = [
      runItem({ id: 'run-1', modelId: 'm-a', modelName: 'Zeta' }),
      runItem({ id: 'run-2', modelId: 'm-z', modelName: 'Alpha' }),
    ];
    expect(modelBuckets(runs, filters()).map((b) => b.name)).toEqual([
      'Alpha',
      'Zeta',
    ]);
  });

  it('counts ignore the model selection itself', () => {
    const runs = [
      runItem({ id: 'run-1', modelId: 'm-alpha', modelName: 'Alpha' }),
      runItem({ id: 'run-2', modelId: 'm-alpha', modelName: 'Alpha' }),
      runItem({ id: 'run-3', modelId: 'm-beta', modelName: 'Beta' }),
    ];
    expect(modelBuckets(runs, filters({ models: ['m-alpha'] }))).toEqual([
      { id: 'm-alpha', name: 'Alpha', count: 2 },
      { id: 'm-beta', name: 'Beta', count: 1 },
    ]);
  });

  it('counts respect the other facets', () => {
    const runs = [
      runItem({
        id: 'run-1',
        modelId: 'm-alpha',
        modelName: 'Alpha',
        status: 'failed',
      }),
      runItem({
        id: 'run-2',
        modelId: 'm-alpha',
        modelName: 'Alpha',
        status: 'completed',
      }),
      runItem({
        id: 'run-3',
        modelId: 'm-beta',
        modelName: 'Beta',
        status: 'failed',
      }),
    ];
    expect(modelBuckets(runs, filters({ status: 'failed' }))).toEqual([
      { id: 'm-alpha', name: 'Alpha', count: 1 },
      { id: 'm-beta', name: 'Beta', count: 1 },
    ]);
  });
});
