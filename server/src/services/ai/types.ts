import { ProviderId, ToolCallTrace } from '../../config/store.js';

export interface StudioToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, {
      type: string;
      description: string;
      enum?: string[];
      items?: { type: string; properties?: Record<string, unknown>; required?: string[] };
    }>;
    required?: string[];
  };
}

export type AgentEvent =
  | { type: 'sync'; statusText: string | null; traces: ToolCallTrace[] }
  | { type: 'status'; message: string }
  | { type: 'tool_start'; trace: ToolCallTrace }
  | { type: 'tool_progress'; id: string; progress: number; message?: string }
  | { type: 'tool_result'; trace: ToolCallTrace }
  | { type: 'assistant_message'; id: string; content: string; provider: ProviderId; model: string; toolCalls: ToolCallTrace[] }
  | { type: 'error'; error: string }
  | { type: 'done' };

export type AgentEventEmitter = (event: AgentEvent) => void;
