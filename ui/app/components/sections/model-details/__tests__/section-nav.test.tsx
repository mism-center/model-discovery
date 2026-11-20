import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '~/test/render';
import { SectionCard, SubHeading } from '../primitives';
import { SectionCollapseProvider } from '../section-collapse';
import { SectionNav, type SectionLink } from '../section-nav';

const SECTIONS: SectionLink[] = [
  { id: 'overview', label: 'Overview' },
  {
    id: 'execution',
    label: 'Execution',
    children: [{ id: 'compute-requirements', label: 'Compute requirements' }],
  },
  { id: 'provenance', label: 'Provenance' },
];

let tops: Record<string, number> = {};

beforeEach(() => {
  tops = {};
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      const top = tops[this.id] ?? 1000;
      return {
        top,
        bottom: top,
        left: 0,
        right: 0,
        width: 0,
        height: 0,
        x: 0,
        y: top,
        toJSON: () => ({}),
      } as DOMRect;
    }
  );
});

afterEach(() => history.replaceState(null, '', '/'));

function Content() {
  return (
    <>
      <h1 id="overview">HIV Latency Model</h1>
      <SectionCard title="Execution">
        <SubHeading id="compute-requirements">Compute requirements</SubHeading>
        <p>4 cores</p>
      </SectionCard>
      <SectionCard title="Provenance">
        <p>sha256</p>
      </SectionCard>
    </>
  );
}

function Page({ sections = SECTIONS }: { sections?: SectionLink[] }) {
  return (
    <SectionCollapseProvider>
      <SectionNav sections={sections} />
      <Content />
    </SectionCollapseProvider>
  );
}

function PageWithoutCollapse() {
  return (
    <>
      <SectionNav sections={SECTIONS} />
      <Content />
    </>
  );
}

const nav = () => screen.getByRole('navigation', { name: 'On this page' });
const link = (name: string) => within(nav()).getByRole('link', { name });

const toggle = () => screen.getByRole('button', { name: 'Execution' });

describe('SectionNav', () => {
  it("lists a link to each section and subsection, in order, under 'On this page'", () => {
    renderWithProviders(<Page />);
    const links = within(nav()).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual([
      'Overview',
      'Execution',
      'Compute requirements',
      'Provenance',
    ]);
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '#overview',
      '#execution',
      '#compute-requirements',
      '#provenance',
    ]);
  });

  it('nests subsection links in a list under their section', () => {
    renderWithProviders(<Page />);
    const lists = within(nav()).getAllByRole('list');
    expect(lists).toHaveLength(2);
    expect(
      within(lists[1])
        .getAllByRole('link')
        .map((l) => l.textContent)
    ).toEqual(['Compute requirements']);
  });

  it('renders no sub-list for a section whose subsection list is empty', () => {
    renderWithProviders(
      <Page
        sections={[
          { id: 'overview', label: 'Overview' },
          { id: 'execution', label: 'Execution', children: [] },
        ]}
      />
    );
    expect(within(nav()).getAllByRole('list')).toHaveLength(1);
  });

  it('marks the first anchor current at the top of the page', () => {
    tops = {
      overview: 500,
      execution: 600,
      'compute-requirements': 700,
      provenance: 800,
    };
    renderWithProviders(<Page />);
    expect(link('Overview')).toHaveAttribute('aria-current', 'location');
    expect(link('Execution')).not.toHaveAttribute('aria-current');
    expect(link('Compute requirements')).not.toHaveAttribute('aria-current');
    expect(link('Provenance')).not.toHaveAttribute('aria-current');
  });

  it('marks the last anchor scrolled past the navbar line as current', () => {
    tops = {
      overview: -900,
      execution: -400,
      'compute-requirements': 300,
      provenance: 900,
    };
    renderWithProviders(<Page />);
    expect(link('Execution')).toHaveAttribute('aria-current', 'location');
    expect(link('Overview')).not.toHaveAttribute('aria-current');
  });

  it.each([
    [81, 'Execution'],
    [82, 'Overview'],
  ])(
    'counts an anchor at exactly 81px as reached, and one at 82px as not (%i)',
    (top, name) => {
      tops = {
        overview: -900,
        execution: top,
        'compute-requirements': 900,
        provenance: 900,
      };
      renderWithProviders(<Page />);
      expect(link(name)).toHaveAttribute('aria-current', 'location');
    }
  );

  it('marks a subsection current, not its parent, once it has scrolled past', () => {
    tops = {
      overview: -900,
      execution: -400,
      'compute-requirements': 40,
      provenance: 900,
    };
    renderWithProviders(<Page />);
    expect(link('Compute requirements')).toHaveAttribute(
      'aria-current',
      'location'
    );
    expect(link('Execution')).not.toHaveAttribute('aria-current');
  });

  it('updates the current link as the page scrolls', async () => {
    tops = {
      overview: 500,
      execution: 600,
      'compute-requirements': 700,
      provenance: 800,
    };
    renderWithProviders(<Page />);
    expect(link('Overview')).toHaveAttribute('aria-current', 'location');
    tops = {
      overview: -900,
      execution: -600,
      'compute-requirements': -300,
      provenance: 20,
    };
    fireEvent.scroll(globalThis.window);
    await waitFor(() =>
      expect(link('Provenance')).toHaveAttribute('aria-current', 'location')
    );
  });

  it('updates the current link when the window resizes', async () => {
    tops = {
      overview: 500,
      execution: 600,
      'compute-requirements': 700,
      provenance: 800,
    };
    renderWithProviders(<Page />);
    expect(link('Overview')).toHaveAttribute('aria-current', 'location');
    tops = {
      overview: -900,
      execution: -600,
      'compute-requirements': -300,
      provenance: 20,
    };
    globalThis.dispatchEvent(new Event('resize'));
    await waitFor(() =>
      expect(link('Provenance')).toHaveAttribute('aria-current', 'location')
    );
  });

  it('skips anchors that are not on the page', () => {
    tops = {
      overview: 500,
      execution: 600,
      'compute-requirements': 700,
      provenance: 800,
    };
    renderWithProviders(
      <Page
        sections={[{ id: 'run-history', label: 'Run history' }, ...SECTIONS]}
      />
    );
    expect(link('Overview')).toHaveAttribute('aria-current', 'location');
    expect(link('Run history')).not.toHaveAttribute('aria-current');
  });

  it('re-evaluates the current link when a section collapses', async () => {
    tops = {
      overview: -900,
      execution: -400,
      'compute-requirements': -100,
      provenance: 900,
    };
    const { user } = renderWithProviders(<Page />);
    expect(link('Compute requirements')).toHaveAttribute(
      'aria-current',
      'location'
    );
    await user.click(screen.getByRole('button', { name: 'Execution' }));
    await waitFor(() =>
      expect(link('Execution')).toHaveAttribute('aria-current', 'location')
    );
  });

  it('re-evaluates the current link when the section list changes', async () => {
    tops = {
      overview: -900,
      execution: -400,
      'compute-requirements': 300,
      provenance: -100,
    };
    const { rerender } = renderWithProviders(
      <Page sections={SECTIONS.slice(0, 2)} />
    );
    expect(link('Execution')).toHaveAttribute('aria-current', 'location');
    rerender(<Page sections={SECTIONS} />);
    await waitFor(() =>
      expect(link('Provenance')).toHaveAttribute('aria-current', 'location')
    );
  });

  it('clicking a subsection link re-opens its collapsed section', async () => {
    const { user } = renderWithProviders(<Page />);
    await user.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.queryByRole('heading', { level: 3, name: 'Compute requirements' })
    ).not.toBeInTheDocument();
    await user.click(link('Compute requirements'));
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByRole('heading', { level: 3, name: 'Compute requirements' })
    ).toBeInTheDocument();
  });

  it('clicking a section link re-opens it even when the URL already points at it', async () => {
    history.replaceState(null, '', '#execution');
    const { user } = renderWithProviders(<Page />);
    await user.click(toggle());
    await user.click(link('Execution'));
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
  });

  it('tracks the current section on a page without a collapse provider', () => {
    tops = {
      overview: -900,
      execution: 40,
      'compute-requirements': 900,
      provenance: 900,
    };
    renderWithProviders(<PageWithoutCollapse />);
    expect(link('Execution')).toHaveAttribute('aria-current', 'location');
  });

  it('follows a link without error on a page without a collapse provider', async () => {
    const errors: unknown[] = [];
    const record = (event: ErrorEvent) => errors.push(event.error);
    globalThis.addEventListener('error', record);
    const { user } = renderWithProviders(<PageWithoutCollapse />);
    await user.click(link('Provenance'));
    globalThis.removeEventListener('error', record);
    expect(globalThis.location.hash).toBe('#provenance');
    expect(errors).toEqual([]);
  });
});
