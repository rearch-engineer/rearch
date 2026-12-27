import { Elysia } from 'elysia';

import settingsRoutes from './settings.js';
import llmProviderRoutes from './llmProviders.js';
import skillRoutes from './skills.js';
import jobRoutes from './jobs.js';
import usageRoutes from './usage.js';
import mcpRoutes from './mcp.js';
import suggestedPromptsRoutes from './suggestedPrompts.js';
import connectionRoutes, { resourcesRouter as adminResourcesRouter } from './connections.js';
import agentRoutes from './agents.js';

const adminRouter = new Elysia({ prefix: '/api/admin' })
  .use(settingsRoutes)
  .use(llmProviderRoutes)
  .use(skillRoutes)
  .use(jobRoutes)
  .use(usageRoutes)
  .use(mcpRoutes)
  .use(suggestedPromptsRoutes)
  .use(connectionRoutes)
  .use(adminResourcesRouter)
  .use(agentRoutes);

export default adminRouter;
