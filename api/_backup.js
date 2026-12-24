import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import {
  buildGoogleDriveConfig,
  createGoogleDriveClient,
  describeGoogleDriveConfig,
  normalizeGoogleDriveFolderId,
} from './_google-drive.js'
import { buildSqlDump } from './_sql-dump.js'

const gzipAsync = promisify(gzip)

export const MIN_BACKUP_FILES = 2
export const DEFAULT_RETENTION_COUNT = 7
export const BACKUP_FILE_PREFIX = 'db-backup-'
export const BACKUP_FILE_SUFFIX = '.sql.gz'
export const BACKUP_SETTINGS_SCHEMA_MESSAGE = 'Apply migrations/004_backup_settings.sql in Supabase to save backup settings.'
export const BACKUP_SCHEDULE = {
  cron: '0 20 * * *',
  timeZone: 'UTC',
  description: 'Daily at 02:00 (Asia/Dhaka)',
}

const DEFAULT_MOSQUE_NAME = 'Madhya Beparipara Mohammadia Jame Masjid'
const BACKUP_FILE_PATTERN = /^db-backup-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.sql\.gz$/

function parseRetentionCount(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return DEFAULT_RETENTION_COUNT
  const text = String(raw).trim()
  if (!/^\d+$/.test(text)) throw new Error('BACKUP_RETENTION_COUNT must be an integer')
  const value = Number(text)
  if (!Number.isSafeInteger(value)) throw new Error('BACKUP_RETENTION_COUNT must be a safe integer')
  return Math.max(MIN_BACKUP_FILES, value)
}

function parseStoredRetentionCount(raw) {
  if (raw === undefined || raw === null || raw === '') return null
  const text = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : ''
  if (!/^\d+$/.test(text)) return null
  const value = Number(text)
  if (!Number.isSafeInteger(value)) return null
  return Math.max(MIN_BACKUP_FILES, value)
}

function normalizeEnvFolderId(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  try {
    return normalizeGoogleDriveFolderId(raw)
  } catch {
    return raw
  }
}

function normalizeStoredBackupSettings(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const settings = {}
  const retentionCount = parseStoredRetentionCount(raw.retentionCount)
  if (retentionCount !== null) settings.retentionCount = retentionCount
  if (typeof raw.googleDriveFolderId === 'string') {
    const folder = raw.googleDriveFolderId.trim()
    if (folder) {
      try {
        settings.googleDriveFolderId = normalizeGoogleDriveFolderId(folder)
      } catch {
        settings.googleDriveFolderId = folder
      }
    }
  }
  return settings
}

export function getDefaultBackupSettings(env = process.env) {
  return {
    retentionCount: parseRetentionCount(env.BACKUP_RETENTION_COUNT),
    googleDriveFolderId: normalizeEnvFolderId(env.GOOGLE_DRIVE_FOLDER_ID),
  }
}

export function resolveBackupSettings(env = process.env, storedSettings = {}) {
  return {
    ...getDefaultBackupSettings(env),
    ...normalizeStoredBackupSettings(storedSettings),
  }
}

export function getGoogleDriveBackupStatus(env = process.env, storedSettings = {}) {
  const settings = resolveBackupSettings(env, storedSettings)
  return describeGoogleDriveConfig(env, settings.googleDriveFolderId)
}

export function buildBackupSettingsResponse({ stored = {}, schemaReady = true, env = process.env } = {}) {
  return {
    settings: resolveBackupSettings(env, stored),
    googleDrive: getGoogleDriveBackupStatus(env, stored),
    schedule: { ...BACKUP_SCHEDULE },
    schemaReady,
  }
}

function parseAdminRetentionCount(value) {
  let number
  if (typeof value === 'number') number = value
  else if (typeof value === 'string' && /^\d+$/.test(value.trim())) number = Number(value.trim())
  else throw new Error('Invalid backup retention count')
  if (!Number.isSafeInteger(number) || number < MIN_BACKUP_FILES) {
    throw new Error('Invalid backup retention count')
  }
  return number
}

function parseGoogleDriveFolderIdInput(value) {
  if (typeof value !== 'string') throw new Error('Invalid Google Drive folder ID')
  return normalizeGoogleDriveFolderId(value)
}

export function validateBackupSettingsInput(input, current) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Invalid backup settings')
  }
  if (!current || typeof current !== 'object' || Array.isArray(current)) {
    throw new Error('Invalid backup settings')
  }
  const next = {
    retentionCount: current.retentionCount,
    googleDriveFolderId: current.googleDriveFolderId || '',
  }
  const has = key => Object.prototype.hasOwnProperty.call(input, key)
  if (has('retentionCount')) next.retentionCount = parseAdminRetentionCount(input.retentionCount)
  if (has('googleDriveFolderId')) next.googleDriveFolderId = parseGoogleDriveFolderIdInput(input.googleDriveFolderId)
  if (!next.googleDriveFolderId) throw new Error('Invalid Google Drive folder ID')
  return next
}

export function isBackupSettingsSchemaError(error) {
  return error?.code === '42703'
    || error?.code === '42P01'
    || error?.message === BACKUP_SETTINGS_SCHEMA_MESSAGE
}

export async function loadBackupSettings(pool) {
  try {
    const { rows } = await pool.query('SELECT backup_settings FROM settings ORDER BY id LIMIT 1')
    return {
      settings: normalizeStoredBackupSettings(rows[0]?.backup_settings),
      schemaReady: true,
    }
  } catch (error) {
    if (error?.code === '42703' || error?.code === '42P01') {
      return { settings: {}, schemaReady: false }
    }
    throw error
  }
}

export async function saveBackupSettings(pool, input, env = process.env) {
  if (!pool) throw new Error('A database pool is required')
  const { settings: stored, schemaReady } = await loadBackupSettings(pool)
  if (!schemaReady) {
    const error = new Error(BACKUP_SETTINGS_SCHEMA_MESSAGE)
    error.code = '42703'
    throw error
  }

  const current = resolveBackupSettings(env, stored)
  const next = validateBackupSettingsInput(input, current)

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('LOCK TABLE settings IN SHARE ROW EXCLUSIVE MODE')
    const { rowCount } = await client.query(
      `UPDATE settings
          SET backup_settings = $1, updated_at = NOW()
        WHERE id = (SELECT id FROM settings ORDER BY id LIMIT 1)`,
      [JSON.stringify(next)]
    )
    if (rowCount === 0) {
      await client.query(
        'INSERT INTO settings (backup_settings, mosque_name) VALUES ($1, $2)',
        [JSON.stringify(next), DEFAULT_MOSQUE_NAME]
      )
    }
    await client.query('COMMIT')
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {}
    throw error
  } finally {
    client.release()
  }

  return {
    success: true,
    ...buildBackupSettingsResponse({ stored: next, schemaReady: true, env }),
  }
}

export function getBackupConfig(env = process.env, storedSettings = {}) {
  const settings = resolveBackupSettings(env, storedSettings)
  return {
    retentionCount: settings.retentionCount,
    settings,
    googleDrive: buildGoogleDriveConfig(env, settings.googleDriveFolderId),
  }
}

export function formatBackupFilename(date = new Date()) {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) {
    throw new Error('A valid backup date is required')
  }
  const timestamp = date.toISOString().replace(/[:.]/g, '-')
  return `${BACKUP_FILE_PREFIX}${timestamp}${BACKUP_FILE_SUFFIX}`
}

export function selectBackupKeysToDelete(keys, { keep = DEFAULT_RETENTION_COUNT } = {}) {
  const parsedKeep = Number.isInteger(keep) && keep > 0 ? keep : MIN_BACKUP_FILES
  const minimumKeep = Math.max(MIN_BACKUP_FILES, parsedKeep)
  const backups = []
  for (const key of keys || []) {
    if (typeof key !== 'string' || !BACKUP_FILE_PATTERN.test(key)) continue
    backups.push(key)
  }
  backups.sort((a, b) => {
    if (a > b) return -1
    if (a < b) return 1
    return 0
  })
  return backups.slice(minimumKeep)
}

export async function createDatabaseDump(pool) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
    try {
      const dump = await buildSqlDump(client)
      await client.query('COMMIT')
      return dump
    } catch (error) {
      try {
        await client.query('ROLLBACK')
      } catch {}
      throw error
    }
  } finally {
    client.release()
  }
}

export async function runBackup({ pool, config, storage, googleDrive, now = new Date(), log = console } = {}) {
  if (!pool) throw new Error('A database pool is required')
  const resolvedConfig = config || getBackupConfig()
  const retentionCount = resolvedConfig.retentionCount ?? DEFAULT_RETENTION_COUNT
  const driveConfig = resolvedConfig.googleDrive
  if (!driveConfig) throw new Error('Google Drive backup configuration is required')

  const adapter = googleDrive || storage || await createGoogleDriveClient(driveConfig)
  const dump = await createDatabaseDump(pool)
  const filename = formatBackupFilename(now)
  const archive = await gzipAsync(Buffer.from(dump.sql, 'utf8'))

  const uploaded = await adapter.putObject({
    key: filename,
    body: archive,
    contentType: 'application/gzip',
  })

  const result = {
    ok: true,
    folderId: driveConfig.folderId || '',
    fileId: uploaded?.id || '',
    key: filename,
    filename,
    createdAt: now.toISOString(),
    sizeBytes: archive.length,
    uncompressedBytes: Buffer.byteLength(dump.sql),
    tableCount: dump.tableCount,
    rowCount: dump.rowCount,
    tables: dump.tables,
    retentionCount,
    deletedKeys: [],
  }

  try {
    const objects = await adapter.listObjects({})
    const entries = (objects || [])
      .map(object => (typeof object === 'string' ? { key: object } : object))
      .filter(entry => typeof entry?.key === 'string' && entry.key)
    const keys = entries.map(entry => entry.key)
    const entryByKey = new Map(entries.map(entry => [entry.key, entry]))
    const toDelete = selectBackupKeysToDelete(keys, { keep: retentionCount })
      .filter(oldKey => oldKey !== filename)

    for (const oldKey of toDelete) {
      await adapter.deleteObject(oldKey, entryByKey.get(oldKey))
      result.deletedKeys.push(oldKey)
    }
  } catch (error) {
    log?.error?.('Backup retention cleanup failed:', error?.message || error)
    result.retentionError = error?.message || String(error)
  }

  return result
}
