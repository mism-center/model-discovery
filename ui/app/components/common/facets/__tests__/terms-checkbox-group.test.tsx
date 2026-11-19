import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { TermsCheckboxGroup } from '../terms-checkbox-group';

const buckets = Array.from({ length: 10 }, (_, i) => ({
  key: `k${i}`,
  label: `Label ${i}`,
  count: i,
}));

describe('TermsCheckboxGroup', () => {
  it('hides options past the collapse limit until expanded', async () => {
    const user = userEvent.setup();
    render(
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
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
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
    const user = userEvent.setup();
    render(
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
});
