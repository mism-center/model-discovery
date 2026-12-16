import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { renderHookWithProviders, renderWithProviders } from '~/test/render';
import { SectionCard, SubHeading } from '../primitives';
import {
  SectionCollapseProvider,
  useSectionCollapse,
} from '../section-collapse';

afterEach(() => history.replaceState(null, '', '/'));

function Fixture() {
  return (
    <SectionCollapseProvider>
      <SectionCard title="Execution">
        <SubHeading id="compute-requirements">Compute requirements</SubHeading>
        <p>4 cores</p>
      </SectionCard>
      <SectionCard title="Provenance">
        <p>sha256</p>
      </SectionCard>
    </SectionCollapseProvider>
  );
}

const toggle = (name: string) => screen.getByRole('button', { name });

describe('SectionCollapseProvider', () => {
  it('collapses one section without affecting the others', async () => {
    const { user } = renderWithProviders(<Fixture />);
    await user.click(toggle('Execution'));
    expect(toggle('Execution')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('4 cores')).not.toBeInTheDocument();
    expect(toggle('Provenance')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('sha256')).toBeInTheDocument();
  });

  it('re-opens a collapsed section when the URL hash changes to it', async () => {
    const { user } = renderWithProviders(<Fixture />);
    await user.click(toggle('Execution'));
    expect(toggle('Execution')).toHaveAttribute('aria-expanded', 'false');
    globalThis.location.hash = 'execution';
    await waitFor(() =>
      expect(toggle('Execution')).toHaveAttribute('aria-expanded', 'true')
    );
    expect(screen.getByText('4 cores')).toBeInTheDocument();
  });

  it('leaves every section open when the URL hash names nothing on the page', () => {
    history.replaceState(null, '', '#run-history');
    renderWithProviders(<Fixture />);
    expect(toggle('Execution')).toHaveAttribute('aria-expanded', 'true');
    expect(toggle('Provenance')).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('useSectionCollapse', () => {
  it('returns undefined outside a provider', () => {
    const { result } = renderHookWithProviders(() => useSectionCollapse());
    expect(result.current).toBeUndefined();
  });
});
