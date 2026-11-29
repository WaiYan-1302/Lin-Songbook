import { noteFrequency } from './guitarTunings'

export type VoiceRange = 'lower' | 'higher'
export type EarPrompt = { note: 'A' | 'C'; octave: number; frequency: number }
export const EAR_NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const
export type EarNoteName = typeof EAR_NOTE_NAMES[number]
export type GuitarTone = { note: EarNoteName; octave: number; frequency: number; midi: number; stringIndex: number; fret: number }
export type RecognitionPrompt = GuitarTone & { isA: boolean }
export type NoteLearningStat = { attempts: number; correct: number; totalResponseMs: number; lastSeen: number; streak: number }

const NOTE_INDEX: Record<EarNoteName, number> = Object.fromEntries(EAR_NOTE_NAMES.map((note, index) => [note, index])) as Record<EarNoteName, number>
const OPEN_STRING_MIDI = [40, 45, 50, 55, 59, 64] as const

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

export function guitarPositionForMidi(midi: number, maxFret = 20) {
  const positions = OPEN_STRING_MIDI.map((openMidi, stringIndex) => ({ stringIndex, fret: midi - openMidi }))
    .filter(position => position.fret >= 0 && position.fret <= maxFret)
    .sort((a, b) => b.stringIndex - a.stringIndex || a.fret - b.fret)
  return positions[0] ?? null
}

export function guitarPositionsForNote(note: EarNoteName, maxFret = 15): GuitarTone[] {
  const pitchClass = NOTE_INDEX[note]
  const positions: GuitarTone[] = []
  OPEN_STRING_MIDI.forEach((openMidi, stringIndex) => {
    for (let fret = 0; fret <= maxFret; fret += 1) {
      const midi = openMidi + fret
      if (midi % 12 !== pitchClass) continue
      positions.push({ note, midi, stringIndex, fret, octave: Math.floor(midi / 12) - 1, frequency: 440 * 2 ** ((midi - 69) / 12) })
    }
  })
  return positions
}

export function createGuitarTone(note: EarNoteName, random = Math.random): GuitarTone {
  const positions = guitarPositionsForNote(note)
  return positions[Math.min(positions.length - 1, Math.floor(random() * positions.length))]
}

export function createRecognitionPrompt(random = Math.random): RecognitionPrompt {
  const isA = random() < .5
  const distractors: EarNoteName[] = ['G', 'G♯', 'A♯', 'B']
  const note = isA ? 'A' : distractors[Math.floor(random() * distractors.length)]
  return { ...createGuitarTone(note, random), isA }
}

export function noteMastery(stat?: NoteLearningStat) {
  if (!stat?.attempts) return 0
  return (stat.correct + 2) / (stat.attempts + 4)
}

export function averageResponseMs(stat?: NoteLearningStat) {
  return stat?.attempts ? stat.totalResponseMs / stat.attempts : 0
}

export function noteWeakness(stat?: NoteLearningStat, now = Date.now()) {
  if (!stat?.attempts) return 1.3
  const errorWeight = 1 - noteMastery(stat)
  const speedWeight = Math.min(1, averageResponseMs(stat) / 5000)
  const daysSinceSeen = Math.max(0, now - stat.lastSeen) / 86_400_000
  const recencyWeight = Math.min(1, daysSinceSeen / 14)
  return .15 + errorWeight * 1.5 + speedWeight * .35 + recencyWeight * .2
}

export function chooseAdaptiveNote(
  selectedNotes: readonly EarNoteName[],
  stats: Partial<Record<EarNoteName, NoteLearningStat>>,
  random = Math.random,
) {
  if (!selectedNotes.length) return null
  const weighted = selectedNotes.map(note => ({ note, weight: noteWeakness(stats[note]) }))
  const total = weighted.reduce((sum, item) => sum + item.weight, 0)
  let cursor = random() * total
  for (const item of weighted) {
    cursor -= item.weight
    if (cursor <= 0) return item.note
  }
  return weighted.at(-1)?.note ?? null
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
