import type { VideoPlayer } from "./types.ts";

// Minimal typings for Twitch's official embed script (it ships no type package).
// Only the members this module uses are declared.
interface TwitchPlayerApi {
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  isPaused(): boolean;
  addEventListener(event: string, callback: () => void): void;
}

interface TwitchPlayerOptions {
  video: string;
  width: string;
  height: string;
  parent: string[];
  autoplay: boolean;
  controls: boolean;
}

interface TwitchPlayerConstructor {
  new (elementId: string, options: TwitchPlayerOptions): TwitchPlayerApi;
  READY: string;
}

declare global {
  interface Window {
    Twitch?: { Player: TwitchPlayerConstructor };
  }
}

// Twitch VOD (past broadcast) IDs are numeric.
const VIDEO_ID_PATTERN = /^\d{1,15}$/;
const API_URL = "https://player.twitch.tv/js/embed/v1.js";
// The embed reports no error event, so a video that never becomes ready is treated as failed.
const READY_TIMEOUT_MS = 20000;

/**
 * Extracts the VOD ID from a Twitch video link such as twitch.tv/videos/123456789.
 * Only the validated numeric ID is ever used afterwards, never the raw text.
 */
export function parseTwitchVideoId(input: string): string | null {
  const url = parseTwitchUrl(input);
  if (!url) return null;
  // twitch.tv/videos/<id>, or the older twitch.tv/<channel>/v/<id>.
  const id = /^\/(?:videos|[^/]+\/v)\/(\d+)\/?$/.exec(url.pathname)?.[1] ?? null;
  return id && VIDEO_ID_PATTERN.test(id) ? id : null;
}

/** True for Twitch clip links, which cannot be controlled by an embedded player. */
export function isTwitchClipLink(input: string): boolean {
  const url = parseTwitchUrl(input);
  if (!url) return false;
  return url.hostname.toLowerCase() === "clips.twitch.tv" || /^\/[^/]+\/clip\//.test(url.pathname);
}

function parseTwitchUrl(input: string): URL | null {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(text.includes("://") ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  return host === "twitch.tv" || host === "clips.twitch.tv" ? url : null;
}

let apiPromise: Promise<TwitchPlayerConstructor> | null = null;

/** Loads Twitch's official embed script once. */
function loadApi(): Promise<TwitchPlayerConstructor> {
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    if (window.Twitch?.Player) {
      resolve(window.Twitch.Player);
      return;
    }
    const script = document.createElement("script");
    script.src = API_URL;
    script.onload = () => {
      if (window.Twitch?.Player) resolve(window.Twitch.Player);
      else fail();
    };
    script.onerror = fail;
    document.head.appendChild(script);

    function fail() {
      script.remove();
      apiPromise = null; // allow a retry later
      reject(new Error("Could not load the Twitch player. Check your internet connection."));
    }
  });
  return apiPromise;
}

class TwitchPlayer implements VideoPlayer {
  readonly kind = "twitch";
  // The Twitch embed has no playback speed control.
  readonly canChangeRate = false;

  private readonly player: TwitchPlayerApi;
  private readonly wrapper: HTMLElement;

  constructor(player: TwitchPlayerApi, wrapper: HTMLElement) {
    this.player = player;
    this.wrapper = wrapper;
  }

  getCurrentTime(): number {
    return this.player.getCurrentTime() || 0;
  }

  getDuration(): number {
    const duration = this.player.getDuration();
    return Number.isFinite(duration) && duration > 0 ? duration : 0;
  }

  isPaused(): boolean {
    return this.player.isPaused();
  }

  play(): void {
    this.player.play();
  }

  pause(): void {
    this.player.pause();
  }

  seek(seconds: number): void {
    this.player.seek(seconds);
  }

  setPlaybackRate(): void {
    // Not supported by the Twitch embed; the UI keeps the speed at 1x.
  }

  destroy(): void {
    this.player.pause();
    // The embed has no destroy method; removing the wrapper removes its iframe.
    this.wrapper.remove();
  }
}

let elementCounter = 0;

/** Creates a Twitch VOD player for `videoId` inside `container`; resolves when it is ready. */
export async function createTwitchPlayer(container: HTMLElement, videoId: string): Promise<VideoPlayer> {
  if (!VIDEO_ID_PATTERN.test(videoId)) throw new Error("Invalid Twitch video ID.");
  const Player = await loadApi();

  // The embed fills `target` with an iframe; the wrapper lets us remove it cleanly.
  const wrapper = document.createElement("div");
  wrapper.className = "video-surface";
  const target = document.createElement("div");
  elementCounter += 1;
  target.id = `twitch-player-${elementCounter}`;
  target.style.height = "100%";
  wrapper.appendChild(target);
  container.appendChild(wrapper);

  return new Promise((resolve, reject) => {
    const player = new Player(target.id, {
      video: `v${videoId}`,
      width: "100%",
      height: "100%",
      // Twitch only plays inside pages whose host is listed here: the app's own host.
      parent: [window.location.hostname],
      autoplay: false,
      controls: false, // our own controls and timeline replace Twitch's
    });

    const timeout = setTimeout(() => {
      wrapper.remove();
      reject(new Error("The Twitch video did not load. It may be private, subscriber-only or deleted."));
    }, READY_TIMEOUT_MS);

    player.addEventListener(Player.READY, () => {
      clearTimeout(timeout);
      resolve(new TwitchPlayer(player, wrapper));
    });
  });
}
