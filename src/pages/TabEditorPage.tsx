import { ArrowLeft, ArrowRight, Copy, CopyPlus, FileMusic, Pause, Play, Plus, RotateCcw, Save, Trash2, Volume2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { guitarAudio } from '../audio/GuitarAudioEngine'
import { TabScoreSheet, type TabDisplayMode } from '../components/TabScoreSheet'
import { StringResonance } from '../components/StringResonance'
import { createTabStep, formatAsciiTab, groupTabMeasures, TAB_DURATIONS, TAB_STRINGS, TAB_TIME_SIGNATURES, tabNoteName, tabStepBeats, type TabBar, type TabDuration, type TabStep, type TabTimeSignature } from '../music/tabEditor'

type Draft = { title: string; bpm: number; displayMode: TabDisplayMode; timeSignature: TabTimeSignature; loop: boolean; bars: TabBar[]; steps: TabStep[] }
type Selection = { step: number; string: number; barId: string }

const draftKey = 'fv:tab-editor-draft'
const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const DURATION_GLYPHS: Record<TabDuration, string> = { 4: '𝅝', 2: '𝅗𝅥', 1: '♩', 0.5: '♪', 0.25: '𝅘𝅥𝅯' }

function freshDraft(): Draft {
  return { title: 'Untitled score', bpm: 100, displayMode: 'tab', timeSignature: '4/4', loop: true, bars: [{ id: makeId() }], steps: [] }
}

function readDraft(): Draft {
  try {
    const saved = JSON.parse(localStorage.getItem(draftKey) || 'null') as Partial<Draft> & { showNotes?: boolean } | null
    if (!saved || !Array.isArray(saved.steps)) throw new Error('No draft')
    const timeSignature = TAB_TIME_SIGNATURES.some(item => item.id === saved.timeSignature) ? saved.timeSignature as TabTimeSignature : '4/4'
    let steps = saved.steps.map(step => ({
      id: typeof step.id === 'string' ? step.id : makeId(),
      barId: typeof step.barId === 'string' ? step.barId : undefined,
      duration: TAB_DURATIONS.some(item => item.value === step.duration) ? step.duration : 1,
      triplet: Boolean(step.triplet),
      frets: Array.from({ length: 6 }, (_, index) => {
        const fret = step.frets?.[index]
        return typeof fret === 'number' && fret >= 0 && fret <= 24 ? Math.round(fret) : null
      }),
    }))
    const hasBarSchema = Array.isArray(saved.bars)
    let bars = hasBarSchema
      ? (saved.bars ?? []).filter(bar => bar && typeof bar.id === 'string').map(bar => ({ id: bar.id }))
      : []
    if (!hasBarSchema) {
      const legacyMeasures = groupTabMeasures(steps, timeSignature).measures
      bars = legacyMeasures.map(() => ({ id: makeId() }))
      const barByStep = new Map<number, string>()
      legacyMeasures.forEach((measure, index) => measure.events.forEach(event => barByStep.set(event.index, bars[index].id)))
      steps = steps.map((step, index) => ({ ...step, barId: barByStep.get(index) ?? bars[0].id }))
    } else if (!bars.length && steps.length) {
      bars = [{ id: makeId() }]
      steps = steps.map(step => ({ ...step, barId: bars[0].id }))
    } else {
      const validBars = new Set(bars.map(bar => bar.id))
      steps = steps.map(step => ({ ...step, barId: step.barId && validBars.has(step.barId) ? step.barId : bars[0].id }))
    }
    return {
      title: typeof saved.title === 'string' ? saved.title : 'Untitled score',
      bpm: Math.max(40, Math.min(240, Number(saved.bpm) || 100)),
      displayMode: saved.displayMode === 'notation' || saved.showNotes ? 'notation' : 'tab',
      timeSignature,
      loop: saved.loop !== false,
      bars,
      steps,
    }
  } catch {
    return freshDraft()
  }
}

export function TabEditorPage() {
  const draft = useMemo(readDraft, [])
  const [title, setTitle] = useState(draft.title)
  const [bpm, setBpm] = useState(draft.bpm)
  const [displayMode, setDisplayMode] = useState<TabDisplayMode>(draft.displayMode)
  const [timeSignature, setTimeSignature] = useState<TabTimeSignature>(draft.timeSignature)
  const [loop, setLoop] = useState(draft.loop)
  const [bars, setBars] = useState(draft.bars)
  const [steps, setSteps] = useState(draft.steps)
  const [selected, setSelected] = useState<Selection>({ step: draft.steps.length ? 0 : -1, string: 5, barId: draft.steps[0]?.barId ?? draft.bars[0]?.id ?? '' })
  const [fretPage, setFretPage] = useState<0 | 12>(0)
  const [playing, setPlaying] = useState(false)
  const [activeStep, setActiveStep] = useState(-1)
  const [vibratingString, setVibratingString] = useState<number | null>(null)
  const [message, setMessage] = useState('Score saved on this device')
  const timerRef = useRef<number | null>(null)
  const vibrationFrame = useRef<number | null>(null)
  const vibrationTimer = useRef<number | null>(null)
  const playingRef = useRef(false)
  const stepsRef = useRef(steps)
  const bpmRef = useRef(bpm)
  const loopRef = useRef(loop)

  useEffect(() => { stepsRef.current = steps }, [steps])
  useEffect(() => { bpmRef.current = bpm }, [bpm])
  useEffect(() => { loopRef.current = loop }, [loop])
  useEffect(() => {
    localStorage.setItem(draftKey, JSON.stringify({ title, bpm, displayMode, timeSignature, loop, bars, steps }))
    setMessage('Score saved on this device')
  }, [title, bpm, displayMode, timeSignature, loop, bars, steps])
  useEffect(() => () => {
    if (vibrationFrame.current !== null) window.cancelAnimationFrame(vibrationFrame.current)
    if (vibrationTimer.current !== null) window.clearTimeout(vibrationTimer.current)
  }, [])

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

  const insertionIndexForBar = (items: TabStep[], barId: string) => {
    const barIndex = bars.findIndex(bar => bar.id === barId)
    const laterBars = new Set(bars.slice(barIndex + 1).map(bar => bar.id))
    const firstLaterStep = items.findIndex(step => step.barId && laterBars.has(step.barId))
    return firstLaterStep === -1 ? items.length : firstLaterStep
  }
  const updateFret = (stepIndex: number, stringIndex: number, fret: number | null) => {
    const barId = steps[stepIndex]?.barId ?? selected.barId
    setSelected({ step: stepIndex, string: stringIndex, barId })
    setSteps(items => items.map((step, index) => index === stepIndex ? { ...step, frets: step.frets.map((value, string) => string === stringIndex ? fret : value) } : step))
  }
  const audition = (stringIndex: number, fret: number) => {
    if (vibrationFrame.current !== null) window.cancelAnimationFrame(vibrationFrame.current)
    if (vibrationTimer.current !== null) window.clearTimeout(vibrationTimer.current)
    setVibratingString(null)
    vibrationFrame.current = window.requestAnimationFrame(() => {
      setVibratingString(stringIndex)
      vibrationTimer.current = window.setTimeout(() => setVibratingString(null), 320)
    })
    if (selected.step >= 0) updateFret(selected.step, stringIndex, fret)
    else setSteps(items => {
      const newStep = { ...createTabStep(makeId()), barId: selected.barId }
      newStep.frets[stringIndex] = fret
      const insertAt = insertionIndexForBar(items, selected.barId)
      const next = [...items.slice(0, insertAt), newStep, ...items.slice(insertAt)]
      setSelected({ step: insertAt, string: stringIndex, barId: selected.barId })
      return next
    })
    void guitarAudio.playString(stringIndex, fret, .78).catch(() => setMessage('Guitar audio could not be loaded'))
  }
  const setDuration = (duration: TabDuration) => setSteps(items => items.map((step, index) => index === selected.step ? { ...step, duration } : step))
  const toggleTriplet = () => setSteps(items => items.map((step, index) => index === selected.step ? { ...step, triplet: !step.triplet } : step))
  const insertStep = () => setSteps(items => {
    const insertAt = selected.step >= 0 ? selected.step + 1 : insertionIndexForBar(items, selected.barId)
    const next = [...items.slice(0, insertAt), { ...createTabStep(makeId()), barId: selected.barId }, ...items.slice(insertAt)]
    setSelected(current => ({ ...current, step: insertAt }))
    return next
  })
  const addBar = () => {
    const bar = { id: makeId() }
    setBars(items => [...items, bar])
    setSelected(current => ({ ...current, step: -1, barId: bar.id }))
  }
  const duplicateStep = () => setSteps(items => {
    if (selected.step < 0 || !items[selected.step]) return items
    const copy = { ...items[selected.step], id: makeId(), frets: [...items[selected.step].frets] }
    const next = [...items.slice(0, selected.step + 1), copy, ...items.slice(selected.step + 1)]
    setSelected(current => ({ ...current, step: current.step + 1 }))
    return next
  })
  const removeStep = () => setSteps(items => {
    if (selected.step < 0) return items
    const removedBarId = items[selected.step]?.barId ?? selected.barId
    const next = items.filter((_, index) => index !== selected.step)
    const remainingInBar = next.map((step, index) => ({ step, index })).filter(item => item.step.barId === removedBarId)
    const nextStep = remainingInBar.find(item => item.index >= selected.step) ?? remainingInBar.at(-1)
    setSelected(current => ({ ...current, step: nextStep?.index ?? -1, barId: removedBarId }))
    return next
  })
  const moveStep = (offset: -1 | 1) => setSteps(items => {
    if (selected.step < 0) return items
    const indexes = items.map((step, index) => ({ step, index })).filter(item => item.step.barId === selected.barId).map(item => item.index)
    const position = indexes.indexOf(selected.step)
    const target = indexes[position + offset]
    if (target === undefined) return items
    const next = [...items]
    ;[next[selected.step], next[target]] = [next[target], next[selected.step]]
    setSelected(current => ({ ...current, step: target }))
    return next
  })
  const clearSelectedStep = () => setSteps(items => items.map((step, index) => index === selected.step ? { ...step, frets: [null, null, null, null, null, null] } : step))
  const selectBar = (barId: string) => {
    const step = steps.findIndex(item => item.barId === barId)
    setSelected(current => ({ ...current, step, barId }))
  }
  const deleteBar = (barId: string) => {
    const barIndex = bars.findIndex(bar => bar.id === barId)
    const hasNotes = steps.some(step => step.barId === barId && step.frets.some(fret => fret !== null))
    if (hasNotes && !window.confirm('Delete this bar and every note inside it?')) return
    const remainingBars = bars.filter(bar => bar.id !== barId)
    const remainingSteps = steps.filter(step => step.barId !== barId)
    const nextBar = remainingBars[Math.min(barIndex, remainingBars.length - 1)]
    const nextStep = nextBar ? remainingSteps.findIndex(step => step.barId === nextBar.id) : -1
    setBars(remainingBars)
    setSteps(remainingSteps)
    setSelected(current => ({ ...current, step: nextStep, barId: nextBar?.id ?? '' }))
  }
  const copyTab = async () => {
    try { await navigator.clipboard.writeText(formatAsciiTab(title, bpm, steps, timeSignature)); setMessage('Tab copied to clipboard') }
    catch { setMessage('Clipboard access was unavailable') }
  }
  const clearDraft = () => {
    if (!window.confirm('Clear every note in this score?')) return
    const bar = { id: makeId() }
    stopPlayback(); setBars([bar]); setSteps([]); setSelected({ step: -1, string: 5, barId: bar.id }); setMessage('Started a fresh score')
  }

  const selectedStep = selected.step >= 0 ? steps[selected.step] : undefined
  const selectedNotes = selectedStep ? selectedStep.frets.map((fret, stringIndex) => ({ fret, stringIndex })).filter(item => item.fret !== null) as { fret: number; stringIndex: number }[] : []
  const barStepIndexes = steps.map((step, index) => ({ step, index })).filter(item => item.step.barId === selected.barId).map(item => item.index)
  const selectedPositionInBar = barStepIndexes.indexOf(selected.step)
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
      <div className="score-workspace-head"><div><p className="field-label">Score sheet</p><span>Select any note or rest position to edit it.</span></div><div><button className="button" disabled={!selected.barId} onClick={insertStep}><Plus /> Add note</button><button className="button" onClick={addBar}><Plus /> Add bar</button></div></div>
      <TabScoreSheet bars={bars} steps={steps} timeSignature={timeSignature} displayMode={displayMode} selectedStep={selected.step} activeStep={activeStep} bpm={bpm} selectedBarId={selected.barId} onSelect={(step, barId) => setSelected(current => ({ ...current, step, barId }))} onSelectBar={selectBar} onDeleteBar={deleteBar} />

      <div className="score-note-toolbar">
        <div className="score-selection-label"><small>Selected position</small><strong>{selectedStep ? selectedPositionInBar + 1 : selected.barId ? 'Empty bar' : 'No bar'}</strong></div>
        <div className="duration-palette" aria-label="Note duration">{TAB_DURATIONS.map(duration => <button key={duration.value} disabled={!selectedStep} className={selectedStep?.duration === duration.value ? 'selected' : ''} aria-pressed={selectedStep?.duration === duration.value} onClick={() => setDuration(duration.value)}><span className={`duration-symbol duration-${String(duration.value).replace('.', '-')}`}>{DURATION_GLYPHS[duration.value]}</span><small>{duration.label.replace(' note', '')}</small></button>)}<button disabled={!selectedStep} className={selectedStep?.triplet ? 'selected triplet' : 'triplet'} aria-pressed={Boolean(selectedStep?.triplet)} onClick={toggleTriplet}><span>3</span><small>Triplet</small></button></div>
        <div className="score-step-actions"><button aria-label="Move note left" disabled={!selectedStep || selectedPositionInBar <= 0} onClick={() => moveStep(-1)}><ArrowLeft /></button><button aria-label="Move note right" disabled={!selectedStep || selectedPositionInBar === barStepIndexes.length - 1} onClick={() => moveStep(1)}><ArrowRight /></button><button aria-label="Duplicate note" disabled={!selectedStep} onClick={duplicateStep}><CopyPlus /></button><button aria-label="Delete note" disabled={!selectedStep} onClick={removeStep}><Trash2 /></button></div>
      </div>
    </section>

    <section className="virtual-fretboard-card">
      <div className="virtual-fretboard-head"><div><p className="field-label">Virtual fretboard</p><h2>Press a string and fret</h2><span>{selectedStep ? `Your note is written into position ${selectedPositionInBar + 1} of this bar and played immediately.` : selected.barId ? 'This bar is empty. Your first fret press will create its first note.' : 'Add a bar before entering notes.'}</span></div><div className="fret-page-toggle"><button className={fretPage === 0 ? 'active' : ''} onClick={() => setFretPage(0)}>Frets 0–12</button><button className={fretPage === 12 ? 'active' : ''} onClick={() => setFretPage(12)}>Frets 12–24</button></div></div>
      <div className="virtual-fretboard-scroll">
        <div className="score-fretboard">
          <div className="score-fretboard-header"><span className="fretboard-corner">String</span>{visibleFrets.map(fret => <span className="fret-number" key={fret}>{fret === 0 ? 'Open' : fret}</span>)}</div>
          {[5, 4, 3, 2, 1, 0].map(stringIndex => <div className={`score-fretboard-row${vibratingString === stringIndex ? ' string-vibrating' : ''}`} key={stringIndex}>
            <StringResonance active={vibratingString === stringIndex} className="score-string-resonance" />
            <span className="score-string-name"><strong>{TAB_STRINGS[stringIndex].name}</strong><small>{TAB_STRINGS[stringIndex].octave}</small></span>
            {visibleFrets.map(fret => <button key={fret} disabled={!selected.barId} className={selectedStep?.frets[stringIndex] === fret ? 'active' : ''} aria-label={`${TAB_STRINGS[stringIndex].label} string, fret ${fret}, ${tabNoteName(stringIndex, fret)}`} onClick={() => audition(stringIndex, fret)}><span>{tabNoteName(stringIndex, fret).replace(/\d/, '')}</span></button>)}
          </div>)}
        </div>
      </div>
      <div className="selected-score-notes"><span>At this position:</span>{selectedNotes.length ? selectedNotes.map(note => <button key={note.stringIndex} onClick={() => updateFret(selected.step, note.stringIndex, null)} aria-label={`Remove ${tabNoteName(note.stringIndex, note.fret)}`}><strong>{tabNoteName(note.stringIndex, note.fret)}</strong><small>{TAB_STRINGS[note.stringIndex].label} · fret {note.fret}</small><X /></button>) : <em>No strings yet — choose a fret above.</em>}<div className="selected-note-actions"><button className="button" disabled={!selectedNotes.length} onClick={() => playStep(selected.step)}><Volume2 /> Hear position</button><button className="button ghost" disabled={!selectedNotes.length} onClick={clearSelectedStep}>Clear position</button></div></div>
      <p className="virtual-fretboard-tip"><FileMusic /> Add several strings to the same position to write and hear a chord.</p>
    </section>

    <div className="tab-editor-footer"><span>Standard tuning · {timeSignature} · {bpm} BPM · {bars.length} {bars.length === 1 ? 'bar' : 'bars'} · automatic local draft</span><button className="button ghost" onClick={clearDraft}><Trash2 /> Clear score</button></div>
  </div>
}
