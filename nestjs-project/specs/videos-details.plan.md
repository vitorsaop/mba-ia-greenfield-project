---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.15
target_file: test/videos-details.e2e-spec.ts
---

# GET /videos/:publicId — Test Plan

## Application Overview

Entrega os dados públicos de um vídeo já processado a quem tiver o link, sem login, com uma URL temporária para a thumbnail.

## Test Scenarios

### 1. Consultar um vídeo pronto

**Setup:** `AppModule` real, com os pipes e filtros globais de `main.ts`; `beforeEach` com `cleanAllTables` e `throttlerStorage.storage.clear()`. Vídeo `ready` criado por `test/support/`: linha no banco e objetos gravados no MinIO por `ObjectStorage`, porque o worker não participa deste teste.

#### 1.1. dados-publicos-e-thumbnail-sem-token

**Covers AC:** #1, #2
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `GET /videos/:publicId` sem `Authorization`
    - expect: status `200` com `title`, `duration_seconds`, `width`, `height` e `file_size` iguais aos gravados
    - expect: `channel` com o `name` e o `nickname` do dono
  2. `GET` na `thumbnail_url`, sem `Authorization`
    - expect: status `200` com o mesmo conteúdo da imagem gravada

#### 1.2. nao-expoe-dados-internos

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `GET /videos/:publicId` sem `Authorization`
    - expect: os campos do corpo são exatamente `public_id`, `title`, `duration_seconds`, `width`, `height`, `file_size`, `thumbnail_url`, `channel` e `created_at`
    - expect: os campos de `channel` são exatamente `name` e `nickname`

### 2. Recusar vídeo indisponível

**Setup:** `AppModule` real, com os pipes e filtros globais de `main.ts`; `beforeEach` com `cleanAllTables` e `throttlerStorage.storage.clear()`.

#### 2.1. video-fora-de-ready

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. Para cada status `draft`, `processing` e `failed`, gravar um vídeo no banco e chamar `GET /videos/:publicId`
    - expect: status `409` com `error: "VIDEO_NOT_READY"`

#### 2.2. video-inexistente

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `GET /videos/:publicId` com o `publicId` `AAAAAAAAAAA`, que não existe
    - expect: status `404` com `error: "VIDEO_NOT_FOUND"`
