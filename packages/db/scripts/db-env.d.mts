export interface DatabaseTarget {
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
  sslmode?: string;
  envLabel: string;
  remote: boolean;
}

export interface PsqlInvocation {
  args: string[];
  env: NodeJS.ProcessEnv;
  target: DatabaseTarget;
}

export interface PsqlSqlResult {
  status: number;
  stdout: string;
  stderr: string;
}

export interface AdvisoryLock {
  release(): Promise<void>;
}

export function evaluateDatabaseAccess(
  url: string | undefined,
  env?: NodeJS.ProcessEnv
): DatabaseTarget;
export function assertNonProductionDatabase(url: string | undefined): DatabaseTarget;
export function buildPsqlInvocation(
  url: string,
  args?: string[],
  options?: { env?: NodeJS.ProcessEnv; extraEnv?: NodeJS.ProcessEnv }
): PsqlInvocation;
export function runPsqlFile(
  url: string,
  filePath: string,
  options?: { singleTransaction?: boolean }
): number;
export function runPsqlSql(url: string, sql: string): PsqlSqlResult;
export function runPsqlSession(
  url: string,
  statements: string[],
  options?: { timeoutMs?: number; applicationName?: string }
): Promise<PsqlSqlResult>;
export function acquirePsqlAdvisoryLock(
  url: string,
  lockKey: number,
  options?: { timeoutMs?: number }
): Promise<AdvisoryLock>;
