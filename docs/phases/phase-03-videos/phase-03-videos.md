---
kind: phase
name: phase-03-videos
test_specs_aware: true
sources_mtime:
  docs/phases/phase-03-videos/context.md: "2026-12-27T19:18:01-03:00"
  docs/phases/phase-03-videos/library-refs.md: "2026-12-27T19:17:26-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-27T19:16:54-03:00"
  docs/decisions/technical-decisions-openapi-docs-nestjs.md: "2026-11-02T11:34:36-03:00"
---

# Phase 03 — Upload e Processamento de Vídeos

## Objective

Entregar no backend o ciclo completo do vídeo: upload de até 10GB direto ao storage com pré-cadastro como rascunho, processamento em segundo plano (duração, metadados e thumbnail), URL única por vídeo, reprodução via streaming e download.

**Premissas de código:** SOLID e Clean Code valem para todos os SIs desta fase, somados às regras que o projeto já tem (`CLAUDE.md`, `nestjs-project/CLAUDE.md` e `.claude/rules/`), que continuam valendo por inteiro.

- **Uma responsabilidade por classe:** iniciar o upload, concluir o upload, controlar acesso, entregar o vídeo e processar são classes separadas.
- **O domínio depende de contratos:** storage, fila e FFmpeg ficam atrás de classes abstratas injetadas pelo NestJS. Só as implementações conhecem o SDK da AWS e o FFmpeg.
- **Contratos pequenos:** quem envia partes não enxerga a leitura de objetos, e vice-versa.
- **Regra em um só lugar:** toda mudança de status passa por `VideosRepository.transition`, e toda verificação de acesso passa por `VideoAccessService`.
- **Código legível:** nomes que dizem a intenção, métodos curtos, constantes nomeadas no lugar de números soltos e nenhum trecho duplicado.

---

## Step Implementations

### SI-03.1 — Subir Storage e Fila no Compose

**Description:** Adiciona o object storage e a fila ao ambiente Docker e instala o FFmpeg na imagem, para que o restante da fase rode e seja testado com serviços reais.

**Technical actions:**

1. Adicionar ao `compose.yaml` o serviço `storage`, com `cgr.dev/chainguard/minio` fixada por digest (per `phase-03-videos/TD-02`): comando `server /data --console-address :9001`, portas `9000` e `9001`, volume nomeado e healthcheck por conexão TCP na 9000, porque a imagem não traz `curl` nem `wget`
2. Adicionar o serviço `storage-init`, com `cgr.dev/chainguard/minio-client` fixada por digest: executa `mb --ignore-existing` para criar o bucket privado `streamtube-videos`, com `restart: on-failure` (per `phase-03-videos/TD-04`)
3. Criar `docker/elasticmq.conf` e o serviço `queue`, com `softwaremill/elasticmq-native:1.7.1` (per `phase-03-videos/TD-01`): filas `video-processing` e `video-processing-test`, cada uma com sua DLQ e `maxReceiveCount = 3`, `node-address.host = queue` e healthcheck com `wget`
4. Instalar `ffmpeg` no `Dockerfile.dev` (per `phase-03-videos/TD-05`)
5. Fazer `nestjs-api` depender de `storage` e `queue` saudáveis

**Tests:** _(empty — Infra)_

**Dependencies:** none

**Acceptance criteria:**

- `docker compose up -d` em um clone novo deixa `db`, `storage` e `queue` como `healthy` e `storage-init` encerrado com código 0, sem conta nem licença
- Executar `docker compose up -d` de novo não falha por o bucket já existir
- Uma requisição sem assinatura ao bucket `streamtube-videos` retorna `403`
- A listagem de filas em `http://queue:9324`, feita do container da API, mostra as quatro filas
- `ffprobe -version` e `ffmpeg -version` respondem dentro do container `nestjs-api`

---

### SI-03.2 — Configurar Bibliotecas e Variáveis de Ambiente

**Description:** Instala as bibliotecas da fase, cria os namespaces de configuração de storage e fila e isola os testes do worker que roda no Compose.

**Technical actions:**

1. Instalar no container `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner` e `@aws-sdk/client-sqs` em `^3.1197.0`, na mesma versão, e `sqs-consumer@^15.0.5` (per `phase-03-videos/TD-01`, `phase-03-videos/TD-03`)
2. Criar `src/config/storage.config.ts` com `registerAs('storage', ...)`: `S3_BUCKET`, `S3_ENDPOINT` (interno) e `S3_PUBLIC_ENDPOINT` (usado só para assinar URLs do cliente), ambos opcionais para usar o S3 real em produção (per `phase-03-videos/TD-04`)
3. Criar `src/config/queue.config.ts` com `registerAs('queue', ...)`: `SQS_ENDPOINT` opcional, `SQS_QUEUE_URL`, `SQS_DLQ_URL`, `SQS_VISIBILITY_TIMEOUT_SECONDS` (padrão 120) e `SQS_HEARTBEAT_INTERVAL_SECONDS` (padrão 30)
4. Estender `envValidationSchema` e `.env.example` com essas variáveis e com `AWS_REGION`, `AWS_ACCESS_KEY_ID` e `AWS_SECRET_ACCESS_KEY`, lidas pelo próprio SDK; exigir que o intervalo de heartbeat seja menor que a visibilidade
5. Criar `src/test/setup-env.ts` e incluí-lo depois de `dotenv/config` no `setupFiles` das duas configurações do Jest: aponta `S3_PUBLIC_ENDPOINT` para o endpoint interno, usa `video-processing-test` e sua DLQ e reduz a visibilidade para 2 s e o heartbeat para 1 s

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `envValidationSchema` | Integration: obrigatórias, padrões e regra do heartbeat | `src/config/env.validation.integration-spec.ts` |

**Dependencies:** SI-03.1 — as variáveis apontam para os serviços novos

**Acceptance criteria:**

- A aplicação não inicia sem `S3_BUCKET`, `SQS_QUEUE_URL` ou `SQS_DLQ_URL`, e o erro cita a variável ausente
- A aplicação não inicia quando o intervalo de heartbeat é igual ou maior que a visibilidade
- A aplicação inicia sem `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT` e `SQS_ENDPOINT`
- Copiar `.env.example` para `.env` é suficiente para iniciar a aplicação no Compose
- Rodar os testes não deixa mensagens na fila `video-processing`

---

### SI-03.3 — Criar Entidade e Migration de Vídeos

**Description:** Cria a tabela `videos`, ligada ao canal, conforme o Data Model.

**Technical actions:**

1. Criar `src/videos/entities/video.entity.ts` com os campos de `### Data Model → Video`, os enums `VideoStatus` e `VideoFailureReason` e o transformer de `bigint` para `number` (per `phase-03-videos/TD-08`, `phase-03-videos/TD-10`)
2. Adicionar em `Channel` o lado inverso `videos` (`@OneToMany`)
3. Gerar pela CLI do TypeORM a migration `CreateVideos`, com reversão completa, inclusive do tipo enum
4. Exportar `ALL_ENTITIES`, já com `Video`, de `src/test/create-test-data-source.ts` e trocar por ela as listas repetidas nos testes atuais; limpar `videos` antes de `channels` em `cleanAllTables`
5. Atualizar `src/database/migrations.integration-spec.ts` para incluir a nova migration

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `Video` | Integration: padrões, unicidade, FK, `select: false`, conversão de `bigint` | `src/videos/entities/video.entity.integration-spec.ts` |
| `CreateVideos` | Integration: aplicar e reverter | `src/database/migrations.integration-spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- Um vídeo inserido só com os campos obrigatórios fica com status `draft`
- Dois vídeos com o mesmo `public_id` — a segunda inserção viola a restrição de unicidade
- Um vídeo com `channel_id` inexistente viola a chave estrangeira
- Um vídeo com `file_size` de 10737418240 é lido de volta como o mesmo número
- `upload_id` não aparece em consultas comuns
- Reverter a migration remove a tabela `videos` e seu tipo enum e mantém as tabelas anteriores

---

### SI-03.4 — Integrar o Object Storage

**Description:** Isola o S3 atrás de dois contratos pequenos: um para o envio em partes e outro para os objetos prontos.

**Technical actions:**

1. Criar em `src/storage/` a classe abstrata `MultipartStorage` — `start`, `signPartUrl`, `listParts`, `complete` e `abort` (per `phase-03-videos/TD-03`)
2. Criar a classe abstrata `ObjectStorage` — `getSize` (nulo se o objeto não existe), `put`, `signInternalUrl` e `signPublicUrl`, com nome de arquivo opcional para download (per `phase-03-videos/TD-04`, `phase-03-videos/TD-09`)
3. Implementar `S3MultipartStorage`: assina com o cliente do endpoint público e executa os demais comandos com o interno; converte `NoSuchUpload` em um erro próprio do contrato
4. Implementar `S3ObjectStorage`, com `Content-Disposition` montado por uma função própria que preserva acentos no nome do arquivo
5. Criar `StorageModule`, com os dois clientes S3 (`forcePathStyle`, `requestChecksumCalculation: 'WHEN_REQUIRED'`), e exportar só os dois contratos

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `S3MultipartStorage` | Integration: MinIO real, envio de partes por URL assinada | `src/storage/s3-multipart-storage.integration-spec.ts` |
| `S3ObjectStorage` | Integration: MinIO real, leitura com `Range` e download | `src/storage/s3-object-storage.integration-spec.ts` |
| Montagem do `Content-Disposition` | Unit: acentos, aspas e quebras de linha | `src/storage/content-disposition.util.spec.ts` |
| `StorageModule` | Unit: compilação | `src/storage/storage.module.spec.ts` |

**Dependencies:** SI-03.1 — MinIO; SI-03.2 — configuração e bibliotecas

**Acceptance criteria:**

- `PUT` em uma URL de parte assinada grava a parte, e a listagem de partes devolve seu número e tamanho
- Concluir um upload com duas partes gera um objeto com a soma dos tamanhos
- `GET` com `Range: bytes=0-99` em uma URL assinada retorna `206` com 100 bytes
- A URL de download responde com `Content-Disposition: attachment` e o nome `férias "2026".mp4` preservado
- Listar as partes de um upload cancelado informa que o upload não existe mais
- URLs entregues ao cliente usam o endereço público; URLs do worker usam o interno

---

### SI-03.5 — Publicar Jobs na Fila

**Description:** Cria o contrato de publicação de jobs e sua implementação com SQS, para a API não depender da tecnologia da fila.

**Technical actions:**

1. Criar em `src/video-queue/` a classe abstrata `VideoJobPublisher`, com `publish(videoId)`, e o tipo `VideoJob`, com a leitura validada do payload de `### Events/Messages → video-processing`, usada também pelo consumidor
2. Implementar `SqsVideoJobPublisher` com `SendMessageCommand`, informando `QueueUrl` e o `endpoint` do cliente (per `phase-03-videos/TD-01`)
3. Criar `VideoQueueModule`, que fornece o `SQSClient` e exporta o contrato e o cliente
4. Criar `src/test/video-queue.ts`, com as funções de limpar e ler a fila de teste

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `SqsVideoJobPublisher` | Integration: ElasticMQ real | `src/video-queue/sqs-video-job-publisher.integration-spec.ts` |
| Leitura do payload de `VideoJob` | Unit: válido, JSON inválido, `videoId` ausente | `src/video-queue/video-job.spec.ts` |
| `VideoQueueModule` | Unit: compilação | `src/video-queue/video-queue.module.spec.ts` |

**Dependencies:** SI-03.1 — ElasticMQ; SI-03.2 — configuração e bibliotecas

**Acceptance criteria:**

- Publicar um job deixa na fila uma mensagem com corpo `{ "videoId": "<uuid>" }`
- Com a fila inacessível, a publicação falha com erro em vez de ser ignorada
- Uma mensagem recebida 3 vezes sem ser removida passa para a DLQ

---

### SI-03.6 — Criar as Regras Centrais de Vídeo

**Description:** Reúne o que os demais SIs compartilham: identificador público, acesso aos dados, mudanças de status e regras de quem pode acessar cada vídeo.

**Technical actions:**

1. Criar `src/videos/public-id.util.ts` — 11 caracteres base64url a partir de `crypto.randomBytes(8)` (per `phase-03-videos/TD-10`)
2. Adicionar em `src/common/exceptions/domain.exception.ts` as exceções de `### Error Catalog`
3. Criar `VideosRepository`: busca por `public_id` e por `id`, `insertWithUniquePublicId`, que gera outro código em caso de colisão, e `transition(id, from, to, changes)`, que atualiza só se o status atual for `from` e informa se houve mudança (per `phase-03-videos/TD-07`)
4. Criar `VideoAccessService`, com `getOwned(publicId, userId)` e `getReady(publicId)` (per `phase-03-videos/TD-11`)
5. Criar `VideosModule`, com `TypeOrmModule.forFeature([Video])`, e registrá-lo no `AppModule`

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `public-id.util` | Unit: tamanho e alfabeto | `src/videos/public-id.util.spec.ts` |
| `VideosRepository` | Integration: colisão e transição condicional | `src/videos/videos.repository.integration-spec.ts` |
| `VideoAccessService` | Unit: dono, outro usuário, inexistente e cada status | `src/videos/video-access.service.spec.ts` |
| `VideoAccessService` | Integration: dono resolvido pelo canal | `src/videos/video-access.service.integration-spec.ts` |
| `VideosModule` | Unit: compilação | `src/videos/videos.module.spec.ts` |

**Dependencies:** SI-03.3 — entidade; SI-03.4 e SI-03.5 — módulos importados por `VideosModule`

**Acceptance criteria:**

- Inserir um vídeo com `public_id` já usado — o vídeo é gravado com outro código, sem erro
- Mudar de `draft` para `processing` um vídeo que já está `ready` — nada é alterado
- Duas mudanças simultâneas de `draft` para `processing` — só uma tem efeito
- Todo `public_id` gerado tem 11 caracteres e pode ser usado em URL sem codificação

---

### SI-03.7 — Endpoint POST /videos

**Route:** POST /videos
**Test Specs:** see `nestjs-project/specs/videos-create.plan.md`
**Authorization:** Authenticated

**Description:** Pré-cadastra o vídeo como rascunho no canal do usuário e inicia o upload em partes.

**Technical actions:**

1. Adicionar `findByUserId` em `ChannelsService`, dono da consulta de canais
2. Criar `VideoUploadService.start`: calcula a quantidade de partes, inicia o multipart e insere o rascunho; se a inserção falhar, cancela o upload no storage e propaga o erro (per `phase-03-videos/TD-03`)
3. Criar `CreateVideoDto`, com as regras de `#### Validation Rules — Upload`, e o DTO de resposta
4. Criar `VideoUploadsController`, com a rota e sua documentação OpenAPI (per `openapi-docs-nestjs/TD-01`)
5. Criar em `videos.constants.ts` o limite de 120 requisições por minuto e aplicá-lo ao controller com `@Throttle({ default: ... })` (per `phase-03-videos/TD-09`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `ChannelsService.findByUserId` | Integration: canal existente e ausente | `src/channels/channels.service.integration-spec.ts` |
| `VideoUploadService.start` | Unit: título padrão, contagem de partes, usuário sem canal | `src/videos/video-upload.service.spec.ts` |
| `VideoUploadService.start` | Integration: rascunho gravado e cancelamento em caso de falha | `src/videos/video-upload.service.integration-spec.ts` |

**Dependencies:** SI-03.6 — repositório e módulo

**Acceptance criteria:**

- `POST /videos` com dados válidos retorna `201` com `public_id`, `status: "draft"`, `part_size` e `part_count`, e o vídeo existe no banco ligado ao canal do usuário
- `POST /videos` com `file_size` de 10737418240 retorna `201` com `part_count: 160`; com um byte a mais, retorna `400` com `VALIDATION_ERROR`
- `POST /videos` sem `title` usa o nome do arquivo sem a extensão
- `POST /videos` com `content_type: "text/html"` retorna `400` com `VALIDATION_ERROR`
- `POST /videos` sem token retorna `401`
- `POST /videos` aceita 120 requisições em um minuto e responde `429` na seguinte, enquanto as rotas de autenticação continuam limitadas a 10

---

### SI-03.8 — Endpoint POST /videos/:publicId/upload/part-urls

**Route:** POST /videos/:publicId/upload/part-urls
**Test Specs:** see `nestjs-project/specs/videos-upload-part-urls.plan.md`
**Authorization:** Owner

**Description:** Entrega em lote as URLs assinadas com que o cliente envia as partes direto ao storage.

**Technical actions:**

1. Criar `VideoUploadService.createPartUrls`: obtém o vídeo por `VideoAccessService.getOwned`, exige status `draft`, confere os números contra a quantidade de partes e assina cada URL com validade de 1 hora (per `phase-03-videos/TD-03`)
2. Criar `CreatePartUrlsDto`, com as regras de `part_numbers`, e o DTO de resposta
3. Adicionar a rota ao `VideoUploadsController`, com resposta `200` e documentação OpenAPI

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoUploadService.createPartUrls` | Unit: número fora do intervalo, status diferente de `draft` | `src/videos/video-upload.service.spec.ts` |
| `VideoUploadService.createPartUrls` | Integration: envio real de uma parte com a URL devolvida | `src/videos/video-upload.service.integration-spec.ts` |

**Dependencies:** SI-03.7 — rascunho com upload iniciado

**Acceptance criteria:**

- `POST /videos/:publicId/upload/part-urls` com `[1, 2]` retorna `200` com duas URLs e `expires_in: 3600`
- `PUT` do conteúdo em uma dessas URLs é aceito pelo storage sem token da API
- `POST /videos/:publicId/upload/part-urls` com número maior que `part_count` retorna `400` com `INVALID_PART_NUMBER`
- `POST /videos/:publicId/upload/part-urls` com 51 números, ou com números repetidos, retorna `400` com `VALIDATION_ERROR`
- `POST /videos/:publicId/upload/part-urls` de um usuário que não é o dono retorna `403` com `VIDEO_OWNERSHIP_REQUIRED`
- `POST /videos/:publicId/upload/part-urls` de um vídeo fora de `draft` retorna `409` com `UPLOAD_ALREADY_COMPLETED`

---

### SI-03.9 — Endpoint GET /videos/:publicId/upload

**Route:** GET /videos/:publicId/upload
**Test Specs:** see `nestjs-project/specs/videos-upload-status.plan.md`
**Authorization:** Owner

**Description:** Mostra ao dono o que já foi enviado e o status do processamento, para retomar um envio interrompido e acompanhar o resultado.

**Technical actions:**

1. Criar `VideoUploadService.getUpload`: em `draft`, lista as partes no storage; se o arquivo final já existir, informa todas as partes como enviadas; se nem o upload nem o arquivo existirem, lança `UPLOAD_EXPIRED` (per `phase-03-videos/TD-03`)
2. Criar o DTO de resposta com os campos de `#### GET /videos/:publicId/upload`
3. Adicionar a rota ao `VideoUploadsController`, com documentação OpenAPI

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoUploadService.getUpload` | Unit: cada status, arquivo já fechado, upload expirado | `src/videos/video-upload.service.spec.ts` |
| `VideoUploadService.getUpload` | Integration: lista as partes reais | `src/videos/video-upload.service.integration-spec.ts` |

**Dependencies:** SI-03.8 — partes enviadas ao storage

**Acceptance criteria:**

- `GET /videos/:publicId/upload` após enviar só a parte 1 de 2 retorna `200` com `uploaded_parts` contendo apenas a parte 1 e seu tamanho
- `GET /videos/:publicId/upload` de um vídeo `failed` retorna `200` com `failure_reason` preenchido e `uploaded_parts` vazio
- `GET /videos/:publicId/upload` de um rascunho cujas partes o storage já descartou retorna `409` com `UPLOAD_EXPIRED`
- `GET /videos/:publicId/upload` de um usuário que não é o dono retorna `403` com `VIDEO_OWNERSHIP_REQUIRED`
- `GET /videos/:publicId/upload` com `publicId` inexistente retorna `404` com `VIDEO_NOT_FOUND`

---

### SI-03.10 — Implementar a Conclusão do Upload

**Description:** Confere o arquivo enviado, fecha o upload e dispara o processamento, de um jeito que suporta repetição em qualquer ponto de falha.

**Technical actions:**

1. Criar `UploadCompletionService.complete`, que decide o efeito pelo status atual, conforme a tabela de `#### POST /videos/:publicId/upload/complete` (per `phase-03-videos/TD-07`)
2. Conferir se todas as partes existem e têm o tamanho esperado antes de fechar o multipart; se o multipart não existir mais, seguir quando o arquivo final já estiver no storage com o tamanho certo, ou lançar `UPLOAD_EXPIRED`
3. Mudar de `draft` para `processing` com `VideosRepository.transition`, limpando `upload_id`, e só depois publicar o job — na ordem inversa, o worker poderia receber o job antes da mudança e descartá-lo
4. Converter falha de publicação em `PROCESSING_QUEUE_UNAVAILABLE`, mantendo o vídeo em `processing`

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `UploadCompletionService` | Unit: cada status, parte ausente, tamanho errado, fila fora | `src/videos/upload-completion.service.spec.ts` |
| `UploadCompletionService` | Integration: banco, MinIO e ElasticMQ reais, com repetição | `src/videos/upload-completion.service.integration-spec.ts` |

**Dependencies:** SI-03.5 — publicação de jobs; SI-03.8 — envio de partes

**Acceptance criteria:**

- Concluir um upload íntegro — o arquivo final existe no storage, o vídeo fica `processing` e há um job na fila
- Concluir de novo um vídeo em `processing` — outro job é publicado e o status não muda
- Concluir de novo um vídeo `ready` — nenhum job é publicado e o vídeo continua `ready`
- Repetir a conclusão após uma falha entre fechar o arquivo e gravar o status — o vídeo chega a `processing`
- Com a fila fora do ar, a conclusão falha, o vídeo fica em `processing` e repetir a chamada depois publica o job

---

### SI-03.11 — Endpoint POST /videos/:publicId/upload/complete

**Route:** POST /videos/:publicId/upload/complete
**Test Specs:** see `nestjs-project/specs/videos-upload-complete.plan.md`
**Authorization:** Owner

**Description:** Expõe a conclusão do upload ao dono do vídeo.

**Technical actions:**

1. Criar o DTO de resposta, com `public_id` e `status`
2. Adicionar a rota ao `VideoUploadsController`, com resposta `202` e documentação OpenAPI de cada erro previsto no contrato

**Tests:** _(empty — controller; service tests live in SI-03.10, E2E in /plan-test-specs spec)_

**Dependencies:** SI-03.10 — serviço de conclusão

**Acceptance criteria:**

- `POST /videos/:publicId/upload/complete` com todas as partes enviadas retorna `202` com `status: "processing"`
- `POST /videos/:publicId/upload/complete` com uma parte faltando retorna `409` com `UPLOAD_INCOMPLETE`, e o vídeo continua `draft`
- `POST /videos/:publicId/upload/complete` repetido retorna `202`
- `POST /videos/:publicId/upload/complete` de um usuário que não é o dono retorna `403` com `VIDEO_OWNERSHIP_REQUIRED`
- `POST /videos/:publicId/upload/complete` sem token retorna `401`

---

### SI-03.12 — Extrair Metadados e Thumbnail com FFmpeg

**Description:** Isola o FFmpeg atrás de um contrato que lê metadados e captura um frame, sem baixar o arquivo inteiro.

**Technical actions:**

1. Criar em `src/media/` a classe abstrata `MediaProcessor` — `readMetadata(url)` e `captureFrame(url, atSecond)` — e o erro `InvalidMediaError`
2. Criar uma função para executar subprocessos com tempo máximo, que encerra o processo ao estourar o limite e devolve saída e erro
3. Implementar `FfmpegMediaProcessor.readMetadata` com `ffprobe` em JSON (per `phase-03-videos/TD-06`): ignora capas de álbum ao procurar a trilha de vídeo; arquivo sem vídeo, corrompido ou de formato não aceito vira `InvalidMediaError`, e os demais erros são passageiros
4. Implementar `FfmpegMediaProcessor.captureFrame` com `ffmpeg` (per `phase-03-videos/TD-06`): JPEG com até 1280 px de largura, devolvido em memória; se não houver frame no ponto pedido, usa o primeiro
5. Restringir as duas ferramentas com `-protocol_whitelist http,https,tcp,tls` e `-format_whitelist` (MP4/MOV, MKV/WebM, AVI, MPEG, FLV, ASF e OGG): sem isso, uma playlist enviada como vídeo faz o worker acessar endereços internos

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `FfmpegMediaProcessor` | Integration: FFmpeg e MinIO reais, com arquivos gerados no próprio teste | `src/media/ffmpeg-media-processor.integration-spec.ts` |
| Execução de subprocesso | Unit: sucesso, erro e tempo esgotado | `src/media/run-process.util.spec.ts` |
| `MediaModule` | Unit: compilação | `src/media/media.module.spec.ts` |

**Dependencies:** SI-03.1 — FFmpeg na imagem; SI-03.4 — URLs internas do storage

**Acceptance criteria:**

- Um MP4 de 1920x1080 com 5 segundos devolve duração 5, largura 1920, altura 1080 e os codecs de vídeo e áudio
- Um vídeo de 1920 px de largura gera thumbnail JPEG de 1280 px; um de 320 px mantém os 320 px
- Um arquivo só de áudio, um arquivo de bytes aleatórios e um MP4 cortado antes do índice são recusados como inválidos
- Uma playlist HLS enviada como vídeo é recusada como inválida, e o endereço citado nela não recebe nenhuma requisição
- Com o storage fora do ar, a leitura falha como erro passageiro, e não como arquivo inválido
- Um subprocesso que passa do tempo máximo é encerrado

---

### SI-03.13 — Processar o Job de Vídeo

**Description:** Reúne a regra de negócio do processamento, sem conhecer fila nem FFmpeg: metadados, thumbnail e mudança de status.

**Technical actions:**

1. Criar `src/video-processing/video-processing.service.ts` com `process(videoId)`: ignora vídeo inexistente ou fora de `processing`, lê os metadados por URL interna, captura o frame em 10% da duração, ou no início se ela for desconhecida, e grava `videos/{id}/thumbnail.jpg` (per `phase-03-videos/TD-06`)
2. Gravar metadados e `thumbnail_key` junto com a mudança para `ready`, por `VideosRepository.transition` (per `phase-03-videos/TD-08`)
3. Converter `InvalidMediaError` em `failed` com `INVALID_MEDIA`; propagar os demais erros, para a fila tentar de novo
4. Criar `markAsFailed(videoId)`, que muda de `processing` para `failed` com `PROCESSING_FAILED`
5. Criar `VideoDataModule`, com `Video` e `VideosRepository`, importado por `VideosModule` e pelo novo `VideoProcessingModule`, para o worker não carregar os controllers da API

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoProcessingService` | Unit: cada situação da tabela "Resultado do job" | `src/video-processing/video-processing.service.spec.ts` |
| `VideoProcessingService` | Integration: banco, MinIO e FFmpeg reais | `src/video-processing/video-processing.service.integration-spec.ts` |
| `VideoProcessingModule` | Unit: compilação | `src/video-processing/video-processing.module.spec.ts` |

**Dependencies:** SI-03.6 — repositório; SI-03.12 — leitura de mídia

**Acceptance criteria:**

- Processar um vídeo válido — o vídeo fica `ready` com duração, dimensões, codecs e `thumbnail_key`, e a thumbnail existe no storage
- Processar um arquivo corrompido — o vídeo fica `failed` com `INVALID_MEDIA`
- Processar duas vezes o mesmo vídeo — há uma única thumbnail, e o vídeo continua `ready`
- Falha passageira — o vídeo continua `processing`
- Marcar como falho um vídeo que já está `ready` — nada é alterado

---

### SI-03.14 — Rodar o Worker em Container Próprio

**Description:** Liga a fila à regra de processamento em um processo separado da API, que sobe junto com o Compose.

**Technical actions:**

1. Criar `VideoProcessingConsumer`, com um consumidor `sqs-consumer` para a fila e outro para a DLQ (per `phase-03-videos/TD-01`, `phase-03-videos/TD-08`): devolve a mensagem só quando ela pode ser removida, registra os erros em log e, ao encerrar, espera o job em andamento
2. Extrair a conexão com o banco do `AppModule` para `DatabaseModule`, reutilizado por API e worker
3. Criar `WorkerModule` e `src/worker.ts`, com `NestFactory.createApplicationContext` e encerramento controlado (per `phase-03-videos/TD-05`)
4. Adicionar ao `package.json` os scripts `start:worker`, por `ts-node`, e `start:worker:prod`; não usar `nest start --watch`, que apagaria o `dist/` compartilhado com a API
5. Adicionar ao `compose.yaml` o serviço `video-worker`, com a mesma imagem da API, `restart: unless-stopped` e dependência de `db`, `storage` e `queue` saudáveis; o reinício cobre o clone novo, em que `npm install` ainda não rodou

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoProcessingConsumer` | Integration: ElasticMQ real — sucesso, nova tentativa, DLQ e mensagem malformada | `src/video-processing/video-processing.consumer.integration-spec.ts` |
| `WorkerModule` | Integration: compila com as configurações reais, sem servidor HTTP | `src/worker.module.integration-spec.ts` |

**Dependencies:** SI-03.5 — fila; SI-03.13 — processamento

**Acceptance criteria:**

- `docker compose up -d`, com as dependências instaladas, deixa `video-worker` em execução ao lado da API
- Um job publicado é processado, e a mensagem sai da fila
- Um job que falha 3 vezes por erro passageiro — o vídeo fica `failed` com `PROCESSING_FAILED`, e a DLQ fica vazia
- Uma mensagem malformada não derruba o worker, e o próximo job é processado
- Parar o container no meio de um job — o job termina ou volta para a fila, e o vídeo não fica perdido
- Dois workers em execução processam jobs diferentes ao mesmo tempo

---

### SI-03.15 — Endpoint GET /videos/:publicId

**Route:** GET /videos/:publicId
**Test Specs:** see `nestjs-project/specs/videos-details.plan.md`
**Authorization:** Anonymous

**Description:** Entrega os dados públicos de um vídeo processado a quem tiver o link.

**Technical actions:**

1. Criar `VideoPlaybackService.getDetails`, que usa `VideoAccessService.getReady` e assina a URL da thumbnail por 1 hora (per `phase-03-videos/TD-04`, `phase-03-videos/TD-11`)
2. Criar o DTO de resposta com os campos de `#### GET /videos/:publicId`
3. Criar `VideosController`, separado do controller de upload, com a rota `@Public()`, o mesmo limite de requisições e documentação OpenAPI

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoPlaybackService.getDetails` | Integration: vídeo com canal e thumbnail acessível | `src/videos/video-playback.service.integration-spec.ts` |

**Dependencies:** SI-03.6 — acesso ao vídeo; SI-03.4 — URLs assinadas

**Acceptance criteria:**

- `GET /videos/:publicId` sem token, de um vídeo `ready`, retorna `200` com título, duração, dimensões, tamanho, canal e `thumbnail_url`
- A imagem em `thumbnail_url` abre sem token
- Nenhum campo da resposta traz o `id` interno, as chaves do storage ou o `upload_id`; o `id` só aparece dentro do caminho da URL assinada
- `GET /videos/:publicId` de um vídeo `draft`, `processing` ou `failed` retorna `409` com `VIDEO_NOT_READY`
- `GET /videos/:publicId` com `publicId` inexistente retorna `404` com `VIDEO_NOT_FOUND`

---

### SI-03.16 — Endpoint GET /videos/:publicId/stream

**Route:** GET /videos/:publicId/stream
**Test Specs:** see `nestjs-project/specs/videos-stream.plan.md`
**Authorization:** Anonymous

**Description:** Permite assistir ao vídeo sem baixá-lo inteiro e sem que o tráfego passe pela API.

**Technical actions:**

1. Criar `VideoPlaybackService.getStreamUrl`, com URL assinada de 4 horas (per `phase-03-videos/TD-09`)
2. Adicionar a rota ao `VideosController`: `302` com `Location` e `Cache-Control: no-store`, para o navegador não reutilizar uma URL vencida, e documentação OpenAPI

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoPlaybackService.getStreamUrl` | Integration: leitura parcial no MinIO | `src/videos/video-playback.service.integration-spec.ts` |

**Dependencies:** SI-03.15 — serviço e controller

**Acceptance criteria:**

- `GET /videos/:publicId/stream` sem token retorna `302` com `Location` no endereço público do storage e `Cache-Control: no-store`
- Seguir o redirecionamento com `Range: bytes=0-1023` retorna `206` com 1024 bytes
- `GET /videos/:publicId/stream` de um vídeo que não está `ready` retorna `409` com `VIDEO_NOT_READY`
- `GET /videos/:publicId/stream` com `publicId` inexistente retorna `404` com `VIDEO_NOT_FOUND`

---

### SI-03.17 — Endpoint GET /videos/:publicId/download

**Route:** GET /videos/:publicId/download
**Test Specs:** see `nestjs-project/specs/videos-download.plan.md`
**Authorization:** Anonymous

**Description:** Permite baixar o arquivo original com o nome com que foi enviado.

**Technical actions:**

1. Criar `VideoPlaybackService.getDownloadUrl`, com URL assinada de 1 hora e o nome original do arquivo (per `phase-03-videos/TD-09`)
2. Adicionar a rota ao `VideosController`, com `302`, `Cache-Control: no-store` e documentação OpenAPI

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoPlaybackService.getDownloadUrl` | Integration: arquivo baixado é igual ao enviado | `src/videos/video-playback.service.integration-spec.ts` |

**Dependencies:** SI-03.15 — serviço e controller

**Acceptance criteria:**

- `GET /videos/:publicId/download` sem token retorna `302`, e o destino responde com `Content-Disposition: attachment` e o nome original
- O arquivo baixado tem o mesmo conteúdo do enviado
- `GET /videos/:publicId/download` de um vídeo que não está `ready` retorna `409` com `VIDEO_NOT_READY`
- `GET /videos/:publicId/download` com `publicId` inexistente retorna `404` com `VIDEO_NOT_FOUND`

---

### SI-03.18 — Validar o Fluxo Completo

**Description:** Prova, com serviços reais, que as partes funcionam juntas: do cadastro do vídeo à reprodução.

**Technical actions:**

1. Completar as funções auxiliares de `test/support/`, criadas no SI-03.7 para os testes das rotas, com o vídeo gerado pelo FFmpeg e o envio de todas as partes pelas URLs assinadas
2. Criar `test/video-flow.e2e-spec.ts`, com a API e o contexto do worker no mesmo teste, usando a fila de teste

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Fluxo de vídeo | E2E: API, worker, banco, storage e fila reais | `test/video-flow.e2e-spec.ts` |

**Dependencies:** SI-03.11 — conclusão; SI-03.14 — worker; SI-03.16 e SI-03.17 — entrega

**Acceptance criteria:**

- Enviar um vídeo com mais de uma parte (acima de 64 MiB) e concluir — o vídeo passa por `draft`, `processing` e `ready` sem outra ação do usuário, e pode ser assistido e baixado
- Interromper o envio após a primeira parte, consultar o upload e enviar só o que falta — o vídeo chega a `ready`
- Enviar um arquivo que não é vídeo com `content_type` válido — o vídeo termina `failed` com `INVALID_MEDIA`

---

### SI-03.19 — Atualizar Contrato e Documentação

**Description:** Deixa a documentação igual ao código entregue, para pessoas e para as ferramentas de IA.

**Technical actions:**

1. Exportar de novo o `openapi.json` (per `openapi-docs-nestjs/TD-02`)
2. Atualizar `nestjs-project/CLAUDE.md`: módulo de vídeos, rotas, storage, fila, worker, novos serviços do Compose e suas verificações, `setup-env.ts` nos testes e como reiniciar o worker após mudar o código
3. Atualizar o `CLAUDE.md` da raiz: tecnologia da fila, exceção do endereço público do storage (per `phase-03-videos/TD-04`) e SOLID e Clean Code nos princípios de trabalho
4. Trocar "TBD" pela tecnologia da fila em `docs/diagrams/software-arch.mermaid`
5. Adicionar as rotas de vídeo ao `api.http`

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `openapi.json` | Integration: as 7 rotas de vídeo e seus erros no documento exportado | `src/openapi-export.integration-spec.ts` |

**Dependencies:** SI-03.18 — comportamento final confirmado

**Acceptance criteria:**

- O `openapi.json` contém as 7 rotas de vídeo, com os códigos de resposta do contrato
- As 4 rotas de upload aparecem como autenticadas, e as 3 de leitura, como públicas
- Seguir só os comandos do `nestjs-project/CLAUDE.md` em um clone novo leva a um vídeo processado
- Todo arquivo, comando, serviço e rota citado nos dois `CLAUDE.md` existe no projeto

---

## Technical Specifications

### Data Model

#### Video

Tabela `videos`.

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| id | uuid | PK, generated | Uso interno; compõe as chaves do storage. Gerado pela aplicação antes do insert |
| public_id | varchar(11) | unique, not null | Identificador da URL única, base64url de 8 bytes aleatórios (per `phase-03-videos/TD-10`) |
| channel_id | uuid | FK → channels.id, not null | Dono do vídeo |
| title | varchar(255) | not null | Quando não informado, usa o nome do arquivo sem a extensão |
| status | enum | not null, default `'draft'`, values: `'draft'`, `'processing'`, `'ready'`, `'failed'` | per `phase-03-videos/TD-08` |
| failure_reason | varchar(50) | nullable | `'INVALID_MEDIA'` ou `'PROCESSING_FAILED'`; preenchido só em `failed` |
| file_name | varchar(255) | not null | Nome original; nunca usado na chave do storage (per `phase-03-videos/TD-04`) |
| content_type | varchar(100) | not null | Tipo declarado no início do upload |
| file_size | bigint | not null | Em bytes; declarado no início e conferido na conclusão |
| upload_id | text | nullable, `select: false` | Identificador do multipart no storage; limpo na conclusão |
| video_key | varchar(255) | not null | `videos/{id}/original` |
| thumbnail_key | varchar(255) | nullable | `videos/{id}/thumbnail.jpg`; preenchido em `ready` |
| duration_seconds | double precision | nullable | Fica nulo se o arquivo não informar a duração |
| width | integer | nullable | |
| height | integer | nullable | |
| video_codec | varchar(50) | nullable | |
| audio_codec | varchar(50) | nullable | Nulo em vídeo sem áudio |
| container_format | varchar(100) | nullable | Formato informado pelo `ffprobe` |
| bit_rate | bigint | nullable | Em bits por segundo |
| created_at | timestamp | not null, auto-generated | `@CreateDateColumn` |
| updated_at | timestamp | not null, auto-generated | `@UpdateDateColumn` |

**Relations:** Video → Channel (many-to-one, lado dono via `channel_id`); Channel → Video (one-to-many, `videos`)
**Indexes:** `(public_id)` — unique, `(channel_id)` — FK

As colunas `bigint` usam um transformer para `number`: o driver do PostgreSQL as devolve como texto, e 10 GiB cabem com folga no inteiro seguro do JavaScript.

**Transições de status** (sempre condicionais ao status atual, per `phase-03-videos/TD-07`, e feitas só por `VideosRepository.transition`):

| De | Para | Quem | Quando |
|----|------|------|--------|
| — | `draft` | API | Início do upload |
| `draft` | `processing` | API | Upload concluído e conferido |
| `processing` | `ready` | Worker | Metadados e thumbnail gravados |
| `processing` | `failed` | Worker | Arquivo inválido, ou 3 tentativas esgotadas |

`ready` significa "processado", não "publicado" (per `phase-03-videos/TD-08`).

#### Objetos no storage

Um bucket privado, `streamtube-videos` (per `phase-03-videos/TD-04`).

| Chave | Conteúdo | Escrito por |
|-------|----------|-------------|
| `videos/{id}/original` | Arquivo enviado | Cliente, por URL assinada |
| `videos/{id}/thumbnail.jpg` | JPEG com até 1280 px de largura | Worker |

### API Contracts

Todas as rotas usam `public_id` na URL; o `id` interno não é campo de nenhuma resposta e só aparece dentro do caminho das URLs assinadas do storage. Cada rota de vídeo aceita até **120 requisições por minuto por IP**, em contagem separada por rota (per `phase-03-videos/TD-09`, revisão de 2026-12-27). O valor cobre a consulta periódica de status e as buscas repetidas na linha do tempo do player. As demais rotas da API continuam em 10 por minuto. Acima do limite, a resposta é `429`.

#### POST /videos (SI-03.7)

Cria o rascunho e inicia o upload.

**Request headers:**
- Authorization: Bearer <access_token>
- Content-Type: application/json

**Request body:**
- file_name: string, required — 1 a 255 caracteres
- file_size: integer, required — em bytes, de 1 a 10737418240 (10 GiB)
- content_type: string, required — formato `video/*`, até 100 caracteres
- title: string, optional — 1 a 255 caracteres; padrão: `file_name` sem a extensão

**Response 201:**
- public_id: string (11 caracteres)
- title: string
- status: `"draft"`
- part_size: integer — 67108864 (64 MiB)
- part_count: integer — 1 a 160

**Error responses:**
- 400 validation error: quando o corpo não passa na validação, inclusive `file_size` acima de 10 GiB
- 401: quando o access token está ausente ou é inválido
- 404 CHANNEL_NOT_FOUND: quando o usuário do token não tem canal

---

#### POST /videos/:publicId/upload/part-urls (SI-03.8)

Devolve URLs assinadas para o cliente enviar as partes direto ao storage. Pode ser chamado de novo para renovar URLs vencidas.

**Request headers:**
- Authorization: Bearer <access_token>
- Content-Type: application/json

**Request body:**
- part_numbers: integer[], required — 1 a 50 itens, sem repetição, cada um entre 1 e `part_count`

**Response 200:**
- parts: array de `{ part_number: integer, url: string }`
- expires_in: integer — 3600 (segundos)

O cliente faz `PUT` do conteúdo de cada parte na `url` correspondente. Todas as partes têm `part_size` bytes, exceto a última, que tem o restante.

**Error responses:**
- 400 validation error: quando o corpo não passa na validação
- 400 INVALID_PART_NUMBER: quando algum número é maior que `part_count`
- 401: quando o access token está ausente ou é inválido
- 403 VIDEO_OWNERSHIP_REQUIRED: quando o vídeo é de outro canal
- 404 VIDEO_NOT_FOUND: quando o vídeo não existe
- 409 UPLOAD_ALREADY_COMPLETED: quando o vídeo não está em `draft`

---

#### GET /videos/:publicId/upload (SI-03.9)

Situação do upload e do processamento, para o dono. Serve para retomar um envio interrompido e para acompanhar o status.

**Request headers:**
- Authorization: Bearer <access_token>

**Response 200:**
- public_id: string
- title: string
- status: `"draft"` | `"processing"` | `"ready"` | `"failed"`
- failure_reason: `"INVALID_MEDIA"` | `"PROCESSING_FAILED"` | null
- part_size: integer
- part_count: integer
- uploaded_parts: array de `{ part_number: integer, size: integer }` — vazio quando o status não é `draft`

**Error responses:**
- 401: quando o access token está ausente ou é inválido
- 403 VIDEO_OWNERSHIP_REQUIRED: quando o vídeo é de outro canal
- 404 VIDEO_NOT_FOUND: quando o vídeo não existe
- 409 UPLOAD_EXPIRED: quando o rascunho não foi concluído a tempo e o storage descartou as partes

---

#### POST /videos/:publicId/upload/complete (SI-03.11)

Confere as partes, fecha o arquivo no storage e publica o job. Pode ser repetido com segurança (per `phase-03-videos/TD-07`).

**Request headers:**
- Authorization: Bearer <access_token>

**Request body:** nenhum.

**Response 202:**
- public_id: string
- status: `"processing"` | `"ready"` | `"failed"`

| Status ao receber a chamada | Efeito |
|---|---|
| `draft` | Confere as partes, fecha o arquivo, muda para `processing` e publica o job |
| `processing` | Publica o job de novo, para cobrir uma publicação que tenha falhado |
| `ready` ou `failed` | Nenhum; devolve o status atual |

**Error responses:**
- 401: quando o access token está ausente ou é inválido
- 403 VIDEO_OWNERSHIP_REQUIRED: quando o vídeo é de outro canal
- 404 VIDEO_NOT_FOUND: quando o vídeo não existe
- 409 UPLOAD_INCOMPLETE: quando falta alguma parte ou alguma tem tamanho diferente do esperado
- 409 UPLOAD_EXPIRED: quando o storage já descartou as partes
- 503 PROCESSING_QUEUE_UNAVAILABLE: quando a fila não aceita o job; o vídeo fica em `processing` e a chamada pode ser repetida

---

#### GET /videos/:publicId (SI-03.15)

Dados públicos de um vídeo processado.

**Response 200:**
- public_id: string
- title: string
- duration_seconds: number | null
- width: integer
- height: integer
- file_size: integer
- thumbnail_url: string — URL assinada, válida por 1 hora
- channel: `{ name: string, nickname: string }`
- created_at: string (ISO 8601)

**Error responses:**
- 404 VIDEO_NOT_FOUND: quando o vídeo não existe
- 409 VIDEO_NOT_READY: quando o status não é `ready`

---

#### GET /videos/:publicId/stream (SI-03.16)

**Response 302:** sem corpo.
- Location: URL assinada do storage, válida por 4 horas
- Cache-Control: no-store

O storage atende requisições com `Range` nessa URL, com `206 Partial Content`; o player não precisa baixar o arquivo inteiro.

**Error responses:**
- 404 VIDEO_NOT_FOUND: quando o vídeo não existe
- 409 VIDEO_NOT_READY: quando o status não é `ready`

---

#### GET /videos/:publicId/download (SI-03.17)

**Response 302:** sem corpo.
- Location: URL assinada do storage, válida por 1 hora, que responde com `Content-Disposition: attachment` e o nome original do arquivo
- Cache-Control: no-store

**Error responses:**
- 404 VIDEO_NOT_FOUND: quando o vídeo não existe
- 409 VIDEO_NOT_READY: quando o status não é `ready`

#### Validation Rules — Upload

| Field | Rule |
|-------|------|
| file_name | Texto de 1 a 255 caracteres |
| file_size | Inteiro de 1 a 10737418240 |
| content_type | Texto de até 100 caracteres no formato `video/*`; impede que o storage sirva, por exemplo, uma página HTML enviada como vídeo |
| title | Opcional; texto de 1 a 255 caracteres |
| part_numbers | Lista de 1 a 50 inteiros distintos, a partir de 1 |

O tamanho real é conferido na conclusão, parte por parte. Como cada parte precisa ter o tamanho esperado, o total é sempre igual ao `file_size` já validado (per `phase-03-videos/TD-03`).

### Authorization Matrix

| Endpoint | Anonymous | Authenticated | Owner | Notes |
|----------|-----------|---------------|-------|-------|
| POST /videos | ✗ | ✓ | — | O vídeo é criado no canal do usuário |
| POST /videos/:publicId/upload/part-urls | ✗ | ✗ | ✓ | |
| GET /videos/:publicId/upload | ✗ | ✗ | ✓ | Qualquer status |
| POST /videos/:publicId/upload/complete | ✗ | ✗ | ✓ | |
| GET /videos/:publicId | ✓ | ✓ | ✓ | Só em `ready` (per `phase-03-videos/TD-11`) |
| GET /videos/:publicId/stream | ✓ | ✓ | ✓ | Só em `ready` |
| GET /videos/:publicId/download | ✓ | ✓ | ✓ | Só em `ready` |

"Owner" é o usuário cujo canal é dono do vídeo. As rotas públicas não identificam o usuário, então o dono também recebe `VIDEO_NOT_READY` nelas; para acompanhar o vídeo antes disso, ele usa `GET /videos/:publicId/upload`.

### Error Catalog

Formato herdado da Fase 02 (per `phase-02-auth/TD-07`): `{ statusCode, error, message }`, com o código de domínio em `error`.

| Code | HTTP | Message | Trigger |
|------|------|---------|---------|
| VIDEO_NOT_FOUND | 404 | Video not found | `public_id` inexistente |
| CHANNEL_NOT_FOUND | 404 | Channel not found | `POST /videos` com usuário sem canal |
| VIDEO_OWNERSHIP_REQUIRED | 403 | Only the video owner can perform this action | Rota de upload chamada por quem não é o dono |
| VIDEO_NOT_READY | 409 | Video is not ready | Consulta pública, streaming ou download fora de `ready` |
| INVALID_PART_NUMBER | 400 | Part number is out of range | Número de parte maior que `part_count` |
| UPLOAD_ALREADY_COMPLETED | 409 | Upload has already been completed | Pedido de URLs de partes fora de `draft` |
| UPLOAD_INCOMPLETE | 409 | Upload has missing or invalid parts | Conclusão com parte ausente ou de tamanho errado |
| UPLOAD_EXPIRED | 409 | Upload has expired | Partes já descartadas pelo storage |
| PROCESSING_QUEUE_UNAVAILABLE | 503 | Processing queue is unavailable, try again | Falha ao publicar o job |

**Motivos de falha do processamento** (campo `failure_reason`, não são respostas HTTP):

| failure_reason | Quando |
|----------------|--------|
| INVALID_MEDIA | Arquivo corrompido, formato fora da lista aceita ou sem trilha de vídeo. Não há nova tentativa |
| PROCESSING_FAILED | As 3 tentativas falharam por outro motivo |

### Events/Messages

#### video-processing

**Payload:**

```json
{ "videoId": "uuid" }
```

`videoId` é o `id` interno. O worker lê todo o resto do banco, então a mensagem nunca fica desatualizada.

**Producer:** `VideoJobPublisher`, na API (per `phase-03-videos/TD-07`)
**Consumer:** `VideoProcessingConsumer`, no container `video-worker` (per `phase-03-videos/TD-05`)
**Trigger:** `POST /videos/:publicId/upload/complete`, depois de gravar `processing`
**Delivery semantics:** at-least-once (per `phase-03-videos/TD-01`). Repetir o job é seguro: ele só age em vídeo `processing` e sobrescreve a mesma thumbnail e os mesmos campos.

| Parâmetro | Valor | Motivo |
|-----------|-------|--------|
| Tentativas (`maxReceiveCount`) | 3 | per `phase-03-videos/TD-08` |
| Visibilidade da mensagem | 120 s | Também é a espera entre tentativas |
| Renovação da visibilidade (heartbeat) | 30 s | Um job longo não é entregue a outro worker |
| Mensagens por vez, por worker | 1 | Para mais vazão, sobem-se mais containers |
| Limite do `ffprobe` | 60 s | per `phase-03-videos/TD-06` |
| Limite do `ffmpeg` | 120 s | per `phase-03-videos/TD-06` |

**Resultado do job:**

| Situação | Efeito no vídeo | Mensagem |
|----------|-----------------|----------|
| Sucesso | `ready`, com metadados e `thumbnail_key` | Removida |
| Arquivo inválido | `failed`, `INVALID_MEDIA` | Removida |
| Falha passageira (storage ou banco fora, tempo esgotado) | Continua `processing` | Volta à fila; após 3 tentativas, vai para a DLQ |
| Vídeo inexistente ou fora de `processing` | Nenhum | Removida |

#### video-processing-dlq

**Payload:** o mesmo de `video-processing`.
**Producer:** a própria fila, pela regra de redirecionamento (per `phase-03-videos/TD-08`)
**Consumer:** `VideoProcessingConsumer`, no container `video-worker`
**Trigger:** mensagem recebida 3 vezes sem ser removida, inclusive quando o worker cai no meio do job
**Delivery semantics:** at-least-once. O worker marca o vídeo como `failed`, com `PROCESSING_FAILED`, se ainda estiver em `processing`.

**Limitação local:** o ElasticMQ guarda as mensagens em memória. Se o container reiniciar com jobs na fila, os vídeos ficam em `processing`, e repetir `POST /videos/:publicId/upload/complete` publica o job de novo.

---

## Dependency Map

```
SI-03.1 (root)
└── SI-03.2 — depends on SI-03.1 (as variáveis apontam para os serviços)
    ├── SI-03.4 — depends on SI-03.1 + SI-03.2 (MinIO, configuração e bibliotecas)
    │   └── SI-03.12 — depends on SI-03.1 + SI-03.4 (FFmpeg e URLs internas)
    └── SI-03.5 — depends on SI-03.1 + SI-03.2 (ElasticMQ, configuração e bibliotecas)

SI-03.3 (root, independent)

SI-03.3 + SI-03.4 + SI-03.5
└── SI-03.6 — regras centrais de vídeo
    ├── SI-03.7 — depends on SI-03.6 (repositório e módulo)
    │   └── SI-03.8 — depends on SI-03.7 (upload iniciado)
    │       ├── SI-03.9 — depends on SI-03.8 (partes enviadas)
    │       └── SI-03.10 — depends on SI-03.5 + SI-03.8 (jobs e partes)
    │           └── SI-03.11 — depends on SI-03.10 (serviço de conclusão)
    ├── SI-03.13 — depends on SI-03.6 + SI-03.12 (repositório e leitura de mídia)
    │   └── SI-03.14 — depends on SI-03.5 + SI-03.13 (fila e processamento)
    └── SI-03.15 — depends on SI-03.4 + SI-03.6 (URLs assinadas e acesso)
        ├── SI-03.16 — depends on SI-03.15 (serviço e controller)
        └── SI-03.17 — depends on SI-03.15 (serviço e controller)

SI-03.11 + SI-03.14 + SI-03.16 + SI-03.17
└── SI-03.18 — fluxo completo
    └── SI-03.19 — contrato e documentação
```

Ordem linear: a própria numeração, de SI-03.1 a SI-03.19, respeita todas as dependências.

---

## Deliverables

- [ ] SI-03.1 — Subir Storage e Fila no Compose
- [ ] SI-03.2 — Configurar Bibliotecas e Variáveis de Ambiente
- [ ] SI-03.3 — Criar Entidade e Migration de Vídeos
- [ ] SI-03.4 — Integrar o Object Storage
- [ ] SI-03.5 — Publicar Jobs na Fila
- [ ] SI-03.6 — Criar as Regras Centrais de Vídeo
- [ ] SI-03.7 — Endpoint POST /videos
- [ ] SI-03.8 — Endpoint POST /videos/:publicId/upload/part-urls
- [ ] SI-03.9 — Endpoint GET /videos/:publicId/upload
- [ ] SI-03.10 — Implementar a Conclusão do Upload
- [ ] SI-03.11 — Endpoint POST /videos/:publicId/upload/complete
- [ ] SI-03.12 — Extrair Metadados e Thumbnail com FFmpeg
- [ ] SI-03.13 — Processar o Job de Vídeo
- [ ] SI-03.14 — Rodar o Worker em Container Próprio
- [ ] SI-03.15 — Endpoint GET /videos/:publicId
- [ ] SI-03.16 — Endpoint GET /videos/:publicId/stream
- [ ] SI-03.17 — Endpoint GET /videos/:publicId/download
- [ ] SI-03.18 — Validar o Fluxo Completo
- [ ] SI-03.19 — Atualizar Contrato e Documentação

**Entregáveis da fase:**

- [ ] Um arquivo de 10 GiB é enviado de verdade no ambiente local, até `ready`, com a API respondendo normalmente e sem crescimento de memória durante o envio (verificação manual)
- [ ] `storage`, `queue` e `video-worker` sobem com `docker compose up -d`, junto com a API
- [ ] SOLID, Clean Code e as regras de `.claude/rules/` conferidos no código de cada SI antes de marcá-lo como concluído
- [ ] `progress.md` atualizado a cada SI, com status e testes

**Full test suites:**

- [ ] Backend tests pass (`cd nestjs-project && docker compose exec nestjs-api npm test -- --runInBand`)
- [ ] E2E tests pass (`cd nestjs-project && docker compose exec nestjs-api npm run test:e2e -- --runInBand`)
- [ ] Type/compilation checks pass (`cd nestjs-project && docker compose exec nestjs-api npx tsc --noEmit`)
- [ ] Lint passes (`cd nestjs-project && docker compose exec nestjs-api npm run lint`)
- [ ] Project builds successfully (`cd nestjs-project && docker compose exec nestjs-api npm run build`)
