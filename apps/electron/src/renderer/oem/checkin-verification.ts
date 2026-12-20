import { MOLINK_ORIGIN } from '@molink/oem/brand'
import { CHECKIN_FRAME_FAILED } from '../../oem/checkin-frame'

// A subframe failure may still be followed by a load event for Chromium's error page.
// Keep one terminal result per mounted challenge and never send a claim on timeout.
export function bindVerification(
  frame: HTMLIFrameElement,
  onLoaded: () => void,
  onResult: (proof: string | null) => void,
  owner: EventTarget = window,
) {
  let active = true
  let channel: MessagePort | undefined
  const loadTimer = setTimeout(fail, 20_000)
  const deadline = setTimeout(fail, 90_000)

  function stop() {
    active = false
    clearTimeout(loadTimer)
    clearTimeout(deadline)
    channel?.close()
    frame.removeEventListener('load', connect)
    frame.removeEventListener('error', fail)
    owner.removeEventListener(CHECKIN_FRAME_FAILED, fail)
  }

  function finish(proof: string | null) {
    if (!active) return
    stop()
    onResult(proof)
  }

  function fail() { finish(null) }

  function connect() {
    if (!active || !frame.contentWindow) return fail()
    clearTimeout(loadTimer)
    channel?.close()
    const { port1, port2 } = new MessageChannel()
    channel = port1
    port1.onmessage = ({ data }) => {
      if (channel !== port1) return
      finish(typeof data === 'string' && data.length > 0 && data.length <= 2048 ? data : null)
    }
    try {
      frame.contentWindow.postMessage('molink-checkin', MOLINK_ORIGIN, [port2])
      onLoaded()
    } catch {
      port2.close()
      fail()
    }
  }

  owner.addEventListener(CHECKIN_FRAME_FAILED, fail)
  frame.addEventListener('load', connect)
  frame.addEventListener('error', fail)
  return stop
}
