import { CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { useChats } from './useChats';
import { CopyableNotice } from './components/CopyButton';
import { Header, MobileTab, StudioPage } from './components/Header';
import { RecentChatsSidebar } from './components/RecentChatsSidebar';
import { MediaBin } from './components/MediaBin';
import { AssetsLibraryPage } from './components/AssetsLibraryPage';
import { VideoStage } from './components/VideoStage';
import { AiDirector } from './components/AiDirector';
import { FindClipsPage } from './components/FindClipsPage';
import { SettingsPage } from './components/SettingsPage';
import { TemplatesModal } from './components/TemplatesModal';
import { AgentsModal } from './components/AgentsModal';
import { ModelAvailabilityModal } from './components/ModelAvailabilityModal';
import {
  CustomAgent,
  DownloadJob,
  MediaItem,
  ModelAvailabilityResponse,
  ProviderId,
  RenderJob,
  ReusableAsset,
  StudioSettingsResponse,
  StudioTemplate,
} from './types';

const DEFAULT_LEFT_WIDTH = 300;
const DEFAULT_RIGHT_WIDTH = 420;
const MIN_LEFT_WIDTH = 220;
const MAX_LEFT_WIDTH = 520;
const MIN_RIGHT_WIDTH = 300;
const MAX_RIGHT_WIDTH = 760;
const MIN_CENTER_WIDTH = 280;

function readStoredNumber(key: string, fallback: number): number {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return fallback;
  } catch {
    return fallback;
  }
}

export function App() {
  const [settings, setSettings] = useState<StudioSettingsResponse | null>(null);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [assets, setAssets] = useState<ReusableAsset[]>([]);
  const [templates, setTemplates] = useState<StudioTemplate[]>([]);
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [agents, setAgents] = useState<CustomAgent[]>([]);
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stitchQueue, setStitchQueue] = useState<string[]>([]);

  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [agentsOpen, setAgentsOpen] = useState(false);
  const [modelsOpen, setModelsOpen] = useState(false);
  const [availability, setAvailability] = useState<ModelAvailabilityResponse | null>(null);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [activeJobs, setActiveJobs] = useState<RenderJob[]>([]);
  const [jobOutcomes, setJobOutcomes] = useState<RenderJob[]>([]);
  const prevRunningIdsRef = useRef<Set<string>>(new Set());
  const [downloads, setDownloads] = useState<DownloadJob[]>([]);
  const prevActiveDownloadIdsRef = useRef<Set<string>>(new Set());
  const [activePage, setActivePage] = useState<StudioPage>('studio');
  const [mobileTab, setMobileTab] = useState<MobileTab>('ai');
  const [initialMention, setInitialMention] = useState<MediaItem>();

  const { chats, activeChatId, messages, activeRun, error: chatError, retry: retryChat,
    newChat: handleNewChat, open: handleSelectChat, deleteChat: handleDeleteChat,
    updateMessages: handleMessagesChange } = useChats();

  useEffect(() => {
    setActivePage('studio');
    setMobileTab('ai');
    setActiveTemplateId(null);
    setInitialMention(undefined);
  }, [activeChatId]);

  const mainRef = useRef<HTMLElement>(null);
  const [leftOpen, setLeftOpen] = useState(() => readStoredBool('reeler.leftOpen', true));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(() => readStoredBool('reeler.rightOpen', false));
  const [leftWidth, setLeftWidth] = useState(() => readStoredNumber('reeler.leftWidth', DEFAULT_LEFT_WIDTH));
  const [rightWidth, setRightWidth] = useState(() => readStoredNumber('reeler.rightWidth', DEFAULT_RIGHT_WIDTH));
  const [draggingSide, setDraggingSide] = useState<'left' | 'right' | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('reeler.leftOpen', String(leftOpen));
      localStorage.setItem('reeler.rightOpen', String(rightOpen));
      localStorage.setItem('reeler.leftWidth', String(leftWidth));
      localStorage.setItem('reeler.rightWidth', String(rightWidth));
    } catch {
      // Ignore storage errors
    }
  }, [leftOpen, rightOpen, leftWidth, rightWidth]);

  useEffect(() => {
    if (!draggingSide) return;
    const handlePointerMove = (e: PointerEvent) => {
      const container = mainRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (draggingSide === 'left') {
        const maxAllowed = Math.min(
          MAX_LEFT_WIDTH,
          rect.width - (rightOpen ? rightWidth : 0) - MIN_CENTER_WIDTH,
        );
        const next = Math.max(MIN_LEFT_WIDTH, Math.min(e.clientX - rect.left, Math.max(MIN_LEFT_WIDTH, maxAllowed)));
        setLeftWidth(Math.round(next));
      } else {
        const maxAllowed = Math.min(
          MAX_RIGHT_WIDTH,
          rect.width - (leftOpen ? leftWidth : 0) - MIN_CENTER_WIDTH,
        );
        const next = Math.max(MIN_RIGHT_WIDTH, Math.min(rect.right - e.clientX, Math.max(MIN_RIGHT_WIDTH, maxAllowed)));
        setRightWidth(Math.round(next));
      }
    };
    const handlePointerUp = () => {
      setDraggingSide(null);
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [draggingSide, leftOpen, rightOpen, leftWidth, rightWidth]);

  const loadSettings = useCallback(async () => {
    try {
      const s = await api.getSettings();
      setSettings(s);
    } catch (err) {
      console.error('Failed to load settings:', err);
    }
  }, []);

  const loadMedia = useCallback(async () => {
    try {
      const { media: list } = await api.getMedia();
      setMedia(list);
      setSelectedId((prev) =>
        prev && list.some((m) => m.id === prev) ? prev : list[0]?.id || null,
      );
    } catch (err) {
      console.error('Failed to load media:', err);
    }
  }, []);

  const loadAssets = useCallback(async () => {
    try {
      const { assets: list } = await api.getAssets();
      setAssets(list);
    } catch (err) {
      console.error('Failed to load assets:', err);
    }
  }, []);

  const loadTemplates = useCallback(async () => {
    try {
      const { templates: list } = await api.getTemplates();
      setTemplates(list);
    } catch (err) {
      console.error('Failed to load templates:', err);
    }
  }, []);

  const loadAgents = useCallback(async () => {
    try {
      const { agents: list } = await api.getAgents();
      setAgents(list);
    } catch (err) {
      console.error('Failed to load agents:', err);
    }
  }, []);

  const loadAvailability = useCallback(async () => {
    setAvailabilityLoading(true);
    try {
      const status = await api.getModelAvailability();
      setAvailability(status);
    } catch (err) {
      console.error('Failed to check model availability:', err);
    } finally {
      setAvailabilityLoading(false);
    }
  }, []);

  const refreshJobs = useCallback(async () => {
    try {
      const { jobs } = await api.listJobs();
      const running = jobs.filter((j) => j.status === 'running' || j.status === 'queued');
      const runningIds = new Set(running.map((j) => j.id));

      // Detect any previously running job that just finished
      const finishedNow: RenderJob[] = [];
      for (const prevId of prevRunningIdsRef.current) {
        if (!runningIds.has(prevId)) {
          const finishedJob = jobs.find((j) => j.id === prevId);
          if (finishedJob) finishedNow.push(finishedJob);
        }
      }
      prevRunningIdsRef.current = runningIds;
      setActiveJobs(running);

      if (finishedNow.length > 0) {
        setJobOutcomes((prev) => {
          const map = new Map(prev.map((j) => [j.id, j]));
          for (const j of finishedNow) map.set(j.id, j);
          return Array.from(map.values()).slice(-5);
        });
        loadAvailability();
        loadMedia();
      }
    } catch (err) {
      console.error('Failed to load jobs:', err);
    }
  }, [loadAvailability, loadMedia]);

  const trackJob = useCallback((job: RenderJob) => {
    prevRunningIdsRef.current.add(job.id);
    setJobOutcomes((prev) => prev.filter((j) => j.label !== job.label));
    setActiveJobs((prev) => (prev.some((j) => j.id === job.id) ? prev : [job, ...prev]));
  }, []);

  const dismissJobOutcome = useCallback((jobId: string) => {
    setJobOutcomes((prev) => prev.filter((j) => j.id !== jobId));
  }, []);

  useEffect(() => {
    loadSettings();
    loadMedia();
    loadAssets();
    loadTemplates();
    loadAgents();
    loadAvailability();
    refreshJobs();
  }, [loadSettings, loadMedia, loadAssets, loadTemplates, loadAgents, loadAvailability, refreshJobs]);

  const refreshDownloads = useCallback(async () => {
    try {
      const { downloads: list } = await api.listDownloads();
      const activeIds = new Set(
        list
          .filter((d) => d.status === 'queued' || d.status === 'downloading' || d.status === 'processing')
          .map((d) => d.id),
      );
      let completedAny = false;
      for (const prevId of prevActiveDownloadIdsRef.current) {
        if (!activeIds.has(prevId)) {
          const item = list.find((d) => d.id === prevId);
          if (item?.status === 'done') completedAny = true;
        }
      }
      prevActiveDownloadIdsRef.current = activeIds;
      setDownloads(list);
      if (completedAny) {
        loadMedia();
      }
    } catch (err) {
      console.error('Failed to load downloads:', err);
    }
  }, [loadMedia]);

  useEffect(() => {
    refreshDownloads();
  }, [refreshDownloads]);

  const hasActiveDownloads = downloads.some(
    (d) => d.status === 'queued' || d.status === 'downloading' || d.status === 'processing',
  );

  useEffect(() => {
    if (!hasActiveDownloads) return;
    const timer = setInterval(() => {
      refreshDownloads();
    }, 700);
    return () => clearInterval(timer);
  }, [hasActiveDownloads, refreshDownloads]);

  const handleStartDownload = useCallback(
    async (payload: {
      url: string;
      name?: string;
      audioOnly?: boolean;
      thumbnail?: string;
      duration?: number;
    }) => {
      const { job } = await api.startDownload(payload);
      prevActiveDownloadIdsRef.current.add(job.id);
      setDownloads((prev) => [job, ...prev.filter((d) => d.id !== job.id)]);
    },
    [],
  );

  const handleRetryDownload = useCallback(async (id: string) => {
    const { job } = await api.retryDownload(id);
    prevActiveDownloadIdsRef.current.add(job.id);
    setDownloads((prev) => prev.map((d) => (d.id === id ? job : d)));
  }, []);

  const handlePauseDownload = useCallback(async (id: string) => {
    const { job } = await api.pauseDownload(id);
    setDownloads((prev) => prev.map((d) => (d.id === id ? job : d)));
  }, []);

  const handleRemoveDownload = useCallback(async (id: string) => {
    await api.removeDownload(id);
    prevActiveDownloadIdsRef.current.delete(id);
    setDownloads((prev) => prev.filter((d) => d.id !== id));
  }, []);

  useEffect(() => {
    if (activeJobs.length === 0) return;
    const timer = setInterval(() => {
      refreshJobs();
    }, 700);
    return () => clearInterval(timer);
  }, [activeJobs.length, refreshJobs]);

  const handleChangeProviderModel = async (provider: ProviderId, model: string) => {
    await api.updateSettings({ activeProvider: provider, activeModel: model });
    await loadSettings();
    await loadAvailability();
  };

  const handleToggleStitch = (id: string) => {
    setStitchQueue((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const selectedMedia = media.find((m) => m.id === selectedId) || null;

  const chatMedia = useMemo(() => {
    if (!messages) return [];
    const ids = new Set<string>();
    for (const msg of messages) {
      if (msg.additionalResourceIds) {
        for (const id of msg.additionalResourceIds) {
          if (id) ids.add(id);
        }
      }
      if (msg.toolCalls) {
        for (const tc of msg.toolCalls) {
          if (tc.createdMediaId) {
            ids.add(tc.createdMediaId);
          }
          const args = tc.args;
          if (args && typeof args === 'object') {
            if (typeof args.mediaId === 'string' && args.mediaId) ids.add(args.mediaId);
            if (typeof args.audioMediaId === 'string' && args.audioMediaId) ids.add(args.audioMediaId);
            if (Array.isArray(args.mediaIds)) {
              for (const id of args.mediaIds) {
                if (typeof id === 'string' && id) ids.add(id);
              }
            }
          }
        }
      }
    }
    const result: MediaItem[] = [];
    for (const id of ids) {
      const item = media.find((m) => m.id === id);
      if (item) result.push(item);
    }
    return result;
  }, [messages, media]);
  const activeProvider = settings?.activeProvider || 'gemini';
  const activeModel = settings?.activeModel || 'gemini-2.5-flash';
  const keyConfigured = settings?.keys[activeProvider]?.configured ?? false;

  const activeDownloadCount = downloads.filter(
    (d) => d.status === 'queued' || d.status === 'downloading' || d.status === 'processing',
  ).length;

  return (
    <div className="fixed inset-0 flex bg-zinc-950 text-zinc-100 overflow-clip">
      {/* Left Collapsible Sidebar: Recent Chats & Navigation */}
      <div className="hidden lg:block h-full shrink-0">
        <RecentChatsSidebar
          open={leftOpen}
          onClose={() => setLeftOpen(false)}
          chats={chats}
          activeChatId={activeChatId}
          onSelectChat={handleSelectChat}
          onNewChat={handleNewChat}
          onDeleteChat={handleDeleteChat}
          activePage={activePage}
          onSelectPage={setActivePage}
          onOpenTemplates={() => setTemplatesOpen(true)}
          onOpenModels={() => setModelsOpen(true)}
          onOpenSettings={() => { setModelsOpen(false); setActivePage('settings'); }}
          mediaCount={media.length}
          assetsCount={assets.length}
        />
      </div>

      {/* Mobile Sidebar Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="relative z-10 h-full">
            <RecentChatsSidebar
              open={true}
              onClose={() => setDrawerOpen(false)}
              chats={chats}
              activeChatId={activeChatId}
              onSelectChat={(id) => {
                handleSelectChat(id);
                setDrawerOpen(false);
                setMobileTab('ai');
              }}
              onNewChat={() => {
                handleNewChat();
                setDrawerOpen(false);
                setMobileTab('ai');
              }}
              onDeleteChat={handleDeleteChat}
              activePage={activePage}
              onSelectPage={(page) => {
                setActivePage(page);
                setDrawerOpen(false);
                setMobileTab('ai');
              }}
              onOpenTemplates={() => {
                setTemplatesOpen(true);
                setDrawerOpen(false);
              }}
              onOpenModels={() => {
                setModelsOpen(true);
                setDrawerOpen(false);
              }}
              onOpenSettings={() => {
                setActivePage('settings');
                setDrawerOpen(false);
              }}
              mediaCount={media.length}
              assetsCount={assets.length}
            />
          </div>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col h-full">
        <Header
          activePage={activePage}
          onSelectPage={setActivePage}
          leftOpen={leftOpen}
          onToggleLeft={() => setLeftOpen((v) => !v)}
          onOpenDrawer={() => setDrawerOpen(true)}
          rightOpen={rightOpen}
          onToggleRight={() => setRightOpen((v) => !v)}
          mobileTab={mobileTab}
          onSelectMobileTab={setMobileTab}
        />

        {activePage === 'find-clips' ? (
          <main className="flex-1 min-h-0 flex overflow-clip">
            <FindClipsPage
              media={media}
              downloads={downloads}
              ytDlpReady={availability?.dependencies.ytDlp}
              onStartDownload={handleStartDownload}
              onRetryDownload={handleRetryDownload}
              onPauseDownload={handlePauseDownload}
              onRemoveDownload={handleRemoveDownload}
              onOpenInStudio={(item) => {
                loadMedia();
                setSelectedId(item.id);
                setRightOpen(true);
                setMobileTab('stage');
                setActivePage('studio');
              }}
              onBackToStudio={() => setActivePage('studio')}
              onOpenModels={() => setModelsOpen(true)}
            />
          </main>
        ) : activePage === 'settings' ? (
          <main className="flex-1 min-h-0 flex overflow-clip">
            <SettingsPage
              settings={settings}
              onSaved={() => {
                loadSettings();
                loadAvailability();
              }}
              onBackToStudio={() => setActivePage('studio')}
            />
          </main>
        ) : activePage === 'media' ? (
          <main className="flex-1 min-h-0 flex overflow-clip">
            <div className="w-full max-w-5xl mx-auto h-full">
              <MediaBin
                media={media}
                onMention={item => {
                  setInitialMention(item);
                  setSelectedId(item.id);
                  handleNewChat();
                  setActivePage('studio');
                  setMobileTab('ai');
                }}
                selectedId={selectedId}
                stitchQueue={stitchQueue}
                onSelect={(item) => {
                  setSelectedId(item.id);
                  setRightOpen(true);
                  setMobileTab('stage');
                  setActivePage('studio');
                }}
                onAddToStitch={handleToggleStitch}
                onRefresh={loadMedia}
                onAssetsRefresh={loadAssets}
                onClose={() => setActivePage('studio')}
                ytDlpReady={availability?.dependencies.ytDlp}
                onOpenModels={() => setModelsOpen(true)}
                onOpenFindClips={() => setActivePage('find-clips')}
              />
            </div>
          </main>
        ) : activePage === 'assets' ? (
          <main className="flex-1 min-h-0 flex overflow-clip">
            <AssetsLibraryPage
              assets={assets}
              onRefreshAssets={loadAssets}
              onRefreshMedia={loadMedia}
              onOpenInStudio={(item) => {
                setSelectedId(item.id);
                setRightOpen(true);
                setMobileTab('stage');
                setActivePage('studio');
              }}
              onMentionInAi={(item) => {
                setInitialMention(item);
                setSelectedId(item.id);
                handleNewChat();
                setActivePage('studio');
                setMobileTab('ai');
              }}
            />
          </main>
        ) : (
          <main ref={mainRef} className="flex-1 min-h-0 flex flex-row overflow-clip">
            {/* Main Area: AI Director Chat */}
            <div
              className={`${
                mobileTab === 'ai' ? 'block w-full' : 'hidden'
              } lg:block lg:flex-1 lg:min-w-[280px] min-h-0 h-full overflow-hidden`}
            >
              {chatError ? (
                <div role="alert" className="grid h-full place-content-center gap-3 text-center text-sm text-zinc-300">
                  <CopyableNotice text={chatError}/>
                  <button className="text-violet-300" onClick={retryChat}>Try again</button>
                  <button onClick={() => handleNewChat()}>Start a new chat</button>
                </div>
              ) : messages === null ? (
                <div role="status" className="grid h-full place-content-center text-sm text-zinc-400">Loading chat…</div>
              ) : <AiDirector
                key={activeChatId}
                chatId={activeChatId}
                initialMessages={messages}
                initialActiveRun={activeRun}
                initialMention={initialMention}
                onMessagesChange={handleMessagesChange}
                activeProvider={activeProvider}
                activeModel={activeModel}
                keyConfigured={keyConfigured}
                settings={settings}
                onChangeProviderModel={handleChangeProviderModel}
                templates={templates}
                activeTemplateId={activeTemplateId}
                onSelectTemplate={setActiveTemplateId}
                onOpenTemplates={() => setTemplatesOpen(true)}
                agents={agents}
                activeAgentId={activeAgentId}
                onSelectAgent={setActiveAgentId}
                onOpenAgents={() => setAgentsOpen(true)}
                media={media}
                onOpenSettings={() => { setModelsOpen(false); setActivePage('settings'); }}
                onMediaUpdated={() => {
                  loadMedia();
                  loadAssets();
                }}
                onPreviewMediaId={(id) => {
                  loadMedia();
                  setSelectedId(id);
                  setRightOpen(true);
                  setMobileTab('stage');
                }}
              />}
            </div>

        {/* Right Resize Handle */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize Media Panel"
          onPointerDown={(e) => {
            e.preventDefault();
            setDraggingSide('right');
          }}
          onDoubleClick={() => setRightWidth(DEFAULT_RIGHT_WIDTH)}
          title="Drag to resize • Double-click to reset"
          className={`hidden ${
            rightOpen ? 'lg:flex' : 'lg:hidden'
          } w-1.5 -mx-[3px] z-10 cursor-col-resize items-center justify-center group select-none shrink-0`}
        >
          <div
            className={`w-0.5 h-full transition-colors ${
              draggingSide === 'right' ? 'bg-violet-500' : 'bg-transparent group-hover:bg-violet-500/60'
            }`}
          />
        </div>

        {/* Right Panel: Media Panel (Video Stage & Studio Tools) */}
        <div
          style={{ '--panel-width': `${rightWidth}px` } as CSSProperties}
          className={`${mobileTab === 'stage' ? 'block w-full' : 'hidden'} ${
            rightOpen ? 'lg:block lg:w-[var(--panel-width)] lg:max-w-[52%] lg:shrink-0' : 'lg:hidden'
          } min-h-0 h-full overflow-hidden`}
        >
          <VideoStage
            selected={selectedMedia}
            chatMedia={chatMedia}
            onSelectMedia={setSelectedId}
            onClose={() => setRightOpen(false)}
          />
        </div>
      </main>
      )}
      </div>

      <ModelAvailabilityModal
        open={modelsOpen}
        onClose={() => setModelsOpen(false)}
        availability={availability}
        loading={availabilityLoading}
        activeJobs={activeJobs}
        jobOutcomes={jobOutcomes}
        onDismissJobOutcome={dismissJobOutcome}
        onTrackJob={trackJob}
        onRefresh={loadAvailability}
        onOpenSettings={() => { setModelsOpen(false); setActivePage('settings'); }}
      />

      <TemplatesModal
        open={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        templates={templates}
        media={media}
        activeTemplateId={activeTemplateId}
        onSelectTemplate={setActiveTemplateId}
        onRefresh={loadTemplates}
      />

      <AgentsModal
        open={agentsOpen}
        onClose={() => setAgentsOpen(false)}
        agents={agents}
        activeAgentId={activeAgentId}
        onSelectAgent={setActiveAgentId}
        onRefresh={loadAgents}
      />
    </div>
  );
}

export default App;
