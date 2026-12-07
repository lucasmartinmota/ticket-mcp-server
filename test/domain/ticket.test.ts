import { describe, expect, it } from 'vitest';
import {
  BusinessTicketError,
  validateStatusTransition,
  type Status,
} from '../../src/domain/ticket.js';

describe('validateStatusTransition', () => {
  const allowed: [Status, Status][] = [
    ['open', 'in_progress'],
    ['open', 'waiting_customer'],
    ['open', 'completed'],
    ['waiting_customer', 'in_progress'],
    ['waiting_customer', 'completed'],
    ['in_progress', 'waiting_customer'],
    ['in_progress', 'completed'],
  ];

  it.each(allowed)('permite %s -> %s', (from, to) => {
    expect(() => validateStatusTransition(from, to)).not.toThrow();
  });

  const forbidden: [Status, Status][] = [
    ['open', 'open'],
    ['waiting_customer', 'open'],
    ['waiting_customer', 'waiting_customer'],
    ['in_progress', 'open'],
    ['in_progress', 'in_progress'],
    ['completed', 'open'],
    ['completed', 'waiting_customer'],
    ['completed', 'in_progress'],
    ['completed', 'completed'],
  ];

  it.each(forbidden)('bloqueia %s -> %s com BusinessTicketError', (from, to) => {
    expect(() => validateStatusTransition(from, to)).toThrow(BusinessTicketError);
  });

  it('explica a transição inválida na mensagem de erro', () => {
    expect(() => validateStatusTransition('completed', 'open')).toThrow(
      'Invalid status transition from completed to open',
    );
  });
});
