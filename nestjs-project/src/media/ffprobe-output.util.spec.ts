import { parseProbeOutput } from './ffprobe-output.util';
import { InvalidMediaError } from './media-processor';

const VIDEO = {
  codec_type: 'video',
  codec_name: 'h264',
  width: 1920,
  height: 1080,
};

describe('parseProbeOutput', () => {
  it('should use null for what the file does not inform', () => {
    const json = JSON.stringify({ streams: [VIDEO], format: {} });

    expect(parseProbeOutput(json)).toEqual({
      durationSeconds: null,
      width: 1920,
      height: 1080,
      videoCodec: 'h264',
      audioCodec: null,
      containerFormat: null,
      bitRate: null,
    });
  });

  it('should skip the album cover when looking for the video', () => {
    const cover = {
      codec_type: 'video',
      codec_name: 'mjpeg',
      width: 600,
      height: 600,
      disposition: { attached_pic: 1 },
    };

    const metadata = parseProbeOutput(
      JSON.stringify({ streams: [cover, VIDEO] }),
    );

    expect(metadata.videoCodec).toBe('h264');
  });

  it.each([
    ['without streams', {}],
    ['with a video of unknown size', { streams: [{ codec_type: 'video' }] }],
  ])('should refuse a file %s', (_case, output) => {
    expect(() => parseProbeOutput(JSON.stringify(output))).toThrow(
      InvalidMediaError,
    );
  });
});
