import { generatePublicId } from './public-id.util';

describe('generatePublicId', () => {
  const ids = Array.from({ length: 1000 }, generatePublicId);

  it('should generate 11 URL-safe characters', () => {
    for (const id of ids) {
      expect(id).toMatch(/^[A-Za-z0-9_-]{11}$/);
    }
  });

  it('should generate a different id each time', () => {
    expect(new Set(ids).size).toBe(ids.length);
  });
});
