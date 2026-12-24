import pg from 'pg'

const { Pool } = pg

let pool

function shouldUseSsl(connectionString) {
  if (process.env.DATABASE_SSL === 'true') return true
  if (process.env.DATABASE_SSL === 'false') return false
  try {
    const host = new URL(connectionString).hostname
    return !['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)
  } catch {
    return true
  }
}

export function getPool() {
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ...(shouldUseSsl(process.env.DATABASE_URL) ? { ssl: { rejectUnauthorized: false } } : {}),
      // Vercel can create a separate pool in each warm function instance.
      max: 1,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 5000,
    })
    pool.on('error', error => {
      console.error('Idle database connection error:', error.code || error.name)
    })
  }
  return pool
}
