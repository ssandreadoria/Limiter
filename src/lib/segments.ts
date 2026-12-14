// Segment helpers. A segment is a marked stretch of the video, stored in
// seconds and aligned to frame starts (frame N starts at N / fps).
// Its length is `end - start`: the end frame is where timing stops.

// Which marker is drawing: "segment" (yellow, discounted) or "run" (red, the total time).
export type MarkerKind = "segment" | "run";

export interface Segment {
  id: number;
  start: number;
  end: number;
}

// Tiny offset so a seek lands inside the target frame, not on its edge.
export const FRAME_EPSILON = 1e-6;

let lastId = 0;

/** Returns a new unique id, used as a stable key for a segment. */
export function nextSegmentId(): number {
  lastId += 1;
  return lastId;
}

function validFps(fps: number): boolean {
  return Number.isFinite(fps) && fps > 0;
}

/** Index of the frame shown at `seconds`. */
export function frameOf(seconds: number, fps: number): number {
  return validFps(fps) ? Math.floor(seconds * fps + FRAME_EPSILON) : 0;
}

/** Moves `seconds` to the nearest frame start. Unchanged when fps is invalid. */
export function snapToFrame(seconds: number, fps: number): number {
  return validFps(fps) ? Math.round(seconds * fps) / fps : seconds;
}

/**
 * Sorts segments by start, merges those that overlap or touch, and drops
 * empty ones. A merged segment keeps the id of the earliest one.
 */
export function normalizeSegments(list: readonly Segment[]): Segment[] {
  const sorted = list
    .filter((segment) => segment.end - segment.start > FRAME_EPSILON)
    .map((segment) => ({ ...segment }))
    .sort((a, b) => a.start - b.start);

  const merged: Segment[] = [];
  for (const segment of sorted) {
    const previous = merged[merged.length - 1];
    if (previous && segment.start <= previous.end + FRAME_EPSILON) {
      previous.end = Math.max(previous.end, segment.end);
    } else {
      merged.push(segment);
    }
  }
  return merged;
}

/** Sum of the lengths of all segments, in seconds. */
export function totalDuration(list: readonly Segment[]): number {
  return list.reduce((sum, segment) => sum + (segment.end - segment.start), 0);
}

/** Total length of the parts of `list` that fall inside [start, end], in seconds. */
export function overlapDuration(list: readonly Segment[], start: number, end: number): number {
  return list.reduce(
    (sum, segment) => sum + Math.max(0, Math.min(segment.end, end) - Math.max(segment.start, start)),
    0,
  );
}
