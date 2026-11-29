import { ArrowLeft, ArrowRight, Copy, CopyPlus, FileMusic, Pause, Play, Plus, RotateCcw, Save, Trash2, Volume2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { guitarAudio } from '../audio/GuitarAudioEngine'
import { TabScoreSheet, type TabDisplayMode } from '../components/TabScoreSheet'
import { createTabStep, formatAsciiTab, TAB_DURATIONS, TAB_STRINGS, TAB_TIME_SIGNATURES, tabNoteName, tabStepBeats, timeSignatureDetails, type TabDuration, type TabStep, type TabTimeSignature } from '../music/tabEditor'

type Draft = { title: string; bpm: number; displayMode: TabDisplayMode; timeSignature: TabTimeSignature; loop: boolean; steps: TabStep[] }
type Selection = { step: number; string: number }

const draftKey = 'fv:tab-editor-draft'
const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const initialSteps = () => Array.from({ length: 8 }, () => createTabStep(makeId()))
const DURATION_GLYPHS: Record<TabDuration, string> = { 4: '𝅝', 2: '𝅗𝅥', 1: '♩', 0.5: '♪', 0.25: '𝅘𝅥𝅯' }

function readDraft(): Draft {
  try {
    const saved = JSON.parse(localStorage.getItem(draftKey) || 'null') as Partial<Draft> & { showNotes?: boolean } | null
    if (!saved || !Array.isArray(saved.steps) || !saved.steps.length) throw new Error('No draft')
    const timeSignature = TAB_TIME_SIGNATURES.some(item => item.id === saved.timeSignature) ? saved.timeSignature as TabTimeSignature : '4/4'
    return {
      title: typeof saved.title === 'string' ? saved.title : 'Untitled score',
      bpm: Math.max(40, Math.min(240, Number(saved.bpm) || 100)),
      displayMode: saved.displayMode === 'notation' || saved.showNotes ? 'notation' : 'tab',
      timeSignature,
      loop: saved.loop !== false,
      steps: saved.steps.map(step => ({
        id: typeof step.id === 'string' ? step.id : makeId(),
        duration: TAB_DURATIONS.some(item => item.value === step.duration) ? step.duration : 1,
        triplet: Boolean(step.triplet),
        frets: Array.from({ length: 6 }, (_, index) => {
          const fret = step.frets?.[index]
          return typeof fret === 'number' && fret >= 0 && fret <= 24 ? Math.round(fret) : null
        }),
      })),
    }
  } catch {
    return { title: 'Untitled score', bpm: 100, displayMode: 'tab', timeSignature: '4/4', loop: true, steps: initialSteps() }
  }
}

export function TabEditorPage() {
  const draft = useMemo(readDraft, [])
  const [title, setTitle] = useState(draft.title)
  const [bpm, setBpm] = useState(draft.bpm)
  const [displayMode, setDisplayMode] = useState<TabDisplayMode>(draft.displayMode)
  const [timeSignature, setTimeSignature] = useState<TabTimeSignature>(draft.timeSignature)
  const [loop, setLoop] = useState(draft.loop)
  const [steps, setSteps] = useState(draft.steps)
  const [selected, setSelected] = useState<Selection>({ step: 0, string: 5 })
  const [fretPage, setFretPage] = useState<0 | 12>(0)
  const [playing, setPlaying] = useState(false)
  const [activeStep, setActiveStep] = useState(-1)
  const [message, setMessage] = useState('Score saved on this device')
  const timerRef = useRef<number | null>(null)
  const playingRef = useRef(false)
  const stepsRef = useRef(steps)
  const bpmRef = useRef(bpm)
  const loopRef = useRef(loop)

  useEffect(() => { stepsRef.current = steps }, [steps])
  useEffect(() => { bpmRef.current = bpm }, [bpm])
  useEffect(() => { loopRef.current = loop }, [loop])
  useEffect(() => {
    localStorage.setItem(draftKey, JSON.stringify({ title, bpm, displayMode, timeSignature, loop, steps }))
    setMessage('Score saved on this device')
  }, [title, bpm, displayMode, timeSignature, loop, steps])

  const stopPlayback = useCallback(() => {
    playingRef.current = false
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = null
    guitarAudio.stopAll()
    setPlaying(false)
    setActiveStep(-1)
  }, [])
  useEffect(() => stopPlayback, [stopPlayback])

  const playStep = useCallback((index: number) => {
    const step = stepsRef.current[index]
    if (!step) return
    step.frets.forEach((fret, stringIndex) => {
      if (fret !== null) void guitarAudio.playString(stringIndex, fret, .75).catch(() => setMessage('Guitar audio could not be loaded'))
    })
  }, [])

  const startPlayback = async () => {
    stopPlayback()
    try {
      await guitarAudio.initializeAudio()
      playingRef.current = true
      setPlaying(true)
      const run = (index: number) => {
        if (!playingRef.current) return
        const current = stepsRef.current[index]
        if (!current) { stopPlayback(); return }
        setActiveStep(index)
        playStep(index)
        timerRef.current = window.setTimeout(() => {
          const next = index + 1
          if (next < stepsRef.current.length) run(next)
          else if (loopRef.current) run(0)
          else stopPlayback()
        }, 60_000 / bpmRef.current * tabStepBeats(current))
      }
      run(0)
    } catch {
      setMessage('Guitar audio could not be loaded')
      stopPlayback()
    }
  }

  const updateFret = (stepIndex: number, stringIndex: number, fret: number | null) => {
    setSelected({ step: stepIndex, string: stringIndex })
    setSteps(items => items.map((step, index) => index === stepIndex ? { ...step, frets: step.frets.map((value, string) => string === stringIndex ? fret : value) } : step))
  }
  const audition = (stringIndex: number, fret: number) => {
    updateFret(selected.step, stringIndex, fret)
    void guitarAudio.playString(stringIndex, fret, .78).catch(() => setMessage('Guitar audio could not be loaded'))
  }
  const setDuration = (duration: TabDuration) => setSteps(items => items.map((step, index) => index === selected.step ? { ...step, duration } : step))
  const toggleTriplet = () => setSteps(items => items.map((step, index) => index === selected.step ? { ...step, triplet: !step.triplet } : step))
  const insertStep = () => setSteps(items => {
    const next = [...items.slice(0, selected.step + 1), createTabStep(makeId()), ...items.slice(selected.step + 1)]
    setSelected(current => ({ ...current, step: current.step + 1 }))
    return next
  })
  const addBar = () => {
    const signature = timeSignatureDetails(timeSignature)
    const beatDuration = (4 / signature.denominator) as TabDuration
    const additions = Array.from({ length: signature.numerator }, () => createTabStep(makeId(), beatDuration))
    setSteps(items => { setSelected(current => ({ ...current, step: items.length })); return [...items, ...additions] })
  }
  const duplicateStep = () => setSteps(items => {
    const copy = { ...items[selected.step], id: makeId(), frets: [...items[selected.step].frets] }
    const next = [...items.slice(0, selected.step + 1), copy, ...items.slice(selected.step + 1)]
    setSelected(current => ({ ...current, step: current.step + 1 }))
    return next
  })
  const removeStep = () => setSteps(items => {
    if (items.length === 1) return [createTabStep(makeId())]
    const next = items.filter((_, index) => index !== selected.step)
    setSelected(current => ({ ...current, step: Math.min(current.step, next.length - 1) }))
    return next
  })
  const moveStep = (offset: -1 | 1) => setSteps(items => {
    const target = selected.step + offset
    if (target < 0 || target >= items.length) return items
    const next = [...items]
    ;[next[selected.step], next[target]] = [next[target], next[selected.step]]
    setSelected(current => ({ ...current, step: target }))
    return next
  })
  const clearSelectedStep = () => setSteps(items => items.map((step, index) => index === selected.step ? { ...step, frets: [null, null, null, null, null, null] } : step))
  const copyTab = async () => {
    try { await navigator.clipboard.writeText(formatAsciiTab(title, bpm, steps, timeSignature)); setMessage('Tab copied to clipboard') }
    catch { setMessage('Clipboard access was unavailable') }
  }
  const clearDraft = () => {
    if (!window.confirm('Clear every note in this score?')) return
    stopPlayback(); setSteps(initialSteps()); setSelected({ step: 0, string: 5 }); setMessage('Started a fresh score')
  }

  const selectedStep = steps[selected.step] ?? steps[0]
  const selectedNotes = selectedStep.frets.map((fret, stringIndex) => ({ fret, stringIndex })).filter(item => item.fret !== null) as { fret: number; stringIndex: number }[]
  const visibleFrets = Array.from({ length: 13 }, (_, index) => fretPage + index)

  return <div className="page tab-editor-page score-editor-page">
    <div className="page-title-row"><div><p className="eyebrow">Compose on the fretboard</p><h1>Tab editor</h1><p>Write into a real score: choose a position, set its rhythm, then press the virtual fretboard below.</p></div><div className="tab-save-state"><Save /><span>{message}</span></div></div>

    <section className="score-command-bar" aria-label="Score controls">
      <input className="score-title-input" aria-label="Score title" value={title} onChange={event => setTitle(event.target.value)} placeholder="Untitled score" />
      <label><span>BPM</span><input aria-label="Score BPM" type="number" min="40" max="240" value={bpm} onChange={event => setBpm(Math.max(40, Math.min(240, Number(event.target.value) || 40)))} /></label>
      <label><span>Time</span><select aria-label="Time signature" value={timeSignature} onChange={event => setTimeSignature(event.target.value as TabTimeSignature)}>{TAB_TIME_SIGNATURES.map(signature => <option key={signature.id} value={signature.id}>{signature.label}</option>)}</select></label>
      <div className="score-view-toggle" aria-label="Score display"><button className={displayMode === 'tab' ? 'active' : ''} aria-pressed={displayMode === 'tab'} onClick={() => setDisplayMode('tab')}>TAB</button><button className={displayMode === 'notation' ? 'active' : ''} aria-pressed={displayMode === 'notation'} onClick={() => setDisplayMode('notation')}>Notation</button></div>
      <button className={`score-loop${loop ? ' active' : ''}`} aria-pressed={loop} onClick={() => setLoop(value => !value)}><RotateCcw /> Loop</button>
      <div className="score-play-controls"><button aria-label={playing ? 'Stop score playback' : 'Play score'} onClick={playing ? stopPlayback : startPlayback}>{playing ? <Pause /> : <Play />}</button><button className="button" onClick={copyTab}><Copy /> Copy TAB</button></div>
    </section>

    <section className="score-workspace">
      <div className="score-workspace-head"><div><p className="field-label">Score sheet</p><span>Select any note or rest position to edit it.</span></div><div><button className="button" onClick={insertStep}><Plus /> Add note</button><button className="button" onClick={addBar}><Plus /> Add bar</button></div></div>
      <TabScoreSheet steps={steps} timeSignature={timeSignature} displayMode={displayMode} selectedStep={selected.step} activeStep={activeStep} bpm={bpm} onSelect={step => setSelected(current => ({ ...current, step }))} />

      <div className="score-note-toolbar">
        <div className="score-selection-label"><small>Selected position</small><strong>{selected.step + 1}</strong></div>
        <div className="duration-palette" aria-label="Note duration">{TAB_DURATIONS.map(duration => <button key={duration.value} className={selectedStep.duration === duration.value ? 'selected' : ''} aria-pressed={selectedStep.duration === duration.value} onClick={() => setDuration(duration.value)}><span className={`duration-symbol duration-${String(duration.value).replace('.', '-')}`}>{DURATION_GLYPHS[duration.value]}</span><small>{duration.label.replace(' note', '')}</small></button>)}<button className={selectedStep.triplet ? 'selected triplet' : 'triplet'} aria-pressed={Boolean(selectedStep.triplet)} onClick={toggleTriplet}><span>3</span><small>Triplet</small></button></div>
        <div className="score-step-actions"><button aria-label="Move note left" disabled={selected.step === 0} onClick={() => moveStep(-1)}><ArrowLeft /></button><button aria-label="Move note right" disabled={selected.step === steps.length - 1} onClick={() => moveStep(1)}><ArrowRight /></button><button aria-label="Duplicate note" onClick={duplicateStep}><CopyPlus /></button><button aria-label="Delete note" onClick={removeStep}><Trash2 /></button></div>
      </div>
    </section>

    <section className="virtual-fretboard-card">
      <div className="virtual-fretboard-head"><div><p className="field-label">Virtual fretboard</p><h2>Press a string and fret</h2><span>Your note is written into score position {selected.step + 1} and played immediately.</span></div><div className="fret-page-toggle"><button className={fretPage === 0 ? 'active' : ''} onClick={() => setFretPage(0)}>Frets 0–12</button><button className={fretPage === 12 ? 'active' : ''} onClick={() => setFretPage(12)}>Frets 12–24</button></div></div>
      <div className="virtual-fretboard-scroll">
        <div className="score-fretboard">
          <span className="fretboard-corner">String</span>{visibleFrets.map(fret => <span className="fret-number" key={fret}>{fret === 0 ? 'Open' : fret}</span>)}
          {[5, 4, 3, 2, 1, 0].map(stringIndex => <div className="score-fretboard-row" key={stringIndex}>
            <span className="score-string-name"><strong>{TAB_STRINGS[stringIndex].name}</strong><small>{TAB_STRINGS[stringIndex].octave}</small></span>
            {visibleFrets.map(fret => <button key={fret} className={selectedStep.frets[stringIndex] === fret ? 'active' : ''} aria-label={`${TAB_STRINGS[stringIndex].label} string, fret ${fret}, ${tabNoteName(stringIndex, fret)}`} onClick={() => audition(stringIndex, fret)}><span>{tabNoteName(stringIndex, fret).replace(/\d/, '')}</span></button>)}
          </div>)}
        </div>
      </div>
      <div className="selected-score-notes"><span>At this position:</span>{selectedNotes.length ? selectedNotes.map(note => <button key={note.stringIndex} onClick={() => updateFret(selected.step, note.stringIndex, null)} aria-label={`Remove ${tabNoteName(note.stringIndex, note.fret)}`}><strong>{tabNoteName(note.stringIndex, note.fret)}</strong><small>{TAB_STRINGS[note.stringIndex].label} · fret {note.fret}</small><X /></button>) : <em>No strings yet — choose a fret above.</em>}<div className="selected-note-actions"><button className="button" disabled={!selectedNotes.length} onClick={() => playStep(selected.step)}><Volume2 /> Hear position</button><button className="button ghost" disabled={!selectedNotes.length} onClick={clearSelectedStep}>Clear position</button></div></div>
      <p className="virtual-fretboard-tip"><FileMusic /> Add several strings to the same position to write and hear a chord.</p>
    </section>

    <div className="tab-editor-footer"><span>Standard tuning · {timeSignature} · {bpm} BPM · automatic local draft</span><button className="button ghost" onClick={clearDraft}><Trash2 /> Clear score</button></div>
  </div>
}
