import bcrypt from 'bcrypt'
import crypto from 'crypto'
import {
  getAllAdmins,
  getAdminByEmail,
  getAdminById,
  createAdmin,
  updateAdmin,
  deleteAdmin,
} from '../db/models/index.js'
import { sendStaffInviteEmail } from '../utils/email.js'

const ALLOWED_ROLES = ['admin', 'supervisor']

function isSuperAdmin(admin) {
  return admin?.role === 'super-admin'
}

function sanitize(admin) {
  if (!admin) return null
  return {
    id: admin.id,
    email: admin.email,
    name: admin.name || null,
    phone: admin.phone || null,
    avatar: admin.avatar || null,
    role: admin.role,
    isActive: admin.isActive,
    inviteAccepted: admin.inviteAccepted ?? true,
  }
}

export async function listAdmins(req, res) {
  try {
    const admins = await getAllAdmins()
    res.json(admins.map(sanitize))
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}

// ─── Invite a new admin / supervisor ─────────────────────────────────────────
export async function createAdminController(req, res) {
  try {
    const { email, role = 'supervisor' } = req.body

    if (!email) {
      return res.status(400).json({ message: 'Email is required' })
    }

    const normalizedEmail = email.trim().toLowerCase()
    const normalizedRole = role.trim().toLowerCase()

    // No one can create super-admin
    if (normalizedRole === 'super-admin') {
      return res.status(403).json({ message: 'Cannot create super-admin accounts' })
    }

    // Only super-admin can invite admins
    if (normalizedRole === 'admin' && req.user?.role !== 'super-admin') {
      return res.status(403).json({ message: 'Only super-admin can invite admins' })
    }

    // Only admins and super-admins can invite supervisors
    if (normalizedRole === 'supervisor' && !['admin', 'super-admin'].includes(req.user?.role)) {
      return res.status(403).json({ message: 'Insufficient permissions' })
    }

    if (!ALLOWED_ROLES.includes(normalizedRole)) {
      return res.status(400).json({ message: 'Invalid role. Must be admin or supervisor.' })
    }

    const existing = await getAdminByEmail(normalizedEmail)
    if (existing) {
      // If they were already invited but never accepted, re-send the invite
      if (!existing.inviteAccepted) {
        // Can't resend to super-admin
        if (existing.role === 'super-admin') {
          return res.status(403).json({ message: 'Cannot resend invite to super-admin' })
        }
        
        const token = crypto.randomBytes(32).toString('hex')
        const expiry = new Date(Date.now() + 48 * 60 * 60 * 1000)
        existing.inviteToken = token
        existing.inviteTokenExpiry = expiry
        existing.role = normalizedRole
        await existing.save()

        const appUrl = process.env.APP_URL || 'http://localhost:5173'
        const inviteUrl = `${appUrl}/accept-invite?token=${token}`
        const inviterEmail = req.user?.email || 'PatrolScan Admin'
        try {
          await sendStaffInviteEmail(normalizedEmail, normalizedRole, inviteUrl, inviterEmail)
        } catch (error) {
          console.error('Invite email failed:', error.message)
          return res.status(502).json({ message: 'Invite saved, but the email could not be sent. Use Resend to try again.' })
        }

        console.log(`[PatrolScan] Invite re-sent to: ${normalizedEmail} (${normalizedRole})`)
        console.log(`[PatrolScan] Invite URL: ${inviteUrl}`)

        return res.status(200).json({
          ...sanitize(existing),
          message: 'Invite resent to existing pending account.',
        })
      }
      return res.status(409).json({ message: 'Email already in use' })
    }

    const inviteToken = crypto.randomBytes(32).toString('hex')
    const inviteTokenExpiry = new Date(Date.now() + 48 * 60 * 60 * 1000)
    const placeholderHash = bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 10)

    const admin = await createAdmin({
      email: normalizedEmail,
      password: placeholderHash,
      role: normalizedRole,
      isActive: false,
    })

    admin.inviteToken = inviteToken
    admin.inviteTokenExpiry = inviteTokenExpiry
    admin.inviteAccepted = false
    await admin.save()

    const appUrl = process.env.APP_URL || 'http://localhost:5173'
    const inviteUrl = `${appUrl}/accept-invite?token=${inviteToken}`
    const inviterEmail = req.user?.email || 'PatrolScan Admin'

    try {
      await sendStaffInviteEmail(normalizedEmail, normalizedRole, inviteUrl, inviterEmail)
    } catch (error) {
      console.error('Invite email failed:', error.message)
      return res.status(502).json({ message: 'Invite saved, but the email could not be sent. Use Resend to try again.' })
    }

    console.log(`[PatrolScan] Invite sent to: ${normalizedEmail} (${normalizedRole})`)
    console.log(`[PatrolScan] Invite URL: ${inviteUrl}`)

    res.status(201).json(sanitize(admin))
  } catch (error) {
    console.error('createAdminController error:', error.message)
    res.status(500).json({ message: error.message })
  }
}

// ─── Accept invite & set password ────────────────────────────────────────────
export async function acceptInviteController(req, res) {
  const { token, password, name } = req.body

  if (!token || !password) {
    return res.status(400).json({ message: 'Token and password are required' })
  }
  if (password.length < 8) {
    return res.status(400).json({ message: 'Password must be at least 8 characters' })
  }
  if (name && name.trim().length === 0) {
    return res.status(400).json({ message: 'Name cannot be empty' })
  }

  try {
    const { Admin } = await import('../db/models/index.js')
    const admin = await Admin.findOne({ where: { inviteToken: token } })

    if (!admin) {
      return res.status(400).json({ message: 'Invalid or expired invite link' })
    }
    if (!admin.inviteTokenExpiry || new Date() > new Date(admin.inviteTokenExpiry)) {
      return res.status(400).json({ message: 'Invite link has expired. Ask an admin to resend it.' })
    }

    admin.password = await bcrypt.hash(password, 10)
    if (name) {
      admin.name = name.trim()
    }
    admin.isActive = true
    admin.inviteAccepted = true
    admin.inviteToken = null
    admin.inviteTokenExpiry = null
    await admin.save()

    res.json({
      message: 'Password set. You can now sign in.',
      email: admin.email,
      role: admin.role,
    })
  } catch (error) {
    console.error('acceptInviteController error:', error.message)
    res.status(500).json({ message: 'Failed to accept invite' })
  }
}

export async function updateAdminController(req, res) {
  try {
    const { id } = req.params
    const { email, password, role, isActive } = req.body

    const target = await getAdminById(Number(id))
    if (!target) {
      return res.status(404).json({ message: 'Admin not found' })
    }

    // Nobody can edit super-admin
    if (isSuperAdmin(target)) {
      return res.status(403).json({ message: 'Cannot modify super-admin' })
    }

    // Nobody can edit themselves (prevents self-promotion and self-deactivation)
    if (target.id === req.user.id) {
      return res.status(403).json({ message: 'Cannot edit your own account' })
    }

    // Only super-admin can edit admins
    if (target.role === 'admin' && req.user?.role !== 'super-admin') {
      return res.status(403).json({ message: 'Only super-admin can edit admins' })
    }

    // Admins and super-admins can edit supervisors
    if (target.role === 'supervisor' && !['admin', 'super-admin'].includes(req.user?.role)) {
      return res.status(403).json({ message: 'Insufficient permissions' })
    }

    const updates = {}

    if (email) {
      const existing = await getAdminByEmail(email)
      if (existing && existing.id !== target.id) {
        return res.status(409).json({ message: 'Email already in use' })
      }
      updates.email = email.trim().toLowerCase()
    }

    if (typeof isActive === 'boolean') {
      updates.isActive = isActive
    }

    if (role) {
      const normalizedRole = role.trim().toLowerCase()
      
      // Cannot promote to super-admin
      if (normalizedRole === 'super-admin') {
        return res.status(403).json({ message: 'Cannot promote to super-admin' })
      }
      
      // Only super-admin can change role to/from admin
      if ((normalizedRole === 'admin' || target.role === 'admin') && req.user?.role !== 'super-admin') {
        return res.status(403).json({ message: 'Only super-admin can change admin roles' })
      }
      
      if (![...ALLOWED_ROLES].includes(normalizedRole)) {
        return res.status(400).json({ message: 'Invalid role' })
      }
      updates.role = normalizedRole
    }

    if (password) {
      updates.password = bcrypt.hashSync(password, 10)
    }

    const updated = await updateAdmin(Number(id), updates)
    res.json(sanitize(updated))
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}

export async function deleteAdminController(req, res) {
  try {
    const { id } = req.params
    const target = await getAdminById(Number(id))
    
    if (!target) {
      return res.status(404).json({ message: 'Admin not found' })
    }
    
    // Cannot delete super-admin
    if (isSuperAdmin(target)) {
      return res.status(403).json({ message: 'Cannot delete super-admin' })
    }
    
    // Cannot delete yourself
    if (target.id === req.user.id) {
      return res.status(403).json({ message: 'Cannot delete your own account' })
    }
    
    // Only super-admin can delete admins
    if (target.role === 'admin' && req.user?.role !== 'super-admin') {
      return res.status(403).json({ message: 'Only super-admin can delete admins' })
    }
    
    // Admins and super-admins can delete supervisors
    if (target.role === 'supervisor' && !['admin', 'super-admin'].includes(req.user?.role)) {
      return res.status(403).json({ message: 'Insufficient permissions' })
    }
    
    await deleteAdmin(Number(id))
    res.json({ message: 'Admin removed' })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}
