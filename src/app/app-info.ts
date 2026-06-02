import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const packageJson = require('../../package.json') as { name: string; version: string };

export interface AppInfo {
  service: string;
  version: string;
}

export interface AppStatus extends AppInfo {
  ok: true;
  environment: string;
}

export function getAppInfo(): AppInfo {
  return {
    service: packageJson.name,
    version: packageJson.version,
  };
}

export function getAppStatus(env: NodeJS.ProcessEnv = process.env): AppStatus {
  return {
    ok: true,
    ...getAppInfo(),
    environment: env.DOMESTIQUE_ENV ?? env.APP_ENV ?? env.NODE_ENV ?? 'development',
  };
}