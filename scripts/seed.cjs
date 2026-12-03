#!/usr/bin/env node
// Seed the qatracker database from infra/db/seed.sql.
// Uses a single multi-statement query (simple protocol) so the whole
// idempotent script runs in one round trip.
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const connectionString =
  process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/qatracker';

async function main() {
  const seedPath = path.join(__dirname, '..', 'infra', 'db', 'seed.sql');
  const sql = fs.readFileSync(seedPath, 'utf8');

  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query(sql);
    console.log('Seeded qatracker');
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error('[seed] Failed:', error instanceof Error ? error.message : String(error));
  process.exit(1);
});