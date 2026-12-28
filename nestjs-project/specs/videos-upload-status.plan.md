---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.9
target_file: test/videos-upload-status.e2e-spec.ts
---

# GET /videos/:publicId/upload — Test Plan

## Application Overview

Mostra ao dono quais partes já chegaram ao storage e em que situação está o processamento. É o que permite retomar um envio interrompido e saber por que um vídeo falhou.

## Test Scenarios

### 1. Acompanhar o upload e o processamento

**Setup:** `AppModule` real, com os pipes e filtros globais de `main.ts`; `beforeEach` com `cleanAllTables` e `throttlerStorage.storage.clear()`. Usuário confirmado e com token, criado por `test/support/`.

#### 1.1. lista-so-as-partes-enviadas

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. Criar um rascunho de 2 partes (`file_size: 67108869`) e enviar só a parte 1, com 64 MiB, pela URL assinada
    - expect: o storage responde `200`
  2. `GET /videos/:publicId/upload`
    - expect: status `200` com `status: "draft"`, `failure_reason: null` e `part_count: 2`
    - expect: `uploaded_parts` igual a `[{ part_number: 1, size: 67108864 }]`

#### 1.2. video-que-falhou-informa-o-motivo

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. Gravar no banco um vídeo do usuário com status `failed` e `failure_reason: "INVALID_MEDIA"` e chamar `GET /videos/:publicId/upload`
    - expect: status `200` com `status: "failed"`, `failure_reason: "INVALID_MEDIA"` e `uploaded_parts: []`

#### 1.3. upload-expirado

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. Criar um rascunho, cancelar o upload dele no storage por `MultipartStorage.abort`, simulando o descarte das partes, e chamar `GET /videos/:publicId/upload`
    - expect: status `409` com `error: "UPLOAD_EXPIRED"`

### 2. Restringir ao dono

**Setup:** `AppModule` real, com os pipes e filtros globais de `main.ts`; `beforeEach` com `cleanAllTables` e `throttlerStorage.storage.clear()`. Usuário confirmado e com token, criado por `test/support/`. Segundo usuário confirmado, com canal próprio.

#### 2.1. somente-o-dono

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. O segundo usuário chama `GET /videos/:publicId/upload` do vídeo do primeiro
    - expect: status `403` com `error: "VIDEO_OWNERSHIP_REQUIRED"`
  2. A mesma chamada sem `Authorization`
    - expect: status `401`

#### 2.2. video-inexistente

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `GET /videos/:publicId/upload` com o `publicId` `AAAAAAAAAAA`, que não existe
    - expect: status `404` com `error: "VIDEO_NOT_FOUND"`
