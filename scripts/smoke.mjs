#!/usr/bin/env node

const baseUrl = (process.env.BASE_URL || 'http://localhost:3100').replace(/\/$/, '');

const searchPayload = "' OR '1'='1";
// Spec payload: the trailing -- comment also hides the $1 password placeholder,
// so node-postgres fails the bind (1 supplied vs 0 required) -> HTTP 500.
const loginCommentPayload = "' OR '1'='1' --";
// Working bypass: an OR tautology that keeps $1 bound, so auth is bypassed.
const loginBypassPayload = "' OR '1'='1' OR '1'='1";

const requests = [
  { name: 'health', path: '/health' },
  {
    name: 'tickets-vuln-search',
    path: `/api/tickets?search=${encodeURIComponent(searchPayload)}`,
  },
  {
    name: 'tickets-safe-search',
    path: `/api/tickets-safe?search=${encodeURIComponent(searchPayload)}`,
  },
  {
    name: 'login-vuln-comment',
    method: 'POST',
    path: '/api/login',
    body: { username: loginCommentPayload, password: 'x' },
  },
  {
    name: 'login-vuln-bypass',
    method: 'POST',
    path: '/api/login',
    body: { username: loginBypassPayload, password: 'x' },
  },
  { name: 'boom', path: '/boom' },
  { name: 'reports-slow', path: '/api/reports/slow' },
];

function snippet(text, max = 300) {
  const clean = String(text).replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max)}...`;
}

for (const req of requests) {
  const url = `${baseUrl}${req.path}`;
  const method = req.method || 'GET';
  try {
    const options = { method };
    if (req.body !== undefined) {
      options.headers = { 'Content-Type': 'application/json' };
      options.body = JSON.stringify(req.body);
    }
    const response = await fetch(url, options);
    const body = await response.text();
    let rows = '';
    try {
      const parsed = JSON.parse(body);
      if (Array.isArray(parsed)) rows = ` | rows=${parsed.length}`;
    } catch {
      // non-JSON body; nothing extra to report
    }
    console.log(
      `[${response.status}] ${req.name} ${method} ${req.path}${rows} | body: ${snippet(body)}`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.log(`[ERR] ${req.name} ${method} ${req.path} | error: ${snippet(message)}`);
  }
}

process.exit(0);