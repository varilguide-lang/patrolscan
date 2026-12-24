import { useEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { getToken, getUser } from '../../auth/authStore'
import api from '../../api/axios'
import UserMenu from '../UserMenu'
import {
  IconLayoutGrid,
  IconClock,
  IconAlertTriangle,
  IconList,
  IconFileChart,
  IconUsers,
  IconMapPin,
  IconAdjustmentsHorizontal,
  IconX,
} from '@tabler/icons-react'

const INCIDENTS_SEEN_AT_KEY = 'admin_incidents_seen_at_v1'

const iconProps = {
  size: 20,
  strokeWidth: 1.8,
  'aria-hidden': true,
}

export default function Sidebar({ variant = 'desktop', onClose, onOpenProfile, onOpenChangePassword }) {
  const location = useLocation()
  const [incidentCount, setIncidentCount] = useState(0)
  const user = getUser()
  const isSupervisor = user?.role === 'supervisor'
  const [avatar, setAvatar] = useState(user?.avatar || '')

  const operations = isSupervisor
    ? [
        { name: 'Command Center', path: '/supervisor-dashboard', icon: IconLayoutGrid },
        { name: 'Upcoming Patrols', path: '/upcoming-patrols', icon: IconClock },
        { name: 'Incidents', path: '/incidents', icon: IconAlertTriangle },
      ]
    : [
        { name: 'Command Center', path: '/dashboard', icon: IconLayoutGrid },
        { name: 'Upcoming Patrols', path: '/upcoming-patrols', icon: IconClock },
        { name: 'Incidents', path: '/incidents', icon: IconAlertTriangle },
      ]

  const evidence = [
    { name: 'Patrol Logs', path: '/patrols', icon: IconList },
    { name: 'Reports', path: '/reports', icon: IconFileChart },
  ]

  const setup = [
    { name: isSupervisor ? 'Guards' : 'Staff', path: '/guards', icon: IconUsers },
    { name: 'Checkpoints', path: '/checkpoints', icon: IconMapPin },
    { name: 'Settings', path: '/settings', icon: IconAdjustmentsHorizontal },
  ]

  const groups = [
    { label: 'Operations', items: operations },
    { label: 'Evidence', items: evidence },
    { label: 'Setup', items: setup },
  ]

  function getSeenAt() {
    return localStorage.getItem(INCIDENTS_SEEN_AT_KEY)
  }

  function setSeenAt(value) {
    if (!value) return
    localStorage.setItem(INCIDENTS_SEEN_AT_KEY, value)
  }

  useEffect(() => {
    let active = true

    if (location.pathname === '/reports' || location.pathname === '/incidents') {
      setIncidentCount(0)
    }

    async function loadIncidentCount(markAsSeen = false) {
      try {
        const token = getToken()
        if (!token) return
        const res = await api.get('/incidents', {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (active) {
          const items = Array.isArray(res.data) ? res.data : []
          const latestCreatedAt = items[0]?.createdAt || null

          if (markAsSeen) {
            if (latestCreatedAt) setSeenAt(latestCreatedAt)
            setIncidentCount(0)
            return
          }

          const seenAt = getSeenAt()
          if (!seenAt) {
            if (latestCreatedAt) setSeenAt(latestCreatedAt)
            setIncidentCount(0)
            return
          }

          const unseenCount = items.filter(incident => {
            if (!incident?.createdAt) return false
            return new Date(incident.createdAt) > new Date(seenAt)
          }).length
          setIncidentCount(unseenCount)
        }
      } catch {
        // silent fail in nav badge
      }
    }

    const onIncidentsChanged = () => loadIncidentCount()
    window.addEventListener('incidents:changed', onIncidentsChanged)
    loadIncidentCount(location.pathname === '/reports' || location.pathname === '/incidents')
    const intervalId = setInterval(loadIncidentCount, 30000)

    return () => {
      active = false
      window.removeEventListener('incidents:changed', onIncidentsChanged)
      clearInterval(intervalId)
    }
  }, [location.pathname])

  // Listen for profile updates
  useEffect(() => {
    function handleProfileUpdate() {
      const updatedUser = getUser()
      setAvatar(updatedUser?.avatar || '')
    }

    window.addEventListener('profile:updated', handleProfileUpdate)
    return () => window.removeEventListener('profile:updated', handleProfileUpdate)
  }, [])

  function handleNavItemClick() {
    if (typeof onClose === 'function') {
      onClose()
    }
  }

  return (
    <nav
      aria-label="Main"
      className={`
        ${variant === 'desktop' ? 'sidebar-desktop' : 'sidebar-mobile'}
        sidebar-nav
      `}
    >
      {/* Header */}
      <div className="sidebar-header">
        <div className="sidebar-logo-tile">
          <img src="/patrolscanimg.png" alt="" className="sidebar-logo-img" />
        </div>
        <div>
          <p className="sidebar-brand-name">PatrolScan</p>
          <p className="sidebar-brand-tagline">Operations</p>
        </div>
        {variant === 'mobile' && (
          <button
            type="button"
            onClick={onClose}
            className="sidebar-close"
            aria-label="Close menu"
            autoFocus
          >
            <IconX size={22} aria-hidden />
          </button>
        )}
      </div>

      {/* Nav sections */}
      <div className="sidebar-scroll">
        {groups.map(group => (
          <section key={group.label} className="sidebar-section">
            <h2 className="sidebar-section-heading">{group.label}</h2>
            <div className="sidebar-nav-list">
              {group.items.map(({ name, path, icon: Icon }) => (
                <NavLink
                  key={path}
                  to={path}
                  onClick={handleNavItemClick}
                  className={({ isActive }) =>
                    `sidebar-nav-item ${isActive ? 'is-active' : ''}`
                  }
                  aria-current={({ isActive }) => (isActive ? 'page' : undefined)}
                >
                  <Icon {...iconProps} />
                  <span>{name}</span>
                  {name === 'Incidents' && incidentCount > 0 && (
                    <span className="sidebar-badge" aria-label={`${incidentCount} open incidents`}>
                      {incidentCount > 99 ? '99+' : incidentCount}
                    </span>
                  )}
                </NavLink>
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* Footer */}
      <div className="sidebar-footer">
        <UserMenu 
          onOpenProfile={onOpenProfile}
          onOpenChangePassword={onOpenChangePassword}
        />
      </div>
    </nav>
  )
}
