import OpenAI from 'openai';
import type { ChatCompletionMessageParam, ChatCompletionTool } from 'openai/resources/chat/completions';
import { v4 as uuid } from 'uuid';
import { ProviderId, ToolCallTrace } from '../../config/store.js';
import { STUDIO_TOOLS, executeStudioTool, toolReporter } from './tools.js';
import { AgentEventEmitter } from './types.js';

export async function runOpenAICompatAgent(options: {
  provider: Extract<ProviderId, 'openai' | 'deepseek' | 'orcarouter' | 'local'>;
  apiKey: string;
  baseURL?: string;
  model: string;
  systemPrompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  userMessage: string;
  emit: AgentEventEmitter;
  signal?: AbortSignal;
}): Promise<{ content: string; toolCalls: ToolCallTrace[] }> {
  const baseURL =
    options.baseURL ||
    (options.provider === 'deepseek'
      ? 'https://api.deepseek.com'
      : options.provider === 'orcarouter'
        ? 'https://api.orcarouter.ai/v1'
        : options.provider === 'local'
          ? 'http://localhost:11434/v1'
          : undefined);

  const client = new OpenAI({
    apiKey: options.apiKey || 'local',
    baseURL,
  });

  const tools: ChatCompletionTool[] = STUDIO_TOOLS.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters as Record<string, unknown>,
    },
  }));

  const messages: ChatCompletionMessageParam[] = [
    { role: 'system', content: options.systemPrompt },
    ...options.history.slice(-12).map((m) => ({
      role: m.role,
      content: m.content,
    })),
    { role: 'user', content: options.userMessage },
  ];

  const allTraces: ToolCallTrace[] = [];
  const MAX_TURNS = 10;
  const providerLabel =
    options.provider === 'deepseek'
      ? 'DeepSeek'
      : options.provider === 'orcarouter'
        ? 'Orca Router'
        : options.provider === 'local'
          ? 'Local LLM'
          : 'OpenAI';

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    if (options.signal?.aborted) {
      throw new Error('Request cancelled');
    }
    options.emit({
      type: 'status',
      message: turn === 0 ? `Thinking with ${providerLabel}...` : 'Analyzing tool results...',
    });

    const completion = await client.chat.completions.create({
      model: options.model,
      messages,
      tools,
    });

    const msg = completion.choices[0]?.message;
    if (!msg) {
      return { content: 'No response returned from model.', toolCalls: allTraces };
    }

    messages.push(msg);

    if (!msg.tool_calls || msg.tool_calls.length === 0) {
      return { content: msg.content || 'Done.', toolCalls: allTraces };
    }

    for (const tc of msg.tool_calls) {
      const fnName = tc.function.name;
      let fnArgs: Record<string, unknown> = {};
      try {
        fnArgs = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        fnArgs = {};
      }

      const trace: ToolCallTrace = {
        id: tc.id || uuid(),
        name: fnName,
        args: fnArgs,
        status: 'running',
      };
      allTraces.push(trace);
      options.emit({ type: 'tool_start', trace: { ...trace } });

      try {
        const res = await executeStudioTool(fnName, fnArgs, toolReporter(trace.id, options.emit), options.signal);
        trace.status = 'done';
        trace.result = res.output;
        trace.createdMediaId = res.createdMediaId;
        options.emit({ type: 'tool_result', trace: { ...trace } });

        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(res.output),
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        trace.status = 'error';
        trace.error = errMsg;
        options.emit({ type: 'tool_result', trace: { ...trace } });

        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify({ error: errMsg }),
        });
      }
    }
  }

  return {
    content: 'Reached maximum tool-calling steps. Check the generated clips in your media library!',
    toolCalls: allTraces,
  };
}
