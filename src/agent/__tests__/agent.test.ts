import { describe, expect, it } from 'vitest';
import { createAgentFromEnv } from '../agent.js';

describe('createAgentFromEnv', () => {
  it('creates an OpenAI client when provider is openai', () => {
    const agent = createAgentFromEnv({
      LLM_PROVIDER: 'openai',
      OPENAI_API_KEY: 'test-key',
      OPENAI_MODEL: 'gpt-4.1-mini',
    });

    expect(agent.provider).toBe('openai');
    expect(agent.model).toBe('gpt-4.1-mini');
  });

  it('creates a Bedrock fallback client when provider is bedrock', () => {
    const agent = createAgentFromEnv({
      LLM_PROVIDER: 'bedrock',
      BEDROCK_MODEL_ID: 'anthropic.claude-3-haiku-20240307-v1:0',
    });

    expect(agent.provider).toBe('bedrock');
    expect(agent.model).toBe('anthropic.claude-3-haiku-20240307-v1:0');
  });
});
