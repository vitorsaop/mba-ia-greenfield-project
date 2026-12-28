---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.11
target_file: test/videos-upload-complete.e2e-spec.ts
---

# POST /videos/:publicId/upload/complete — Test Plan

## Application Overview

O dono avisa que terminou o envio. A API confere as partes, fecha o arquivo no storage, muda o vídeo para `processing` e publica o job. A chamada pode ser repetida com segurança.

## Test Scenarios

### 1. Concluir o upload

**Setup:** `AppModule` real, com os pipes e filtros globais de `main.ts`; `beforeEach` com `cleanAllTables` e `throttlerStorage.storage.clear()`. Fila `video-processing-test` esvaziada antes de cada teste pelas funções de `src/test/video-queue.ts`. Usuário confirmado e com token, criado por `test/support/`.

#### 1.1. upload-integro-vai-para-processamento

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. Criar um rascunho de 1 parte, enviar a parte pela URL assinada e chamar `POST /videos/:publicId/upload/complete`
    - expect: status `202` com o `public_id` e `status: "processing"`
  2. Buscar o vídeo no banco e ler a fila de teste
    - expect: o vídeo está `processing`
    - expect: há uma mensagem com o `id` interno do vídeo em `videoId`

#### 1.2. parte-faltando

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. Criar um rascunho de 2 partes (`file_size: 67108869`), enviar só a parte 2, de 5 bytes, e chamar `POST /videos/:publicId/upload/complete`
    - expect: status `409` com `error: "UPLOAD_INCOMPLETE"`
  2. Buscar o vídeo no banco e ler a fila de teste
    - expect: o vídeo continua `draft`
    - expect: a fila está vazia

#### 1.3. conclusao-repetida

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. Concluir um upload íntegro e chamar `POST /videos/:publicId/upload/complete` de novo
    - expect: as duas chamadas respondem `202` com `status: "processing"`

### 2. Restringir ao dono

**Setup:** `AppModule` real, com os pipes e filtros globais de `main.ts`; `beforeEach` com `cleanAllTables` e `throttlerStorage.storage.clear()`. Usuário confirmado e com token, criado por `test/support/`. Segundo usuário confirmado, com canal próprio.

#### 2.1. somente-o-dono

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. O segundo usuário chama `POST /videos/:publicId/upload/complete` do vídeo do primeiro
    - expect: status `403` com `error: "VIDEO_OWNERSHIP_REQUIRED"`
    - expect: o vídeo continua `draft`

#### 2.2. exige-token

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `POST /videos/:publicId/upload/complete` sem `Authorization`
    - expect: status `401`
    - expect: o vídeo continua `draft`
