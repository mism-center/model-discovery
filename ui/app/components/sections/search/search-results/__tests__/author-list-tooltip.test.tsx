import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildAuthor } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { AuthorListTooltip } from '../author-list-tooltip';

const grace = buildAuthor({ name: 'Grace Hopper' });
const ada = buildAuthor({ name: 'Ada Lovelace' });
const alan = buildAuthor({ name: 'Alan Turing' });

// react-aria opens a tooltip on hover only once a pointermove has set the
// pointer modality, and user-event's first hover fires pointerenter before
// any move, so the pointer has to be on the page first.
async function hoverTrigger(
  user: ReturnType<typeof renderWithProviders>['user'],
  name: string
) {
  await user.pointer({ target: document.body });
  await user.hover(screen.getByText(name));
}

describe('AuthorListTooltip', () => {
  it('renders nothing, without breaking the page around it, for an empty author list', () => {
    renderWithProviders(
      <>
        <AuthorListTooltip authors={[]} />
        <p>Rest of the card</p>
      </>
    );

    expect(screen.getByText('Rest of the card')).toBeInTheDocument();
    expect(screen.queryByText(/\+/)).not.toBeInTheDocument();
  });

  it("names a single author with no '+ others'", () => {
    renderWithProviders(<AuthorListTooltip authors={[grace]} />);

    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.queryByText(/\+/)).not.toBeInTheDocument();
  });

  it.each([
    [2, '+ 1 other'],
    [3, '+ 2 others'],
  ])('counts the authors after the first (%i authors)', (n, text) => {
    renderWithProviders(
      <AuthorListTooltip authors={[grace, ada, alan].slice(0, n)} />
    );

    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('hovering lists every contributor with their affiliation and role', async () => {
    const { user } = renderWithProviders(
      <AuthorListTooltip
        authors={[
          buildAuthor({
            name: 'Grace Hopper',
            affiliation: 'Yale University',
            role: 'Developer',
          }),
          ada,
        ]}
      />
    );

    await hoverTrigger(user, 'Grace Hopper');
    const tooltip = await screen.findByRole('tooltip');

    expect(within(tooltip).getByText('Contributors')).toBeInTheDocument();
    expect(within(tooltip).getByText('Grace Hopper')).toBeInTheDocument();
    expect(within(tooltip).getByText('Yale University')).toBeInTheDocument();
    expect(within(tooltip).getByText('Developer')).toBeInTheDocument();
    expect(within(tooltip).getByText('Ada Lovelace')).toBeInTheDocument();
  });

  it('opens no tooltip for a single author', async () => {
    const { user } = renderWithProviders(
      <AuthorListTooltip authors={[grace]} />
    );

    await hoverTrigger(user, 'Grace Hopper');

    await expect(
      screen.findByRole('tooltip', {}, { timeout: 500 })
    ).rejects.toThrow();
  });
});
