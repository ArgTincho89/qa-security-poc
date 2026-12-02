#!/usr/bin/env node

const baseUrl = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

const endpoints = [
  { name: 'health', path: '/health' },
  { name: 'search', path: "/search?q=' OR '1'='1" },
  { name: 'ping', path: '/ping?host=127.0.0.1' },
  { name: 'boom', path: '/boom' },
];

function snippet(text, max = 300) {
  const clean = String(text).replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max)}...`;
}

for (const endpoint of endpoints) {
  const url = `${baseUrl}${endpoint.path}`;
  try {
    const response = await fetch(url);
    const body = await response.text();
    console.log(`[${response.status}] ${endpoint.name} ${endpoint.path} | body: ${snippet(body)}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.log(`[ERR] ${endpoint.name} ${endpoint.path} | error: ${snippet(message)}`);
  }
}

process.exit(0);
