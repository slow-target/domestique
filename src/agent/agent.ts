import { loadAgentConfig } from './config.js';
import { BedrockClient } from './providers/bedrock.js';
import { OpenAiClient } from './providers/openai.js';
import type { AgentResponse, AgentToolDefinition, LlmClient } from './types.js';

export interface AskAgentOptions {
  env?: NodeJS.ProcessEnv;
  systemPrompt?: string;
  tools?: AgentToolDefinition[];
}

export function createAgentFromEnv(env: NodeJS.ProcessEnv = process.env): LlmClient {
  const config = loadAgentConfig(env);

  if (config.provider === 'openai') {
    return new OpenAiClient({
      apiKey: config.openaiApiKey ?? '',
      model: config.openaiModel,
    });
  }

  return new BedrockClient({
    modelId: config.bedrockModelId,
  });
}

export async function askAgent(userText: string, options: AskAgentOptions = {}): Promise<AgentResponse> {
  const agent = createAgentFromEnv(options.env);
  return agent.chat({
    userText,
    systemPrompt: options.systemPrompt,
    tools: options.tools,
  });
}
