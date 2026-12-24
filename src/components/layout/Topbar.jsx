import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { IconMenu2 } from '@tabler/icons-react'
import ThemeToggle from '../ui/ThemeToggle'
import NotificationBell from '../ui/NotificationBell'
import { getUser } from '../../auth/authStore'

function userRoleTitle() {
  return getUser()?.role === 'supervisor' ? 'Guards' : 'Staff'
}

const PAGE_TITLES = {
  '/dashboard': 'Command Center',
  '/supervisor-dashboard': 'Supervisor Command Center',
  '/upcoming-patrols': 'Upcoming Patrols',
  '/guards': userRoleTitle(),
  '/checkpoints': 'Checkpoints',
  '/patrols': 'Patrol Logs',
  '/reports': 'Reports',
  '/incidents': 'Incidents',
  '/settings': 'Settings',
}

export default function Topbar({ onToggleSidebar, menuOpen }) {
  const location = useLocation()
  const user = getUser()
  const [now, setNow] = useState(() => new Date())
  const title = PAGE_TITLES[location.pathname] || 'PatrolScan'
  const roleLabel = user?.role === 'supervisor' ? 'Supervisor' : 'Administrator'

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  return (
    <header className="topbar shrink-0 px-3 sm:px-6 lg:px-8 flex items-center justify-between border-b border-[color:var(--border)] bg-[color:var(--panel)] relative z-40">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          className="md:hidden inline-flex h-11 w-11 shrink-0 items-center justify-center rounded text-[color:var(--text)] active:scale-95 active:bg-[color:var(--bg-muted)] transition"
          aria-label="Open navigation"
          aria-expanded={menuOpen}
        >
          <IconMenu2 size={24} aria-hidden />
        </button>
        <div className="min-w-0">
          <h1 className="text-sm font-semibold tracking-wide truncate">{title}</h1>
          <p className="hidden sm:block text-[11px] uppercase tracking-wider text-[color:var(--text-muted)]">
            {roleLabel}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <time className="hidden md:block text-xs tabular-nums text-[color:var(--text-muted)]">
          {now.toLocaleString([], {
            weekday: 'short',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })}
        </time>
        <ThemeToggle />
        <NotificationBell />
      </div>
    </header>
  )
}
