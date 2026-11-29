export const TAB_STRINGS = [
  { name: 'E', octave: 2, midi: 40, label: 'Low E' },
  { name: 'A', octave: 2, midi: 45, label: 'A' },
  { name: 'D', octave: 3, midi: 50, label: 'D' },
  { name: 'G', octave: 3, midi: 55, label: 'G' },
  { name: 'B', octave: 3, midi: 59, label: 'B' },
  { name: 'e', octave: 4, midi: 64, label: 'High E' },
] as const

export const TAB_DURATIONS = [
  { value: 4, label: 'Whole note', short: '1' },
  { value: 2, label: 'Half note', short: '1/2' },
  { value: 1, label: 'Quarter note', short: '1/4' },
  { value: .5, label: 'Eighth note', short: '1/8' },
  { value: .25, label: 'Sixteenth note', short: '1/16' },
] as const

export const TAB_TIME_SIGNATURES = [
  { id: '4/4', numerator: 4, denominator: 4, label: '4/4 · Common time' },
  { id: '3/4', numerator: 3, denominator: 4, label: '3/4 · Waltz' },
  { id: '2/4', numerator: 2, denominator: 4, label: '2/4 · March' },
  { id: '6/8', numerator: 6, denominator: 8, label: '6/8 · Compound' },
  { id: '9/8', numerator: 9, denominator: 8, label: '9/8 · Compound' },
  { id: '12/8', numerator: 12, denominator: 8, label: '12/8 · Shuffle' },
] as const

export type TabDuration = typeof TAB_DURATIONS[number]['value']
export type TabTimeSignature = typeof TAB_TIME_SIGNATURES[number]['id']
export type TabBar = { id: string }
export type TabStep = { id: string; barId?: string; frets: Array<number | null>; duration: TabDuration; triplet?: boolean }

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']

export function tabNoteName(stringIndex: number, fret: number) {
  const midi = TAB_STRINGS[stringIndex].midi + fret
  return `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`
}

export function createTabStep(id: string, duration: TabDuration = 1): TabStep {
  return { id, duration, frets: [null, null, null, null, null, null] }
}

export function tabStepBeats(step: TabStep) {
  return step.duration * (step.triplet ? 2 / 3 : 1)
}

export function timeSignatureDetails(id: TabTimeSignature) {
  return TAB_TIME_SIGNATURES.find(signature => signature.id === id) ?? TAB_TIME_SIGNATURES[0]
}

export function groupTabMeasures(steps: TabStep[], signatureId: TabTimeSignature) {
  const signature = timeSignatureDetails(signatureId)
  const capacity = signature.numerator * (4 / signature.denominator)
  const measures: { number: number; duration: number; events: { step: TabStep; index: number; start: number; beats: number }[] }[] = []
  let measure = { number: 1, duration: 0, events: [] as { step: TabStep; index: number; start: number; beats: number }[] }

  steps.forEach((step, index) => {
    const beats = tabStepBeats(step)
    if (measure.events.length && measure.duration + beats > capacity + .001) {
      measures.push(measure)
      measure = { number: measures.length + 1, duration: 0, events: [] }
    }
    measure.events.push({ step, index, start: measure.duration, beats })
    measure.duration += beats
    if (measure.duration >= capacity - .001) {
      measures.push(measure)
      measure = { number: measures.length + 1, duration: 0, events: [] }
    }
  })
  if (measure.events.length || !measures.length) measures.push(measure)
  return { capacity, measures }
}

export function formatAsciiTab(title: string, bpm: number, steps: TabStep[], timeSignature: TabTimeSignature = '4/4') {
  const rows = [5, 4, 3, 2, 1, 0].map(stringIndex => {
    const label = TAB_STRINGS[stringIndex].name.padEnd(2, ' ')
    const cells = steps.map(step => step.frets[stringIndex] === null ? '--' : String(step.frets[stringIndex]).padStart(2, '-')).join('-')
    return `${label}|-${cells}-|`
  })
  return `${title || 'Untitled tab'} · ${timeSignature} · ${bpm} BPM\n\n${rows.join('\n')}`
}
