import { randomBytes } from 'node:crypto';

const PUBLIC_ID_BYTES = 8;

/** Código de 11 caracteres que pode ir na URL sem codificação. */
export function generatePublicId(): string {
  return randomBytes(PUBLIC_ID_BYTES).toString('base64url');
}
