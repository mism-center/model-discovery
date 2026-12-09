import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '~/test/render';
import { FacetSearchInput } from '../facet-search-input';

// Testing Library advances fake timers through a global `jest` only, and the
// shared DOM cleanup waits on a real timer before network.ts restores them.
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime });
});

afterEach(() => {
  vi.useRealTimers();
});

function renderInput(props: { debounce?: number } = {}) {
  const onChange = vi.fn();
  const view = renderWithProviders(
    <FacetSearchInput
      placeholder="Filter models..."
      onChange={onChange}
      {...props}
    />,
    { userEventOptions: { advanceTimers: vi.advanceTimersByTime } }
  );
  const textbox = screen.getByRole('textbox', { name: 'Filter models...' });
  return { ...view, onChange, textbox };
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe('FacetSearchInput', () => {
  it('is named by its placeholder', () => {
    renderInput();

    expect(
      screen.getByRole('textbox', { name: 'Filter models...' })
    ).toBeInTheDocument();
  });

  it('reports an empty filter when mounted', () => {
    const { onChange } = renderInput();

    expect(onChange).toHaveBeenCalledWith('');
  });

  it('reports typed text only after 100ms without typing', async () => {
    const { user, textbox, onChange } = renderInput();

    await user.type(textbox, 'hiv');
    advance(99);
    expect(onChange).not.toHaveBeenCalledWith('hiv');

    advance(1);
    expect(onChange).toHaveBeenLastCalledWith('hiv');
  });

  it('does not report intermediate keystrokes', async () => {
    const { user, textbox, onChange } = renderInput();

    await user.type(textbox, 'hiv');
    advance(100);

    expect(onChange).not.toHaveBeenCalledWith('h');
    expect(onChange).not.toHaveBeenCalledWith('hi');
    expect(onChange).toHaveBeenLastCalledWith('hiv');
  });

  it('waits for the debounce it is given', async () => {
    const { user, textbox, onChange } = renderInput({ debounce: 300 });

    await user.type(textbox, 'hiv');
    advance(299);
    expect(onChange).not.toHaveBeenCalledWith('hiv');

    advance(1);
    expect(onChange).toHaveBeenLastCalledWith('hiv');
  });

  it('reports an empty filter after the text is cleared', async () => {
    const { user, textbox, onChange } = renderInput();
    await user.type(textbox, 'hiv');
    advance(100);

    await user.clear(textbox);
    advance(100);

    expect(onChange).toHaveBeenLastCalledWith('');
  });
});
