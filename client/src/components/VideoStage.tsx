import { useRef } from 'react';
import {
  Download,
  Film,
  Image as ImageIcon,
  Music,
  PanelRightClose,
} from 'lucide-react';
import { MediaItem } from '../types';

interface VideoStageProps {
  selected: MediaItem | null;
  chatMedia: MediaItem[];
  onSelectMedia: (id: string) => void;
  onClose?: () => void;
}

export function VideoStage({
  selected,
  chatMedia,
  onSelectMedia,
  onClose,
}: VideoStageProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  return (
    <section className="flex flex-col h-full bg-zinc-950 lg:border-l lg:border-zinc-800 overflow-hidden">
      {/* Panel Header */}
      <div className="px-3.5 py-2.5 border-b border-zinc-800 bg-zinc-900/50 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <div className="h-7 w-7 rounded-lg bg-zinc-800 border border-zinc-700/60 flex items-center justify-center">
            <Film className="h-4 w-4 text-violet-400" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Preview</h2>
          </div>
        </div>
        {selected && (
          <a
            href={`/api/media/${selected.id}/download`}
            className="ml-auto mr-2 flex items-center gap-2 px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium"
          >
            <Download size={14} /> Export
          </a>
        )}
        {onClose && (
          <button
            onClick={onClose}
            className="hidden lg:flex p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition"
            title="Close Media Panel"
            aria-label="Close Media Panel"
          >
            <PanelRightClose className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Scrollable Stage + Chat Media List */}
      <div className="flex-1 min-h-0 flex flex-col overflow-y-auto">
        {/* Preview Area */}
        <div className="grow flex flex-col items-center justify-center p-4 bg-[radial-gradient(circle_at_center,_#20212e_0%,_#0c0d12_100%)] relative min-h-[240px]">
          {selected ? (
            <div className="w-full flex flex-col items-center justify-center gap-3 max-w-2xl">
              <div className="relative rounded-xl max-w-full overflow-hidden border border-zinc-800 bg-black shadow-2xl flex items-center justify-center">
                {selected.type === 'video' ? (
                  <video
                    ref={videoRef}
                    key={selected.url}
                    src={selected.url}
                    controls
                    playsInline
                    className="max-h-[clamp(220px,calc(100dvh-420px),480px)] w-auto object-contain"
                  />
                ) : selected.type === 'audio' ? (
                  <div className="p-4 w-full flex flex-col items-center gap-4">
                    <p className="text-sm font-medium text-zinc-200">{selected.name}</p>
                    <audio key={selected.url} src={selected.url} className="max-w-full" controls />
                  </div>
                ) : (
                  <img src={selected.url} alt={selected.name} className="max-h-[380px] w-auto object-contain" />
                )}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-zinc-400">
                <span className="font-medium text-zinc-200">{selected.name}</span>
                {selected.width && selected.height ? (
                  <span>{selected.width}×{selected.height}</span>
                ) : null}
                {selected.duration ? <span>{selected.duration}s</span> : null}
              </div>
            </div>
          ) : (
            <div className="text-center space-y-2 max-w-sm">
              <div className="h-12 w-12 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mx-auto">
                <Film className="h-6 w-6 text-zinc-500" />
              </div>
              <h2 className="text-sm font-semibold text-zinc-200">No Clip Selected</h2>
              <p className="text-xs text-zinc-500">
                Select a clip from the Media Library or from the chat media list below.
              </p>
            </div>
          )}
        </div>

        {/* Media Involved in This Chat */}
        <div className="border-t border-zinc-800 bg-zinc-900/60 p-3 sm:p-4 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Media in this chat
            </h3>
            <span className="text-[11px] text-zinc-500 tabular-nums">
              {chatMedia.length}
            </span>
          </div>

          {chatMedia.length === 0 ? (
            <p className="text-xs text-zinc-500 py-2">
              No media involved in this chat yet. Attach a clip or ask the AI Director to create one.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
              {chatMedia.map((item) => {
                const isSelected = selected?.id === item.id;
                const Icon =
                  item.type === 'audio'
                    ? Music
                    : item.type === 'image'
                      ? ImageIcon
                      : Film;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectMedia(item.id)}
                    className={`w-full flex items-center gap-2.5 p-2 rounded-lg border text-left transition ${
                      isSelected
                        ? 'bg-violet-500/15 border-violet-500/50 text-zinc-100'
                        : 'bg-zinc-900/80 border-zinc-800 text-zinc-300 hover:bg-zinc-800/80 hover:border-zinc-700'
                    }`}
                  >
                    <div className="h-9 w-9 rounded-md bg-zinc-800 border border-zinc-700/60 flex items-center justify-center shrink-0 overflow-hidden">
                      {item.type === 'image' ? (
                        <img
                          src={item.url}
                          alt={item.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Icon className="h-4 w-4 text-zinc-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium truncate">{item.name}</p>
                      <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                        <span className="capitalize">{item.type}</span>
                        {item.duration ? <span>{item.duration}s</span> : null}
                        {item.width && item.height ? (
                          <span>{item.width}×{item.height}</span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
