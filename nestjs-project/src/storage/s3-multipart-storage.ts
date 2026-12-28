import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  NoSuchUpload,
  paginateListParts,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import storageConfig from '../config/storage.config';
import {
  MultipartStorage,
  type MultipartUpload,
  type UploadedPart,
  UploadNotFoundError,
} from './multipart-storage';
import { S3_INTERNAL_CLIENT, S3_PUBLIC_CLIENT } from './storage.constants';

@Injectable()
export class S3MultipartStorage extends MultipartStorage {
  private readonly bucket: string;

  constructor(
    @Inject(S3_INTERNAL_CLIENT) private readonly internalClient: S3Client,
    @Inject(S3_PUBLIC_CLIENT) private readonly publicClient: S3Client,
    @Inject(storageConfig.KEY) config: ConfigType<typeof storageConfig>,
  ) {
    super();
    this.bucket = config.bucket;
  }

  async start(key: string, contentType: string): Promise<string> {
    const { UploadId } = await this.internalClient.send(
      new CreateMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: contentType,
      }),
    );
    if (!UploadId) {
      throw new Error('Storage did not return an upload id');
    }
    return UploadId;
  }

  async signPartUrl(
    upload: MultipartUpload,
    partNumber: number,
    expiresInSeconds: number,
  ): Promise<string> {
    return getSignedUrl(
      this.publicClient,
      new UploadPartCommand({
        ...this.toInput(upload),
        PartNumber: partNumber,
      }),
      { expiresIn: expiresInSeconds },
    );
  }

  async listParts(upload: MultipartUpload): Promise<UploadedPart[]> {
    return this.requireUpload(async () => {
      const parts: UploadedPart[] = [];
      const pages = paginateListParts(
        { client: this.internalClient },
        this.toInput(upload),
      );
      for await (const page of pages) {
        for (const part of page.Parts ?? []) {
          parts.push({
            partNumber: part.PartNumber!,
            size: part.Size!,
            etag: part.ETag!,
          });
        }
        // O MinIO devolve um marcador de próxima página até na última, e o
        // paginador recomeçaria a listagem sem parar.
        if (!page.IsTruncated) break;
      }
      return parts;
    });
  }

  async complete(
    upload: MultipartUpload,
    parts: UploadedPart[],
  ): Promise<void> {
    await this.requireUpload(() =>
      this.internalClient.send(
        new CompleteMultipartUploadCommand({
          ...this.toInput(upload),
          MultipartUpload: {
            Parts: parts.map(({ partNumber, etag }) => ({
              PartNumber: partNumber,
              ETag: etag,
            })),
          },
        }),
      ),
    );
  }

  async abort(upload: MultipartUpload): Promise<void> {
    await this.requireUpload(() =>
      this.internalClient.send(
        new AbortMultipartUploadCommand(this.toInput(upload)),
      ),
    );
  }

  private toInput({ key, uploadId }: MultipartUpload) {
    return { Bucket: this.bucket, Key: key, UploadId: uploadId };
  }

  private async requireUpload<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof NoSuchUpload) {
        throw new UploadNotFoundError({ cause: error });
      }
      throw error;
    }
  }
}
