import { inject } from 'vitest';
import './global-setup.js';

// Runs after test/setup-env.ts: points the app at the throwaway database.
process.env.DATABASE_URL = inject('e2eDatabaseUrl');
