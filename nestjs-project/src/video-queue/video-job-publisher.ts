export abstract class VideoJobPublisher {
  abstract publish(videoId: string): Promise<void>;
}
