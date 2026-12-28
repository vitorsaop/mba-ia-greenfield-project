---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.8
target_file: test/videos-upload-part-urls.e2e-spec.ts
---

# POST /videos/:publicId/upload/part-urls — Test Plan

## Application Overview

Entrega ao dono do vídeo, em lote, as URLs assinadas com que o cliente envia cada parte direto ao storage. O conteúdo do arquivo não passa pela API.

## Test Scenarios

### 1. Obter URLs para enviar as partes

**Setup:** `AppModule` real, com os pipes e filtros globais de `main.ts`; `beforeEach` com `cleanAllTables` e `throttlerStorage.storage.clear()`. Usuário confirmado e com token, criado por `test/support/`. Rascunho de 2 partes criado por `POST /videos` com `file_size: 67108869` (64 MiB + 5 bytes).

#### 1.1. urls-aceitam-envio-direto-ao-storage

**Covers AC:** #1, #2
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `POST /videos/:publicId/upload/part-urls` com `part_numbers: [1, 2]`
    - expect: status `200` com `expires_in: 3600`
    - expect: `parts` com os números 1 e 2, cada um com sua `url`
  2. `PUT` de 5 bytes na `url` da parte 2, sem `Authorization`
    - expect: o storage responde `200` com o cabeçalho `ETag`

#### 1.2. numero-de-parte-fora-do-intervalo

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `POST /videos/:publicId/upload/part-urls` com `part_numbers: [1, 3]`
    - expect: status `400` com `error: "INVALID_PART_NUMBER"`

#### 1.3. lista-de-partes-invalida

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `POST /videos/:publicId/upload/part-urls` com os números de 1 a 51
    - expect: status `400` com `error: "VALIDATION_ERROR"`
  2. `POST /videos/:publicId/upload/part-urls` com `part_numbers: [1, 1]`
    - expect: status `400` com `error: "VALIDATION_ERROR"`

### 2. Restringir ao dono e ao rascunho

**Setup:** `AppModule` real, com os pipes e filtros globais de `main.ts`; `beforeEach` com `cleanAllTables` e `throttlerStorage.storage.clear()`. Usuário confirmado e com token, criado por `test/support/`. Segundo usuário confirmado, com canal próprio.

#### 2.1. somente-o-dono

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. O segundo usuário chama `POST /videos/:publicId/upload/part-urls` do vídeo do primeiro
    - expect: status `403` com `error: "VIDEO_OWNERSHIP_REQUIRED"`
  2. A mesma chamada sem `Authorization`
    - expect: status `401`

#### 2.2. upload-ja-concluido

**Covers AC:** #6
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. Mudar o vídeo para `processing` direto no banco e chamar `POST /videos/:publicId/upload/part-urls` como dono
    - expect: status `409` com `error: "UPLOAD_ALREADY_COMPLETED"`
