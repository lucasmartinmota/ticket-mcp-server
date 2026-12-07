import type { Message } from '../../domain/message.js';

const DATE = String.raw`(\d{1,2})\/(\d{1,2})\/(\d{2,4})`;

/**
 * Hora da mensagem: "21:02", "21:02:15", "9:02 PM", "9:02:15 pm", "9:02 p. m.".
 * O espaço antes do AM/PM pode ser o U+202F (espaço estreito) que o WhatsApp usa
 * nas versões novas; o `\s` do JavaScript já reconhece esse caractere.
 */
const TIME = String.raw`(\d{1,2}):(\d{2})(?::\d{2})?(?:\s?([AaPp])\.?\s?[Mm]\.?)?`;

/** Android: "20/11/2026 21:02 - resto da linha" */
const ANDROID_HEADER = new RegExp(String.raw`^${DATE},? ${TIME} - (.*)$`);

/** iOS: "[20/11/2026, 21:02:15] resto da linha" */
const IOS_HEADER = new RegExp(String.raw`^\[${DATE},? ${TIME}\] (.*)$`);

const STARTS_WITH_DATE = /^\[?\d{1,2}\/\d{1,2}\/\d{2,4}/;

const INVISIBLE_MARKS = /[‎‏]/g;

/**
 * Avisos do próprio WhatsApp que podem ter ": " no texto e, por isso, parecer
 * "Autor: mensagem". Testamos só o trecho antes do primeiro ": " (o candidato a autor).
 */
const SYSTEM_EVENT_PATTERNS = [
  /\b(mudou|alterou) o (assunto|nome)\b/i,
  /\b(mudou|alterou) a descrição\b/i,
  /\bcriou o grupo\b/i,
  /\bchanged (the )?(subject|group name|group description)\b/i,
  /\bcreated (the )?group\b/i,
];

/** Nome de contato não tem aspas; um aviso como `mudou o assunto para "Suporte: bloco A"` tem. */
const QUOTES = /["“”]/;

const pad = (value: number | string) => String(value).padStart(2, '0');
const fullYear = (year: string) => (year.length === 2 ? `20${year}` : year);

/** Converte a hora de 12h para 24h. 12 AM é meia-noite (00h) e 12 PM é meio-dia (12h). */
function to24Hour(hour: number, period: string | undefined): number {
  if (!period) return hour;
  const isPm = period.toLowerCase() === 'p';
  if (hour === 12) return isPm ? 12 : 0;
  return isPm ? hour + 12 : hour;
}

/** Separa "Autor: texto". Devolve null quando a linha é um aviso do sistema. */
function splitAuthor(body: string): Pick<Message, 'author' | 'content'> | null {
  const separator = body.indexOf(': ');
  if (separator === -1) return null;

  const author = body.slice(0, separator).trim();
  if (author === '' || QUOTES.test(author)) return null;
  if (SYSTEM_EVENT_PATTERNS.some((pattern) => pattern.test(author))) return null;

  return { author, content: body.slice(separator + 2) };
}

export function parseWhatsAppExport(content: string): Message[] {
  const messages: Message[] = [];

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(INVISIBLE_MARKS, '');
    const header = ANDROID_HEADER.exec(line) ?? IOS_HEADER.exec(line);

    if (header) {
      const [, day, month, year, hour, minute, period, body] = header;
      const message = splitAuthor(body!);
      if (message) {
        const hour24 = to24Hour(Number(hour), period);
        messages.push({
          dateTime: `${fullYear(year!)}-${pad(month!)}-${pad(day!)}T${pad(hour24)}:${minute}`,
          ...message,
        });
      }
      continue;
    }

    if (STARTS_WITH_DATE.test(line)) continue;

    const last = messages.at(-1);
    if (last && line.trim() !== '') last.content += `\n${line}`;
  }

  return messages;
}
