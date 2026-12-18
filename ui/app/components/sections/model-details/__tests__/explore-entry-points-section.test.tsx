import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { components } from '~/api/generated/schema';
import { buildEntryPoint, buildModelDetail } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { entryPointHeading } from '~/components/common/entry-point-status';
import { ExploreEntryPointsSection } from '../explore-entry-points-section';

type EntryPoint = components['schemas']['EntryPointDTO'];

function renderSection(entry_points: EntryPoint[]) {
  return renderWithProviders(
    <ExploreEntryPointsSection model={buildModelDetail({ entry_points })} />
  );
}

/** The card (list item) whose title is `title`. */
function card(title: string) {
  const item = screen
    .getAllByRole('listitem')
    .find((li) => within(li).queryByRole('heading', { level: 3, name: title }));
  expect(item, `no card titled ${title}`).toBeDefined();
  return item!;
}

const verified = (note = '') => ({
  status: 'verified',
  note,
  job_id: 'job-1',
});

describe('ExploreEntryPointsSection', () => {
  it('heads the section with its description and counts the entry points', () => {
    renderSection([
      buildEntryPoint({ command: 'python a.py', purpose: 'Run a' }),
      buildEntryPoint({ command: 'python b.py', purpose: 'Run b' }),
    ]);

    expect(
      screen.getByRole('heading', { level: 2, name: 'Explore entry points' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('Explore available entry points for this model.')
    ).toBeInTheDocument();
    // The legend explains both pills before the first card.
    expect(
      screen.getByText(/ran successfully when this model's environment/)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/failed or were not tested, so they may not work/)
    ).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('Available entry points')).toBeInTheDocument();
  });

  it('says "entry point" for exactly one', () => {
    renderSection([buildEntryPoint({ purpose: 'Run it' })]);

    expect(screen.getByText('Available entry point')).toBeInTheDocument();
  });

  it('states that no activities are recorded when the model has none', () => {
    renderSection([]);

    expect(
      screen.getByText('No entry points have been recorded for this model.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
  });

  it('titles a card from the first sentence of its purpose and keeps only the rest as its description', () => {
    renderSection([
      buildEntryPoint({
        command: 'python a.py',
        purpose: 'Run the study. Writes plots to out/.',
      }),
      buildEntryPoint({ command: 'python b.py', purpose: 'Compute the grid' }),
    ]);

    expect(
      within(card('Run the study')).getByText('Writes plots to out/.')
    ).toBeInTheDocument();
    // A one-sentence purpose is the title alone, not repeated underneath.
    expect(screen.getAllByText('Compute the grid')).toHaveLength(1);
  });

  it.each<[string, Partial<EntryPoint>, string]>([
    ['purpose', { purpose: 'Run it.', command: 'python a.py' }, 'Run it'],
    ['command', { purpose: '  ', command: 'python a.py' }, 'python a.py'],
    ['position', { purpose: '', command: '' }, 'Entry point 3'],
  ])('falls back in order purpose, command, position (%s)', (_, ep, title) => {
    expect(entryPointHeading(buildEntryPoint(ep), 2).title).toBe(title);
  });

  it('folds the command and every argument under Technical details, collapsed until opened', async () => {
    const { user } = renderSection([
      buildEntryPoint({
        command: 'python run.py',
        purpose: 'Run the simulation',
        arguments: [
          { name: '--steps', description: '', data_type: 'int', position: 0 },
          {
            name: '--seed',
            description: 'Random seed',
            data_type: 'int',
            position: 1,
          },
        ],
      }),
    ]);

    expect(screen.getByText('python run.py')).not.toBeVisible();

    await user.click(screen.getByText('Technical details'));

    expect(screen.getByText('python run.py')).toBeVisible();
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual(
      ['--steps', '--seed']
    );
    // An empty description keeps its cell, so the next flag stays aligned.
    expect(screen.getAllByRole('definition')[0]).toBeEmptyDOMElement();
    expect(screen.getAllByRole('definition')[1]).toHaveTextContent(
      'Random seed'
    );
  });

  it('marks verified entries Verified, with the build that proved them, and every other entry Not verified', async () => {
    const { user } = renderSection([
      buildEntryPoint({
        command: 'python run.py',
        purpose: 'Run the simulation',
        verification: verified('ran with END_TIME=10'),
      }),
      buildEntryPoint({
        command: 'python fit.py',
        purpose: 'Fit the data',
        verification: {
          status: 'failed',
          note: 'RUNTIME_ERROR L3',
          job_id: 'job-1',
        },
      }),
      buildEntryPoint({
        command: 'python report.py',
        purpose: 'Write the report',
        verification: {
          status: 'skipped',
          note: 'entry check budget exhausted',
          job_id: 'job-1',
        },
      }),
      buildEntryPoint({ command: 'python plot.py', purpose: 'Plot it' }),
    ]);

    const pill = within(card('Run the simulation')).getByText('Verified');
    expect(pill).toHaveClass('text-success-700');
    for (const title of ['Fit the data', 'Write the report', 'Plot it']) {
      expect(within(card(title)).getByText('Not verified')).toHaveClass(
        'text-warning-700'
      );
    }
    expect(
      within(card('Run the simulation')).getByText(
        'ran with END_TIME=10 · build job-1'
      )
    ).toBeInTheDocument();
    // An unverified entry's build detail is not shown.
    expect(screen.queryByText(/RUNTIME_ERROR/)).not.toBeInTheDocument();
    expect(screen.queryByText(/budget exhausted/)).not.toBeInTheDocument();

    // react-aria opens a tooltip on hover only after a pointermove has set the
    // pointer modality, so put the pointer on the page first.
    await user.pointer({ target: document.body });
    await user.hover(pill);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Verified to Run'
    );
  });
});
