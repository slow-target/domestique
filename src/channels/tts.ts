import OpenAI from 'openai';

export type TtsFunction = (text: string) => Promise<Uint8Array>;

export function createOpenAiTts(apiKey?: string): TtsFunction {
  const key = apiKey ?? process.env.OPENAI_API_KEY;
  if (!key) {
    throw new Error('OPENAI_API_KEY is required for TTS');
  }

  const client = new OpenAI({ apiKey: key });

  return async (text: string): Promise<Uint8Array> => {
    const response = await client.audio.speech.create({
      model: 'tts-1',
      voice: 'nova',
      input: text,
      response_format: 'opus',
    });

    return new Uint8Array(await response.arrayBuffer());
  };
}
