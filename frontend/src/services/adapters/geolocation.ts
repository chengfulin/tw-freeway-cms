/**
 * 瀏覽器定位 adapter（research R-7）：timeout 10000、maximumAge 0、enableHighAccuracy true。
 */
import { GeoError, type GeoErrorCode, type GeoFix, type GeolocationPort } from '../ports'

export const GEO_OPTIONS: PositionOptions = { timeout: 10000, maximumAge: 0, enableHighAccuracy: true }

function codeOf(err: GeolocationPositionError): GeoErrorCode {
  if (err.code === 1) return 'PERMISSION_DENIED'
  if (err.code === 3) return 'TIMEOUT'
  return 'POSITION_UNAVAILABLE'
}

export function toGeoFix(p: GeolocationPosition): GeoFix {
  const c = p.coords
  return {
    lat: c.latitude,
    lon: c.longitude,
    accuracy: c.accuracy,
    heading: c.heading === null || Number.isNaN(c.heading) ? null : c.heading,
    speed: c.speed,
    timestamp: p.timestamp,
  }
}

export function browserGeolocation(geo: Geolocation | undefined = globalThis.navigator?.geolocation): GeolocationPort {
  return {
    isSupported: () => !!geo,
    getCurrentPosition(signal?: AbortSignal): Promise<GeoFix> {
      return new Promise((resolve, reject) => {
        if (!geo) {
          reject(new GeoError('UNSUPPORTED'))
          return
        }
        let done = false
        const onAbort = () => {
          if (done) return
          done = true
          reject(new GeoError('POSITION_UNAVAILABLE', 'aborted'))
        }
        signal?.addEventListener('abort', onAbort, { once: true })
        geo.getCurrentPosition(
          (p) => {
            if (done) return
            done = true
            signal?.removeEventListener('abort', onAbort)
            resolve(toGeoFix(p))
          },
          (e) => {
            if (done) return
            done = true
            signal?.removeEventListener('abort', onAbort)
            reject(new GeoError(codeOf(e), e.message))
          },
          GEO_OPTIONS,
        )
      })
    },
  }
}
