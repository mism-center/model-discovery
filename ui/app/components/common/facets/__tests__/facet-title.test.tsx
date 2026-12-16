import { Accordion, AccordionItem } from '@heroui/react';
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '~/test/render';
import { FacetTitle } from '../facet-title';

let style: HTMLStyleElement;

// jsdom loads no app CSS, and an inactive Clear hides itself only through Tailwind's `invisible`.
beforeEach(() => {
  style = document.createElement('style');
  style.textContent = '.invisible { visibility: hidden; }';
  document.head.append(style);
});

afterEach(() => {
  style.remove();
});

describe('FacetTitle', () => {
  it('shows the facet label', () => {
    renderWithProviders(
      <FacetTitle label="Model" isActive={false} onClear={vi.fn()} />
    );

    expect(screen.getByText('Model')).toBeInTheDocument();
  });

  it('shows Clear while the facet has a selection', () => {
    renderWithProviders(
      <FacetTitle label="Model" isActive onClear={vi.fn()} />
    );

    expect(screen.getByRole('button', { name: 'Clear' })).toBeVisible();
  });

  it('hides Clear while the facet has no selection', () => {
    renderWithProviders(
      <FacetTitle label="Model" isActive={false} onClear={vi.fn()} />
    );

    expect(
      screen.queryByRole('button', { name: 'Clear' })
    ).not.toBeInTheDocument();
  });

  it('calls onClear when Clear is pressed', async () => {
    const onClear = vi.fn();
    const { user } = renderWithProviders(
      <FacetTitle label="Model" isActive onClear={onClear} />
    );

    await user.click(screen.getByRole('button', { name: 'Clear' }));

    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('lets keyboard users clear the facet', async () => {
    const onClear = vi.fn();
    const { user } = renderWithProviders(
      <FacetTitle label="Model" isActive onClear={onClear} />
    );

    await user.tab();
    expect(screen.getByRole('button', { name: 'Clear' })).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('clears without collapsing the accordion section it heads', async () => {
    const onClear = vi.fn();
    const { user } = renderWithProviders(
      <Accordion defaultExpandedKeys={['model']}>
        <AccordionItem
          key="model"
          aria-label="Model"
          title={<FacetTitle label="Model" isActive onClear={onClear} />}
        >
          <p>Model options</p>
        </AccordionItem>
      </Accordion>
    );

    await user.click(screen.getByRole('button', { name: 'Clear' }));

    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { expanded: true })).toBeInTheDocument();
    expect(screen.getByText('Model options')).toBeVisible();
  });
});
