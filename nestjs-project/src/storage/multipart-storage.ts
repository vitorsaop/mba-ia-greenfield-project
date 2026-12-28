export interface MultipartUpload {
  key: string;
  uploadId: string;
}

export interface UploadedPart {
  partNumber: number;
  size: number;
  etag: string;
}

/** O upload não existe no storage: foi concluído, cancelado ou expirou. */
export class UploadNotFoundError extends Error {
  constructor(options?: ErrorOptions) {
    super('Multipart upload not found', options);
    this.name = 'UploadNotFoundError';
  }
}

export abstract class MultipartStorage {
  abstract start(key: string, contentType: string): Promise<string>;

  abstract signPartUrl(
    upload: MultipartUpload,
    partNumber: number,
    expiresInSeconds: number,
  ): Promise<string>;

  abstract listParts(upload: MultipartUpload): Promise<UploadedPart[]>;

  abstract complete(
    upload: MultipartUpload,
    parts: UploadedPart[],
  ): Promise<void>;

  abstract abort(upload: MultipartUpload): Promise<void>;
}
