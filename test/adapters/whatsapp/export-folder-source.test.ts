import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ExportFolderSource } from '../../../src/adapters/whatsapp/export-folder-source.js';
import { EXAMPLES_DIR } from '../../helpers/paths.js';

describe('ExportFolderSource', () => {
  describe('com a pasta examples/', () => {
    const source = new ExportFolderSource(EXAMPLES_DIR);

    it('lista uma conversa por arquivo .txt, usando o nome do arquivo como id', async () => {
      const conversations = await source.list();

      expect(conversations.map((c) => c.id).sort()).toEqual(['+55 15 99876-5432', 'Maria_Souza']);
    });

    it('já entrega as mensagens parseadas', async () => {
      const maria = await source.findById('Maria_Souza');

      expect(maria?.messages).toHaveLength(6);
    });

    it('reconhece o telefone quando o nome do arquivo é um número', async () => {
      const conversation = await source.findById('+55 15 99876-5432');

      expect(conversation?.client).toEqual({ name: '+55 15 99876-5432', phone: '5515998765432' });
    });

    it('usa só o nome quando o arquivo não é um telefone', async () => {
      const conversation = await source.findById('Maria_Souza');

      expect(conversation?.client).toEqual({ name: 'Maria_Souza' });
    });

    it('retorna null para um id que não existe', async () => {
      expect(await source.findById('nao-existe')).toBeNull();
    });
  });

  describe('com uma pasta temporária', () => {
    let folder: string;

    beforeEach(async () => {
      folder = await mkdtemp(join(tmpdir(), 'ticket-mcp-'));
    });

    afterEach(async () => {
      await rm(folder, { recursive: true, force: true });
    });

    it('ignora arquivos que não são .txt', async () => {
      await writeFile(join(folder, 'foto.jpg'), 'binário');
      await writeFile(join(folder, 'Joao.txt'), '20/11/2026 09:00 - Joao: oi');

      const conversations = await new ExportFolderSource(folder).list();

      expect(conversations.map((c) => c.id)).toEqual(['Joao']);
    });

    it('tira o prefixo "Conversa do WhatsApp com " do Android do nome do cliente', async () => {
      await writeFile(
        join(folder, 'Conversa do WhatsApp com +55 11 91234-5678.txt'),
        '20/11/2026 09:00 - +55 11 91234-5678: oi',
      );

      const [conversation] = await new ExportFolderSource(folder).list();

      expect(conversation?.id).toBe('Conversa do WhatsApp com +55 11 91234-5678');
      expect(conversation?.client).toEqual({ name: '+55 11 91234-5678', phone: '5511912345678' });
    });

    it('não trata como telefone um nome com menos de 10 dígitos', async () => {
      await writeFile(join(folder, 'Portaria 123.txt'), '');

      const [conversation] = await new ExportFolderSource(folder).list();

      expect(conversation?.client).toEqual({ name: 'Portaria 123' });
    });

    it('retorna lista vazia para uma pasta sem exports', async () => {
      expect(await new ExportFolderSource(folder).list()).toEqual([]);
    });
  });
});
