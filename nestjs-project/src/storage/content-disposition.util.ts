const NOT_PRINTABLE_ASCII = /[^\x20-\x7e]/g;
const QUOTED_STRING_SPECIALS = /["\\]/g;
// encodeURIComponent mantém estes caracteres, mas a RFC 8187 não os permite.
const RFC8187_RESERVED = /['()*]/g;

const percentEncode = (char: string): string =>
  `%${char.charCodeAt(0).toString(16).toUpperCase()}`;

/**
 * Monta o cabeçalho de download com o nome original em UTF-8 (`filename*`)
 * e uma versão só com ASCII para clientes antigos (`filename`).
 */
export function buildAttachmentDisposition(fileName: string): string {
  const fallback = fileName
    .replace(NOT_PRINTABLE_ASCII, '_')
    .replace(QUOTED_STRING_SPECIALS, '_');
  const encoded = encodeURIComponent(fileName).replace(
    RFC8187_RESERVED,
    percentEncode,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
