import { screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import type { ComponentType } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CairnsRecommendRequest } from '~/api/endpoints/cairns';
import { loadConversations, saveConversation } from '~/chat/state/chat-storage';
import type { Conversation } from '~/chat/state/types';
import { deferred } from '~/test/deferred';
import {
  buildChatTurn,
  buildConversation,
  buildRecommendResponse,
} from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';

let ChatSection: ComponentType;

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.resetModules();
  ({ default: ChatSection } = await import('../chat'));
});

const c1 = buildConversation({
  id: 'c1',
  createdAt: 1_700_000_200_000,
  turns: [
    buildChatTurn({
      id: 't1',
      question: 'HIV models',
      answer: 'Model A covers HIV.',
    }),
  ],
});
const c2 = buildConversation({
  id: 'c2',
  createdAt: 1_700_000_100_000,
  turns: [
    buildChatTurn({
      id: 't2',
      question: 'Tumour growth',
      answer: 'Model B covers tumours.',
    }),
  ],
});

const seed = (...conversations: Conversation[]) =>
  Promise.all(
    conversations.map((conversation) => saveConversation(conversation))
  );

function handleRecommend({ gate }: { gate?: Promise<void> } = {}) {
  const bodies: CairnsRecommendRequest[] = [];
  const signals: AbortSignal[] = [];
  server.use(
    http.post('/api/v1/cairns/recommend', async ({ request, response }) => {
      const body = await request.json();
      bodies.push(body);
      signals.push(request.signal);
      await Promise.race([
        gate ?? Promise.resolve(),
        new Promise((resolve) => {
          request.signal.addEventListener('abort', resolve);
        }),
      ]);
      return response(200).json(
        buildRecommendResponse({ answer: `Answer to: ${body.question}` })
      );
    })
  );
  return { bodies, signals };
}

type Rendered = ReturnType<typeof renderWithProviders>;

const log = () => within(screen.getByRole('log'));
const composer = () =>
  screen.getByRole('textbox', {
    name: 'Ask a question about models and tools',
  });
const sendButton = () => screen.getByRole('button', { name: 'Send question' });
const row = (title: string) =>
  screen.getByRole('button', { name: new RegExp(`^${title}`) });
const queryRow = (title: string) =>
  screen.queryByRole('button', { name: new RegExp(`^${title}`) });
const threadQuestions = () =>
  log()
    .getAllByRole('heading', { level: 2 })
    .map((heading) => heading.textContent);

const param = (view: Rendered) =>
  new URLSearchParams(view.location().search).get('c');

async function renderRestored(url = '/chat?c=c1', heading = 'HIV models') {
  const view = renderWithProviders(<ChatSection />, { url });
  await log().findByRole('heading', { name: heading });
  return view;
}

function renderFresh() {
  return renderWithProviders(<ChatSection />, { url: '/chat' });
}

async function deleteConversation(view: Rendered, title: string) {
  await view.user.click(
    screen.getByRole('button', { name: `Delete conversation: ${title}` })
  );
  const dialog = await screen.findByRole('dialog');
  await view.user.click(within(dialog).getByRole('button', { name: 'Delete' }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  );
}

const failed = (id: string, question: string) =>
  buildChatTurn({
    id,
    question,
    status: 'failed',
    answer: undefined,
    error: 'Upstream failed',
  });

const storedIds = async () => {
  const stored = await loadConversations();
  return stored.map((c) => c.id);
};

describe('ChatSection', () => {
  it('starts on a new chat with the hero showing', () => {
    renderFresh();

    expect(screen.getByText('AI Mode')).toBeVisible();
    expect(screen.getByRole('log')).toBeEmptyDOMElement();
    expect(composer()).toHaveValue('');
  });

  it('does not open a stored conversation unless the URL names one', async () => {
    await seed(c1);
    const view = renderFresh();

    await screen.findByRole('button', { name: /^HIV models/ });

    expect(param(view)).toBeNull();
    expect(log().queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.getByText('AI Mode')).toBeVisible();
  });

  it('prefills the composer from ?q= without sending it', () => {
    renderWithProviders(<ChatSection />, { url: '/chat?q=HIV%20latency' });

    expect(composer()).toHaveValue('HIV latency');
    expect(screen.getByText('AI Mode')).toBeVisible();
    expect(screen.getByRole('log')).toBeEmptyDOMElement();
  });

  it('sends the first question of a new chat and opens the conversation it creates', async () => {
    const { bodies } = handleRecommend();
    const view = renderFresh();

    await view.user.type(composer(), 'Which models cover HIV?{Enter}');

    await waitFor(() =>
      expect(bodies).toEqual([
        { question: 'Which models cover HIV?', chat_history: [] },
      ])
    );
    const id = param(view);
    expect(id).toBeTruthy();
    expect(
      await log().findByRole('heading', { name: 'Which models cover HIV?' })
    ).toBeInTheDocument();
    await waitFor(async () => {
      const all = await loadConversations();
      const stored = all.find((c) => c.id === id);
      expect(stored?.turns[0].question).toBe('Which models cover HIV?');
    });
  });

  it('clears the composer and returns focus to it after sending', async () => {
    handleRecommend();
    const view = renderFresh();

    await view.user.type(composer(), 'Which models cover HIV?');
    await view.user.click(sendButton());

    expect(composer()).toHaveValue('');
    expect(composer()).toHaveFocus();
  });

  it('asks a follow-up in the conversation on screen, replaying its answered turns', async () => {
    await seed(c1);
    const { bodies } = handleRecommend();
    const view = await renderRestored();

    await view.user.type(composer(), 'Which are executable?{Enter}');

    await waitFor(() =>
      expect(bodies).toEqual([
        {
          question: 'Which are executable?',
          chat_history: [['HIV models', 'Model A covers HIV.']],
        },
      ])
    );
    expect(param(view)).toBe('c1');
    expect(threadQuestions()).toEqual(['HIV models', 'Which are executable?']);
  });

  it('sends an example question from the hero', async () => {
    const question =
      'What models describe HIV and CD4 T-cell interaction dynamics?';
    const { bodies } = handleRecommend();
    const view = renderFresh();

    await view.user.click(screen.getByRole('button', { name: question }));

    await waitFor(() => expect(bodies[0].question).toBe(question));
    expect(param(view)).not.toBeNull();
    expect(
      await log().findByRole('heading', { name: question })
    ).toBeInTheDocument();
    expect(composer()).toHaveFocus();
  });

  it('hides the hero once the conversation on screen has a turn', async () => {
    const gate = deferred();
    handleRecommend({ gate: gate.promise });
    const view = renderFresh();

    await view.user.type(composer(), 'Which models cover HIV?{Enter}');

    await waitFor(() => expect(screen.getByText('AI Mode')).not.toBeVisible());
  });

  it('keeps the hero hidden and shows a placeholder while a conversation named in the URL loads', async () => {
    await seed(c1);
    renderWithProviders(<ChatSection />, { url: '/chat?c=c1' });

    expect(screen.getByText('AI Mode')).not.toBeVisible();
    expect(screen.getByRole('log')).not.toBeEmptyDOMElement();
    expect(log().queryByRole('heading')).not.toBeInTheDocument();

    await log().findByRole('heading', { name: 'HIV models' });

    expect(screen.getByText('AI Mode')).not.toBeVisible();
  });

  it('restores the conversation named in the URL from browser storage', async () => {
    await seed(c1, c2);
    await renderRestored();

    expect(log().getByText('Model A covers HIV.')).toBeInTheDocument();
    expect(
      log().queryByRole('heading', { name: 'Tumour growth' })
    ).not.toBeInTheDocument();
  });

  it('shows the hero again when the conversation named in the URL is not stored', async () => {
    renderWithProviders(<ChatSection />, { url: '/chat?c=missing' });

    await waitFor(() => expect(screen.getByText('AI Mode')).toBeVisible());
    expect(screen.getByRole('log')).toBeEmptyDOMElement();
  });

  it('opens a conversation chosen from the history', async () => {
    await seed(c1, c2);
    const view = await renderRestored();

    await view.user.click(row('Tumour growth'));

    expect(param(view)).toBe('c2');
    expect(
      await log().findByRole('heading', { name: 'Tumour growth' })
    ).toBeInTheDocument();
    expect(
      log().queryByRole('heading', { name: 'HIV models' })
    ).not.toBeInTheDocument();
  });

  it('starts a new chat without creating a conversation', async () => {
    await seed(c1);
    const view = await renderRestored();
    await view.user.type(composer(), 'unsent draft');

    await view.user.click(screen.getByRole('button', { name: 'New chat' }));

    expect(param(view)).toBeNull();
    expect(log().queryByRole('heading')).not.toBeInTheDocument();
    expect(composer()).toHaveValue('');
    expect(composer()).toHaveFocus();
    expect(screen.getByText('AI Mode')).toBeVisible();
    expect(
      screen.getAllByRole('button', { name: /^Delete conversation:/ })
    ).toHaveLength(1);
    expect(await storedIds()).toEqual(['c1']);
  });

  it('changes only ?c in the URL when switching conversation', async () => {
    await seed(c1);
    const view = await renderRestored('/chat?ref=newsletter&c=c1');

    await view.user.click(screen.getByRole('button', { name: 'New chat' }));

    expect(view.location().search).toBe('?ref=newsletter');
  });

  it('returns to a new chat when the conversation on screen is deleted', async () => {
    await seed(c1, c2);
    const view = await renderRestored();

    await deleteConversation(view, 'HIV models');

    expect(param(view)).toBeNull();
    expect(log().queryByRole('heading')).not.toBeInTheDocument();
    expect(queryRow('HIV models')).not.toBeInTheDocument();
    expect(row('Tumour growth')).toBeInTheDocument();
    await waitFor(async () => expect(await storedIds()).toEqual(['c2']));
  });

  it('keeps the conversation on screen open when another one is deleted', async () => {
    await seed(c1, c2);
    const view = await renderRestored();

    await deleteConversation(view, 'Tumour growth');

    expect(param(view)).toBe('c1');
    expect(
      log().getByRole('heading', { name: 'HIV models' })
    ).toBeInTheDocument();
    expect(queryRow('Tumour growth')).not.toBeInTheDocument();
    expect(row('HIV models')).toBeInTheDocument();
  });

  it('disables sending while the conversation on screen waits for an answer', async () => {
    const gate = deferred();
    handleRecommend({ gate: gate.promise });
    const view = renderFresh();
    await view.user.type(composer(), 'q1{Enter}');
    await log().findByRole('heading', { name: 'q1' });

    await view.user.type(composer(), 'q2{Enter}');

    expect(sendButton()).toBeDisabled();
    expect(threadQuestions()).toEqual(['q1']);
    expect(composer()).toHaveValue('q2');
  });

  it('allows sending in another conversation while one waits', async () => {
    const gate = deferred();
    const { bodies } = handleRecommend({ gate: gate.promise });
    const view = renderFresh();
    await view.user.type(composer(), 'q1{Enter}');
    await log().findByRole('heading', { name: 'q1' });
    const first = param(view);
    await view.user.click(screen.getByRole('button', { name: 'New chat' }));

    await view.user.type(composer(), 'q2');
    expect(sendButton()).toBeEnabled();
    await view.user.keyboard('{Enter}');

    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toEqual({ question: 'q2', chat_history: [] });
    expect(param(view)).not.toBeNull();
    expect(param(view)).not.toBe(first);
  });

  it("cancels the waiting question from the turn's Cancel button and refocuses the composer", async () => {
    const gate = deferred();
    const { signals } = handleRecommend({ gate: gate.promise });
    const view = renderFresh();
    await view.user.type(composer(), 'q1{Enter}');
    await waitFor(() => expect(signals).toHaveLength(1));

    await view.user.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(signals[0].aborted).toBe(true));
    expect(await log().findByText('Cancelled.')).toBeInTheDocument();
    expect(composer()).toHaveFocus();
  });

  it('cancels the waiting question with Escape in the composer', async () => {
    const gate = deferred();
    const { signals } = handleRecommend({ gate: gate.promise });
    const view = renderFresh();
    await view.user.type(composer(), 'q1{Enter}');
    await waitFor(() => expect(signals).toHaveLength(1));

    await view.user.keyboard('{Escape}');

    await waitFor(() => expect(signals[0].aborted).toBe(true));
    expect(await log().findByText('Cancelled.')).toBeInTheDocument();
  });

  it('retries the turn whose Try again was pressed', async () => {
    await seed(
      buildConversation({
        id: 'c1',
        turns: [failed('t1', 'q1'), failed('t2', 'q2')],
      })
    );
    const { bodies } = handleRecommend();
    const view = await renderRestored('/chat?c=c1', 'q1');

    await view.user.click(
      screen.getAllByRole('button', { name: 'Try again' })[0]
    );

    await waitFor(() =>
      expect(bodies).toEqual([{ question: 'q1', chat_history: [] }])
    );
    expect(await log().findByText('Answer to: q1')).toBeInTheDocument();
  });

  it('lists a question just asked in the history', async () => {
    handleRecommend();
    const view = renderFresh();
    expect(
      screen.getByText('Questions you ask will be listed here.')
    ).toBeInTheDocument();

    await view.user.type(composer(), 'Which models cover HIV?{Enter}');

    expect(
      await screen.findByRole('button', {
        name: 'Delete conversation: Which models cover HIV?',
      })
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Questions you ask will be listed here.')
    ).not.toBeInTheDocument();
  });

  it('does not scroll when a new chat first opens', async () => {
    await seed(c1);
    const scrollTo = vi.spyOn(globalThis, 'scrollTo');
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView');
    renderFresh();

    await screen.findByRole('button', { name: /^HIV models/ });

    expect(scrollTo).not.toHaveBeenCalled();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('starts at the top of the page when another conversation is opened', async () => {
    await seed(c1, c2);
    const view = await renderRestored();
    const scrollTo = vi.spyOn(globalThis, 'scrollTo');
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView');

    await view.user.click(row('Tumour growth'));
    await log().findByRole('heading', { name: 'Tumour growth' });

    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('brings a question asked in the conversation on screen into view', async () => {
    await seed(c1);
    const gate = deferred();
    handleRecommend({ gate: gate.promise });
    const view = await renderRestored();
    const scrollTo = vi.spyOn(globalThis, 'scrollTo');
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView');

    await view.user.type(composer(), 'Which are executable?{Enter}');
    const heading = await log().findByRole('heading', {
      name: 'Which are executable?',
    });

    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'start' });
    expect(scrollIntoView.mock.contexts[0] as HTMLElement).toContainElement(
      heading
    );
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('does not scroll when an answer arrives', async () => {
    await seed(c1);
    const gate = deferred();
    handleRecommend({ gate: gate.promise });
    const view = await renderRestored();
    const scrollTo = vi.spyOn(globalThis, 'scrollTo');
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView');
    await view.user.type(composer(), 'Which are executable?{Enter}');
    await log().findByRole('heading', { name: 'Which are executable?' });
    scrollTo.mockClear();
    scrollIntoView.mockClear();

    gate.resolve();
    await log().findByText('Answer to: Which are executable?');

    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('does not jump to the last turn when coming back to a conversation already loaded', async () => {
    handleRecommend();
    const view = renderFresh();
    await view.user.type(composer(), 'q1{Enter}');
    await log().findByText('Answer to: q1');
    const id = param(view);
    view.unmount();
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView');

    renderWithProviders(<ChatSection />, { url: `/chat?c=${id}` });
    await log().findByRole('heading', { name: 'q1' });

    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
