import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Conversation } from '~/chat/state/types';
import { buildChatTurn, buildConversation } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { ChatSidebar } from '../chat-sidebar';

const NOW = new Date(2026, 10, 19, 15, 30).getTime();
const DAY = 86_400_000;
const HOUR = 3_600_000;
const COLLAPSED_KEY = 'mism-chat-sidebar-collapsed';

const conv = (id: string, title: string, createdAt: number) =>
  buildConversation({
    id,
    createdAt,
    turns: [buildChatTurn({ id: `${id}-t1`, question: title })],
  });

const a = conv('a', 'HIV models', NOW - HOUR);
const b = conv('b', 'Tumour growth', NOW - 3 * DAY);
const c = conv('c', 'Circadian rhythm', NOW - 30 * DAY);

beforeEach(() => {
  vi.setSystemTime(NOW);
});

function renderSidebar(conversations: Conversation[], activeId?: string) {
  const onSelect = vi.fn();
  const onNewChat = vi.fn();
  const onDelete = vi.fn();
  const view = renderWithProviders(
    <ChatSidebar
      activeId={activeId}
      conversations={conversations}
      onDelete={onDelete}
      onNewChat={onNewChat}
      onSelect={onSelect}
    />
  );
  return { ...view, onSelect, onNewChat, onDelete };
}

const row = (title: string) =>
  screen.getByRole('button', { name: new RegExp(`^${title}`) });
const queryRow = (title: string) =>
  screen.queryByRole('button', { name: new RegExp(`^${title}`) });
const deleteButton = (title: string) =>
  screen.getByRole('button', { name: `Delete conversation: ${title}` });

async function openDeleteDialog(
  user: ReturnType<typeof renderSidebar>['user'],
  title: string
) {
  await user.click(deleteButton(title));
  return screen.findByRole('dialog');
}

function refuseStorage(method: 'setItem' | 'getItem') {
  vi.spyOn(Storage.prototype, method).mockImplementation(() => {
    throw new DOMException('denied', 'SecurityError');
  });
}

describe('ChatSidebar', () => {
  it('labels the rail as the conversation history', () => {
    renderSidebar([]);
    expect(
      within(
        screen.getByRole('complementary', { name: 'Conversation history' })
      ).getByRole('heading', { name: 'History' })
    ).toBeInTheDocument();
  });

  it('invites a first question when there is no history', () => {
    renderSidebar([]);
    expect(
      screen.getByText('Questions you ask will be listed here.')
    ).toBeInTheDocument();
    expect(
      screen.queryAllByRole('button', { name: /^Delete conversation:/ })
    ).toEqual([]);
  });

  it('groups conversations under date headings in the order given', () => {
    renderSidebar([a, b, c]);

    expect(
      screen
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent)
    ).toEqual(['Today', 'Previous 7 days', 'Older']);
    const lists = screen.getAllByRole('list');
    expect(
      within(lists[0]).getByRole('button', { name: /^HIV models/ })
    ).toBeInTheDocument();
    expect(
      within(lists[1]).getByRole('button', { name: /^Tumour growth/ })
    ).toBeInTheDocument();
    expect(
      within(lists[2]).getByRole('button', { name: /^Circadian rhythm/ })
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Questions you ask will be listed here.')
    ).not.toBeInTheDocument();
  });

  it('titles each conversation by its first question and dates it by when it started', () => {
    renderSidebar([
      buildConversation({
        id: 'a',
        createdAt: NOW - HOUR,
        turns: [
          buildChatTurn({
            id: 't1',
            question: 'HIV models',
            askedAt: NOW - HOUR,
          }),
          buildChatTurn({
            id: 't2',
            question: 'Follow-up',
            askedAt: NOW - 60_000,
          }),
        ],
      }),
    ]);

    expect(screen.getByText('HIV models')).toBeInTheDocument();
    expect(screen.getByText('1 hour ago')).toBeInTheDocument();
    expect(screen.queryByText('Follow-up')).not.toBeInTheDocument();
    expect(screen.queryByText('1 minute ago')).not.toBeInTheDocument();
  });

  it('opens a conversation when its row is clicked', async () => {
    const { user, onSelect } = renderSidebar([a, b]);

    await user.click(row('Tumour growth'));

    expect(onSelect).toHaveBeenCalledExactlyOnceWith('b');
  });

  it('starts a new chat from New chat', async () => {
    const { user, onNewChat } = renderSidebar([a]);

    await user.click(screen.getByRole('button', { name: 'New chat' }));

    expect(onNewChat).toHaveBeenCalledOnce();
  });

  it('asks for confirmation before deleting, without opening the conversation', async () => {
    const { user, onDelete, onSelect } = renderSidebar([a, b]);

    const dialog = await openDeleteDialog(user, 'HIV models');

    expect(
      within(dialog).getByText('Delete this conversation?')
    ).toBeInTheDocument();
    expect(within(dialog).getByText('HIV models')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        'History is saved in this browser only, so deleting this conversation cannot be reversed.'
      )
    ).toBeInTheDocument();
    expect(onDelete).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('deletes the conversation when confirmed and closes the dialog', async () => {
    const { user, onDelete } = renderSidebar([a, b]);
    const dialog = await openDeleteDialog(user, 'HIV models');

    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(onDelete).toHaveBeenCalledExactlyOnceWith('a');
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
  });

  it('keeps the conversation when the dialog is cancelled', async () => {
    const { user, onDelete } = renderSidebar([a]);
    const dialog = await openDeleteDialog(user, 'HIV models');

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('closes on Escape and opens again for the next delete', async () => {
    const { user, onDelete } = renderSidebar([a, b]);
    await openDeleteDialog(user, 'HIV models');

    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(onDelete).not.toHaveBeenCalled();

    const dialog = await openDeleteDialog(user, 'Tumour growth');
    expect(within(dialog).getByText('Tumour growth')).toBeInTheDocument();
    expect(within(dialog).queryByText('HIV models')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(onDelete).toHaveBeenCalledExactlyOnceWith('b');
  });

  it('collapsing hides the history list but keeps New chat', async () => {
    const { user } = renderSidebar([a]);

    await user.click(screen.getByRole('button', { name: 'Collapse history' }));

    expect(
      screen.getByRole('button', { name: 'Expand history' })
    ).toBeInTheDocument();
    expect(queryRow('HIV models')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: 'Delete conversation: HIV models',
      })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'New chat' })
    ).toBeInTheDocument();
    expect(localStorage.getItem(COLLAPSED_KEY)).toBe('1');
  });

  it('expanding shows the list again and remembers that', async () => {
    const { user } = renderSidebar([a]);
    await user.click(screen.getByRole('button', { name: 'Collapse history' }));

    await user.click(screen.getByRole('button', { name: 'Expand history' }));

    expect(
      screen.getByRole('button', { name: 'Collapse history' })
    ).toBeInTheDocument();
    expect(row('HIV models')).toBeInTheDocument();
    expect(localStorage.getItem(COLLAPSED_KEY)).toBe('0');
  });

  it('starts collapsed when collapsing was remembered', async () => {
    localStorage.setItem(COLLAPSED_KEY, '1');
    renderSidebar([a]);

    expect(
      await screen.findByRole('button', { name: 'Expand history' })
    ).toBeInTheDocument();
    expect(queryRow('HIV models')).not.toBeInTheDocument();
  });

  it('still toggles when the browser refuses storage writes', async () => {
    refuseStorage('setItem');
    const { user } = renderSidebar([a]);

    await user.click(screen.getByRole('button', { name: 'Collapse history' }));

    expect(
      screen.getByRole('button', { name: 'Expand history' })
    ).toBeInTheDocument();
  });

  it('starts expanded when the browser refuses storage reads', () => {
    refuseStorage('getItem');
    renderSidebar([a]);

    expect(
      screen.getByRole('button', { name: 'Collapse history' })
    ).toBeInTheDocument();
    expect(row('HIV models')).toBeInTheDocument();
  });
});
