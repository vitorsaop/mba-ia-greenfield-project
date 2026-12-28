import { PART_SIZE } from './videos.constants';

export interface FilePart {
  partNumber: number;
  size: number;
}

export function countParts(fileSize: number): number {
  return Math.ceil(fileSize / PART_SIZE);
}

/** Partes em que o cliente deve dividir o arquivo, na ordem de envio. */
export function splitIntoParts(fileSize: number): FilePart[] {
  return Array.from({ length: countParts(fileSize) }, (_, index) => ({
    partNumber: index + 1,
    size: Math.min(PART_SIZE, fileSize - index * PART_SIZE),
  }));
}
