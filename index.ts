import express from 'express';
import dotenv from 'dotenv';

import { ensureSpawnHelperExecutable } from './src/utils/terminals/ensure-spawn-helper';

dotenv.config();
ensureSpawnHelperExecutable();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Early middleware setup
import { setupEarlyMiddleware } from './src/services/middleware';
setupEarlyMiddleware(app);

// Activity monitor (ADR 037): its own routes first (memory only, never recorded), then one operation
// per /api request, plus the event-loop freeze detector.
import { loadActivityHistory, startFreezeDetector } from './src/utils/activity';
import { createActivityRouter } from './src/services/activity';
import { attachActivityMiddleware } from './src/services/middleware/attach-activity-middleware';
loadActivityHistory();
startFreezeDetector();
app.use('/api/activity', createActivityRouter());
app.use(attachActivityMiddleware);

// Health check routes
import { createHealthRouter } from './src/services/health';
app.use('/', createHealthRouter());
app.use('/api/health', createHealthRouter());

// Dev hub services
import { createProjectsRouter } from './src/services/projects';
import { createLauncherRouter } from './src/services/launcher';
import {
  attachTerminalWebSocket,
  createTerminalsRouter,
  killAllSessions,
} from './src/services/terminals';
import { createSystemMetricsRouter } from './src/services/system-metrics';
import { createCodeControlCatalogRouter } from './src/services/code-control-catalog';
import { createSystemMapRouter } from './src/services/system-map';
app.use('/api/system-metrics', createSystemMetricsRouter());
app.use('/api/system-map', createSystemMapRouter());

app.use('/api/projects', createProjectsRouter());
app.use('/api/launcher', createLauncherRouter());
app.use('/api/code-control', createCodeControlCatalogRouter());
app.use('/api/terminals', createTerminalsRouter());

// Launch links: open a project at a path on its live port, starting it if needed (ADR 035)
import { createLaunchPageRouter } from './src/services/launch-page';
app.use('/launch', createLaunchPageRouter());

// Error handling middleware (must be after all routes)
import { setupErrorHandling } from './src/services/middleware';
setupErrorHandling(app);

// Start server + terminal WebSocket
import { startServer } from './src/services/server';
const server = startServer(app, {
  port: PORT,
  environment: process.env.NODE_ENV || 'development',
});
attachTerminalWebSocket(server);

process.on('SIGINT', () => {
  killAllSessions();
  process.exit(0);
});
process.on('SIGTERM', () => {
  killAllSessions();
  process.exit(0);
});

export default app;
