import { noteFrequency } from './guitarTunings'

export type VoiceRange = 'lower' | 'higher'
export type EarPrompt = { note: 'A' | 'C'; octave: number; frequency: number }
export type RecognitionPrompt = { note: string; octave: number; frequency: number; isA: boolean; waveform: OscillatorType }

export const VOICE_RANGES = {
  lower: { label: 'Lower · A3 / C4', aOctave: 3, cOctave: 4 },
  higher: { label: 'Higher · A4 / C5', aOctave: 4, cOctave: 5 },
} as const

export function createEarPrompt(range: VoiceRange, includeC = false, random = Math.random): EarPrompt {
  const settings = VOICE_RANGES[range]
  const note = includeC && random() < .3 ? 'C' : 'A'
  const octave = note === 'A' ? settings.aOctave : settings.cOctave
  return { note, octave, frequency: noteFrequency(note, octave) }
}

export function createRecognitionPrompt(random = Math.random): RecognitionPrompt {
  const isA = random() < .5
  const distractors = ['G', 'G#', 'Bb', 'B']
  const note = isA ? 'A' : distractors[Math.floor(random() * distractors.length)]
  const octave = 3 + Math.floor(random() * 3)
  const waveform: OscillatorType = random() < .5 ? 'sine' : 'triangle'
  return { note, octave, frequency: noteFrequency(note, octave), isA, waveform }
}

export function centsFromTarget(frequency: number, targetFrequency: number) {
  return 1200 * Math.log2(frequency / targetFrequency)
}

export function localDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
