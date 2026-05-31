export type LlmProvider = 'openai' | 'bedrock';

export interface AgentToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (input: unknown) => Promise<unknown>;
}

export interface AgentRequest {
  userText: string;
  systemPrompt?: string;
  tools?: AgentToolDefinition[];
  maxToolRounds?: number;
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
