export type LlmProvider = 'openai' | 'bedrock';

export interface AgentRequest {
  userText: string;
  systemPrompt?: string;
}

export interface AgentResponse {
  provider: LlmProvider;
  model: string;
  text: string;
}

export interface LlmClient {
  readonly provider: LlmProvider;
  readonly model: string;
  chat(request: AgentRequest): Promise<AgentResponse>;
}

export interface AgentConfig {
  provider: LlmProvider;
  openaiApiKey?: string;
  openaiModel: string;
  bedrockModelId: string;
}
