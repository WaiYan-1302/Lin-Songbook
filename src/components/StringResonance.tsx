const RESONANCE_FRAMES = [
  'M0 5 Q60 5 120 5',
  'M0 5 Q58 .2 120 5',
  'M0 5 Q62 9.8 120 5',
  'M0 5 Q59 .8 120 5',
  'M0 5 Q61 9.1 120 5',
  'M0 5 Q59.5 1.5 120 5',
  'M0 5 Q60.5 8.4 120 5',
  'M0 5 Q59.7 2.5 120 5',
  'M0 5 Q60.3 7.2 120 5',
  'M0 5 Q59.9 3.3 120 5',
  'M0 5 Q60.1 6.4 120 5',
  'M0 5 Q60 5 120 5',
].join(';')

type StringResonanceProps = {
  active: boolean
  className?: string
}

export function StringResonance({ active, className = '' }: StringResonanceProps) {
  const reducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  return <svg className={`string-resonance${active ? ' resonating' : ''}${className ? ` ${className}` : ''}`} viewBox="0 0 120 10" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 5 Q60 5 120 5" vectorEffect="non-scaling-stroke">
      {active && !reducedMotion ? <animate attributeName="d" dur="300ms" values={RESONANCE_FRAMES} keyTimes="0;.06;.15;.24;.33;.42;.51;.60;.69;.78;.87;1" calcMode="linear" fill="freeze" /> : null}
    </path>
  </svg>
}
