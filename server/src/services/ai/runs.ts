import { ToolCallTrace } from '../../config/store.js';
import { AgentEvent, AgentEventEmitter } from './types.js';

export interface ActiveRunSnapshot {
  statusText: string | null;
  traces: ToolCallTrace[];
}

export interface ActiveRunState {
  chatId: string;
  abortController: AbortController;
  statusText: string | null;
  traces: ToolCallTrace[];
  subscribers: Set<AgentEventEmitter>;
}

const activeRuns = new Map<string, ActiveRunState>();

export function getActiveRun(chatId: string): ActiveRunState | undefined {
  return activeRuns.get(chatId);
}

export function getActiveRunSnapshot(chatId: string): ActiveRunSnapshot | null {
  const run = activeRuns.get(chatId);
  if (!run) return null;
  return {
    statusText: run.statusText,
    traces: run.traces.map((t) => ({ ...t })),
  };
}

export function subscribeToRun(chatId: string, listener: AgentEventEmitter): (() => void) | null {
  const run = activeRuns.get(chatId);
  if (!run) return null;
  run.subscribers.add(listener);
  return () => {
    run.subscribers.delete(listener);
  };
}

export function stopChatRun(chatId: string): boolean {
  const run = activeRuns.get(chatId);
  if (!run) return false;
  run.abortController.abort();
  return true;
}

export function startChatRun(
  chatId: string,
  runner: (emit: AgentEventEmitter, signal: AbortSignal) => Promise<unknown>,
): ActiveRunState {
  const abortController = new AbortController();
  const run: ActiveRunState = {
    chatId,
    abortController,
    statusText: 'Connecting to AI Director...',
    traces: [],
    subscribers: new Set(),
  };
  activeRuns.set(chatId, run);

  const broadcast = (event: AgentEvent) => {
    for (const sub of Array.from(run.subscribers)) {
      try {
        sub(event);
      } catch {
        // Ignore individual subscriber write failures
      }
    }
  };

  const emit: AgentEventEmitter = (event) => {
    let outgoing = event;
    if (event.type === 'status') {
      run.statusText = event.message;
    } else if (event.type === 'tool_start') {
      const trace: ToolCallTrace = {
        ...event.trace,
        startedAt: event.trace.startedAt ?? Date.now(),
      };
      run.traces.push(trace);
      outgoing = { type: 'tool_start', trace: { ...trace } };
    } else if (event.type === 'tool_progress') {
      const target = run.traces.find((t) => t.id === event.id);
      if (target && target.status === 'running') {
        target.progress = event.progress;
        target.message = event.message;
      }
    } else if (event.type === 'tool_result') {
      const idx = run.traces.findIndex((t) => t.id === event.trace.id);
      const startedAt = idx >= 0 ? run.traces[idx].startedAt : undefined;
      const updated: ToolCallTrace = { ...event.trace, startedAt };
      if (idx >= 0) {
        run.traces[idx] = updated;
      } else {
        run.traces.push(updated);
      }
      outgoing = { type: 'tool_result', trace: { ...updated } };
    } else if (event.type === 'assistant_message') {
      run.traces = [];
      run.statusText = null;
    }
    broadcast(outgoing);
  };

  Promise.resolve()
    .then(() => runner(emit, abortController.signal))
    .catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      emit({ type: 'error', error: msg });
      emit({ type: 'done' });
    })
    .finally(() => {
      if (activeRuns.get(chatId) === run) {
        activeRuns.delete(chatId);
      }
      run.subscribers.clear();
    });

  return run;
}
