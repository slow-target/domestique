import packageJson from '../../package.json';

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