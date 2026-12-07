import { describe, expect, it } from 'vitest';
import type { Message } from '../../src/domain/message.js';
import { DEFAULT_MAX_GAP_MINUTES, splitIntoSessions } from '../../src/domain/session.js';

const msg = (dateTime: string, content = 'oi'): Message => ({
  dateTime,
  author: 'Maria',
  content,
});

describe('splitIntoSessions', () => {
  it('retorna lista vazia quando não há mensagens', () => {
    expect(splitIntoSessions([])).toEqual([]);
  });

  it('usa 240 minutos (4h) como silêncio padrão', () => {
    expect(DEFAULT_MAX_GAP_MINUTES).toBe(240);
  });

  it('cria uma sessão só com uma mensagem, começando e terminando nela', () => {
    const sessions = splitIntoSessions([msg('2026-11-20T09:00')]);

    expect(sessions).toEqual([
      {
        startedAt: '2026-11-20T09:00',
        endedAt: '2026-11-20T09:00',
        messages: [msg('2026-11-20T09:00')],
      },
    ]);
  });

  it('mantém na mesma sessão mensagens com silêncio de exatamente 240 min', () => {
    const sessions = splitIntoSessions([msg('2026-11-20T09:00'), msg('2026-11-20T13:00')]);

    expect(sessions).toHaveLength(1);
  });

  it('abre uma nova sessão quando o silêncio passa de 240 min', () => {
    const sessions = splitIntoSessions([
      msg('2026-11-20T09:00', 'a'),
      msg('2026-11-20T09:30', 'b'),
      msg('2026-11-20T13:31', 'c'),
    ]);

    expect(sessions).toHaveLength(2);
    expect(sessions[0]).toMatchObject({
      startedAt: '2026-11-20T09:00',
      endedAt: '2026-11-20T09:30',
    });
    expect(sessions[0]?.messages.map((m) => m.content)).toEqual(['a', 'b']);
    expect(sessions[1]).toMatchObject({
      startedAt: '2026-11-20T13:31',
      endedAt: '2026-11-20T13:31',
    });
  });

  it('mede o silêncio entre mensagens seguidas, não desde o início da sessão', () => {
    // 6 horas de conversa, mas nunca mais de 1h sem mensagem: continua uma sessão só
    const messages = ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00'].map((h) =>
      msg(`2026-11-20T${h}`),
    );

    expect(splitIntoSessions(messages)).toHaveLength(1);
  });

  it('respeita um maxGapMinutes customizado', () => {
    const messages = [msg('2026-11-20T09:00'), msg('2026-11-20T09:31'), msg('2026-11-20T09:40')];

    expect(splitIntoSessions(messages, 30)).toHaveLength(2);
    expect(splitIntoSessions(messages, 31)).toHaveLength(1);
  });

  it('separa conversas em dias diferentes', () => {
    const sessions = splitIntoSessions([msg('2026-11-20T09:00'), msg('2026-11-22T14:30')]);

    expect(sessions.map((s) => s.startedAt)).toEqual(['2026-11-20T09:00', '2026-11-22T14:30']);
  });
});
