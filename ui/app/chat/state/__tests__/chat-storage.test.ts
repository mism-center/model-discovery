import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CairnsEvidenceCard } from '~/api/endpoints/cairns';
import type { components } from '~/api/generated/schema';
import {
  deleteConversation,
  loadConversations,
  saveConversation,
} from '../chat-storage';
import type { ChatTurn, Conversation } from '../types';

type ToolMetadata = components['schemas']['CairnsToolMetadataDTO'];

function buildTurn(overrides: Partial<ChatTurn> = {}): ChatTurn {
  return {
    id: 'turn-1',
    question: 'Which models cover HIV?',
    askedAt: 1_700_000_000_000,
    status: 'answered',
    answer: 'Several.',
    ...overrides,
  };
}

function buildConversation(
  overrides: Partial<Conversation> = {}
): Conversation {
  return {
    id: 'c1',
    createdAt: 1_700_000_000_000,
    turns: [buildTurn()],
    ...overrides,
  };
}

function buildToolMetadata(
  overrides: Partial<ToolMetadata> = {}
): ToolMetadata {
  return {
    identifier: '',
    name: '',
    description: '',
    url: '',
    version: '',
    license: '',
    ...overrides,
  };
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

function upgradeToNewerVersion() {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('mism-chat', 2);
    request.addEventListener('success', () => {
      request.result.close();
      resolve();
    });
    request.addEventListener('error', () => reject(request.error));
    request.addEventListener('blocked', () =>
      reject(new Error('Upgrade blocked by an open connection'))
    );
  });
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});

describe('chat-storage', () => {
  it('saves, loads, and deletes a conversation', async () => {
    const conversation = buildConversation();
    await saveConversation(conversation);
    expect(await loadConversations()).toEqual([conversation]);

    await deleteConversation(conversation.id);
    expect(await loadConversations()).toEqual([]);
  });

  it('replaces the stored copy when a conversation with the same id is saved again', async () => {
    await saveConversation(
      buildConversation({
        id: 'c1',
        turns: [buildTurn({ id: 't1', status: 'pending', answer: undefined })],
      })
    );
    const answered = buildConversation({
      id: 'c1',
      turns: [buildTurn({ id: 't1', status: 'answered', answer: 'Several.' })],
    });
    await saveConversation(answered);

    expect(await loadConversations()).toEqual([answered]);
  });

  it('loads every stored conversation', async () => {
    const c1 = buildConversation({ id: 'c1' });
    const c2 = buildConversation({ id: 'c2', createdAt: 1_700_000_100_000 });
    await saveConversation(c1);
    await saveConversation(c2);

    const loaded = await loadConversations();

    expect(loaded).toHaveLength(2);
    expect(loaded).toEqual(expect.arrayContaining([c1, c2]));
  });

  it('deletes only the named conversation', async () => {
    const c1 = buildConversation({ id: 'c1' });
    const c2 = buildConversation({ id: 'c2', createdAt: 1_700_000_100_000 });
    await saveConversation(c1);
    await saveConversation(c2);

    await deleteConversation('c1');

    expect(await loadConversations()).toEqual([c2]);
  });

  it('keeps evidence cards whole, raw source metadata included', async () => {
    const conversation = buildConversation({
      turns: [
        buildTurn({
          elapsedSeconds: 8.2,
          evidence: [
            buildEvidenceCard({
              metadata: buildToolMetadata({
                description: 'Agent-based model of HIV latency.',
                topic_category: [
                  {
                    name: 'Immunology',
                    identifier: 'topic_0804',
                    url: '',
                    in_defined_term_set: 'EDAM',
                  },
                ],
                raw_metadata: {
                  publication: { pmid: '17439283' },
                  curationStatus: 'CURATED',
                },
              }),
            }),
          ],
        }),
      ],
    });

    await saveConversation(conversation);
    const loaded = await loadConversations();

    expect(loaded).toEqual([conversation]);
  });

  it.each([
    ['load', () => loadConversations(), []],
    ['save', () => saveConversation(buildConversation()), undefined],
    ['delete', () => deleteConversation('c1'), undefined],
  ] as const)(
    'resolves and warns instead of rejecting when the database cannot be opened (%s)',
    async (operation, call, expected) => {
      await upgradeToNewerVersion();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      await expect(call()).resolves.toEqual(expected);

      expect(warn).toHaveBeenCalledWith(
        `chat storage ${operation} failed`,
        expect.objectContaining({ name: 'VersionError' })
      );
    }
  );

  it.each([
    { operation: 'load', call: () => loadConversations() },
    { operation: 'save', call: () => saveConversation(buildConversation()) },
    { operation: 'delete', call: () => deleteConversation('c1') },
  ])(
    'closes the database after a $operation, so a newer version of the app can upgrade it',
    async ({ call }) => {
      await call();

      await expect(upgradeToNewerVersion()).resolves.toBeUndefined();
    }
  );

  it('does nothing, and logs nothing, when IndexedDB is absent', async () => {
    vi.stubGlobal('indexedDB', void 0);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(loadConversations()).resolves.toEqual([]);
    await expect(
      saveConversation(buildConversation())
    ).resolves.toBeUndefined();
    await expect(deleteConversation('c1')).resolves.toBeUndefined();

    expect(warn).not.toHaveBeenCalled();
  });
});
