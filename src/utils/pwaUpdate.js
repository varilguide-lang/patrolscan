import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'

const CHECK_EVERY_MS = 15 * 60 * 1000
let updateReady = false

// Reloading would throw away anything typed into a form
function hasTypedInput() {
  return [...document.querySelectorAll('input, textarea')].some(
    el => !['checkbox', 'radio', 'button', 'submit', 'hidden', 'time', 'date'].includes(el.type) && el.value
  )
}

export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return

  // No controller means this is the first install, which needs no reload
  let hadController = !!navigator.serviceWorker.controller

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) updateReady = true
    hadController = true
    if (updateReady && document.hidden && !hasTypedInput()) window.location.reload()
  })

  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      const check = () => navigator.onLine && registration.update().catch(() => {})
      setInterval(check, CHECK_EVERY_MS)
      window.addEventListener('online', check)
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) check()
        else if (updateReady && !hasTypedInput()) window.location.reload()
      })
    } catch (error) {
      console.error('Service worker registration failed:', error)
    }
  })
}

// Moving to another screen is a safe moment to load the new version
export function useApplyUpdateOnNavigation() {
  const { pathname } = useLocation()
  const previous = useRef(pathname)

  useEffect(() => {
    if (previous.current === pathname) return
    previous.current = pathname
    if (updateReady) window.location.reload()
  }, [pathname])
}
