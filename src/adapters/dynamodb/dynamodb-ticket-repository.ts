import {
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import type { TicketFilter, TicketRepository } from '../../ports/ticket-repository.js';
import type { Ticket } from '../../domain/ticket.js';

type TicketItem = Ticket & { clientPhone?: string };

const LAST_CHAR = String.fromCharCode(0xffff);

type IndexName = 'byClientPhone' | 'byStatus';

interface Expressions {
  KeyConditionExpression?: string;
  FilterExpression?: string;
  ExpressionAttributeNames?: Record<string, string>;
  ExpressionAttributeValues?: Record<string, unknown>;
}

export class DynamoDBTicketRepository implements TicketRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  private toItem(ticket: Ticket): TicketItem {
    return { ...ticket, clientPhone: ticket.client.phone };
  }

  private fromItem(item: TicketItem): Ticket {
    const { clientPhone, ...ticket } = item;
    return ticket;
  }

  /** Telefone estreita mais que status, então tem prioridade. Sem nenhum dos dois, é Scan. */
  private chooseIndex(filter: TicketFilter): IndexName | undefined {
    if (filter.clientPhone) return 'byClientPhone';
    if (filter.status) return 'byStatus';
    return undefined;
  }

  private buildExpressions(filter: TicketFilter, index: IndexName | undefined): Expressions {
    const keyConditions: string[] = [];
    const filterConditions: string[] = [];
    const names: Record<string, string> = {};
    const values: Record<string, unknown> = {};

    if (index === 'byClientPhone') {
      keyConditions.push('clientPhone = :clientPhone');
      values[':clientPhone'] = filter.clientPhone;
    }
    if (filter.status) {
      names['#status'] = 'status';
      values[':status'] = filter.status;
      (index === 'byStatus' ? keyConditions : filterConditions).push('#status = :status');
    }

    const dateConditions = index ? keyConditions : filterConditions;
    if (filter.from) values[':from'] = filter.from;
    if (filter.to) values[':to'] = `${filter.to}${LAST_CHAR}`;
    if (filter.from && filter.to) dateConditions.push('startedAt BETWEEN :from AND :to');
    else if (filter.from) dateConditions.push('startedAt >= :from');
    else if (filter.to) dateConditions.push('startedAt <= :to');

    const hasValues = Object.keys(values).length > 0;
    return {
      KeyConditionExpression: keyConditions.length ? keyConditions.join(' AND ') : undefined,
      FilterExpression: filterConditions.length ? filterConditions.join(' AND ') : undefined,
      ExpressionAttributeNames: Object.keys(names).length ? names : undefined,
      ExpressionAttributeValues: hasValues ? values : undefined,
    };
  }

  async save(ticket: Ticket): Promise<void> {
    await this.client.send(
      new PutCommand({
        TableName: this.tableName,
        Item: this.toItem(ticket),
      }),
    );
  }

  async saveMany(tickets: Ticket[]): Promise<void> {
    await Promise.all(tickets.map((ticket) => this.save(ticket)));
  }

  async findById(id: string): Promise<Ticket | null> {
    const res = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { id },
      }),
    );

    if (!res.Item) return null;

    return this.fromItem(res.Item as TicketItem);
  }

  async list(filter: TicketFilter = {}): Promise<Ticket[]> {
    const index = this.chooseIndex(filter);
    const expressions = this.buildExpressions(filter, index);
    const items: TicketItem[] = [];
    let startKey: Record<string, unknown> | undefined;

    do {
      const command = index
        ? new QueryCommand({
            TableName: this.tableName,
            IndexName: index,
            ScanIndexForward: false,
            ExclusiveStartKey: startKey,
            ...expressions,
          })
        : new ScanCommand({
            TableName: this.tableName,
            ExclusiveStartKey: startKey,
            ...expressions,
          });
      const res = await this.client.send(command);
      items.push(...((res.Items ?? []) as TicketItem[]));
      startKey = res.LastEvaluatedKey;
    } while (startKey);

    return items
      .map((item) => this.fromItem(item))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }
}
