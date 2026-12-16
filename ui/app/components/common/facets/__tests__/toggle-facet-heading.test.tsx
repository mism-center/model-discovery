import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '~/test/render';
import { ToggleFacetHeading } from '../toggle-facet-heading';

const getSwitch = () => screen.getByRole('switch', { name: 'Has outputs' });

describe('ToggleFacetHeading', () => {
  it('shows the switch off when isSelected is false', () => {
    renderWithProviders(
      <ToggleFacetHeading
        label="Has outputs"
        isSelected={false}
        onChange={vi.fn()}
      />
    );

    expect(getSwitch()).not.toBeChecked();
  });

  it('shows the switch on when isSelected is true', () => {
    renderWithProviders(
      <ToggleFacetHeading label="Has outputs" isSelected onChange={vi.fn()} />
    );

    expect(getSwitch()).toBeChecked();
  });

  it('reports true when switched on', async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(
      <ToggleFacetHeading
        label="Has outputs"
        isSelected={false}
        onChange={onChange}
      />
    );

    await user.click(getSwitch());

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('reports false when switched off', async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(
      <ToggleFacetHeading label="Has outputs" isSelected onChange={onChange} />
    );

    await user.click(getSwitch());

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('follows isSelected when the parent changes it', () => {
    const { rerender } = renderWithProviders(
      <ToggleFacetHeading
        label="Has outputs"
        isSelected={false}
        onChange={vi.fn()}
      />
    );

    rerender(
      <ToggleFacetHeading label="Has outputs" isSelected onChange={vi.fn()} />
    );

    expect(getSwitch()).toBeChecked();
  });
});
