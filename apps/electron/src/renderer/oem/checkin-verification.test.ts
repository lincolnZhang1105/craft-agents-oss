import { expect, test } from 'bun:test'
import { MOLINK_ORIGIN } from '@molink/oem/brand'
import { CHECKIN_FRAME_FAILED } from '../../oem/checkin-frame'
import { bindVerification } from './checkin-verification'

function fixture() {
  const owner = new EventTarget()
  const ports: MessagePort[] = []
  const frame = Object.assign(new EventTarget(), {
    contentWindow: {
      postMessage(type: string, origin: string, [port]: MessagePort[]) {
        expect(type).toBe('molink-checkin')
        expect(origin).toBe(MOLINK_ORIGIN)
        ports.push(port)
      },
    },
  })
  const results: (string | null)[] = []
  const stop = bindVerification(frame as unknown as HTMLIFrameElement, () => {}, value => results.push(value), owner)
  return { frame, ports, results, stop, fail: () => owner.dispatchEvent(new Event(CHECKIN_FRAME_FAILED)) }
}

test('frame failure is local and terminates the attempt once', () => {
  const f = fixture()
  f.fail()
  f.fail()
  f.frame.dispatchEvent(new Event('load'))
  expect(f.results).toEqual([null])
  expect(f.ports).toHaveLength(0)
  f.stop()
})

test('late proof after cancel or replacement cannot submit a claim', async () => {
  const f = fixture()
  f.frame.dispatchEvent(new Event('load'))
  f.frame.dispatchEvent(new Event('load'))
  f.ports[0]!.postMessage('old')
  await Bun.sleep(10)
  f.stop()
  f.ports[1]!.postMessage('cancelled')
  f.fail()
  await Bun.sleep(10)
  expect(f.results).toEqual([])
})

test('accept at most one result and never submit malformed proof', async () => {
  for (const value of [null, '', 'x'.repeat(2049), 'valid']) {
    const f = fixture()
    f.frame.dispatchEvent(new Event('load'))
    f.ports[0]!.postMessage(value)
    f.ports[0]!.postMessage('duplicate')
    await Bun.sleep(15)
    f.fail()
    expect(f.results).toEqual([value === 'valid' ? value : null])
    f.stop()
  }
})
