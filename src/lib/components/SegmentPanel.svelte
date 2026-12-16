<script lang="ts">
  import { frameOf, overlapDuration, totalDuration, type Segment } from "#lib/segments.ts";
  import { formatTime, parseTime } from "#lib/time.ts";

  interface Props {
    segments: Segment[];
    duration: number;
    fps: number;
    pendingStart: number | null;
    runStart: number | null;
    runEnd: number | null;
    disabled: boolean;
    onSetRun: (start: number | null, end: number | null) => void;
    onSetRunPoint: (which: "start" | "end") => void;
    onMarkStart: () => void;
    onMarkEnd: () => void;
    onCancelPending: () => void;
    onAdd: (start: number, end: number) => void;
    onUpdate: (id: number, start: number, end: number) => void;
    onRemove: (id: number) => void;
    onClear: () => void;
    onJump: (seconds: number) => void;
  }

  let {
    segments,
    duration,
    fps,
    pendingStart,
    runStart,
    runEnd,
    disabled,
    onSetRun,
    onSetRunPoint,
    onMarkStart,
    onMarkEnd,
    onCancelPending,
    onAdd,
    onUpdate,
    onRemove,
    onClear,
    onJump,
  }: Props = $props();

  type Unit = "time" | "frame";
  const FRAME_PATTERN = /^\d+$/;

  let unit = $state<Unit>("time");

  // Manual "add segment" form.
  let addStart = $state("");
  let addEnd = $state("");
  let addInvalid = $state(false);

  // Segment being edited in the list, with its text fields.
  let editingId = $state<number | null>(null);
  let editStart = $state("");
  let editEnd = $state("");
  let editInvalid = $state(false);

  // Red run text fields; refilled whenever the run changes elsewhere (timeline, shortcuts).
  let runStartText = $state("");
  let runEndText = $state("");
  let runInvalid = $state(false);
  $effect(() => {
    runStartText = runStart === null ? "" : formatInput(runStart);
    runEndText = runEnd === null ? "" : formatInput(runEnd);
    runInvalid = false;
  });

  let confirmingClear = $state(false);

  const segmentsTotal = $derived(totalDuration(segments));
  // Result: the run time minus the parts of the segments that fall inside it.
  const result = $derived.by(() => {
    if (runStart === null || runEnd === null || runEnd <= runStart) return null;
    const run = runEnd - runStart;
    const discounted = overlapDuration(segments, runStart, runEnd);
    return { run, discounted, final: run - discounted };
  });

  // Every stored time is frame-aligned, so a length converts to a whole number of frames.
  function framesIn(seconds: number): number {
    return fps > 0 ? Math.round(seconds * fps) : 0;
  }

  /** Converts typed text into seconds using the selected unit; null when invalid. */
  function parseInput(text: string): number | null {
    if (unit === "time") return parseTime(text);
    const trimmed = text.trim();
    if (!FRAME_PATTERN.test(trimmed) || !(fps > 0)) return null;
    return Number(trimmed) / fps;
  }

  function formatInput(seconds: number): string {
    return unit === "time" ? formatTime(seconds) : String(frameOf(seconds, fps));
  }

  function insideVideo(seconds: number): boolean {
    // Allow up to one frame past the end, since the last frame's end equals the duration.
    const tolerance = fps > 0 ? 1 / fps : 0.001;
    return seconds >= 0 && seconds <= duration + tolerance;
  }

  /** Parses a start/end pair; null unless start < end and both are inside the video. */
  function parseRange(startText: string, endText: string): { start: number; end: number } | null {
    const start = parseInput(startText);
    const end = parseInput(endText);
    if (start === null || end === null || end <= start || !insideVideo(end)) return null;
    return { start, end };
  }

  // An empty run field means "not set", so each end can be set on its own.
  function submitRun(event: SubmitEvent) {
    event.preventDefault();
    const start = runStartText.trim() === "" ? null : parseInput(runStartText);
    const end = runEndText.trim() === "" ? null : parseInput(runEndText);
    const badStart = runStartText.trim() !== "" && (start === null || !insideVideo(start));
    const badEnd = runEndText.trim() !== "" && (end === null || !insideVideo(end));
    runInvalid = badStart || badEnd || (start !== null && end !== null && end <= start);
    if (!runInvalid) onSetRun(start, end);
  }

  function submitAdd(event: SubmitEvent) {
    event.preventDefault();
    const range = parseRange(addStart, addEnd);
    addInvalid = range === null;
    if (!range) return;
    onAdd(range.start, range.end);
    addStart = "";
    addEnd = "";
  }

  function startEdit(segment: Segment) {
    editingId = segment.id;
    editStart = formatInput(segment.start);
    editEnd = formatInput(segment.end);
    editInvalid = false;
  }

  function submitEdit(event: SubmitEvent) {
    event.preventDefault();
    const range = parseRange(editStart, editEnd);
    editInvalid = range === null;
    if (!range || editingId === null) return;
    onUpdate(editingId, range.start, range.end);
    editingId = null;
  }

  function changeUnit(next: Unit) {
    unit = next;
    // Typed values belong to the old unit, so start fresh.
    addStart = "";
    addEnd = "";
    addInvalid = false;
    editingId = null;
  }
</script>

<section class="panel" aria-label="Timing">
  <div class="row heading">
    <h2>Timing</h2>
    <label class="row label">
      Input in
      <select value={unit} onchange={(e) => changeUnit(e.currentTarget.value as Unit)} {disabled}>
        <option value="time">Time</option>
        <option value="frame">Frame</option>
      </select>
    </label>
  </div>

  <form class="block" onsubmit={submitRun}>
    <h3><span class="swatch run"></span> Real Time Attack <span class="note">(Total time)</span></h3>
    <div class="row">
      <span class="field-label">Start</span>
      <input
        type="text"
        placeholder={unit === "time" ? "hh:mm:ss.mmm" : "Frame"}
        bind:value={runStartText}
        oninput={() => (runInvalid = false)}
        class:invalid={runInvalid}
        aria-invalid={runInvalid}
        aria-label="Real Time Attack start"
        spellcheck="false"
        autocomplete="off"
        {disabled}
      />
      <button
        type="button"
        class="small"
        {disabled}
        onclick={() => onSetRunPoint("start")}
        title="Set the Real Time Attack start to the current frame (Shift+I)"
      >
        Current
      </button>
    </div>
    <div class="row">
      <span class="field-label">End</span>
      <input
        type="text"
        placeholder={unit === "time" ? "hh:mm:ss.mmm" : "Frame"}
        bind:value={runEndText}
        oninput={() => (runInvalid = false)}
        class:invalid={runInvalid}
        aria-invalid={runInvalid}
        aria-label="Real Time Attack end"
        spellcheck="false"
        autocomplete="off"
        {disabled}
      />
      <button
        type="button"
        class="small"
        {disabled}
        onclick={() => onSetRunPoint("end")}
        title="Set the Real Time Attack end to the current frame (Shift+O)"
      >
        Current
      </button>
    </div>
    <div class="row actions">
      <button type="submit" class="small" {disabled}>Apply</button>
      <button
        type="button"
        class="small"
        disabled={disabled || (runStart === null && runEnd === null)}
        onclick={() => onSetRun(null, null)}
      >
        Clear
      </button>
    </div>
  </form>

  <h3><span class="swatch segment"></span> Load Times <span class="note">(Discounted time)</span></h3>

  <div class="block">
    <div class="row">
      <button type="button" {disabled} onclick={onMarkStart} title="Start a load time at the current frame (I)">
        Mark start
      </button>
      <button
        type="button"
        disabled={disabled || pendingStart === null}
        onclick={onMarkEnd}
        title="End the load time at the current frame (O)"
      >
        Mark end
      </button>
    </div>
    {#if pendingStart !== null}
      <div class="row pending">
        <span>Start: {formatTime(pendingStart)} <span class="muted">(frame {frameOf(pendingStart, fps)})</span></span>
        <button type="button" class="small" onclick={onCancelPending}>Cancel</button>
      </div>
    {/if}
  </div>

  <form class="block" onsubmit={submitAdd}>
    <div class="row">
      <input
        type="text"
        placeholder={unit === "time" ? "Start hh:mm:ss.mmm" : "Start frame"}
        bind:value={addStart}
        oninput={() => (addInvalid = false)}
        class:invalid={addInvalid}
        aria-invalid={addInvalid}
        aria-label="Load time start"
        spellcheck="false"
        autocomplete="off"
        {disabled}
      />
      <input
        type="text"
        placeholder={unit === "time" ? "End hh:mm:ss.mmm" : "End frame"}
        bind:value={addEnd}
        oninput={() => (addInvalid = false)}
        class:invalid={addInvalid}
        aria-invalid={addInvalid}
        aria-label="Load time end"
        spellcheck="false"
        autocomplete="off"
        {disabled}
      />
      <button type="submit" {disabled}>Add</button>
    </div>
  </form>

  <ol class="list">
    {#each segments as segment, index (segment.id)}
      <li>
        {#if editingId === segment.id}
          <form class="row" onsubmit={submitEdit}>
            <input
              type="text"
              bind:value={editStart}
              oninput={() => (editInvalid = false)}
              class:invalid={editInvalid}
              aria-invalid={editInvalid}
              aria-label="Edit load time start"
              spellcheck="false"
              autocomplete="off"
            />
            <input
              type="text"
              bind:value={editEnd}
              oninput={() => (editInvalid = false)}
              class:invalid={editInvalid}
              aria-invalid={editInvalid}
              aria-label="Edit load time end"
              spellcheck="false"
              autocomplete="off"
            />
            <button type="submit" class="small">Save</button>
            <button type="button" class="small" onclick={() => (editingId = null)}>Cancel</button>
          </form>
        {:else}
          <button
            type="button"
            class="jump"
            onclick={() => onJump(segment.start)}
            title="Go to the start of this load time"
          >
            <span class="index">#{index + 1}</span>
            <span class="times">
              {formatTime(segment.start)} → {formatTime(segment.end)}
              <span class="muted">frames {frameOf(segment.start, fps)} → {frameOf(segment.end, fps)}</span>
            </span>
            <span class="length">{formatTime(segment.end - segment.start)}</span>
          </button>
          <div class="actions">
            <button type="button" class="small" onclick={() => startEdit(segment)}>Edit</button>
            <button type="button" class="small" onclick={() => onRemove(segment.id)}>Delete</button>
          </div>
        {/if}
      </li>
    {:else}
      <li class="empty muted">No load times yet.</li>
    {/each}
  </ol>

  <div class="footer">
    {#if result}
      <div class="total">
        <span class="label"><span class="swatch run"></span> Real Time Attack</span>
        <span>{formatTime(result.run)} <span class="muted">({framesIn(result.run)} f)</span></span>
      </div>
      <div class="total">
        <span class="label"><span class="swatch segment"></span> Load Times</span>
        <span>{formatTime(result.discounted)} <span class="muted">({framesIn(result.discounted)} f)</span></span>
      </div>
      <div class="total final">
        <span class="label"><span class="swatch lrt"></span> Load Removed Time</span>
        <span class="total-time lrt">{formatTime(result.final)}</span>
      </div>
      <div class="muted right">{framesIn(result.final)} frames</div>
    {:else}
      <div class="total">
        <span class="label"><span class="swatch segment"></span> Load Times total</span>
        <span class="total-time">{formatTime(segmentsTotal)}</span>
      </div>
      <div class="muted">Mark the red Real Time Attack (start and end) to get the final time.</div>
    {/if}
    <div class="muted">
      {segments.length}
      {segments.length === 1 ? "load time" : "load times"} · {framesIn(segmentsTotal)} frames in total
    </div>
    {#if segments.length > 0}
      <div class="row">
        {#if confirmingClear}
          <span>Delete all yellow load times?</span>
          <button
            type="button"
            class="small danger"
            onclick={() => {
              onClear();
              confirmingClear = false;
            }}>Yes</button
          >
          <button type="button" class="small" onclick={() => (confirmingClear = false)}>No</button>
        {:else}
          <button type="button" class="small" onclick={() => (confirmingClear = true)}>Clear all</button>
        {/if}
      </div>
    {/if}
  </div>
</section>

<style>
  .panel {
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
    min-height: 100%;
    padding: 0.8rem 0.8rem 0;
  }

  .heading {
    justify-content: space-between;
  }

  h2 {
    margin: 0;
    font-size: 1rem;
  }

  h3 {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0.3rem 0 0;
    font-size: 0.9rem;
  }

  .swatch {
    display: inline-block;
    width: 0.7rem;
    height: 0.7rem;
    border-radius: 2px;
  }

  .swatch.run {
    background: rgb(var(--run-rgb));
  }

  .swatch.lrt {
    background: rgb(var(--lrt-rgb));
  }

  .swatch.segment {
    background: rgb(var(--segment-rgb));
  }

  .field-label {
    width: 2.5rem;
    color: var(--text-muted);
    font-size: 0.85rem;
  }

  .right {
    text-align: right;
  }

  .block {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .row input {
    flex: 1;
    min-width: 0;
    font-variant-numeric: tabular-nums;
  }

  .pending {
    justify-content: space-between;
    font-size: 0.85rem;
    font-variant-numeric: tabular-nums;
  }

  .label {
    color: var(--text-muted);
    font-size: 0.85rem;
  }

  .muted {
    color: var(--text-muted);
    font-size: 0.8rem;
  }

  /* A quiet side note next to a heading. */
  .note {
    color: var(--text-muted);
    font-size: 0.75rem;
    font-weight: normal;
  }

  .small {
    padding: 0.2rem 0.5rem;
    font-size: 0.8rem;
  }

  .invalid {
    border-color: var(--danger);
  }

  .danger {
    border-color: var(--danger);
  }

  .list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  .list li {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding: 0.4rem;
    background: var(--surface-2);
    border-radius: 6px;
  }

  .list li.empty {
    background: none;
  }

  .jump {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    padding: 0.2rem 0.3rem;
    text-align: left;
    background: none;
    border-color: transparent;
    font-variant-numeric: tabular-nums;
  }

  .index {
    color: rgb(var(--segment-rgb));
    font-weight: 600;
  }

  .times {
    display: flex;
    flex-direction: column;
    font-size: 0.85rem;
  }

  .length {
    font-weight: 600;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.4rem;
  }

  /* The results stay visible at the bottom while the list scrolls. */
  .footer {
    position: sticky;
    bottom: 0;
    margin-top: auto;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding: 0.6rem 0 0.8rem;
    background: var(--surface);
    border-top: 1px solid var(--border);
  }

  .total {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    font-variant-numeric: tabular-nums;
  }

  .total .label {
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
  }

  .final {
    padding-top: 0.3rem;
    border-top: 1px solid var(--border);
  }

  /* Slightly smaller so "Load Removed Time" and the time fit on one line. */
  .total-time.lrt {
    font-size: 1.25rem;
  }

  .total-time {
    font-size: 1.4rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
</style>
