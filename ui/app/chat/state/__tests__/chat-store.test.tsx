import { act, renderHook, waitFor } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { HttpResponse } from 'msw';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  CairnsEvidenceCard,
  CairnsRecommendRequest,
  CairnsRecommendResponse,
} from '~/api/endpoints/cairns';
import { buildErrorResponse } from '~/test/factories';
import { http, server } from '~/test/server';
import { loadConversations, saveConversation } from '../chat-storage';
import type { ChatState, ChatTurn, Conversation, TurnStatus } from '../types';

const NOW = new Date('2026-11-19T15:30:00Z').getTime();
const DAY = 86_400_000;

let store: typeof import('../chat-store');
let result: { current: ChatState };

function buildTurn(overrides: Partial<ChatTurn> = {}): ChatTurn {
  return {
    id: 'turn-1',
    question: 'Which models cover HIV?',
    askedAt: NOW - DAY,
    status: 'answered',
    answer: 'Several.',
    ...overrides,
  };
}

function buildConversation(
  overrides: Partial<Conversation> = {}
): Conversation {
  return { id: 'c1', createdAt: NOW - DAY, turns: [], ...overrides };
}

function buildEvidenceCard(
  overrides: Partial<CairnsEvidenceCard> = {}
): CairnsEvidenceCard {
  return {
    tool_id: 'biomodels_biomd0000000663',
    name: 'Wodarz2007 - HIV/CD4 T-cell interaction',
    source: 'BioModels',
    score: 0,
    snippet: '',
    url: '',
    ...overrides,
  };
}

function noop() {}

function deferred() {
  let release = noop;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function handleRecommend({
  gate,
  responses,
}: { gate?: Promise<void>; responses?: CairnsRecommendResponse[] } = {}) {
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
        responses?.shift() ?? {
          answer: `Answer to: ${body.question}`,
          evidence: [],
          elapsed_seconds: 8.2,
        }
      );
    })
  );
  return { bodies, signals };
}

function handleFailure() {
  server.use(
    http.post('/api/v1/cairns/recommend', ({ response }) =>
      response.untyped(
        HttpResponse.json(
          buildErrorResponse({
            code: 'upstream_unavailable',
            detail: 'CAIRNS is unavailable',
          }),
          { status: 502 }
        )
      )
    )
  );
}

function askNow(conversationId: string | null, question: string): string {
  let id = null as string | null;
  act(() => {
    id = store.ask(conversationId, question);
  });
  return String(id);
}

function createNow(): string {
  let id = '';
  act(() => {
    id = store.createConversation();
  });
  return id;
}

async function hydrateNow(): Promise<string | undefined> {
  let opened: string | undefined;
  await act(async () => {
    opened = await store.hydrate();
  });
  return opened;
}

async function seed(...conversations: Conversation[]) {
  await Promise.all(
    conversations.map((conversation) => saveConversation(conversation))
  );
  await hydrateNow();
}

function turnAt(conversationId: string, index = 0): ChatTurn {
  return result.current.conversations[conversationId].turns[index];
}

async function storedIds(): Promise<string[]> {
  const stored = await loadConversations();
  return stored.map((c) => c.id);
}

function ids(): string[] {
  return store.conversationList(result.current).map((c) => c.id);
}

async function waitForStatus(
  conversationId: string,
  status: TurnStatus,
  index = 0
) {
  await waitFor(() => {
    expect(turnAt(conversationId, index).status).toBe(status);
  });
}

function answeredTurns(count: number): ChatTurn[] {
  return Array.from({ length: count }, (_, index) =>
    buildTurn({
      id: `t${index + 1}`,
      question: `q${index + 1}`,
      answer: `a${index + 1}`,
    })
  );
}

function mountStore() {
  result = renderHook(() => store.useChatState()).result;
}

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.setSystemTime(NOW);
  vi.resetModules();
  store = await import('../chat-store');
  mountStore();
});

describe('hydrate', () => {
  it('resolves to undefined and lists nothing when there is no stored history', async () => {
    const opened = await hydrateNow();

    expect(opened).toBeUndefined();
    expect(store.conversationList(result.current)).toEqual([]);
  });

  it('restores stored conversations newest first and resolves to the newest', async () => {
    const a = buildConversation({
      id: 'a',
      createdAt: NOW - 3 * DAY,
      turns: [buildTurn()],
    });
    await saveConversation(a);
    await saveConversation(
      buildConversation({
        id: 'b',
        createdAt: NOW - DAY,
        turns: [buildTurn()],
      })
    );
    await saveConversation(
      buildConversation({
        id: 'c',
        createdAt: NOW - 2 * DAY,
        turns: [buildTurn()],
      })
    );

    const opened = await hydrateNow();

    expect(opened).toBe('b');
    expect(ids()).toEqual(['b', 'c', 'a']);
    expect(result.current.conversations.a).toEqual(a);
  });

  it('restores a turn left pending by a closed page as cancelled', async () => {
    const t1 = buildTurn({ id: 't1' });
    await seed(
      buildConversation({
        id: 'c1',
        turns: [
          t1,
          buildTurn({
            id: 't2',
            question: 'Which of those are executable?',
            status: 'pending',
            answer: undefined,
          }),
        ],
      })
    );

    const { turns } = result.current.conversations.c1;
    expect(turns[1]).toMatchObject({
      id: 't2',
      question: 'Which of those are executable?',
      status: 'cancelled',
    });
    expect(turns[0]).toEqual(t1);
    expect(store.isGenerating(result.current.conversations.c1)).toBe(false);
  });

  it('restores a conversation closed while its first question was waiting as cancelled', async () => {
    await seed(
      buildConversation({
        id: 'c1',
        turns: [buildTurn({ id: 't1', status: 'pending', answer: undefined })],
      })
    );

    expect(turnAt('c1')).toMatchObject({ id: 't1', status: 'cancelled' });
    expect(store.isGenerating(result.current.conversations.c1)).toBe(false);
  });

  it('keeps a conversation asked before hydration finishes as it is in memory', async () => {
    await saveConversation(
      buildConversation({
        id: 'older',
        createdAt: NOW - DAY,
        turns: [buildTurn()],
      })
    );
    const gate = deferred();
    handleRecommend({ gate: gate.promise });
    const id = askNow(null, 'Which models cover HIV?');

    await hydrateNow();

    expect(ids()).toEqual([id, 'older']);
    expect(turnAt(id).status).toBe('pending');
    expect(store.isGenerating(result.current.conversations[id])).toBe(true);
    gate.release();
    await waitForStatus(id, 'answered');
  });

  it('a second hydrate, as on returning to /chat, leaves a waiting turn pending', async () => {
    await hydrateNow();
    const gate = deferred();
    handleRecommend({ gate: gate.promise });
    const id = askNow(null, 'Which models cover HIV?');

    const opened = await hydrateNow();

    expect(opened).toBe(id);
    expect(ids()).toEqual([id]);
    expect(turnAt(id).status).toBe('pending');
    gate.release();
    await waitForStatus(id, 'answered');
  });
});

describe('createConversation', () => {
  it('adds an empty conversation at the top of the list', () => {
    const first = createNow();
    const second = createNow();

    expect(second).not.toBe(first);
    expect(ids()).toEqual([second, first]);
    expect(result.current.conversations[second]).toEqual({
      id: second,
      createdAt: NOW,
      turns: [],
    });
  });

  it('does not store a conversation until a question is asked in it', async () => {
    handleRecommend();
    createNow();

    const asked = askNow(null, 'Which models cover HIV?');

    expect(await storedIds()).toEqual([asked]);
    await waitForStatus(asked, 'answered');
  });
});

describe('ask', () => {
  it('ignores a blank question without creating a conversation', () => {
    let returned: string | null = '';
    act(() => {
      returned = store.ask(null, '  \n  ');
    });

    expect(returned).toBeNull();
    expect(store.conversationList(result.current)).toEqual([]);
  });

  it('ignores a blank question in an existing conversation and keeps it open', async () => {
    const answered = buildTurn({ id: 't1' });
    await seed(buildConversation({ id: 'c1', turns: [answered] }));

    const returned = askNow('c1', '  \n  ');

    expect(returned).toBe('c1');
    expect(result.current.conversations.c1.turns).toEqual([answered]);
  });

  it('creates a conversation and shows the trimmed question as pending before the answer arrives', async () => {
    const gate = deferred();
    handleRecommend({ gate: gate.promise });

    const id = askNow(null, '  Which models cover HIV?  ');

    expect(ids()).toEqual([id]);
    expect(result.current.conversations[id].turns).toEqual([
      {
        id: expect.any(String),
        question: 'Which models cover HIV?',
        askedAt: NOW,
        status: 'pending',
      },
    ]);
    expect(store.isGenerating(result.current.conversations[id])).toBe(true);
    gate.release();
    await waitForStatus(id, 'answered');
  });

  it('sends a first question trimmed, with empty chat history', async () => {
    const { bodies } = handleRecommend();

    const id = askNow(null, '  Which models cover HIV?  ');

    await waitFor(() => {
      expect(bodies).toEqual([
        { question: 'Which models cover HIV?', chat_history: [] },
      ]);
    });
    await waitForStatus(id, 'answered');
  });

  it('adds the question to the conversation it is given', async () => {
    const conversationId = createNow();
    handleRecommend();

    const returned = askNow(conversationId, 'Which models cover HIV?');

    expect(returned).toBe(conversationId);
    expect(store.conversationList(result.current)).toHaveLength(1);
    expect(result.current.conversations[conversationId].turns).toHaveLength(1);
    expect(turnAt(conversationId).question).toBe('Which models cover HIV?');
    await waitForStatus(conversationId, 'answered');
  });

  it('shows the answer, evidence and reported time when CAIRNS answers', async () => {
    const answer =
      'Two models match: **Wodarz2007 - HIV/CD4 T-cell interaction [biomodels_biomd0000000663]**.';
    handleRecommend({
      responses: [
        { answer, evidence: [buildEvidenceCard()], elapsed_seconds: 8.2 },
      ],
    });

    const id = askNow(null, 'Which models cover HIV?');

    await waitFor(() => {
      expect(turnAt(id)).toMatchObject({
        status: 'answered',
        answer,
        evidence: [buildEvidenceCard()],
        elapsedSeconds: 8.2,
      });
    });
    expect(store.isGenerating(result.current.conversations[id])).toBe(false);
  });

  it('records an empty evidence list when CAIRNS returns no evidence', async () => {
    handleRecommend({
      responses: [{ answer: 'No model matches.', elapsed_seconds: 1.5 }],
    });

    const id = askNow(null, 'Which models cover HIV?');

    await waitForStatus(id, 'answered');
    expect(turnAt(id).evidence).toEqual([]);
  });

  it('stores the question as soon as it is asked', async () => {
    const gate = deferred();
    handleRecommend({ gate: gate.promise });

    const id = askNow(null, 'Which models cover HIV?');

    expect(await loadConversations()).toEqual([
      {
        id,
        createdAt: NOW,
        turns: [
          {
            id: expect.any(String),
            question: 'Which models cover HIV?',
            askedAt: NOW,
            status: 'pending',
          },
        ],
      },
    ]);
    gate.release();
    await waitForStatus(id, 'answered');
  });

  it('stores the answer once it arrives', async () => {
    handleRecommend({
      responses: [
        {
          answer: 'Several.',
          evidence: [buildEvidenceCard()],
          elapsed_seconds: 8.2,
        },
      ],
    });

    const id = askNow(null, 'Which models cover HIV?');
    await waitForStatus(id, 'answered');

    expect(await loadConversations()).toEqual([
      expect.objectContaining({
        id,
        turns: [
          expect.objectContaining({
            status: 'answered',
            answer: 'Several.',
            evidence: [buildEvidenceCard()],
            elapsedSeconds: 8.2,
          }),
        ],
      }),
    ]);
  });

  it("marks the turn failed with the server's message when the request fails", async () => {
    handleFailure();

    const id = askNow(null, 'Which models cover HIV?');

    await waitFor(() => {
      expect(turnAt(id)).toMatchObject({
        status: 'failed',
        error: 'CAIRNS is unavailable',
      });
    });
    expect(turnAt(id).answer).toBeUndefined();
    expect(store.isGenerating(result.current.conversations[id])).toBe(false);
  });

  it('ignores a second question while the conversation is waiting for an answer', async () => {
    const gate = deferred();
    const { bodies } = handleRecommend({ gate: gate.promise });
    const id = askNow(null, 'Which models cover HIV?');
    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });

    const returned = askNow(id, 'Which of those are executable?');

    expect(returned).toBe(id);
    expect(result.current.conversations[id].turns).toHaveLength(1);
    gate.release();
    await waitForStatus(id, 'answered');
    expect(bodies.map((body) => body.question)).toEqual([
      'Which models cover HIV?',
    ]);
  });

  it('lets another conversation ask while one is waiting', async () => {
    const gate = deferred();
    const { bodies } = handleRecommend({ gate: gate.promise });
    const a = askNow(null, 'A question');

    const b = askNow(null, 'B question');

    expect(b).not.toBe(a);
    expect(turnAt(b).status).toBe('pending');
    await waitFor(() => {
      expect(bodies).toHaveLength(2);
    });
    expect(bodies.map((body) => body.question)).toEqual(
      expect.arrayContaining(['A question', 'B question'])
    );
    expect(store.isGenerating(result.current.conversations[a])).toBe(true);
    expect(store.isGenerating(result.current.conversations[b])).toBe(true);
    gate.release();
    await waitForStatus(a, 'answered');
    await waitForStatus(b, 'answered');
  });

  it('replays earlier answered turns as chat history, oldest first', async () => {
    const { bodies } = handleRecommend();
    const id = askNow(null, 'Which models cover HIV?');
    await waitForStatus(id, 'answered');
    askNow(id, 'Which of those are executable?');
    await waitForStatus(id, 'answered', 1);

    askNow(id, 'Who wrote the first one?');

    await waitFor(() => {
      expect(bodies[2]).toEqual({
        question: 'Who wrote the first one?',
        chat_history: [
          ['Which models cover HIV?', 'Answer to: Which models cover HIV?'],
          [
            'Which of those are executable?',
            'Answer to: Which of those are executable?',
          ],
        ],
      });
    });
    await waitForStatus(id, 'answered', 2);
  });

  it('leaves failed and cancelled turns out of the history', async () => {
    await seed(
      buildConversation({
        id: 'c1',
        turns: [
          buildTurn({ id: 't1', question: 'q1', answer: 'a1' }),
          buildTurn({
            id: 't2',
            question: 'q2',
            status: 'failed',
            answer: 'stale answer',
            error: 'CAIRNS is unavailable',
          }),
          buildTurn({
            id: 't3',
            question: 'q3',
            status: 'cancelled',
            answer: undefined,
          }),
          buildTurn({ id: 't4', question: 'q4', answer: 'a4' }),
        ],
      })
    );
    const { bodies } = handleRecommend();

    askNow('c1', 'q5');

    await waitFor(() => {
      expect(bodies[0].chat_history).toEqual([
        ['q1', 'a1'],
        ['q4', 'a4'],
      ]);
    });
    await waitForStatus('c1', 'answered', 4);
  });

  it('leaves an empty answer out of the history', async () => {
    await seed(
      buildConversation({
        id: 'c1',
        turns: [
          buildTurn({ id: 't1', question: 'q1', answer: 'a1' }),
          buildTurn({ id: 't2', question: 'q2', answer: '' }),
        ],
      })
    );
    const { bodies } = handleRecommend();

    askNow('c1', 'q3');

    await waitFor(() => {
      expect(bodies[0].chat_history).toEqual([['q1', 'a1']]);
    });
    await waitForStatus('c1', 'answered', 2);
  });

  it('replays at most the six most recent answered turns', async () => {
    await seed(buildConversation({ id: 'c1', turns: answeredTurns(7) }));
    const { bodies } = handleRecommend();

    askNow('c1', 'q8');

    await waitFor(() => {
      expect(bodies[0].chat_history).toEqual([
        ['q2', 'a2'],
        ['q3', 'a3'],
        ['q4', 'a4'],
        ['q5', 'a5'],
        ['q6', 'a6'],
        ['q7', 'a7'],
      ]);
    });
    await waitForStatus('c1', 'answered', 7);
  });

  it('replays turns totalling exactly 12,000 characters', async () => {
    const t1 = buildTurn({
      id: 't1',
      question: 'a'.repeat(1000),
      answer: 'b'.repeat(5000),
    });
    const t2 = buildTurn({
      id: 't2',
      question: 'c'.repeat(1000),
      answer: 'd'.repeat(5000),
    });
    await seed(buildConversation({ id: 'c1', turns: [t1, t2] }));
    const { bodies } = handleRecommend();

    askNow('c1', 'q3');

    await waitFor(() => {
      expect(bodies[0].chat_history).toEqual([
        [t1.question, t1.answer],
        [t2.question, t2.answer],
      ]);
    });
    await waitForStatus('c1', 'answered', 2);
  });

  it('drops older turns that would take the history past 12,000 characters', async () => {
    const t1 = buildTurn({
      id: 't1',
      question: 'a'.repeat(1000),
      answer: 'b'.repeat(5001),
    });
    const t2 = buildTurn({
      id: 't2',
      question: 'c'.repeat(1000),
      answer: 'd'.repeat(5000),
    });
    await seed(buildConversation({ id: 'c1', turns: [t1, t2] }));
    const { bodies } = handleRecommend();

    askNow('c1', 'q3');

    await waitFor(() => {
      expect(bodies[0].chat_history).toEqual([[t2.question, t2.answer]]);
    });
    await waitForStatus('c1', 'answered', 2);
  });

  it('replays no history when the latest answered turn alone exceeds 12,000 characters', async () => {
    await seed(
      buildConversation({
        id: 'c1',
        turns: [
          buildTurn({ id: 't1', question: 'q1', answer: 'a1' }),
          buildTurn({ id: 't2', question: 'q2', answer: 'x'.repeat(12_000) }),
        ],
      })
    );
    const { bodies } = handleRecommend();

    askNow('c1', 'q3');

    await waitFor(() => {
      expect(bodies[0].chat_history).toEqual([]);
    });
    await waitForStatus('c1', 'answered', 2);
  });
});

describe('retry', () => {
  it('retries a failed turn in place', async () => {
    handleFailure();
    const id = askNow(null, 'Which models cover HIV?');
    await waitForStatus(id, 'failed');
    const turnId = turnAt(id).id;
    const gate = deferred();
    const { bodies } = handleRecommend({ gate: gate.promise });

    act(() => {
      store.retry(id, turnId);
    });

    expect(result.current.conversations[id].turns).toHaveLength(1);
    expect(turnAt(id)).toMatchObject({ id: turnId, status: 'pending' });
    expect(turnAt(id).error).toBeUndefined();
    await waitFor(() => {
      expect(bodies).toEqual([
        { question: 'Which models cover HIV?', chat_history: [] },
      ]);
    });
    gate.release();
    await waitFor(() => {
      expect(turnAt(id)).toMatchObject({
        status: 'answered',
        answer: 'Answer to: Which models cover HIV?',
      });
    });
  });

  it('asking an answered turn again replaces its answer in place without replaying it', async () => {
    const { bodies } = handleRecommend({
      responses: [
        {
          answer: 'First answer',
          evidence: [buildEvidenceCard()],
          elapsed_seconds: 8.2,
        },
        {
          answer: 'Second answer',
          evidence: [
            buildEvidenceCard({
              tool_id: 'biomodels_biomd0000000664',
              name: 'Second model',
            }),
          ],
          elapsed_seconds: 3.1,
        },
      ],
    });
    const id = askNow(null, 'Which models cover HIV?');
    await waitFor(() => {
      expect(turnAt(id).answer).toBe('First answer');
    });
    const turnId = turnAt(id).id;

    act(() => {
      store.retry(id, turnId);
    });
    await waitFor(() => {
      expect(turnAt(id).answer).toBe('Second answer');
    });

    expect(bodies[1]).toEqual({
      question: 'Which models cover HIV?',
      chat_history: [],
    });
    expect(result.current.conversations[id].turns).toHaveLength(1);
    expect(turnAt(id)).toMatchObject({
      evidence: [
        buildEvidenceCard({
          tool_id: 'biomodels_biomd0000000664',
          name: 'Second model',
        }),
      ],
      elapsedSeconds: 3.1,
    });
  });

  it('ignores a retry while the conversation is waiting for an answer', async () => {
    await seed(
      buildConversation({
        id: 'c1',
        turns: [
          buildTurn({
            id: 't1',
            question: 'q1',
            status: 'failed',
            answer: undefined,
            error: 'CAIRNS is unavailable',
          }),
        ],
      })
    );
    const gate = deferred();
    const { bodies } = handleRecommend({ gate: gate.promise });
    askNow('c1', 'q2');
    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });

    act(() => {
      store.retry('c1', 't1');
    });

    expect(turnAt('c1', 0)).toMatchObject({
      status: 'failed',
      error: 'CAIRNS is unavailable',
    });
    gate.release();
    await waitForStatus('c1', 'answered', 1);
    expect(bodies.map((body) => body.question)).toEqual(['q2']);
  });

  it('resends the question of the turn it is given', async () => {
    const t1 = buildTurn({ id: 't1', question: 'q1', answer: 'a1' });
    await seed(
      buildConversation({
        id: 'c1',
        turns: [
          t1,
          buildTurn({
            id: 't2',
            question: 'q2',
            status: 'failed',
            answer: undefined,
            error: 'CAIRNS is unavailable',
          }),
        ],
      })
    );
    const { bodies } = handleRecommend();

    act(() => {
      store.retry('c1', 't2');
    });

    await waitFor(() => {
      expect(turnAt('c1', 1)).toMatchObject({
        id: 't2',
        status: 'answered',
        answer: 'Answer to: q2',
      });
    });
    expect(bodies).toEqual([{ question: 'q2', chat_history: [['q1', 'a1']] }]);
    expect(turnAt('c1', 0)).toEqual(t1);
  });

  it.each([
    { missing: 'conversation', conversationId: 'gone', turnId: 't1' },
    { missing: 'turn', conversationId: 'c1', turnId: 'gone' },
  ])(
    'does nothing when the $missing is not in the store',
    async ({ conversationId, turnId }) => {
      const t1 = buildTurn({
        id: 't1',
        status: 'failed',
        answer: undefined,
        error: 'CAIRNS is unavailable',
      });
      await seed(buildConversation({ id: 'c1', turns: [t1] }));

      act(() => {
        store.retry(conversationId, turnId);
      });

      expect(result.current.conversations).toEqual({
        c1: buildConversation({ id: 'c1', turns: [t1] }),
      });
    }
  );
});

describe('cancel', () => {
  it('marks the waiting turn cancelled and aborts its request', async () => {
    const gate = deferred();
    const { bodies, signals } = handleRecommend({ gate: gate.promise });
    const id = askNow(null, 'Which models cover HIV?');
    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });

    act(() => {
      store.cancel(id);
    });

    await waitForStatus(id, 'cancelled');
    expect(turnAt(id).error).toBeUndefined();
    expect(store.isGenerating(result.current.conversations[id])).toBe(false);
    expect(signals[0].aborted).toBe(true);
  });

  it("cancelling one conversation leaves another's request running", async () => {
    const gate = deferred();
    const { bodies, signals } = handleRecommend({ gate: gate.promise });
    const a = askNow(null, 'A question');
    const b = askNow(null, 'B question');
    await waitFor(() => {
      expect(bodies).toHaveLength(2);
    });

    act(() => {
      store.cancel(a);
    });

    await waitForStatus(a, 'cancelled');
    expect(turnAt(b).status).toBe('pending');
    expect(signals[1].aborted).toBe(false);
    gate.release();
    await waitForStatus(b, 'answered');
    expect(turnAt(a).status).toBe('cancelled');
  });
});

describe('removeConversation', () => {
  it('drops it from the list and from storage', async () => {
    const keep = buildConversation({
      id: 'keep',
      createdAt: NOW - DAY,
      turns: [buildTurn()],
    });
    await seed(
      keep,
      buildConversation({
        id: 'drop',
        createdAt: NOW - 2 * DAY,
        turns: [buildTurn()],
      })
    );

    act(() => {
      store.removeConversation('drop');
    });

    expect(result.current).toEqual({
      conversations: { keep },
      order: ['keep'],
    });
    expect(await storedIds()).toEqual(['keep']);
  });

  it('removing a waiting conversation aborts its request and it stays gone when the request settles', async () => {
    const gate = deferred();
    const { bodies, signals } = handleRecommend({ gate: gate.promise });
    const id = askNow(null, 'Which models cover HIV?');
    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });

    act(() => {
      store.removeConversation(id);
    });
    handleRecommend();
    const other = askNow(null, 'Another question');
    await waitForStatus(other, 'answered');

    expect(signals[0].aborted).toBe(true);
    expect(result.current.order).toEqual([other]);
    expect(Object.keys(result.current.conversations)).toEqual([other]);
    expect(await storedIds()).toEqual([other]);
  });
});

describe('isGenerating', () => {
  it('is false when no conversation is given', () => {
    expect(store.isGenerating(void 0)).toBe(false);
  });

  it('is true while any turn is pending, not only the last', () => {
    const conversation = buildConversation({
      turns: [
        buildTurn({ id: 't1', status: 'pending', answer: undefined }),
        buildTurn({ id: 't2' }),
      ],
    });

    expect(store.isGenerating(conversation)).toBe(true);
  });

  it('is false once every turn has settled', () => {
    const conversation = buildConversation({
      turns: [
        buildTurn({ id: 't1', status: 'answered' }),
        buildTurn({ id: 't2', status: 'failed', error: 'Nope' }),
        buildTurn({ id: 't3', status: 'cancelled', answer: undefined }),
      ],
    });

    expect(store.isGenerating(conversation)).toBe(false);
  });
});

describe('conversationList', () => {
  it("follows the store's display order", () => {
    const conversations = {
      a: buildConversation({ id: 'a' }),
      b: buildConversation({ id: 'b' }),
    };

    expect(
      store.conversationList({ conversations, order: ['b', 'a'] })
    ).toEqual([conversations.b, conversations.a]);
  });

  it('omits ids that have no conversation', () => {
    const conversations = {
      a: buildConversation({ id: 'a' }),
      b: buildConversation({ id: 'b' }),
    };

    expect(
      store.conversationList({ conversations, order: ['b', 'gone', 'a'] })
    ).toEqual([conversations.b, conversations.a]);
  });
});

describe('useChatState', () => {
  it('renders an empty history on the server whatever the client holds', () => {
    createNow();
    function ConversationCount() {
      return <output>{store.useChatState().order.length}</output>;
    }

    const view = renderToString(<ConversationCount />);

    expect(view).toContain('<output>0</output>');
  });
});
