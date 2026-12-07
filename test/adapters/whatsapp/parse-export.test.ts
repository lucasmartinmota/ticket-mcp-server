import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  detectDateOrder,
  parseWhatsAppExport,
} from '../../../src/adapters/whatsapp/parse-export.js';
import { EXAMPLES_DIR } from '../../helpers/paths.js';

describe('parseWhatsAppExport', () => {
  describe('formato Android ("dd/mm/aaaa hh:mm - Autor: texto")', () => {
    it('lê o export de exemplo da Maria Souza', async () => {
      const content = await readFile(join(EXAMPLES_DIR, 'Maria_Souza.txt'), 'utf8');

      const messages = parseWhatsAppExport(content);

      expect(messages).toEqual([
        {
          dateTime: '2026-11-20T09:02',
          author: 'Maria Souza',
          content: 'Bom dia! A facial da portaria não está liberando ninguém',
        },
        {
          dateTime: '2026-11-20T09:05',
          author: 'Lucas',
          content: 'Bom dia, Maria! Vou verificar agora',
        },
        {
          dateTime: '2026-11-20T09:12',
          author: 'Lucas',
          content: 'Reiniciei o equipamento. Pode testar?',
        },
        { dateTime: '2026-11-20T09:15', author: 'Maria Souza', content: 'Funcionou!\nObrigada' },
        {
          dateTime: '2026-11-22T14:30',
          author: 'Maria Souza',
          content: 'Oi Lucas, preciso cadastrar 3 moradores novos',
        },
        {
          dateTime: '2026-11-22T14:41',
          author: 'Lucas',
          content: 'Claro! Me manda nome, bloco e apartamento de cada um, por favor',
        },
      ]);
    });

    it('ignora mensagens de sistema (linha com data, mas sem "Autor:")', () => {
      const content =
        '20/11/2026 09:02 - As mensagens e as ligações são protegidas com a criptografia de ponta a ponta.\n' +
        '20/11/2026 09:03 - Maria: oi';

      expect(parseWhatsAppExport(content)).toEqual([
        { dateTime: '2026-11-20T09:03', author: 'Maria', content: 'oi' },
      ]);
    });

    it('aceita vírgula depois da data, dia/mês com 1 dígito e ano com 2 dígitos', () => {
      const messages = parseWhatsAppExport('5/3/26, 8:07 - Maria: oi');

      expect(messages).toEqual([{ dateTime: '2026-03-05T08:07', author: 'Maria', content: 'oi' }]);
    });
  });

  describe('formato iOS ("[dd/mm/aaaa, hh:mm:ss] Autor: texto")', () => {
    it('lê o export de exemplo com número de telefone como autor', async () => {
      const content = await readFile(join(EXAMPLES_DIR, '+55 15 99876-5432.txt'), 'utf8');

      const messages = parseWhatsAppExport(content);

      expect(messages).toHaveLength(4);
      expect(messages[0]).toEqual({
        dateTime: '2026-11-21T16:40',
        author: '+55 15 99876-5432',
        content: 'Boa tarde, o app não abre o portão da garagem',
      });
      expect(messages.map((m) => m.author)).toEqual([
        '+55 15 99876-5432',
        'Lucas',
        '+55 15 99876-5432',
        'Lucas',
      ]);
    });

    it('descarta os segundos e aceita hora sem segundos', () => {
      const content =
        '[21/11/2026, 16:40:59] Maria: com segundos\n[21/11/2026 16:41] Maria: sem segundos';

      expect(parseWhatsAppExport(content).map((m) => m.dateTime)).toEqual([
        '2026-11-21T16:40',
        '2026-11-21T16:41',
      ]);
    });

    it('remove as marcas invisíveis (U+200E / U+200F) que o iPhone coloca nas linhas', () => {
      const content = '‎[21/11/2026, 16:40:12] Maria: ‎imagem ocultada';

      expect(parseWhatsAppExport(content)).toEqual([
        { dateTime: '2026-11-21T16:40', author: 'Maria', content: 'imagem ocultada' },
      ]);
    });
  });

  describe('mensagens com várias linhas', () => {
    it('junta as linhas de continuação na mensagem anterior', () => {
      const content = '20/11/2026 09:15 - Maria: linha 1\nlinha 2\nlinha 3';

      expect(parseWhatsAppExport(content)[0]?.content).toBe('linha 1\nlinha 2\nlinha 3');
    });

    it('ignora linhas em branco', () => {
      const content = '20/11/2026 09:15 - Maria: linha 1\n\n   \nlinha 2\n';

      expect(parseWhatsAppExport(content)[0]?.content).toBe('linha 1\nlinha 2');
    });

    it('aceita quebras de linha do Windows (\\r\\n)', () => {
      const content = '20/11/2026 09:15 - Maria: oi\r\ntudo bem?\r\n20/11/2026 09:16 - Lucas: tudo';

      expect(parseWhatsAppExport(content)).toEqual([
        { dateTime: '2026-11-20T09:15', author: 'Maria', content: 'oi\ntudo bem?' },
        { dateTime: '2026-11-20T09:16', author: 'Lucas', content: 'tudo' },
      ]);
    });

    it('descarta texto solto antes da primeira mensagem', () => {
      expect(parseWhatsAppExport('texto sem dono\n20/11/2026 09:15 - Maria: oi')).toEqual([
        { dateTime: '2026-11-20T09:15', author: 'Maria', content: 'oi' },
      ]);
    });
  });

  describe('mensagens de sistema com ": " no texto', () => {
    it.each([
      ['assunto do grupo (pt)', '20/11/2026 09:02 - Fulano mudou o assunto para: Suporte'],
      [
        'nome entre aspas (pt)',
        '20/11/2026 09:02 - Fulano mudou o assunto de "A" para "Suporte: bloco A"',
      ],
      ['descrição do grupo (pt)', '20/11/2026 09:02 - Fulano alterou a descrição do grupo: nova'],
      ['criação do grupo (pt)', '20/11/2026 09:02 - Você criou o grupo "Portaria: bloco B"'],
      ['assunto do grupo (en)', '20/11/2026 09:02 - Fulano changed the subject to: Support'],
      ['iOS', '[20/11/2026, 09:02:10] Fulano mudou o assunto para: Suporte'],
    ])('ignora aviso de %s', (_, systemLine) => {
      const content = `${systemLine}\n20/11/2026 09:03 - Maria: oi`;

      expect(parseWhatsAppExport(content)).toEqual([
        { dateTime: '2026-11-20T09:03', author: 'Maria', content: 'oi' },
      ]);
    });

    it('continua aceitando autores que contêm palavras comuns', () => {
      const [message] = parseWhatsAppExport('20/11/2026 09:02 - Suporte Bloco A: assunto: portão');

      expect(message).toMatchObject({ author: 'Suporte Bloco A', content: 'assunto: portão' });
    });
  });

  describe('hora em 12h (AM/PM)', () => {
    it.each([
      ['Android PM', '20/11/2026 9:02 PM - Maria: oi', '2026-11-20T21:02'],
      ['Android AM', '20/11/2026 9:02 AM - Maria: oi', '2026-11-20T09:02'],
      ['minúsculas', '20/11/2026 9:02 pm - Maria: oi', '2026-11-20T21:02'],
      ['com pontos', '20/11/2026 9:02 p. m. - Maria: oi', '2026-11-20T21:02'],
      ['espaço estreito U+202F', '20/11/2026 9:02 PM - Maria: oi', '2026-11-20T21:02'],
      ['iOS com segundos', '[20/11/2026, 9:02:15 PM] Maria: oi', '2026-11-20T21:02'],
      ['meia-noite (12 AM)', '20/11/2026 12:05 AM - Maria: oi', '2026-11-20T00:05'],
      ['meio-dia (12 PM)', '20/11/2026 12:05 PM - Maria: oi', '2026-11-20T12:05'],
    ])('%s', (_, line, dateTime) => {
      expect(parseWhatsAppExport(line)).toEqual([{ dateTime, author: 'Maria', content: 'oi' }]);
    });

    it('junta linhas de continuação também em exports de 12h', () => {
      const content =
        '20/11/2026 9:02 PM - Maria: linha 1\nlinha 2\n20/11/2026 9:03 PM - Lucas: ok';

      expect(parseWhatsAppExport(content)).toEqual([
        { dateTime: '2026-11-20T21:02', author: 'Maria', content: 'linha 1\nlinha 2' },
        { dateTime: '2026-11-20T21:03', author: 'Lucas', content: 'ok' },
      ]);
    });
  });

  describe('ordem da data: dia/mês (Brasil) ou mês/dia (EUA)', () => {
    it('lê como mês/dia quando o segundo campo passa de 12 (export americano)', () => {
      const content = '11/20/26, 9:02 PM - Maria: oi\n11/21/26, 8:15 AM - Lucas: bom dia';

      expect(parseWhatsAppExport(content).map((m) => m.dateTime)).toEqual([
        '2026-11-20T21:02',
        '2026-11-21T08:15',
      ]);
    });

    it('usa a data de uma linha para decidir a ordem das outras', () => {
      // "03/05" sozinho é ambíguo; o "03/25" da segunda linha mostra que é mês/dia.
      const content = '03/05/2026 10:00 - Maria: oi\n03/25/2026 10:00 - Maria: voltei';

      expect(parseWhatsAppExport(content).map((m) => m.dateTime)).toEqual([
        '2026-03-05T10:00',
        '2026-03-25T10:00',
      ]);
    });

    it('também usa a data dos avisos do sistema para decidir', () => {
      const content =
        '[12/13/2026, 9:00:00 AM] Fulano mudou o assunto para: Suporte\n' +
        '[01/02/2027, 9:00:00 AM] Maria: oi';

      expect(parseWhatsAppExport(content)[0]?.dateTime).toBe('2027-01-02T09:00');
    });

    it('mantém dia/mês quando o primeiro campo passa de 12', () => {
      const content = '20/11/2026 09:02 - Maria: oi\n05/12/2026 10:00 - Maria: voltei';

      expect(parseWhatsAppExport(content).map((m) => m.dateTime)).toEqual([
        '2026-11-20T09:02',
        '2026-12-05T10:00',
      ]);
    });

    it('sem campo maior que 12, usa a ordem que deixa as datas em ordem cronológica', () => {
      // mês/dia: 2 de jan. → 3 de jan. → 1º de fev. (em ordem)
      // dia/mês: 1º de fev. → 1º de mar. → 2 de jan. (fora de ordem, o export nunca sai assim)
      const content =
        '01/02/2026 10:00 - Maria: a\n01/03/2026 10:00 - Maria: b\n02/01/2026 10:00 - Maria: c';

      expect(parseWhatsAppExport(content).map((m) => m.dateTime.slice(0, 10))).toEqual([
        '2026-01-02',
        '2026-01-03',
        '2026-02-01',
      ]);
    });

    it('em caso realmente ambíguo, assume dia/mês', () => {
      expect(parseWhatsAppExport('05/03/2026 10:00 - Maria: oi')[0]?.dateTime).toBe(
        '2026-03-05T10:00',
      );
    });

    it('detectDateOrder: regras na ordem de prioridade', () => {
      const d = (first: number, second: number, year = '2026') => ({ first, second, year });

      expect(detectDateOrder([])).toBe('dmy');
      expect(detectDateOrder([d(20, 11)])).toBe('dmy');
      expect(detectDateOrder([d(11, 20)])).toBe('mdy');
      expect(detectDateOrder([d(1, 2), d(1, 3), d(2, 1)])).toBe('mdy');
      expect(detectDateOrder([d(5, 3), d(6, 3)])).toBe('dmy');
    });
  });

  it('mantém ":" dentro do texto da mensagem', () => {
    const [message] = parseWhatsAppExport('20/11/2026 09:15 - Lucas: horário: 10:30');

    expect(message).toMatchObject({ author: 'Lucas', content: 'horário: 10:30' });
  });

  it('retorna lista vazia para arquivo vazio', () => {
    expect(parseWhatsAppExport('')).toEqual([]);
  });
});
