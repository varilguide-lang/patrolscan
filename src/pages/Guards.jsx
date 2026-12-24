import { useEffect, useState } from 'react'
import { toast } from 'react-hot-toast'
import api from '../api/axios'
import { getToken, getUser } from '../auth/authStore'
import PageHeader from '../components/ui/PageHeader'
import { TableSkeleton } from '../components/ui/LoadingSkeleton'

const ADMIN_ROLE_OPTIONS = [
  { value: 'supervisor', label: 'Supervisor' },
  { value: 'admin', label: 'Admin' },
]

function SupervisorGuardManager() {
  const [guards, setGuards] = useState([])
  const [loading, setLoading] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [editName, setEditName] = useState('')
  const [editPin, setEditPin] = useState('')
  
  // Create form state
  const [name, setName] = useState('')
  const [pin, setPin] = useState('')

  async function loadGuards() {
    try {
      const res = await api.get('/guards', {
        headers: { Authorization: `Bearer ${getToken()}` },
      })
      setGuards(res.data)
    } catch (err) {
      console.error('Failed to load guards', err)
    }
  }

  useEffect(() => {
    loadGuards()
    
    // Auto-refresh every 10 seconds to keep data up to date
    const interval = setInterval(() => {
      loadGuards()
    }, 10000)
    
    return () => clearInterval(interval)
  }, [])

  async function handleCreate(e) {
    e.preventDefault()
    if (!name.trim() || pin.length !== 4) return

    setLoading(true)
    try {
      await api.post(
        '/guards',
        { name: name.trim(), pin },
        { headers: { Authorization: `Bearer ${getToken()}` } }
      )
      setName('')
      setPin('')
      await loadGuards()
    } catch (err) {
      console.error('Failed to create guard', err)
    } finally {
      setLoading(false)
    }
  }

  function startEdit(guard) {
    setEditingId(guard.id)
    setEditName(guard.name)
    setEditPin('')
  }

  function cancelEdit() {
    setEditingId(null)
    setEditName('')
    setEditPin('')
  }

  async function saveEdit(guardId) {
    if (!editName.trim()) return
    
    setLoading(true)
    try {
      await api.put(
        `/guards/${guardId}`,
        { name: editName.trim(), pin: editPin || undefined },
        { headers: { Authorization: `Bearer ${getToken()}` } }
      )
      setEditingId(null)
      setEditPin('')
      await loadGuards()
    } catch (err) {
      console.error('Failed to update guard', err)
    } finally {
      setLoading(false)
    }
  }

  async function deleteGuard(guardId) {
    if (!confirm('Are you sure you want to delete this guard?')) return

    setLoading(true)
    try {
      await api.delete(
        `/guards/${guardId}`,
        { headers: { Authorization: `Bearer ${getToken()}` } }
      )
      await loadGuards()
    } catch (err) {
      console.error('Failed to delete guard', err)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader
        title="Guards"
        subtitle="Manage guard access and PINs"
      />

      <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-4 sm:gap-6">
        {/* Create Form */}
        <form
          onSubmit={handleCreate}
          className="bg-[color:var(--panel)] border border-[color:var(--border)] rounded p-4 sm:p-6 space-y-4 h-fit"
        >
          <h3 className="text-base sm:text-lg font-semibold">Register Guard</h3>

          <div className="space-y-2">
            <label className="text-sm text-[color:var(--text-muted)]">Name</label>
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-full rounded bg-[color:var(--bg-muted)] border border-[color:var(--border)] px-3 py-2
                focus:outline-none focus:border-[color:var(--accent)] text-sm sm:text-base"
              placeholder="Guard name"
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm text-[color:var(--text-muted)]">PIN</label>
            <input
              value={pin}
              onChange={e => setPin(e.target.value.replace(/\D/g, ''))}
              maxLength={4}
              inputMode="numeric"
              className="w-full rounded bg-[color:var(--bg-muted)] border border-[color:var(--border)] px-3 py-2
                focus:outline-none focus:border-[color:var(--accent)] text-lg tracking-widest"
              placeholder="1234"
            />
          </div>

          <button
            disabled={loading || pin.length !== 4 || !name.trim()}
            className="w-full py-2 rounded bg-[color:var(--accent)]
              hover:bg-[color:var(--accent-strong)] transition font-semibold disabled:opacity-60"
          >
            {loading ? 'Creating...' : 'Create Guard'}
          </button>
        </form>

        {/* Guards List */}
        <div className="bg-[color:var(--panel)] border border-[color:var(--border)] rounded p-4 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <span className="text-sm text-[color:var(--text-muted)]">
              {guards.length} guard{guards.length !== 1 ? 's' : ''}
            </span>
          </div>

          <div className="space-y-3">
            {guards.map(guard => (
              <div
                key={guard.id}
                className="rounded border border-[color:var(--border)]
                  bg-[color:var(--bg-muted)] overflow-hidden"
              >
                {editingId === guard.id ? (
                  // Edit Mode
                  <div className="p-3 sm:p-4 space-y-3">
                    <div className="space-y-1">
                      <label className="text-xs text-[color:var(--text-muted)]">Name</label>
                      <input
                        value={editName}
                        onChange={e => setEditName(e.target.value)}
                        className="w-full rounded bg-[color:var(--panel)] border border-[color:var(--border)] px-3 py-2
                          focus:outline-none focus:border-[color:var(--accent)] text-sm sm:text-base"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs text-[color:var(--text-muted)]">New PIN</label>
                      <input
                        value={editPin}
                        onChange={e => setEditPin(e.target.value.replace(/\D/g, ''))}
                        maxLength={4}
                        inputMode="numeric"
                        className="w-full rounded bg-[color:var(--panel)] border border-[color:var(--border)] px-3 py-2
                          focus:outline-none focus:border-[color:var(--accent)] text-lg tracking-widest"
                        placeholder="Optional"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => saveEdit(guard.id)}
                        disabled={!editName.trim() || loading}
                        className="flex-1 py-2 rounded bg-[color:var(--accent)] text-white hover:bg-[color:var(--accent-strong)] transition font-medium disabled:opacity-50"
                      >
                        Save
                      </button>
                      <button
                        onClick={cancelEdit}
                        className="flex-1 py-2 rounded border border-[color:var(--border)] hover:bg-[color:var(--bg-muted)] transition font-medium"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  // View Mode
                  <div className="flex items-center justify-between p-3 sm:p-4 gap-2 sm:gap-3">
                    <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                      <div className="ui-initials shrink-0">
                        {(guard.name || 'G').slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium text-sm sm:text-base truncate">{guard.name}</p>
                        <p className="text-xs text-[color:var(--text-muted)]">
                          PIN: <span className="font-mono font-semibold text-[color:var(--accent)]">{guard.pin || '****'}</span>
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => startEdit(guard)}
                        className="px-2 sm:px-3 py-1.5 sm:py-2 text-xs sm:text-sm rounded hover:bg-[color:var(--panel)] transition text-[color:var(--text-muted)] hover:text-[color:var(--accent)]"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => deleteGuard(guard.id)}
                        className="px-2 sm:px-3 py-1.5 sm:py-2 text-xs sm:text-sm rounded hover:bg-[color:var(--danger-soft)] transition text-[color:var(--text-muted)] hover:text-[color:var(--danger)]"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
            {!guards.length && (
              <div className="text-center py-8 text-[color:var(--text-muted)] text-sm">
                <p>No guards yet</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}


function AdminTeamManager() {
  const [admins, setAdmins] = useState([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('supervisor')
  const [editingId, setEditingId] = useState(null)
  const [editEmail, setEditEmail] = useState('')
  const [editRole, setEditRole] = useState('admin')
  const [editActive, setEditActive] = useState(true)
  const [processingId, setProcessingId] = useState(null)
  
  const currentUser = getUser()
  const isSuperAdmin = currentUser?.role === 'super-admin'
  const isAdmin = currentUser?.role === 'admin'

  useEffect(() => { loadAdmins() }, [])

  async function loadAdmins() {
    setLoading(true)
    try {
      const res = await api.get('/admins')
      setAdmins(Array.isArray(res.data) ? res.data : [])
    } catch {
      toast.error('Unable to load staff accounts.')
    } finally {
      setLoading(false)
    }
  }

  // Send invite — no password required
  async function handleInvite(e) {
    e.preventDefault()
    if (!email.trim()) return
    setCreating(true)
    try {
      await api.post('/admins', { email: email.trim(), role })
      setEmail('')
      setRole('supervisor')
      toast.success(`Invite sent to ${email.trim()}`)
      await loadAdmins()
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to send invite')
      await loadAdmins()
    } finally {
      setCreating(false)
    }
  }

  // Resend invite to a pending account
  async function handleResendInvite(admin) {
    setProcessingId(admin.id)
    try {
      await api.post('/admins', { email: admin.email, role: admin.role })
      toast.success(`Invite resent to ${admin.email}`)
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to resend invite')
    } finally {
      setProcessingId(null)
    }
  }

  function startEdit(admin) {
    setEditingId(admin.id)
    setEditEmail(admin.email)
    setEditRole(admin.role)
    setEditActive(admin.isActive)
  }

  function cancelEdit() {
    setEditingId(null)
    setEditEmail('')
    setEditRole('admin')
    setEditActive(true)
  }

  async function handleUpdate(adminId) {
    if (!editEmail.trim()) return
    setProcessingId(adminId)
    try {
      await api.put(`/admins/${adminId}`, {
        email: editEmail.trim(),
        role: editRole,
        isActive: editActive,
      })
      toast.success('Account updated')
      cancelEdit()
      await loadAdmins()
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to update account')
    } finally {
      setProcessingId(null)
    }
  }

  async function handleToggleActive(admin) {
    if (admin.role === 'super-admin') return
    setProcessingId(admin.id)
    try {
      await api.put(`/admins/${admin.id}`, { isActive: !admin.isActive })
      toast.success(admin.isActive ? 'Account deactivated' : 'Account reactivated')
      await loadAdmins()
    } catch {
      toast.error('Unable to update account status')
    } finally {
      setProcessingId(null)
    }
  }

  async function handleDelete(adminId) {
    if (!confirm('Remove this account permanently?')) return
    setProcessingId(adminId)
    try {
      await api.delete(`/admins/${adminId}`)
      toast.success('Account removed')
      await loadAdmins()
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to remove account')
    } finally {
      setProcessingId(null)
    }
  }

  const pendingCount = admins.filter(a => !a.inviteAccepted && a.role !== 'super-admin').length

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader
        title="Staff"
        subtitle="Invite admins and supervisors"
        actions={
          <p className="text-sm text-[color:var(--text-muted)]">
            {loading ? 'Loading…' : `${admins.length} account${admins.length !== 1 ? 's' : ''}${pendingCount ? ` · ${pendingCount} pending` : ''}`}
          </p>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-4 sm:gap-6">

        {/* Invite form */}
        <form
          onSubmit={handleInvite}
          className="bg-[color:var(--panel)] border border-[color:var(--border)] rounded p-4 sm:p-6 space-y-4 h-fit"
        >
          <h3 className="text-base sm:text-lg font-semibold">Invite Staff</h3>

          <div className="space-y-1.5">
            <label className="text-sm text-[color:var(--text-muted)]">
              Email
            </label>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              className="w-full rounded bg-[color:var(--bg-muted)] border border-[color:var(--border)] px-3 py-2
                focus:outline-none focus:border-[color:var(--accent)] text-sm sm:text-base"
              placeholder="colleague@company.com"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-sm text-[color:var(--text-muted)]">
              Role
            </label>
            <select
              value={role}
              onChange={e => setRole(e.target.value)}
              className="w-full rounded bg-[color:var(--bg-muted)] border border-[color:var(--border)] px-3 py-2
                focus:outline-none focus:border-[color:var(--accent)] text-sm sm:text-base"
            >
              {ADMIN_ROLE_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={creating || !email.trim()}
            className="w-full py-2 rounded bg-[color:var(--accent)] text-white hover:bg-[color:var(--accent-strong)] transition font-semibold disabled:opacity-50"
          >
            {creating ? 'Sending...' : 'Send Invite'}
          </button>
        </form>

        {/* Account list */}
        <div className="bg-[color:var(--panel)] border border-[color:var(--border)] rounded p-4 sm:p-6 space-y-3">
          {loading ? (
            <TableSkeleton rows={4} />
          ) : admins.length === 0 ? (
            <p className="text-center text-sm text-[color:var(--text-muted)] py-6">
              No staff accounts yet
            </p>
          ) : (
            admins.map(admin => {
              const isOwner = admin.role === 'super-admin'
              const isPending = !admin.inviteAccepted && !isOwner
              const isBusy = processingId === admin.id
              const isSelf = admin.id === currentUser?.id
              const isTargetAdmin = admin.role === 'admin'
              
              // Permission checks
              const canEdit = !isOwner && !isSelf && (
                isSuperAdmin ||
                (isAdmin && !isTargetAdmin)
              )
              
              const canRemove = !isOwner && !isSelf && (
                isSuperAdmin ||
                (isAdmin && !isTargetAdmin)
              )

              return (
                <div
                  key={admin.id}
                  className="border border-[color:var(--border)] bg-[color:var(--bg-muted)] overflow-hidden"
                >
                  {editingId === admin.id ? (
                    <div className="p-3 sm:p-4 space-y-3">
                      <div className="space-y-1.5">
                        <label className="text-xs text-[color:var(--text-muted)]">Email</label>
                        <input
                          value={editEmail}
                          onChange={e => setEditEmail(e.target.value)}
                          className="w-full rounded bg-[color:var(--panel)] border border-[color:var(--border)] px-3 py-2
                            focus:outline-none focus:border-[color:var(--accent)] text-sm sm:text-base"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs text-[color:var(--text-muted)]">Role</label>
                        <select
                          value={editRole}
                          onChange={e => setEditRole(e.target.value)}
                          className="w-full rounded bg-[color:var(--panel)] border border-[color:var(--border)] px-3 py-2
                            focus:outline-none focus:border-[color:var(--accent)] text-sm sm:text-base"
                          disabled={isOwner}
                        >
                          {ADMIN_ROLE_OPTIONS.map(opt => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer text-sm">
                        <input
                          type="checkbox"
                          checked={editActive}
                          disabled={isOwner}
                          onChange={e => setEditActive(e.target.checked)}
                          className="h-4 w-4"
                        />
                        Active
                      </label>
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleUpdate(admin.id)}
                          disabled={isBusy || !editEmail.trim()}
                          className="flex-1 py-2 rounded bg-[color:var(--accent)] text-white hover:bg-[color:var(--accent-strong)] transition font-medium disabled:opacity-50"
                        >
                          Save
                        </button>
                        <button onClick={cancelEdit} className="flex-1 py-2 rounded border border-[color:var(--border)] hover:bg-[color:var(--bg-muted)] transition font-medium">
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between p-3 sm:p-4 gap-2 sm:gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-medium text-sm truncate">{admin.email}</p>
                          {isOwner && (
                            <span className="inline-flex items-center border border-[color:var(--accent)] bg-[color:var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[color:var(--accent)]">
                              Super Admin
                            </span>
                          )}
                          {isPending && !isOwner && (
                            <span className="inline-flex items-center border border-[color:var(--border)] bg-[color:var(--warning-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[color:var(--warning)]">
                              Pending
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[color:var(--text-muted)] mt-0.5 capitalize">
                          {admin.role.replace('-', ' ')}
                          {!admin.isActive && !isPending && (
                            <span className="ml-2 text-[color:var(--danger)]">· Disabled</span>
                          )}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {!isOwner && (
                          <>
                            {isPending && canEdit && (
                              <button
                                onClick={() => handleResendInvite(admin)}
                                disabled={isBusy}
                                className="px-2 sm:px-3 py-1.5 text-xs sm:text-sm rounded border border-[color:var(--border)] hover:bg-[color:var(--bg-muted)] transition disabled:opacity-50"
                              >
                                Resend
                              </button>
                            )}
                            {!isPending && canEdit && (
                              <button
                                onClick={() => handleToggleActive(admin)}
                                disabled={isBusy}
                                className="px-2 sm:px-3 py-1.5 text-xs sm:text-sm rounded border border-[color:var(--border)] hover:bg-[color:var(--bg-muted)] transition disabled:opacity-50"
                              >
                                {admin.isActive ? 'Disable' : 'Enable'}
                              </button>
                            )}
                            {canEdit && (
                              <button
                                onClick={() => startEdit(admin)}
                                disabled={isBusy}
                                className="px-2 sm:px-3 py-1.5 text-xs sm:text-sm rounded border border-[color:var(--border)] hover:bg-[color:var(--bg-muted)] transition disabled:opacity-50"
                              >
                                Edit
                              </button>
                            )}
                            {canRemove && (
                              <button
                                onClick={() => handleDelete(admin.id)}
                                disabled={isBusy}
                                className="px-2 sm:px-3 py-1.5 text-xs sm:text-sm rounded border border-[color:var(--border)] text-[color:var(--danger)] hover:bg-[color:var(--danger-soft)] transition disabled:opacity-50"
                              >
                                Remove
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}

export default function Guards() {
  const user = getUser()
  return user?.role === 'supervisor' ? <SupervisorGuardManager /> : <AdminTeamManager />
}
