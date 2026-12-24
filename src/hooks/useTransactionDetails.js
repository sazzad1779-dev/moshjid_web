import { useCallback, useEffect, useState } from 'react'
import { fetchAdminResource } from './useAdminResource.js'
import { getRequestErrorMessage } from '../utils/requestErrors.js'

const IDS_PER_REQUEST = 50

export default function useTransactionDetails(ids, enabled = true) {
  const idsKey = [...new Set((ids || []).map(String).filter(Boolean))].sort().join(',')
  const [state, setState] = useState({ byId: {}, status: 'idle', error: null })
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    if (!enabled || !idsKey) {
      setState({ byId: {}, status: 'idle', error: null })
      return undefined
    }

    let active = true
    setState(current => ({ ...current, status: 'loading', error: null }))

    const allIds = idsKey.split(',')
    const requests = []
    for (let index = 0; index < allIds.length; index += IDS_PER_REQUEST) {
      const chunk = allIds.slice(index, index + IDS_PER_REQUEST)
      const query = new URLSearchParams({
        resource: 'transactions',
        ids: chunk.join(','),
        pageSize: String(chunk.length),
      }).toString()
      requests.push(fetchAdminResource(query))
    }

    Promise.all(requests)
      .then(results => {
        if (!active) return
        const byId = {}
        results.forEach(result => {
          (result.rows || []).forEach(row => { byId[row.id] = row })
        })
        setState({ byId, status: 'ready', error: null })
      })
      .catch(error => {
        if (active) setState(current => ({ ...current, status: 'error', error: getRequestErrorMessage(error) }))
      })

    return () => { active = false }
  }, [enabled, idsKey, refreshKey])

  const refetch = useCallback(() => setRefreshKey(key => key + 1), [])
  return { ...state, refetch }
}
