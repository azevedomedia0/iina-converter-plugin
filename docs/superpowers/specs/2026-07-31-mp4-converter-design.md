# Convert to MP4 — design

## Overview

An IINA plugin that converts the currently playing video into a standard `.mp4` file. Triggered from a sidebar panel (mirrors the structure of the author's existing [iina-trim_video-plugin](https://github.com/azevedomedia0/iina-trim_video-plugin)). No build step — plain JS, `iina-plugin-definition` is a devDependency for editor types only.

## Architecture

Single runtime context (`index.js`, the JavaScriptCore plugin host) plus one sandboxed sidebar webview (`panel.html` + `panel.js`), connected via `sidebar.postMessage` / `sidebar.onMessage` and `iina.postMessage` / `iina.onMessage`. No `overlay.html` — there's no on-video UI for a straight conversion.

- `index.js` owns: current-file lookup (`mpv.getString('path')`), ffmpeg resolution and execution, output path selection, quality preference persistence, menu item, sidebar lifecycle.
- `panel.html`/`panel.js` owns: rendering the pushed state (filename, quality, phase, message) and forwarding button clicks (`setQuality`, `convert`, `reveal`) — no state of its own beyond DOM.

## Permissions (`Info.json`)

- `show-osd` — error/failure feedback via `core.osd`.
- `file-system` — required by `utils.exec` (ffmpeg, `/bin/test`, `open -R`) and `utils.fileInPath`.

No `video-overlay` (no overlay UI) and no `show-alert` (no modal dialogs — output naming is fully automatic, no rename prompt).

## Trigger

- Sidebar tab ("Convert to MP4").
- Menu item ("Convert to MP4", `Shift+Cmd+M`) that just shows the sidebar.

## Conversion logic

Resolve ffmpeg the same way as the trim plugin: `utils.fileInPath('ffmpeg')`, falling back to checking Homebrew/MacPorts/system install paths directly.

Three-tier attempt, stopping at the first success:

1. **Remux** (fast, lossless): `-map 0:v -map 0:a -map 0:s? -c copy -c:s mov_text -movflags +faststart`. Converts text subtitle tracks (SRT/ASS) to `mov_text` so MP4 can hold them; works instantly for already-compatible sources (H.264/AAC, most `.mov` files).
2. **Re-encode** (fallback when remux fails — e.g. VP9/Opus from `.webm`, older codecs from `.avi`/`.flv`): `-c:v libx264 -preset veryfast -crf <quality> -c:a aac -c:s mov_text -movflags +faststart`.
3. **Re-encode without subtitles** (fallback when attempt 2 fails too — e.g. image-based subtitle tracks that `mov_text` can't hold): same as attempt 2 but mapping only `-map 0:v -map 0:a` (no subtitle map at all).

**Important**: all three attempts map only video/audio/(optional)subtitle streams explicitly — never `-map 0` (everything). `.mov` files, especially from iPhones, commonly carry a `tmcd` timecode data track (and some carry GoPro-style metadata tracks); MP4 muxing fails outright if one of those gets mapped in (`Could not find tag for codec none in stream ...`), regardless of the `-c` settings used. This was caught during testing (a `.mov` conversion failed at exit 234 across all three attempts) and reproduced/fixed by restricting `-map` to `0:v`/`0:a`/`0:s?`. ffmpeg's MP4 muxer regenerates a valid native timecode track on its own from the video stream's metadata, so nothing is lost.

Quality presets (only relevant to attempts 2/3): High (`crf 18`), Balanced (`crf 23`, default), Smaller (`crf 28`). Persisted across videos via `iina.preferences` (`preferenceDefaults.quality` in `Info.json`).

## Output naming

Same directory as the source file, `<basename>.mp4`. Collision-safe: if that name already exists, auto-increment to `<basename> 2.mp4`, `<basename> 3.mp4`, etc. (checked via `/bin/test -e`) — never silently overwrites an existing file. No rename prompt; this is the only sensible default for a straight format conversion.

## UI

Sidebar panel shows: current filename (or "No file loaded"), a 3-way quality selector, the Convert button (disabled when no file is loaded, the file is already `.mp4`, or a conversion is in progress), a status line, and a "Reveal in Finder" button that appears after a successful conversion.

Styling: Rubik font (matches iina.io, loaded via the same Google Fonts URL the site uses) with the system font stack as fallback; buttons use IINA's actual brand gradient (`#703BFF → #00B8FE`, sampled from the official app icon) instead of a generic accent color.

## Scope cuts (YAGNI)

- No batch/queue conversion — one file at a time, whatever's loaded in IINA.
- No delete-original option — non-destructive by design, matches the trim plugin's behavior.
- No progress percentage — ffmpeg's progress goes to stderr and isn't parsed; status line just shows which phase is running.
- No custom codec/container picker — MP4/H.264/AAC only.
