import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';

import {
  deleteConversation,
  loadConversations,
  saveConversation,
} from '../chat-storage';
import type { Conversation } from '../types';

const conversation: Conversation = {
  id: 'c1',
  createdAt: 1_700_000_000_000,
  turns: [
    {
      id: 't1',
      question: 'Which models cover HIV?',
      askedAt: 1_700_000_000_000,
      status: 'answered',
      answer: 'Several.',
    },
  ],
};

describe('chat-storage', () => {
  it('saves, loads, and deletes a conversation', async () => {
    await saveConversation(conversation);
    expect(await loadConversations()).toEqual([conversation]);

    await deleteConversation(conversation.id);
    expect(await loadConversations()).toEqual([]);
  });
});
