// GET /api/recipes: every profession's recipes and their reagents (Umbral
// Market's /recipes), passed through and kept for a day.

import type { RequestHandler } from '@qwik.dev/router';
import { passUmbral } from '~/server/umbral';

export const onGet: RequestHandler = async event => {
  await passUmbral(event, '/recipes', 86400);
};
