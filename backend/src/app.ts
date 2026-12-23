import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { Router, type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { parse as parseYaml } from 'yaml';
import { env, REPO_ROOT } from './config/env.js';
import { AppError, notFound } from './lib/errors.js';
import { adminRouter } from './modules/admin.js';
import { authRouter } from './modules/auth.js';
import { catalogRouter } from './modules/catalog.js';
import { fulfillmentRouter, webhookRouter } from './modules/fulfillment.js';
import { marketplaceRouter } from './modules/marketplace.js';
import { mockStripeRouter } from './modules/mockStripe.js';
import { ordersRouter } from './modules/orders.js';
import { productionRouter } from './modules/production.js';
import { publicFilesRouter, recordsRouter } from './modules/records.js';

export const CONTRACT_PATH = path.join(REPO_ROOT, 'docs/dental-platform-swagger.yaml');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, contentSecurityPolicy: false }));
  app.use(cors({ origin: env.FRONTEND_URL, exposedHeaders: ['Content-Disposition'] }));

  // The contract file is served as-is: it is the single source of truth.
  const contract = parseYaml(fs.readFileSync(CONTRACT_PATH, 'utf8')) as Record<string, unknown>;
  app.get('/api/openapi.yaml', (_req, res) => res.type('text/yaml').sendFile(CONTRACT_PATH));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(contract, { customSiteTitle: 'Teeth Lab API' }));
  app.get('/api/health', (_req, res) => res.json({ success: true, data: { status: 'ok' } }));

  const api = Router();
  api.use(webhookRouter);
  api.use(express.json({ limit: '1mb' }));
  api.use(
    authRouter,
    adminRouter,
    catalogRouter,
    ordersRouter,
    marketplaceRouter,
    productionRouter,
    fulfillmentRouter,
    recordsRouter,
  );
  app.use('/api/v1', api);
  app.use('/files', publicFilesRouter);
  if (env.stripeMock && !env.isProduction) app.use('/mock-stripe', mockStripeRouter);

  // In a production build the API also serves the single-page application.
  const webRoot = path.join(REPO_ROOT, 'frontend/dist');
  if (fs.existsSync(path.join(webRoot, 'index.html'))) {
    app.use(express.static(webRoot));
    app.get(/^\/(?!api\/|files\/|mock-stripe\/).*/, (_req, res) => res.sendFile(path.join(webRoot, 'index.html')));
  }

  app.use(() => {
    throw notFound('المسار غير موجود');
  });
  app.use(errorHandler);
  return app;
}

const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'حدث خطأ غير متوقع';
  let details: unknown;
  const pgCode = (error as { code?: string }).code ?? (error as { cause?: { code?: string } }).cause?.code;
  if (error instanceof AppError) {
    ({ status, code, message, details } = error);
  } else if (error?.type === 'entity.parse.failed') {
    status = 400;
    code = 'VALIDATION_ERROR';
    message = 'صيغة JSON غير صالحة';
  } else if (error?.type === 'entity.too.large') {
    status = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = 'حجم الطلب كبير جداً';
  } else if (pgCode === '23505') {
    status = 409;
    code = 'DUPLICATE_VALUE';
    message = 'القيمة مستخدمة مسبقاً';
  } else {
    console.error(error);
  }
  res.status(status).json({ success: false, error: { code, message, ...(details ? { details } : {}) } });
};
