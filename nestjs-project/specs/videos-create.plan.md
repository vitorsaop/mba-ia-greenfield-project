---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.7
target_file: test/videos-create.e2e-spec.ts
---

# POST /videos — Test Plan

## Application Overview

Pré-cadastra o vídeo como rascunho no canal do usuário autenticado e inicia o upload em partes no storage. Devolve o `public_id` e em quantas partes de 64 MiB o cliente deve dividir o arquivo.

## Test Scenarios

### 1. Iniciar o upload

**Setup:** `AppModule` real, com os pipes e filtros globais de `main.ts`; `beforeEach` com `cleanAllTables` e `throttlerStorage.storage.clear()`. Usuário confirmado e com token, criado por `test/support/`. As funções de `test/support/` nascem neste SI (aplicação de teste e usuário com token) e são reaproveitadas pelos demais testes de vídeo.

#### 1.1. cria-rascunho-no-canal-do-usuario

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `POST /videos` com `file_name: "ferias.mp4"`, `file_size: 1048576`, `content_type: "video/mp4"` e `title: "Férias"`
    - expect: status `201`
    - expect: corpo com `public_id` de 11 caracteres, `title: "Férias"`, `status: "draft"`, `part_size: 67108864` e `part_count: 1`
  2. Buscar o vídeo no banco pelo `public_id`
    - expect: status `draft`, com o `channel_id` do canal do usuário do token

#### 1.2. titulo-padrao-vem-do-nome-do-arquivo

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `POST /videos` com `file_name: "minhas.ferias.mp4"` e sem `title`
    - expect: status `201` com `title: "minhas.ferias"`

### 2. Validar os dados do arquivo

**Setup:** `AppModule` real, com os pipes e filtros globais de `main.ts`; `beforeEach` com `cleanAllTables` e `throttlerStorage.storage.clear()`. Usuário confirmado e com token, criado por `test/support/`.

#### 2.1. limite-de-10-gib

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `POST /videos` com `file_size: 10737418240`
    - expect: status `201` com `part_count: 160`
  2. `POST /videos` com `file_size: 10737418241`
    - expect: status `400` com `error: "VALIDATION_ERROR"`
    - expect: nenhum vídeo a mais no banco

#### 2.2. recusa-tipo-que-nao-e-video

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `POST /videos` com `content_type: "text/html"`
    - expect: status `400` com `error: "VALIDATION_ERROR"`
    - expect: nenhum vídeo no banco

### 3. Proteger a rota

**Setup:** `AppModule` real, com os pipes e filtros globais de `main.ts`; `beforeEach` com `cleanAllTables` e `throttlerStorage.storage.clear()`. Usuário confirmado e com token, criado por `test/support/`.

#### 3.1. exige-token

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `POST /videos` com corpo válido e sem `Authorization`
    - expect: status `401`
    - expect: nenhum vídeo no banco

#### 3.2. limite-proprio-de-requisicoes

**Covers AC:** #6
**Source:** auto
**Last sync:** 2026-12-27T23:39:57Z

**Steps:**
  1. `POST /videos` com corpo válido, seguido de 119 chamadas com corpo inválido, que contam no limite sem abrir uploads no storage
    - expect: a primeira responde `201` e as outras 119, `400`; nenhuma responde `429`
  2. `POST /videos` pela 121ª vez no mesmo minuto
    - expect: status `429`
  3. `POST /auth/forgot-password` 11 vezes seguidas
    - expect: as 10 primeiras respondem `204` e a 11ª, `429`
