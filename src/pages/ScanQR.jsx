import { useEffect, useRef, useState, useCallback } from 'react'
import { Html5Qrcode } from 'html5-qrcode'
import { toast } from 'react-hot-toast'
import { useNavigate } from 'react-router-dom'
import api from '../api/axios'
import { saveOfflineScan } from '../offline/db'
import { getToken, getUser, logout } from '../auth/authStore'
import { applyTheme } from '../utils/theme'
import ThemeToggle from '../components/ui/ThemeToggle'
import { IconAlertTriangle, IconHistory, IconLogout, IconScan } from '@tabler/icons-react'
import StatusBadge from '../components/ui/StatusBadge'

const CHECKPOINT_COOLDOWN_MS = 120000 // 2 minutes per checkpoint
const FAIL_COOLDOWN_MS = 10000 // 10 seconds for failed scans
const MAX_PROCESSING_TIME = 10000 // 10 seconds max processing time
const MAX_INCIDENT_IMAGES = 10
const MAX_INCIDENT_IMAGE_DATA_URL_LENGTH = 900_000
const MAX_INCIDENT_TOTAL_DATA_URL_LENGTH = 4_500_000

function getDeletionRangeStart(range) {
  const now = new Date()
  const start = new Date(now)

  switch (range) {
    case '7d':
      start.setDate(now.getDate() - 7)
      return start
    case '1m':
      start.setMonth(now.getMonth() - 1)
      return start
    case '6m':
      start.setMonth(now.getMonth() - 6)
      return start
    case '1y':
      start.setFullYear(now.getFullYear() - 1)
      return start
    default:
      start.setDate(now.getDate() - 7)
      return start
  }
}

const TABS = [
  { id: 'scan', label: 'Scan', Icon: IconScan },
  { id: 'history', label: 'History', Icon: IconHistory },
  { id: 'report', label: 'Report', Icon: IconAlertTriangle },
]

export default function ScanQR() {
  const navigate = useNavigate()
  const qrRef = useRef(null)
  const scannerRef = useRef(null)
  const [lastScans, setLastScans] = useState([])
  const [tab, setTab] = useState('scan')
  const tabRef = useRef(tab)
  tabRef.current = tab
  const startingRef = useRef(false)
  const checkpointsRef = useRef([])
  const [userLocation, setUserLocation] = useState(null)
  const [isOnline, setIsOnline] = useState(navigator.onLine)
  const [cameraError, setCameraError] = useState(false)
  const [scanState, setScanState] = useState('idle') // 'idle', 'detected', 'processing', 'success', 'failed'
  const [currentCheckpoint, setCurrentCheckpoint] = useState(null)
  const [cooldownTime, setCooldownTime] = useState(0)
  const [showTick, setShowTick] = useState(false)
  const [showCross, setShowCross] = useState(false)
  const [scanSelectionMode, setScanSelectionMode] = useState(false)
  const [selectedScanKeys, setSelectedScanKeys] = useState([])
  const [deleteRange, setDeleteRange] = useState('7d')
  const [deletingScans, setDeletingScans] = useState(false)
  const [alertTriggered, setAlertTriggered] = useState(false)
  const alertAudioRef = useRef(null)

  // Incident reporting state
  const [incidentCheckpointId, setIncidentCheckpointId] = useState('')
  const [incidentComment, setIncidentComment] = useState('')
  const [incidentImages, setIncidentImages] = useState([])
  const [incidentSubmitting, setIncidentSubmitting] = useState(false)
  const [availableCheckpoints, setAvailableCheckpoints] = useState([])
  const [loadingCheckpoints, setLoadingCheckpoints] = useState(false)

  // Theme state

  const user = getUser()
  const cooldownTimerRef = useRef(null)
  const processingTimeoutRef = useRef(null)
  const safetyTimeoutRef = useRef(null)
  const longPressTimerRef = useRef(null)
  const lastScannedQrRef = useRef('') // Track last scanned QR to prevent duplicates
  const scanCompletedRef = useRef(false) // Prevent duplicate completeScan calls
  const wasOnlineRef = useRef(true) // Track previous online status to prevent duplicate toasts
  const [activeCooldownCheckpoint, setActiveCooldownCheckpoint] = useState(null) // Track which checkpoint is in cooldown
  const incidentCameraInputRef = useRef(null)
  const incidentLibraryInputRef = useRef(null)

  const handleUnauthorizedSession = useCallback(() => {
    toast.error('Session expired. Please sign in again.')
    logout()
    navigate('/guard-login', { replace: true })
  }, [navigate])

  checkpointsRef.current = availableCheckpoints

  // Printed codes carry only the checkpoint ID, so look its name up
  const findCheckpointName = id =>
    checkpointsRef.current.find(cp => String(cp.id) === String(id))?.name

  // Theme toggle effect
  useEffect(() => {
    applyTheme()
  }, [])

  // Network status
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true)
    }
    const handleOffline = () => {
      setIsOnline(false)
      toast.warning('Offline mode')
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current)
      if (processingTimeoutRef.current) clearTimeout(processingTimeoutRef.current)
      if (safetyTimeoutRef.current) clearTimeout(safetyTimeoutRef.current)
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current)
      stopScanner()
    }
  }, [])

  // Load recent scans and location on mount
  useEffect(() => {
    getLocation()
    
    // Restore cooldown state from localStorage
    const activeCheckpointId = localStorage.getItem('activeCooldownCheckpoint')
    const scanResult = localStorage.getItem('scanResult') // 'success' or 'failed'
    const scanTimestamp = localStorage.getItem('scanTimestamp') // When scan was recorded
    
    if (activeCheckpointId && scanTimestamp) {
      const lastScanTime = parseInt(scanTimestamp)
      const elapsed = Date.now() - lastScanTime
      const remaining = CHECKPOINT_COOLDOWN_MS - elapsed
      
      if (remaining > 0) {
        // Still in cooldown - show cooldown UI only, don't refetch scans
        setScanState('cooldown') // Block scanner during cooldown
        setCooldownTime(Math.ceil(remaining / 1000))
        setActiveCooldownCheckpoint(activeCheckpointId)
        
        // Start inline cooldown timer
        const endTime = Date.now() + remaining
        cooldownTimerRef.current = setInterval(() => {
          const secsRemaining = Math.ceil((endTime - Date.now()) / 1000)
          setCooldownTime(secsRemaining)
          if (secsRemaining <= 0) {
            clearInterval(cooldownTimerRef.current)
            setScanState('idle') // Scanner will restart only when manually restarted
            setCooldownTime(0)
            setActiveCooldownCheckpoint(null)
            localStorage.removeItem('activeCooldownCheckpoint')
            localStorage.removeItem('scanResult')
            localStorage.removeItem('scanTimestamp')
            lastScannedQrRef.current = ''
          }
        }, 1000)
        
        // Load scans in background but don't block
        loadRecentScans()
      } else {
        // Cooldown expired while away - clear all
        localStorage.removeItem('activeCooldownCheckpoint')
        localStorage.removeItem('scanResult')
        localStorage.removeItem('scanTimestamp')
        loadRecentScans()
      }
    } else {
      // No active cooldown - load scans normally
      loadRecentScans()
    }
  }, [])

  // Load checkpoints for incident reporting
  useEffect(() => {
    let active = true

    async function loadCheckpoints() {
      try {
        setLoadingCheckpoints(true)
        const token = getToken()
        const res = await api.get('/checkpoints', {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (active) setAvailableCheckpoints(res.data || [])
      } catch (err) {
        console.error('Failed to load checkpoints for incidents', err)
        if (err?.response?.status === 401) {
          handleUnauthorizedSession()
          return
        }
      } finally {
        if (active) setLoadingCheckpoints(false)
      }
    }

    loadCheckpoints()
    return () => {
      active = false
    }
  }, [handleUnauthorizedSession])

  async function getLocation() {
    if ('geolocation' in navigator) {
      try {
        const position = await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 5000,
            maximumAge: 0
          })
        })
        setUserLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy
        })
      } catch (err) {
        console.log('Location not available:', err)
      }
    }
  }

  function getStorageKey() {
    const currentUser = getUser()
    const guardName = currentUser?.name || 'default'
    return `recentScans_${guardName}`
  }

  function getHiddenScansStorageKey() {
    const currentUser = getUser()
    const guardName = currentUser?.name || 'default'
    return `hiddenRecentScans_${guardName}`
  }

  function getScanTimeMs(scan) {
    const value = scan?.timestamp || scan?.scannedAt
    const time = new Date(value).getTime()
    return Number.isNaN(time) ? 0 : time
  }

  function buildScanKey(scan, source) {
    if (source === 'api' && scan?.id) return `api:${scan.id}`
    const fallback = scan?.localId || scan?.timestamp || scan?.scannedAt || Math.random().toString(36).slice(2)
    return `local:${fallback}`
  }

  function normalizeRecentScan(scan, source) {
    const timestamp = scan?.timestamp || scan?.scannedAt || new Date().toISOString()
    const success = typeof scan?.success === 'boolean' ? scan.success : scan?.result !== 'failed'
    return {
      ...scan,
      source,
      scanKey: buildScanKey(scan, source),
      checkpointName: scan?.checkpointName || scan?.name || 'Unknown Checkpoint',
      name: scan?.name || scan?.checkpointName || 'Unknown Checkpoint',
      success,
      timestamp,
    }
  }

  function readHiddenScans() {
    try {
      const raw = localStorage.getItem(getHiddenScansStorageKey())
      if (!raw) return []
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  function writeHiddenScans(values) {
    localStorage.setItem(getHiddenScansStorageKey(), JSON.stringify(values))
  }

  async function loadRecentScans() {
    const localStorageKey = getStorageKey()
    
    // First try to load from localStorage for persistence when logged out
    const storedScans = localStorage.getItem(localStorageKey)
    let localScans = []
    if (storedScans) {
      try {
        localScans = JSON.parse(storedScans)
      } catch (e) {
        console.error('Failed to parse stored scans', e)
      }
    }
    
    const hiddenScanKeys = new Set(readHiddenScans())

    try {
      const token = getToken()
      const res = await api.get('/scans/my-scans', {
        headers: { Authorization: `Bearer ${token}` },
      })
      const apiScans = (res.data || []).map(scan => normalizeRecentScan(scan, 'api'))
      const normalizedLocalScans = localScans.map(scan => normalizeRecentScan(scan, 'local'))

      // Prefer API scan for the same timestamp, then add local-only scans.
      const mergedByTimestamp = new Map()
      apiScans.forEach(scan => {
        mergedByTimestamp.set(scan.timestamp, scan)
      })
      normalizedLocalScans.forEach(scan => {
        if (!mergedByTimestamp.has(scan.timestamp)) {
          mergedByTimestamp.set(scan.timestamp, scan)
        }
      })

      const merged = Array.from(mergedByTimestamp.values())
        .filter(scan => !hiddenScanKeys.has(scan.scanKey))
        .sort((a, b) => getScanTimeMs(b) - getScanTimeMs(a))

      setLastScans(merged.slice(0, 50))
    } catch (err) {
      console.error('Failed to load scans', err)
      // Fall back to localStorage only
      const normalizedLocalScans = localScans
        .map(scan => normalizeRecentScan(scan, 'local'))
        .filter(scan => !hiddenScanKeys.has(scan.scanKey))
        .sort((a, b) => getScanTimeMs(b) - getScanTimeMs(a))
      setLastScans(normalizedLocalScans.slice(0, 50))
    }
  }

  async function handleLogout() {
    await stopScanner()
    logout()
    navigate('/guard-login', { replace: true })
  }

  // Handle emergency alert - sends critical notification to supervisors
  async function handleEmergencyAlert() {
    try {
      // Get guard info
      const user = getUser()
      
      // Send alert to backend
      await api.post('/scans/alert', {
        guardId: user?.id,
        guardName: user?.name,
        type: 'emergency_alert',
        severity: 'critical',
        message: 'EMERGENCY: Guard under attack! Immediate assistance required.',
        timestamp: new Date().toISOString()
      })
      
      toast.error('ALERT SENT! Supervisors have been notified. Help is on the way!')
      
      // Play the alert sound in loop
      if (alertAudioRef.current) {
        alertAudioRef.current.loop = true
        alertAudioRef.current.play().catch(e => console.log('Audio play error:', e))
      }
      
      setAlertTriggered(true)
    } catch (error) {
      console.error('Alert error:', error)
      toast.error('Failed to send alert. Try again.')
    }
  }

  // Stop alert sound
  function stopAlertSound() {
    if (alertAudioRef.current) {
      alertAudioRef.current.pause()
      alertAudioRef.current.currentTime = 0
    }
    setAlertTriggered(false)
  }

  // Save scan to localStorage for persistence
  function saveScanToLocalStorage(scan) {
    const localStorageKey = getStorageKey()
    
    const storedScans = localStorage.getItem(localStorageKey)
    let scans = []
    if (storedScans) {
      try {
        scans = JSON.parse(storedScans)
      } catch (e) {
        scans = []
      }
    }
    scans.unshift({
      ...scan,
      localId: `local-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    })
    // Keep only last 50 scans
    scans = scans.slice(0, 50)
    localStorage.setItem(localStorageKey, JSON.stringify(scans))
  }

  // Stop scanner
  const stopScanner = useCallback(async () => {
    if (scannerRef.current && scannerRef.current.isScanning) {
      try {
        await scannerRef.current.stop()
      } catch (err) {
        console.log('Scanner stop error:', err)
      }
    }
  }, [])

  // Start scanner
  const startScanner = useCallback(async () => {
    if (!qrRef.current || scanState !== 'idle') return
    if (startingRef.current || scannerRef.current?.isScanning) return
    startingRef.current = true

    try {
      const devices = await Html5Qrcode.getCameras()
      if (devices.length === 0) {
        setCameraError(true)
        toast.error('No camera found')
        return
      }

      const backCamera = devices.find(d => 
        d.label.toLowerCase().includes('back') || 
        d.label.toLowerCase().includes('rear') ||
        d.label.toLowerCase().includes('environment')
      ) || devices[0]

      scannerRef.current = new Html5Qrcode('qr-reader')

      await scannerRef.current.start(
        backCamera.id,
        { 
          fps: 10, 
          qrbox: { 
            width: Math.min(250, window.innerWidth - 100),
            height: Math.min(250, window.innerWidth - 100)
          },
          aspectRatio: 1.0
        },
        async (decodedText) => {
          // Prevent processing if already scanning or if it's the same QR
          if (scanState !== 'idle' || lastScannedQrRef.current === decodedText) return
          
          lastScannedQrRef.current = decodedText
          await stopScanner()
          handleScan(decodedText)
        },
        () => {} // Ignore errors
      )

      // The guard may have switched tabs while the camera was starting
      if (tabRef.current !== 'scan') await stopScanner()
      setCameraError(false)
    } catch (err) {
      console.error('Camera initialization error:', err)
      setCameraError(true)
      toast.error('Failed to start camera')
    } finally {
      startingRef.current = false
    }
  }, [scanState, stopScanner])

  // Run the camera only while the Scan tab is showing and ready
  useEffect(() => {
    if (tab !== 'scan') {
      stopScanner()
      return
    }
    // A cooldown saved before a reload is restored by the effect above
    const savedAt = Number(localStorage.getItem('scanTimestamp'))
    const coolingDown =
      localStorage.getItem('activeCooldownCheckpoint') &&
      Date.now() - savedAt < CHECKPOINT_COOLDOWN_MS
    if (scanState === 'idle' && !cameraError && !coolingDown) {
      startScanner()
    }
  }, [tab, scanState, cameraError, startScanner, stopScanner])

  useEffect(() => () => {
    if (processingTimeoutRef.current) clearTimeout(processingTimeoutRef.current)
    if (safetyTimeoutRef.current) clearTimeout(safetyTimeoutRef.current)
  }, [])

  // Start cooldown timer
  const startCooldown = useCallback((duration, checkpointId = null) => {
    const endTime = Date.now() + duration
    setCooldownTime(Math.ceil(duration / 1000))
    setScanState('cooldown') // Block scanner during cooldown

    if (checkpointId) {
      setActiveCooldownCheckpoint(checkpointId)
      localStorage.setItem('activeCooldownCheckpoint', checkpointId)
    }

    cooldownTimerRef.current = setInterval(() => {
      const remaining = Math.ceil((endTime - Date.now()) / 1000)
      setCooldownTime(remaining)

      if (remaining <= 0) {
        clearInterval(cooldownTimerRef.current)
        setScanState('idle')
        setShowTick(false)
        setShowCross(false)
        setActiveCooldownCheckpoint(null)
        localStorage.removeItem('activeCooldownCheckpoint')
        lastScannedQrRef.current = ''
      }
    }, 1000)
  }, [])

  // Handle QR scan with 5-second timeout
  const handleScan = async (decodedText) => {
    // Reset scan completed flag for new scan
    scanCompletedRef.current = false
    setScanState('processing')

    // Set safety timeout - automatically resolve after 5 seconds
    safetyTimeoutRef.current = setTimeout(() => {
      // Prevent duplicate calls
      if (scanCompletedRef.current || scanState !== 'processing') return
      
        console.log('Processing timeout - auto-resolving')
        // Determine success/failure based on QR validity
        try {
          const qrData = JSON.parse(decodedText)
          if (qrData.type === 'patrol-checkpoint' && qrData.id) {
            // Valid QR - show success
            completeScan(true, qrData.id, qrData.checkpointName || qrData.name || findCheckpointName(qrData.id))
          } else {
            // Invalid QR - show failure
            completeScan(false)
          }
        } catch {
          // Invalid JSON - show failure
          completeScan(false)
      }
    }, MAX_PROCESSING_TIME)

    try {
      let qrData
      try {
        qrData = JSON.parse(decodedText)
      } catch {
        clearTimeout(safetyTimeoutRef.current)
        completeScan(false)
        return
      }

      if (qrData.type !== 'patrol-checkpoint' || !qrData.id) {
        clearTimeout(safetyTimeoutRef.current)
        completeScan(false)
        return
      }

      const checkpointId = qrData.id
      const checkpointName = qrData.checkpointName || qrData.name || findCheckpointName(checkpointId) || 'Unknown Checkpoint'
      const designatedUser = qrData.designatedUser || qrData.guardName || null

      setCurrentCheckpoint({
        id: checkpointId,
        name: checkpointName
      })

      // Check checkpoint cooldown using timestamp
      const scanTimestamp = localStorage.getItem('scanTimestamp')
      if (scanTimestamp) {
        const elapsed = Date.now() - parseInt(scanTimestamp)
        if (elapsed < CHECKPOINT_COOLDOWN_MS) {
          const remaining = Math.ceil((CHECKPOINT_COOLDOWN_MS - elapsed) / 1000)
          clearTimeout(safetyTimeoutRef.current)
          toast.error(`Please wait ${remaining}s before scanning again`)
          // Don't show tick/cross, just reject
          return
        }
      }

      // Clear safety timeout since we're handling it
      clearTimeout(safetyTimeoutRef.current)
      
      // Process the scan
      await processScan(checkpointId, checkpointName, designatedUser)

    } catch (error) {
      console.error('Scan error:', error)
      clearTimeout(safetyTimeoutRef.current)
      completeScan(false)
    }
  }

  // Process scan (API call)
  const processScan = async (checkpointId, checkpointName, designatedUser) => {
    try {
      // Capture fresh location right before scanning
      let currentLocation = userLocation
      if (!currentLocation || !currentLocation.latitude || !currentLocation.longitude) {
        try {
          const position = await new Promise((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
              enableHighAccuracy: true,
              timeout: 10000,
              maximumAge: 0
            })
          })
          currentLocation = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy
          }
          setUserLocation(currentLocation)
        } catch (err) {
          console.error('Failed to get location:', err)
          toast.error('Location access required. Please enable GPS and try again.')
          completeScan(false)
          return
        }
      }

      const token = getToken()
      const scanPayload = {
        checkpointId: checkpointId,
        checkpointName: checkpointName,
        designatedUser: designatedUser,
        latitude: currentLocation.latitude,
        longitude: currentLocation.longitude,
        accuracy: currentLocation.accuracy,
        notes: '',
        timestamp: new Date().toISOString()
      }

      let isDesignated = false
      let errorMessage = ''
      
      if (isOnline) {
        try {
          const res = await api.post('/scans/record', scanPayload, {
            headers: { Authorization: `Bearer ${token}` },
          })
          
          // Check if guard is designated for this checkpoint
          isDesignated = res.data.designated === true
          
          const result = res.data.result || 'passed'
          const failureReason = res.data.failureReason

          if (result === 'passed' && isDesignated) {
            // Don't auto-unassign - keep checkpoint assigned so it shows as completed in upcoming patrols
            // Admin can manually re-assign later if needed
            completeScan(true, checkpointId, checkpointName)
          } else {
            // Failed due to GPS / distance / accuracy
            const reason =
              failureReason ||
              'Scan did not meet location/accuracy requirements. Please move closer and try again.'
            setShowTick(false)
            setShowCross(true)
            setScanState('cooldown')
            toast.error(reason)
            // Short cooldown for failed scans
            localStorage.setItem('scanResult', 'failed')
            localStorage.setItem('scanTimestamp', Date.now().toString())
            startCooldown(FAIL_COOLDOWN_MS)
            return
          }
        } catch (err) {
          // Check if error is "not designated"
          if (err.response?.data?.designated === false) {
            isDesignated = false
            errorMessage = err.response?.data?.message || 'Not designated for this checkpoint'
            // Don't save to offline - not designated scans are not reported
          } else if (err.response?.data?.result === 'failed') {
            // Validation failed on server (distance/accuracy). Show failure immediately.
            const reason =
              err.response?.data?.failureReason ||
              'Scan did not meet location/accuracy requirements. Please move closer and try again.'
            setShowTick(false)
            setShowCross(true)
            setScanState('cooldown')
            toast.error(reason)
            localStorage.setItem('scanResult', 'failed')
            localStorage.setItem('scanTimestamp', Date.now().toString())
            startCooldown(FAIL_COOLDOWN_MS)
            return
          } else {
            // Save offline if server fails (for other errors like network issues)
            await saveOfflineScan(scanPayload)
            isDesignated = true
          }
        }
      } else {
        // Offline mode - assume designated
        await saveOfflineScan(scanPayload)
        isDesignated = true
      }

      // Clear any safety timeout since we're handling it
      if (safetyTimeoutRef.current) {
        clearTimeout(safetyTimeoutRef.current)
        safetyTimeoutRef.current = null
      }

      if (!isDesignated) {
        // Not designated - show failed, no cooldown, no report sent
        clearTimeout(safetyTimeoutRef.current)
        setShowTick(false)
        setShowCross(true)
        setScanState('cooldown')
        toast.error(errorMessage || 'Not assigned to this checkpoint')
        // Don't save to offline, don't send report, no cooldown timer
      }
    } catch (error) {
      console.error('Process scan error:', error)
      // Clear safety timeout on error
      if (safetyTimeoutRef.current) {
        clearTimeout(safetyTimeoutRef.current)
        safetyTimeoutRef.current = null
      }
      toast.error('Scan failed. Please try again.')
      completeScan(false)
    }
  }

  // Complete scan with result
  const completeScan = (success, checkpointId = null, checkpointName = 'Checkpoint') => {
    // Prevent duplicate calls
    if (scanCompletedRef.current) return
    scanCompletedRef.current = true
    
    // Clear any processing timeout
    if (processingTimeoutRef.current) {
      clearTimeout(processingTimeoutRef.current)
      processingTimeoutRef.current = null
    }
    if (safetyTimeoutRef.current) {
      clearTimeout(safetyTimeoutRef.current)
      safetyTimeoutRef.current = null
    }
    
    if (success) {
      setShowTick(true)
      setShowCross(false)
      setScanState('cooldown') // Don't restart scanner automatically after cooldown
      if (checkpointName === 'Not Assigned') {
        toast.error(checkpointName)
      } else {
        toast.success(`Checked in at ${checkpointName}`)
        // Save to localStorage for persistence
        saveScanToLocalStorage({
          id: checkpointId,
          name: checkpointName,
          success: true,
          timestamp: new Date().toISOString()
        })
      }
      
      if ('vibrate' in navigator) {
        navigator.vibrate([100, 50, 100])
      }
      
      // Save timestamp for cooldown tracking - don't refetch scans during cooldown
      localStorage.setItem('scanResult', 'success')
      localStorage.setItem('scanTimestamp', Date.now().toString())
      startCooldown(CHECKPOINT_COOLDOWN_MS, checkpointId) // 2 minutes for success
    } else {
      setShowTick(false)
      setShowCross(true)
      setScanState('cooldown') // Don't restart scanner automatically after cooldown
      // Don't show toast here - it's already shown in the error handlers
      // Save to localStorage for persistence
      saveScanToLocalStorage({
        id: checkpointId,
        name: checkpointName,
        success: false,
        timestamp: new Date().toISOString()
      })
      localStorage.setItem('scanResult', 'failed')
      localStorage.setItem('scanTimestamp', Date.now().toString())
      startCooldown(FAIL_COOLDOWN_MS) // 10 seconds for failure
    }
  }

  // Restart scanner
  const restartScanner = async () => {
    // Clear all timers
    if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current)
    if (processingTimeoutRef.current) clearTimeout(processingTimeoutRef.current)
    if (safetyTimeoutRef.current) clearTimeout(safetyTimeoutRef.current)
    
    await stopScanner()
    
    // Reset all states
    setScanState('idle')
    setCameraError(false)
    setCooldownTime(0)
    setCurrentCheckpoint(null)
    setShowTick(false)
    setShowCross(false)
    setActiveCooldownCheckpoint(null)
    lastScannedQrRef.current = ''
    
    // Clear localStorage
    localStorage.removeItem('activeCooldownCheckpoint')
    localStorage.removeItem('scanResult')
    localStorage.removeItem('scanTimestamp')
    
    // Start scanner after delay
    setTimeout(() => {
      startScanner()
    }, 500)
  }

  function formatTime(isoString) {
    try {
      const date = new Date(isoString)
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    } catch {
      return '--:--'
    }
  }

  // Format date with relative labels
  function formatDateWithLabel(isoString) {
    try {
      const date = new Date(isoString)
      const now = new Date()
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
      const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000)
      const lastWeek = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000)
      const lastMonth = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000)
      
      const scanDate = new Date(date.getFullYear(), date.getMonth(), date.getDate())
      
      if (scanDate.getTime() === today.getTime()) {
        return `Today, ${date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}`
      } else if (scanDate.getTime() === yesterday.getTime()) {
        return `Yesterday, ${date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}`
      } else if (scanDate >= lastWeek) {
        return `This Week, ${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}`
      } else if (scanDate >= lastMonth) {
        return `This Month, ${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}`
      } else {
        return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
      }
    } catch {
      return ''
    }
  }

  const deletionStart = getDeletionRangeStart(deleteRange)
  const deletableScans = lastScans.filter(scan => getScanTimeMs(scan) >= deletionStart.getTime())
  const displayedHistoryScans = scanSelectionMode ? deletableScans : lastScans

  function clearLongPressTimer() {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
  }

  function enterScanSelection(scanKey) {
    if (!scanKey) return
    setScanSelectionMode(true)
    setSelectedScanKeys(prev => (prev.includes(scanKey) ? prev : [...prev, scanKey]))
  }

  function startScanLongPress(scanKey) {
    if (scanSelectionMode || !scanKey) return
    clearLongPressTimer()
    longPressTimerRef.current = setTimeout(() => {
      enterScanSelection(scanKey)
    }, 1000)
  }

  function endScanLongPress() {
    clearLongPressTimer()
  }

  function toggleScanSelection(scanKey) {
    if (!scanKey) return
    setSelectedScanKeys(prev =>
      prev.includes(scanKey) ? prev.filter(key => key !== scanKey) : [...prev, scanKey]
    )
  }

  function exitScanSelection() {
    setScanSelectionMode(false)
    setSelectedScanKeys([])
  }

  useEffect(() => {
    if (!scanSelectionMode) return
    const visibleKeys = new Set(deletableScans.map(scan => scan.scanKey))
    setSelectedScanKeys(prev => prev.filter(key => visibleKeys.has(key)))
  }, [scanSelectionMode, deleteRange, lastScans])

  async function deleteSelectedFromRecentScans() {
    if (!selectedScanKeys.length || deletingScans) return

    const confirmed = window.confirm(
      `Delete ${selectedScanKeys.length} selected recent scan(s) from this scanner history?`
    )
    if (!confirmed) return

    setDeletingScans(true)
    try {
      const selectedSet = new Set(selectedScanKeys)
      const nextLastScans = lastScans.filter(scan => !selectedSet.has(scan.scanKey))
      setLastScans(nextLastScans)

      // Persist hidden keys so deleted API-backed entries stay hidden on this scanner,
      // without removing records from the backend/admin dashboard.
      const hiddenKeys = readHiddenScans()
      const hiddenSet = new Set(hiddenKeys)
      selectedScanKeys.forEach(key => hiddenSet.add(key))
      writeHiddenScans(Array.from(hiddenSet))

      // Remove local-only scan entries from localStorage if selected.
      const localStorageKey = getStorageKey()
      const storedScans = localStorage.getItem(localStorageKey)
      if (storedScans) {
        try {
          const parsed = JSON.parse(storedScans)
          const localFiltered = (Array.isArray(parsed) ? parsed : []).filter(scan => {
            const scanKey = buildScanKey(scan, 'local')
            return !selectedSet.has(scanKey)
          })
          localStorage.setItem(localStorageKey, JSON.stringify(localFiltered))
        } catch {
          // ignore parse issues and keep current storage untouched
        }
      }

      exitScanSelection()
      toast.success('Recent scans removed from scanner history')
    } finally {
      setDeletingScans(false)
    }
  }

  async function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(new Error('Failed to read selected image'))
      reader.readAsDataURL(file)
    })
  }

  async function loadImageFromDataUrl(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('Failed to process selected image'))
      img.src = dataUrl
    })
  }

  async function compressIncidentImage(file) {
    const originalDataUrl = await readFileAsDataUrl(file)
    const image = await loadImageFromDataUrl(originalDataUrl)

    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) return originalDataUrl

    let width = image.naturalWidth || image.width
    let height = image.naturalHeight || image.height
    const maxSide = 1280

    if (width > maxSide || height > maxSide) {
      const scale = Math.min(maxSide / width, maxSide / height)
      width = Math.max(1, Math.round(width * scale))
      height = Math.max(1, Math.round(height * scale))
    }

    canvas.width = width
    canvas.height = height
    ctx.drawImage(image, 0, 0, width, height)

    let quality = 0.8
    let nextDataUrl = canvas.toDataURL('image/jpeg', quality)

    while (nextDataUrl.length > MAX_INCIDENT_IMAGE_DATA_URL_LENGTH && quality > 0.45) {
      quality = Math.max(0.45, quality - 0.1)
      nextDataUrl = canvas.toDataURL('image/jpeg', quality)
    }

    // If still too large, progressively reduce dimensions.
    while (nextDataUrl.length > MAX_INCIDENT_IMAGE_DATA_URL_LENGTH && canvas.width > 480 && canvas.height > 480) {
      const nextWidth = Math.max(480, Math.round(canvas.width * 0.85))
      const nextHeight = Math.max(480, Math.round(canvas.height * 0.85))
      canvas.width = nextWidth
      canvas.height = nextHeight
      ctx.drawImage(image, 0, 0, nextWidth, nextHeight)
      nextDataUrl = canvas.toDataURL('image/jpeg', quality)
    }

    return nextDataUrl
  }

  async function filesToDataUrls(files) {
    const dataUrls = []
    for (const file of files) {
      const dataUrl = await compressIncidentImage(file)
      dataUrls.push(dataUrl)
    }
    return dataUrls
  }

  async function appendIncidentImages(files) {
    if (!files.length) return

    const dataUrls = await filesToDataUrls(files)

    setIncidentImages(prev => {
      const combined = [...prev, ...dataUrls]
      if (combined.length > MAX_INCIDENT_IMAGES) {
        toast.error('You can attach up to 10 photos')
      }
      return combined.slice(0, MAX_INCIDENT_IMAGES)
    })
  }

  async function handleIncidentImagesChange(e) {
    const files = Array.from(e.target.files || [])
    await appendIncidentImages(files)
    e.target.value = ''
  }

  function removeIncidentImage(indexToRemove) {
    setIncidentImages(prev => prev.filter((_, idx) => idx !== indexToRemove))
  }

  async function handleSubmitIncident(e) {
    e.preventDefault()
    if (!incidentCheckpointId) {
      toast.error('Please select a checkpoint')
      return
    }
    if (!incidentComment.trim()) {
      toast.error('Please describe the incident')
      return
    }

    setIncidentSubmitting(true)
    try {
      const totalImagesPayload = incidentImages.reduce((sum, image) => sum + image.length, 0)
      if (totalImagesPayload > MAX_INCIDENT_TOTAL_DATA_URL_LENGTH) {
        toast.error('Selected photos are too large. Remove some photos and try again.')
        return
      }

      const token = getToken()
      if (!token) {
        handleUnauthorizedSession()
        return
      }
      await api.post(
        '/incidents',
        {
          checkpointId: incidentCheckpointId,
          comment: incidentComment.trim(),
          images: incidentImages,
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      )
      toast.success('Incident reported successfully')
      setIncidentCheckpointId('')
      setIncidentComment('')
      setIncidentImages([])
    } catch (err) {
      console.error('Failed to submit incident', err)
      console.error('Incident request target:', {
        baseURL: err?.config?.baseURL,
        url: err?.config?.url,
        method: err?.config?.method,
      })
      if (err?.response?.status === 413) {
        toast.error('Photo upload is too large. Try fewer or smaller photos.')
      } else if (err?.response?.status === 401) {
        handleUnauthorizedSession()
      } else if (err?.response?.status === 404) {
        toast.error('Incident API route not found. Check backend URL configuration.')
      } else {
        toast.error(err?.response?.data?.error || 'Failed to submit incident. Please try again.')
      }
    } finally {
      setIncidentSubmitting(false)
    }
  }

  const resultView = showTick ? 'passed' : showCross ? 'failed' : null

  return (
    <div className="flex h-dvh flex-col bg-[color:var(--bg)] text-[color:var(--text)]">
      <audio ref={alertAudioRef} src="/sounds/public/alert.mp3" preload="auto" />

      <header className="guard-header shrink-0 border-b border-[color:var(--border)] bg-[color:var(--panel)]">
        <div className="mx-auto flex max-w-lg items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold">{user?.name || 'Guard'}</p>
            <p className="flex items-center gap-3 text-xs text-[color:var(--text-muted)]">
              <span className="flex items-center gap-1.5">
                <span className={`guard-dot ${isOnline ? 'is-on' : ''}`} />
                {isOnline ? 'Online' : 'Offline'}
              </span>
              <span className="flex items-center gap-1.5">
                <span className={`guard-dot ${userLocation ? 'is-on' : ''}`} />
                {userLocation ? 'GPS ready' : 'No GPS'}
              </span>
            </p>
          </div>
          <ThemeToggle />
          <button type="button" onClick={handleLogout} className="guard-icon-btn" aria-label="Sign out">
            <IconLogout size={20} aria-hidden />
          </button>
          <button
            type="button"
            onClick={handleEmergencyAlert}
            className="ui-btn ui-btn-danger h-11 px-4"
          >
            SOS
          </button>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-lg space-y-4 p-4">
          {alertTriggered && (
            <div className="flex items-center justify-between gap-3 rounded border border-[color:var(--danger)] bg-[color:var(--danger-soft)] p-3">
              <p className="text-sm font-semibold">Alert sent to supervisors</p>
              <button type="button" onClick={stopAlertSound} className="ui-btn ui-btn-secondary">
                Stop sound
              </button>
            </div>
          )}

          {/* Kept mounted so the camera element survives tab changes */}
          <section className={tab === 'scan' ? 'space-y-4' : 'hidden'}>
            <div className="ui-panel p-4">
              <h2 className="text-base font-semibold">Scan checkpoint</h2>
              <p className="mb-3 text-sm text-[color:var(--text-muted)]">
                Hold the camera steady over the printed QR code.
              </p>

              {cameraError ? (
                <div className="flex aspect-square flex-col items-center justify-center rounded bg-[color:var(--bg-muted)] p-8 text-center">
                  <p className="text-sm font-medium">Camera access required</p>
                  <button type="button" onClick={restartScanner} className="ui-btn ui-btn-primary mt-4">
                    Try again
                  </button>
                </div>
              ) : (
                <div className="relative aspect-square overflow-hidden rounded bg-black">
                  {/* html5-qrcode replaces this element's contents, so the overlay sits beside it */}
                  <div id="qr-reader" ref={qrRef} className="h-full w-full" />
                  {scanState !== 'idle' && (
                    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/85 p-6 text-center text-white" role="status">
                      {!resultView && scanState === 'processing' && (
                        <>
                          <span className="ui-spinner ui-spinner-lg mb-4" />
                          <p className="text-lg font-semibold">Checking code…</p>
                        </>
                      )}
                      {resultView && (
                        <>
                          <span className={`guard-result ${resultView === 'passed' ? 'is-passed' : ''}`}>
                            {resultView === 'passed' ? '✓' : '✕'}
                          </span>
                          <p className="mt-4 text-xl font-semibold">
                            {resultView === 'passed' ? 'Checked in' : 'Scan failed'}
                          </p>
                          {resultView === 'passed' && currentCheckpoint && (
                            <p className="mt-1 text-base">{currentCheckpoint.name}</p>
                          )}
                        </>
                      )}
                      {cooldownTime > 0 && (
                        <p className="mt-2 text-sm tabular-nums opacity-75">Next scan in {cooldownTime}s</p>
                      )}
                    </div>
                  )}
                </div>
              )}

              <button type="button" onClick={restartScanner} className="ui-btn ui-btn-secondary mt-3 w-full">
                Restart camera
              </button>
            </div>

            <div className="ui-panel p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold">Recent scans</h2>
                {lastScans.length > 3 && (
                  <button type="button" onClick={() => setTab('history')} className="text-sm font-medium text-[color:var(--accent)]">
                    View all
                  </button>
                )}
              </div>
              {lastScans.length > 0 ? (
                <div className="space-y-2">
                  {lastScans.slice(0, 3).map((scan) => (
                    <div key={scan.scanKey || scan.id || scan.timestamp} className="rounded border border-[color:var(--border)] bg-[color:var(--bg-muted)] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-medium">{scan.name || scan.checkpointName || 'Unknown Checkpoint'}</p>
                        <StatusBadge>{scan.success ? 'Passed' : 'Failed'}</StatusBadge>
                      </div>
                      <p className="mt-1 text-xs text-[color:var(--text-muted)]">
                        {formatDateWithLabel(scan.timestamp)} · {formatTime(scan.timestamp)}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-4 text-center text-sm text-[color:var(--text-muted)]">No scans yet.</p>
              )}
            </div>
          </section>

          {tab === 'history' && (
            <section className="ui-panel p-4">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold">Patrol history</h2>
                {scanSelectionMode ? (
                  <div className="flex flex-wrap justify-end gap-2">
                    <select
                      value={deleteRange}
                      onChange={(e) => setDeleteRange(e.target.value)}
                      className="ui-input w-auto py-1 text-xs"
                    >
                      <option value="7d">Last 7 Days</option>
                      <option value="1m">Last Month</option>
                      <option value="6m">Last 6 Months</option>
                      <option value="1y">Last Year</option>
                    </select>
                    <button type="button" onClick={exitScanSelection} className="ui-btn ui-btn-secondary px-2 py-1 text-xs">Cancel</button>
                    <button
                      type="button"
                      onClick={deleteSelectedFromRecentScans}
                      disabled={!selectedScanKeys.length || deletingScans}
                      className="ui-btn ui-btn-danger px-2 py-1 text-xs disabled:opacity-50"
                    >
                      Delete ({selectedScanKeys.length})
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setScanSelectionMode(true)}
                    disabled={!lastScans.length}
                    className="ui-btn ui-btn-secondary px-2 py-1 text-xs disabled:opacity-50"
                  >
                    Select
                  </button>
                )}
              </div>

              {displayedHistoryScans.length > 0 ? (
                <div className="space-y-2">
                  {displayedHistoryScans.map((scan) => (
                    <div
                      key={scan.scanKey || scan.id || scan.timestamp}
                      className="rounded-lg border border-[color:var(--border)] bg-[color:var(--bg-muted)] p-3"
                      onTouchStart={() => startScanLongPress(scan.scanKey)}
                      onTouchEnd={endScanLongPress}
                      onTouchCancel={endScanLongPress}
                      onMouseDown={() => startScanLongPress(scan.scanKey)}
                      onMouseUp={endScanLongPress}
                      onMouseLeave={endScanLongPress}
                      onClick={() => {
                        if (scanSelectionMode) toggleScanSelection(scan.scanKey)
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium">{scan.name || scan.checkpointName || 'Unknown Checkpoint'}</p>
                          <p className="mt-1 text-xs text-[color:var(--text-muted)]">{formatDateWithLabel(scan.timestamp)}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          {scanSelectionMode && (
                            <input
                              type="checkbox"
                              checked={selectedScanKeys.includes(scan.scanKey)}
                              onChange={() => toggleScanSelection(scan.scanKey)}
                              onClick={(e) => e.stopPropagation()}
                            />
                          )}
                          <StatusBadge>{scan.success ? 'Passed' : 'Failed'}</StatusBadge>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-8 text-center text-sm text-[color:var(--text-muted)]">
                  {scanSelectionMode ? 'No scans in selected delete range.' : 'No patrol history yet.'}
                </p>
              )}
            </section>
          )}

          {tab === 'report' && (
            <section className="ui-panel p-4">
              <h2 className="text-base font-semibold">Report incident</h2>
              <p className="mt-1 text-sm text-[color:var(--text-muted)]">
                Pick the checkpoint, say what happened, add photos.
              </p>
            <form onSubmit={handleSubmitIncident} className="mt-3 space-y-3">
              <select
                value={incidentCheckpointId}
                onChange={e => setIncidentCheckpointId(e.target.value)}
                className="ui-input text-sm"
              >
                <option value="">Select checkpoint…</option>
                {loadingCheckpoints && <option>Loading…</option>}
                {availableCheckpoints.map(cp => (
                  <option key={cp.id} value={cp.id}>{cp.name}</option>
                ))}
              </select>
              <textarea
                rows={3}
                value={incidentComment}
                onChange={e => setIncidentComment(e.target.value)}
                className="ui-input resize-none text-sm"
                placeholder="Describe the incident…"
              />
              <div className="flex gap-2">
                <button type="button" onClick={() => incidentCameraInputRef.current?.click()} className="ui-btn ui-btn-secondary text-xs">
                  Take photo
                </button>
                <button type="button" onClick={() => incidentLibraryInputRef.current?.click()} className="ui-btn ui-btn-secondary text-xs">
                  Choose images
                </button>
              </div>
              <input ref={incidentCameraInputRef} type="file" accept="image/*" capture="environment" onChange={handleIncidentImagesChange} className="hidden" />
              <input ref={incidentLibraryInputRef} type="file" accept="image/*" multiple onChange={handleIncidentImagesChange} className="hidden" />
              {incidentImages.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {incidentImages.map((src, idx) => (
                    <div key={idx} className="relative h-16 w-16 overflow-hidden rounded-lg border border-[color:var(--border)]">
                      <img src={src} alt={`Incident preview ${idx + 1}`} className="h-full w-full object-cover" />
                      <button
                        type="button"
                        onClick={() => removeIncidentImage(idx)}
                        className="absolute right-1 top-1 rounded bg-black/70 p-0.5 text-white"
                        aria-label={`Remove photo ${idx + 1}`}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <button type="submit" disabled={incidentSubmitting} className="ui-btn ui-btn-primary w-full disabled:opacity-60">
                {incidentSubmitting ? 'Submitting…' : 'Submit incident'}
              </button>
            </form>
            </section>
          )}
        </div>
      </main>

      <nav className="guard-tabs shrink-0 border-t border-[color:var(--border)] bg-[color:var(--panel)]" aria-label="Scanner">
        <div className="mx-auto grid max-w-lg grid-cols-3">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`guard-tab ${tab === id ? 'is-active' : ''}`}
              aria-current={tab === id ? 'page' : undefined}
            >
              <Icon size={22} aria-hidden />
              {label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  )
}
