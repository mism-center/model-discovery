import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '~/test/render';
import { SuggestedTermsContainer } from '../suggested-terms';

describe('SuggestedTermsContainer', () => {
  it('offers the four suggested searches in order after a Suggested: label', () => {
    renderWithProviders(<SuggestedTermsContainer onSelect={vi.fn()} />);

    expect(screen.getByText('Suggested:')).toBeInTheDocument();
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(4);
    for (const [i, name] of [
      'Cardiac',
      'Pulmonary Fibrosis',
      'Carcinoma',
      'Protein Folding',
    ].entries()) {
      expect(buttons[i]).toHaveAccessibleName(name);
    }
  });

  it('pressing a term reports exactly that term once', async () => {
    const onSelect = vi.fn();
    const { user } = renderWithProviders(
      <SuggestedTermsContainer onSelect={onSelect} />
    );

    await user.click(
      screen.getByRole('button', { name: 'Pulmonary Fibrosis' })
    );

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith('Pulmonary Fibrosis');
  });
});
