import type { z } from 'zod';
import { components } from './domestique-zod.js';

export type AppStatus = z.infer<typeof components.schemas.AppStatus>;
export type AskApiRequest = z.infer<typeof components.schemas.AskApiRequest>;
export type AskApiResponse = z.infer<typeof components.schemas.AskApiResponse>;
export type RwgpsLinkStartApiRequest = z.infer<typeof components.schemas.RwgpsLinkStartApiRequest>;
export type RwgpsLinkStartApiResponse = z.infer<typeof components.schemas.RwgpsLinkStartApiResponse>;
export type RwgpsCallbackApiResponse = z.infer<typeof components.schemas.RwgpsCallbackApiResponse>;
export type TelegramUpdate = z.infer<typeof components.schemas.TelegramUpdate>;
export type OkResponse = z.infer<typeof components.schemas.OkResponse>;
export type ErrorResponse = z.infer<typeof components.schemas.ErrorResponse>;
