# Lossless Trim

A simple desktop app to trim videos **without re-encoding**. Your output is a bit-for-bit stream copy — same codec, same bitrate, same quality. Nothing more, nothing less.

## Why this exists

Most video editors re-encode by default, which means generation loss, longer export times, and often a bigger or blurrier file. Lossless Trim uses FFmpeg's stream copy (`-c copy`) to cut your video at the container level. No pixels are re-rendered.

## Features

- **Zero quality loss** — stream copy, not re-encode
- **Drag and drop** or file picker
- **Visual timeline** with draggable in/out handles
- **Keyboard shortcuts** — Space (play), I (in), O (out), arrows (scrub)
- **Bundled FFmpeg** — no separate install needed
- **Works offline** — files never leave your machine
- **Windows, macOS, Linux**

## Quick start

```bash
npm install
npm run dev
```

## Build installers

```bash
# Windows (.exe installer + portable)
npm run dist:win

# macOS
npm run dist
```

Installers appear in the `release/` folder. Windows builds automatically bundle the correct `ffmpeg.exe` and `ffprobe.exe` binaries.

## How it works

When you export, the app runs:

```
ffmpeg -ss START -i input.mp4 -t DURATION -c copy -avoid_negative_ts make_zero output.mp4
```

The `-c copy` flag tells FFmpeg to copy video and audio streams as-is — no transcoding, no quality change.

### About keyframes

Stream copy cuts at the nearest keyframe, so the start point may shift slightly (usually under a second). This is the tradeoff for lossless speed. The end point is typically more accurate. For most use cases this is imperceptible.

## Keyboard shortcuts

| Key | Action |
|-----|--------|
| Space | Play / Pause |
| ← / → | Scrub frame-by-frame |
| Shift + ← / → | Scrub 1 second |
| I | Set in point |
| O | Set out point |

## Contributing

Pull requests are welcome for review, but **only the repository maintainer can merge** changes into `main`. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Website

https://bhargavpurohit07.github.io/lossless-trim/

## License

[MIT](LICENSE) © Bhargav Purohit
