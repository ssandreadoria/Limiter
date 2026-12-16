<script lang="ts">
  import { frameOf } from "#lib/segments.ts";
  import { formatTime, parseTime } from "#lib/time.ts";

  interface Props {
    currentTime: number;
    duration: number;
    paused: boolean;
    disabled: boolean;
    /** True when the current source cannot change speed (it stays at 1x). */
    rateLocked: boolean;
    playbackRate: number;
    fps: number;
    onTogglePlay: () => void;
    onStepFrame: (direction: 1 | -1) => void;
    onSeek: (seconds: number) => void;
  }

  let {
    currentTime,
    duration,
    paused,
    disabled,
    rateLocked,
    playbackRate = $bindable(),
    fps = $bindable(),
    onTogglePlay,
    onStepFrame,
    onSeek,
  }: Props = $props();

  const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

  let goToText = $state("");
  let goToInvalid = $state(false);

  const frameNumber = $derived(frameOf(currentTime, fps));

  function submitGoTo(event: SubmitEvent) {
    event.preventDefault();
    const seconds = parseTime(goToText);
    goToInvalid = seconds === null || seconds > duration;
    if (seconds !== null && !goToInvalid) onSeek(seconds);
  }
</script>

<div class="controls">
  <div class="group">
    <button type="button" {disabled} onclick={() => onStepFrame(-1)} title="Previous frame (Left arrow)">
      &#9664;&#9646;
    </button>
    <button type="button" class="play" {disabled} onclick={onTogglePlay} title="Play / Pause (Space)">
      {paused ? "Play" : "Pause"}
    </button>
    <button type="button" {disabled} onclick={() => onStepFrame(1)} title="Next frame (Right arrow)">
      &#9646;&#9654;
    </button>
  </div>

  <div class="clock" aria-live="off">
    <span class="time">{formatTime(currentTime)}</span>
    <span class="total">/ {formatTime(duration)}</span>
    <span class="frame">frame {frameNumber}</span>
  </div>

  <form class="group" onsubmit={submitGoTo}>
    <input
      type="text"
      class="goto"
      placeholder="hh:mm:ss.mmm"
      bind:value={goToText}
      oninput={() => (goToInvalid = false)}
      class:invalid={goToInvalid}
      aria-invalid={goToInvalid}
      aria-label="Go to time"
      spellcheck="false"
      autocomplete="off"
      {disabled}
    />
    <button type="submit" {disabled}>Go</button>
  </form>

  <label class="group" title={rateLocked ? "This video source only plays at normal speed" : undefined}>
    Speed
    <select bind:value={playbackRate} disabled={disabled || rateLocked}>
      {#each RATES as rate (rate)}
        <option value={rate}>{rate}x</option>
      {/each}
    </select>
  </label>

  <label class="group" title="Frames per second of the video, used for frame stepping">
    FPS
    <input type="number" class="fps" min="1" max="240" step="any" bind:value={fps} {disabled} />
  </label>
</div>

<style>
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 1rem;
  }

  .group {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .play {
    min-width: 5rem;
  }

  .clock {
    display: flex;
    align-items: baseline;
    gap: 0.5rem;
    font-variant-numeric: tabular-nums;
  }

  .time {
    font-size: 1.4rem;
    font-weight: 600;
  }

  .total,
  .frame {
    color: var(--text-muted);
  }

  .goto {
    width: 9.5rem;
    font-variant-numeric: tabular-nums;
  }

  .fps {
    width: 4.5rem;
  }

  .invalid {
    border-color: var(--danger);
  }
</style>
