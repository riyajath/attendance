import type { AuthUser } from '../../shared/types';

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  DECOY_SALT_SECRET: string;
}

export interface AppVariables {
  user: AuthUser;
  sessionTokenHash: string;
  sessionExpiresAt: string;
}

export type HonoEnv = {
  Bindings: Env;
  Variables: AppVariables;
};
