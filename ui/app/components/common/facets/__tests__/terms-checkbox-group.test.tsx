import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '~/test/render';
import { TermsCheckboxGroup, type TermsBucket } from '../terms-checkbox-group';

const buckets = Array.from({ length: 10 }, (_, i) => ({
  key: `k${i}`,
  label: `Label ${i}`,
  count: i,
}));

function group(
  list: TermsBucket[],
  props: {
    selected?: string[];
    onChange?: (selected: string[]) => void;
    emptyMessage?: string;
  } = {}
) {
  return (
    <TermsCheckboxGroup
      buckets={list}
      selected={props.selected ?? []}
      onChange={props.onChange ?? vi.fn()}
      filterPlaceholder="Filter models..."
      emptyMessage={props.emptyMessage}
    />
  );
}

const renderGroup = (...args: Parameters<typeof group>) =>
  renderWithProviders(group(...args));

const filterBox = () =>
  screen.getByRole('textbox', { name: 'Filter models...' });

const optionValues = () =>
  screen.getAllByRole('checkbox').map((box) => box.getAttribute('value'));

describe('TermsCheckboxGroup', () => {
  it('hides options past the collapse limit until expanded', async () => {
    const { user } = renderWithProviders(
      <TermsCheckboxGroup
        buckets={buckets}
        selected={[]}
        onChange={vi.fn()}
        filterPlaceholder="Filter..."
      />
    );
    expect(screen.queryByText('Label 9')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /show all/i }));
    expect(screen.getByText('Label 9')).toBeInTheDocument();
  });

  it('reports the new selection when an option is toggled', async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(
      <TermsCheckboxGroup
        buckets={buckets}
        selected={['k1']}
        onChange={onChange}
        filterPlaceholder="Filter..."
      />
    );
    expect(screen.getByRole('checkbox', { name: /Label 1/ })).toBeChecked();

    await user.click(screen.getByRole('checkbox', { name: /Label 2/ }));
    expect(onChange).toHaveBeenLastCalledWith(['k1', 'k2']);
  });

  it('shows only options matching the filter text', async () => {
    const { user } = renderWithProviders(
      <TermsCheckboxGroup
        buckets={buckets}
        selected={[]}
        onChange={vi.fn()}
        filterPlaceholder="Filter..."
      />
    );
    await user.type(screen.getByPlaceholderText('Filter...'), 'Label 9');

    expect(await screen.findByText('Label 9')).toBeInTheDocument();
    expect(screen.queryByText('Label 3')).not.toBeInTheDocument();
  });

  describe('collapsing', () => {
    it('shows all eight options without a toggle when there are exactly eight', () => {
      renderGroup(buckets.slice(0, 8));

      expect(screen.getAllByRole('checkbox')).toHaveLength(8);
      expect(
        screen.queryByRole('button', { name: /Show all/ })
      ).not.toBeInTheDocument();
    });

    it("collapses a long list to its first eight options behind 'Show all (N)'", () => {
      renderGroup(buckets);

      expect(screen.getAllByRole('checkbox')).toHaveLength(8);
      expect(
        screen.getByRole('checkbox', { name: /^Label 7/ })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('checkbox', { name: /^Label 8/ })
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Show all (10)' })
      ).toBeInTheDocument();
    });

    it('collapses again with Show less', async () => {
      const { user } = renderGroup(buckets);

      await user.click(screen.getByRole('button', { name: 'Show all (10)' }));
      expect(screen.getAllByRole('checkbox')).toHaveLength(10);
      expect(
        screen.getByRole('button', { name: 'Show less' })
      ).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Show less' }));
      expect(screen.getAllByRole('checkbox')).toHaveLength(8);
      expect(
        screen.getByRole('button', { name: 'Show all (10)' })
      ).toBeInTheDocument();
    });

    it('shows every match while filtering, with no toggle', async () => {
      const { user } = renderGroup(
        Array.from({ length: 12 }, (_, i) => ({
          key: `k${i}`,
          label: `Label ${i}`,
          count: i,
        }))
      );

      await user.type(filterBox(), 'Label');

      await waitFor(() =>
        expect(screen.getAllByRole('checkbox')).toHaveLength(12)
      );
      expect(
        screen.queryByRole('button', { name: /Show all/ })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Show less' })
      ).not.toBeInTheDocument();
    });
  });

  describe('filtering', () => {
    it('matches the filter fuzzily and regardless of case', async () => {
      const { user } = renderGroup([
        { key: 'hiv', label: 'HIV Latency Model', count: 5 },
        { key: 'tb', label: 'Tuberculosis Granuloma', count: 3 },
        { key: 'flu', label: 'Influenza Spread', count: 2 },
      ]);

      await user.type(filterBox(), 'hlm');

      await waitFor(() =>
        expect(
          screen.queryByRole('checkbox', { name: /^Tuberculosis/ })
        ).not.toBeInTheDocument()
      );
      expect(
        screen.getByRole('checkbox', { name: /^HIV Latency Model/ })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('checkbox', { name: /^Influenza/ })
      ).not.toBeInTheDocument();
    });

    it('lists the best match first while filtering', async () => {
      const { user } = renderGroup([
        { key: 't_cell_exhaustion', label: 'T cell exhaustion', count: 9 },
        { key: 'cell_cycle', label: 'Cell cycle', count: 1 },
        { key: 'macrophage', label: 'Macrophage', count: 4 },
      ]);

      await user.type(filterBox(), 'cell');

      await waitFor(() =>
        expect(optionValues()).toEqual(['cell_cycle', 't_cell_exhaustion'])
      );
    });

    it('falls back to the key for the label and for filtering', async () => {
      const { user } = renderGroup([
        { key: 'biomodels', count: 4 },
        { key: 'physiome', count: 2 },
      ]);
      expect(
        screen.getByRole('checkbox', { name: /^biomodels/ })
      ).toBeInTheDocument();

      await user.type(filterBox(), 'bio');

      await waitFor(() =>
        expect(
          screen.queryByRole('checkbox', { name: /^physiome/ })
        ).not.toBeInTheDocument()
      );
      expect(
        screen.getByRole('checkbox', { name: /^biomodels/ })
      ).toBeInTheDocument();
    });

    it('treats whitespace-only filter text as no filter', async () => {
      const { user } = renderGroup(buckets);
      await user.type(filterBox(), 'Label 9');
      await waitFor(() =>
        expect(
          screen.queryByRole('button', { name: /Show all/ })
        ).not.toBeInTheDocument()
      );

      await user.tripleClick(filterBox());
      await user.keyboard(' ');

      expect(
        await screen.findByRole('button', { name: 'Show all (10)' })
      ).toBeInTheDocument();
      expect(screen.getAllByRole('checkbox')).toHaveLength(8);
    });

    it('drops a stale filter when the options disappear and come back', async () => {
      const { user, rerender } = renderGroup(buckets);
      await user.type(filterBox(), 'Label 9');
      await waitFor(() =>
        expect(
          screen.queryByRole('checkbox', { name: /^Label 3/ })
        ).not.toBeInTheDocument()
      );

      rerender(group([]));
      expect(screen.getByText('No options available.')).toBeInTheDocument();

      rerender(group(buckets));
      expect(filterBox()).toHaveValue('');
      expect(
        screen.getByRole('checkbox', { name: /^Label 3/ })
      ).toBeInTheDocument();
    });
  });

  it("shows each option's count", () => {
    renderGroup([
      { key: 'stochastic', label: 'Stochastic', count: 42 },
      { key: 'deterministic', label: 'Deterministic', count: 7 },
    ]);

    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
  });

  describe('selection', () => {
    it('reports the remaining selection when an option is unticked', async () => {
      const onChange = vi.fn();
      const { user } = renderGroup(buckets, {
        selected: ['k1', 'k2'],
        onChange,
      });

      await user.click(screen.getByRole('checkbox', { name: /^Label 1/ }));

      expect(onChange).toHaveBeenLastCalledWith(['k2']);
    });

    it('keeps selections hidden by the filter when another option is ticked', async () => {
      const onChange = vi.fn();
      const { user } = renderGroup(buckets, { selected: ['k1'], onChange });

      await user.type(filterBox(), 'Label 2');
      await waitFor(() =>
        expect(
          screen.queryByRole('checkbox', { name: /^Label 1/ })
        ).not.toBeInTheDocument()
      );
      await user.click(screen.getByRole('checkbox', { name: /^Label 2/ }));

      expect(onChange).toHaveBeenLastCalledWith(['k1', 'k2']);
    });
  });

  describe('with no options', () => {
    it('shows the default message when there are no options', () => {
      renderGroup([]);

      expect(screen.getByText('No options available.')).toBeInTheDocument();
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    });

    it('shows the empty message it is given', () => {
      renderGroup([], { emptyMessage: 'No models to filter.' });

      expect(screen.getByText('No models to filter.')).toBeInTheDocument();
      expect(
        screen.queryByText('No options available.')
      ).not.toBeInTheDocument();
    });
  });
});
