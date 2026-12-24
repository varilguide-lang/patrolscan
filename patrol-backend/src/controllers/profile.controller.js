import bcrypt from 'bcrypt'
import { getAdminById } from '../db/models/index.js'

function sanitizeProfile(admin) {
  return {
    id: admin.id,
    email: admin.email,
    name: admin.name || null,
    phone: admin.phone || null,
    avatar: admin.avatar || null,
    role: admin.role
  }
}

// Get current user's profile
export async function getMyProfile(req, res) {
  try {
    const admin = await getAdminById(req.user.id)
    if (!admin) {
      return res.status(404).json({ message: 'User not found' })
    }
    res.json(sanitizeProfile(admin))
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}

// Update current user's profile
export async function updateMyProfile(req, res) {
  try {
    const { name, phone, avatar } = req.body
    
    const admin = await getAdminById(req.user.id)
    if (!admin) {
      return res.status(404).json({ message: 'User not found' })
    }

    // Only allow updating these fields
    if (name !== undefined) {
      if (name.trim().length === 0) {
        return res.status(400).json({ message: 'Name cannot be empty' })
      }
      admin.name = name.trim()
    }
    
    if (phone !== undefined) {
      admin.phone = phone?.trim() || null
    }
    
    if (avatar !== undefined) {
      // Validate base64 or file path
      if (avatar && avatar.length > 5000000) { // ~5MB limit for base64
        return res.status(400).json({ message: 'Avatar too large (max 2MB)' })
      }
      admin.avatar = avatar || null
    }

    await admin.save()
    res.json(sanitizeProfile(admin))
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}

// Change current user's password
export async function changeMyPassword(req, res) {
  try {
    const { currentPassword, newPassword } = req.body
    
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Current and new password required' })
    }
    
    if (newPassword.length < 8) {
      return res.status(400).json({ message: 'New password must be at least 8 characters' })
    }
    
    const admin = await getAdminById(req.user.id)
    if (!admin) {
      return res.status(404).json({ message: 'User not found' })
    }
    
    // Verify current password
    const match = await bcrypt.compare(currentPassword, admin.password)
    if (!match) {
      return res.status(401).json({ message: 'Current password is incorrect' })
    }
    
    // Set new password
    admin.password = await bcrypt.hash(newPassword, 10)
    await admin.save()
    
    res.json({ message: 'Password changed successfully' })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}
