import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../lib/i18n'
import { Icon } from './Icon'

const STEP_MS = 1400

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
}

function isVideoUrl(url: string): boolean {
  return /\.(mp4|webm)(\?|#|$)/i.test(url)
}

export function ExerciseFigure({
  name,
  images,
  motionUrl,
}: {
  name: string
  images: string[]
  motionUrl?: string
}) {
  const { t } = useI18n()
  const hasPair = images.length > 1
  const canAnimate = hasPair || Boolean(motionUrl)
  const [mode, setMode] = useState<'animate' | 'pair'>('animate')
  const [playing, setPlaying] = useState(() => !prefersReducedMotion())
  const [frame, setFrame] = useState<0 | 1>(0)
  const videoRef = useRef<HTMLVideoElement | null>(null)

  const useNativeMotion = Boolean(motionUrl) && mode === 'animate' && playing
  const nativeIsVideo = Boolean(motionUrl && isVideoUrl(motionUrl))

  useEffect(() => {
    if (!hasPair || mode !== 'animate' || !playing || motionUrl) return
    const id = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return
      setFrame((f) => (f === 0 ? 1 : 0))
    }, STEP_MS)
    return () => window.clearInterval(id)
  }, [hasPair, mode, playing, motionUrl])

  useEffect(() => {
    const vid = videoRef.current
    if (!vid) return
    if (playing) {
      void vid.play().catch(() => {})
    } else {
      vid.pause()
    }
  }, [playing, mode, motionUrl])

  if (!canAnimate) {
    return (
      <div className="figure figure-single">
        <img src={images[0]} alt={name} width={512} height={512} />
      </div>
    )
  }

  const startLabel = t('Start', 'Старт')
  const peakLabel = t('Peak', 'Пик')

  const selectFrame = (next: 0 | 1) => {
    setPlaying(false)
    setMode('animate')
    setFrame(next)
  }

  const togglePlay = () => {
    if (mode === 'pair') {
      setMode('animate')
      setPlaying(true)
      return
    }
    setPlaying((p) => !p)
  }

  return (
    <div className="figure-player" id="exercise-figure-player">
      {mode === 'pair' && hasPair ? (
        <div className="figure-pair">
          {images.slice(0, 2).map((src, idx) => (
            <div className="figure" key={src}>
              <img src={src} alt={`${name} (${idx === 0 ? startLabel : peakLabel})`} width={512} height={512} />
              <span className="figure-cap">{idx === 0 ? startLabel : peakLabel}</span>
            </div>
          ))}
        </div>
      ) : (
        <button
          type="button"
          className="figure figure-stage"
          onClick={togglePlay}
          aria-label={
            playing
              ? t(`Pause ${name} animation`, `Пауза анимации: ${name}`)
              : t(`Play ${name} animation`, `Запустить анимацию: ${name}`)
          }
          aria-pressed={playing}
        >
          {useNativeMotion && motionUrl ? (
            nativeIsVideo ? (
              <video
                ref={videoRef}
                className="figure-video"
                src={motionUrl}
                poster={images[0]}
                autoPlay
                loop
                muted
                playsInline
              />
            ) : (
              <img className="figure-frame is-active" src={motionUrl} alt={name} width={512} height={512} />
            )
          ) : (
            <>
              <img
                className={`figure-frame${frame === 0 ? ' is-active' : ''}`}
                src={images[0]}
                alt={`${name} (${startLabel})`}
                width={512}
                height={512}
              />
              {images[1] && (
                <img
                  className={`figure-frame${frame === 1 ? ' is-active' : ''}`}
                  src={images[1]}
                  alt={`${name} (${peakLabel})`}
                  width={512}
                  height={512}
                />
              )}
            </>
          )}
          <span className="figure-cap figure-cap-live">
            <i className={`figure-dot${playing ? ' is-playing' : ''}`} aria-hidden="true" />
            {useNativeMotion ? t('Motion', 'Движение') : frame === 0 ? startLabel : peakLabel}
          </span>
        </button>
      )}

      <div className="figure-controls" role="toolbar" aria-label={t('Pose animation controls', 'Управление анимацией')}>
        <button
          type="button"
          className="figure-ctrl-btn"
          id="figure-play-toggle"
          onClick={togglePlay}
          aria-pressed={mode === 'animate' && playing}
        >
          <Icon name={mode === 'animate' && playing ? 'pause' : 'play'} width={14} height={14} />
          <span>{mode === 'animate' && playing ? t('Pause', 'Пауза') : t('Play', 'Показ')}</span>
        </button>

        {hasPair && (
          <div className="figure-seg" role="group" aria-label={t('Select pose', 'Выбор фазы')}>
            <button
              type="button"
              className="figure-seg-btn"
              aria-pressed={mode === 'animate' && !useNativeMotion && frame === 0}
              onClick={() => selectFrame(0)}
            >
              {startLabel}
            </button>
            <button
              type="button"
              className="figure-seg-btn"
              aria-pressed={mode === 'animate' && !useNativeMotion && frame === 1}
              onClick={() => selectFrame(1)}
            >
              {peakLabel}
            </button>
          </div>
        )}

        {hasPair && (
          <button
            type="button"
            className="figure-ctrl-btn figure-view-btn"
            id="figure-mode-toggle"
            aria-pressed={mode === 'pair'}
            onClick={() => setMode((m) => (m === 'animate' ? 'pair' : 'animate'))}
          >
            <span>{mode === 'pair' ? t('Animate', 'Анимация') : t('Side by side', 'Рядом')}</span>
          </button>
        )}
      </div>
    </div>
  )
}
