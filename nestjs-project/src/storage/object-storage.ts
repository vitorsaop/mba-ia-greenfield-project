export interface PublicUrlOptions {
  expiresInSeconds: number;
  /** Quando informado, o navegador baixa o arquivo com este nome. */
  downloadFileName?: string;
}

export abstract class ObjectStorage {
  /** Tamanho em bytes, ou nulo se o objeto não existe. */
  abstract getSize(key: string): Promise<number | null>;

  abstract put(key: string, body: Buffer, contentType: string): Promise<void>;

  /** URL para quem está na rede interna, como o worker. */
  abstract signInternalUrl(
    key: string,
    expiresInSeconds: number,
  ): Promise<string>;

  /** URL para entregar ao cliente. */
  abstract signPublicUrl(
    key: string,
    options: PublicUrlOptions,
  ): Promise<string>;
}
