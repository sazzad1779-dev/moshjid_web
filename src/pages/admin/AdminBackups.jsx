import React, { useEffect, useState } from 'react'
import {
  AlertCircle, Check, Clock3, DatabaseBackup, FolderOpen, RefreshCw, Save, ShieldCheck,
} from 'lucide-react'
import useAdminResource from '../../hooks/useAdminResource.js'
import { getRequestErrorMessage, readJsonResponse } from '../../utils/requestErrors.js'
import { PageTitle } from './AdminShared.jsx'

function formatBackupSize(bytes) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value < 0) return '—'
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(2)} MB`
}

export default function AdminBackups() {
  const { data, status, error, refetch } = useAdminResource('backup-settings')
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [saveStatus, setSaveStatus] = useState('idle')
  const [saveError, setSaveError] = useState('')
  const [runStatus, setRunStatus] = useState('idle')
  const [runError, setRunError] = useState('')
  const [runResult, setRunResult] = useState(null)

  const payload = saved || data
  const currentSettings = payload?.settings || null
  const currentForm = form || currentSettings

  useEffect(() => {
    if (data?.settings) setForm(data.settings)
  }, [data])

  const updateField = (key, value) => {
    setForm(current => ({ ...(current || currentSettings), [key]: value }))
    setSaveStatus('idle')
    setSaveError('')
    setRunStatus('idle')
    setRunError('')
    setRunResult(null)
  }

  const dirty = Boolean(currentForm && currentSettings && (
    String(currentForm.retentionCount) !== String(currentSettings.retentionCount)
    || String(currentForm.googleDriveFolderId || '') !== String(currentSettings.googleDriveFolderId || '')
  ))

  const driveStatus = payload?.googleDrive
  const driveConfigured = Boolean(driveStatus?.configured)

  async function saveSettings(event) {
    event.preventDefault()
    if (!currentForm || saveStatus === 'saving') return
    setSaveStatus('saving')
    setSaveError('')
    setRunStatus('idle')
    setRunError('')
    setRunResult(null)
    try {
      const response = await fetch('/api/admin-data?resource=backup-settings', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          retentionCount: currentForm.retentionCount,
          googleDriveFolderId: currentForm.googleDriveFolderId,
        }),
      })
      const result = await readJsonResponse(response, 'We couldn’t save backup settings. Try again. If the problem continues, contact the site administrator.')
      if (!result?.settings) throw new Error('We couldn’t save backup settings. Try again.')
      setSaved(result)
      setForm(result.settings)
      setSaveStatus('saved')
    } catch (saveFailure) {
      setSaveStatus('error')
      setSaveError(getRequestErrorMessage(saveFailure))
    }
  }

  async function runBackupNow() {
    if (runStatus === 'running' || dirty) return
    setRunStatus('running')
    setRunError('')
    setRunResult(null)
    try {
      const response = await fetch('/api/backup', {
        method: 'POST',
        credentials: 'include',
        signal: AbortSignal.timeout(65000),
      })
      const result = await readJsonResponse(response, 'We couldn’t run a backup. Check the Google Drive configuration and try again.')
      if (!result?.ok) throw new Error('We couldn’t run a backup. Check the Google Drive configuration and try again.')
      setRunResult(result)
      setRunStatus('done')
    } catch (runFailure) {
      setRunStatus('error')
      setRunError(getRequestErrorMessage(runFailure))
    }
  }

  const schemaReady = payload?.schemaReady !== false

  return (
    <>
      <PageTitle title="Backups" description="Choose how many database backups to keep and where in Google Drive they are stored." />
      {status === 'loading' && !payload && <div className="admin-data-status" role="status">Loading backup settings…</div>}
      {status === 'error' && !payload && (
        <div className="admin-data-status admin-data-status--error" role="alert">
          <span>We couldn’t load backup settings. {error}</span>
          <button type="button" className="admin-button admin-button--quiet" onClick={refetch}>Retry</button>
        </div>
      )}
      {payload && currentForm && (
        <div className="admin-settings admin-backups">
          <section className="admin-panel admin-backups-panel">
            <div className="admin-panel-heading">
              <div>
                <h2>Database backups</h2>
                <p>Configure the scheduled gzipped SQL backup in Google Drive.</p>
              </div>
              <span className="admin-section-icon"><DatabaseBackup size={19} aria-hidden="true" /></span>
            </div>
            <div className="admin-backup-schedule">
              <Clock3 size={16} aria-hidden="true" />
              <div>
                <strong>Scheduled backup: {payload.schedule?.description || 'Daily at 02:00 (Asia/Dhaka)'}</strong>
                <small>Runs via Vercel Cron ({payload.schedule?.cron || '0 20 * * *'} UTC). Edit the schedule in vercel.json.</small>
              </div>
            </div>
            {!schemaReady && (
              <div className="admin-backup-warning" role="alert">
                <AlertCircle size={16} aria-hidden="true" />
                <div>
                  <strong>Database update required</strong>
                  <p>Apply <code>migrations/004_backup_settings.sql</code> in Supabase before saving backup settings.</p>
                </div>
              </div>
            )}
            <form className="admin-form admin-backup-form" onSubmit={saveSettings}>
              <div className={`admin-backup-drive-card${driveConfigured ? ' is-ready' : ''}`}>
                <span className="admin-backup-drive-icon"><FolderOpen size={18} aria-hidden="true" /></span>
                <span className="admin-backup-drive-copy">
                  <strong>Google Drive</strong>
                  <small>Store gzipped SQL backups in a Google Drive folder shared with the backup account.</small>
                  <span className={`admin-backup-badge${driveConfigured ? ' is-ready' : ''}`}>
                    {driveConfigured
                      ? <><Check size={12} aria-hidden="true" /> Ready</>
                      : <><AlertCircle size={12} aria-hidden="true" /> Setup needed</>}
                  </span>
                  {driveConfigured && (
                    <small className="admin-backup-drive-detail">
                      {driveStatus.authMethod === 'service_account' ? 'Service account' : 'OAuth 2.0'}
                      {driveStatus.folderId ? ` · Folder ${driveStatus.folderId}` : ''}
                    </small>
                  )}
                  {!driveConfigured && driveStatus?.error && (
                    <small className="admin-backup-drive-error">{driveStatus.error}</small>
                  )}
                  {!driveConfigured && driveStatus?.missing?.length > 0 && (
                    <small className="admin-backup-drive-error">Set {driveStatus.missing.join(', ')}</small>
                  )}
                </span>
              </div>
              <div className="admin-backup-fields">
                <label>
                  Backups to keep
                  <input
                    type="number"
                    min="2"
                    step="1"
                    required
                    value={currentForm.retentionCount}
                    onChange={event => updateField('retentionCount', event.target.value)}
                  />
                </label>
                <label>
                  Google Drive folder ID or link
                  <input
                    type="text"
                    value={currentForm.googleDriveFolderId || ''}
                    maxLength={500}
                    placeholder="1AbCdEfGhIjKlMnOpQrStUvWxYz"
                    onChange={event => updateField('googleDriveFolderId', event.target.value)}
                  />
                </label>
              </div>
              <p className="admin-help-text admin-backup-help">
                At least 2 backups are always kept. Paste a folder link or ID; share the folder with the Google account used by the server.
              </p>
              <div className="admin-backup-credentials-note">
                <ShieldCheck size={16} aria-hidden="true" />
                <div>
                  <strong>Credentials stay in server environment variables</strong>
                  <p>
                    Preferred OAuth 2.0: <code>GOOGLE_DRIVE_CLIENT_ID</code>, <code>GOOGLE_DRIVE_CLIENT_SECRET</code>, <code>GOOGLE_DRIVE_REFRESH_TOKEN</code>.
                    {' '}Service account (Shared Drive): <code>GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL</code>, <code>GOOGLE_DRIVE_PRIVATE_KEY</code>.
                  </p>
                </div>
              </div>
              {saveError && <p className="admin-data-status admin-data-status--error" role="alert">{saveError}</p>}
              <div className="admin-settings-actions">
                {saveStatus === 'saved' && <span className="admin-saved-message" role="status"><Check size={16} aria-hidden="true" />Backup settings saved</span>}
                <button type="submit" className="admin-button admin-button--primary" disabled={saveStatus === 'saving' || !schemaReady}>
                  <Save size={15} aria-hidden="true" />
                  {saveStatus === 'saving' ? 'Saving…' : 'Save backup settings'}
                </button>
              </div>
            </form>
            <div className="admin-backup-run">
              <div>
                <h3><RefreshCw size={15} aria-hidden="true" /> Run a backup now</h3>
                <p>Runs a backup using the saved settings and keeps at least the two newest files.</p>
              </div>
              <div className="admin-backup-run-actions">
                <button
                  type="button"
                  className="admin-button admin-button--quiet"
                  disabled={runStatus === 'running' || dirty || !driveConfigured}
                  onClick={runBackupNow}
                >
                  <RefreshCw size={15} className={runStatus === 'running' ? 'admin-spin' : undefined} aria-hidden="true" />
                  {runStatus === 'running' ? 'Running backup…' : 'Run backup now'}
                </button>
                {dirty && <small>Save your changes before running a backup.</small>}
                {!dirty && !driveConfigured && <small>Complete the Google Drive setup before running a backup.</small>}
              </div>
              {runError && <p className="admin-data-status admin-data-status--error" role="alert">{runError}</p>}
              {runResult && (
                <div className="admin-backup-result" role="status">
                  <Check size={16} aria-hidden="true" />
                  <div>
                    <strong>Backup uploaded to Google Drive</strong>
                    <p>
                      {runResult.key || runResult.filename} · {formatBackupSize(runResult.sizeBytes)} · {runResult.tableCount} tables, {runResult.rowCount} rows
                      {runResult.deletedKeys?.length ? ` · removed ${runResult.deletedKeys.length} old backup${runResult.deletedKeys.length === 1 ? '' : 's'}` : ''}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  )
}
