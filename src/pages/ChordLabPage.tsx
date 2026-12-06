import { Eye, EyeOff, Music2, Play, RotateCcw, Search, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Chord, Midi, Note } from '@tonaljs/tonal'
import { ChordDiagram } from '../components/ChordDiagram'
import { AudioStatus } from '../components/AudioStatus'
import { StringResonance } from '../components/StringResonance'
import { guitarAudio } from '../audio/GuitarAudioEngine'
import { ALL_PRESET_CHORDS, CHORD_PRESET_GROUPS, getVoicings, type ChordPresetGroupId } from '../music/chordDatabase'
import { STANDARD_TUNING, STRING_LABELS, voicingNotes } from '../music/guitarTuning'
import type { FretTuple, GuitarVoicing } from '../types'

const STRING_NAMES = ['low E', 'A', 'D', 'G', 'B', 'high E']
const noteAt = (string: number, fret: number) => Note.pitchClass(Midi.midiToNoteName(STANDARD_TUNING[string] + fret, { sharps: true })).replace('#', '♯')

export function ChordLabPage() {
  const [params] = useSearchParams()
  const initial = params.get('chord') || 'C'
  const [query, setQuery] = useState(initial)
  const [symbol, setSymbol] = useState(initial)
  const [presetGroup, setPresetGroup] = useState<ChordPresetGroupId>('common')
  const [voicingIndex, setVoicingIndex] = useState(0)
  const [vibratingString, setVibratingString] = useState<number | null>(null)
  const presets = useMemo(() => getVoicings(symbol), [symbol])
  const preset = presets[voicingIndex % Math.max(1, presets.length)]
  const [customFrets, setCustomFrets] = useState<FretTuple | null>(null)
  const [showNoteNames, setShowNoteNames] = useState(() => localStorage.getItem('fv:chord-lab-note-names') !== 'false')
  const lastFrets = useRef<number[]>([0, 0, 0, 0, 0, 0])
  const vibrationFrame = useRef<number | null>(null)
  const vibrationTimer = useRef<number | null>(null)
  const voicing: GuitarVoicing | null = preset ? { ...preset, frets: customFrets ?? preset.frets } : null
  const notes = voicing ? voicingNotes(voicing).filter(note => note !== '×') : []
  const identified = Chord.detect(notes.map(note => note.replace(/\d/g, ''))).slice(0, 3)
  const activeGroup = CHORD_PRESET_GROUPS.find(group => group.id === presetGroup) ?? CHORD_PRESET_GROUPS[0]
  const isSearching = query.trim().length > 0 && query !== symbol
  const visiblePresets = (isSearching ? ALL_PRESET_CHORDS : activeGroup.chords).filter(chord => !isSearching || chord.toLowerCase().includes(query.trim().toLowerCase()))
  const select = (next: string) => { setSymbol(next); setQuery(next); setVoicingIndex(0); setCustomFrets(null) }
  const vibrateString = (string: number) => {
    if (vibrationFrame.current !== null) window.cancelAnimationFrame(vibrationFrame.current)
    if (vibrationTimer.current !== null) window.clearTimeout(vibrationTimer.current)
    setVibratingString(null)
    vibrationFrame.current = window.requestAnimationFrame(() => {
      setVibratingString(string)
      vibrationTimer.current = window.setTimeout(() => setVibratingString(null), 320)
    })
  }
  const updateFret = (string: number, fret: number) => { if (!voicing) return; const next = [...voicing.frets] as FretTuple; next[string] = fret; setCustomFrets(next); if (fret >= 0) { vibrateString(string); guitarAudio.playString(string, fret, .72) } }
  const toggleMute = (string: number) => {
    if (!voicing) return
    const current = voicing.frets[string]
    if (current >= 0) { lastFrets.current[string] = current; updateFret(string, -1) }
    else updateFret(string, lastFrets.current[string] ?? 0)
  }
  useEffect(() => { localStorage.setItem('fv:chord-lab-note-names', String(showNoteNames)) }, [showNoteNames])
  useEffect(() => () => {
    if (vibrationFrame.current !== null) window.cancelAnimationFrame(vibrationFrame.current)
    if (vibrationTimer.current !== null) window.clearTimeout(vibrationTimer.current)
  }, [])
  return <div className="page"><div className="page-title-row"><div><p className="eyebrow">Interactive guitar explorer</p><h1>Chord Lab</h1><p>Touch a fret, hear its physical string, and watch every view stay in sync.</p></div><AudioStatus /></div>
    <div className="lab-layout"><aside className="lab-sidebar"><label className="search-box"><Search /><input value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => e.key === 'Enter' && select(query.trim())} placeholder="Try Cmaj7…" /></label><div className="chord-browser"><div className="chord-category-tabs" role="tablist" aria-label="Chord categories">{CHORD_PRESET_GROUPS.map(group => <button key={group.id} role="tab" aria-selected={group.id === presetGroup} onClick={() => { setPresetGroup(group.id); setQuery(symbol) }}>{group.label}<span>{group.chords.length}</span></button>)}</div><div className="chord-browser-heading"><span>{isSearching ? 'Search results' : activeGroup.label}</span><small>{visiblePresets.length} chords</small></div>{visiblePresets.length > 0 ? <div className="chip-grid" aria-label={isSearching ? 'Chord search results' : `${activeGroup.label} chords`}>{visiblePresets.map(chord => <button key={chord} className={chord === symbol ? 'selected' : ''} onClick={() => select(chord)}>{chord}</button>)}</div> : <p className="chord-browser-empty">No preset chords match “{query}”.</p>}</div>{presets.length > 0 && <div className="voicing-list"><span className="field-label">Voicings</span>{presets.map((item, index) => <button key={item.id} onClick={() => { setVoicingIndex(index); setCustomFrets(null) }} className={index === voicingIndex ? 'selected' : ''}><b>{index + 1}</b><span>{item.frets.map(f => f < 0 ? '×' : f).join(' ')}</span></button>)}</div>}</aside>
      <section className="lab-workspace">{voicing ? <><div className="lab-heading"><div><p className="eyebrow">Current shape</p><h2>{customFrets ? (identified.join(' · ') || 'Custom voicing') : symbol}</h2></div><div className="toolbar"><button className={`button ghost lab-note-toggle${showNoteNames ? ' active' : ''}`} aria-pressed={showNoteNames} onClick={() => setShowNoteNames(value => !value)}>{showNoteNames ? <EyeOff /> : <Eye />} {showNoteNames ? 'Hide notes' : 'Show notes'}</button><button className="button ghost" onClick={() => setCustomFrets(null)}><RotateCcw /> Reset</button><button className="button primary" onClick={() => guitarAudio.playChord(voicing)}><Play fill="currentColor" /> Strum</button></div></div><div className={`fretboard${showNoteNames ? ' show-notes' : ''}`}><div className="fret-numbers"><span>Mute</span><span>Open</span>{Array.from({ length: 12 }, (_, i) => <span key={i}>{i + 1}</span>)}</div>{[5, 4, 3, 2, 1, 0].map(string => <div className={`fret-row${voicing.frets[string] < 0 ? ' muted' : ''}${vibratingString === string ? ' string-vibrating' : ''}`} key={string}><StringResonance active={vibratingString === string} className="fret-string-resonance" /><button className="string-mute" aria-pressed={voicing.frets[string] < 0} aria-label={`${voicing.frets[string] < 0 ? 'Unmute' : 'Mute'} ${STRING_NAMES[string]} string`} onClick={() => toggleMute(string)}><span>{STRING_LABELS[string]}</span>{voicing.frets[string] < 0 ? <VolumeX /> : null}</button>{Array.from({ length: 13 }, (_, fret) => { const fingered = fret > 0 && voicing.frets[string] === fret; const note = noteAt(string, fret); return <button key={fret} onClick={() => updateFret(string, fret)} data-active={fingered || undefined} className={`fret-cell ${fret === 0 ? 'open-position ' : ''}${fingered ? 'selected' : ''}`} aria-label={`${STRING_NAMES[string]} string ${fret === 0 ? 'open' : `fret ${fret}`}, ${note}`}><span className="fret-note">{note}</span></button> })}</div>)}</div><p className="fretboard-legend"><span className="legend-dot" /> Fretted finger <b>×</b> Muted string <span>Tap a string name to mute it. Open strings ring normally.</span></p><div className="lab-lower"><ChordDiagram voicing={voicing} size="large" onString={index => voicing.frets[index] >= 0 && guitarAudio.playString(index, voicing.frets[index], .75)} /><div className="tab-view"><div className="field-label">Live chord tab</div>{[5, 4, 3, 2, 1, 0].map(string => <button key={string} onClick={() => voicing.frets[string] >= 0 && guitarAudio.playString(string, voicing.frets[string], .72)}>{STRING_LABELS[string]}|──{voicing.frets[string] < 0 ? 'x' : voicing.frets[string]}──</button>)}</div><div className="chord-info"><span className="field-label">Notes & intervals</span><div className="note-pills">{notes.map((note, index) => <span key={index}>{note}</span>)}</div><p>Possible names</p><strong>{identified.join(', ') || 'No close match'}</strong><button onClick={() => guitarAudio.playArpeggio(voicing)}><Music2 /> Play arpeggio</button><button onClick={() => guitarAudio.stopAll()}><Volume2 /> Stop all</button></div></div></> : <div className="empty-state"><Music2 /><h2>Voicing not found</h2><p>Try C, G, Am, F, Dm, Em, A7, Bm, Cmaj7, or Dsus4.</p></div>}</section></div>
  </div>
}
