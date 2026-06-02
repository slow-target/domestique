import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const packageJson = loadPackageJson();

function loadPackageJson(): { name: string; version: string } {
  // In source, this file is at src/app; in builds, it is at dist/src/app.
  // Try dist-friendly path first, then source path for local test/runtime.
  const candidates = ['../../../package.json', '../../package.json'];

  for (const candidate of candidates) {
    try {
      return require(candidate) as { name: string; version: string };
    } catch {
      // Try the next candidate path.
    }
  }

  throw new Error('Unable to load package.json for app info');
}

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