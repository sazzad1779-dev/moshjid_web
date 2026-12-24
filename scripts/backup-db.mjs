import 'dotenv/config'
import { getBackupConfig, loadBackupSettings, runBackup } from '../api/_backup.js'
import { getPool } from '../api/_db.js'

const pool = getPool()

try {
  const { settings } = await loadBackupSettings(pool)
  const config = getBackupConfig(process.env, settings)
  const result = await runBackup({ pool, config })
  console.log(JSON.stringify(result, null, 2))
  if (result.retentionError) process.exitCode = 1
} catch (error) {
  console.error('Backup failed:', error?.message || error)
  process.exitCode = 1
} finally {
  await pool.end().catch(() => {})
}
