import { GoogleGenAI, Type } from '@google/genai';
import { v4 as uuid } from 'uuid';
import { ToolCallTrace } from '../../config/store.js';
import { STUDIO_TOOLS, executeStudioTool, toolReporter } from './tools.js';
import { AgentEventEmitter, StudioToolDefinition } from './types.js';

function mapSchemaType(t: string): Type {
  switch (t.toLowerCase()) {
    case 'number':
    case 'integer':
      return Type.NUMBER;
    case 'boolean':
      return Type.BOOLEAN;
    case 'array':
      return Type.ARRAY;
    case 'object':
      return Type.OBJECT;
    default:
      return Type.STRING;
  }
}

function toGeminiParameters(params: StudioToolDefinition['parameters']): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const [key, prop] of Object.entries(params.properties)) {
    const mapped: Record<string, unknown> = {
      type: mapSchemaType(prop.type),
      description: prop.description,
    };
    if (prop.enum) mapped.enum = prop.enum;
    if (prop.items) {
      if (prop.items.type === 'object' && prop.items.properties) {
        const itemProps: Record<string, unknown> = {};
        for (const [ik, iv] of Object.entries(prop.items.properties as Record<string, { type: string; description?: string }>)) {
          itemProps[ik] = { type: mapSchemaType(iv.type), description: iv.description || '' };
        }
        mapped.items = { type: Type.OBJECT, properties: itemProps, required: prop.items.required };
      } else {
        mapped.items = { type: mapSchemaType(prop.items.type) };
      }
    }
    properties[key] = mapped;
  }
  return {
    type: Type.OBJECT,
    properties,
    required: params.required,
  };
}

export async function runGeminiAgent(options: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  userMessage: string;
  emit: AgentEventEmitter;
  signal?: AbortSignal;
}): Promise<{ content: string; toolCalls: ToolCallTrace[] }> {
  const ai = new GoogleGenAI({ apiKey: options.apiKey });
  const functionDeclarations = STUDIO_TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: toGeminiParameters(t.parameters),
  }));

  const contents: Array<Record<string, unknown>> = [
    ...options.history.slice(-12).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: [{ text: options.userMessage }] },
  ];

  const allTraces: ToolCallTrace[] = [];
  const MAX_TURNS = 10;

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    if (options.signal?.aborted) {
      throw new Error('Request cancelled');
    }
    options.emit({ type: 'status', message: turn === 0 ? 'Thinking with Gemini...' : 'Analyzing tool results...' });

    const response = await ai.models.generateContent({
      model: options.model,
      contents: contents as never,
      config: {
        systemInstruction: options.systemPrompt,
        tools: [{ functionDeclarations }] as never,
      },
    });

    const candidateContent = response.candidates?.[0]?.content;
    if (candidateContent) {
      contents.push(candidateContent as Record<string, unknown>);
    }

    const calls = response.functionCalls;
    if (!calls || calls.length === 0) {
      const text = response.text || 'Done.';
      return { content: text, toolCalls: allTraces };
    }

    const responseParts: Array<Record<string, unknown>> = [];
    for (const call of calls) {
      const callName = call.name || 'unknown_tool';
      const callArgs = (call.args || {}) as Record<string, unknown>;
      const trace: ToolCallTrace = {
        id: call.id || uuid(),
        name: callName,
        args: callArgs,
        status: 'running',
      };
      allTraces.push(trace);
      options.emit({ type: 'tool_start', trace: { ...trace } });

      try {
        const res = await executeStudioTool(callName, callArgs, toolReporter(trace.id, options.emit), options.signal);
        trace.status = 'done';
        trace.result = res.output;
        trace.createdMediaId = res.createdMediaId;
        options.emit({ type: 'tool_result', trace: { ...trace } });
        responseParts.push({
          functionResponse: {
            name: callName,
            response: { result: res.output },
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        trace.status = 'error';
        trace.error = msg;
        options.emit({ type: 'tool_result', trace: { ...trace } });
        responseParts.push({
          functionResponse: {
            name: callName,
            response: { error: msg },
          },
        });
      }
    }

    contents.push({ role: 'user', parts: responseParts });
  }

  return {
    content: 'Reached maximum tool-calling steps. Check the generated clips in your media library!',
    toolCalls: allTraces,
  };
}
