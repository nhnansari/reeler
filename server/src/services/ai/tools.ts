import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuid } from 'uuid';
import { GoogleGenAI } from '@google/genai';
import {
  AssetCategory,
  EXPORTS_DIR,
  TEMP_DIR,
  addMediaItem,
  getApiKey,
  getMediaById,
  getStore,
  urlForFile,
} from '../../config/store.js';
import {
  ASSET_CATEGORIES,
  findAssetBySourceUrl,
  saveMediaToAssets,
  searchAssets,
  useAssetInProject,
} from '../assets.js';
import {
  TransitionType,
  addTextOverlay,
  changeSpeed,
  concatVideos,
  convertAspectRatio,
  createStyledVideoFromSlides,
  createTopBarMeme,
  mixAudio,
  probeMedia,
  trimVideo,
} from '../ffmpeg.js';
import {
  ChromaKeyOptions,
  ColorFilterPreset,
  EasingType,
  KeyframePoint,
  PipPosition,
  SpeedRampPreset,
  SpeedRampSegment,
  applyColorFilter,
  chromaKey,
  insertSoundEffect,
  keyframeTransform,
  pictureInPicture,
  speedRamp,
} from '../ffmpegEffects.js';
import { renderCardEditVideo } from '../remotion.js';
import {
  TtsVoice,
  generateAutoCaptions,
  generateVoiceover,
  scoreViralWindows,
  transcribeVideoWithWhisper,
} from './voiceover.js';
import { downloadClip, downloadSubtitles, searchClips } from '../downloader.js';
import { AgentEventEmitter, StudioToolDefinition } from './types.js';

export const STUDIO_TOOLS: StudioToolDefinition[] = [
  {
    name: 'list_project_media',
    description: 'List all video, audio, and image clips currently in the studio media library, including their IDs, names, durations, and dimensions.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'search_assets',
    description: 'Search the persistent reusable assets library for saved reaction clips, memes, b-roll, sound effects (sfx), music, overlays, intros, or outros. Always call this BEFORE search_clips or download_clip so you can reuse existing assets without downloading again.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional search keywords across asset name, description, and tags (e.g. "cat vibing", "whoosh sfx", "lofi"). Omit to list all saved assets.' },
        category: { type: 'string', description: 'Optional category filter', enum: ASSET_CATEGORIES },
        type: { type: 'string', description: 'Optional media type filter', enum: ['video', 'audio', 'image'] },
        limit: { type: 'number', description: 'Maximum number of results to return (default 20)' },
      },
    },
  },
  {
    name: 'use_asset',
    description: 'Load a reusable asset from the assets library into the current project media library and return its mediaId so it can be used with editing tools (trim_video, create_top_bar_meme, mix_audio, insert_sound_effect, etc.).',
    parameters: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: 'ID of the reusable asset returned by search_assets' },
        name: { type: 'string', description: 'Optional custom name for this clip in the current project' },
      },
      required: ['assetId'],
    },
  },
  {
    name: 'add_to_assets_library',
    description: 'Save a useful clip, sound effect, music track, meme, overlay, or b-roll from the current project media library into the persistent reusable assets library so it can be searched and reused in future chats without re-downloading.',
    parameters: {
      type: 'object',
      properties: {
        mediaId: { type: 'string', description: 'ID of the media item in the current project media library' },
        name: { type: 'string', description: 'Clear, descriptive name for future search (e.g. "Cat Vibing Reaction", "Vine Boom SFX")' },
        description: { type: 'string', description: 'Short description of what the asset is and when to use it' },
        category: { type: 'string', description: 'Asset category', enum: ASSET_CATEGORIES },
        tags: {
          type: 'array',
          description: 'Searchable keywords/tags (e.g. ["cat", "meme", "reaction", "funny"])',
          items: { type: 'string' },
        },
      },
      required: ['mediaId', 'name'],
    },
  },
  {
    name: 'list_templates',
    description: 'List all saved studio templates, including their prompts, attached resource media IDs, and sample media IDs.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'search_clips',
    description: 'Search the internet (YouTube) for video clips, memes, b-roll, or sound effects to use in a reel or short.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query (e.g. "cat vibing meme green screen", "motivational gym b-roll")' },
        limit: { type: 'number', description: 'Number of results to return (1-10, default 5)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'download_clip',
    description: 'Download a video or audio clip from a URL (YouTube, TikTok, Instagram, X, or direct media URL) into the studio media library.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'The video or audio URL to download' },
        name: { type: 'string', description: 'Friendly name for the clip in the media library' },
        startTime: { type: 'number', description: 'Optional start time in seconds to download only a section' },
        endTime: { type: 'number', description: 'Optional end time in seconds' },
        audioOnly: { type: 'boolean', description: 'Set true to download only audio as MP3' },
      },
      required: ['url'],
    },
  },
  {
    name: 'get_video_subtitles',
    description: 'Fetch subtitles or auto-generated captions from a video URL (e.g. YouTube) without downloading the video. Useful for reading transcripts or finding exact timestamps before calling download_clip.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'The video URL to fetch subtitles from' },
        lang: { type: 'string', description: 'Subtitle language code (e.g. "en", "es", "fr"). Defaults to "en".' },
        format: { type: 'string', description: 'Output format: "srt" (with timestamps, default), "vtt", or "text" (plain transcript)', enum: ['srt', 'vtt', 'text'] },
        includeAutoSubs: { type: 'boolean', description: 'Fall back to auto-generated captions if manual subtitles are unavailable (default true)' },
      },
      required: ['url'],
    },
  },
  {
    name: 'trim_video',
    description: 'Trim/cut a video clip from the media library between startTime and endTime (in seconds), creating a new clip.',
    parameters: {
      type: 'object',
      properties: {
        mediaId: { type: 'string', description: 'ID of the source video in the media library' },
        startTime: { type: 'number', description: 'Start time in seconds' },
        endTime: { type: 'number', description: 'End time in seconds' },
        outputName: { type: 'string', description: 'Name for the trimmed output clip' },
      },
      required: ['mediaId', 'startTime'],
    },
  },
  {
    name: 'convert_to_reel_format',
    description: 'Convert a video to 9:16 vertical (Reels/Shorts/TikTok), 1:1 square, or 16:9 widescreen using center crop or blurred background padding.',
    parameters: {
      type: 'object',
      properties: {
        mediaId: { type: 'string', description: 'ID of the source video' },
        aspect: { type: 'string', description: 'Target aspect ratio', enum: ['9:16', '1:1', '16:9'] },
        mode: { type: 'string', description: 'crop (fill frame) or blur_pad (keep full video with blurred background)', enum: ['crop', 'blur_pad'] },
        outputName: { type: 'string', description: 'Name for the formatted clip' },
      },
      required: ['mediaId'],
    },
  },
  {
    name: 'add_meme_caption',
    description: 'Burn meme-style or reel text overlays onto a video (top, center, and/or bottom text).',
    parameters: {
      type: 'object',
      properties: {
        mediaId: { type: 'string', description: 'ID of the source video' },
        topText: { type: 'string', description: 'Text to display near the top of the frame' },
        centerText: { type: 'string', description: 'Text to display in the center' },
        bottomText: { type: 'string', description: 'Text to display near the bottom of the frame' },
        fontSize: { type: 'number', description: 'Font size in pixels (default 56)' },
        fontColor: { type: 'string', description: 'Font color (e.g. white, yellow, red)' },
        startTime: { type: 'number', description: 'Optional start time in seconds for timed caption' },
        endTime: { type: 'number', description: 'Optional end time in seconds for timed caption' },
        outputName: { type: 'string', description: 'Name for the captioned clip' },
      },
      required: ['mediaId'],
    },
  },
  {
    name: 'create_top_bar_meme',
    description: 'Create an Instagram/Twitter-style meme reel with a solid dark or light caption header bar stacked ABOVE the video (never covering the video) and optional black-and-white grayscale filter.',
    parameters: {
      type: 'object',
      properties: {
        mediaId: { type: 'string', description: 'ID of the source video' },
        caption: { type: 'string', description: 'Meme caption text placed in the solid header bar above the video' },
        theme: { type: 'string', description: 'Header bar theme (dark or light)', enum: ['dark', 'light'] },
        aspect: { type: 'string', description: 'Canvas aspect ratio (4:5 IG feed, 9:16 Reels, or 1:1 square)', enum: ['4:5', '9:16', '1:1'] },
        grayscale: { type: 'boolean', description: 'Set true to apply a black-and-white filter to the video clip' },
        fontSize: { type: 'number', description: 'Caption font size (default 52)' },
        outputName: { type: 'string', description: 'Name for the meme reel' },
      },
      required: ['mediaId', 'caption'],
    },
  },
  {
    name: 'change_speed',
    description: 'Speed up or slow down a video clip (0.25x to 4.0x).',
    parameters: {
      type: 'object',
      properties: {
        mediaId: { type: 'string', description: 'ID of the source video' },
        speed: { type: 'number', description: 'Playback speed multiplier (e.g. 1.5 for 1.5x faster, 0.5 for slow-mo)' },
        outputName: { type: 'string', description: 'Name for the output clip' },
      },
      required: ['mediaId', 'speed'],
    },
  },
  {
    name: 'concat_clips',
    description: 'Concatenate/stitch two or more video clips from the media library into a single reel.',
    parameters: {
      type: 'object',
      properties: {
        mediaIds: {
          type: 'array',
          description: 'Ordered array of media IDs to stitch together',
          items: { type: 'string' },
        },
        aspect: { type: 'string', description: 'Target aspect ratio for the combined reel', enum: ['9:16', '1:1', '16:9'] },
        transition: { type: 'string', description: 'Transition between clips (default cut)', enum: ['cut', 'fade', 'wipeleft', 'slideleft'] },
        transitionDuration: { type: 'number', description: 'Transition duration in seconds (0.2 to 1.5, default 0.5)' },
        outputName: { type: 'string', description: 'Name for the combined reel' },
      },
      required: ['mediaIds'],
    },
  },
  {
    name: 'mix_audio',
    description: 'Overlay or replace the audio track of a video using an audio clip from the media library, with optional automatic music ducking when speech is present.',
    parameters: {
      type: 'object',
      properties: {
        videoMediaId: { type: 'string', description: 'ID of the video clip' },
        audioMediaId: { type: 'string', description: 'ID of the audio clip' },
        replaceAudio: { type: 'boolean', description: 'If true, replace original video audio; if false, mix both' },
        duckMusic: { type: 'boolean', description: 'If true, automatically lower background music volume whenever voice/speech plays' },
        videoVolume: { type: 'number', description: 'Original video volume (0.0 to 2.0, default 0.6)' },
        audioVolume: { type: 'number', description: 'Added audio volume (0.0 to 2.0, default 0.8)' },
        outputName: { type: 'string', description: 'Name for the output video' },
      },
      required: ['videoMediaId', 'audioMediaId'],
    },
  },
  {
    name: 'generate_voiceover',
    description: 'Generate an AI voiceover narration MP3 from text using Edge Neural TTS (free, no OpenAI key required) and add it to the media library.',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Narration script to speak' },
        voice: { type: 'string', description: 'Voice preset (onyx, alloy, echo, fable, nova, shimmer) or Edge TTS voice name e.g. en-US-AndrewNeural' },
        speed: { type: 'number', description: 'Speaking speed (0.5 to 2.0, default 1.0)' },
        name: { type: 'string', description: 'Name for the voiceover clip' },
      },
      required: ['text'],
    },
  },
  {
    name: 'add_auto_captions',
    description: 'Transcribe speech in a video using Local Whisper (free/offline) and burn stylish word-by-word or phrase Reels/Shorts subtitles directly into the video.',
    parameters: {
      type: 'object',
      properties: {
        mediaId: { type: 'string', description: 'ID of the source video with speech audio' },
        style: { type: 'string', description: 'Subtitle animation style (bold_pop highlights each spoken word; classic shows clean phrases)', enum: ['bold_pop', 'classic'] },
        localModel: { type: 'string', description: 'Local Whisper model size', enum: ['tiny', 'base', 'small', 'medium'] },
        outputName: { type: 'string', description: 'Name for the captioned video' },
      },
      required: ['mediaId'],
    },
  },
  {
    name: 'transcribe_video',
    description: 'Transcribe a video or audio clip using Local Whisper (free/offline) and return timestamped speech segments without modifying the video.',
    parameters: {
      type: 'object',
      properties: {
        mediaId: { type: 'string', description: 'ID of the source video or audio in the media library' },
        localModel: { type: 'string', description: 'Local Whisper model size', enum: ['tiny', 'base', 'small', 'medium'] },
      },
      required: ['mediaId'],
    },
  },
  {
    name: 'find_viral_moments',
    description: 'Analyze a long video using Local Whisper transcription + viral hook/pacing scoring to find the best 15-60s moments for Reels/Shorts. Returns ranked startTime/endTime timestamps ready for trim_video.',
    parameters: {
      type: 'object',
      properties: {
        mediaId: { type: 'string', description: 'ID of the source long video in the media library' },
        minDuration: { type: 'number', description: 'Minimum clip length in seconds (default 15)' },
        maxDuration: { type: 'number', description: 'Maximum clip length in seconds (default 55)' },
        topK: { type: 'number', description: 'Number of top viral moments to return (1-10, default 5)' },
        topic: { type: 'string', description: 'Optional topic or keywords to prioritize' },
        localModel: { type: 'string', description: 'Local Whisper model size', enum: ['tiny', 'base', 'small', 'medium'] },
      },
      required: ['mediaId'],
    },
  },
  {
    name: 'create_video_from_prompt',
    description: 'Create a new reel/short video from a creative prompt by generating scenes (using AI scene images via Gemini Imagen or free Pollinations.ai when useAiImages is true, or stylized kinetic text cards) and assembling them with FFmpeg.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Title/name for the generated reel' },
        aspect: { type: 'string', description: 'Aspect ratio (default 9:16)', enum: ['9:16', '1:1', '16:9'] },
        useAiImages: { type: 'boolean', description: 'If true, generate AI background images for each scene (uses Gemini Imagen if configured, otherwise free Pollinations.ai)' },
        scenes: {
          type: 'array',
          description: 'List of scenes/slides to include in the video',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string', description: 'Caption or text shown on this scene' },
              imagePrompt: { type: 'string', description: 'Visual prompt if generating an AI background image' },
              duration: { type: 'number', description: 'Scene duration in seconds (default 3)' },
              bgColor: { type: 'string', description: 'Fallback hex background color e.g. #0f172a' },
            },
            required: ['text'],
          },
        },
      },
      required: ['title', 'scenes'],
    },
  },
  {
    name: 'create_card_edit_video',
    description:
      'Create an aesthetic Card Edit video using Remotion with smooth spring physics, rounded glassmorphism cards, ambient glow, and 3D/slide/zoom/fade transitions.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Title/name for the generated card edit video' },
        aspect: { type: 'string', description: 'Aspect ratio (default 9:16)', enum: ['9:16', '1:1', '16:9', '4:5'] },
        transition: {
          type: 'string',
          description: 'Card transition style (default slide)',
          enum: ['slide', 'flip', 'zoom', 'fade'],
        },
        backgroundColor: { type: 'string', description: 'Background hex color (default #09090b)' },
        cards: {
          type: 'array',
          description: 'List of cards to animate in sequence',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Main card headline' },
              subtitle: { type: 'string', description: 'Supporting card text' },
              badge: { type: 'string', description: 'Optional pill badge text (e.g. "01" or "TIP")' },
              imageUrl: { type: 'string', description: 'Optional image URL for the card header' },
              accentColor: { type: 'string', description: 'Hex accent color for glow and badge (default #6366f1)' },
              durationSeconds: { type: 'number', description: 'Card duration in seconds (default 3)' },
            },
            required: ['title'],
          },
        },
      },
      required: ['title', 'cards'],
    },
  },
  {
    name: 'keyframe_transform',
    description:
      'Animate manual keyframes for position (x, y), scale/zoom, rotation, and opacity over time with easing on a video or image.',
    parameters: {
      type: 'object',
      properties: {
        mediaId: { type: 'string', description: 'ID of the source video or image in the media library' },
        keyframes: {
          type: 'array',
          description: 'Ordered list of keyframes over time (time in seconds; x/y normalized 0..1 where 0.5 is center; scale 1.0 is 100%; rotation in degrees; opacity 0..1)',
          items: {
            type: 'object',
            properties: {
              time: { type: 'number', description: 'Timestamp in seconds (e.g. 0, 1.5, 3.0)' },
              x: { type: 'number', description: 'Normalized horizontal center position (0.0=left, 0.5=center, 1.0=right)' },
              y: { type: 'number', description: 'Normalized vertical center position (0.0=top, 0.5=center, 1.0=bottom)' },
              scale: { type: 'number', description: 'Scale multiplier (e.g. 0.5, 1.0, 1.5)' },
              rotation: { type: 'number', description: 'Rotation angle in degrees (default 0)' },
              opacity: { type: 'number', description: 'Opacity from 0.0 to 1.0 (default 1.0)' },
            },
            required: ['time'],
          },
        },
        easing: {
          type: 'string',
          description: 'Interpolation easing between keyframes (default ease_in_out)',
          enum: ['linear', 'ease_in', 'ease_out', 'ease_in_out'],
        },
        aspect: { type: 'string', description: 'Optional output canvas aspect ratio', enum: ['9:16', '1:1', '16:9', '4:5'] },
        bgColor: { type: 'string', description: 'Canvas background hex color (default #000000)' },
        duration: { type: 'number', description: 'Duration in seconds if source is a still image (default 5)' },
        outputName: { type: 'string', description: 'Name for the animated output clip' },
      },
      required: ['mediaId', 'keyframes'],
    },
  },
  {
    name: 'picture_in_picture',
    description:
      'Overlay a secondary video or image as a picture-in-picture (PiP) window on top of a base video, with position, scale, rounded corners, optional border, and timing.',
    parameters: {
      type: 'object',
      properties: {
        baseMediaId: { type: 'string', description: 'ID of the main background video' },
        overlayMediaId: { type: 'string', description: 'ID of the PiP overlay video or image' },
        position: {
          type: 'string',
          description: 'PiP placement preset (default bottom_right)',
          enum: ['top_left', 'top_right', 'bottom_left', 'bottom_right', 'center', 'custom'],
        },
        x: { type: 'number', description: 'Normalized X center (0..1) when position is custom' },
        y: { type: 'number', description: 'Normalized Y center (0..1) when position is custom' },
        scale: { type: 'number', description: 'PiP width relative to base video width (0.1 to 0.9, default 0.3)' },
        margin: { type: 'number', description: 'Edge margin in pixels for corner presets (default 36)' },
        startTime: { type: 'number', description: 'When the PiP appears in seconds (default 0)' },
        endTime: { type: 'number', description: 'Optional time in seconds when the PiP disappears' },
        roundedCorners: { type: 'boolean', description: 'Apply rounded corners to the PiP window (default true)' },
        borderWidth: { type: 'number', description: 'Optional border width in pixels (0 to 20)' },
        borderColor: { type: 'string', description: 'Border color (default white)' },
        audioMode: {
          type: 'string',
          description: 'Which audio track(s) to keep (default base_only)',
          enum: ['base_only', 'overlay_only', 'mix'],
        },
        overlayVolume: { type: 'number', description: 'PiP audio volume when overlay_only or mix (0.0 to 2.0, default 0.8)' },
        outputName: { type: 'string', description: 'Name for the PiP output video' },
      },
      required: ['baseMediaId', 'overlayMediaId'],
    },
  },
  {
    name: 'apply_color_filter',
    description:
      'Apply cinematic LUTs/color grading presets beyond grayscale (teal & orange, vintage film, warm golden, cool moody, cyberpunk neon, sepia, faded matte, noir, vibrant pop) and/or custom brightness, contrast, saturation, gamma, vignette, or .cube LUT file.',
    parameters: {
      type: 'object',
      properties: {
        mediaId: { type: 'string', description: 'ID of the source video' },
        preset: {
          type: 'string',
          description: 'Built-in color grading preset',
          enum: [
            'none',
            'cinematic_teal_orange',
            'vintage_film',
            'warm_golden',
            'cool_moody',
            'high_contrast_bw',
            'sepia',
            'cyberpunk_neon',
            'vibrant_pop',
            'faded_matte',
            'noir',
          ],
        },
        lutPath: { type: 'string', description: 'Optional path to a .cube or .3dl 3D LUT file' },
        intensity: { type: 'number', description: 'Filter blend strength from 0.0 to 1.0 (default 1.0)' },
        brightness: { type: 'number', description: 'Brightness adjustment (-1.0 to 1.0, default 0)' },
        contrast: { type: 'number', description: 'Contrast multiplier (0.0 to 2.0, default 1.0)' },
        saturation: { type: 'number', description: 'Saturation multiplier (0.0 to 3.0, default 1.0)' },
        gamma: { type: 'number', description: 'Gamma adjustment (0.1 to 3.0, default 1.0)' },
        vignette: { type: 'boolean', description: 'Add subtle dark vignette around edges' },
        outputName: { type: 'string', description: 'Name for the color-graded video' },
      },
      required: ['mediaId'],
    },
  },
  {
    name: 'speed_ramp',
    description:
      'Apply variable speed ramping across a video clip (smoothly transitioning between fast and slow-motion segments while keeping audio in sync) using a preset or custom time segments.',
    parameters: {
      type: 'object',
      properties: {
        mediaId: { type: 'string', description: 'ID of the source video' },
        preset: {
          type: 'string',
          description: 'Automatic speed ramp curve if custom segments are not provided (default hero_ramp)',
          enum: ['custom', 'smooth_slow_mo', 'flash_fast', 'hero_ramp'],
        },
        segments: {
          type: 'array',
          description: 'Custom speed segments; uncovered portions play at 1.0x',
          items: {
            type: 'object',
            properties: {
              startTime: { type: 'number', description: 'Segment start time in seconds' },
              endTime: { type: 'number', description: 'Segment end time in seconds' },
              startSpeed: { type: 'number', description: 'Speed at segment start (0.25 to 4.0)' },
              endSpeed: { type: 'number', description: 'Optional speed at segment end for smooth ramping (0.25 to 4.0)' },
            },
            required: ['startTime', 'endTime', 'startSpeed'],
          },
        },
        outputName: { type: 'string', description: 'Name for the speed-ramped video' },
      },
      required: ['mediaId'],
    },
  },
  {
    name: 'insert_sound_effect',
    description:
      'Insert one or more sound effects (whoosh, boom, ding, etc.) at exact timestamps in a video without replacing its existing audio.',
    parameters: {
      type: 'object',
      properties: {
        videoMediaId: { type: 'string', description: 'ID of the target video' },
        sfxMediaId: { type: 'string', description: 'ID of a single sound effect audio clip (for single insertion)' },
        startTime: { type: 'number', description: 'Timestamp in seconds where the sound effect starts (default 0)' },
        volume: { type: 'number', description: 'SFX volume multiplier (0.0 to 3.0, default 1.0)' },
        fadeIn: { type: 'number', description: 'Optional fade-in duration in seconds' },
        fadeOut: { type: 'number', description: 'Optional fade-out duration in seconds' },
        maxDuration: { type: 'number', description: 'Optional max SFX duration in seconds' },
        duckOriginal: { type: 'boolean', description: 'Briefly lower original video audio while SFX plays' },
        effects: {
          type: 'array',
          description: 'Optional array to insert multiple sound effects at different timestamps in one pass',
          items: {
            type: 'object',
            properties: {
              sfxMediaId: { type: 'string', description: 'ID of the sound effect audio clip' },
              startTime: { type: 'number', description: 'Timestamp in seconds where this SFX starts' },
              volume: { type: 'number', description: 'Volume multiplier (0.0 to 3.0, default 1.0)' },
              fadeIn: { type: 'number', description: 'Fade-in duration in seconds' },
              fadeOut: { type: 'number', description: 'Fade-out duration in seconds' },
              maxDuration: { type: 'number', description: 'Max duration in seconds' },
              duckOriginal: { type: 'boolean', description: 'Briefly lower original audio while this SFX plays' },
            },
            required: ['sfxMediaId', 'startTime'],
          },
        },
        outputName: { type: 'string', description: 'Name for the output video' },
      },
      required: ['videoMediaId'],
    },
  },
  {
    name: 'chroma_key',
    description:
      'Remove a green screen, blue screen, or solid color background from a foreground clip and composite it over a background video, image, or solid color.',
    parameters: {
      type: 'object',
      properties: {
        foregroundMediaId: { type: 'string', description: 'ID of the green-screen / chroma-keyed foreground video or image' },
        backgroundMediaId: { type: 'string', description: 'Optional ID of the background video or image' },
        bgColor: { type: 'string', description: 'Fallback background hex color when backgroundMediaId is omitted (default #000000)' },
        keyColor: { type: 'string', description: 'Color to key out: "green", "blue", or hex like "#00ff00" (default #00ff00)' },
        similarity: { type: 'number', description: 'Color similarity threshold (0.01 to 1.0, default 0.25)' },
        blend: { type: 'number', description: 'Edge feathering/blend (0.0 to 1.0, default 0.08)' },
        despill: { type: 'boolean', description: 'Reduce green/blue color spill on edges (default true)' },
        scale: { type: 'number', description: 'Foreground scale relative to canvas width (0.1 to 2.0, default 1.0)' },
        x: { type: 'number', description: 'Normalized horizontal center position (0.0 to 1.0, default 0.5)' },
        y: { type: 'number', description: 'Normalized vertical center position (0.0 to 1.0, default 0.5)' },
        audioMode: {
          type: 'string',
          description: 'Audio track selection: foreground, background, or mix',
          enum: ['foreground', 'background', 'mix'],
        },
        outputName: { type: 'string', description: 'Name for the composited output video' },
      },
      required: ['foregroundMediaId'],
    },
  },
];

async function registerExport(filePath: string, name: string, source: 'edited' | 'generated') {
  const stat = fs.statSync(filePath);
  const probe = await probeMedia(filePath).catch(() => ({
    duration: 0,
    width: 0,
    height: 0,
    hasAudio: false,
    codec: 'h264',
  }));
  const id = path.basename(filePath, path.extname(filePath));
  return addMediaItem({
    id,
    name,
    filename: path.basename(filePath),
    url: urlForFile(filePath),
    filePath,
    type: 'video',
    source,
    duration: probe.duration,
    width: probe.width,
    height: probe.height,
    size: stat.size,
    createdAt: new Date().toISOString(),
  });
}

export interface ToolExecResult {
  output: unknown;
  createdMediaId?: string;
}

export function toolReporter(id: string, emit: AgentEventEmitter) {
  let lastUpdate = 0;
  return (progress: number, message?: string) => {
    const now = Date.now();
    if (progress > 0 && progress < 100 && now - lastUpdate < 150) return;
    lastUpdate = progress > 0 && progress < 100 ? now : 0;
    emit({ type: 'tool_progress', id, progress, message });
  };
}

export async function executeStudioTool(
  name: string,
  args: Record<string, unknown>,
  onProgress?: (pct: number, message?: string) => void,
  signal?: AbortSignal,
): Promise<ToolExecResult> {
  signal?.throwIfAborted();
  switch (name) {
    case 'list_project_media': {
      const media = getStore().media.map((m) => ({
        id: m.id,
        name: m.name,
        type: m.type,
        source: m.source,
        duration: m.duration,
        width: m.width,
        height: m.height,
        url: m.url,
      }));
      return { output: { count: media.length, media } };
    }

    case 'search_assets': {
      const query = args.query ? String(args.query) : undefined;
      const category = args.category ? (String(args.category) as AssetCategory) : undefined;
      const type = args.type === 'video' || args.type === 'audio' || args.type === 'image' ? args.type : undefined;
      const limit = args.limit !== undefined ? Number(args.limit) : 20;
      const assets = searchAssets({ query, category, type, limit }).map((a) => ({
        assetId: a.id,
        name: a.name,
        description: a.description,
        category: a.category,
        tags: a.tags,
        type: a.type,
        duration: a.duration,
        width: a.width,
        height: a.height,
        usageCount: a.usageCount,
        sourceUrl: a.sourceUrl,
        url: a.url,
      }));
      return { output: { count: assets.length, assets } };
    }

    case 'use_asset': {
      const assetId = String(args.assetId || '');
      const name = args.name ? String(args.name) : undefined;
      const { mediaItem, asset, reusedExistingMedia } = useAssetInProject(assetId, name);
      return {
        output: {
          message: reusedExistingMedia
            ? `Loaded asset "${asset.name}" (reused existing project media)`
            : `Loaded asset "${asset.name}" into project media library`,
          mediaId: mediaItem.id,
          assetId: asset.id,
          name: mediaItem.name,
          type: mediaItem.type,
          duration: mediaItem.duration,
          width: mediaItem.width,
          height: mediaItem.height,
          url: mediaItem.url,
        },
        createdMediaId: mediaItem.id,
      };
    }

    case 'add_to_assets_library': {
      const mediaId = String(args.mediaId || '');
      const tags = Array.isArray(args.tags) ? args.tags.map(String) : undefined;
      const { asset, alreadyExisted } = saveMediaToAssets({
        mediaId,
        name: args.name ? String(args.name) : undefined,
        description: args.description ? String(args.description) : undefined,
        category: args.category ? String(args.category) : undefined,
        tags,
      });
      return {
        output: {
          message: alreadyExisted
            ? `Asset "${asset.name}" is already in the reusable assets library`
            : `Saved "${asset.name}" to the reusable assets library`,
          alreadyExisted,
          assetId: asset.id,
          name: asset.name,
          category: asset.category,
          tags: asset.tags,
          type: asset.type,
          duration: asset.duration,
          width: asset.width,
          height: asset.height,
          url: asset.url,
        },
      };
    }

    case 'list_templates': {
      const templates = getStore().templates.map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        prompt: t.prompt,
        defaultAspect: t.defaultAspect,
        resourceMediaIds: t.resourceMediaIds,
        sampleMediaIds: t.sampleMediaIds,
      }));
      return { output: { count: templates.length, templates } };
    }

    case 'search_clips': {
      const query = String(args.query || '');
      const limit = Number(args.limit || 5);
      onProgress?.(0, `Searching YouTube for “${query}”`);
      const results = await searchClips(query, limit);
      return { output: { query, results } };
    }

    case 'download_clip': {
      const url = String(args.url || '');
      const startTime = args.startTime !== undefined ? Number(args.startTime) : undefined;
      const endTime = args.endTime !== undefined ? Number(args.endTime) : undefined;
      const audioOnly = Boolean(args.audioOnly);

      if (startTime === undefined && endTime === undefined) {
        const cached = findAssetBySourceUrl(url, audioOnly ? 'audio' : 'video');
        if (cached) {
          const { mediaItem } = useAssetInProject(cached.id, args.name ? String(args.name) : undefined);
          return {
            output: {
              message: `Reused "${cached.name}" from the reusable assets library (skipped re-downloading)`,
              reusedFromAssets: true,
              assetId: cached.id,
              mediaId: mediaItem.id,
              name: mediaItem.name,
              duration: mediaItem.duration,
              width: mediaItem.width,
              height: mediaItem.height,
              url: mediaItem.url,
            },
            createdMediaId: mediaItem.id,
          };
        }
      }

      const item = await downloadClip({
        url,
        name: args.name ? String(args.name) : undefined,
        startTime,
        endTime,
        audioOnly,
      }, onProgress, signal);
      return {
        output: {
          message: 'Downloaded clip successfully',
          mediaId: item.id,
          name: item.name,
          duration: item.duration,
          width: item.width,
          height: item.height,
          url: item.url,
        },
        createdMediaId: item.id,
      };
    }

    case 'get_video_subtitles': {
      const url = String(args.url || '');
      const lang = args.lang ? String(args.lang) : 'en';
      const format = args.format === 'vtt' || args.format === 'text' ? args.format : 'srt';
      const includeAutoSubs = args.includeAutoSubs !== undefined ? Boolean(args.includeAutoSubs) : true;
      onProgress?.(0, `Fetching ${lang} subtitles without downloading video…`);
      const result = await downloadSubtitles({ url, lang, format, includeAutoSubs });
      return { output: result };
    }

    case 'trim_video': {
      const src = getMediaById(String(args.mediaId || ''));
      if (!src) throw new Error(`Media not found: ${args.mediaId}`);
      const id = uuid();
      const outPath = path.join(EXPORTS_DIR, `${id}.mp4`);
      await trimVideo(
        src.filePath,
        outPath,
        Number(args.startTime || 0),
        args.endTime !== undefined ? Number(args.endTime) : undefined,
        onProgress,
      );
      const item = await registerExport(outPath, String(args.outputName || `${src.name} (Trimmed)`), 'edited');
      return { output: { mediaId: item.id, name: item.name, duration: item.duration, url: item.url }, createdMediaId: item.id };
    }

    case 'convert_to_reel_format': {
      const src = getMediaById(String(args.mediaId || ''));
      if (!src) throw new Error(`Media not found: ${args.mediaId}`);
      const aspect = (args.aspect as '9:16' | '1:1' | '16:9') || '9:16';
      const mode = (args.mode as 'crop' | 'blur_pad') || 'blur_pad';
      const id = uuid();
      const outPath = path.join(EXPORTS_DIR, `${id}.mp4`);
      await convertAspectRatio(src.filePath, outPath, aspect, mode, onProgress);
      const item = await registerExport(outPath, String(args.outputName || `${src.name} (${aspect})`), 'edited');
      return { output: { mediaId: item.id, name: item.name, width: item.width, height: item.height, url: item.url }, createdMediaId: item.id };
    }

    case 'add_meme_caption': {
      const src = getMediaById(String(args.mediaId || ''));
      if (!src) throw new Error(`Media not found: ${args.mediaId}`);
      const id = uuid();
      const outPath = path.join(EXPORTS_DIR, `${id}.mp4`);
      await addTextOverlay(src.filePath, outPath, {
        topText: args.topText ? String(args.topText) : undefined,
        centerText: args.centerText ? String(args.centerText) : undefined,
        bottomText: args.bottomText ? String(args.bottomText) : undefined,
        fontSize: args.fontSize ? Number(args.fontSize) : undefined,
        fontColor: args.fontColor ? String(args.fontColor) : undefined,
        startTime: args.startTime !== undefined ? Number(args.startTime) : undefined,
        endTime: args.endTime !== undefined ? Number(args.endTime) : undefined,
      }, onProgress);
      const item = await registerExport(outPath, String(args.outputName || `${src.name} (Captioned)`), 'edited');
      return { output: { mediaId: item.id, name: item.name, url: item.url }, createdMediaId: item.id };
    }

    case 'create_top_bar_meme': {
      const src = getMediaById(String(args.mediaId || ''));
      if (!src) throw new Error(`Media not found: ${args.mediaId}`);
      const caption = String(args.caption || '').trim();
      if (!caption) throw new Error('caption is required');
      const id = uuid();
      const outPath = path.join(EXPORTS_DIR, `${id}.mp4`);
      await createTopBarMeme(src.filePath, outPath, {
        caption,
        theme: (args.theme as 'dark' | 'light') || 'dark',
        aspect: (args.aspect as '4:5' | '9:16' | '1:1') || '4:5',
        grayscale: Boolean(args.grayscale),
        fontSize: args.fontSize ? Number(args.fontSize) : undefined,
      }, onProgress);
      const item = await registerExport(outPath, String(args.outputName || `${src.name} (Meme)`), 'edited');
      return {
        output: { mediaId: item.id, name: item.name, width: item.width, height: item.height, url: item.url },
        createdMediaId: item.id,
      };
    }

    case 'change_speed': {
      const src = getMediaById(String(args.mediaId || ''));
      if (!src) throw new Error(`Media not found: ${args.mediaId}`);
      const speed = Number(args.speed || 1);
      const id = uuid();
      const outPath = path.join(EXPORTS_DIR, `${id}.mp4`);
      await changeSpeed(src.filePath, outPath, speed, onProgress);
      const item = await registerExport(outPath, String(args.outputName || `${src.name} (${speed}x)`), 'edited');
      return { output: { mediaId: item.id, name: item.name, duration: item.duration, url: item.url }, createdMediaId: item.id };
    }

    case 'concat_clips': {
      const ids = Array.isArray(args.mediaIds) ? args.mediaIds.map(String) : [];
      const paths = ids.map((id) => {
        const m = getMediaById(id);
        if (!m) throw new Error(`Media not found: ${id}`);
        return m.filePath;
      });
      const aspect = (args.aspect as '9:16' | '1:1' | '16:9') || '9:16';
      const transition = (args.transition as TransitionType) || 'cut';
      const transitionDuration = args.transitionDuration !== undefined ? Number(args.transitionDuration) : undefined;
      const id = uuid();
      const outPath = path.join(EXPORTS_DIR, `${id}.mp4`);
      await concatVideos(paths, outPath, aspect, { transition, transitionDuration, onProgress });
      const item = await registerExport(outPath, String(args.outputName || 'Combined Reel'), 'edited');
      return { output: { mediaId: item.id, name: item.name, duration: item.duration, url: item.url }, createdMediaId: item.id };
    }

    case 'mix_audio': {
      const v = getMediaById(String(args.videoMediaId || ''));
      const a = getMediaById(String(args.audioMediaId || ''));
      if (!v) throw new Error(`Video media not found: ${args.videoMediaId}`);
      if (!a) throw new Error(`Audio media not found: ${args.audioMediaId}`);
      const id = uuid();
      const outPath = path.join(EXPORTS_DIR, `${id}.mp4`);
      await mixAudio(v.filePath, a.filePath, outPath, {
        replaceAudio: Boolean(args.replaceAudio),
        duckMusic: Boolean(args.duckMusic),
        videoVolume: args.videoVolume !== undefined ? Number(args.videoVolume) : undefined,
        audioVolume: args.audioVolume !== undefined ? Number(args.audioVolume) : undefined,
      }, onProgress);
      const item = await registerExport(outPath, String(args.outputName || `${v.name} (Mixed)`), 'edited');
      return { output: { mediaId: item.id, name: item.name, url: item.url }, createdMediaId: item.id };
    }

    case 'generate_voiceover': {
      onProgress?.(0, 'Synthesizing speech…');
      const item = await generateVoiceover({
        text: String(args.text || ''),
        voice: (args.voice as TtsVoice) || 'onyx',
        speed: args.speed !== undefined ? Number(args.speed) : undefined,
        name: args.name ? String(args.name) : undefined,
      });
      return {
        output: { mediaId: item.id, name: item.name, duration: item.duration, url: item.url },
        createdMediaId: item.id,
      };
    }

    case 'add_auto_captions': {
      onProgress?.(0, 'Transcribing speech and rendering captions…');
      const src = getMediaById(String(args.mediaId || ''));
      if (!src) throw new Error(`Media not found: ${args.mediaId}`);
      const id = uuid();
      const outPath = path.join(EXPORTS_DIR, `${id}.mp4`);
      const { wordCount, engineUsed } = await generateAutoCaptions({
        videoPath: src.filePath,
        outputPath: outPath,
        style: (args.style as 'bold_pop' | 'classic') || 'bold_pop',
        engine: 'local',
        localModel: args.localModel as 'tiny' | 'base' | 'small' | 'medium' | undefined,
      });
      const item = await registerExport(outPath, String(args.outputName || `${src.name} (Subtitled)`), 'edited');
      return {
        output: { mediaId: item.id, name: item.name, wordCount, engineUsed, url: item.url },
        createdMediaId: item.id,
      };
    }

    case 'transcribe_video': {
      onProgress?.(0, 'Transcribing audio…');
      const src = getMediaById(String(args.mediaId || ''));
      if (!src) throw new Error(`Media not found: ${args.mediaId}`);
      const { segments, words, engineUsed, duration } = await transcribeVideoWithWhisper({
        videoPath: src.filePath,
        engine: 'auto',
        localModel: args.localModel as 'tiny' | 'base' | 'small' | 'medium' | undefined,
      });
      return {
        output: {
          mediaId: src.id,
          name: src.name,
          duration,
          engineUsed,
          segmentCount: segments.length,
          wordCount: words.length,
          segments: segments.slice(0, 120),
        },
      };
    }

    case 'find_viral_moments': {
      onProgress?.(0, 'Transcribing audio for highlights…');
      const src = getMediaById(String(args.mediaId || ''));
      if (!src) throw new Error(`Media not found: ${args.mediaId}`);
      const { segments, engineUsed, duration } = await transcribeVideoWithWhisper({
        videoPath: src.filePath,
        engine: 'auto',
        localModel: args.localModel as 'tiny' | 'base' | 'small' | 'medium' | undefined,
      });
      onProgress?.(0, 'Ranking highlights…');
      const moments = scoreViralWindows(segments, {
        minDuration: args.minDuration ? Number(args.minDuration) : undefined,
        maxDuration: args.maxDuration ? Number(args.maxDuration) : undefined,
        topK: args.topK ? Number(args.topK) : undefined,
        topic: args.topic ? String(args.topic) : undefined,
      });
      return {
        output: {
          mediaId: src.id,
          name: src.name,
          totalDuration: duration,
          engineUsed,
          moments,
        },
      };
    }

    case 'create_video_from_prompt': {
      const title = String(args.title || 'AI Generated Reel');
      const aspect = (args.aspect as '9:16' | '1:1' | '16:9') || '9:16';
      const useAiImages = Boolean(args.useAiImages);
      const rawScenes = Array.isArray(args.scenes) ? args.scenes : [];
      if (rawScenes.length === 0) throw new Error('At least one scene is required');

      const geminiKey = getApiKey('gemini');
      const tempImages: string[] = [];
      const slides: Array<{ imagePath?: string; text: string; duration?: number; bgColor?: string }> = [];

      const imgWidth = aspect === '9:16' ? 768 : aspect === '16:9' ? 1344 : 1024;
      const imgHeight = aspect === '9:16' ? 1344 : aspect === '16:9' ? 768 : 1024;

      try {
        for (const s of rawScenes as Array<{ text?: string; imagePrompt?: string; duration?: number; bgColor?: string }>) {
          onProgress?.(0, `Preparing scene ${slides.length + 1} of ${rawScenes.length}`);
          let imagePath: string | undefined;
          const promptText = s.imagePrompt || (useAiImages && s.text ? `Cinematic background for: ${s.text}` : undefined);

          if (useAiImages && promptText) {
            // 1) Try Gemini Imagen if a Gemini key is configured
            if (geminiKey) {
              try {
                const ai = new GoogleGenAI({ apiKey: geminiKey });
                const imgRes = await ai.models.generateImages({
                  model: 'imagen-4.0-generate-001',
                  prompt: promptText,
                  config: {
                    numberOfImages: 1,
                    aspectRatio: aspect,
                  },
                });
                const b64 = imgRes.generatedImages?.[0]?.image?.imageBytes;
                if (b64) {
                  imagePath = path.join(TEMP_DIR, `ai_img_${uuid()}.png`);
                  fs.writeFileSync(imagePath, Buffer.from(b64, 'base64'));
                  tempImages.push(imagePath);
                }
              } catch (err) {
                console.warn('Gemini image generation failed, trying free Pollinations fallback:', err);
              }
            }

            // 2) Free no-key Pollinations.ai image generation
            if (!imagePath) {
              try {
                const seed = Math.floor(Math.random() * 1_000_000);
                const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(promptText)}?width=${imgWidth}&height=${imgHeight}&nologo=true&seed=${seed}`;
                const resp = await fetch(url, {
                  headers: { 'User-Agent': 'ReelerStudio/1.0' },
                  signal: AbortSignal.timeout(45_000),
                });
                if (resp.ok) {
                  const contentType = resp.headers.get('content-type') || '';
                  if (contentType.startsWith('image/')) {
                    const buf = Buffer.from(await resp.arrayBuffer());
                    if (buf.length > 0) {
                      const ext = contentType.includes('png') ? 'png' : 'jpg';
                      imagePath = path.join(TEMP_DIR, `ai_img_${uuid()}.${ext}`);
                      fs.writeFileSync(imagePath, buf);
                      tempImages.push(imagePath);
                    }
                  }
                }
              } catch (err) {
                console.warn('Pollinations image generation failed, falling back to styled slide:', err);
              }
            }
          }
          slides.push({
            imagePath,
            text: String(s.text || ''),
            duration: s.duration ? Number(s.duration) : 3,
            bgColor: s.bgColor ? String(s.bgColor) : undefined,
          });
        }

        const id = uuid();
        const outPath = path.join(EXPORTS_DIR, `${id}.mp4`);
        onProgress?.(0, `Rendering ${slides.length} scenes…`);
        await createStyledVideoFromSlides(slides, outPath, aspect);
        const item = await registerExport(outPath, title, 'generated');
        return {
          output: {
            mediaId: item.id,
            name: item.name,
            duration: item.duration,
            width: item.width,
            height: item.height,
            url: item.url,
          },
          createdMediaId: item.id,
        };
      } finally {
        for (const img of tempImages) {
          if (fs.existsSync(img)) fs.unlinkSync(img);
        }
      }
    }

    case 'create_card_edit_video': {
      const title = String(args.title || 'Card Edit');
      const aspect = (args.aspect as '9:16' | '16:9' | '1:1' | '4:5') || '9:16';
      const transition = (args.transition as 'slide' | 'flip' | 'zoom' | 'fade') || 'slide';
      const backgroundColor = typeof args.backgroundColor === 'string' ? args.backgroundColor : '#09090b';
      const cards = Array.isArray(args.cards) ? args.cards : [];
      if (cards.length === 0) {
        throw new Error('create_card_edit_video requires at least one card');
      }

      const outPath = path.join(EXPORTS_DIR, `${uuid()}.mp4`);
      await renderCardEditVideo(
        {
          cards: cards.map((c: Record<string, unknown>) => ({
            title: String(c.title || ''),
            subtitle: c.subtitle ? String(c.subtitle) : undefined,
            badge: c.badge ? String(c.badge) : undefined,
            imageUrl: c.imageUrl ? String(c.imageUrl) : undefined,
            accentColor: c.accentColor ? String(c.accentColor) : undefined,
            durationSeconds: typeof c.durationSeconds === 'number' ? c.durationSeconds : 3,
          })),
          backgroundColor,
          transition,
        },
        outPath,
        aspect,
        onProgress,
      );

      const item = await registerExport(outPath, title, 'generated');
      return {
        output: {
          mediaId: item.id,
          name: item.name,
          duration: item.duration,
          width: item.width,
          height: item.height,
          url: item.url,
        },
        createdMediaId: item.id,
      };
    }

    case 'keyframe_transform': {
      const src = getMediaById(String(args.mediaId || ''));
      if (!src) throw new Error(`Media not found: ${args.mediaId}`);
      const keyframes = Array.isArray(args.keyframes) ? (args.keyframes as KeyframePoint[]) : [];
      if (keyframes.length === 0) throw new Error('At least one keyframe is required');
      const id = uuid();
      const outPath = path.join(EXPORTS_DIR, `${id}.mp4`);
      await keyframeTransform(
        src.filePath,
        outPath,
        {
          keyframes,
          easing: args.easing as EasingType | undefined,
          aspect: args.aspect as '9:16' | '16:9' | '1:1' | '4:5' | undefined,
          bgColor: args.bgColor ? String(args.bgColor) : undefined,
          duration: args.duration !== undefined ? Number(args.duration) : undefined,
        },
        onProgress,
      );
      const item = await registerExport(outPath, String(args.outputName || `${src.name} (Keyframed)`), 'edited');
      return {
        output: { mediaId: item.id, name: item.name, duration: item.duration, width: item.width, height: item.height, url: item.url },
        createdMediaId: item.id,
      };
    }

    case 'picture_in_picture': {
      const base = getMediaById(String(args.baseMediaId || ''));
      const overlay = getMediaById(String(args.overlayMediaId || ''));
      if (!base) throw new Error(`Base media not found: ${args.baseMediaId}`);
      if (!overlay) throw new Error(`Overlay media not found: ${args.overlayMediaId}`);
      const id = uuid();
      const outPath = path.join(EXPORTS_DIR, `${id}.mp4`);
      await pictureInPicture(
        base.filePath,
        overlay.filePath,
        outPath,
        {
          position: args.position as PipPosition | undefined,
          x: args.x !== undefined ? Number(args.x) : undefined,
          y: args.y !== undefined ? Number(args.y) : undefined,
          scale: args.scale !== undefined ? Number(args.scale) : undefined,
          margin: args.margin !== undefined ? Number(args.margin) : undefined,
          startTime: args.startTime !== undefined ? Number(args.startTime) : undefined,
          endTime: args.endTime !== undefined ? Number(args.endTime) : undefined,
          roundedCorners: args.roundedCorners !== undefined ? Boolean(args.roundedCorners) : undefined,
          borderWidth: args.borderWidth !== undefined ? Number(args.borderWidth) : undefined,
          borderColor: args.borderColor ? String(args.borderColor) : undefined,
          audioMode: args.audioMode as 'base_only' | 'overlay_only' | 'mix' | undefined,
          overlayVolume: args.overlayVolume !== undefined ? Number(args.overlayVolume) : undefined,
        },
        onProgress,
      );
      const item = await registerExport(outPath, String(args.outputName || `${base.name} (PiP)`), 'edited');
      return {
        output: { mediaId: item.id, name: item.name, duration: item.duration, width: item.width, height: item.height, url: item.url },
        createdMediaId: item.id,
      };
    }

    case 'apply_color_filter': {
      const src = getMediaById(String(args.mediaId || ''));
      if (!src) throw new Error(`Media not found: ${args.mediaId}`);
      const preset = (args.preset as ColorFilterPreset) || 'none';
      const id = uuid();
      const outPath = path.join(EXPORTS_DIR, `${id}.mp4`);
      await applyColorFilter(
        src.filePath,
        outPath,
        {
          preset,
          lutPath: args.lutPath ? String(args.lutPath) : undefined,
          intensity: args.intensity !== undefined ? Number(args.intensity) : undefined,
          brightness: args.brightness !== undefined ? Number(args.brightness) : undefined,
          contrast: args.contrast !== undefined ? Number(args.contrast) : undefined,
          saturation: args.saturation !== undefined ? Number(args.saturation) : undefined,
          gamma: args.gamma !== undefined ? Number(args.gamma) : undefined,
          vignette: args.vignette !== undefined ? Boolean(args.vignette) : undefined,
        },
        onProgress,
      );
      const label = preset !== 'none' ? preset : 'Graded';
      const item = await registerExport(outPath, String(args.outputName || `${src.name} (${label})`), 'edited');
      return {
        output: { mediaId: item.id, name: item.name, duration: item.duration, url: item.url },
        createdMediaId: item.id,
      };
    }

    case 'speed_ramp': {
      const src = getMediaById(String(args.mediaId || ''));
      if (!src) throw new Error(`Media not found: ${args.mediaId}`);
      const id = uuid();
      const outPath = path.join(EXPORTS_DIR, `${id}.mp4`);
      await speedRamp(
        src.filePath,
        outPath,
        {
          preset: args.preset as SpeedRampPreset | undefined,
          segments: Array.isArray(args.segments) ? (args.segments as SpeedRampSegment[]) : undefined,
        },
        onProgress,
      );
      const item = await registerExport(outPath, String(args.outputName || `${src.name} (Speed Ramp)`), 'edited');
      return {
        output: { mediaId: item.id, name: item.name, duration: item.duration, url: item.url },
        createdMediaId: item.id,
      };
    }

    case 'insert_sound_effect': {
      const video = getMediaById(String(args.videoMediaId || ''));
      if (!video) throw new Error(`Video media not found: ${args.videoMediaId}`);

      const rawEffects = Array.isArray(args.effects)
        ? (args.effects as Array<Record<string, unknown>>)
        : args.sfxMediaId
          ? [
              {
                sfxMediaId: args.sfxMediaId,
                startTime: args.startTime ?? 0,
                volume: args.volume,
                fadeIn: args.fadeIn,
                fadeOut: args.fadeOut,
                maxDuration: args.maxDuration,
                duckOriginal: args.duckOriginal,
              },
            ]
          : [];

      if (rawEffects.length === 0) {
        throw new Error('Provide sfxMediaId or effects array');
      }

      const resolvedEffects = rawEffects.map((e) => {
        const sfx = getMediaById(String(e.sfxMediaId || ''));
        if (!sfx) throw new Error(`Sound effect media not found: ${e.sfxMediaId}`);
        return {
          sfxPath: sfx.filePath,
          startTime: Number(e.startTime || 0),
          volume: e.volume !== undefined ? Number(e.volume) : undefined,
          fadeIn: e.fadeIn !== undefined ? Number(e.fadeIn) : undefined,
          fadeOut: e.fadeOut !== undefined ? Number(e.fadeOut) : undefined,
          maxDuration: e.maxDuration !== undefined ? Number(e.maxDuration) : undefined,
          duckOriginal: e.duckOriginal !== undefined ? Boolean(e.duckOriginal) : undefined,
        };
      });

      const id = uuid();
      const outPath = path.join(EXPORTS_DIR, `${id}.mp4`);
      await insertSoundEffect(video.filePath, resolvedEffects, outPath, onProgress);
      const item = await registerExport(outPath, String(args.outputName || `${video.name} (SFX)`), 'edited');
      return {
        output: { mediaId: item.id, name: item.name, duration: item.duration, url: item.url },
        createdMediaId: item.id,
      };
    }

    case 'chroma_key': {
      const fg = getMediaById(String(args.foregroundMediaId || ''));
      if (!fg) throw new Error(`Foreground media not found: ${args.foregroundMediaId}`);
      const bg = args.backgroundMediaId ? getMediaById(String(args.backgroundMediaId)) : undefined;
      if (args.backgroundMediaId && !bg) {
        throw new Error(`Background media not found: ${args.backgroundMediaId}`);
      }
      const id = uuid();
      const outPath = path.join(EXPORTS_DIR, `${id}.mp4`);
      await chromaKey(
        fg.filePath,
        outPath,
        {
          backgroundPath: bg?.filePath,
          bgColor: args.bgColor ? String(args.bgColor) : undefined,
          keyColor: args.keyColor ? String(args.keyColor) : undefined,
          similarity: args.similarity !== undefined ? Number(args.similarity) : undefined,
          blend: args.blend !== undefined ? Number(args.blend) : undefined,
          despill: args.despill !== undefined ? Boolean(args.despill) : undefined,
          scale: args.scale !== undefined ? Number(args.scale) : undefined,
          x: args.x !== undefined ? Number(args.x) : undefined,
          y: args.y !== undefined ? Number(args.y) : undefined,
          audioMode: args.audioMode as ChromaKeyOptions['audioMode'],
        },
        onProgress,
      );
      const item = await registerExport(outPath, String(args.outputName || `${fg.name} (Chroma Key)`), 'edited');
      return {
        output: { mediaId: item.id, name: item.name, duration: item.duration, width: item.width, height: item.height, url: item.url },
        createdMediaId: item.id,
      };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
