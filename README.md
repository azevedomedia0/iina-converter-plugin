<img src="iina_converter_logo.png" alt="IINA Convert to MP4 Plugin" width="500"/>

# Convert to MP4

An [IINA](https://iina.io) plugin that converts the currently playing video into a standard `.mp4` file, right from the sidebar.

## Features

- **Sidebar panel** — shows the current file, a Convert button, and a quality preset.
- **Fast when it can be** — tries a lossless remux (`-c copy`) first, so compatible sources (already H.264/AAC-ish, e.g. most `.mov` files) convert almost instantly.
- **Automatic re-encode fallback** — if the source codec isn't MP4-compatible (common with `.webm`, `.avi`, `.flv`), it automatically re-encodes to H.264/AAC at your chosen quality.
- **Subtitle-safe** — text subtitle tracks (SRT/ASS) are converted to `mov_text` so they survive the trip into MP4; incompatible subtitle tracks (e.g. image-based) are dropped rather than failing the whole conversion.
- **Quality presets** — High / Balanced / Smaller (`crf` 18/23/28), remembered between videos.
- **Non-destructive** — writes a new file next to the original; never overwrites an existing file (auto-suggests `name 2.mp4` instead), never touches the source.
- **Reveal in Finder** after a successful conversion.
- **Matches IINA 1.5.2** — the sidebar follows the player’s light or dark appearance, and the convert controls use the system accent color.

## Requirements

- [IINA](https://iina.io) 1.5.2. Earlier releases can still load the plugin; appearance and accent matching needs `core.getTheme()` (IINA 1.5.1 or later).
- [ffmpeg](https://ffmpeg.org) — install with `brew install ffmpeg`.

## Usage

1. Open any video in IINA.
2. Open the "Convert to MP4" sidebar tab (or `Shift+Cmd+M`).
3. Pick a quality preset (only used if re-encoding is needed).
4. Click **Convert to MP4**.

## License

MIT
