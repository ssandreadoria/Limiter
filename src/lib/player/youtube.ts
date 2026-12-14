/// <reference types="youtube" />
import type { VideoPlayer } from "./types.ts";

declare global {
  interface Window {
    YT?: typeof YT;
    onYouTubeIframeAPIReady?: () => void;
  }
}

// YouTube video IDs are always 11 characters from this set.
const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const API_URL = "https://www.youtube.com/iframe_api";
// The privacy-enhanced domain: no tracking cookies until playback.
const PLAYER_HOST = "https://www.youtube-nocookie.com";
// How far ahead of the last reported position we may estimate during playback.
const MAX_EXTRAPOLATION = 0.5;

/**
 * Extracts the video ID from a YouTube link (or a bare ID). Only the validated
 * ID is ever used afterwards, never the raw text the user typed.
 */
export function parseYouTubeId(input: string): string | null {
  const text = input.trim();
  if (VIDEO_ID_PATTERN.test(text)) return text;

  let url: URL;
  try {
    url = new URL(text.includes("://") ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;

  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") {
    id = url.pathname.split("/")[1] ?? null;
  } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") {
      id = url.searchParams.get("v");
    } else {
      id = /^\/(?:embed|shorts|live|v)\/([^/]+)/.exec(url.pathname)?.[1] ?? null;
    }
  }
  return id && VIDEO_ID_PATTERN.test(id) ? id : null;
}

let apiPromise: Promise<typeof YT> | null = null;

/** Loads YouTube's official IFrame Player API script once. */
function loadApi(): Promise<typeof YT> {
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    if (window.YT?.Player) {
      resolve(window.YT);
      return;
    }
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!);
    const script = document.createElement("script");
    script.src = API_URL;
    script.onerror = () => {
      script.remove();
      apiPromise = null; // allow a retry later
      reject(new Error("Could not load the YouTube player. Check your internet connection."));
    };
    document.head.appendChild(script);
  });
  return apiPromise;
}

function describeError(code: number): string {
  switch (code) {
    case 2:
      return "YouTube rejected the video ID.";
    case 5:
      return "This video cannot be played in an embedded player.";
    case 100:
      return "Video not found. It may have been removed or set to private.";
    case 101:
    case 150:
      return "The owner of this video does not allow playback outside YouTube.";
    default:
      return `The YouTube player reported an error (code ${code}).`;
  }
}

class YouTubePlayer implements VideoPlayer {
  readonly kind = "youtube";
  readonly canChangeRate = true;
  private rate = 1;
  // YouTube only reports the position a few times per second. To keep the
  // display smooth during playback we extrapolate from the last report.
  private lastReported = -1;
  private lastReportedAt = 0;

  private readonly player: YT.Player;
  private readonly wrapper: HTMLElement;

  constructor(player: YT.Player, wrapper: HTMLElement) {
    this.player = player;
    this.wrapper = wrapper;
  }

  getCurrentTime(): number {
    const reported = this.player.getCurrentTime() ?? 0;
    const now = performance.now();
    if (reported !== this.lastReported) {
      this.lastReported = reported;
      this.lastReportedAt = now;
      return reported;
    }
    if (this.isPaused()) return reported;
    const elapsed = Math.min(((now - this.lastReportedAt) / 1000) * this.rate, MAX_EXTRAPOLATION);
    return Math.min(reported + elapsed, this.getDuration());
  }

  getDuration(): number {
    return this.player.getDuration() ?? 0;
  }

  isPaused(): boolean {
    return this.player.getPlayerState() !== YT.PlayerState.PLAYING;
  }

  play(): void {
    this.player.playVideo();
  }

  pause(): void {
    this.player.pauseVideo();
  }

  seek(seconds: number, final = true): void {
    this.player.seekTo(seconds, final);
    this.lastReported = -1;
  }

  setPlaybackRate(rate: number): void {
    this.rate = rate;
    this.player.setPlaybackRate(rate);
  }

  destroy(): void {
    this.player.destroy();
    this.wrapper.remove();
  }
}

/**
 * Creates a YouTube player for `videoId` inside `container`. Resolves when the
 * player is ready; errors after that are reported through `onError`.
 */
export async function createYouTubePlayer(
  container: HTMLElement,
  videoId: string,
  onError: (message: string) => void,
): Promise<VideoPlayer> {
  if (!VIDEO_ID_PATTERN.test(videoId)) throw new Error("Invalid YouTube video ID.");
  const api = await loadApi();

  // YT.Player replaces `target` with an iframe; the wrapper lets us remove it cleanly.
  const wrapper = document.createElement("div");
  wrapper.className = "video-surface";
  const target = document.createElement("div");
  wrapper.appendChild(target);
  container.appendChild(wrapper);

  return new Promise((resolve, reject) => {
    let ready = false;
    const player: YT.Player = new api.Player(target, {
      host: PLAYER_HOST,
      videoId,
      width: "100%",
      height: "100%",
      playerVars: {
        controls: 0, // our own controls and timeline replace YouTube's
        disablekb: 1,
        fs: 0,
        iv_load_policy: 3,
        playsinline: 1,
        rel: 0,
        origin: window.location.origin,
      },
      events: {
        onReady: () => {
          ready = true;
          resolve(new YouTubePlayer(player, wrapper));
        },
        onError: (event) => {
          const message = describeError(event.data);
          if (ready) {
            onError(message);
          } else {
            player.destroy();
            wrapper.remove();
            reject(new Error(message));
          }
        },
      },
    });
  });
}
