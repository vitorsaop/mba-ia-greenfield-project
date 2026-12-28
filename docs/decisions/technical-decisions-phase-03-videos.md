---
scope_type: phase
related_phases: [3]
status: decided
date: 2026-12-27
scope_description: "Backend da Fase 03: fila de processamento, storage de objetos, upload de até 10GB, worker FFmpeg, ciclo de status, URL única, streaming e download."
---

# Technical Decisions — Phase 03: Upload e Processamento de Vídeos

_Subprojects in scope:_

- `nestjs-project/` — recebe o módulo de vídeos, o worker, a migration e os serviços novos no `compose.yaml`. Todos os TDs deste documento incidem aqui.
- `next-frontend/` — sem decisão aberta: a interface de vídeo está fora do escopo desta fase. TD-03 e TD-09 são `Cross-layer` porque fixam o contrato que o frontend vai consumir depois.

_Já definido, não reaberto aqui:_ o storage é compatível com S3, com MinIO no ambiente local e S3 em produção. Também valem as decisões das Fases 01 e 02 (configuração com `registerAs` + Joi, `class-validator`, envelope de erro, guard JWT global).

_Fontes:_ documentação oficial e context7, listadas ao final. Os itens marcados com **[testado]** foram verificados em containers temporários em 2026-12-27.

---

## TD-01: Tecnologia da Fila de Processamento

**Scope:** Backend

**Capability:** Serviço de processamento em segundo plano (filas)

**Context:** O plano do projeto deixa a fila como "TBD". A carga é de poucos jobs, longos e pesados: a mensagem leva só o identificador do vídeo e o estado fica no PostgreSQL. Importam mais a durabilidade, a reentrega quando o worker cai e o tratamento de falhas do que a vazão. A fila também precisa subir no Compose.

**Options:**

### Option A: SQS em container (ElasticMQ)
- O ElasticMQ roda no Compose e expõe a API do SQS. A aplicação usa `@aws-sdk/client-sqs` para publicar e `sqs-consumer` para consumir. Em produção, troca-se o endpoint pelo SQS real.
- **Pros:** Segue a mesma lógica do storage (MinIO local, S3 em produção), com o mesmo SDK. DLQ e limite de tentativas são configuração da fila **[testado]**. O `sqs-consumer` renova o prazo da mensagem durante jobs longos (`heartbeatInterval`). Imagem pequena, sem conta nem token.
- **Cons:** Não há módulo oficial do NestJS: a integração é escrita no projeto. O ElasticMQ guarda tudo em memória por padrão, e a persistência em disco precisa ser ativada. A entrega é "pelo menos uma vez", o que exige worker idempotente. Um job pode durar no máximo 12 horas.

### Option B: BullMQ + Redis
- Biblioteca de filas para Node.js sobre Redis, com o módulo oficial `@nestjs/bullmq` (a versão 11.0.5 aceita NestJS 11 e BullMQ 6).
- **Pros:** Melhor integração com o NestJS (`@Processor`, `WorkerHost`). Retentativas com backoff exponencial, progresso e renovação de lock já prontos. Menos código próprio.
- **Cons:** Adiciona o Redis só para a fila. A documentação exige `maxmemory-policy=noeviction` e recomenda ativar AOF para não perder jobs. Em produção, é mais um serviço com estado para operar. Um job travado também pode ser processado duas vezes.

### Option C: Fila no PostgreSQL (BullMQ 6 com backend Postgres, ou pg-boss)
- Os jobs ficam em tabelas do banco que já existe. O BullMQ 6 oferece esse backend desde julho de 2026; o pg-boss é dedicado a isso.
- **Pros:** Nenhum serviço novo. Com pg-boss, o job pode ser criado na mesma transação que grava o vídeo.
- **Cons:** Não sobe um serviço de fila no Compose, e o desafio exige fila real no Compose: há risco de reprovação. A documentação do BullMQ indica o Redis como backend mais testado. O pg-boss é publicado só como ESM, e a suíte Jest do projeto é CommonJS. Mistura carga de fila com o banco principal.

### Option D: RabbitMQ
- Broker AMQP dedicado, com exchanges, confirmação de entrega e dead-letter.
- **Pros:** Maduro, com roteamento flexível e painel de administração.
- **Cons:** O roteamento não tem uso aqui: há um produtor e um consumidor. O prazo padrão de confirmação é de 30 minutos e precisa ser ajustado para jobs longos. O `@golevelup/nestjs-rabbitmq` atual exige NestJS 11.1.24 ou superior, e o projeto está na 11.1.16.

**Recommendation:** **Option A (SQS em container, com ElasticMQ)** — mantém local e produção com a mesma API, como já acontece no storage, e traz DLQ sem introduzir o Redis. O custo é escrever a integração com o NestJS. A vantagem sobre a Option B é pequena: se a prioridade for menos código e integração pronta, BullMQ + Redis é uma escolha igualmente defensável.

_Sobre a imagem:_ o ElasticMQ foi preferido ao LocalStack, que desde março de 2026 exige conta e token para iniciar as versões atuais. Isso impediria o avaliador de subir o projeto direto.

**Decision:** A (SQS em container, com ElasticMQ)
**Libraries:** @aws-sdk/client-sqs, sqs-consumer

---

## TD-02: Origem da Imagem do MinIO

**Scope:** Repo-wide

**Capability:** Serviço de armazenamento de arquivos (vídeos e thumbnails)

**Context:** O MinIO é o storage definido, mas a forma de obtê-lo mudou. O repositório oficial foi arquivado e a edição comunitária passou a ser distribuída só como código-fonte. As imagens `minio/minio` e `quay.io/minio/minio` não podem mais ser baixadas **[testado]**. Um `compose.yaml` com `image: minio/minio` falharia em qualquer máquina sem a imagem em cache.

**Options:**

### Option A: Imagem da Chainguard, fixada por digest
- `cgr.dev/chainguard/minio` é a edição comunitária compilada e mantida pela Chainguard, com download gratuito. O digest garante que todos usem a mesma imagem.
- **Pros:** Sobe com um `docker compose up`, sem conta nem licença. Tem versões para amd64 e arm64. Multipart pré-assinado, CORS e resposta `206` funcionaram **[testado]**.
- **Cons:** Depende de um terceiro. Tags de versão específica não são públicas, apenas `latest` e `latest-dev`. Não foi confirmado por quanto tempo um digest antigo continua disponível.

### Option B: Compilar a partir do código-fonte
- Um Dockerfile no repositório compila o MinIO de uma versão fixa, caminho indicado no README oficial.
- **Pros:** Não depende de imagem de terceiros. Versão fixa e rastreável.
- **Cons:** O primeiro `docker compose up` fica bem mais lento e exige compilar um projeto Go. O código está arquivado, então correções de segurança não virão do projeto original. Este caminho não foi testado.

### Option C: MinIO AIStor Free
- Sucessor comercial, com plano gratuito para um único nó.
- **Pros:** Mantido pela própria MinIO.
- **Cons:** Exige um arquivo de licença para iniciar. Cada pessoa que clonar o projeto teria de obter a sua, inclusive quem for avaliar.

**Recommendation:** **Option A (Chainguard, por digest)** — é a única das três que sobe direto após o clone, sem licença e sem compilação. Se o digest deixar de existir, basta atualizá-lo no `compose.yaml`, e a Option B fica como plano de contingência.

**Decision:** A (Chainguard, por digest)

---

## TD-03: Estratégia de Upload de até 10GB

**Scope:** Cross-layer

**Capability:** Transversal — covers: "Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance", "Pré-cadastro automático do vídeo como rascunho ao iniciar o upload"

**Context:** O arquivo não pode ocupar a API durante o envio, e o plano do projeto pede retomada após queda de conexão. A sequência de chamadas afeta os dois lados: o backend autoriza e confirma, o cliente divide e envia. Um único `PUT` pré-assinado não atende, porque o S3 limita essa operação a 5 GB.

**Options:**

### Option A: Multipart pré-assinado, direto ao storage
- **Backend:** ao iniciar, cria o vídeo como rascunho, abre o multipart e entrega URLs assinadas por parte. Ao concluir, valida e fecha o multipart. **Cliente:** envia as partes ao storage, guarda o `ETag` de cada uma e chama a conclusão.
- **Pros:** Nenhum byte do vídeo passa pela API. Partes em paralelo e reenvio só da parte que falhou. A retomada usa a lista de partes já recebidas (`ListParts`) **[testado]**. Usa só o SDK da AWS e funciona igual em produção.
- **Cons:** O cliente é mais complexo. O storage precisa ser acessível ao navegador, com CORS expondo o `ETag`. Uploads abandonados precisam de expiração.

### Option B: Protocolo tus em um serviço dedicado (tusd)
- **Backend:** um container `tusd` recebe os bytes, grava no S3 e consulta a API por hooks HTTP para autorizar e avisar o término. **Cliente:** usa `tus-js-client`.
- **Pros:** Retomada padronizada pelo protocolo. Cliente pronto e mais simples. A API também fica fora do caminho dos bytes.
- **Cons:** Mais um serviço no Compose e em produção, por onde passa todo o tráfego de upload. A autorização fica dividida entre a API e os hooks.

### Option C: Protocolo tus dentro da API (`@tus/server` + `@tus/s3-store`)
- **Backend:** a própria API recebe os blocos e os repassa ao S3. **Cliente:** usa `tus-js-client`.
- **Pros:** Retomada padronizada, sem serviço adicional. Autenticação no mesmo processo.
- **Cons:** Os 10GB passam pela API e disputam rede e CPU com as demais requisições. Isso contraria o requisito da fase e se aproxima de um critério de reprovação automática. Os pacotes são só ESM.

**Recommendation:** **Option A (multipart pré-assinado)** — é a única em que os bytes vão direto do cliente ao storage, sem passar pela API nem por um serviço intermediário. O que se perde é a simplicidade do cliente tus.

Parâmetros propostos:

- **Limite:** 10 GiB. O tamanho declarado é validado no início, e o tamanho real é conferido na conclusão.
- **Partes de 64 MiB:** 10 GiB resultam em 160 partes, dentro dos limites do S3 (mínimo de 5 MiB por parte, até 10.000 partes).
- **URLs assinadas em lote:** o limite global atual é de 10 requisições por minuto, então pedir uma URL por requisição resultaria em `429`.
- **Validade:** 1 hora por URL, com possibilidade de pedir novas.
- **Uploads incompletos:** expiram em 24 horas, que é o padrão do MinIO. Em produção, a regra equivalente é `AbortIncompleteMultipartUpload`. Essa também é a janela para retomar um envio.

**Decision:** A (Multipart pré-assinado)
**Libraries:** @aws-sdk/client-s3, @aws-sdk/s3-request-presigner

---

## TD-04: Organização e Acesso ao Storage

**Scope:** Backend

**Capability:** Serviço de armazenamento de arquivos (vídeos e thumbnails)

**Context:** É preciso definir onde ficam vídeo e thumbnail e quem pode lê-los. Além disso, a URL assinada só vale para o host usado na assinatura: trocar o host resulta em `403` **[testado]**. A API acessa o storage pelo nome do serviço no Compose, mas o navegador não enxerga esse nome.

**Options:**

### Option A: Um bucket privado, com prefixo por vídeo
- Chaves `videos/{id}/original` e `videos/{id}/thumbnail.jpg`. Toda leitura externa usa URL assinada.
- **Pros:** Tudo de um vídeo fica junto, o que simplifica exclusão e diagnóstico. Uma única política de acesso. Nada fica público por engano.
- **Cons:** Toda thumbnail exige uma URL assinada, o que atrapalha o cache quando houver listagens.

### Option B: Dois buckets privados (vídeos e thumbnails)
- Um bucket por tipo de arquivo, ambos com URL assinada.
- **Pros:** Permite regras de retenção e classes de armazenamento diferentes por tipo.
- **Cons:** Duas configurações para manter. A separação por prefixo já permite regras de ciclo de vida distintas no S3.

### Option C: Bucket privado para vídeos e público para thumbnails
- As thumbnails são servidas por URL fixa, sem assinatura.
- **Pros:** URL estável, fácil de colocar em cache e em CDN.
- **Cons:** Expõe thumbnails de vídeos que ainda não foram publicados. A visibilidade só será definida na Fase 04.

**Recommendation:** **Option A (um bucket privado)** — evita expor conteúdo antes de existir regra de visibilidade. Se a listagem da Fase 07 pedir cache, migrar para a Option C afeta apenas as thumbnails.

Parâmetros propostos:

- **Dois endpoints:** um interno, com o nome do serviço no Compose, para API e worker; e um público, usado só para assinar URLs entregues ao cliente. No ambiente local, o público usa `localhost`, porque quem acessa está fora da rede Docker. Nos testes, que rodam no container, ele aponta para o serviço interno.
- **Nome original do arquivo:** fica no banco, nunca na chave do storage.

**Decision:** A (Um bucket privado, prefixo por vídeo)

---

## TD-05: Execução do Worker de Vídeo

**Scope:** Backend

**Capability:** Transversal — covers: "Serviço de processamento em segundo plano (filas)", "Processamento automático do vídeo após upload (extração de duração e metadados)"

**Context:** O processamento usa muita CPU e não pode competir com as requisições HTTP. A arquitetura prevê o worker como container próprio. Resta decidir como o código se organiza. A imagem atual não tem FFmpeg.

**Options:**

### Option A: Mesmo projeto, segundo ponto de entrada, container próprio
- Um segundo arquivo de inicialização usa `NestFactory.createApplicationContext`, sem servidor HTTP. O Compose sobe um serviço de worker com a mesma imagem e outro comando.
- **Pros:** Reaproveita entidades, configuração e serviços sem duplicar. API e worker são isolados e escalam separadamente. É o formato documentado pelo NestJS. Um único conjunto de testes.
- **Cons:** A imagem da API passa a carregar o FFmpeg. API e worker compartilham dependências e versão.

### Option B: Projeto Node separado
- Uma pasta própria no monorepo, com dependências e Dockerfile próprios.
- **Pros:** Imagens menores e específicas. Ciclos de versão independentes.
- **Cons:** Duplica entidade, configuração e acesso ao banco, ou exige criar um pacote compartilhado, que o repositório não tem hoje. Mais uma suíte de testes e lint.

### Option C: Consumidor dentro do processo da API
- O consumidor da fila roda junto do servidor HTTP e chama o FFmpeg como subprocesso.
- **Pros:** Mais simples: nenhum serviço novo.
- **Cons:** Processamento e requisições disputam CPU e memória no mesmo container. Reiniciar a API interrompe jobs. Contraria a arquitetura e o requisito de worker no Compose.

**Recommendation:** **Option A (mesmo projeto, container próprio)** — isola a carga sem duplicar o acesso ao banco. A imagem maior é aceitável, e o FFmpeg nela também permite testar o processamento real no container onde a suíte já roda. O pacote do Debian 12, base da imagem atual, é o FFmpeg 5.1.

**Decision:** A (Mesmo projeto, container próprio)

---

## TD-06: Extração de Metadados e Geração de Thumbnail

**Scope:** Backend

**Capability:** Transversal — covers: "Processamento automático do vídeo após upload (extração de duração e metadados)", "Geração automática de thumbnail a partir de um frame do vídeo"

**Context:** As ferramentas são `ffprobe` e `ffmpeg`, chamadas diretamente como subprocesso. O pacote `fluent-ffmpeg`, antes comum para isso, está marcado como descontinuado no npm. A decisão é como o worker lê um arquivo que pode ter 10GB. Depende de TD-05.

**Options:**

### Option A: Ler direto do storage por URL assinada
- `ffprobe` e `ffmpeg` recebem uma URL interna assinada e buscam por HTTP só os trechos necessários.
- **Pros:** Não ocupa disco e começa na hora. Num vídeo de 150 MB, o `ffprobe` leu 139 KB e a extração do frame leu 14 MB **[testado]**.
- **Cons:** Depende da rede durante o processamento. Arquivos com estrutura incomum podem exigir mais leitura. A URL assinada não pode aparecer nos logs.

### Option B: Baixar o arquivo inteiro para o disco do worker
- O worker copia o vídeo para uma pasta temporária, processa e apaga.
- **Pros:** Funciona com qualquer formato, sem depender de busca por HTTP. Várias leituras não geram novo tráfego.
- **Cons:** Transfere até 10GB para obter poucos dados. Exige disco para cada job simultâneo e limpeza garantida após falhas.

**Recommendation:** **Option A (leitura direta)** — esta fase só precisa de metadados e um frame, então baixar o arquivo inteiro seria desperdício. A Option B passaria a fazer sentido se uma fase futura incluísse transcodificação.

Parâmetros propostos:

- **Metadados:** duração, largura, altura, codecs, formato, bitrate e tamanho.
- **Thumbnail:** JPEG com até 1280 px de largura, extraído em 10% da duração, para evitar telas pretas de abertura.
- **Arquivo sem trilha de vídeo:** é erro definitivo (ver TD-08).
- **Tempo máximo por subprocesso:** obrigatório, para um arquivo malformado não prender o worker.

**Decision:** A (Leitura direta do storage)

---

## TD-07: Disparo do Processamento após o Upload

**Scope:** Backend

**Capability:** Processamento automático do vídeo após upload (extração de duração e metadados)

**Context:** Concluído o envio, algo precisa publicar o job. Banco e fila são sistemas distintos, sem transação comum. Se um gravar e o outro falhar, o vídeo pode ficar parado para sempre. Depende de TD-01 e TD-03.

**Options:**

### Option A: Endpoint de conclusão publica o job, com repetição segura
- O cliente chama a conclusão. A API fecha o multipart, publica o job e muda o status para `processing`. Se a publicação falhar, o vídeo continua `draft` e o cliente repete a chamada, que reconhece o arquivo já fechado.
- **Pros:** Sem tabela nem processo extra. O erro aparece para quem pode repetir a ação. A API valida dono e tamanho antes de publicar.
- **Cons:** Depende de o cliente chamar a conclusão. Repetições podem publicar o job duas vezes, então o worker precisa ser idempotente.

### Option B: Endpoint de conclusão com outbox transacional
- A API grava o status e o evento na mesma transação. Um processo separado lê os eventos e publica na fila.
- **Pros:** Garante que todo status gravado gere um job, mesmo com a fila fora do ar.
- **Cons:** Mais uma tabela e um processo de publicação para manter e testar. O worker continua precisando ser idempotente.

### Option C: Notificação de evento do bucket
- O próprio storage avisa quando o objeto é criado.
- **Pros:** Funciona mesmo que o cliente caia logo após fechar o upload.
- **Cons:** Alguém ainda precisa fechar o multipart. O S3 notifica o SQS diretamente, mas no MinIO o caminho seria outro, como um webhook: local e produção ficariam diferentes. A validação passaria a ocorrer depois do evento.

**Recommendation:** **Option A (endpoint de conclusão)** — com um único produtor e um cliente que pode repetir a chamada, o outbox acrescenta estrutura sem ganho proporcional. A Option B passa a valer se surgirem outros eventos que não possam se perder.

_Condição para funcionar:_ as mudanças de status são condicionais ao status atual. Assim, uma mensagem repetida ou uma API atrasada não faz um vídeo `ready` voltar para `processing`.

**Decision:** A (Endpoint de conclusão, repetível)

---

## TD-08: Ciclo de Status e Falhas no Processamento

**Scope:** Backend

**Capability:** Transversal — covers: "Pré-cadastro automático do vídeo como rascunho ao iniciar o upload", "Processamento automático do vídeo após upload (extração de duração e metadados)"

**Context:** O status fica no banco e é lido por API, worker e, depois, frontend. É preciso definir os estados e o que acontece quando o processamento falha. Há falhas passageiras (rede, storage fora do ar) e definitivas (arquivo corrompido). Depende de TD-01.

**Options:**

### Option A: Quatro estados, com retentativa automática para falhas passageiras
- `draft` → `processing` → `ready` ou `failed`. Falha passageira volta para a fila, até 3 tentativas. Falha definitiva vai direto para `failed`, com o motivo gravado.
- **Pros:** Corresponde ao ciclo pedido no desafio. Não repete trabalho inútil em arquivo corrompido. O usuário sempre vê um desfecho.
- **Cons:** Exige classificar os erros. Não distingue "enviando" de "envio abandonado", pois ambos são `draft`.

### Option B: Estados detalhados
- Acrescenta etapas como `uploading`, `uploaded` e `queued`.
- **Pros:** Mostra o progresso com mais precisão e facilita o diagnóstico.
- **Cons:** Mais transições para validar e testar. Como o envio vai direto ao storage, a API não observa parte desses estados. Nenhum requisito da fase usa essa distinção.

### Option C: Quatro estados, sem retentativa
- Qualquer erro leva a `failed`.
- **Pros:** Implementação mínima e comportamento previsível.
- **Cons:** Uma instabilidade momentânea obriga o usuário a reenviar até 10GB.

**Recommendation:** **Option A (quatro estados, com retentativa)** — cobre o ciclo exigido e evita que uma falha passageira custe um novo envio de 10GB.

Parâmetros propostos:

- **Após 3 tentativas:** a mensagem vai para a DLQ. O worker também consome a DLQ e marca o vídeo como `failed`. Isso cobre o caso em que o worker cai no meio do job e não consegue registrar o erro.
- **Reprocessar:** repetir o job sobrescreve a mesma thumbnail e os mesmos campos, sem duplicar nada.
- **Publicação é outra coisa:** `ready` significa "processado", não "publicado". O fluxo de publicação da Fase 04 deve usar um campo próprio.

**Decision:** A (Quatro estados, com retentativa)

---

## TD-09: Entrega do Streaming e do Download

**Scope:** Cross-layer

**Capability:** Transversal — covers: "Reprodução via streaming (sem necessidade de download completo)", "Download do vídeo pelo usuário"

**Context:** O player precisa pedir trechos do arquivo (`Range`, com resposta `206`) para começar a tocar e avançar sem baixar tudo. O diagrama de arquitetura prevê o frontend lendo direto do storage. A escolha afeta o backend, que autoriza ou transmite, e o cliente, que aponta o player para uma URL.

**Options:**

### Option A: Redirecionar para URL assinada do storage
- **Backend:** os endpoints de streaming e download verificam o acesso e respondem `302` para uma URL assinada. **Cliente:** aponta o player para o endpoint da API, que é estável.
- **Pros:** O storage responde ao `Range` com `206`, sem código próprio **[testado]**. A API não transmite vídeo. O download usa o mesmo mecanismo, com `Content-Disposition: attachment` e nome de arquivo **[testado]**.
- **Cons:** Quem tiver a URL assinada acessa o vídeo até ela expirar. Se expirar durante a reprodução, novos trechos são recusados e o player precisa voltar ao endpoint.

### Option B: API transmite os bytes
- **Backend:** lê o trecho no storage e o repassa com `206`. **Cliente:** aponta o player para a API.
- **Pros:** Controle de acesso a cada requisição. O storage não precisa ser público para leitura.
- **Cons:** Todo o tráfego de vídeo passa pela API, o mesmo problema evitado no upload. O tratamento de `Range` vira código próprio.

### Option C: HLS, com segmentos e múltiplas qualidades
- **Backend:** o worker converte o vídeo em segmentos e gera uma playlist. **Cliente:** usa um player compatível com HLS.
- **Pros:** Qualidade adaptada à conexão. Melhor experiência em redes instáveis.
- **Cons:** Exige transcodificar até 10GB por vídeo, com muito mais CPU e armazenamento. O requisito é apenas tocar sem download completo. O download do original continuaria precisando de outro caminho.

**Recommendation:** **Option A (redirecionamento para URL assinada)** — atende streaming e download com um só mecanismo e mantém a API fora do tráfego de vídeo. O custo é um controle de acesso menos imediato, limitado pela validade da URL.

Parâmetros propostos:

- **Validade:** 4 horas para streaming, para cobrir vídeos longos com pausas, e 1 hora para download. Um download já iniciado continua mesmo que a URL expire.
- **Vídeo que não está `ready`:** os dois endpoints respondem com erro de domínio, no envelope padrão.
- **Limitação:** sem transcodificação, o navegador só toca formatos que já suporta. Um arquivo em outro formato fica `ready` e pode ser baixado, mas talvez não toque.

**Decision:** A (Redirecionamento para URL assinada)

**Revisions:**

- 2026-12-27 — Os endpoints de vídeo (upload, consulta, streaming e download) usam um limite de requisições próprio, mais alto que o global de 10 por minuto; o valor é definido no plano. O limite das rotas de autenticação não muda. Rationale: o guard registrado em `phase-02-auth/TD-08` vale para a API inteira e causaria `429` em uso normal dos vídeos.

---

## TD-10: Identificador da URL Única

**Scope:** Backend

**Capability:** URL única por vídeo, sem conflito com outros vídeos

**Context:** O plano do projeto pede uma URL "curta e única que nunca conflite". As tabelas atuais usam UUID como chave primária. O identificador aparece nas URLs públicas e não deve mudar depois.

**Options:**

### Option A: Identificador curto aleatório, em coluna própria
- 11 caracteres seguros para URL, gerados com `crypto.randomBytes` (64 bits). Coluna com restrição `UNIQUE` e nova tentativa em caso de colisão. O UUID continua como chave primária.
- **Pros:** URL curta e impossível de adivinhar por sequência. O banco garante a unicidade. Sem dependência nova. O projeto já usa o mesmo padrão no nickname do canal.
- **Cons:** Uma coluna e um índice a mais. Exige tratar a colisão, ainda que rara.

### Option B: UUID da chave primária na URL
- A URL usa o próprio `id` do vídeo.
- **Pros:** Nada a implementar. Colisão desprezível.
- **Cons:** 36 caracteres não atendem ao requisito de URL curta. Expõe a chave interna.

### Option C: Número sequencial codificado (Sqids)
- Um contador do banco é convertido em texto curto.
- **Pros:** Curto e sem colisão por construção.
- **Cons:** A codificação é reversível: permite estimar a quantidade de vídeos e percorrer os vizinhos. Exige uma sequência adicional e uma dependência nova.

**Recommendation:** **Option A (curto e aleatório)** — é a única que atende a "curta" sem permitir enumeração, e a garantia de unicidade vem do banco, não da probabilidade. A biblioteca `nanoid` faria o mesmo, mas a versão atual é só ESM e não declara suporte ao Node 25 usado no container.

**Decision:** A (Curto e aleatório)

---

## TD-11: Quem Pode Assistir e Baixar nesta Fase

**Scope:** Backend

**Capability:** Transversal — covers: "Reprodução via streaming (sem necessidade de download completo)", "Download do vídeo pelo usuário"

**Context:** O projeto prevê que anônimos assistam livremente, mas a visibilidade (público ou não listado) e a publicação só chegam na Fase 04. Até lá, é preciso definir quem acessa um vídeo `ready`. A escolha define a matriz de autorização do plano. Iniciar e concluir um upload exige ser o dono em qualquer opção. Depende de TD-10.

**Options:**

### Option A: Qualquer pessoa com o link
- Streaming, download e consulta de um vídeo `ready` são públicos. Vídeos em outros estados só aparecem para o dono.
- **Pros:** Segue a regra geral do projeto de acesso anônimo. O player funciona sem enviar token, que a tag `<video>` não permite configurar. Não há listagem nesta fase, então só chega ao vídeo quem recebeu o link.
- **Cons:** Um vídeo processado fica acessível por link antes de o dono publicá-lo. A Fase 04 terá de restringir esse acesso.

### Option B: Somente o dono
- Todos os endpoints exigem autenticação e posse do vídeo.
- **Pros:** Nada é exposto antes de existir a publicação.
- **Cons:** A tag `<video>` não envia o cabeçalho `Authorization`, então o player precisaria de um caminho alternativo. As Fases 04 e 05 teriam de abrir o acesso depois.

**Recommendation:** **Option A (qualquer pessoa com o link)** — equivale ao "não listado" que a Fase 04 vai formalizar e segue o acesso anônimo já previsto. O risco é aceitável porque o identificador não pode ser adivinhado, mas a Fase 04 precisa tratar os vídeos que já existirem.

**Decision:** A (Qualquer pessoa com o link)

---

## Decisions Summary

| ID | Scope | Decision | Recommendation | Choice |
|----|-------|----------|---------------|--------|
| TD-01 | Backend | Tecnologia da Fila de Processamento | A (SQS em container, com ElasticMQ) | A (SQS em container, com ElasticMQ) |
| TD-02 | Repo-wide | Origem da Imagem do MinIO | A (Chainguard, por digest) | A (Chainguard, por digest) |
| TD-03 | Cross-layer | Estratégia de Upload de até 10GB | A (Multipart pré-assinado) | A (Multipart pré-assinado) |
| TD-04 | Backend | Organização e Acesso ao Storage | A (Um bucket privado, prefixo por vídeo) | A (Um bucket privado, prefixo por vídeo) |
| TD-05 | Backend | Execução do Worker de Vídeo | A (Mesmo projeto, container próprio) | A (Mesmo projeto, container próprio) |
| TD-06 | Backend | Extração de Metadados e Geração de Thumbnail | A (Leitura direta do storage) | A (Leitura direta do storage) |
| TD-07 | Backend | Disparo do Processamento após o Upload | A (Endpoint de conclusão, repetível) | A (Endpoint de conclusão, repetível) |
| TD-08 | Backend | Ciclo de Status e Falhas no Processamento | A (Quatro estados, com retentativa) | A (Quatro estados, com retentativa) |
| TD-09 | Cross-layer | Entrega do Streaming e do Download | A (Redirecionamento para URL assinada) | A (Redirecionamento para URL assinada) |
| TD-10 | Backend | Identificador da URL Única | A (Curto e aleatório) | A (Curto e aleatório) |
| TD-11 | Backend | Quem Pode Assistir e Baixar nesta Fase | A (Qualquer pessoa com o link) | A (Qualquer pessoa com o link) |

## Fontes

- **SQS:** [visibility timeout](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html), [entrega pelo menos uma vez](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/standard-queues-at-least-once-delivery.html), [ElasticMQ](https://github.com/softwaremill/elasticmq), [sqs-consumer](https://github.com/bbc/sqs-consumer), [token do LocalStack](https://docs.localstack.cloud/aws/getting-started/auth-token/)
- **Outras filas:** [BullMQ em produção](https://docs.bullmq.io/guide/going-to-production), [BullMQ com PostgreSQL](https://docs.bullmq.io/guide/postgresql), [filas no NestJS](https://docs.nestjs.com/techniques/queues), [pg-boss](https://github.com/timgit/pg-boss), [prazo de confirmação no RabbitMQ](https://www.rabbitmq.com/docs/consumers)
- **MinIO:** [repositório oficial](https://github.com/minio/minio), [configuração](https://github.com/minio/minio/blob/master/docs/config/README.md), [notificações](https://github.com/minio/minio/blob/master/docs/bucket/notifications/README.md), [imagem da Chainguard](https://images.chainguard.dev/directory/image/minio/overview), [instalação do AIStor](https://docs.min.io/aistor/installation/container/install)
- **S3:** [opções e limites de upload](https://docs.aws.amazon.com/AmazonS3/latest/userguide/upload-objects.html), [limites do multipart](https://docs.aws.amazon.com/AmazonS3/latest/userguide/qfacts.html), [URLs pré-assinadas](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html), [expiração de multipart incompleto](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpu-abort-incomplete-mpu-lifecycle-config.html), [GetObject e `Range`](https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html)
- **tus:** [tusd](https://github.com/tus/tusd), [tus-node-server](https://github.com/tus/tus-node-server)
- **Worker e identificador:** [aplicação standalone do NestJS](https://docs.nestjs.com/standalone-applications), [ffmpeg](https://ffmpeg.org/ffmpeg-all.html), [ffprobe](https://ffmpeg.org/ffprobe.html), [fluent-ffmpeg no npm](https://www.npmjs.com/package/fluent-ffmpeg), [nanoid](https://github.com/ai/nanoid), [Sqids](https://sqids.org/faq)
