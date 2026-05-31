import type { RideContext } from '../prep/types.js';
import type { Coord } from '../spatial/types.js';
import { askAgent } from './agent.js';
import { loadRideContext } from './context-store.js';
import { buildSystemPrompt } from './system-prompt.js';
import { nearby } from './tools/nearby.js';
import { paceCheck } from './tools/pace.js';
import { upcomingControls } from './tools/schedule.js';
import type { AgentResponse, LlmClient } from './types.js';

export interface RideQuestion {
  text: string;
  context: RideContext;
  position: Coord;
  nowIso?: string;
  env?: NodeJS.ProcessEnv;
}

export interface RideLookupQuestion {
  text: string;
  rideName: string;
  position: Coord;
  nowIso?: string;
  ridesDir?: string;
  env?: NodeJS.ProcessEnv;
}

export async function answerRideQuestion(question: RideQuestion): Promise<AgentResponse> {
  const toolContext = buildToolContext(question);
  const prompt = `${buildSystemPrompt(question.context)}\n\nTool context:\n${JSON.stringify(toolContext, null, 2)}`;

  return askAgent(question.text, {
    env: question.env,
    systemPrompt: prompt,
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
