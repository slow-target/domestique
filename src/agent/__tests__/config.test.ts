import { describe, expect, it } from 'vitest';
import { loadAgentConfig } from '../config.js';

describe('loadAgentConfig', () => {
  it('defaults to openai and default model values', () => {
    const config = loadAgentConfig({
      OPENAI_API_KEY: 'test-key',
    });

    expect(config.provider).toBe('openai');
    expect(config.openaiModel).toBe('gpt-4.1-mini');
    expect(config.bedrockModelId).toBe('anthropic.claude-3-haiku-20240307-v1:0');
  });

  it('throws if openai provider is active and key is missing', () => {
    expect(() => loadAgentConfig({ LLM_PROVIDER: 'openai' })).toThrow(
      'OPENAI_API_KEY is required when LLM_PROVIDER=openai',
    );
  });

  it('allows bedrock provider without openai key', () => {
    const config = loadAgentConfig({
      LLM_PROVIDER: 'bedrock',
      BEDROCK_MODEL_ID: 'anthropic.claude-3-5-haiku-20241022-v1:0',
    });

    expect(config.provider).toBe('bedrock');
    expect(config.bedrockModelId).toBe('anthropic.claude-3-5-haiku-20241022-v1:0');
  });
});
