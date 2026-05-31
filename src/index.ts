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
