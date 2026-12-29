import type { HandLandmarker } from '@mediapipe/tasks-vision'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Point } from './gestures'

const MODEL_URL =
  import.meta.env.VITE_HAND_MODEL_URL ||
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'

export type Hand = { landmarks: Point[]; isLeft: boolean }
export type CameraStatus = 'off' | 'starting' | 'on'

async function createLandmarker(): Promise<HandLandmarker> {
  const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision')
  const files = await FilesetResolver.forVisionTasks('/wasm')
  const create = (delegate: 'GPU' | 'CPU') =>
    HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.6,
      minTrackingConfidence: 0.6,
    })
  return create('GPU').catch(() => create('CPU'))
}

function explainError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError') return 'Camera access is blocked. Allow it in your browser, or draw with your mouse or finger.'
  if (name === 'NotFoundError') return 'No camera was found. You can draw with your mouse or finger.'
  if (name === 'NotReadableError') return 'Another app is using the camera. Close it and try again.'
  return "Hand tracking couldn't start. You can still draw with your mouse or finger."
}

/** Runs the webcam and calls onFrame with the hand found in each new video frame. */
export function useHandTracker(onFrame: (hand: Hand | null, now: number) => void) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const landmarker = useRef<HandLandmarker | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const frame = useRef(0)
  const session = useRef(0)
  const callback = useRef(onFrame)
  callback.current = onFrame

  const [status, setStatus] = useState<CameraStatus>('off')
  const [error, setError] = useState('')
  const [aspect, setAspect] = useState(16 / 9)

  const stop = useCallback(() => {
    session.current++
    cancelAnimationFrame(frame.current)
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    callback.current(null, performance.now())
    setStatus('off')
  }, [])

  const start = useCallback(async () => {
    const mine = ++session.current
    setError('')
    setStatus('starting')
    try {
      if (!navigator.mediaDevices) throw new DOMException('', 'NotFoundError')
      const media = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
      })
      if (mine !== session.current) return media.getTracks().forEach((t) => t.stop())
      stream.current = media
      const video = videoRef.current!
      video.srcObject = media
      await video.play()
      setAspect(video.videoWidth / video.videoHeight)
      landmarker.current ??= await createLandmarker()
      if (mine !== session.current) return
      setStatus('on')

      let lastTime = -1
      const loop = () => {
        frame.current = requestAnimationFrame(loop)
        if (video.currentTime === lastTime || video.readyState < 2) return
        lastTime = video.currentTime
        const now = performance.now()
        const found = landmarker.current!.detectForVideo(video, now)
        const landmarks = found.landmarks[0]
        callback.current(landmarks ? { landmarks, isLeft: found.handedness[0]?.[0]?.categoryName === 'Left' } : null, now)
      }
      loop()
    } catch (problem) {
      if (mine !== session.current) return
      console.error(problem)
      stop()
      setError(explainError(problem))
    }
  }, [stop])

  useEffect(
    () => () => {
      stop()
      landmarker.current?.close()
      landmarker.current = null
    },
    [stop],
  )

  return { videoRef, status, error, aspect, start, stop }
}
