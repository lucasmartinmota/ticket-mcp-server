import { fileURLToPath } from 'node:url';

/** Caminho absoluto da pasta examples/, independente de onde o vitest foi chamado. */
export const EXAMPLES_DIR = fileURLToPath(new URL('../../examples/', import.meta.url));
