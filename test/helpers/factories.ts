import type { Conversation } from '../../src/domain/message.js';
import type { Ticket } from '../../src/domain/ticket.js';
import type { ConversationSource } from '../../src/ports/conversation-source.js';

/** Cria um Ticket válido; passe só os campos que importam para o teste. */
export function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: 'ticket-1',
    client: { name: 'Maria Souza', phone: '5515998765432' },
    summary: 'Facial da portaria não libera',
    status: 'open',
    startedAt: '2026-11-20T09:02',
    messageCount: 4,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

/** Fonte de conversas em memória: um "dublê" do adapter do WhatsApp para testar a aplicação. */
export class FakeConversationSource implements ConversationSource {
  constructor(private readonly conversations: Conversation[]) {}

  async list(): Promise<Conversation[]> {
    return this.conversations;
  }

  async findById(id: string): Promise<Conversation | null> {
    return this.conversations.find((c) => c.id === id) ?? null;
  }
}
