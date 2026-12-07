import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseWhatsAppExport } from '../../../src/adapters/whatsapp/parse-export.js';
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

  it('mantém ":" dentro do texto da mensagem', () => {
    const [message] = parseWhatsAppExport('20/11/2026 09:15 - Lucas: horário: 10:30');

    expect(message).toMatchObject({ author: 'Lucas', content: 'horário: 10:30' });
  });

  it('retorna lista vazia para arquivo vazio', () => {
    expect(parseWhatsAppExport('')).toEqual([]);
  });
});
