---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.17
target_file: test/videos-download.e2e-spec.ts
---

# GET /videos/:publicId/download — Test Plan

## Application Overview

Redireciona para uma URL temporária do storage que baixa o arquivo original com o nome com que foi enviado.

## Test Scenarios

### 1. Baixar um vídeo pronto

**Setup:** `AppModule` real, com os pipes e filtros globais de `main.ts`; `beforeEach` com `cleanAllTables` e `throttlerStorage.storage.clear()`. Vídeo `ready` criado por `test/support/`: linha no banco e objetos gravados no MinIO por `ObjectStorage`, porque o worker não participa deste teste. O vídeo tem `file_name: "férias 2026.mp4"`. O redirecionamento é seguido com `fetch`, porque o destino é o storage, e não a aplicação de teste.

#### 1.1. baixa-com-o-nome-original

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `GET /videos/:publicId/download` sem `Authorization` e sem seguir o redirecionamento
    - expect: status `302` com `Cache-Control: no-store`
    - expect: `Location` tem `X-Amz-Expires=3600` (1 hora)
  2. `GET` no `Location`
    - expect: status `200` com `Content-Disposition` do tipo `attachment`
    - expect: o nome decodificado do cabeçalho é `férias 2026.mp4`

#### 1.2. conteudo-igual-ao-enviado

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `GET /videos/:publicId/download`, seguindo o `Location`
    - expect: os bytes baixados são iguais aos do arquivo gravado

### 2. Recusar vídeo indisponível

**Setup:** `AppModule` real, com os pipes e filtros globais de `main.ts`; `beforeEach` com `cleanAllTables` e `throttlerStorage.storage.clear()`.

#### 2.1. video-fora-de-ready

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. Para cada status `draft`, `processing` e `failed`, gravar um vídeo no banco e chamar `GET /videos/:publicId/download`
    - expect: status `409` com `error: "VIDEO_NOT_READY"`
    - expect: a resposta não tem cabeçalho `Location`

#### 2.2. video-inexistente

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `GET /videos/:publicId/download` com o `publicId` `AAAAAAAAAAA`, que não existe
    - expect: status `404` com `error: "VIDEO_NOT_FOUND"`
