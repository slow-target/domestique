import type { AgentConfig, LlmProvider } from './types.js';

const DEFAULT_OPENAI_MODEL = 'gpt-4.1-mini';
const DEFAULT_BEDROCK_MODEL = 'anthropic.claude-3-haiku-20240307-v1:0';

function normalizeProvider(value: string | undefined): LlmProvider {
  if (!value) {
    return 'openai';
  }

  const normalized = value.trim().toLowerCase();
  if (normalized === 'openai' || normalized === 'bedrock') {
    return normalized;
  }

  throw new Error(`Unsupported LLM_PROVIDER value: ${value}`);
}

export function loadAgentConfig(env: NodeJS.ProcessEnv = process.env): AgentConfig {
  const provider = normalizeProvider(env.LLM_PROVIDER);
  const openaiApiKey = env.OPENAI_API_KEY?.trim();
  const openaiModel = env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
  const bedrockModelId = env.BEDROCK_MODEL_ID?.trim() || DEFAULT_BEDROCK_MODEL;

  if (provider === 'openai' && !openaiApiKey) {
    throw new Error('OPENAI_API_KEY is required when LLM_PROVIDER=openai');
  }

  return {
    provider,
    openaiApiKey,
    openaiModel,
    bedrockModelId,
  };
}
