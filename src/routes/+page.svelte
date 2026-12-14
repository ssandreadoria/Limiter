<script lang="ts">
  import ImportBar from "#lib/components/ImportBar.svelte";
  import PlaybackControls from "#lib/components/PlaybackControls.svelte";
  import SegmentPanel from "#lib/components/SegmentPanel.svelte";
  import Timeline from "#lib/components/Timeline.svelte";
  import { createLocalPlayer } from "#lib/player/local.ts";
  import { createTwitchPlayer } from "#lib/player/twitch.ts";
  import type { VideoPlayer } from "#lib/player/types.ts";
  import { createYouTubePlayer } from "#lib/player/youtube.ts";
  import {
    FRAME_EPSILON,
    frameOf,
    nextSegmentId,
    normalizeSegments,
    snapToFrame,
    type MarkerKind,
    type Segment,
  } from "#lib/segments.ts";
  // Only the version field is bundled; package.json is the single source of the app version.
  import { version } from "../../package.json";

  const DEFAULT_FPS = 60;

  // Element that hosts the active player; filled by the player modules, not by Svelte.
  let stage: HTMLDivElement;

  let player = $state.raw<VideoPlayer | null>(null);
  let sourceLabel = $state("");
  let loading = $state(false);
  let errorMessage = $state("");

  let currentTime = $state(0);
  let duration = $state(0);
  let paused = $state(true);
  let playbackRate = $state(1);
  let fps = $state(DEFAULT_FPS);

  // Marked segments, always sorted and never overlapping.
  let segments = $state<Segment[]>([]);
  // Active marker: dragging on the timeline draws with it instead of seeking.
  let marker = $state<MarkerKind | null>(null);
  // Start set with "Mark start", waiting for "Mark end".
  let pendingStart = $state<number | null>(null);
  // The red run: the total time the segments are discounted from. Each end can be set alone.
  let runStart = $state<number | null>(null);
  let runEnd = $state<number | null>(null);

  // Increases on every load, so a slow earlier load cannot overwrite a newer one.
  let loadToken = 0;

  // Read the player's position on every screen refresh.
  $effect(() => {
    let frameId = 0;
    const tick = () => {
      if (player) {
        currentTime = player.getCurrentTime();
        duration = player.getDuration();
        paused = player.isPaused();
      }
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  });

  // Apply the selected speed to the current player.
  $effect(() => {
    player?.setPlaybackRate(playbackRate);
  });

  function unloadPlayer() {
    player?.destroy();
    player = null;
    currentTime = 0;
    duration = 0;
    paused = true;
    // Segments belong to one video, so a new one starts clean.
    segments = [];
    marker = null;
    pendingStart = null;
    runStart = null;
    runEnd = null;
  }

  async function loadSource(label: string, create: (container: HTMLElement) => Promise<VideoPlayer>) {
    const token = ++loadToken;
    unloadPlayer();
    loading = true;
    errorMessage = "";
    sourceLabel = label;
    try {
      const created = await create(stage);
      if (token !== loadToken) {
        created.destroy();
        return;
      }
      player = created;
      // Sources without speed control always play at 1x.
      if (!created.canChangeRate) playbackRate = 1;
    } catch (error) {
      if (token !== loadToken) return;
      errorMessage = error instanceof Error ? error.message : String(error);
      sourceLabel = "";
    } finally {
      if (token === loadToken) loading = false;
    }
  }

  function loadYouTube(videoId: string) {
    void loadSource(`YouTube: ${videoId}`, (container) =>
      createYouTubePlayer(container, videoId, (message: string) => (errorMessage = message)),
    );
  }

  function loadTwitch(videoId: string) {
    void loadSource(`Twitch: ${videoId}`, (container) => createTwitchPlayer(container, videoId));
  }

  function loadFile(file: File) {
    void loadSource(file.name, (container) => createLocalPlayer(container, file));
  }

  function seek(seconds: number, final = true) {
    if (!player) return;
    const target = Math.min(Math.max(seconds, 0), duration || seconds);
    player.seek(target, final);
    currentTime = target;
  }

  function togglePlay() {
    if (!player) return;
    if (player.isPaused()) player.play();
    else player.pause();
  }

  function stepFrame(direction: 1 | -1) {
    if (!player || !(fps > 0)) return;
    player.pause();
    const frame = frameOf(currentTime, fps) + direction;
    seek(Math.max(frame, 0) / fps + FRAME_EPSILON);
  }

  // --- Segments ---

  // Aligns a time to a frame start inside the video.
  function toFrame(seconds: number): number {
    return Math.min(Math.max(snapToFrame(seconds, fps), 0), duration);
  }

  // Aligns both ends to frame starts and keeps them inside the video.
  function toFrameRange(start: number, end: number): { start: number; end: number } {
    return { start: toFrame(Math.min(start, end)), end: toFrame(Math.max(start, end)) };
  }

  function addSegment(start: number, end: number) {
    segments = normalizeSegments([...segments, { id: nextSegmentId(), ...toFrameRange(start, end) }]);
  }

  // A segment resized to zero length disappears.
  function updateSegment(id: number, start: number, end: number) {
    const range = toFrameRange(start, end);
    segments = normalizeSegments(segments.map((segment) => (segment.id === id ? { id, ...range } : segment)));
  }

  function removeSegment(id: number) {
    segments = segments.filter((segment) => segment.id !== id);
  }

  function markStart() {
    if (!player) return;
    pendingStart = snapToFrame(currentTime, fps);
  }

  function markEnd() {
    if (!player || pendingStart === null) return;
    addSegment(pendingStart, currentTime);
    pendingStart = null;
  }

  // Sets the red run; null leaves that end unset. Ends given in the wrong order are swapped.
  function setRun(start: number | null, end: number | null) {
    runStart = start === null ? null : toFrame(start);
    runEnd = end === null ? null : toFrame(end);
    if (runStart !== null && runEnd !== null && runStart > runEnd) {
      [runStart, runEnd] = [runEnd, runStart];
    }
  }

  function setRunPoint(which: "start" | "end", seconds: number) {
    if (!player) return;
    if (which === "start") setRun(seconds, runEnd);
    else setRun(runStart, seconds);
  }

  function toggleMarker(kind: MarkerKind) {
    marker = marker === kind ? null : kind;
  }

  function jumpTo(seconds: number) {
    player?.pause();
    seek(seconds + FRAME_EPSILON);
  }

  function onKeyDown(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, select, textarea") || !player) return;
    // Leave browser/system shortcuts such as Ctrl+I alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    // Letter shortcuts: plain for the yellow segments, with Shift for the red run.
    const run = event.shiftKey;
    switch (event.key.toLowerCase()) {
      case "m":
        toggleMarker(run ? "run" : "segment");
        return;
      case "i":
        if (run) setRunPoint("start", currentTime);
        else markStart();
        return;
      case "o":
        if (run) setRunPoint("end", currentTime);
        else markEnd();
        return;
    }

    switch (event.key) {
      case " ":
        event.preventDefault();
        // Stop a focused button from also reacting to the Space key.
        if (target instanceof HTMLButtonElement) target.blur();
        togglePlay();
        break;
      case "ArrowLeft":
        event.preventDefault();
        if (event.shiftKey) seek(currentTime - 1);
        else stepFrame(-1);
        break;
      case "ArrowRight":
        event.preventDefault();
        if (event.shiftKey) seek(currentTime + 1);
        else stepFrame(1);
        break;
    }
  }
</script>

<svelte:window onkeydown={onKeyDown} />

<div class="app">
  <header>
    <h1>Limiter <span class="version">v{version}</span></h1>
    <ImportBar disabled={loading} onYouTube={loadYouTube} onTwitch={loadTwitch} onFile={loadFile} />
  </header>

  {#if errorMessage}
    <div class="error" role="alert">
      <span>{errorMessage}</span>
      <button type="button" onclick={() => (errorMessage = "")}>Dismiss</button>
    </div>
  {/if}

  <div class="workspace">
    <main class="stage-area">
      <div class="stage" bind:this={stage}></div>
      {#if player}
        <!-- Clicking the video toggles playback; the player itself ignores the mouse. -->
        <button type="button" class="stage-overlay" tabindex="-1" aria-label="Play / Pause" onclick={togglePlay}
        ></button>
      {:else}
        <div class="placeholder">
          {loading ? "Loading..." : "Paste a YouTube link or open a video file to start."}
        </div>
      {/if}
    </main>

    <aside class="side">
      <SegmentPanel
        {segments}
        {duration}
        {fps}
        {pendingStart}
        {runStart}
        {runEnd}
        disabled={!player}
        onSetRun={setRun}
        onSetRunPoint={(which) => setRunPoint(which, currentTime)}
        onMarkStart={markStart}
        onMarkEnd={markEnd}
        onCancelPending={() => (pendingStart = null)}
        onAdd={addSegment}
        onUpdate={updateSegment}
        onRemove={removeSegment}
        onClear={() => (segments = [])}
        onJump={jumpTo}
      />
    </aside>
  </div>

  <footer>
    {#if sourceLabel}
      <div class="source">{sourceLabel}</div>
    {/if}
    <PlaybackControls
      {currentTime}
      {duration}
      {paused}
      disabled={!player}
      rateLocked={player !== null && !player.canChangeRate}
      bind:playbackRate
      bind:fps
      onTogglePlay={togglePlay}
      onStepFrame={stepFrame}
      onSeek={seek}
    />
    <Timeline
      {currentTime}
      {duration}
      {fps}
      {segments}
      {pendingStart}
      {runStart}
      {runEnd}
      bind:marker
      onSeek={seek}
      onAddSegment={addSegment}
      onUpdateSegment={updateSegment}
      onSetRun={setRun}
    />
  </footer>
</div>

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100vh;
  }

  header {
    display: flex;
    align-items: center;
    gap: 1.5rem;
    padding: 0.6rem 1rem;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
  }

  h1 {
    margin: 0;
    font-size: 1.1rem;
    letter-spacing: 0.05em;
    white-space: nowrap;
  }

  .version {
    font-size: 0.75rem;
    font-weight: 400;
    letter-spacing: 0;
    color: var(--text-muted);
  }

  header :global(.import-bar) {
    flex: 1;
  }

  .error {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.5rem 1rem;
    background: #4a1f22;
    color: #ffd6d6;
  }

  .workspace {
    display: flex;
    flex: 1;
    min-height: 0;
  }

  .stage-area {
    position: relative;
    flex: 1;
    min-width: 0;
    background: #000;
  }

  .side {
    width: 340px;
    flex-shrink: 0;
    overflow-y: auto;
    background: var(--surface);
    border-left: 1px solid var(--border);
  }

  .stage {
    position: absolute;
    inset: 0;
  }

  /* Player elements are created by code, so their styles must be global. */
  .stage :global(.video-surface),
  .stage :global(iframe) {
    width: 100%;
    height: 100%;
    border: 0;
    object-fit: contain;
    display: block;
    pointer-events: none;
  }

  .stage-overlay {
    position: absolute;
    inset: 0;
    background: transparent;
    border: 0;
    border-radius: 0;
    padding: 0;
    cursor: pointer;
  }

  .placeholder {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--text-muted);
  }

  footer {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    padding: 0.7rem 1rem 0.9rem;
    background: var(--surface);
    border-top: 1px solid var(--border);
  }

  .source {
    color: var(--text-muted);
    font-size: 0.85rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
