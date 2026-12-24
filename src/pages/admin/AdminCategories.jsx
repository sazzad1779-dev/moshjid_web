import React, { useState } from 'react'
import { Archive, Pencil, Plus, RotateCcw, Tags, X } from 'lucide-react'
import useAdminResource from '../../hooks/useAdminResource.js'
import useMetadata from '../../hooks/useMetadata.js'
import { getRequestErrorMessage, readJsonResponse } from '../../utils/requestErrors.js'
import { EmptyState, PageTitle, StatusBadge } from './AdminShared.jsx'

const EMPTY_CATEGORY = { name: '', type: 'income', isActive: true }

export default function AdminCategories() {
  const { data, status, error, refetch } = useAdminResource('categories')
  const { data: metadata } = useMetadata()
  const [editing, setEditing] = useState(null)
  const [formOpen, setFormOpen] = useState(false)
  const [categoryForm, setCategoryForm] = useState(EMPTY_CATEGORY)
  const [mutationStatus, setMutationStatus] = useState('idle')
  const [mutationError, setMutationError] = useState('')
  const [saveMessage, setSaveMessage] = useState('')
  const [changingId, setChangingId] = useState('')
  const categories = data?.rows || []
  const transactionTypes = [...new Set([
    ...categories.map(category => category.type),
    ...(metadata?.transactionTypes || []),
    'income',
    'expense',
  ])]

  const startAdding = () => {
    setEditing(null)
    setCategoryForm(EMPTY_CATEGORY)
    setMutationError('')
    setMutationStatus('idle')
    setFormOpen(true)
  }

  const startEditing = category => {
    setEditing(category)
    setCategoryForm({ name: category.name, type: category.type, isActive: category.isActive })
    setMutationError('')
    setMutationStatus('idle')
    setFormOpen(true)
  }

  const closeForm = () => {
    if (mutationStatus !== 'saving') {
      setFormOpen(false)
      setMutationError('')
    }
  }

  const saveCategory = async event => {
    event.preventDefault()
    setMutationStatus('saving')
    setMutationError('')
    setSaveMessage('')
    try {
      const response = await fetch('/api/admin-data?resource=categories', {
        method: editing ? 'PATCH' : 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editing ? { ...categoryForm, id: editing.id } : categoryForm),
        signal: AbortSignal.timeout(12000),
      })
      await readJsonResponse(response, 'We couldn’t save this category. Try again. If the problem continues, contact the site administrator.')
      setFormOpen(false)
      setMutationStatus('idle')
      setSaveMessage(editing ? 'Category details updated.' : 'Category added.')
      refetch()
    } catch (saveError) {
      setMutationError(getRequestErrorMessage(saveError))
      setMutationStatus('idle')
    }
  }

  const setActive = async category => {
    setChangingId(category.id)
    setMutationError('')
    setSaveMessage('')
    try {
      const response = await fetch('/api/admin-data?resource=categories', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...category, isActive: !category.isActive }),
        signal: AbortSignal.timeout(12000),
      })
      await readJsonResponse(response, 'We couldn’t update this category. Try again. If the problem continues, contact the site administrator.')
      setSaveMessage(category.isActive ? 'Category archived. Existing transactions are unchanged.' : 'Category restored.')
      refetch()
    } catch (changeError) {
      setMutationError(getRequestErrorMessage(changeError))
    } finally {
      setChangingId('')
    }
  }

  return (
    <>
      <PageTitle
        title="Categories"
        description="Manage the income and expense categories used for transactions."
        action={<button type="button" className="admin-button admin-button--primary" onClick={startAdding}><Plus size={16} aria-hidden="true" />Add category</button>}
      />
      {mutationError && !formOpen && <div className="admin-data-status admin-data-status--error" role="alert">{mutationError}</div>}
      {saveMessage && <div className="admin-data-status admin-data-status--success" role="status">{saveMessage}</div>}
      {status === 'loading' && <div className="admin-data-status" role="status">Loading categories…</div>}
      {status === 'error' && <div className="admin-data-status admin-data-status--error" role="alert"><span>We couldn’t load categories. {error}</span><button type="button" className="admin-button admin-button--quiet" onClick={refetch}>Retry</button></div>}
      {status === 'ready' && (
        <section className="admin-panel admin-list-panel">
          {categories.length ? (
            <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Transaction categories">
              <table className="admin-table">
                <thead><tr><th>Category</th><th>Type</th><th>Status</th><th className="admin-align-right">Actions</th></tr></thead>
                <tbody>{categories.map(category => (
                  <tr key={category.id}>
                    <td><strong>{category.name}</strong></td>
                    <td>{category.type}</td>
                    <td><StatusBadge status={category.isActive ? 'active' : 'inactive'} /></td>
                    <td>
                      <div className="admin-row-actions">
                        <button type="button" className="admin-icon-button" aria-label={`Edit ${category.name}`} onClick={() => startEditing(category)} disabled={Boolean(changingId)}><Pencil size={15} /></button>
                        {category.isActive
                          ? <button type="button" className="admin-icon-button admin-icon-button--danger" aria-label={`Archive ${category.name}`} title="Archive category" onClick={() => setActive(category)} disabled={changingId === category.id}><Archive size={15} /></button>
                          : <button type="button" className="admin-icon-button" aria-label={`Restore ${category.name}`} title="Restore category" onClick={() => setActive(category)} disabled={changingId === category.id}><RotateCcw size={15} /></button>}
                      </div>
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <EmptyState icon={Tags} title="No transaction categories" description="Add a category to make it available when recording transactions." />}
          <p className="admin-help-text">Archived categories stay attached to existing transactions and can be restored later.</p>
        </section>
      )}
      {formOpen && (
        <div className="admin-dialog-backdrop">
          <section className="admin-dialog" role="dialog" aria-modal="true" aria-labelledby="category-dialog-title">
            <div className="admin-dialog-header">
              <h2 id="category-dialog-title">{editing ? 'Edit category' : 'Add category'}</h2>
              <button type="button" className="admin-icon-button" aria-label="Close category form" onClick={closeForm} disabled={mutationStatus === 'saving'}><X size={18} /></button>
            </div>
            <form onSubmit={saveCategory}>
              <div className="admin-form">
                <label>Category name<input required maxLength={100} autoFocus value={categoryForm.name} onChange={event => setCategoryForm(current => ({ ...current, name: event.target.value }))} /></label>
                <label>Type<select required value={categoryForm.type} onChange={event => setCategoryForm(current => ({ ...current, type: event.target.value }))}>{transactionTypes.map(type => <option key={type} value={type}>{type}</option>)}</select></label>
              </div>
              {mutationError && <div className="admin-data-status admin-data-status--error" role="alert">{mutationError}</div>}
              <div className="admin-dialog-actions">
                <button type="button" className="admin-button admin-button--quiet" onClick={closeForm} disabled={mutationStatus === 'saving'}>Cancel</button>
                <button type="submit" className="admin-button admin-button--primary" disabled={mutationStatus === 'saving'}>{mutationStatus === 'saving' ? 'Saving…' : editing ? 'Save changes' : 'Add category'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </>
  )
}
