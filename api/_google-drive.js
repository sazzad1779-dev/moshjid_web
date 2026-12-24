import { Readable } from 'node:stream'

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive'
const FOLDER_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/

function text(value) {
  return String(value ?? '').trim()
}

export function normalizeGoogleDriveFolderId(value) {
  const raw = text(value)
  if (!raw) return ''
  let candidate = raw
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw)
      const match = url.pathname.match(/\/folders\/([A-Za-z0-9_-]+)/)
      candidate = match?.[1] || url.searchParams.get('id') || ''
    } catch {
      candidate = ''
    }
  }
  if (!candidate || !FOLDER_ID_PATTERN.test(candidate)) {
    throw new Error('Invalid Google Drive folder ID')
  }
  return candidate
}

function inspectCredentials(env) {
  const clientId = text(env.GOOGLE_DRIVE_CLIENT_ID)
  const clientSecret = text(env.GOOGLE_DRIVE_CLIENT_SECRET)
  const refreshToken = text(env.GOOGLE_DRIVE_REFRESH_TOKEN)
  const serviceAccountEmail = text(env.GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL)
  const rawPrivateKey = text(env.GOOGLE_DRIVE_PRIVATE_KEY)
  const privateKey = rawPrivateKey ? rawPrivateKey.replace(/\\n/g, '\n') : ''

  const oauthRequested = Boolean(clientId || clientSecret || refreshToken)
  const serviceAccountRequested = Boolean(serviceAccountEmail || rawPrivateKey)
  const oauthMissing = []
  if (!clientId) oauthMissing.push('GOOGLE_DRIVE_CLIENT_ID')
  if (!clientSecret) oauthMissing.push('GOOGLE_DRIVE_CLIENT_SECRET')
  if (!refreshToken) oauthMissing.push('GOOGLE_DRIVE_REFRESH_TOKEN')
  const serviceAccountMissing = []
  if (!serviceAccountEmail) serviceAccountMissing.push('GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL')
  if (!rawPrivateKey) serviceAccountMissing.push('GOOGLE_DRIVE_PRIVATE_KEY')

  let authMethod
  let missing
  let credentialsConfigured = false
  let error = ''

  if (oauthMissing.length === 0) {
    authMethod = 'oauth2'
    missing = []
    credentialsConfigured = true
  } else if (serviceAccountMissing.length === 0) {
    authMethod = 'service_account'
    missing = []
    if (!privateKey.includes('-----BEGIN')) {
      error = 'GOOGLE_DRIVE_PRIVATE_KEY must be a PEM private key'
    } else {
      credentialsConfigured = true
    }
  } else if (serviceAccountRequested && !oauthRequested) {
    authMethod = 'service_account'
    missing = serviceAccountMissing
  } else {
    authMethod = 'oauth2'
    missing = oauthMissing
  }

  return {
    authMethod,
    credentialsConfigured,
    missing,
    error,
    values: authMethod === 'oauth2'
      ? { clientId, clientSecret, refreshToken }
      : { serviceAccountEmail, privateKey },
  }
}

function inspectConfig(env = process.env, folderIdOverride) {
  let folderId = ''
  let folderError = ''
  try {
    const override = folderIdOverride === undefined || folderIdOverride === null ? '' : text(folderIdOverride)
    folderId = normalizeGoogleDriveFolderId(override || env.GOOGLE_DRIVE_FOLDER_ID)
  } catch (error) {
    folderError = error.message
  }

  const credentials = inspectCredentials(env)
  const missing = []
  if (!folderError && !folderId) missing.push('GOOGLE_DRIVE_FOLDER_ID')
  missing.push(...credentials.missing)

  return {
    folderId,
    authMethod: credentials.authMethod,
    credentialsConfigured: credentials.credentialsConfigured,
    missing,
    error: folderError || credentials.error,
    values: credentials.values,
  }
}

export function buildGoogleDriveConfig(env = process.env, folderIdOverride) {
  const inspected = inspectConfig(env, folderIdOverride)
  if (inspected.error) throw new Error(inspected.error)
  if (inspected.missing.length) {
    throw new Error(`Google Drive backup storage is not configured: missing ${inspected.missing.join(', ')}`)
  }
  return {
    folderId: inspected.folderId,
    authMethod: inspected.authMethod,
    ...inspected.values,
  }
}

export function describeGoogleDriveConfig(env = process.env, folderIdOverride) {
  const inspected = inspectConfig(env, folderIdOverride)
  const configured = !inspected.error
    && inspected.missing.length === 0
    && inspected.credentialsConfigured
    && Boolean(inspected.folderId)
  return {
    configured,
    missing: inspected.missing,
    authMethod: inspected.authMethod,
    credentialsConfigured: inspected.credentialsConfigured,
    folderId: inspected.folderId,
    ...(inspected.error ? { error: inspected.error } : {}),
  }
}

function driveErrorMessage(error) {
  return error?.response?.data?.error?.message
    || error?.errors?.[0]?.message
    || error?.message
    || String(error)
}

function driveError(action, error) {
  return new Error(`Google Drive ${action} failed: ${driveErrorMessage(error)}`)
}

function isNotFound(error) {
  return error?.code === 404
    || error?.status === 404
    || error?.response?.status === 404
}

function escapeQuery(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

export async function createGoogleDriveClient(config = {}, deps = {}) {
  const folderId = normalizeGoogleDriveFolderId(config.folderId)
  if (!folderId) throw new Error('Google Drive folder ID is required')

  let drive = deps.drive
  if (!drive) {
    const { google } = await import('googleapis')
    if (config.authMethod === 'service_account') {
      if (!config.serviceAccountEmail || !config.privateKey) {
        throw new Error('Google Drive service account credentials are required')
      }
      const auth = new google.auth.JWT({
        email: config.serviceAccountEmail,
        key: config.privateKey,
        scopes: [DRIVE_SCOPE],
      })
      drive = google.drive({ version: 'v3', auth })
    } else if (config.authMethod === 'oauth2') {
      if (!config.clientId || !config.clientSecret || !config.refreshToken) {
        throw new Error('Google Drive OAuth credentials are required')
      }
      const auth = new google.auth.OAuth2(config.clientId, config.clientSecret)
      auth.setCredentials({ refresh_token: config.refreshToken })
      drive = google.drive({ version: 'v3', auth })
    } else {
      throw new Error('Google Drive authentication method is required')
    }
  }

  async function putObject({ key, body, contentType = 'application/gzip' } = {}) {
    const name = text(key).replace(/^\/+/, '')
    if (!name) throw new Error('Google Drive file name is required')
    const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body ?? '')
    try {
      const response = await drive.files.create({
        requestBody: {
          name,
          parents: [folderId],
          mimeType: contentType,
        },
        media: {
          mimeType: contentType,
          body: Readable.from([buffer]),
        },
        supportsAllDrives: true,
        fields: 'id,name,size,createdTime',
      })
      const data = response?.data || {}
      return {
        key: name,
        id: data.id,
        size: Number(data.size) || buffer.length,
      }
    } catch (error) {
      throw driveError('upload', error)
    }
  }

  async function listObjects({ prefix = '' } = {}) {
    const files = []
    let pageToken = ''
    do {
      let response
      try {
        response = await drive.files.list({
          q: `'${folderId}' in parents and trashed = false`,
          fields: 'nextPageToken, files(id, name, size, createdTime)',
          pageSize: 1000,
          supportsAllDrives: true,
          includeItemsFromAllDrives: true,
          ...(pageToken ? { pageToken } : {}),
        })
      } catch (error) {
        throw driveError('list', error)
      }
      const data = response?.data || {}
      for (const file of data.files || []) {
        if (!file?.id || typeof file.name !== 'string') continue
        if (prefix && !file.name.startsWith(prefix)) continue
        files.push({
          key: file.name,
          id: file.id,
          size: Number(file.size) || 0,
          createdAt: file.createdTime || '',
        })
      }
      pageToken = data.nextPageToken || ''
    } while (pageToken)
    return files
  }

  async function deleteObject(key, entry) {
    let fileId = entry?.id || entry?.fileId || ''
    if (!fileId && key && typeof key === 'object') fileId = key.id || key.fileId || ''
    const name = typeof key === 'string' ? key : key?.key || entry?.key || ''

    if (!fileId && name) {
      try {
        const response = await drive.files.list({
          q: `'${folderId}' in parents and name = '${escapeQuery(name)}' and trashed = false`,
          fields: 'files(id)',
          pageSize: 10,
          supportsAllDrives: true,
          includeItemsFromAllDrives: true,
        })
        fileId = response?.data?.files?.[0]?.id || ''
      } catch (error) {
        throw driveError('lookup', error)
      }
    }
    if (!fileId) return

    try {
      await drive.files.delete({ fileId, supportsAllDrives: true })
    } catch (error) {
      if (isNotFound(error)) return
      throw driveError('delete', error)
    }
  }

  return { putObject, listObjects, deleteObject }
}
