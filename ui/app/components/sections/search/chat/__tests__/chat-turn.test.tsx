import { act, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ChatTurn } from '~/chat/state/types';
import { installFakeTimers } from '~/test/browser';
import {
  buildChatTurn,
  buildEvidenceCard,
  buildToolMetadata,
} from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { ChatTurnView } from '../chat-turn';

const PROGRESS = 'Searching models and tools, then writing an answer…';
const SLOW = 'Complex questions can take up to three minutes.';

const card = (id: string) =>
  buildEvidenceCard({
    tool_id: id,
    name: `Model ${id}`,
    source: 'tooldb',
    metadata: buildToolMetadata(),
  });

const cards = (count: number) =>
  Array.from({ length: count }, (_, index) => card(`tooldb_${index}`));

const pending = (overrides: Partial<ChatTurn> = {}) =>
  buildChatTurn({ status: 'pending', answer: undefined, ...overrides });

function renderTurn(
  turn: ChatTurn,
  options: Parameters<typeof renderWithProviders>[1] = {}
) {
  const onCancel = vi.fn();
  const onRetry = vi.fn();
  const view = renderWithProviders(
    <ChatTurnView onCancel={onCancel} onRetry={onRetry} turn={turn} />,
    options
  );
  return { ...view, onCancel, onRetry };
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe('ChatTurnView', () => {
  it('shows the question as a heading', () => {
    renderTurn(buildChatTurn({ question: 'Which models cover HIV?' }));
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: 'Which models cover HIV?',
      })
    ).toBeInTheDocument();
  });

  it('shows progress and a Cancel button while pending', async () => {
    const { user, onCancel, onRetry } = renderTurn(pending());

    expect(screen.getByText(PROGRESS)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Copy' })
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onCancel).toHaveBeenCalledOnce();
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('reassures the user after 45 seconds of waiting', () => {
    installFakeTimers();
    renderTurn(pending());

    advance(44_999);
    expect(screen.queryByText(SLOW)).not.toBeInTheDocument();

    advance(1);
    expect(screen.getByText(SLOW)).toBeInTheDocument();
  });

  it('starts the 45-second wait afresh when a turn is retried', () => {
    installFakeTimers();
    const { rerender } = renderTurn(pending());
    advance(45_000);
    expect(screen.getByText(SLOW)).toBeInTheDocument();

    rerender(
      <ChatTurnView
        onCancel={vi.fn()}
        onRetry={vi.fn()}
        turn={buildChatTurn({
          status: 'failed',
          answer: undefined,
          error: 'x',
        })}
      />
    );
    rerender(
      <ChatTurnView onCancel={vi.fn()} onRetry={vi.fn()} turn={pending()} />
    );
    advance(44_999);

    expect(screen.queryByText(SLOW)).not.toBeInTheDocument();
  });

  it('shows the failure message and offers Try again', async () => {
    const { user, onRetry } = renderTurn(
      buildChatTurn({
        status: 'failed',
        answer: undefined,
        error: 'CAIRNS is unavailable',
      })
    );

    expect(screen.getByText('CAIRNS is unavailable')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('falls back to a generic failure message', () => {
    renderTurn(
      buildChatTurn({ status: 'failed', answer: undefined, error: undefined })
    );
    expect(
      screen.getByText('The request failed before CAIRNS could answer.')
    ).toBeInTheDocument();
  });

  it('shows a cancelled turn with Resend', async () => {
    const { user, onRetry } = renderTurn(
      buildChatTurn({ status: 'cancelled', answer: undefined })
    );

    expect(screen.getByText('Cancelled.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Resend' }));

    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("reports the answer's timing and source count", () => {
    renderTurn(
      buildChatTurn({
        answer: 'Model A covers HIV.',
        elapsedSeconds: 12,
        evidence: [card('tooldb_a'), card('tooldb_b')],
      })
    );

    expect(screen.getByText('Model A covers HIV.')).toBeInTheDocument();
    expect(screen.getByText('Answered in 12.0s')).toBeInTheDocument();
    expect(screen.getByText('2 sources')).toBeInTheDocument();
  });

  it('omits the timing for an answer saved without one', () => {
    renderTurn(buildChatTurn({ elapsedSeconds: undefined, evidence: [] }));

    expect(screen.queryByText(/^Answered in/)).not.toBeInTheDocument();
    expect(screen.getByText('0 sources')).toBeInTheDocument();
  });

  it.each([
    [0, '0 sources'],
    [1, '1 source'],
    [3, '3 sources'],
  ])('pluralises the source count for %s cards', (count, label) => {
    renderTurn(buildChatTurn({ evidence: cards(count) }));
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("copies the answer's markdown to the clipboard", async () => {
    const { user } = renderTurn(
      buildChatTurn({ answer: 'See **Model A [tooldb_a]**.' })
    );

    await user.click(screen.getByRole('button', { name: 'Copy' }));

    expect(await navigator.clipboard.readText()).toBe(
      'See **Model A [tooldb_a]**.'
    );
  });

  it('confirms the copy and reverts after two seconds', async () => {
    const { advanceTimers } = installFakeTimers();
    const { user } = renderTurn(buildChatTurn(), {
      userEventOptions: { advanceTimers },
    });

    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();

    advance(1999);
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();

    advance(1);
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
  });

  it.each([
    ['pending', pending(), ['Cancel']],
    [
      'failed',
      buildChatTurn({ status: 'failed', answer: undefined, error: 'x' }),
      ['Try again'],
    ],
    [
      'cancelled',
      buildChatTurn({ status: 'cancelled', answer: undefined }),
      ['Resend'],
    ],
    ['answered', buildChatTurn(), ['Copy', 'Ask again']],
  ])('offers only the actions for a %s turn', (_, turn, actions) => {
    renderTurn(turn);
    expect(
      screen.getAllByRole('button').map((button) => button.textContent)
    ).toEqual(actions);
  });

  it('asks again from an answered turn', async () => {
    const { user, onRetry, onCancel } = renderTurn(buildChatTurn());

    await user.click(screen.getByRole('button', { name: 'Ask again' }));

    expect(onRetry).toHaveBeenCalledOnce();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("links the answer's citations to this turn's evidence cards", () => {
    renderTurn(
      buildChatTurn({
        id: 'turn-7',
        answer: 'See **Model A [tooldb_a]**.',
        evidence: [
          buildEvidenceCard({
            tool_id: 'tooldb_a',
            name: 'Model A',
            source: 'tooldb',
          }),
        ],
      })
    );

    expect(
      screen.getByRole('link', { name: 'Model A [tooldb_a]' })
    ).toHaveAttribute('href', '#evidence-turn-7-tooldb_a');
    expect(
      screen.getByRole('heading', { name: 'Search Results' })
    ).toBeInTheDocument();
    expect(screen.getByRole('listitem')).toHaveAttribute(
      'id',
      'evidence-turn-7-tooldb_a'
    );
  });

  it('lists only the evidence its answer cites', () => {
    renderTurn(
      buildChatTurn({
        answer: 'See **Model A [tooldb_a]**.',
        evidence: [card('tooldb_a'), card('tooldb_b')],
      })
    );

    expect(
      screen
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent)
    ).toEqual(['Search Results', 'Model tooldb_a']);
    expect(
      screen.getByRole('button', { name: 'Show all 2 retrieved' })
    ).toBeInTheDocument();
  });

  it('shows no Search Results for an answer without evidence', () => {
    renderTurn(buildChatTurn({ evidence: [] }));
    expect(screen.getByText('Several models cover HIV.')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Search Results' })
    ).not.toBeInTheDocument();
  });

  it('shows only the pending state for a turn being asked again', () => {
    renderTurn(
      buildChatTurn({
        status: 'pending',
        answer: 'Old answer',
        elapsedSeconds: 3,
        evidence: [
          buildEvidenceCard({
            tool_id: 'tooldb_a',
            name: 'Model A',
            source: 'tooldb',
          }),
        ],
      })
    );

    expect(screen.queryByText('Old answer')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Copy' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Search Results' })
    ).not.toBeInTheDocument();
    expect(screen.getByText(PROGRESS)).toBeInTheDocument();
  });
});
