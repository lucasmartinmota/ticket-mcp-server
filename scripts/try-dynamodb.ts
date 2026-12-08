import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { DynamoDBTicketRepository } from '../src/adapters/dynamodb/dynamodb-ticket-repository.js';

const raw = new DynamoDBClient({
  endpoint: 'http://localhost:8000',
  region: 'us-east-1',
  credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
});
const client = DynamoDBDocumentClient.from(raw);
const repo = new DynamoDBTicketRepository(client, 'tickets');

await repo.save({
  id: '1',
  client: { name: 'John Doe' },
  summary: 'Test ticket',
  status: 'open',
  startedAt: new Date().toISOString(),
  messageCount: 0,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});
console.log('salvou');

console.log(await repo.findById('1'));

console.log(await repo.findById('2'));

console.log(await repo.findById('nao-existe'));

console.log('list({})', await repo.list({}));
console.log("list({ status: 'open' })", await repo.list({ status: 'open' }));
console.log('list(dezembro 1 a 8)', await repo.list({ from: '2026-12-01', to: '2026-12-08' }));

// Três tickets do mesmo telefone, com status e dias diferentes, pra testar o Query nos índices.
const phone = '+5515998765432';
const base = {
  summary: 'Teste de índice',
  messageCount: 1,
  createdAt: '2026-12-08T00:00:00.000Z',
  updatedAt: '2026-12-08T00:00:00.000Z',
};
await repo.saveMany([
  {
    ...base,
    id: 'p1',
    client: { name: 'Maria', phone },
    status: 'open',
    startedAt: '2026-12-02T09:00:00.000Z',
  },
  {
    ...base,
    id: 'p2',
    client: { name: 'Maria', phone },
    status: 'in_progress',
    startedAt: '2026-12-05T09:00:00.000Z',
  },
  {
    ...base,
    id: 'p3',
    client: { name: 'Maria', phone },
    status: 'completed',
    startedAt: '2026-12-07T23:30:00.000Z',
    endedAt: '2026-12-08T01:00:00.000Z',
  },
]);

const ids = (tickets: { id: string }[]) => tickets.map((t) => t.id);
console.log('telefone (esperado p3, p2, p1):', ids(await repo.list({ clientPhone: phone })));
console.log(
  'telefone + open (esperado p1):',
  ids(await repo.list({ clientPhone: phone, status: 'open' })),
);
console.log(
  'completed até dia 07 (esperado p3):',
  ids(await repo.list({ status: 'completed', to: '2026-12-07' })),
);
console.log(
  'telefone de 03 a 06 (esperado p2):',
  ids(await repo.list({ clientPhone: phone, from: '2026-12-03', to: '2026-12-06' })),
);
