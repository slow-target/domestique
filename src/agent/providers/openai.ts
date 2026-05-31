import OpenAI from 'openai';
import type { AgentRequest, AgentResponse, LlmClient } from '../types.js';

export interface OpenAiClientOptions {
  apiKey: string;
  model: string;
  client?: OpenAI;
}

export class OpenAiClient implements LlmClient {
  public readonly provider = 'openai' as const;
  public readonly model: string;
  private readonly client: OpenAI;

  public constructor(options: OpenAiClientOptions) {
    this.model = options.model;
    this.client = options.client ?? new OpenAI({ apiKey: options.apiKey });
  }

  public async chat(request: AgentRequest): Promise<AgentResponse> {
    const response = await this.client.responses.create({
      model: this.model,
      input: request.userText,
      instructions: request.systemPrompt,
    });

    const text = response.output_text?.trim();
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
