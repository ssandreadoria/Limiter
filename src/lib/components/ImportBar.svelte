<script lang="ts">
  import { isTwitchClipLink, parseTwitchVideoId } from "#lib/player/twitch.ts";
  import { parseYouTubeId } from "#lib/player/youtube.ts";

  interface Props {
    disabled: boolean;
    onYouTube: (videoId: string) => void;
    onTwitch: (videoId: string) => void;
    onFile: (file: File) => void;
  }

  let { disabled, onYouTube, onTwitch, onFile }: Props = $props();

  let url = $state("");
  // Why the typed link was rejected; empty while the link is accepted or untouched.
  let hint = $state("");
  let fileInput: HTMLInputElement;

  function submitLink(event: SubmitEvent) {
    event.preventDefault();
    hint = "";
    const youTubeId = parseYouTubeId(url);
    if (youTubeId) return onYouTube(youTubeId);
    const twitchId = parseTwitchVideoId(url);
    if (twitchId) return onTwitch(twitchId);
    hint = isTwitchClipLink(url)
      ? "Twitch clips can't be controlled by the app. Download the clip and open it as a file."
      : "Not a valid YouTube or Twitch video link.";
  }

  function pickFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ""; // allow picking the same file again
    if (file) onFile(file);
  }
</script>

<div class="import-bar">
  <form class="link-form" onsubmit={submitLink}>
    <input
      type="text"
      placeholder="Paste a YouTube or Twitch video link..."
      bind:value={url}
      oninput={() => (hint = "")}
      class:invalid={hint !== ""}
      aria-invalid={hint !== ""}
      aria-label="Video link"
      spellcheck="false"
      autocomplete="off"
    />
    <button type="submit" disabled={disabled || url.trim() === ""}>Load</button>
  </form>
  <span class="separator">or</span>
  <button type="button" {disabled} onclick={() => fileInput.click()}>Open file...</button>
  <input bind:this={fileInput} type="file" accept="video/*" hidden onchange={pickFile} />
  {#if hint}
    <span class="hint" role="alert">{hint}</span>
  {/if}
</div>

<style>
  .import-bar {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }

  .link-form {
    display: flex;
    gap: 0.4rem;
    flex: 1;
    max-width: 640px;
  }

  .link-form input {
    flex: 1;
  }

  .invalid {
    border-color: var(--danger);
  }

  .separator {
    color: var(--text-muted);
  }

  .hint {
    color: var(--danger);
    font-size: 0.85rem;
  }
</style>
