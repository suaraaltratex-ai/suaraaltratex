import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { closeDb, getDb } from './server/db.ts';
import adminRouter from './server/routes/admin.ts';
import aiRouter from './server/routes/ai.ts';
import analyticsRouter from './server/routes/analytics.ts';
import authRouter from './server/routes/auth.ts';
import orgRouter from './server/routes/org.ts';
import reportsRouter from './server/routes/reports.ts';
import { evaluateSlaAndEscalations } from './server/services/slaEngine.ts';

dotenv.config();

async function startServer() {
  // Initialize SQLite schema & baseline master records
  const db = getDb();

  const app = express();
  const PORT = Number(process.env.PORT || 3000);
  const isProduction = process.env.NODE_ENV === 'production';

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.get('/api/health', (_req, res) => {
    try {
      db.prepare('SELECT 1 AS ok').get();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        service: 'ALTRATEX VOICE',
        mode: isProduction ? 'production' : 'development',
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({ ok: false, error: 'Database sedang tidak tersedia.' });
    }
  });

  app.use('/api/auth', authRouter);
  app.use('/api/org', orgRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use('/api/ai', aiRouter);
  app.use('/api/admin', adminRouter);

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // API error handler (multer & unexpected errors)
  app.use('/api', (err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('API Error:', err.message);
    res.status(400).json({ error: err.message || 'Permintaan tidak dapat diproses.' });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const distAssetsDir = path.join(distDir, 'assets');
    if (fs.existsSync(distAssetsDir)) {
      app.use(
        '/assets',
        express.static(distAssetsDir, {
          maxAge: '7d',
          immutable: true,
        })
      );
    }
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          index: false,
          maxAge: '1h',
        })
      );
      app.get('*', (_req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  // Periodic non-blocking SLA evaluation & expired session cleanup every 60 seconds
  const slaTimer = setInterval(() => {
    try {
      evaluateSlaAndEscalations();
      db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
    } catch (err) {
      console.error('Periodic maintenance check error:', err);
    }
  }, 60_000);
  slaTimer.unref();

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `ALTRATEX VOICE server (${isProduction ? 'production' : 'development'}) running on http://0.0.0.0:${PORT}`
    );
  });

  const gracefulShutdown = () => {
    clearInterval(slaTimer);
    server.close(() => {
      closeDb();
      process.exit(0);
    });
    setTimeout(() => {
      closeDb();
      process.exit(0);
    }, 4000).unref();
  };

  process.once('SIGTERM', gracefulShutdown);
  process.once('SIGINT', gracefulShutdown);
}

startServer();
