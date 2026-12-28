import type { TestProject } from 'vitest/node';
import {
  cleanThrowawayDb,
  prepareThrowawayDb,
  throwawayUrl,
} from './throwaway-db.js';

declare module 'vitest' {
  export interface ProvidedContext {
    e2eDatabaseUrl: string;
  }
}

/** Once per e2e run: migrate the throwaway database, and clean it at the end. */
export default async function setup(project: TestProject) {
  const url = throwawayUrl();
  await prepareThrowawayDb(url);
  project.provide('e2eDatabaseUrl', url);
  return () => cleanThrowawayDb(url);
}
