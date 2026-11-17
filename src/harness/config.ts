import path from 'path';
import os from 'os';
import { pathToFileURL } from 'url';
import { rootDir } from '../core/paths.ts';
import { loadAllowedEnvFile } from './lib/secret-guard.ts';

// Disable telemetry for eval harness trials (`node --test` runs are covered
// automatically via NODE_TEST_CONTEXT in ClearcutLogger).
process.env.DISABLE_TELEMETRY = '1';

loadAllowedEnvFile(path.join(rootDir, '.env'));

export const Agents = {
  JETSKI_CLI: 'jetski_cli',
  CLAUDE_CODE: 'claude_code',
  CODEX_CLI: 'codex_cli',
  PI: 'pi',
  ANTIGRAVITY_CLI: 'antigravity_cli'
} as const;

export type Agents = typeof Agents[keyof typeof Agents];

// ******************************************
// *** Set environment configuration      ***
// *** Set env variables in modern-web-guidance-src/.env ***
// ******************************************
export const environmentConfig: EnvironmentConfig = {
  // Jetski CLI Configuration
  jetskiCliBin: process.env.JETSKI_CLI_BIN || '/google/bin/releases/jetski-devs/tools/cli',

  // Claude Code Configuration (through GCP Vertex AI)
  claudeCodeCliBin: process.env.CLAUDE_CODE_CLI_BIN || path.join(rootDir, 'node_modules/.bin/claude'),
  gcpCredentials: process.env.GOOGLE_APPLICATION_CREDENTIALS || path.join(os.homedir(), '.config/gcloud/application_default_credentials.json'),

  // Codex Configuration
  codexCliBin: process.env.CODEX_CLI_BIN || path.join(rootDir, 'node_modules/.bin/codex'),

  // Pi Configuration
  piBin: process.env.PI_BIN || 'pi',

  antigravityCliBin: process.env.ANTIGRAVITY_CLI_BIN || 'agy',
  antigravityGcpProject: process.env.ANTIGRAVITY_GCP_PROJECT || undefined,
};

export const AGENT_TIMEOUT_MINUTES = 25;
export const AGENT_TIMEOUT_MS = AGENT_TIMEOUT_MINUTES * 60 * 1000;

export const defaultJobConfig: JobConfig = {
  name: null,
  numRuns: 1,
  tasks: [], // Empty = discover all tasks. Set explicitly to run a subset.
  skillsToEnable: ['modern-web-guidance'],
  agent: Agents.ANTIGRAVITY_CLI,
  workerCount: undefined,
};

/** @deprecated Use `defaultJobConfig`. */
export const defaultSuiteConfig: JobConfig = defaultJobConfig;

export function mergeJobConfig(overrides: Partial<JobConfig>): JobConfig {
  return { ...defaultJobConfig, ...overrides };
}

/** @deprecated Use `mergeJobConfig`. */
export const mergeSuiteConfig = mergeJobConfig;

export async function resolveJobConfig(configPath?: string): Promise<JobConfig> {
  const resolvedConfigPath = configPath
    ? path.resolve(process.cwd(), configPath)
    : path.resolve(rootDir, 'config.ts');

  let overrides: any = {};
  try {
    const fileUrl = pathToFileURL(resolvedConfigPath).href;
    const customConfig = await import(fileUrl);
    overrides = customConfig.default || customConfig;
  } catch (err: any) {
    if (err.code === 'ERR_MODULE_NOT_FOUND') {
      if (configPath) {
        console.error(`⚠️ Specified config file not found: ${resolvedConfigPath}`);
        process.exit(1);
      }
    } else {
      throw err;
    }
  }

  return mergeJobConfig(overrides);
}

/** @deprecated Use `resolveJobConfig`. */
export const resolveSuiteConfig = resolveJobConfig;

export interface EnvironmentConfig {
  jetskiCliBin: string;
  claudeCodeCliBin: string;
  codexCliBin: string;
  piBin: string;
  antigravityCliBin: string;
  antigravityGcpProject?: string;
  gcpCredentials: string;
}

export interface JobConfig {
  name: string | null;
  numRuns: number;
  tasks: string[];
  skillsToEnable: string[];
  agent: string;
  workerCount?: number;
}

/** @deprecated Use `JobConfig`. */
export type SuiteConfig = JobConfig;

export const config = {
  environment: environmentConfig,
};

export default config;
