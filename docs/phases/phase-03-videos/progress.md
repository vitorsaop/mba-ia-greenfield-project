# phase-03-videos — Progress

**Status:** completed
**SIs:** 19/19 completed

### SI-03.1 — Subir Storage e Fila no Compose
- **Status:** completed
- **Tests:** no tests (infra; critérios de aceite conferidos nos containers)
- **Observations:**
  - A visibilidade padrão de cada fila (120 s na principal, 2 s na de teste) também foi definida em `docker/elasticmq.conf`, com os valores previstos no plano.
  - O volume do storage e a fila foram criados do zero nesta máquina, mas a subida a partir de um clone novo do repositório ainda não foi testada.

### SI-03.2 — Configurar Bibliotecas e Variáveis de Ambiente
- **Status:** completed
- **Tests:** 14 passing em `env.validation.integration-spec.ts`; suítes completas: 154 (unit + integration) e 52 (e2e) passing
- **Observations:**
  - A regra do heartbeat fica na raiz do schema (`assert`): aplicada à chave, o Joi não a verifica quando o heartbeat usa o valor padrão.
  - `AWS_REGION` ficou obrigatória, além das três variáveis citadas nos critérios, porque o SDK só falharia na primeira chamada.
  - `MAIL_FROM` do `.env.example` ganhou aspas em volta do valor inteiro: do jeito anterior, o `docker compose` recusava o arquivo copiado para `.env`.
  - Fora do escopo: o `npm install` aponta 108 vulnerabilidades (4 críticas) no conjunto de dependências; nenhuma aparece nas bibliotecas instaladas neste SI.

### SI-03.3 — Criar Entidade e Migration de Vídeos
- **Status:** completed
- **Tests:** 11 passing nos arquivos do SI (entidade, migrations e módulo); suítes completas: 163 (unit + integration) e 52 (e2e) passing
- **Observations:** 
  - `VideosModule` foi criado e registrado já neste SI, só com a entidade: `Channel` passou a apontar para `Video`, e a aplicação não iniciava sem o registro. O SI-03.6 completa o módulo.
  - O teste de migrations também reverte `CreateAuthTokens`, para manter a cobertura que já existia.

### SI-03.4 — Integrar o Object Storage
- **Status:** completed
- **Tests:** 15 passing nos arquivos do SI; suítes completas: 178 (unit + integration) e 52 (e2e) passing
- **Observations:** 
  - `listParts` encerra pela indicação `IsTruncated`: o MinIO devolve um marcador de próxima página até na última, e o paginador do SDK não parava.
  - Vulnerabilidades tratadas junto deste SI, a pedido: de 108 (4 críticas) para 21, todas moderadas. As altas vinham de motores de template que `@nestjs-modules/mailer` 2 instalava sem uso; a versão 3 não os instala.
  - As 21 restantes vêm de `glob` e `minimatch`, usados por TypeORM, Jest, Nest CLI e mailer, e ainda não têm versão compatível corrigida.

### SI-03.5 — Publicar Jobs na Fila
- **Status:** completed
- **Tests:** 11 passing nos arquivos do SI
- **Observations:** 
  - O cliente SQS desiste da conexão após 3 s: por padrão, o SDK não tem limite, e a conclusão do upload ficaria presa com a fila fora do ar.

### SI-03.6 — Criar as Regras Centrais de Vídeo
- **Status:** completed
- **Tests:** 55 passing nos arquivos de vídeos e canais
- **Observations:** 
  - `VideoDataModule`, previsto no SI-03.13, já nasceu aqui, para não mover o repositório de módulo depois.
  - A checagem de valor duplicado do PostgreSQL saiu de `ChannelsService` para `src/common/database/`, porque os vídeos usam a mesma regra.
  - `StorageModule` e `VideoQueueModule` entram em `VideosModule` com os primeiros serviços que os usam (SI-03.7 e SI-03.10).

### SI-03.7 — Endpoint POST /videos
- **Status:** completed
- **Tests:** 26 (unit + integration) e 6 (e2e) passing nos arquivos do SI
- **Observations:**
  - As funções de `test/support/` montam a aplicação, criam o usuário com token e iniciam o upload. O token é assinado pelo `JwtService` da própria aplicação, sem passar pelo login.
  - Os testes apagam do storage as partes e os arquivos dos vídeos que criaram.

### SI-03.8 — Endpoint POST /videos/:publicId/upload/part-urls
- **Status:** completed
- **Tests:** 16 (unit + integration) e 6 (e2e) passing nos arquivos do SI
- **Observations:** none

### SI-03.9 — Endpoint GET /videos/:publicId/upload
- **Status:** completed
- **Tests:** 24 (unit + integration) e 5 (e2e) passing nos arquivos do SI
- **Observations:** none

### SI-03.10 — Implementar a Conclusão do Upload
- **Status:** completed
- **Tests:** 18 (unit + integration) passing nos arquivos do SI
- **Observations:**
  - O teste de integração também cobre duas conclusões simultâneas do mesmo vídeo; rodou 6 vezes seguidas sem falhar.

### SI-03.11 — Endpoint POST /videos/:publicId/upload/complete
- **Status:** completed
- **Tests:** 5 (e2e) passing
- **Observations:** none

### SI-03.12 — Extrair Metadados e Thumbnail com FFmpeg
- **Status:** completed
- **Tests:** 28 (unit + integration) passing nos arquivos do SI
- **Observations:**
  - Quando a conexão com o storage cai no meio da leitura, o FFmpeg informa "arquivo inválido". O processador reconhece esse caso e o trata como erro passageiro.
  - A leitura do JSON do `ffprobe` ficou em `ffprobe-output.util.ts`, com teste próprio, e o erro de um subprocesso não leva a assinatura das URLs para os logs.
  - Fora do escopo: vídeo gravado com o celular em pé informa largura e altura do sensor (1920x1080, com indicação de rotação), então `width` e `height` saem trocados em relação à thumbnail. O plano não trata rotação.

### SI-03.13 — Processar o Job de Vídeo
- **Status:** completed
- **Tests:** 29 (unit + integration) e 5 (e2e) passing nos arquivos do SI e nos testes que ele alterou
- **Observations:**
  - As funções de teste passaram a montar qualquer módulo com serviços reais (`createFeatureTestModule`) e a limpar banco e storage juntas (`cleanVideos`).

### SI-03.14 — Rodar o Worker em Container Próprio
- **Status:** completed
- **Tests:** 15 (unit + integration) passing nos arquivos do SI e nos que ele alterou, e 1 (e2e) passing em `app.e2e-spec.ts`
- **Observations:**
  - O serviço `video-worker` chama o `node` direto, com `init: true`: com `npm run start:worker`, o `npm` recebia o SIGTERM e encerrava o worker sem esperar o job em andamento. O script continua no `package.json`.
  - Pausa de 1 s entre consultas à fila: sem ela, o `sqs-consumer` repetia a consulta cerca de 30 vezes por segundo com a fila fora do ar.
  - Conferido com containers reais: parada no meio de 30 jobs sem perder vídeo, dois workers dividindo 12 jobs (6 e 6), mensagem malformada descartada e três falhas em 363 s, com `PROCESSING_FAILED` e DLQ vazia.

### SI-03.15 — Endpoint GET /videos/:publicId
- **Status:** completed
- **Tests:** 3 (unit + integration) e 6 (e2e) passing
- **Observations:**
  - O vídeo `ready` dos testes é criado por `createReadyVideo`, em `src/test/videos.ts`, e não em `test/support/`, para servir também ao teste de integração.

### SI-03.16 — Endpoint GET /videos/:publicId/stream
- **Status:** completed
- **Tests:** 3 (integration) e 6 (e2e) passing
- **Observations:** none

### SI-03.17 — Endpoint GET /videos/:publicId/download
- **Status:** completed
- **Tests:** 4 (integration) e 6 (e2e) passing
- **Observations:** none

### SI-03.18 — Validar o Fluxo Completo
- **Status:** completed
- **Tests:** 3 (e2e) passing no fluxo completo, em duas rodadas; 10 (e2e) e 28 (unit + integration) passing nos testes que usam as funções alteradas
- **Observations:**
  - O vídeo do fluxo tem 84 MiB e é gerado pelo FFmpeg em cerca de 0,3 s, com ruído sem compressão com perda.

### SI-03.19 — Atualizar Contrato e Documentação
- **Status:** completed
- **Tests:** 17 (integration) passing
- **Observations:**
  - O diagrama também passou a mostrar que o navegador envia o arquivo direto ao storage; o plano só pedia a troca do "TBD".
  - O `nestjs-project/CLAUDE.md` ganhou os passos do `.env` e das migrations, que faltavam para um clone novo, e o `--runInBand` nos testes e2e.
  - Conferido em um clone novo e isolado: seguindo só o `CLAUDE.md`, um usuário se cadastrou, confirmou o e-mail, enviou um vídeo e o baixou igual ao original.
  - **Verificação final:** 328 (unit + integration) e 95 (e2e) passing; `tsc`, lint e build sem erros.
  - **Envio real de 10 GiB:** 160 partes em 57 s, `ready` em 1,8 s, download idêntico. A API respondeu às 229 consultas feitas no período (máxima de 21 ms) e ficou entre 193 e 198 MiB de memória, com um pico isolado de 248.
