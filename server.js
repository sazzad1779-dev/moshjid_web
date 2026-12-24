import 'dotenv/config'
import express from 'express'
import { createServer } from 'http'

const app = express()
app.use('/api/add-transaction-batch', express.json({ limit: '2mb' }))
app.use(express.json())

// Dynamically load all api handlers
const handlers = {
  transactions:    (await import('./api/transactions.js')).default,
  auth:            (await import('./api/auth.js')).default,
  collectors:      (await import('./api/collectors.js')).default,
  'prayer-times':  (await import('./api/prayer-times.js')).default,
  'admin-data':    (await import('./api/admin-data.js')).default,
  'add-transaction': (await import('./api/add-transaction.js')).default,
  'add-transaction-batch': (await import('./api/add-transaction-batch.js')).default,
  'dues-preview':     (await import('./api/dues-preview.js')).default,
  'member-search':  (await import('./api/member-search.js')).default,
  'options':          (await import('./api/options.js')).default,
  'backup':           (await import('./api/backup.js')).default,
}

for (const [name, handler] of Object.entries(handlers)) {
  app.all(`/api/${name}`, handler)
}

app.all('/api/mobile/v1', (await import('./api/mobile/v1.js')).default)

const PORT = 3001
createServer(app).listen(PORT, () => {
  console.log(`API server running at http://localhost:${PORT}`)
})
