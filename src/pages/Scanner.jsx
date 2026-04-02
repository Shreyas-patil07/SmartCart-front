import { useState, useCallback, useRef, useEffect } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode'
import { scanBarcode } from '../lib/api.js'
import { useCart } from '../context/CartContext'
import { useSessionTimer } from '../hooks/useSessionTimer'
import Logo from '../components/Logo.jsx'
import Toast from '../components/Toast.jsx'
import SessionTimerBadge from '../components/SessionTimerBadge.jsx'
import { DEFAULT_STORE_ID, getStoreById } from '../lib/stores.js'

const MAX_CART = 2000
const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
]

export default function Scanner() {
  const navigate = useNavigate()
  const location = useLocation()
  const { addItemByBarcode, subtotal, itemCount } = useCart()
  const { formatted, isExpiring } = useSessionTimer()
  const [toast, setToast] = useState(null)
  const [cameraReady, setCameraReady] = useState(false)
  const [cameraError, setCameraError] = useState(false)
  const [isScanning, setIsScanning] = useState(false)
  const [debugInfo, setDebugInfo] = useState('')
  const [activeStore, setActiveStore] = useState(() => getStoreById(DEFAULT_STORE_ID))
  const [isPageVisible, setIsPageVisible] = useState(() => document.visibilityState === 'visible')
  const scannerRef = useRef(null)
  const lastScannedRef = useRef(null)
  const scanTimeoutRef = useRef(null)
  const readerDivId = 'barcode-reader'
  const isScannerPage = location.pathname.startsWith('/scan')
  const activeStoreId = activeStore?.id || DEFAULT_STORE_ID

  const dismissToast = useCallback(() => setToast(null), [])

  useEffect(() => {
    const savedStoreId = localStorage.getItem('selectedStoreId') || DEFAULT_STORE_ID
    const store = getStoreById(savedStoreId) || getStoreById(DEFAULT_STORE_ID)
    setActiveStore(store)
  }, [])

  useEffect(() => {
    function onVisibilityChange() {
      setIsPageVisible(document.visibilityState === 'visible')
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [])

  // ── Barcode scanning with html5-qrcode ──
  useEffect(() => {
    let isActive = true

    async function stopScanner() {
      if (scanTimeoutRef.current) {
        clearTimeout(scanTimeoutRef.current)
        scanTimeoutRef.current = null
      }

      if (scannerRef.current) {
        try {
          await scannerRef.current.stop()
        } catch {
          // Ignore if scanner was not running.
        }
      }
    }

    if (!isScannerPage || !isPageVisible) {
      setCameraReady(false)
      setIsScanning(false)
      setDebugInfo(!isPageVisible ? 'Camera paused (tab hidden)' : 'Open scanner page to activate camera')
      void stopScanner()

      return () => {
        isActive = false
      }
    }

    async function initScanner() {
      try {
        console.log('Initializing Html5Qrcode scanner...')
        setDebugInfo('Initializing scanner...')
        setCameraError(false)
        setCameraReady(false)
        
        if (!scannerRef.current) {
          scannerRef.current = new Html5Qrcode(readerDivId)
        }
        
        const config = {
          fps: 12,
          qrbox: (viewfinderWidth, viewfinderHeight) => {
            const minEdge = Math.min(viewfinderWidth, viewfinderHeight)
            const width = Math.floor(minEdge * 0.88)
            return { width, height: Math.floor(width * 0.45) }
          },
          formatsToSupport: SUPPORTED_FORMATS,
          disableFlip: false
        }

        console.log('Starting camera with Code128 support...')
        setDebugInfo('Starting camera...')
        
        await scannerRef.current.start(
          { facingMode: 'environment' },
          config,
          (decodedText, decodedResult) => {
            if (isActive) {
              console.log('✓ Barcode detected:', decodedText)
              setDebugInfo('Detected: ' + decodedText)
              handleBarcodeDetected(decodedText)
            }
          },
          (errorMessage) => {
            // Ignore "No MultiFormat Readers" - it's normal when no barcode in frame
            if (!errorMessage.includes('No MultiFormat Readers')) {
              console.debug('Scan error:', errorMessage)
            }
          }
        )

        if (!isActive || !isScannerPage || !isPageVisible) {
          await stopScanner()
          return
        }
        
        console.log('Scanner active - ready to scan Code128 barcodes')
        setDebugInfo('Scanner active - point at barcode')
        setCameraReady(true)
        
      } catch (err) {
        console.error('Scanner initialization error:', err)
        setDebugInfo('Scanner error: ' + err.message)
        setCameraError(true)
      }
    }

    function handleBarcodeDetected(barcode) {
      // Prevent duplicate scans within 2 seconds
      if (lastScannedRef.current === barcode) {
        return
      }

      lastScannedRef.current = barcode
      setIsScanning(true)
      setToast(null)

      if (scanTimeoutRef.current) {
        clearTimeout(scanTimeoutRef.current)
      }

      // Process barcode
      ;(async () => {
        try {
          await scanBarcode({ barcode, storeId: activeStoreId })
          const added = addItemByBarcode(barcode)
          setToast({ type: 'success', msg: `${added.name} added to cart!` })
        } catch (error) {
          try {
            const added = addItemByBarcode(barcode)
            setToast({ type: 'success', msg: `${added.name} added to cart!` })
          } catch {
            setToast({ type: 'error', msg: 'Product not found' })
          }
        } finally {
          setIsScanning(false)
          scanTimeoutRef.current = setTimeout(() => {
            lastScannedRef.current = null
            setDebugInfo('Scanner active - point at barcode')
          }, 2000)
        }
      })()
    }

    initScanner()

    return () => {
      console.log('Cleaning up scanner...')
      isActive = false
      void stopScanner()
    }
  }, [addItemByBarcode, activeStoreId, isPageVisible, isScannerPage])

  const handleSimulateScan = useCallback(async () => {
    setToast(null)
    try {
      await scanBarcode({ barcode: '8901234567890', storeId: activeStoreId })
      const added = addItemByBarcode('8901234567890')
      setToast({ type: 'success', msg: `${added.name} added to cart!` })
    } catch {
      const added = addItemByBarcode('8901234567890')
      setToast({ type: 'success', msg: `${added.name} added to cart!` })
    }
  }, [addItemByBarcode, activeStoreId])

  const progress = Math.min((subtotal / MAX_CART) * 100, 100)
  const scannerStateLabel = !isPageVisible
    ? 'Camera paused'
    : isScanning
      ? 'Reading barcode...'
      : cameraReady
        ? 'Scanner ready'
        : 'Starting camera...'
  const scannerStateDot = isScanning
    ? 'bg-tertiary animate-pulse'
    : cameraReady
      ? 'bg-emerald-400 animate-pulse'
      : 'bg-white/60'
  const helperLabel = !isPageVisible
    ? 'Return to this tab to resume scanning.'
    : cameraError
      ? 'Camera access failed. You can still test with simulated scan.'
      : 'Keep the barcode horizontal and fully visible for faster detection.'

  return (
    <div className="bg-black min-h-dvh flex flex-col overflow-hidden relative">
      {/* ── Top App Bar ── */}
      <header className="bg-surface/90 backdrop-blur-md relative z-50">
        <div className="flex justify-between items-center w-full px-6 py-3 max-w-md mx-auto">
          <Logo to="/" />
          <SessionTimerBadge formatted={formatted} isExpiring={isExpiring} />
        </div>
      </header>

      {/* ── Toast ── */}
      <Toast toast={toast} onDismiss={dismissToast} />

      {/* ── Camera View ── */}
      <div className="relative flex-1 flex flex-col items-center justify-center overflow-hidden">
        {/* Html5Qrcode scanner container */}
        <div 
          id={readerDivId}
          className="absolute inset-0 w-full h-full"
        />
        
        {/* Overlay to improve contrast on controls */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/20 to-black/60 pointer-events-none z-10" />

        {/* Fallback static image when camera is unavailable */}
        {cameraError && (
          <img
            src="https://images.unsplash.com/photo-1604719312566-8912e9227c6a?w=800&q=80"
            alt="Store aisle view"
            className="absolute inset-0 w-full h-full object-cover opacity-50 grayscale-[15%]"
            aria-hidden="true"
          />
        )}

        {/* Camera loading state */}
        {!cameraReady && !cameraError && (
          <div className="absolute inset-0 flex items-center justify-center z-10">
            <div className="flex flex-col items-center gap-3">
              <div className="w-8 h-8 border-3 border-white border-t-transparent rounded-full animate-spin" />
              <p className="text-white/70 text-sm font-medium">Starting camera…</p>
            </div>
          </div>
        )}

        {/* Hide html5-qrcode default UI elements */}
        <style>{`
          #${readerDivId} {
            position: absolute !important;
            inset: 0 !important;
            width: 100% !important;
            height: 100% !important;
          }
          #${readerDivId} video {
            width: 100% !important;
            height: 100% !important;
            object-fit: cover !important;
          }
          #${readerDivId}__scan_region {
            position: absolute !important;
            top: 50% !important;
            left: 50% !important;
            transform: translate(-50%, -50%) !important;
            border: none !important;
          }
          #${readerDivId}__dashboard_section {
            display: none !important;
          }
          #${readerDivId}__dashboard_section_csr {
            display: none !important;
          }
        `}</style>

        {/* Camera denied pill */}
        {cameraError && (
          <div className="absolute top-3 left-0 right-0 flex justify-center px-6 pointer-events-none z-20">
            <div className="bg-error/90 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/10">
              <p className="text-white font-semibold text-[11px] tracking-wide flex items-center gap-1.5">
                <span className="material-symbols-outlined text-xs">videocam_off</span>
                Camera unavailable — preview mode
              </p>
            </div>
          </div>
        )}

        {/* Store context pill */}
        <div className="absolute left-0 right-0 flex justify-center px-6 pointer-events-none z-30" style={{ top: cameraError ? '3rem' : '0.75rem' }}>
          <div className="bg-black/45 backdrop-blur-xl px-4 py-2 rounded-full border border-white/15 shadow-lg">
            <p className="text-white font-semibold text-xs tracking-wide flex items-center gap-1.5">
              <span className="material-symbols-outlined text-sm">storefront</span>
              {activeStore?.name || 'City Supermarket Downtown'}
            </p>
          </div>
        </div>

        {/* Debug info */}
        {debugInfo && (
          <div className="absolute bottom-28 left-3 right-3 z-30">
            <div className="bg-black/80 backdrop-blur-md px-3 py-2 rounded-lg border border-white/20">
              <p className="text-white text-xs font-mono">{debugInfo}</p>
            </div>
          </div>
        )}

        {/* Focus halo (replaces old corner box) */}
        <div className="absolute inset-0 pointer-events-none z-20 flex items-center justify-center">
          <div
            className={`
              relative w-44 h-44 sm:w-52 sm:h-52 rounded-full border transition-all duration-300
              ${isScanning
                ? 'border-tertiary/70 shadow-[0_0_80px_rgba(255,193,7,0.30)] scale-105'
                : 'border-white/30 shadow-[0_0_50px_rgba(255,255,255,0.12)]'
              }
            `}
          >
            <div className="absolute inset-6 rounded-full border border-white/20" />
            <div className={`absolute top-1/2 left-1/2 w-2.5 h-2.5 rounded-full -translate-x-1/2 -translate-y-1/2 ${isScanning ? 'bg-tertiary' : 'bg-white/70'}`} />
          </div>
        </div>

        {/* Unified live status card */}
        <div className="absolute bottom-6 left-0 right-0 px-4 z-30">
          <div className="max-w-md mx-auto bg-black/55 backdrop-blur-xl border border-white/15 rounded-2xl px-4 py-3 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${scannerStateDot}`} />
                <p className="text-white text-sm font-semibold truncate">{scannerStateLabel}</p>
              </div>
              <span className="text-[10px] uppercase tracking-widest text-white/70 font-bold">Live</span>
            </div>

            <p className="text-white/75 text-xs mt-1.5">{helperLabel}</p>

            <div className="mt-3 flex items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1.5 bg-white/10 border border-white/15 px-3 py-1 rounded-full">
                <span className="material-symbols-outlined text-primary-fixed text-xs">inventory_2</span>
                <p className="text-white/90 text-[10px] font-bold uppercase tracking-widest">
                  {itemCount} {itemCount === 1 ? 'item' : 'items'} in cart
                </p>
              </div>

              {cameraError && (
                <button
                  id="simulate-scan-btn"
                  onClick={handleSimulateScan}
                  aria-label="Simulate barcode scan"
                  className="h-10 px-4 bg-primary text-on-primary rounded-xl shadow-lg flex items-center justify-center gap-1.5 hover:scale-[1.03] active:scale-[0.97] transition-transform"
                >
                  <span className="material-symbols-outlined text-base">qr_code_scanner</span>
                  <span className="text-xs font-bold uppercase tracking-wide">Simulate</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Bottom Cart Preview ── */}
      <section className="bg-white/85 backdrop-blur-xl rounded-t-3xl border-t border-surface-container shadow-[0_-4px_24px_rgba(0,0,0,0.08)] z-20">
        <div className="max-w-md mx-auto px-5 pt-3 pb-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <div className="relative bg-secondary-container p-2.5 rounded-xl">
                <span className="material-symbols-outlined text-secondary text-xl">shopping_cart</span>
                {itemCount > 0 && (
                  <span className="absolute -top-1 -right-1 bg-primary text-on-primary text-[9px] font-black w-4 h-4 flex items-center justify-center rounded-full border-2 border-white">
                    {itemCount > 99 ? '99+' : itemCount}
                  </span>
                )}
              </div>
              <div>
                <p className="text-on-surface-variant text-[9px] font-bold uppercase tracking-tight">Current Total</p>
                <p className="text-xl font-black text-on-surface tracking-tighter">
                  ₹{subtotal.toLocaleString()}
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-on-surface-variant text-[9px] font-bold uppercase">Cart Limit</p>
              <div className="w-20 h-1.5 bg-surface-container rounded-full mt-1 overflow-hidden">
                <div
                  className="bg-primary h-full rounded-full transition-all duration-500"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          </div>

          <button
            id="view-cart-btn"
            onClick={() => navigate('/cart')}
            className="w-full h-12 bg-gradient-to-r from-primary to-primary-dim text-on-primary font-bold text-base rounded-xl shadow-lg shadow-primary/20 flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
          >
            View Cart
            <span className="material-symbols-outlined text-lg">arrow_forward</span>
          </button>
        </div>
      </section>
    </div>
  )
}
