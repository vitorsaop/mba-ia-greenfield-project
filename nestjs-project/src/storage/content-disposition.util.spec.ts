import { buildAttachmentDisposition } from './content-disposition.util';

describe('buildAttachmentDisposition', () => {
  it('should keep a simple name as is', () => {
    expect(buildAttachmentDisposition('video.mp4')).toBe(
      `attachment; filename="video.mp4"; filename*=UTF-8''video.mp4`,
    );
  });

  it('should keep accents and quotes in the encoded name', () => {
    expect(buildAttachmentDisposition('férias "2026".mp4')).toBe(
      `attachment; filename="f_rias _2026_.mp4"; filename*=UTF-8''f%C3%A9rias%20%222026%22.mp4`,
    );
  });

  it('should not let line breaks or backslashes reach the header', () => {
    const header = buildAttachmentDisposition('a\r\nX-Injected: 1\\.mp4');

    expect(header).not.toMatch(/[\r\n\\]/);
    expect(header).toContain('filename="a__X-Injected: 1_.mp4"');
  });

  it('should encode the characters reserved by the extended format', () => {
    expect(buildAttachmentDisposition("it's (1)*.mp4")).toContain(
      `filename*=UTF-8''it%27s%20%281%29%2A.mp4`,
    );
  });
});
