import { timingSafeEqual } from 'node:crypto'
import { getBackupConfig, loadBackupSettings, runBackup } from './_backup.js'
import { getPool } from './_db.js'
import { verifySession } from './_security.js'

function readBearer(req) {
  const header = req.headers?.authorization
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return null
  return header.slice('Bearer '.length)
}

function tokensMatch(provided, expected) {
  const providedBuffer = Buffer.from(provided)
  const expectedBuffer = Buffer.from(expected)
  return providedBuffer.length === expectedBuffer.length && timingSafeEqual(providedBuffer, expectedBuffer)
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')

  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST')
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  const secret = process.env.CRON_SECRET
  const bearer = readBearer(req)
  let authorized = Boolean(secret && bearer !== null && tokensMatch(bearer, secret))
  let session = null
  if (!authorized && req.method === 'POST') {
    session = await verifySession(req)
    if (session && ['admin', 'super_admin'].includes(session.role)) authorized = true
  }

  if (!authorized) {
    if (session) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }
    if (!secret) {
      res.status(503).json({ error: 'CRON_SECRET is not configured.' })
      return
    }
    res.status(401).json({ error: 'Unauthorized' })
    return
  }

  if (!process.env.DATABASE_URL) {
    res.status(500).json({ error: 'DATABASE_URL environment variable is not set.' })
    return
  }

  try {
    const pool = getPool()
    const { settings } = await loadBackupSettings(pool)
    const config = getBackupConfig(process.env, settings)
    const result = await runBackup({ pool, config })
    res.status(200).json(result)
  } catch (error) {
    console.error('Backup error:', error)
    res.status(500).json({ ok: false, error: error?.message || 'Backup failed.' })
  }
}
