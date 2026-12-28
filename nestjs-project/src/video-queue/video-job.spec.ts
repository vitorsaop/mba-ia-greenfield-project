import {
  InvalidVideoJobError,
  parseVideoJob,
  serializeVideoJob,
} from './video-job';

const job = { videoId: '7f1f7a52-1c0e-4b52-9d6b-6a4f0f0f3a11' };

describe('VideoJob payload', () => {
  it('should read back a serialized job', () => {
    expect(parseVideoJob(serializeVideoJob(job))).toEqual(job);
  });

  it('should ignore unknown fields', () => {
    expect(parseVideoJob(JSON.stringify({ ...job, extra: 1 }))).toEqual(job);
  });

  it.each([
    ['no body', undefined],
    ['invalid JSON', '{'],
    ['null', 'null'],
    ['a missing videoId', '{}'],
    ['a videoId that is not a UUID', '{"videoId":"1"}'],
  ])('should reject %s', (_case, body) => {
    expect(() => parseVideoJob(body)).toThrow(InvalidVideoJobError);
  });
});
