import type { RideContext } from '../prep/types.js';
import type { Coord } from '../spatial/types.js';
import type { AppStateStore } from '../app/user-store.js';
import { askAgent } from './agent.js';
import { loadRideContext } from './context-store.js';
import { buildSystemPrompt } from './system-prompt.js';
import { nearby } from './tools/nearby.js';
import { paceCheck } from './tools/pace.js';
import { upcomingControls } from './tools/schedule.js';
import type { AgentResponse, AgentToolDefinition, LlmClient } from './types.js';

export interface RideQuestion {
  userId?: string;
  text: string;
  context: RideContext;
  position: Coord;
  nowIso?: string;
  env?: NodeJS.ProcessEnv;
}

export interface RideLookupQuestion {
  userId?: string;
  text: string;
  rideName: string;
  position: Coord;
  nowIso?: string;
  ridesDir?: string;
  env?: NodeJS.ProcessEnv;
  appStateStore?: AppStateStore;
}

export async function answerRideQuestion(question: RideQuestion): Promise<AgentResponse> {
  const toolContext = buildToolContext(question);
  const prompt = `${buildSystemPrompt(question.context)}\n\nTool context:\n${JSON.stringify(toolContext, null, 2)}`;

  return askAgent(question.text, {
    env: question.env,
    systemPrompt: prompt,
  });
}

export async function answerRideQuestionWithLiveTools(
  question: RideQuestion,
): Promise<AgentResponse> {
  return askAgent(question.text, {
    env: question.env,
    systemPrompt: `${buildSystemPrompt(question.context)}\n\nUse tools when needed before answering.`,
    tools: buildLiveTools(question.context, question.position, question.nowIso),
  });
}

export async function answerRideQuestionForRide(
  question: RideLookupQuestion,
): Promise<AgentResponse> {
  const context = await loadRideContext(question.rideName, {
    ridesDir: question.ridesDir,
  });

  return answerRideQuestion({
    text: question.text,
    context,
    position: question.position,
    nowIso: question.nowIso,
    env: question.env,
  });
}

export async function answerRideQuestionForRideWithLiveTools(
  question: RideLookupQuestion,
): Promise<AgentResponse> {
  const context = await loadRideContext(question.rideName, {
    ridesDir: question.ridesDir,
    appStateStore: question.appStateStore,
    userId: question.userId,
  });

  return answerRideQuestionWithLiveTools({
    text: question.text,
    context,
    position: question.position,
    nowIso: question.nowIso,
    env: question.env,
  });
}

export async function answerRideQuestionWithoutPosition(
  question: { userId?: string; rideName: string; text: string; nowIso?: string; ridesDir?: string; env?: NodeJS.ProcessEnv; appStateStore?: AppStateStore },
): Promise<AgentResponse> {
  const context = await loadRideContext(question.rideName, {
    ridesDir: question.ridesDir,
    appStateStore: question.appStateStore,
    userId: question.userId,
  });

  const prompt = `${buildSystemPrompt(context)}\n\nThe rider has not shared their location yet. Answer their question using the route context (schedule, cues, controls) but note you cannot provide position-specific info like pace check or nearby services without a location. Suggest they share their live location for more precise guidance.`;

  return askAgent(question.text, {
    env: question.env,
    systemPrompt: prompt,
  });
}

export async function answerRideQuestionWithClient(
  client: LlmClient,
  question: Omit<RideQuestion, 'env'>,
): Promise<AgentResponse> {
  const toolContext = buildToolContext(question);
  const prompt = `${buildSystemPrompt(question.context)}\n\nTool context:\n${JSON.stringify(toolContext, null, 2)}`;

  return client.chat({
    userText: question.text,
    systemPrompt: prompt,
  });
}

export async function answerRideQuestionWithClientLiveTools(
  client: LlmClient,
  question: Omit<RideQuestion, 'env'>,
): Promise<AgentResponse> {
  return client.chat({
    userText: question.text,
    systemPrompt: `${buildSystemPrompt(question.context)}\n\nUse tools when needed before answering.`,
    tools: buildLiveTools(question.context, question.position, question.nowIso),
  });
}

export async function answerRideQuestionForRideWithClient(
  client: LlmClient,
  question: Omit<RideLookupQuestion, 'env'>,
): Promise<AgentResponse> {
  const context = await loadRideContext(question.rideName, {
    ridesDir: question.ridesDir,
  });

  return answerRideQuestionWithClient(client, {
    text: question.text,
    context,
    position: question.position,
    nowIso: question.nowIso,
  });
}

export async function answerRideQuestionForRideWithClientLiveTools(
  client: LlmClient,
  question: Omit<RideLookupQuestion, 'env'>,
): Promise<AgentResponse> {
  const context = await loadRideContext(question.rideName, {
    ridesDir: question.ridesDir,
  });

  return answerRideQuestionWithClientLiveTools(client, {
    text: question.text,
    context,
    position: question.position,
    nowIso: question.nowIso,
  });
}

function buildLiveTools(
  context: RideContext,
  position: Coord,
  nowIso?: string,
): AgentToolDefinition[] {
  return [
    {
      name: 'pace_check',
      description: 'Snap rider position to route and compute time in hand against schedule.',
      inputSchema: {
        type: 'object',
        properties: {
          nowIso: { type: 'string' },
        },
      },
      handler: async (input) => {
        const inputObj = asObject(input);
        const overrideNow = typeof inputObj.nowIso === 'string' ? inputObj.nowIso : undefined;
        return paceCheck(context, position, overrideNow ?? nowIso);
      },
    },
    {
      name: 'nearby',
      description: 'Find nearby services around current rider position.',
      inputSchema: {
        type: 'object',
        properties: {
          categories: {
            type: 'array',
            items: { type: 'string' },
          },
          aheadOnly: { type: 'boolean' },
          limit: { type: 'number' },
        },
      },
      handler: async (input) => {
        const inputObj = asObject(input);
        const categories = Array.isArray(inputObj.categories)
          ? inputObj.categories.filter((value): value is string => typeof value === 'string')
          : undefined;
        const aheadOnly = typeof inputObj.aheadOnly === 'boolean' ? inputObj.aheadOnly : true;
        const limit = typeof inputObj.limit === 'number' ? inputObj.limit : 5;

        return nearby(context, {
          position,
          categories,
          aheadOnly,
          limit,
        });
      },
    },
    {
      name: 'schedule_lookup',
      description: 'Return upcoming controls with expected arrival and margin.',
      inputSchema: {
        type: 'object',
        properties: {
          limit: { type: 'number' },
        },
      },
      handler: async (input) => {
        const inputObj = asObject(input);
        const limit = typeof inputObj.limit === 'number' ? inputObj.limit : 3;
        return upcomingControls(context, position, limit);
      },
    },
  ];
}

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object') {
    return {};
  }

  return value as Record<string, unknown>;
}

function buildToolContext(question: Omit<RideQuestion, 'env'> | RideQuestion): Record<string, unknown> {
  const text = question.text.toLowerCase();
  const context: Record<string, unknown> = {
    pace: paceCheck(question.context, question.position, question.nowIso),
  };

  if (mentionsNearbyIntent(text)) {
    context.nearby = nearby(question.context, {
      position: question.position,
      categories: inferCategories(text),
      aheadOnly: true,
      limit: 5,
    });
  }

  if (mentionsControlIntent(text)) {
    context.upcoming_controls = upcomingControls(question.context, question.position, 3);
  }

  return context;
}

function mentionsNearbyIntent(text: string): boolean {
  return /(near|cafe|food|shop|station|water|toilet)/.test(text);
}

function mentionsControlIntent(text: string): boolean {
  return /(control|schedule|cutoff|closing|next stop)/.test(text);
}

function inferCategories(text: string): string[] {
  const categories: string[] = [];

  if (/(cafe|food)/.test(text)) categories.push('food');
  if (/(shop|bike)/.test(text)) categories.push('bike_shops');
  if (/station/.test(text)) categories.push('stations');
  if (/water/.test(text)) categories.push('water');
  if (/(toilet|loo)/.test(text)) categories.push('toilets');

  return categories;
}
