import 'dotenv/config';
import './tracing';
import './sentry';

import express, { NextFunction, Request, Response } from 'express';
import { exec } from 'child_process';
import { Client } from 'pg';
import * as Sentry from '@sentry/node';

const app = express();
const port = Number(process.env.PORT) || 3000;

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

app.get('/search', async (req: Request, res: Response) => {
  // INTENTIONALLY VULNERABLE: SQL injection (for CodeQL demo)
  const sql = "SELECT * FROM users WHERE name = '" + String(req.query.q) + "'";
  const client = new Client({ connectionString: process.env.DATABASE_URL });

  try {
    await client.connect();
    const result = await client.query(sql);
    res.json({ query: sql, rows: result.rows });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown database error';
    res.status(500).json({ error: message, query: sql });
  } finally {
    await client.end().catch(() => undefined);
  }
});

app.get('/ping', (req: Request, res: Response) => {
  // INTENTIONALLY VULNERABLE: command injection (for CodeQL demo)
  const host = String(req.query.host);
  exec('ping -n 1 ' + host, (error, stdout, stderr) => {
    if (error) {
      res.status(500).json({ error: error.message, stderr });
      return;
    }
    res.type('text/plain').send(stdout || stderr);
  });
});

app.get('/boom', (_req: Request, _res: Response) => {
  throw new Error('Demo error for Sentry');
});

// Sentry Express error handler must be registered after all controllers/routes.
Sentry.setupExpressErrorHandler(app);

// Final fallback error handler.
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[server] Unhandled error:', err);
  res.status(500).json({ error: 'Internal Server Error' });
});

app.listen(port, () => {
  console.log(`qa-security-poc listening on http://localhost:${port}`);
});
