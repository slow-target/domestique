export const name = 'domestique';

export { askAgent, createAgentFromEnv } from './agent/agent.js';
export {
	answerRideQuestion,
	answerRideQuestionForRide,
	answerRideQuestionForRideWithClientLiveTools,
	answerRideQuestionForRideWithLiveTools,
	answerRideQuestionForRideWithClient,
	answerRideQuestionWithClientLiveTools,
	answerRideQuestionWithLiveTools,
	answerRideQuestionWithClient,
} from './agent/ride-agent.js';
export { loadRideContext } from './agent/context-store.js';
export { handleAskApi } from './channels/api.js';
export { handleRideCommand, InMemoryRideSessionStore } from './channels/ride-session.js';
export { normalizeTelegramUpdate, parseRideName, sendTelegramMessage } from './channels/telegram.js';
export { handleTelegramWebhook } from './channels/webhook.js';
