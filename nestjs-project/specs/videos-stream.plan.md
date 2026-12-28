---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.16
target_file: test/videos-stream.e2e-spec.ts
---

# GET /videos/:publicId/stream — Test Plan

## Application Overview

Redireciona o player para uma URL temporária do storage, que atende leituras parciais. Assim o vídeo toca sem ser baixado inteiro e sem passar pela API.

## Test Scenarios

### 1. Assistir a um vídeo pronto

**Setup:** `AppModule` real, com os pipes e filtros globais de `main.ts`; `beforeEach` com `cleanAllTables` e `throttlerStorage.storage.clear()`. Vídeo `ready` criado por `test/support/`: linha no banco e objetos gravados no MinIO por `ObjectStorage`, porque o worker não participa deste teste. O arquivo gravado tem 4096 bytes aleatórios. O redirecionamento é seguido com `fetch`, porque o destino é o storage, e não a aplicação de teste.

#### 1.1. redireciona-para-o-storage

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `GET /videos/:publicId/stream` sem `Authorization` e sem seguir o redirecionamento
    - expect: status `302` com `Cache-Control: no-store`
    - expect: `Location` começa com o endereço de `S3_PUBLIC_ENDPOINT` e tem `X-Amz-Expires=14400` (4 horas)

#### 1.2. leitura-parcial

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `GET` no `Location` com `Range: bytes=0-1023`
    - expect: status `206`
    - expect: o corpo tem 1024 bytes, iguais aos primeiros 1024 do arquivo gravado

### 2. Recusar vídeo indisponível

**Setup:** `AppModule` real, com os pipes e filtros globais de `main.ts`; `beforeEach` com `cleanAllTables` e `throttlerStorage.storage.clear()`.

#### 2.1. video-fora-de-ready

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. Para cada status `draft`, `processing` e `failed`, gravar um vídeo no banco e chamar `GET /videos/:publicId/stream`
    - expect: status `409` com `error: "VIDEO_NOT_READY"`
    - expect: a resposta não tem cabeçalho `Location`

#### 2.2. video-inexistente

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `GET /videos/:publicId/stream` com o `publicId` `AAAAAAAAAAA`, que não existe
    - expect: status `404` com `error: "VIDEO_NOT_FOUND"`
