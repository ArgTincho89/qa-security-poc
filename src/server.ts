import 'dotenv/config';
import './tracing';
import './sentry';

import express, { NextFunction, Request, Response } from 'express';
import { exec } from 'child_process';
import path from 'path';
import * as Sentry from '@sentry/node';
import { pool, query } from './db';

const app = express();
const port = Number(process.env.PORT) || 3100;

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

// --- Auth -----------------------------------------------------------------

app.post('/api/login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { username, password } = req.body ?? {};
    // INTENTIONALLY VULNERABLE: username concatenated (SQLi auth bypass); password is parameterized.
    // Calls pool.query directly so static analysis attributes the finding to this handler.
    const sql =
      "SELECT id, username, role FROM users WHERE username = '" +
      String(username) +
      "' AND password = $1";
    const result = await pool.query(sql, [password]);
    if (result.rows.length > 0) {
      res.json({ ok: true, user: result.rows[0] });
    } else {
      res.status(401).json({ ok: false });
    }
  } catch (error) {
    next(error);
  }
});

app.post('/api/login-safe', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { username, password } = req.body ?? {};
    // SAFE: parameterized
    const result = await query(
      'SELECT id, username, role FROM users WHERE username = $1 AND password = $2',
      [username, password],
    );
    if (result.rows.length > 0) {
      res.json({ ok: true, user: result.rows[0] });
    } else {
      res.status(401).json({ ok: false });
    }
  } catch (error) {
    next(error);
  }
});

// --- Tickets --------------------------------------------------------------

app.get('/api/tickets', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { search, status } = req.query;
    let sql = 'SELECT * FROM tickets WHERE 1=1';
    const params: any[] = [];
    if (search) {
      // INTENTIONALLY VULNERABLE: search concatenated (SQLi)
      sql += " AND title ILIKE '%" + String(search) + "%'";
    }
    if (status) {
      // SAFE: parameterized
      params.push(status);
      sql += ' AND status = $' + params.length;
    }
    // Calls pool.query directly so static analysis attributes the finding to this handler.
    const result = await pool.query(sql, params);
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

app.get('/api/tickets-safe', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { search } = req.query;
    // SAFE: parameterized
    const result = await query('SELECT * FROM tickets WHERE title ILIKE $1', [
      '%' + String(search ?? '') + '%',
    ]);
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

app.post('/api/tickets', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { title, description, status, priority } = req.body ?? {};
    if (!title) {
      res.status(400).json({ error: 'title is required' });
      return;
    }
    // SAFE: parameterized INSERT
    const result = await query(
      'INSERT INTO tickets (title, description, status, priority) VALUES ($1, $2, $3, $4) RETURNING *',
      [title, description ?? null, status ?? 'open', priority ?? 'medium'],
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    next(error);
  }
});

app.get('/api/tickets/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    // SAFE: parameterized. A non-numeric id reaches PostgreSQL and the
    // resulting error is forwarded (not swallowed) so Sentry captures a 500.
    const ticketResult = await query('SELECT * FROM tickets WHERE id = $1', [id]);
    if (ticketResult.rows.length === 0) {
      res.status(404).json({ error: 'ticket not found' });
      return;
    }
    const commentsResult = await query(
      'SELECT * FROM comments WHERE ticket_id = $1 ORDER BY created_at',
      [id],
    );
    res.json({ ticket: ticketResult.rows[0], comments: commentsResult.rows });
  } catch (error) {
    next(error);
  }
});

app.post(
  '/api/tickets/:id/comments',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const { author, body } = req.body ?? {};
      // SAFE: parameterized INSERT
      const result = await query(
        'INSERT INTO comments (ticket_id, author, body) VALUES ($1, $2, $3) RETURNING *',
        [id, author, body],
      );
      res.status(201).json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  },
);

// --- Reports --------------------------------------------------------------

app.get('/api/reports/slow', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    // slow on purpose for SigNoz latency demo
    await query('SELECT pg_sleep(2)');
    const result = await query('SELECT COUNT(*)::int AS count FROM tickets');
    res.json({ count: result.rows[0].count });
  } catch (error) {
    next(error);
  }
});

// --- Demos ----------------------------------------------------------------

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
  console.log(`qa-tracker listening on http://localhost:${port}`);
});