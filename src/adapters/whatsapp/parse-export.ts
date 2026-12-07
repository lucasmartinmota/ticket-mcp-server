import type { Message } from '../../domain/message.js';

const DATE = String.raw`(\d{1,2})\/(\d{1,2})\/(\d{2,4})`;

const TIME = String.raw`(\d{1,2}):(\d{2})(?::\d{2})?(?:\s?([AaPp])\.?\s?[Mm]\.?)?`;

const ANDROID_HEADER = new RegExp(String.raw`^${DATE},? ${TIME} - (.*)$`);

const IOS_HEADER = new RegExp(String.raw`^\[${DATE},? ${TIME}\] (.*)$`);

const STARTS_WITH_DATE = /^\[?\d{1,2}\/\d{1,2}\/\d{2,4}/;

const INVISIBLE_MARKS = /[‎‏]/g;

const SYSTEM_EVENT_PATTERNS = [
  /\b(mudou|alterou) o (assunto|nome)\b/i,
  /\b(mudou|alterou) a descrição\b/i,
  /\bcriou o grupo\b/i,
  /\bchanged (the )?(subject|group name|group description)\b/i,
  /\bcreated (the )?group\b/i,
];

const QUOTES = /["“”]/;

const pad = (value: number | string) => String(value).padStart(2, '0');
const fullYear = (year: string) => (year.length === 2 ? `20${year}` : year);

function to24Hour(hour: number, period: string | undefined): number {
  if (!period) return hour;
  const isPm = period.toLowerCase() === 'p';
  if (hour === 12) return isPm ? 12 : 0;
  return isPm ? hour + 12 : hour;
}

function splitAuthor(body: string): Pick<Message, 'author' | 'content'> | null {
  const separator = body.indexOf(': ');
  if (separator === -1) return null;

  const author = body.slice(0, separator).trim();
  if (author === '' || QUOTES.test(author)) return null;
  if (SYSTEM_EVENT_PATTERNS.some((pattern) => pattern.test(author))) return null;

  return { author, content: body.slice(separator + 2) };
}
interface DatedLine {
  first: number;
  second: number;
  year: string;
  time: string;
  message: Pick<Message, 'author' | 'content'> | null;
}

export type DateOrder = 'dmy' | 'mdy';

export function detectDateOrder(dates: Pick<DatedLine, 'first' | 'second' | 'year'>[]): DateOrder {
  if (dates.some((d) => d.first > 12)) return 'dmy';
  if (dates.some((d) => d.second > 12)) return 'mdy';

  const dmyInOrder = isChronological(dates.map((d) => toDate(d, 'dmy')));
  const mdyInOrder = isChronological(dates.map((d) => toDate(d, 'mdy')));
  if (mdyInOrder && !dmyInOrder) return 'mdy';
  return 'dmy';
}

function toDate(d: Pick<DatedLine, 'first' | 'second' | 'year'>, order: DateOrder): string {
  const [day, month] = order === 'dmy' ? [d.first, d.second] : [d.second, d.first];
  return `${fullYear(d.year)}-${pad(month)}-${pad(day)}`;
}

function isChronological(dates: string[]): boolean {
  return dates.every((date, i) => i === 0 || date >= dates[i - 1]!);
}

export function parseWhatsAppExport(content: string): Message[] {
  const lines: DatedLine[] = [];
  let lastMessage: DatedLine['message'] = null;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(INVISIBLE_MARKS, '');
    const header = ANDROID_HEADER.exec(line) ?? IOS_HEADER.exec(line);

    if (header) {
      const [, first, second, year, hour, minute, period, body] = header;
      const message = splitAuthor(body!);
      lines.push({
        first: Number(first),
        second: Number(second),
        year: year!,
        time: `${pad(to24Hour(Number(hour), period))}:${minute}`,
        message,
      });
      if (message) lastMessage = message;
      continue;
    }

    if (STARTS_WITH_DATE.test(line)) continue;

    if (lastMessage && line.trim() !== '') lastMessage.content += `\n${line}`;
  }

  const order = detectDateOrder(lines);

  return lines.flatMap(({ message, time, ...date }) =>
    message ? [{ dateTime: `${toDate(date, order)}T${time}`, ...message }] : [],
  );
}
