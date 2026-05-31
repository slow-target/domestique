import { describe, expect, it } from 'vitest';
import { OpenAiClient } from '../providers/openai.js';
import type { AgentToolDefinition } from '../types.js';

class FakeResponsesApi {
  public readonly payloads: Array<Record<string, unknown>> = [];
  private readonly queue: unknown[];

  public constructor(queue: unknown[]) {
    this.queue = queue;
  }

  public async create(payload: unknown): Promise<unknown> {
    this.payloads.push(payload as Record<string, unknown>);
    const next = this.queue.shift();
    if (!next) {
      throw new Error('No queued response available');
    }

    return next;
  }
}

describe('OpenAiClient', () => {
  it('returns output text for plain chat responses', async () => {
    const api = new FakeResponsesApi([
      { output_text: ' hello rider ' },
    ]);

    const client = new OpenAiClient({
      apiKey: 'test-key',
      model: 'gpt-4.1-mini',
      client: { responses: api },
    });

    const result = await client.chat({ userText: 'hi' });

    expect(result.text).toBe('hello rider');
    expect(api.payloads).toHaveLength(1);
  });

  it('executes function tools and continues response loop', async () => {
    const api = new FakeResponsesApi([
      {
        id: 'resp_1',
        output_text: '',
        output: [
          {
            type: 'function_call',
            call_id: 'call_1',
            name: 'pace_check',
            arguments: '{"km":50}',
          },
        ],
      },
      {
        id: 'resp_2',
        output_text: 'You are 10 minutes ahead.',
        output: [],
      },
    ]);

    const seenInputs: unknown[] = [];
    const tools: AgentToolDefinition[] = [
      {
        name: 'pace_check',
        description: 'Compute time in hand at rider location',
        inputSchema: {
          type: 'object',
          properties: {
            km: { type: 'number' },
          },
          required: ['km'],
        },
        handler: async (input) => {
          seenInputs.push(input);
          return { time_in_hand_minutes: 10 };
        },
      },
    ];

    const client = new OpenAiClient({
      apiKey: 'test-key',
      model: 'gpt-4.1-mini',
      client: { responses: api },
    });

    const result = await client.chat({
      userText: 'how am i doing?',
      tools,
    });

    expect(result.text).toContain('10 minutes ahead');
    expect(seenInputs).toEqual([{ km: 50 }]);
    expect(api.payloads).toHaveLength(2);
    expect(api.payloads[1]).toMatchObject({
      previous_response_id: 'resp_1',
    });
  });

  it('fails with a clear error when tool loop exceeds max rounds', async () => {
    const api = new FakeResponsesApi([
      {
        id: 'resp_1',
        output_text: '',
        output: [
          {
            type: 'function_call',
            call_id: 'call_1',
            name: 'pace_check',
            arguments: '{}',
          },
        ],
      },
      {
        id: 'resp_2',
        output_text: '',
        output: [
          {
            type: 'function_call',
            call_id: 'call_2',
            name: 'pace_check',
            arguments: '{}',
          },
        ],
      },
    ]);

    const client = new OpenAiClient({
      apiKey: 'test-key',
      model: 'gpt-4.1-mini',
      client: { responses: api },
    });

    await expect(
      client.chat({
        userText: 'how am i doing?',
        maxToolRounds: 1,
        tools: [
          {
            name: 'pace_check',
            description: 'Compute pace',
            inputSchema: { type: 'object' },
            handler: async () => ({ ok: true }),
          },
        ],
      }),
    ).rejects.toThrow('OpenAI tool loop exceeded max rounds (1)');
  });
});
