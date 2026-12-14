# Limiter

A local, portable desktop app for timing and marking segments in competitive gaming videos, separating time measures such as **Real Time Attack (RTA)** and **Load Removed Time (LRT)**.

Built with [Tauri 2](https://tauri.app/) (Rust backend) and [SvelteKit](https://svelte.dev/) + TypeScript (UI).

## Requirements

- Node.js + npm
- Rust (stable, MSVC toolchain on Windows)
- Windows: Visual Studio Build Tools (C++) and WebView2 (included in Windows 11)

## Commands

```sh
npm install                          # install JS dependencies
npm run tauri dev                    # run the app in development mode
npm run check                        # type-check the UI code
npm run tauri build -- --no-bundle   # build a portable executable
```

The portable executable is written to `src-tauri/target/release/limiter.exe`.

## Project layout

- `src/` — user interface (Svelte + TypeScript)
- `src-tauri/src/` — Rust backend
- `src-tauri/tauri.conf.json` — app configuration (window, security policy)
- `src-tauri/capabilities/` — permissions granted to the UI
