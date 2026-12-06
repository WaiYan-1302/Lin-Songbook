import guitarData from '@tombatossals/chords-db/lib/guitar.json'
import type { FretTuple, GuitarVoicing } from '../types'
import { STANDARD_TUNING } from './guitarTuning'

type DbPosition = { frets: number[]; fingers: number[]; baseFret?: number; barres?: number[] }
type DbChord = { key: string; suffix: string; positions: DbPosition[] }
type Db = { chords: Record<string, DbChord[]> }
const db = guitarData as unknown as Db

const SUFFIX_TO_DB: Record<string, string> = {
  '': 'major', m: 'minor', min: 'minor', maj: 'major', '°': 'dim', ø: 'm7b5',
}
const normalizeRoot = (root: string) => ({ 'C#': 'Csharp', Db: 'Csharp', 'D#': 'Eb', 'F#': 'Fsharp', Gb: 'Fsharp', 'G#': 'Ab', 'A#': 'Bb' }[root] ?? root)

export function splitChordSymbol(symbol: string) {
  const head = symbol.split('/')[0]
  const match = head.match(/^([A-G](?:#|b)?)(.*)$/)
  return match ? { root: normalizeRoot(match[1]), suffix: SUFFIX_TO_DB[match[2]] ?? match[2] } : null
}

export function getVoicings(symbol: string): GuitarVoicing[] {
  const parsed = splitChordSymbol(symbol)
  if (!parsed) return []
  const chord = db.chords[parsed.root]?.find(entry => entry.suffix === parsed.suffix)
  if (!chord) return []
  return chord.positions.map((position, index) => {
    const absolute = position.frets.map(fret => fret <= 0 ? fret : fret + (position.baseFret ?? 1) - 1) as FretTuple
    return {
      id: `${symbol}-${index}`,
      chordSymbol: symbol,
      name: symbol,
      frets: absolute,
      fingers: position.fingers as FretTuple,
      baseFret: position.baseFret ?? 1,
      barres: position.barres ?? [],
      tuning: STANDARD_TUNING,
    }
  })
}

export function getVoicing(symbol: string, index = 0) { return getVoicings(symbol)[index] ?? null }
export const COMMON_CHORDS = ['C', 'G', 'Am', 'F', 'Dm', 'Em', 'A', 'D', 'E', 'A7', 'D7', 'G7', 'Bm', 'Cmaj7', 'Dsus4', 'Cadd9']

const PRESET_ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const chordSet = (...suffixes: string[]) => PRESET_ROOTS.flatMap(root => suffixes.map(suffix => `${root}${suffix}`)).filter(symbol => getVoicings(symbol).length > 0)
const unique = (chords: string[]) => [...new Set(chords)]

export type ChordPresetGroupId = 'common' | 'major' | 'minor' | 'seventh' | 'sus-add' | 'more' | 'all'
export type ChordPresetGroup = { id: ChordPresetGroupId; label: string; chords: string[] }

const CHORD_GROUP_LIST: ChordPresetGroup[] = [
  { id: 'common', label: 'Common', chords: COMMON_CHORDS },
  { id: 'major', label: 'Major', chords: chordSet('') },
  { id: 'minor', label: 'Minor', chords: chordSet('m') },
  { id: 'seventh', label: '7th', chords: chordSet('7', 'maj7', 'm7') },
  { id: 'sus-add', label: 'Sus & add', chords: chordSet('sus2', 'sus4', 'add9', 'madd9') },
  { id: 'more', label: 'More', chords: chordSet('6', 'm6', '9', 'm9', 'dim', 'aug') },
]

export const ALL_PRESET_CHORDS = unique(CHORD_GROUP_LIST.flatMap(group => group.chords))
export const CHORD_PRESET_GROUPS: ChordPresetGroup[] = [...CHORD_GROUP_LIST, { id: 'all', label: 'All', chords: ALL_PRESET_CHORDS }]
