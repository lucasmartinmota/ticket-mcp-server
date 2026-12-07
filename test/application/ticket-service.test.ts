import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryTicketRepository } from '../../src/adapters/memory/in-memory-ticket-repository.js';
import { ConversationNotFoundError, TicketNotFoundError } from '../../src/application/errors.js';
import { TicketService, type TicketDraft } from '../../src/application/ticket-service.js';
import type { Conversation, Message } from '../../src/domain/message.js';
import { BusinessTicketError } from '../../src/domain/ticket.js';
import { FakeConversationSource } from '../helpers/factories.js';

const msg = (dateTime: string, author = 'Maria Souza', content = 'oi'): Message => ({
  dateTime,
  author,
  content,
});

const maria: Conversation = {
  id: 'Maria_Souza',
  client: { name: 'Maria Souza', phone: '5515998765432' },
  messages: [
    msg('2026-11-20T09:02'),
    msg('2026-11-20T09:05', 'Lucas'),
    msg('2026-11-20T09:15'),
    msg('2026-11-22T14:30'),
    msg('2026-11-22T14:41', 'Lucas'),
  ],
};

const empty: Conversation = { id: 'vazia', client: { name: 'Ninguém' }, messages: [] };

const draft = (overrides: Partial<TicketDraft> = {}): TicketDraft => ({
  summary: 'Facial da portaria não libera',
  status: 'completed',
  startedAt: '2026-11-20T09:02',
  endedAt: '2026-11-20T09:15',
  messageCount: 3,
  ...overrides,
});

describe('TicketService', () => {
  let repository: InMemoryTicketRepository;
  let service: TicketService;
  let now: string;

  beforeEach(() => {
    repository = new InMemoryTicketRepository();
    now = '2026-12-01T10:00:00.000Z';
    // Relógio injetado: o teste controla "agora" e o resultado fica determinístico
    service = new TicketService(new FakeConversationSource([maria, empty]), repository, () => now);
  });

  describe('listConversations', () => {
    it('resume cada conversa com total de mensagens e a data da última', async () => {
      expect(await service.listConversations()).toEqual([
        {
          id: 'Maria_Souza',
          client: maria.client,
          messageCount: 5,
          lastMessageAt: '2026-11-22T14:41',
        },
        { id: 'vazia', client: { name: 'Ninguém' }, messageCount: 0, lastMessageAt: null },
      ]);
    });
  });

  describe('importConversation', () => {
    it('traz só as mensagens do período, já divididas em sessões', async () => {
      const result = await service.importConversation('Maria_Souza', '2026-11-01', '2026-11-30');

      expect(result.conversationId).toBe('Maria_Souza');
      expect(result.client).toEqual(maria.client);
      expect(result.sessions.map((s) => [s.startedAt, s.endedAt])).toEqual([
        ['2026-11-20T09:02', '2026-11-20T09:15'],
        ['2026-11-22T14:30', '2026-11-22T14:41'],
      ]);
    });

    it('trata from e to como dias inclusivos', async () => {
      const result = await service.importConversation('Maria_Souza', '2026-11-22', '2026-11-22');

      expect(result.sessions).toHaveLength(1);
      expect(result.sessions[0]?.messages).toHaveLength(2);
    });

    it('repassa o maxGapMinutes para a divisão em sessões', async () => {
      const result = await service.importConversation('Maria_Souza', '2026-11-20', '2026-11-20', 5);

      // 09:02 -> 09:05 (3 min) fica junto; 09:05 -> 09:15 (10 min) separa
      expect(result.sessions).toHaveLength(2);
    });

    it('lança ConversationNotFoundError para conversa inexistente', async () => {
      await expect(
        service.importConversation('nao-existe', '2026-11-01', '2026-11-30'),
      ).rejects.toThrow(ConversationNotFoundError);
    });

    it('recusa períodos com mais de 500 mensagens', async () => {
      const big: Conversation = {
        id: 'grande',
        client: { name: 'Grande' },
        messages: Array.from({ length: 501 }, () => msg('2026-11-20T09:00')),
      };
      const bigService = new TicketService(
        new FakeConversationSource([big]),
        repository,
        () => now,
      );

      await expect(
        bigService.importConversation('grande', '2026-11-20', '2026-11-20'),
      ).rejects.toThrow(BusinessTicketError);
    });

    it('aceita exatamente 500 mensagens', async () => {
      const limit: Conversation = {
        id: 'limite',
        client: { name: 'Limite' },
        messages: Array.from({ length: 500 }, () => msg('2026-11-20T09:00')),
      };
      const limitService = new TicketService(
        new FakeConversationSource([limit]),
        repository,
        () => now,
      );

      await expect(
        limitService.importConversation('limite', '2026-11-20', '2026-11-20'),
      ).resolves.toBeDefined();
    });
  });

  describe('saveTickets', () => {
    it('salva os tickets e usa o cliente da conversa, não o que veio do Claude', async () => {
      const [ticket] = await service.saveTickets('Maria_Souza', [
        { ...draft(), client: { name: 'Nome inventado' } } as TicketDraft,
      ]);

      expect(ticket).toMatchObject({
        client: maria.client,
        summary: 'Facial da portaria não libera',
        createdAt: now,
        updatedAt: now,
      });
      expect(ticket?.id).toMatch(/^[0-9a-f]{12}$/);
      expect(await repository.findById(ticket!.id)).toEqual(ticket);
    });

    it('é idempotente: salvar o mesmo atendimento de novo atualiza em vez de duplicar', async () => {
      const [first] = await service.saveTickets('Maria_Souza', [draft({ summary: 'v1' })]);

      now = '2026-12-02T08:00:00.000Z';
      const [second] = await service.saveTickets('Maria_Souza', [draft({ summary: 'v2' })]);

      expect(second?.id).toBe(first?.id);
      expect(second).toMatchObject({
        summary: 'v2',
        createdAt: '2026-12-01T10:00:00.000Z', // mantém a criação original
        updatedAt: '2026-12-02T08:00:00.000Z',
      });
      expect(await repository.list()).toHaveLength(1);
    });

    it('gera ids diferentes para inícios diferentes ou conversas diferentes', async () => {
      const otherService = new TicketService(
        new FakeConversationSource([maria, { ...maria, id: 'Outra' }]),
        repository,
        () => now,
      );

      const [a, b] = await otherService.saveTickets('Maria_Souza', [
        draft(),
        draft({ startedAt: '2026-11-22T14:30', endedAt: '2026-11-22T14:41' }),
      ]);
      const [c] = await otherService.saveTickets('Outra', [draft()]);

      expect(new Set([a?.id, b?.id, c?.id]).size).toBe(3);
    });

    it('lança ConversationNotFoundError para conversa inexistente', async () => {
      await expect(service.saveTickets('nao-existe', [draft()])).rejects.toThrow(
        ConversationNotFoundError,
      );
    });

    it.each([
      ['termina antes de começar', draft({ endedAt: '2026-11-20T08:00' })],
      ['completed sem endedAt', draft({ endedAt: undefined })],
      ['endedAt em ticket que não é completed', draft({ status: 'open' })],
    ])('rejeita rascunho inválido (%s)', async (_, invalid) => {
      await expect(service.saveTickets('Maria_Souza', [invalid])).rejects.toThrow(
        BusinessTicketError,
      );
    });

    it('não salva nada se um dos rascunhos for inválido', async () => {
      const valid = draft();
      const invalid = draft({ startedAt: '2026-11-22T14:30', endedAt: undefined });

      await expect(service.saveTickets('Maria_Souza', [valid, invalid])).rejects.toThrow();
      expect(await repository.list()).toEqual([]);
    });
  });

  describe('listTickets', () => {
    it('repassa os filtros para o repositório', async () => {
      await service.saveTickets('Maria_Souza', [
        draft(),
        draft({ status: 'open', startedAt: '2026-11-22T14:30', endedAt: undefined }),
      ]);

      const open = await service.listTickets({ status: 'open' });

      expect(open.map((t) => t.startedAt)).toEqual(['2026-11-22T14:30']);
    });
  });

  describe('updateTicketStatus', () => {
    const openDraft = draft({ status: 'open', endedAt: undefined });

    it('muda o status e atualiza updatedAt', async () => {
      const [ticket] = await service.saveTickets('Maria_Souza', [openDraft]);

      now = '2026-12-03T12:00:00.000Z';
      const updated = await service.updateTicketStatus(ticket!.id, 'in_progress');

      expect(updated).toMatchObject({
        status: 'in_progress',
        updatedAt: now,
        createdAt: ticket!.createdAt,
      });
      expect(updated.endedAt).toBeUndefined();
      expect(await repository.findById(ticket!.id)).toEqual(updated);
    });

    it('ao concluir, preenche endedAt com "agora" e grava a resolução', async () => {
      const [ticket] = await service.saveTickets('Maria_Souza', [openDraft]);

      now = '2026-12-03T12:00:00.000Z';
      const updated = await service.updateTicketStatus(
        ticket!.id,
        'completed',
        'Equipamento reiniciado',
      );

      expect(updated).toMatchObject({
        status: 'completed',
        endedAt: '2026-12-03T12:00:00.000Z',
        resolution: 'Equipamento reiniciado',
      });
    });

    it('mantém a resolução anterior quando nenhuma nova é enviada', async () => {
      const [ticket] = await service.saveTickets('Maria_Souza', [
        draft({ status: 'in_progress', endedAt: undefined, resolution: 'Técnico agendado' }),
      ]);

      const updated = await service.updateTicketStatus(ticket!.id, 'waiting_customer');

      expect(updated.resolution).toBe('Técnico agendado');
    });

    it('bloqueia transição inválida e não altera o ticket salvo', async () => {
      const [ticket] = await service.saveTickets('Maria_Souza', [draft()]); // completed

      await expect(service.updateTicketStatus(ticket!.id, 'open')).rejects.toThrow(
        BusinessTicketError,
      );
      expect(await repository.findById(ticket!.id)).toEqual(ticket);
    });

    it('lança TicketNotFoundError para id inexistente', async () => {
      await expect(service.updateTicketStatus('nao-existe', 'completed')).rejects.toThrow(
        TicketNotFoundError,
      );
    });
  });
});
