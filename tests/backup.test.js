import assert from 'node:assert/strict'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import pg from 'pg'
import {
  formatBackupFilename,
  getBackupConfig,
  getGoogleDriveBackupStatus,
  loadBackupSettings,
  resolveBackupSettings,
  runBackup,
  saveBackupSettings,
  selectBackupKeysToDelete,
  validateBackupSettingsInput,
} from '../api/_backup.js'
import { createGoogleDriveClient, normalizeGoogleDriveFolderId } from '../api/_google-drive.js'

const testAdminSecret = 'test-admin-secret-0123456789abcdef0123456789'
process.env.ADMIN_SECRET = testAdminSecret

const driveEnv = {
  GOOGLE_DRIVE_FOLDER_ID: 'env-folder-1',
  GOOGLE_DRIVE_CLIENT_ID: 'client-id',
  GOOGLE_DRIVE_CLIENT_SECRET: 'client-secret',
  GOOGLE_DRIVE_REFRESH_TOKEN: 'refresh-token',
}

test('backup config resolves Google Drive settings and enforces at least two retained backups', () => {
  const config = getBackupConfig(driveEnv)
  assert.equal(config.googleDrive.folderId, 'env-folder-1')
  assert.equal(config.googleDrive.authMethod, 'oauth2')
  assert.equal(config.googleDrive.refreshToken, 'refresh-token')
  assert.equal(config.retentionCount, 7)
  assert.deepEqual(config.settings, {
    retentionCount: 7,
    googleDriveFolderId: 'env-folder-1',
  })
  assert.deepEqual(Object.keys(config).sort(), ['googleDrive', 'retentionCount', 'settings'])

  const clamped = getBackupConfig({ ...driveEnv, BACKUP_RETENTION_COUNT: '1' })
  assert.equal(clamped.retentionCount, 2)

  const overridden = getBackupConfig(driveEnv, {
    retentionCount: 3,
    googleDriveFolderId: 'https://drive.google.com/drive/folders/settings-folder?usp=sharing',
  })
  assert.equal(overridden.googleDrive.folderId, 'settings-folder')
  assert.equal(overridden.retentionCount, 3)
  assert.deepEqual(overridden.settings, {
    retentionCount: 3,
    googleDriveFolderId: 'settings-folder',
  })

  const serviceAccount = getBackupConfig({
    GOOGLE_DRIVE_FOLDER_ID: 'folder-sa',
    GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL: 'backup@example.iam.gserviceaccount.com',
    GOOGLE_DRIVE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nMIIB\\n-----END PRIVATE KEY-----\\n',
  })
  assert.equal(serviceAccount.googleDrive.authMethod, 'service_account')
  assert.equal(serviceAccount.googleDrive.serviceAccountEmail, 'backup@example.iam.gserviceaccount.com')
  assert.match(serviceAccount.googleDrive.privateKey, /\n/)
  assert.equal(serviceAccount.googleDrive.privateKey.includes('\\n'), false)

  assert.throws(() => getBackupConfig({}), /GOOGLE_DRIVE_FOLDER_ID/)
  assert.throws(() => getBackupConfig({ GOOGLE_DRIVE_FOLDER_ID: 'folder' }), /GOOGLE_DRIVE_CLIENT_ID/)
  assert.throws(() => getBackupConfig({ ...driveEnv, GOOGLE_DRIVE_FOLDER_ID: '' }), /GOOGLE_DRIVE_FOLDER_ID/)
  assert.throws(() => getBackupConfig({ ...driveEnv, BACKUP_RETENTION_COUNT: 'many' }), /BACKUP_RETENTION_COUNT/)
  assert.throws(() => getBackupConfig(driveEnv, { googleDriveFolderId: 'not a folder' }), /Invalid Google Drive folder ID/)
})

test('retention keeps the newest backups and never drops below two files', () => {
  const keys = [
    'db-backup-2026-12-22T20-00-00-000Z.sql.gz',
    'db-backup-2026-12-20T20-00-00-000Z.sql.gz',
    'notes.txt',
    'db-backup-2026-12-24T20-00-00-000Z.sql.gz',
    'db-backup-2026-12-21T20-00-00-000Z.sql.gz',
    'db-backup-2026-12-23T20-00-00-000Z.sql.gz',
    'other/db-backup-2026-12-25T20-00-00-000Z.sql.gz',
  ]

  assert.deepEqual(
    selectBackupKeysToDelete(keys, { keep: 2 }),
    [
      'db-backup-2026-12-22T20-00-00-000Z.sql.gz',
      'db-backup-2026-12-21T20-00-00-000Z.sql.gz',
      'db-backup-2026-12-20T20-00-00-000Z.sql.gz',
    ]
  )
  assert.equal(selectBackupKeysToDelete(keys, { keep: 1 }).length, 3)
  assert.deepEqual(selectBackupKeysToDelete(keys, { keep: 10 }), [])
  assert.equal(
    formatBackupFilename(new Date('2026-12-24T20:05:07.123Z')),
    'db-backup-2026-12-24T20-05-07-123Z.sql.gz'
  )
})

test('backup endpoint requires a configured CRON_SECRET and bearer token', async () => {
  const { default: handler } = await import('../api/backup.js')
  const previousSecret = process.env.CRON_SECRET
  const response = () => ({
    headers: {},
    setHeader(key, value) { this.headers[key] = value },
    status(code) { this.code = code; return this },
    json(body) { this.body = body },
  })

  try {
    delete process.env.CRON_SECRET
    let res = response()
    await handler({ method: 'GET', headers: {} }, res)
    assert.equal(res.code, 503)
    assert.equal(res.headers['Cache-Control'], 'no-store')

    process.env.CRON_SECRET = 'cron-secret-value'
    res = response()
    await handler({ method: 'DELETE', headers: {} }, res)
    assert.equal(res.code, 405)

    res = response()
    await handler({ method: 'GET', headers: {} }, res)
    assert.equal(res.code, 401)

    res = response()
    await handler({ method: 'POST', headers: { authorization: 'Bearer wrong-secret' } }, res)
    assert.equal(res.code, 401)
  } finally {
    if (previousSecret === undefined) delete process.env.CRON_SECRET
    else process.env.CRON_SECRET = previousSecret
  }
})

test('Google Drive backup status reports missing env vars without exposing secrets', () => {
  const status = getGoogleDriveBackupStatus({}, { googleDriveFolderId: 'folder-1' })
  assert.equal(status.configured, false)
  assert.equal(status.folderId, 'folder-1')
  assert.equal(status.authMethod, 'oauth2')
  assert.equal(status.credentialsConfigured, false)
  assert.deepEqual(status.missing, [
    'GOOGLE_DRIVE_CLIENT_ID',
    'GOOGLE_DRIVE_CLIENT_SECRET',
    'GOOGLE_DRIVE_REFRESH_TOKEN',
  ])

  const ready = getGoogleDriveBackupStatus(driveEnv, { googleDriveFolderId: 'folder-2' })
  assert.equal(ready.configured, true)
  assert.equal(ready.authMethod, 'oauth2')
  assert.equal(ready.folderId, 'folder-2')
  const readyJson = JSON.stringify(ready)
  assert.equal(readyJson.includes('client-secret'), false)
  assert.equal(readyJson.includes('refresh-token'), false)

  const serviceAccount = getGoogleDriveBackupStatus({
    GOOGLE_DRIVE_FOLDER_ID: 'folder-sa',
    GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL: 'backup@example.iam.gserviceaccount.com',
    GOOGLE_DRIVE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nMIIB\\n-----END PRIVATE KEY-----\\n',
  })
  assert.equal(serviceAccount.configured, true)
  assert.equal(serviceAccount.authMethod, 'service_account')
  assert.equal(JSON.stringify(serviceAccount).includes('PRIVATE KEY'), false)
})

test('backup settings validation normalizes values and rejects invalid input', () => {
  const current = resolveBackupSettings(driveEnv, {})
  const next = validateBackupSettingsInput({
    retentionCount: '4',
    googleDriveFolderId: 'https://drive.google.com/drive/folders/abc_123-XYZ?usp=drive_link',
  }, current)
  assert.deepEqual(next, {
    retentionCount: 4,
    googleDriveFolderId: 'abc_123-XYZ',
  })
  assert.deepEqual(
    validateBackupSettingsInput({ retentionCount: 6 }, current),
    { retentionCount: 6, googleDriveFolderId: 'env-folder-1' }
  )
  assert.equal(normalizeGoogleDriveFolderId('https://drive.google.com/open?id=open_folder_1'), 'open_folder_1')
  assert.throws(() => validateBackupSettingsInput({ retentionCount: 1 }, current), /Invalid backup retention count/)
  assert.throws(() => validateBackupSettingsInput({ retentionCount: 2.5 }, current), /Invalid backup retention count/)
  assert.throws(() => validateBackupSettingsInput({ googleDriveFolderId: 'not a folder' }, current), /Invalid Google Drive folder ID/)

  const noFolder = resolveBackupSettings({}, {})
  assert.throws(() => validateBackupSettingsInput({ googleDriveFolderId: '' }, noFolder), /Invalid Google Drive folder ID/)
  assert.throws(() => validateBackupSettingsInput({ retentionCount: 3 }, noFolder), /Invalid Google Drive folder ID/)
  assert.throws(() => validateBackupSettingsInput(null, current), /Invalid backup settings/)
})

test('backup settings detects a missing schema update', async () => {
  const missingColumn = new Error('column "backup_settings" does not exist')
  missingColumn.code = '42703'
  const pool = {
    async query() { throw missingColumn },
  }
  const loaded = await loadBackupSettings(pool)
  assert.deepEqual(loaded, { settings: {}, schemaReady: false })
  await assert.rejects(
    saveBackupSettings(pool, {}),
    /migrations\/004_backup_settings\.sql/
  )
})

test('Google Drive client uploads, paginates, and deletes backups by file ID', async () => {
  const calls = []
  const files = [
    { id: 'file-1', name: 'db-backup-2026-12-24T20-00-00-000Z.sql.gz', size: '123' },
  ]
  const drive = {
    files: {
      async create(request) {
        calls.push(['create', request])
        return { data: { id: 'file-new', name: request.requestBody.name, size: '99' } }
      },
      async list(request) {
        calls.push(['list', request])
        const nameMatch = request.q.match(/name = '([^']+)'/)
        if (nameMatch) {
          return {
            data: {
              files: files
                .filter(file => file.name === nameMatch[1])
                .map(file => ({ id: file.id, name: file.name })),
            },
          }
        }
        if (!request.pageToken) {
          return {
            data: {
              files: [{ ...files[0], createdTime: '2026-12-24T20:00:00Z' }],
              nextPageToken: 'page-2',
            },
          }
        }
        return { data: { files: [{ id: 'file-2', name: 'notes.txt', size: '5' }] } }
      },
      async delete(request) {
        calls.push(['delete', request])
        return { data: {} }
      },
    },
  }

  const client = await createGoogleDriveClient({ folderId: 'folder-1' }, { drive })
  const upload = await client.putObject({
    key: 'db-backup-2026-12-25T20-00-00-000Z.sql.gz',
    body: Buffer.from('gzip-data'),
    contentType: 'application/gzip',
  })
  assert.equal(upload.key, 'db-backup-2026-12-25T20-00-00-000Z.sql.gz')
  assert.equal(upload.id, 'file-new')
  assert.equal(upload.size, 99)

  const createCall = calls[0][1]
  assert.equal(createCall.requestBody.name, 'db-backup-2026-12-25T20-00-00-000Z.sql.gz')
  assert.deepEqual(createCall.requestBody.parents, ['folder-1'])
  assert.equal(createCall.requestBody.mimeType, 'application/gzip')
  assert.equal(createCall.media.mimeType, 'application/gzip')
  assert.equal(createCall.supportsAllDrives, true)
  const chunks = []
  for await (const chunk of createCall.media.body) chunks.push(Buffer.from(chunk))
  assert.equal(Buffer.concat(chunks).toString(), 'gzip-data')

  const objects = await client.listObjects()
  assert.deepEqual(objects, [
    { key: 'db-backup-2026-12-24T20-00-00-000Z.sql.gz', id: 'file-1', size: 123, createdAt: '2026-12-24T20:00:00Z' },
    { key: 'notes.txt', id: 'file-2', size: 5, createdAt: '' },
  ])
  const listCalls = calls.filter(([type]) => type === 'list').map(([, request]) => request)
  assert.equal(listCalls.length, 2)
  assert.match(listCalls[0].q, /'folder-1' in parents/)
  assert.equal(listCalls[0].pageToken, undefined)
  assert.equal(listCalls[1].pageToken, 'page-2')

  await client.deleteObject(files[0].name, { id: 'file-1' })
  const deleteCalls = calls.filter(([type]) => type === 'delete').map(([, request]) => request)
  assert.deepEqual(deleteCalls, [{ fileId: 'file-1', supportsAllDrives: true }])

  calls.length = 0
  await client.deleteObject(files[0].name)
  assert.equal(calls.filter(([type]) => type === 'list').length, 1)
  assert.equal(calls.filter(([type]) => type === 'delete')[0][1].fileId, 'file-1')

  calls.length = 0
  await client.deleteObject('missing.sql.gz')
  assert.equal(calls.filter(([type]) => type === 'list').length, 1)
  assert.equal(calls.filter(([type]) => type === 'delete').length, 0)
})

test('Google Drive client reports API errors', async () => {
  const drive = {
    files: {
      async create() {
        throw { response: { data: { error: { message: 'quota exceeded' } } } }
      },
      async list() {
        throw new Error('list failed')
      },
      async delete() {
        throw new Error('delete failed')
      },
    },
  }
  const client = await createGoogleDriveClient({ folderId: 'folder-1' }, { drive })
  await assert.rejects(
    client.putObject({ key: 'x.sql.gz', body: Buffer.from('x') }),
    /Google Drive upload failed: quota exceeded/
  )
  await assert.rejects(client.listObjects(), /Google Drive list failed: list failed/)
  await assert.rejects(
    client.deleteObject('x.sql.gz', { id: 'file-1' }),
    /Google Drive delete failed: delete failed/
  )
})

test('backup endpoint allows admin session manual runs and rejects collectors', async () => {
  const { default: handler } = await import('../api/backup.js')
  const { SignJWT } = await import('jose')
  const sign = role => new SignJWT({ role })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('8h')
    .sign(new TextEncoder().encode(testAdminSecret))
  const response = () => ({
    headers: {},
    setHeader(key, value) { this.headers[key] = value },
    status(code) { this.code = code; return this },
    json(body) { this.body = body },
  })
  const previousCron = process.env.CRON_SECRET
  const previousDatabase = process.env.DATABASE_URL

  try {
    delete process.env.CRON_SECRET
    delete process.env.DATABASE_URL
    const adminToken = await sign('admin')
    let res = response()
    await handler({ method: 'POST', headers: { cookie: `mosque_session=${adminToken}` } }, res)
    assert.equal(res.code, 500)
    assert.equal(res.body.error, 'DATABASE_URL environment variable is not set.')

    const collectorToken = await sign('collector')
    res = response()
    await handler({ method: 'POST', headers: { cookie: `mosque_session=${collectorToken}` } }, res)
    assert.equal(res.code, 403)

    res = response()
    await handler({ method: 'GET', headers: { cookie: `mosque_session=${adminToken}` } }, res)
    assert.equal(res.code, 503)
  } finally {
    if (previousCron === undefined) delete process.env.CRON_SECRET
    else process.env.CRON_SECRET = previousCron
    if (previousDatabase === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = previousDatabase
  }
})

const backupConnection = process.env.BACKUP_TEST_DATABASE_URL

test('backup uploads a gzipped SQL dump to Google Drive and prunes old files', { skip: !backupConnection }, async () => {
  const pool = new pg.Pool({ connectionString: backupConnection, max: 1 })
  try {
    const files = new Map([
      ['db-backup-2026-12-20T20-00-00-000Z.sql.gz', { id: 'old-1', body: Buffer.from('old') }],
      ['db-backup-2026-12-21T20-00-00-000Z.sql.gz', { id: 'old-2', body: Buffer.from('old') }],
      ['db-backup-2026-12-22T20-00-00-000Z.sql.gz', { id: 'old-3', body: Buffer.from('old') }],
    ])
    const deletedIds = []
    const storage = {
      async putObject({ key, body }) {
        files.set(key, { id: 'new-file', body: Buffer.from(body) })
        return { key, id: 'new-file' }
      },
      async listObjects() {
        return [...files.entries()].map(([key, value]) => ({
          key,
          id: value.id,
          size: value.body.length,
        }))
      },
      async deleteObject(key, entry) {
        deletedIds.push(entry?.id || key)
        files.delete(key)
      },
    }

    const result = await runBackup({
      pool,
      googleDrive: storage,
      now: new Date('2026-12-24T20:00:00.000Z'),
      config: {
        googleDrive: { folderId: 'folder-1' },
        retentionCount: 2,
      },
    })

    assert.equal(result.ok, true)
    assert.equal(result.folderId, 'folder-1')
    assert.equal(result.fileId, 'new-file')
    assert.equal(result.key, 'db-backup-2026-12-24T20-00-00-000Z.sql.gz')
    assert.equal(result.filename, result.key)
    assert.deepEqual(result.deletedKeys, [
      'db-backup-2026-12-21T20-00-00-000Z.sql.gz',
      'db-backup-2026-12-20T20-00-00-000Z.sql.gz',
    ])
    assert.deepEqual(deletedIds.sort(), ['old-1', 'old-2'])
    assert.deepEqual([...files.keys()].sort(), [
      'db-backup-2026-12-22T20-00-00-000Z.sql.gz',
      'db-backup-2026-12-24T20-00-00-000Z.sql.gz',
    ])
    assert.deepEqual(result.retentionCount, 2)

    const archive = files.get(result.key).body
    assert.equal(archive[0], 0x1f)
    assert.equal(archive[1], 0x8b)
    const sql = gunzipSync(archive).toString('utf8')
    assert.match(sql, /CREATE TABLE public\."/)
    assert.match(sql, /INSERT INTO public\./)
    assert.match(sql, /COMMIT;/)
    assert.ok(result.tableCount > 0)
    assert.ok(result.rowCount > 0)
  } finally {
    await pool.end()
  }
})

test('backup settings persist in the settings table', { skip: !backupConnection }, async () => {
  const pool = new pg.Pool({ connectionString: backupConnection, max: 1 })
  let original = null
  try {
    const originalResult = await pool.query('SELECT backup_settings FROM settings ORDER BY id LIMIT 1')
    original = originalResult.rows[0]?.backup_settings ?? null
    const initial = await loadBackupSettings(pool)
    assert.equal(initial.schemaReady, true)

    const saved = await saveBackupSettings(pool, {
      retentionCount: 3,
      googleDriveFolderId: 'folder-admin-1',
    }, driveEnv)
    assert.equal(saved.success, true)
    assert.deepEqual(saved.settings, {
      retentionCount: 3,
      googleDriveFolderId: 'folder-admin-1',
    })
    assert.equal(saved.schemaReady, true)
    assert.equal(saved.googleDrive.configured, true)
    assert.equal(saved.googleDrive.authMethod, 'oauth2')
    assert.equal(saved.googleDrive.folderId, 'folder-admin-1')
    assert.equal('providers' in saved, false)

    const loaded = await loadBackupSettings(pool)
    assert.deepEqual(loaded, { settings: saved.settings, schemaReady: true })
    const config = getBackupConfig(driveEnv, loaded.settings)
    assert.equal(config.googleDrive.folderId, 'folder-admin-1')
    assert.equal(config.retentionCount, 3)

    await assert.rejects(
      saveBackupSettings(pool, { retentionCount: 1 }, driveEnv),
      /Invalid backup retention count/
    )
    await assert.rejects(
      saveBackupSettings(pool, { googleDriveFolderId: '' }, driveEnv),
      /Invalid Google Drive folder ID/
    )
  } finally {
    await pool.query(
      'UPDATE settings SET backup_settings = $1 WHERE id = (SELECT id FROM settings ORDER BY id LIMIT 1)',
      [original === null ? null : JSON.stringify(original)]
    ).catch(() => {})
    await pool.end()
  }
})
