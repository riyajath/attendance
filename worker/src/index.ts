import { Hono } from 'hono';
import { ERROR_CODES } from '../../shared/constants';
import { attendanceRoutes } from './attendance';
import { authRoutes } from './auth';
import { employeeRoutes } from './employees';
import type { Env, HonoEnv } from './env';
import { holidayRoutes } from './holidays';
import { runScheduledJobs } from './jobs';
import {
  csrfOriginMiddleware,
  jsonError,
  requireAuthMiddleware,
  securityHeadersMiddleware,
} from './middleware';
import { reportRoutes } from './reports';

export const app = new Hono<HonoEnv>();

app.use('*', securityHeadersMiddleware);
app.use('/api/*', csrfOriginMiddleware);

app.onError((_err, c) => {
  // NFR-003: Never log names, employee codes, credentials, or leave types.
  console.error(`[API_ERROR] ${c.req.method} ${c.req.path}`);
  return jsonError(c, 500, ERROR_CODES.INTERNAL_ERROR, 'Something went wrong. Please try again.');
});

app.get('/api/health', (c) => c.json({ ok: true }));

// Auth routes (public challenge/login/logout; /me requires session)
app.route('/api/auth', authRoutes);

// Explicitly refuse any USER attempt to manage status types (FR-009 dropped; DEV-only via FR-013)
app.all('/api/status-types', requireAuthMiddleware, (c) => {
  return jsonError(
    c,
    403,
    ERROR_CODES.FORBIDDEN_DEV_ONLY,
    'Status types can only be managed by the developer outside the app.',
  );
});
app.all('/api/status-types/*', requireAuthMiddleware, (c) => {
  return jsonError(
    c,
    403,
    ERROR_CODES.FORBIDDEN_DEV_ONLY,
    'Status types can only be managed by the developer outside the app.',
  );
});

// Core protected API routes
app.route('/api', attendanceRoutes);
app.route('/api/employees', employeeRoutes);
app.route('/api/holidays', holidayRoutes);
app.route('/api', reportRoutes);

app.all('/api/*', (c) => {
  return jsonError(c, 404, ERROR_CODES.NOT_FOUND, 'Endpoint not found.');
});

// Serve static SPA assets for non-API requests in production
app.get('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text('Employee Attendance API', 200);
});

const worker: ExportedHandler<Env> = {
  fetch(request, env, ctx) {
    return app.fetch(request, env, ctx);
  },
  async scheduled(controller, env, ctx) {
    const runTime = new Date(controller.scheduledTime || Date.now());
    ctx.waitUntil(runScheduledJobs(env.DB, runTime));
  },
};

export default worker;
