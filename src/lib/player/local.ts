import type { VideoPlayer } from "./types.ts";

// Plays a video file chosen by the user. The file is exposed to the page via a
// temporary blob: URL, so the app needs no file-system permission at all.
class LocalPlayer implements VideoPlayer {
  readonly kind = "local";
  readonly canChangeRate = true;

  private readonly video: HTMLVideoElement;
  private readonly objectUrl: string;

  constructor(video: HTMLVideoElement, objectUrl: string) {
    this.video = video;
    this.objectUrl = objectUrl;
  }

  getCurrentTime(): number {
    return this.video.currentTime;
  }

  getDuration(): number {
    const duration = this.video.duration;
    return Number.isFinite(duration) ? duration : 0;
  }

  isPaused(): boolean {
    return this.video.paused;
  }

  play(): void {
    void this.video.play();
  }

  pause(): void {
    this.video.pause();
  }

  seek(seconds: number): void {
    this.video.currentTime = seconds;
  }

  setPlaybackRate(rate: number): void {
    this.video.playbackRate = rate;
  }

  destroy(): void {
    disposeVideo(this.video, this.objectUrl);
  }
}

function disposeVideo(video: HTMLVideoElement, objectUrl: string): void {
  video.pause();
  video.removeAttribute("src");
  video.load();
  video.remove();
  URL.revokeObjectURL(objectUrl);
}

/** Creates a player for `file` inside `container`; resolves once metadata is loaded. */
export function createLocalPlayer(container: HTMLElement, file: File): Promise<VideoPlayer> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.className = "video-surface";
  video.preload = "auto";
  video.controls = false;
  video.src = objectUrl;
  container.appendChild(video);

  return new Promise((resolve, reject) => {
    const onLoaded = () => {
      video.removeEventListener("error", onError);
      resolve(new LocalPlayer(video, objectUrl));
    };
    const onError = () => {
      video.removeEventListener("loadedmetadata", onLoaded);
      disposeVideo(video, objectUrl);
      reject(new Error(`"${file.name}" could not be played. Try an MP4 (H.264) or WebM file.`));
    };
    video.addEventListener("loadedmetadata", onLoaded, { once: true });
    video.addEventListener("error", onError, { once: true });
  });
}
