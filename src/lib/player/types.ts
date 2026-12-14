// Common interface for every video source (YouTube, local file, ...).
// The UI only talks to this interface, so new sources can be added later
// without changing the timeline or controls.
export interface VideoPlayer {
  readonly kind: "youtube" | "twitch" | "local";
  /** False when the source cannot change the playback speed (it stays at 1x). */
  readonly canChangeRate: boolean;
  /** Current playback position in seconds. */
  getCurrentTime(): number;
  /** Total length in seconds (0 while still unknown). */
  getDuration(): number;
  isPaused(): boolean;
  play(): void;
  pause(): void;
  /**
   * Jumps to a position. `final = false` marks an intermediate seek while
   * dragging, letting sources skip expensive work until the drag ends.
   */
  seek(seconds: number, final?: boolean): void;
  setPlaybackRate(rate: number): void;
  /** Stops playback, removes the player from the page and frees resources. */
  destroy(): void;
}
