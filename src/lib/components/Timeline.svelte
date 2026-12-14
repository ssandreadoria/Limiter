<script lang="ts">
  import { untrack } from "svelte";
  import { FRAME_EPSILON, snapToFrame, type MarkerKind, type Segment } from "#lib/segments.ts";
  import { formatTime } from "#lib/time.ts";

  interface Props {
    currentTime: number;
    duration: number;
    fps: number;
    segments: Segment[];
    pendingStart: number | null;
    runStart: number | null;
    runEnd: number | null;
    marker: MarkerKind | null;
    onSeek: (seconds: number, final: boolean) => void;
    onAddSegment: (start: number, end: number) => void;
    onUpdateSegment: (id: number, start: number, end: number) => void;
    onSetRun: (start: number, end: number) => void;
  }

  let {
    currentTime,
    duration,
    fps,
    segments,
    pendingStart,
    runStart,
    runEnd,
    marker = $bindable(),
    onSeek,
    onAddSegment,
    onUpdateSegment,
    onSetRun,
  }: Props = $props();

  // What a pointer drag on the track is doing. For "edge", `fixed` is the edge that stays put.
  type Drag =
    | { kind: "seek" }
    | { kind: "create"; target: MarkerKind; anchor: number }
    | { kind: "edge"; target: "segment"; id: number; fixed: number }
    | { kind: "edge"; target: "run"; fixed: number };

  // Smallest visible window when fully zoomed in, in seconds.
  const MIN_SPAN = 0.5;
  // Candidate distances between labelled ticks, in seconds.
  const TICK_STEPS = [
    0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200,
  ];
  const MIN_LABEL_SPACING_PX = 130;
  const MINOR_TICKS_PER_STEP = 5;
  const WHEEL_ZOOM_FACTOR = 1.25;

  let track: HTMLDivElement;
  let overview: HTMLDivElement;
  let width = $state(0);

  // The visible window: [viewStart, viewStart + viewSpan] seconds.
  let viewStart = $state(0);
  let viewSpan = $state(MIN_SPAN);
  // Current drag on the track and the time under the pointer; both null when not dragging.
  let drag = $state<Drag | null>(null);
  let dragTime = $state<number | null>(null);
  let panningOverview = false;

  const shownTime = $derived(dragTime ?? currentTime);
  const hasVideo = $derived(duration > 0);

  // Range between the fixed edge of an edge drag and the pointer.
  function edgeDragRange(fixed: number, time: number): { start: number; end: number } {
    return { start: Math.min(fixed, time), end: Math.max(fixed, time) };
  }

  // Segments as drawn: the one whose edge is being dragged shows its new size.
  const shownSegments = $derived.by(() => {
    if (drag?.kind !== "edge" || drag.target !== "segment" || dragTime === null) return segments;
    const { id, fixed } = drag;
    const range = edgeDragRange(fixed, dragTime);
    return segments.map((segment) => (segment.id === id ? { id, ...range } : segment));
  });

  const visibleSegments = $derived(
    shownSegments.filter((segment) => segment.end >= viewStart && segment.start <= viewStart + viewSpan),
  );

  // The red run range as drawn; null until both ends are set.
  const shownRun = $derived.by(() => {
    if (drag?.kind === "edge" && drag.target === "run" && dragTime !== null) {
      return edgeDragRange(drag.fixed, dragTime);
    }
    return runStart !== null && runEnd !== null ? { start: runStart, end: runEnd } : null;
  });

  // Range being created by a drag with a marker on.
  const draft = $derived(
    drag?.kind === "create" && dragTime !== null
      ? { target: drag.target, start: Math.min(drag.anchor, dragTime), end: Math.max(drag.anchor, dragTime) }
      : null,
  );

  function toggleMarker(kind: MarkerKind) {
    marker = marker === kind ? null : kind;
  }

  // Show the whole video whenever a new one is loaded (its duration changes).
  let knownDuration = 0;
  $effect(() => {
    if (Math.abs(duration - knownDuration) > 1) {
      knownDuration = duration;
      untrack(() => setView(0, duration));
    }
  });

  // While playing, keep the playhead visible by paging the window forward.
  $effect(() => {
    const time = currentTime;
    untrack(() => {
      if (dragTime !== null || !hasVideo) return;
      if (time < viewStart || time > viewStart + viewSpan) {
        setView(time - viewSpan * 0.1, viewSpan);
      }
    });
  });

  function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
  }

  function setView(start: number, span: number) {
    const maxSpan = Math.max(duration, MIN_SPAN);
    viewSpan = clamp(span, MIN_SPAN, maxSpan);
    viewStart = clamp(start, 0, Math.max(0, duration - viewSpan));
  }

  function zoomAround(anchor: number, factor: number) {
    const ratio = (anchor - viewStart) / viewSpan;
    const span = clamp(viewSpan * factor, MIN_SPAN, Math.max(duration, MIN_SPAN));
    setView(anchor - ratio * span, span);
  }

  function xOf(seconds: number): number {
    return ((seconds - viewStart) / viewSpan) * width;
  }

  function timeAtPointer(clientX: number): number {
    const rect = track.getBoundingClientRect();
    const ratio = (clientX - rect.left) / rect.width;
    return clamp(viewStart + ratio * viewSpan, 0, duration);
  }

  const tickStep = $derived.by(() => {
    const maxLabels = Math.max(1, Math.floor(width / MIN_LABEL_SPACING_PX));
    return TICK_STEPS.find((step) => viewSpan / step <= maxLabels) ?? TICK_STEPS[TICK_STEPS.length - 1];
  });

  function ticksEvery(step: number): number[] {
    if (width <= 0 || !hasVideo) return [];
    const result: number[] = [];
    const end = viewStart + viewSpan;
    // Multiply instead of accumulating to avoid floating-point drift.
    for (let i = Math.ceil(viewStart / step); i * step <= end + 1e-9; i++) {
      result.push(i * step);
    }
    return result;
  }

  const majorTicks = $derived(ticksEvery(tickStep));
  const minorTicks = $derived(ticksEvery(tickStep / MINOR_TICKS_PER_STEP));

  // --- Track: drag an edge to resize, drag in marker mode to create, otherwise seek ---

  // Pointer time snapped to a frame start (used for everything that edits segments).
  function frameAtPointer(clientX: number): number {
    return clamp(snapToFrame(timeAtPointer(clientX), fps), 0, duration);
  }

  // Edge handles carry data attributes saying what they belong to (a segment id or the run)
  // and which side they are on.
  function edgeDragFrom(target: EventTarget | null): Drag | null {
    const handle = target instanceof HTMLElement ? target.closest<HTMLElement>("[data-edge]") : null;
    if (!handle) return null;
    const isStart = handle.dataset.edge === "start";
    if (handle.dataset.run !== undefined) {
      if (runStart === null || runEnd === null) return null;
      return { kind: "edge", target: "run", fixed: isStart ? runEnd : runStart };
    }
    const segment = segments.find((s) => s.id === Number(handle.dataset.id));
    if (!segment) return null;
    return { kind: "edge", target: "segment", id: segment.id, fixed: isStart ? segment.end : segment.start };
  }

  function onTrackPointerDown(event: PointerEvent) {
    if (!hasVideo || event.button !== 0) return;
    track.setPointerCapture(event.pointerId);
    const edge = edgeDragFrom(event.target);
    if (edge) {
      drag = edge;
      dragTime = frameAtPointer(event.clientX);
    } else if (marker) {
      dragTime = frameAtPointer(event.clientX);
      drag = { kind: "create", target: marker, anchor: dragTime };
    } else {
      drag = { kind: "seek" };
      dragTime = timeAtPointer(event.clientX);
    }
    seekToDrag(false);
  }

  function onTrackPointerMove(event: PointerEvent) {
    if (!drag) return;
    dragTime = drag.kind === "seek" ? timeAtPointer(event.clientX) : frameAtPointer(event.clientX);
    seekToDrag(false);
  }

  function onTrackPointerUp(event: PointerEvent) {
    if (!drag) return;
    onTrackPointerMove(event);
    seekToDrag(true);
    const time = dragTime ?? 0;
    if (drag.kind === "create" && time !== drag.anchor) {
      const range = edgeDragRange(drag.anchor, time);
      if (drag.target === "run") onSetRun(range.start, range.end);
      else onAddSegment(range.start, range.end);
    } else if (drag.kind === "edge") {
      const range = edgeDragRange(drag.fixed, time);
      if (drag.target === "run") onSetRun(range.start, range.end);
      else onUpdateSegment(drag.id, range.start, range.end);
    }
    drag = null;
    dragTime = null;
  }

  // The video follows the pointer, so the exact frame is visible while editing.
  function seekToDrag(final: boolean) {
    if (dragTime === null || !drag) return;
    onSeek(drag.kind === "seek" ? dragTime : dragTime + FRAME_EPSILON, final);
  }

  // --- Track: mouse wheel zooms, Shift + wheel pans ---
  // Registered manually because the listener must be non-passive to call preventDefault().
  $effect(() => {
    const element = track;
    const onWheel = (event: WheelEvent) => {
      if (!hasVideo) return;
      event.preventDefault();
      const horizontal = event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY);
      if (horizontal) {
        const delta = event.shiftKey ? event.deltaY : event.deltaX;
        setView(viewStart + (delta / width) * viewSpan, viewSpan);
      } else {
        const factor = event.deltaY > 0 ? WHEEL_ZOOM_FACTOR : 1 / WHEEL_ZOOM_FACTOR;
        zoomAround(timeAtPointer(event.clientX), factor);
      }
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  });

  // --- Overview bar: click / drag to move the visible window ---

  function panOverviewTo(clientX: number) {
    const rect = overview.getBoundingClientRect();
    const center = ((clientX - rect.left) / rect.width) * duration;
    setView(center - viewSpan / 2, viewSpan);
  }

  function onOverviewPointerDown(event: PointerEvent) {
    if (!hasVideo || event.button !== 0) return;
    overview.setPointerCapture(event.pointerId);
    panningOverview = true;
    panOverviewTo(event.clientX);
  }

  function onOverviewPointerMove(event: PointerEvent) {
    if (panningOverview) panOverviewTo(event.clientX);
  }

  function percentOf(seconds: number): number {
    return hasVideo ? (seconds / duration) * 100 : 0;
  }
</script>

<div class="timeline">
  <div class="toolbar">
    <button type="button" disabled={!hasVideo} onclick={() => zoomAround(shownTime, 0.5)} title="Zoom in (mouse wheel)">
      Zoom +
    </button>
    <button type="button" disabled={!hasVideo} onclick={() => zoomAround(shownTime, 2)} title="Zoom out (mouse wheel)">
      Zoom -
    </button>
    <button type="button" disabled={!hasVideo} onclick={() => setView(0, duration)}>Fit</button>
    <button
      type="button"
      class="marker segment-marker"
      class:active={marker === "segment"}
      disabled={!hasVideo}
      aria-pressed={marker === "segment"}
      onclick={() => toggleMarker("segment")}
      title="Yellow marker: drag on the timeline to mark load times to discount (M)"
    >
      <span class="swatch"></span> Load Time
    </button>
    <button
      type="button"
      class="marker run-marker"
      class:active={marker === "run"}
      disabled={!hasVideo}
      aria-pressed={marker === "run"}
      onclick={() => toggleMarker("run")}
      title="Red marker: drag on the timeline to mark the Real Time Attack (Shift+M)"
    >
      <span class="swatch"></span> Real Time Attack
    </button>
    {#if hasVideo}
      <span class="range">
        Showing {formatTime(viewStart)} - {formatTime(viewStart + viewSpan)}
      </span>
    {/if}
  </div>

  <div
    id="timeline-track"
    class="track"
    class:disabled={!hasVideo}
    class:marking={marker !== null}
    bind:this={track}
    bind:clientWidth={width}
    onpointerdown={onTrackPointerDown}
    onpointermove={onTrackPointerMove}
    onpointerup={onTrackPointerUp}
    onpointercancel={onTrackPointerUp}
    role="slider"
    tabindex="-1"
    aria-label="Timeline"
    aria-valuemin={0}
    aria-valuemax={duration}
    aria-valuenow={shownTime}
    aria-valuetext={formatTime(shownTime)}
  >
    {#if shownRun}
      <div class="run" style:left="{xOf(shownRun.start)}px" style:width="{xOf(shownRun.end) - xOf(shownRun.start)}px"
      ></div>
    {/if}
    {#each visibleSegments as segment (segment.id)}
      <div
        class="segment"
        style:left="{xOf(segment.start)}px"
        style:width="{xOf(segment.end) - xOf(segment.start)}px"
      ></div>
    {/each}
    {#if draft}
      <div
        class="draft"
        class:segment={draft.target === "segment"}
        class:run={draft.target === "run"}
        style:left="{xOf(draft.start)}px"
        style:width="{xOf(draft.end) - xOf(draft.start)}px"
      ></div>
    {/if}
    {#each minorTicks as time, i (i)}
      <div class="tick minor" style:left="{xOf(time)}px"></div>
    {/each}
    {#each majorTicks as time, i (i)}
      <div class="tick major" style:left="{xOf(time)}px">
        <span class="label">{formatTime(time)}</span>
      </div>
    {/each}
    {#if hasVideo && pendingStart !== null}
      <div class="pending" style:left="{xOf(pendingStart)}px"></div>
    {/if}
    <!-- A run end that is set while the other is not yet set shows as a dashed red line. -->
    {#if hasVideo && !shownRun}
      {#each [runStart, runEnd] as point, i (i)}
        {#if point !== null}
          <div class="pending run-point" style:left="{xOf(point)}px"></div>
        {/if}
      {/each}
    {/if}
    {#if hasVideo}
      <div class="playhead" style:left="{xOf(shownTime)}px"></div>
    {/if}
    {#each visibleSegments as segment (segment.id)}
      <div class="edge" style:left="{xOf(segment.start)}px" data-id={segment.id} data-edge="start"></div>
      <div class="edge" style:left="{xOf(segment.end)}px" data-id={segment.id} data-edge="end"></div>
    {/each}
    {#if shownRun}
      <div class="edge" style:left="{xOf(shownRun.start)}px" data-run data-edge="start"></div>
      <div class="edge" style:left="{xOf(shownRun.end)}px" data-run data-edge="end"></div>
    {/if}
  </div>

  <div
    class="overview"
    class:disabled={!hasVideo}
    bind:this={overview}
    onpointerdown={onOverviewPointerDown}
    onpointermove={onOverviewPointerMove}
    onpointerup={() => (panningOverview = false)}
    onpointercancel={() => (panningOverview = false)}
    role="scrollbar"
    tabindex="-1"
    aria-label="Timeline overview"
    aria-controls="timeline-track"
    aria-valuemin={0}
    aria-valuemax={duration}
    aria-valuenow={viewStart}
  >
    {#if hasVideo}
      {#if shownRun}
        <div
          class="overview-run"
          style:left="{percentOf(shownRun.start)}%"
          style:width="{percentOf(shownRun.end - shownRun.start)}%"
        ></div>
      {/if}
      {#each shownSegments as segment (segment.id)}
        <div
          class="overview-segment"
          style:left="{percentOf(segment.start)}%"
          style:width="{percentOf(segment.end - segment.start)}%"
        ></div>
      {/each}
      <div class="window" style:left="{percentOf(viewStart)}%" style:width="{percentOf(viewSpan)}%"></div>
      <div class="overview-playhead" style:left="{percentOf(shownTime)}%"></div>
    {/if}
  </div>
</div>

<style>
  .timeline {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    user-select: none;
  }

  .toolbar {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .range {
    margin-left: 0.6rem;
    color: var(--text-muted);
    font-size: 0.85rem;
    font-variant-numeric: tabular-nums;
  }

  .track {
    position: relative;
    height: 64px;
    overflow: hidden;
    background: var(--surface-2);
    border-radius: 6px;
    cursor: pointer;
    touch-action: none;
  }

  .tick {
    position: absolute;
    bottom: 0;
    width: 1px;
    background: var(--border);
  }

  .tick.minor {
    height: 10px;
  }

  .tick.major {
    height: 100%;
    background: var(--border-strong);
  }

  .label {
    position: absolute;
    top: 6px;
    left: 5px;
    font-size: 0.75rem;
    color: var(--text-muted);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .playhead {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: var(--accent);
    pointer-events: none;
  }

  .track.marking {
    cursor: crosshair;
  }

  .marker {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
  }

  .swatch {
    width: 0.7rem;
    height: 0.7rem;
    border-radius: 2px;
  }

  .segment-marker {
    --marker-rgb: var(--segment-rgb);
  }

  .run-marker {
    --marker-rgb: var(--run-rgb);
  }

  .marker .swatch {
    background: rgb(var(--marker-rgb));
  }

  .marker.active,
  .marker.active:hover:not(:disabled) {
    background: rgb(var(--marker-rgb) / 0.25);
    border-color: rgb(var(--marker-rgb));
  }

  .segment,
  .run {
    position: absolute;
    top: 0;
    bottom: 0;
    pointer-events: none;
  }

  .segment {
    background: rgb(var(--segment-rgb) / 0.3);
    border-left: 1px solid rgb(var(--segment-rgb) / 0.9);
    border-right: 1px solid rgb(var(--segment-rgb) / 0.9);
  }

  /* The run sits behind the segments, so a discounted part reads as yellow over red. */
  .run {
    background: rgb(var(--run-rgb) / 0.22);
    border-left: 2px solid rgb(var(--run-rgb));
    border-right: 2px solid rgb(var(--run-rgb));
  }

  .draft {
    border-style: dashed;
    opacity: 0.6;
  }

  /* Invisible grab zones on each segment and run edge, for resizing. */
  .edge {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 12px;
    margin-left: -6px;
    cursor: ew-resize;
  }

  .pending {
    position: absolute;
    top: 0;
    bottom: 0;
    border-left: 2px dashed rgb(var(--segment-rgb) / 0.9);
    margin-left: -1px;
    pointer-events: none;
  }

  .pending.run-point {
    border-left-color: rgb(var(--run-rgb));
  }

  .overview-run {
    position: absolute;
    top: 0;
    bottom: 0;
    min-width: 1px;
    background: rgb(var(--run-rgb) / 0.6);
    pointer-events: none;
    z-index: 1;
  }

  .overview-segment {
    position: absolute;
    top: 2px;
    bottom: 2px;
    min-width: 1px;
    background: rgb(var(--segment-rgb) / 0.8);
    pointer-events: none;
    /* Drawn above the visible-window box. */
    z-index: 1;
  }

  .overview {
    position: relative;
    height: 14px;
    background: var(--surface-2);
    border-radius: 4px;
    cursor: pointer;
    touch-action: none;
  }

  .window {
    position: absolute;
    top: 0;
    bottom: 0;
    min-width: 4px;
    background: var(--border-strong);
    border-radius: 4px;
  }

  .overview-playhead {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: var(--accent);
    pointer-events: none;
    z-index: 2;
  }

  .disabled {
    cursor: default;
    opacity: 0.5;
  }
</style>
