import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryTicketRepository } from '../../../src/adapters/memory/in-memory-ticket-repository.js';
import { makeTicket } from '../../helpers/factories.js';

describe('InMemoryTicketRepository', () => {
  let repository: InMemoryTicketRepository;

  beforeEach(() => {
    repository = new InMemoryTicketRepository();
  });

  it('salva e busca pelo id', async () => {
    const ticket = makeTicket({ id: 'abc' });

    await repository.save(ticket);

    expect(await repository.findById('abc')).toEqual(ticket);
  });

  it('retorna null quando o id não existe', async () => {
    expect(await repository.findById('nao-existe')).toBeNull();
  });

  it('salvar com o mesmo id substitui em vez de duplicar', async () => {
    await repository.save(makeTicket({ id: 'abc', summary: 'antes' }));
    await repository.save(makeTicket({ id: 'abc', summary: 'depois' }));

    const all = await repository.list();
    expect(all).toHaveLength(1);
    expect(all[0]?.summary).toBe('depois');
  });

  it('guarda cópias: mudar o objeto fora não altera o que está salvo', async () => {
    const ticket = makeTicket({ id: 'abc' });
    await repository.save(ticket);

    ticket.summary = 'alterado depois de salvar';
    const found = await repository.findById('abc');
    found!.status = 'completed';

    expect(await repository.findById('abc')).toMatchObject({
      summary: 'Facial da portaria não libera',
      status: 'open',
    });
  });

  describe('list', () => {
    beforeEach(async () => {
      await repository.saveMany([
        makeTicket({ id: 'a', startedAt: '2026-11-20T09:00', status: 'completed' }),
        makeTicket({
          id: 'b',
          startedAt: '2026-11-21T16:40',
          client: { name: '+55 15 99876-5432', phone: '5515998765432' },
        }),
        makeTicket({ id: 'c', startedAt: '2026-11-22T14:30', client: { name: 'Sem telefone' } }),
      ]);
    });

    it('sem filtro, traz todos do mais recente para o mais antigo', async () => {
      const ids = (await repository.list()).map((t) => t.id);

      expect(ids).toEqual(['c', 'b', 'a']);
    });

    it('filtra por período comparando só o dia (from e to inclusivos)', async () => {
      const ids = (await repository.list({ from: '2026-11-21', to: '2026-11-21' })).map(
        (t) => t.id,
      );

      expect(ids).toEqual(['b']);
    });

    it('filtra por status', async () => {
      const ids = (await repository.list({ status: 'completed' })).map((t) => t.id);

      expect(ids).toEqual(['a']);
    });

    it('filtra por telefone do cliente', async () => {
      const ids = (await repository.list({ clientPhone: '5515998765432' })).map((t) => t.id);

      expect(ids).toEqual(['b', 'a']);
    });

    it('combina filtros', async () => {
      const result = await repository.list({ clientPhone: '5515998765432', status: 'open' });

      expect(result.map((t) => t.id)).toEqual(['b']);
    });
  });
});
