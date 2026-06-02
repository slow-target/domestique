import type { AgentRequest, AgentResponse, LlmClient } from '../types.js';

export interface BedrockClientOptions {
  modelId: string;
}

export class BedrockClient implements LlmClient {
  public readonly provider = 'bedrock' as const;
  public readonly model: string;

  public constructor(options: BedrockClientOptions) {
    this.model = options.modelId;
  }

  public async chat(
    // Bedrock is temporarily disabled; the request is intentionally unused here.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    request: AgentRequest,
  ): Promise<AgentResponse> {
    throw new Error(
      'Bedrock provider is configured but currently unavailable. Set LLM_PROVIDER=openai until AWS Bedrock Anthropic authorization is resolved.',
    );
  }
}
