# phase-03-videos — Progress

**Status:** in_progress
**SIs:** 2/19 completed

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
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.4 — Integrar o Object Storage
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.5 — Publicar Jobs na Fila
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.6 — Criar as Regras Centrais de Vídeo
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.7 — Endpoint POST /videos
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.8 — Endpoint POST /videos/:publicId/upload/part-urls
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.9 — Endpoint GET /videos/:publicId/upload
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.10 — Implementar a Conclusão do Upload
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.11 — Endpoint POST /videos/:publicId/upload/complete
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.12 — Extrair Metadados e Thumbnail com FFmpeg
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.13 — Processar o Job de Vídeo
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.14 — Rodar o Worker em Container Próprio
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.15 — Endpoint GET /videos/:publicId
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.16 — Endpoint GET /videos/:publicId/stream
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.17 — Endpoint GET /videos/:publicId/download
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.18 — Validar o Fluxo Completo
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.19 — Atualizar Contrato e Documentação
- **Status:** pending
- **Tests:** —
- **Observations:** none
