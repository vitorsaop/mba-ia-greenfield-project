import { countParts, splitIntoParts } from './file-parts.util';
import { MAX_FILE_SIZE, PART_SIZE } from './videos.constants';

describe('file parts', () => {
  it.each([
    [1, 1],
    [PART_SIZE, 1],
    [PART_SIZE + 1, 2],
    [MAX_FILE_SIZE, 160],
  ])('should split %d bytes into %d part(s)', (fileSize, count) => {
    expect(countParts(fileSize)).toBe(count);
  });

  it('should leave the remainder to the last part', () => {
    expect(splitIntoParts(PART_SIZE + 5)).toEqual([
      { partNumber: 1, size: PART_SIZE },
      { partNumber: 2, size: 5 },
    ]);
  });

  it('should give the last part the full size when the split is exact', () => {
    expect(splitIntoParts(2 * PART_SIZE).map(({ size }) => size)).toEqual([
      PART_SIZE,
      PART_SIZE,
    ]);
  });
});
