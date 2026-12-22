# Reeler Studio

An AI-driven studio for creating Reels, Shorts, and meme videos. Give an AI Director a prompt (and optional clips or templates), and it searches, downloads, transcribes, edits, adds captions and voiceovers, and exports ready-to-post videos locally using **FFmpeg**, **Remotion**, **yt-dlp**, **Local Whisper**, and **Edge Neural TTS**.

---

## Features

- **Multi-provider AI Director** — Tool-calling editing agent supporting **Google Gemini**, **OpenAI**, **DeepSeek**, **OrcaRouter**, and **local LLMs** (Ollama or any OpenAI-compatible endpoint).
- **Custom Agents & Templates** — Define reusable agent personas and studio templates (e.g., 3-scene viral shorts) with attached resources and sample media.
- **Clip Discovery & Downloading** — Search YouTube, download video/audio clips (or specific timestamp ranges) from YouTube, TikTok, Instagram, X, and direct URLs via `yt-dlp`, and fetch subtitles/transcripts before downloading.
- **FFmpeg Editing Pipeline** — Trim, concatenate with transitions (`cut`, `fade`, `wipeleft`, `slideleft`), convert aspect ratios (`9:16`, `1:1`, `16:9` with crop or blurred padding), change speed, apply variable speed ramping, burn meme/reel text overlays, and build top-bar meme reels (dark/light header, optional grayscale).
- **Advanced Compositing & Grading** — Manual keyframe animation (`x`, `y`, scale, rotation, opacity with easing), Picture-in-Picture (PiP), chroma key (green/blue screen removal with despill), color grading presets & `.cube`/`.3dl` LUTs, audio mixing with music ducking, and timestamped SFX insertion.
- **Remotion Card Edits** — Render animated glassmorphism card-edit videos with spring physics and `slide`, `flip`, `zoom`, or `fade` transitions.
- **Free Local Voiceovers & Captions** — Generate neural narration via `edge-tts` and transcribe/burn word-by-word (`bold_pop`) or `classic` auto-captions offline with `faster-whisper`.
- **Viral Moment Finder** — Transcribe long videos locally and score segments to surface top 15–60s clip timestamps ready for trimming.
- **Reusable Assets Library** — Persistent local library for b-roll, reactions, SFX, music, overlays, memes, intros, and outros. The AI checks saved assets before searching or re-downloading.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, Vite 6, TypeScript, Tailwind CSS 4, Lucide Icons, `react-markdown` |
| **Backend** | Node.js, Express 4, TypeScript (`tsx` in dev), `@google/genai`, `openai`, Multer |
| **Video & Rendering** | FFmpeg / FFprobe, Remotion 4 (`@remotion/bundler`, `@remotion/renderer`) |
| **Python Utilities** | `yt-dlp`, `edge-tts`, `faster-whisper` (auto-installed on first use) |
| **Storage** | Local filesystem (`storage/`) and JSON store (`data/studio.json`) |

---

## Prerequisites

Make sure the following are installed and available on your `PATH`:

- **Node.js** 18+ (20+ recommended) and `npm`
- **FFmpeg** and **FFprobe**
- **Python 3** with `pip`
- **`yt-dlp`** (`pip install -U yt-dlp`) — used for clip search, downloads, and subtitles
- *(Optional)* **Ollama** — if you want to run local models without an API key

> `edge-tts` and `faster-whisper` are installed automatically by the Python helper scripts the first time you generate a voiceover or download a Whisper model.

---

## Getting Started

### 1. Clone the repository

```bash
git clone https://github.com/nhnansari/reeler.git
cd reeler
```

### 2. Install dependencies

Install packages for the root workspace, server, and client:

```bash
npm install
npm --prefix server install
npm --prefix client install
```

### 3. Configure environment variables (optional)

You can set API keys directly in the **Settings** page in the UI, or provide them via a `server/.env` file:

| Variable | Description | Default |
| --- | --- | --- |
| `PORT` | Backend server port | `3001` |
| `GEMINI_API_KEY` | Google Gemini API key | — |
| `OPENAI_API_KEY` | OpenAI API key | — |
| `DEEPSEEK_API_KEY` | DeepSeek API key | — |
| `ORCAROUTER_API_KEY` | OrcaRouter API key | — |
| `LOCAL_LLM_BASE_URL` | Base URL for local OpenAI-compatible LLM (e.g. Ollama) | `http://localhost:11434/v1` |

> API keys configured in the UI and studio data (chats, media metadata, templates, agents) are persisted locally in `data/studio.json`.

### 4. Run in development

Start both the backend (`http://localhost:3001`) and frontend (`http://localhost:5173`) concurrently:

```bash
npm run dev
```

The Vite dev server proxies `/api` and `/storage` requests to `http://localhost:3001`.

### 5. Build and run in production

```bash
npm run build
npm run start
```

When `client/dist` exists, the Express server automatically serves the built frontend on `http://localhost:3001` (or your configured `PORT`).

---

## Project Structure

```text
reeler/
├── package.json              # Root scripts (dev, build, start)
├── client/                   # React + Vite + Tailwind frontend
│   ├── src/
│   │   ├── components/       # Studio UI (AiDirector, VideoStage, MediaBin, FindClipsPage,
│   │   │                     #   AssetsLibraryPage, SettingsPage, TemplatesModal, AgentsModal, ...)
│   │   ├── api.ts            # Backend API client
│   │   ├── types.ts          # Shared frontend types
│   │   └── useChats.ts       # Chat state hook
│   └── vite.config.ts        # Vite config with /api & /storage proxies
├── server/                   # Express + TypeScript backend
│   ├── scripts/
│   │   ├── tts_edge.py       # Edge Neural TTS helper
│   │   └── whisper_local.py  # Local faster-whisper downloader & transcriber
│   └── src/
│       ├── config/store.ts   # Local JSON store, provider/model catalog & paths
│       ├── remotion/         # Remotion compositions (CardEdit)
│       ├── routes/           # REST endpoints (agent, assets, jobs, media, models,
│       │                     #   settings, studio, templates, whisper)
│       └── services/
│           ├── ai/           # Agent loop, Gemini/OpenAI-compat adapters, tool definitions,
│           │                 #   voiceover & viral moment scoring
│           ├── assets.ts     # Reusable asset library service
│           ├── downloader.ts # yt-dlp search, download & subtitle fetching
│           ├── ffmpeg.ts     # Core FFmpeg operations
│           ├── ffmpegEffects.ts # Keyframes, PiP, LUTs/color filters, speed ramp, SFX, chroma key
│           ├── jobs.ts       # Background job tracking
│           └── remotion.ts   # Remotion render service
├── data/                     # Runtime store (studio.json) — do not commit
└── storage/                  # Runtime media (uploads, downloads, exports, assets, whisper models) — do not commit
```

---

## API Overview

The backend exposes the following route groups (plus `GET /api/health`):

- `/api/agent` — Run the AI Director agent and manage agent runs
- `/api/media` — Upload, list, inspect, and delete project media
- `/api/assets` — Search, save, update, and reuse persistent assets
- `/api/studio` — Studio state, chats, and project operations
- `/api/templates` — Manage reusable editing templates
- `/api/jobs` — Background download/render job status
- `/api/whisper` — Local Whisper installation, model downloads, and status
- `/api/models` — Available AI providers and models
- `/api/settings` — API keys and active provider/model configuration
- `/storage/*` — Static media serving with HTTP Range support for video seeking

---

## AI Director Tools

The editing agent can invoke these tools autonomously during a conversation:

- **Library & Context**: `list_project_media`, `list_templates`, `search_assets`, `use_asset`, `add_to_assets_library`
- **Discovery & Ingestion**: `search_clips`, `download_clip`, `get_video_subtitles`
- **Core Editing**: `trim_video`, `convert_to_reel_format`, `concat_clips`, `change_speed`, `speed_ramp`
- **Text & Memes**: `add_meme_caption`, `create_top_bar_meme`
- **Visual Effects & Compositing**: `keyframe_transform`, `picture_in_picture`, `apply_color_filter`, `chroma_key`
- **Audio & Speech**: `mix_audio`, `insert_sound_effect`, `generate_voiceover`, `transcribe_video`, `add_auto_captions`, `find_viral_moments`
- **Generation**: `create_video_from_prompt`, `create_card_edit_video`

---

## Security & Local Use

Reeler Studio is designed for local use:

- CORS is restricted to `localhost` and `127.0.0.1`.
- Never commit `data/studio.json` (it may contain your API keys) or `storage/` (downloaded/exported media and Whisper model weights). Make sure both are listed in `.gitignore` before pushing to GitHub.

---

## Contributing

Contributions are welcome!

1. Fork the repository and create a feature branch (`git checkout -b feat/your-feature`).
2. Make your changes and verify both client and server build cleanly with `npm run build`.
3. Open a pull request describing what you changed and how to test it.

---

## License

License TBD — add a `LICENSE` file (for example, MIT) before publishing this repository publicly.
