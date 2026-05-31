import OpenAI from 'openai';
import type {
  AgentRequest,
  AgentResponse,
  AgentToolDefinition,
  LlmClient,
} from '../types.js';

interface OpenAiResponsesApi {
  create(payload: unknown): Promise<unknown>;
}

interface OpenAiLikeClient {
  responses: OpenAiResponsesApi;
}

interface ToolCall {
  callId: string;
  name: string;
  argumentsText: string;
}

export interface OpenAiClientOptions {
  apiKey: string;
  model: string;
  client?: OpenAiLikeClient;
}

export class OpenAiClient implements LlmClient {
  public readonly provider = 'openai' as const;
  public readonly model: string;
  private readonly client: OpenAiLikeClient;

  public constructor(options: OpenAiClientOptions) {
    this.model = options.model;
    this.client = options.client ?? new OpenAI({ apiKey: options.apiKey });
  }

  public async chat(request: AgentRequest): Promise<AgentResponse> {
    const tools = request.tools ?? [];
    let response = await this.client.responses.create({
      model: this.model,
      input: request.userText,
      instructions: request.systemPrompt,
      tools: tools.length > 0 ? toOpenAiTools(tools) : undefined,
    });

    const maxRounds = request.maxToolRounds ?? 3;
    let round = 0;

    while (round < maxRounds) {
      const toolCalls = extractToolCalls(response);
      if (toolCalls.length === 0) {
        break;
      }

      const outputs = await Promise.all(
        toolCalls.map(async (call) => {
          const tool = tools.find((candidate) => candidate.name === call.name);
          if (!tool) {
            throw new Error(`Model called unknown tool: ${call.name}`);
          }

          const parsedInput = parseToolInput(call.argumentsText);
          const output = await tool.handler(parsedInput);

          return {
            type: 'function_call_output',
            call_id: call.callId,
            output: JSON.stringify(output),
          };
        }),
      );

      response = await this.client.responses.create({
        model: this.model,
        input: outputs,
        instructions: request.systemPrompt,
        tools: toOpenAiTools(tools),
        previous_response_id: getResponseId(response),
      });

      round += 1;
    }

    if (extractToolCalls(response).length > 0) {
      throw new Error(`OpenAI tool loop exceeded max rounds (${maxRounds})`);
    }

    const text = extractOutputText(response).trim();
    if (!text) {
      throw new Error('OpenAI response did not include output text');
    }

    return {
      provider: this.provider,
      model: this.model,
      text,
    };
  }
}

function toOpenAiTools(tools: AgentToolDefinition[]): Array<Record<string, unknown>> {
  return tools.map((tool) => ({
    type: 'function',
    name: tool.name,
    description: tool.description,
    parameters: tool.inputSchema,
  }));
}

function extractOutputText(response: unknown): string {
  if (!response || typeof response !== 'object') {
    return '';
  }

  const candidate = response as { output_text?: unknown };
  return typeof candidate.output_text === 'string' ? candidate.output_text : '';
}

function getResponseId(response: unknown): string | undefined {
  if (!response || typeof response !== 'object') {
    return undefined;
  }

  const candidate = response as { id?: unknown };
  return typeof candidate.id === 'string' ? candidate.id : undefined;
}

function extractToolCalls(response: unknown): ToolCall[] {
  if (!response || typeof response !== 'object') {
    return [];
  }

  const candidate = response as { output?: unknown };
  if (!Array.isArray(candidate.output)) {
    return [];
  }

  const toolCalls: ToolCall[] = [];

  for (const entry of candidate.output) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }

    const item = entry as {
      type?: unknown;
      call_id?: unknown;
      name?: unknown;
      arguments?: unknown;
    };

    if (
      item.type === 'function_call'
      && typeof item.call_id === 'string'
      && typeof item.name === 'string'
      && typeof item.arguments === 'string'
    ) {
      toolCalls.push({
        callId: item.call_id,
        name: item.name,
        argumentsText: item.arguments,
      });
    }
  }

  return toolCalls;
}

function parseToolInput(argumentsText: string): unknown {
  try {
    return JSON.parse(argumentsText) as unknown;
  } catch {
    throw new Error(`Tool arguments were not valid JSON: ${argumentsText}`);
  }
}
