# ticket-mcp-server

[![CI](https://github.com/lucasmartinmota/ticket-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/lucasmartinmota/ticket-mcp-server/actions/workflows/ci.yml)

Servidor [MCP (Model Context Protocol)](https://modelcontextprotocol.io) em TypeScript que transforma conversas de suporte do WhatsApp em **tickets** e **relatórios**.

Você exporta a conversa no WhatsApp (`.txt`), coloca numa pasta e pede ao Claude algo como _"resume os atendimentos da Maria em novembro"_. O servidor entrega as mensagens já organizadas; o Claude identifica cada atendimento, escreve o resumo, decide o status e salva os tickets. Depois dá para pedir _"quais chamados ainda estão abertos?"_ ou _"quais problemas mais se repetem?"_.

> O servidor não chama nenhuma IA. Ele faz o que código faz bem (ler arquivos, dividir mensagens, validar regras, guardar dados) e deixa para o modelo o que ele faz bem (entender o texto e resumir).

## Como funciona

```mermaid
sequenceDiagram
    participant U as Usuário
    participant C as Claude
    participant S as ticket-mcp-server
    U->>C: "Gera os tickets da Maria de novembro"
    C->>S: list_conversations
    C->>S: import_conversation(Maria_Souza, 2026-11-01, 2026-11-30)
    S-->>C: mensagens divididas em sessões
    C->>S: save_tickets(Maria_Souza, [...])
    U->>C: "Quais chamados estão abertos?"
    C->>S: list_tickets(status: open)
```

1. **Importar**: o parser lê o export (formatos Android e iOS, hora em 24h ou 12h, data brasileira ou americana) e divide as mensagens em **sessões**: um silêncio maior que 240 minutos (configurável) começa uma sessão nova.
2. **Resumir**: a sessão é só uma dica. O Claude pode juntar sessões que tratam do mesmo problema ou separar uma que tem dois problemas, e salva um ticket por atendimento.
3. **Relatar**: `list_tickets` filtra por período, status e cliente, e serve de base para os relatórios.

## Tools MCP

| Tool                                                            | O que faz                                                                                                                   |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `list_conversations`                                            | Lista as conversas exportadas disponíveis, com o cliente e a data da última mensagem.                                       |
| `import_conversation(conversationId, from, to, maxGapMinutes?)` | Traz as mensagens do período já divididas em sessões (até 500 mensagens por chamada).                                       |
| `save_tickets(conversationId, tickets[])`                       | Salva os tickets. O id é um hash de conversa + início do atendimento, então salvar de novo **atualiza** em vez de duplicar. |
| `list_tickets(from?, to?, status?, clientPhone?)`               | Lista os tickets salvos, do mais recente para o mais antigo.                                                                |
| `update_ticket_status(id, status, resolution?)`                 | Muda o status respeitando as regras de transição.                                                                           |

### Status e transições

```mermaid
stateDiagram-v2
    [*] --> open
    open --> in_progress
    open --> waiting_customer
    open --> completed
    in_progress --> waiting_customer
    waiting_customer --> in_progress
    in_progress --> completed
    waiting_customer --> completed
    completed --> [*]
```

Um ticket `completed` não muda mais. Essa regra fica no domínio (`src/domain/ticket.ts`), não no servidor MCP, então vale para qualquer forma de entrada.

## Arquitetura

O projeto segue a **arquitetura hexagonal** (ports & adapters): as regras de negócio não sabem que existem WhatsApp, MCP ou banco de dados.

```
src/
├── domain/        Regras puras: Ticket (status e transições), Message, Session
├── ports/         Interfaces que a aplicação precisa: ConversationSource, TicketRepository
├── application/   Casos de uso (TicketService) e erros esperados
├── adapters/
│   ├── whatsapp/  Parser do .txt exportado e leitura da pasta (implementa ConversationSource)
│   └── memory/    Repositório em memória (implementa TicketRepository)
├── mcp/           Servidor MCP: registra as tools e valida a entrada com zod
└── local/         Ponto de entrada stdio (monta as peças e sobe o servidor)
```

```mermaid
flowchart LR
    MCP[mcp/server.ts] --> APP[application/TicketService]
    APP --> DOM[domain]
    APP --> P1[[ConversationSource]]
    APP --> P2[[TicketRepository]]
    WA[adapters/whatsapp] -. implementa .-> P1
    MEM[adapters/memory] -. implementa .-> P2
    DDB[adapters/dynamodb<br/>em breve] -. implementa .-> P2
```

Por que isso importa aqui:

- **Trocar o banco sem mexer na regra**: o repositório em memória vai ganhar um irmão em DynamoDB. Só muda a linha que monta o `TicketService`.
- **Trocar o transporte**: hoje o servidor roda por stdio (Claude Desktop). Para rodar na AWS Lambda basta outro ponto de entrada com transporte HTTP; `mcp/` e `application/` continuam iguais.
- **Testar sem infraestrutura**: o `TicketService` é testado com um dublê de `ConversationSource` e o relógio injetado, sem disco, sem WhatsApp e sem MCP.

## Stack

Node.js 22 · TypeScript (ESM, `strict`) · [`@modelcontextprotocol/server`](https://www.npmjs.com/package/@modelcontextprotocol/server) · zod v4 · vitest · ESLint + Prettier · GitHub Actions

## Como rodar

Pré-requisito: Node 22 (há um `.nvmrc`, então `nvm use` resolve).

```bash
npm install

npm test             # testes (vitest)
npm run typecheck    # checagem de tipos
npm run lint         # ESLint
npm run format       # Prettier

# Sobe o servidor por stdio lendo os .txt de uma pasta
CONVERSATIONS_DIR=./examples npm run dev

# Abre o MCP Inspector (interface web para chamar as tools na mão) com os exemplos
npm run inspector
```

A pasta `examples/` tem dois exports fictícios: `Maria_Souza.txt` (formato Android) e `+55 15 99876-5432.txt` (formato iOS, contato salvo só com o número).

### Usando com conversas reais

1. No WhatsApp, abra a conversa e use **Exportar conversa → Sem mídia**.
2. Coloque os `.txt` numa pasta. A pasta `dados/` já está no `.gitignore`, então dá para usar `CONVERSATIONS_DIR=./dados` sem risco de subir conversas para o GitHub.
3. O nome do arquivo vira o id da conversa e o nome do cliente. Se tiver 10 dígitos ou mais, também vira o telefone.

## Configurando no Claude Desktop

Edite o arquivo de configuração do Claude Desktop (no macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`) e adicione:

```json
{
  "mcpServers": {
    "whatsapp-tickets": {
      "command": "npx",
      "args": ["tsx", "/caminho/absoluto/ticket-mcp-server/src/local/stdio.ts"],
      "env": {
        "CONVERSATIONS_DIR": "/caminho/absoluto/para/as/conversas"
      }
    }
  }
}
```

Reinicie o Claude Desktop e as cinco tools aparecem no ícone de ferramentas. Se o `npx` não for encontrado (comum com nvm), use o caminho completo dele, que você descobre com `which npx`.

> Por enquanto os tickets ficam **em memória**: fechar o Claude Desktop apaga o que foi salvo. O adapter DynamoDB (próximos passos) resolve isso.

## Testes

99 testes com vitest, numa pasta `test/` que espelha a `src/`:

- **domínio**: todas as combinações de transição de status e os limites da divisão em sessões (240 min exatos ficam juntos, 241 separam);
- **parser**: formatos Android e iOS, hora em 12h (AM/PM), detecção de data dia/mês ou mês/dia, mensagens de várias linhas, avisos do sistema, marcas invisíveis do iPhone e `\r\n` do Windows;
- **adapters**: leitura de uma pasta real e o repositório em memória (esses testes viram o contrato do futuro adapter DynamoDB);
- **casos de uso**: save idempotente, validações e limite de 500 mensagens.

O CI (GitHub Actions) roda lint, typecheck e testes em todo push e pull request.

### Limites conhecidos do parser

- A ordem da data (dia/mês ou mês/dia, como nos celulares em inglês dos EUA) é detectada olhando o arquivo inteiro: um campo maior que 12 só pode ser o dia; se nenhum passar de 12, vale a ordem que deixa as datas em ordem cronológica. Se ainda assim for ambíguo (por exemplo, um export com mensagens só de 1º a 12 de um único mês), o parser assume **dia/mês**.
- Avisos do sistema são reconhecidos quando não têm `Autor: ` ou quando batem com os padrões conhecidos (mudança de assunto, nome ou descrição, criação de grupo, texto entre aspas). Um aviso novo do WhatsApp com `: ` no texto pode passar como mensagem.

## Próximos passos

- [ ] **Repositório persistente**: adapter `TicketRepository` com **Amazon DynamoDB**, passando nos mesmos testes do repositório em memória.
- [ ] **Deploy na AWS com IaC (CDK)**: AWS Lambda com o transporte HTTP do MCP, DynamoDB, IAM com menor privilégio e alerta de orçamento, tudo no free tier.
- [ ] **Exports no S3**: ler as conversas de um bucket em vez de uma pasta local (outro adapter de `ConversationSource`).
- [ ] **Processamento assíncrono (opcional)**: SQS para importar em segundo plano e SNS para alertas, por exemplo chamado aberto há muito tempo.
