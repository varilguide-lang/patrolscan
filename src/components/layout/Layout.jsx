import { useEffect, useRef, useState } from 'react'
import { useLocation, useOutlet } from 'react-router-dom'
import Sidebar from './Sidebar'
import Topbar from './Topbar'
import MyProfilePanel from '../MyProfilePanel'
import ChangePasswordPanel from '../ChangePasswordPanel'
import { syncOfflineScans } from '../../offline/snyc'
import { applyTheme } from '../../utils/theme'

export default function Layout() {
  const location = useLocation()
  const outlet = useOutlet()
  // 'closed' | 'open' | 'closing' (kept mounted while it slides out)
  const [drawer, setDrawer] = useState('closed')
  const mainRef = useRef(null)
  const closeDrawer = () => setDrawer(state => (state === 'open' ? 'closing' : state))
  const [profilePanelOpen, setProfilePanelOpen] = useState(false)
  const [passwordPanelOpen, setPasswordPanelOpen] = useState(false)
  const [displayedPath, setDisplayedPath] = useState(
    `${location.pathname}${location.search}`
  )
  const [displayedOutlet, setDisplayedOutlet] = useState(outlet)
  const [routeStage, setRouteStage] = useState('route-stage-enter')

  useEffect(() => {
    applyTheme()
  }, [])

  useEffect(() => {
    const onOnline = () => {
      syncOfflineScans()
    }

    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [])

  useEffect(() => {
    const nextPath = `${location.pathname}${location.search}`
    if (nextPath === displayedPath) return

    setRouteStage('route-stage-exit')

    const swapTimer = setTimeout(() => {
      setDisplayedPath(nextPath)
      setDisplayedOutlet(outlet)
      setRouteStage('route-stage-enter')
    }, 120)

    return () => clearTimeout(swapTimer)
  }, [location.pathname, location.search, displayedPath, outlet])

  useEffect(() => {
    if (routeStage !== 'route-stage-enter') return
    const idleTimer = setTimeout(() => setRouteStage('route-stage-idle'), 180)
    return () => clearTimeout(idleTimer)
  }, [routeStage])

  useEffect(() => {
    closeDrawer()
  }, [location.pathname, location.search])

  useEffect(() => {
    mainRef.current?.scrollTo(0, 0)
  }, [displayedPath])

  useEffect(() => {
    if (drawer !== 'closing') return
    const timer = setTimeout(() => setDrawer('closed'), 220)
    return () => clearTimeout(timer)
  }, [drawer])

  useEffect(() => {
    if (drawer !== 'open') return
    const onKey = event => event.key === 'Escape' && closeDrawer()
    // Close if the window grows to desktop size, where the drawer is hidden
    const desktop = window.matchMedia('(min-width: 768px)')
    const onResize = () => desktop.matches && setDrawer('closed')
    window.addEventListener('keydown', onKey)
    desktop.addEventListener('change', onResize)
    return () => {
      window.removeEventListener('keydown', onKey)
      desktop.removeEventListener('change', onResize)
    }
  }, [drawer])

  return (
    <div className="h-dvh w-full overflow-hidden bg-[color:var(--bg)] text-[color:var(--text)]">
      <div className="flex h-full">
        <Sidebar 
          onOpenProfile={() => setProfilePanelOpen(true)}
          onOpenChangePassword={() => setPasswordPanelOpen(true)}
        />

        {drawer !== 'closed' && (
          <div
            className={`mobile-drawer md:hidden ${drawer === 'closing' ? 'is-closing' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
          >
            <button
              type="button"
              className="mobile-drawer-backdrop"
              onClick={closeDrawer}
              aria-label="Close navigation"
            />
            <Sidebar
              variant="mobile"
              onClose={closeDrawer}
              onOpenProfile={() => {
                closeDrawer()
                setProfilePanelOpen(true)
              }}
              onOpenChangePassword={() => {
                closeDrawer()
                setPasswordPanelOpen(true)
              }}
            />
          </div>
        )}

        <div className="flex flex-col flex-1 min-w-0 overflow-hidden relative">
          <Topbar menuOpen={drawer === 'open'} onToggleSidebar={() => setDrawer('open')} />

          <main ref={mainRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain relative z-0">
            <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 py-5 lg:py-6">
              <div className={`route-transition-shell ${routeStage}`}>
                {displayedOutlet}
              </div>
            </div>
          </main>
        </div>
      </div>

      {/* Profile Panels */}
      <MyProfilePanel 
        isOpen={profilePanelOpen}
        onClose={() => setProfilePanelOpen(false)}
      />
      <ChangePasswordPanel 
        isOpen={passwordPanelOpen}
        onClose={() => setPasswordPanelOpen(false)}
      />
    </div>
  )
}
