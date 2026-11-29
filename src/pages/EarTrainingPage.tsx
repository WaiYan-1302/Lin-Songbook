import { BarChart3, BrainCircuit, Check, Ear, Mic, MicOff, RefreshCw, ShieldCheck, Target, Volume2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createAudioContext } from '../audio/audioContext'
import { guitarAudio } from '../audio/GuitarAudioEngine'
import { describePitch, detectPitch } from '../audio/pitchDetection'
import { averageResponseMs, centsFromTarget, chooseAdaptiveNote, createEarPrompt, createGuitarTone, createRecognitionPrompt, EAR_NOTE_NAMES, guitarPositionForMidi, localDateKey, noteMastery, noteWeakness, VOICE_RANGES, type EarNoteName, type EarPrompt, type GuitarTone, type NoteLearningStat, type RecognitionPrompt, type VoiceRange } from '../music/earTraining'

type ListeningState = 'idle' | 'requesting' | 'listening' | 'error'
type DayProgress = { productionAttempts: number; productionWithin35: number; recognitionAttempts: number; recognitionCorrect: number }
type Progress = Record<string, DayProgress>
type ProductionResult = { note: string; octave: number; frequency: number; cents: number; success: boolean }
type QuizHistoryItem = { note: EarNoteName; correct: boolean; responseMs: number; at: number }
type EarLearningModel = { version: 1; notes: Partial<Record<EarNoteName, NoteLearningStat>>; history: QuizHistoryItem[] }

const progressKey = 'fv:ear-training-progress'
const learningModelKey = 'fv:ear-training-learning-model'
const selectedNotesKey = 'fv:ear-training-selected-notes'
const defaultQuizNotes: EarNoteName[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B']
const guitarStrings = ['low E', 'A', 'D', 'G', 'B', 'high E']
const emptyDay = (): DayProgress => ({ productionAttempts: 0, productionWithin35: 0, recognitionAttempts: 0, recognitionCorrect: 0 })

function readProgress(): Progress {
  try { return JSON.parse(localStorage.getItem(progressKey) || '{}') as Progress }
  catch { return {} }
}

function readLearningModel(): EarLearningModel {
  try {
    const saved = JSON.parse(localStorage.getItem(learningModelKey) || '') as EarLearningModel
    return saved?.version === 1 ? saved : { version: 1, notes: {}, history: [] }
  } catch { return { version: 1, notes: {}, history: [] } }
}

function readSelectedNotes(): EarNoteName[] {
  try {
    const saved = JSON.parse(localStorage.getItem(selectedNotesKey) || '[]') as EarNoteName[]
    const valid = saved.filter(note => EAR_NOTE_NAMES.includes(note))
    return valid.length >= 2 ? valid : defaultQuizNotes
  } catch { return defaultQuizNotes }
}

export function EarTrainingPage() {
  const [range, setRange] = useState<VoiceRange>(() => localStorage.getItem('fv:ear-training-range') === 'higher' ? 'higher' : 'lower')
  const [promptSet, setPromptSet] = useState<'a' | 'ca'>('a')
  const [recallMode, setRecallMode] = useState<'cold' | 'bridge'>('cold')
  const [target, setTarget] = useState<EarPrompt>(() => createEarPrompt(range))
  const [listeningState, setListeningState] = useState<ListeningState>('idle')
  const [candidateFrequency, setCandidateFrequency] = useState<number | null>(null)
  const [productionResult, setProductionResult] = useState<ProductionResult | null>(null)
  const [signal, setSignal] = useState(0)
  const [error, setError] = useState('')
  const [recognition, setRecognition] = useState<RecognitionPrompt | null>(null)
  const [recognitionAnswer, setRecognitionAnswer] = useState<boolean | null>(null)
  const [progress, setProgress] = useState<Progress>(readProgress)
  const [selectedNotes, setSelectedNotes] = useState<EarNoteName[]>(readSelectedNotes)
  const [learningModel, setLearningModel] = useState<EarLearningModel>(readLearningModel)
  const [quizTone, setQuizTone] = useState<GuitarTone | null>(null)
  const [quizAnswer, setQuizAnswer] = useState<EarNoteName | null>(null)
  const [quizReady, setQuizReady] = useState(false)
  const streamRef = useRef<MediaStream | null>(null)
  const contextRef = useRef<AudioContext | null>(null)
  const frameRef = useRef(0)
  const quizStartedAtRef = useRef(0)
  const todayKey = localDateKey()
  const today = progress[todayKey] ?? emptyDay()

  useEffect(() => { localStorage.setItem(progressKey, JSON.stringify(progress)) }, [progress])
  useEffect(() => { localStorage.setItem('fv:ear-training-range', range) }, [range])
  useEffect(() => { localStorage.setItem(selectedNotesKey, JSON.stringify(selectedNotes)) }, [selectedNotes])
  useEffect(() => { localStorage.setItem(learningModelKey, JSON.stringify(learningModel)) }, [learningModel])

  const stopListening = useCallback(() => {
    cancelAnimationFrame(frameRef.current)
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
    if (contextRef.current && contextRef.current.state !== 'closed') void contextRef.current.close()
    contextRef.current = null
    setListeningState('idle')
    setSignal(0)
  }, [])
  useEffect(() => () => { stopListening(); guitarAudio.stopAll() }, [stopListening])

  const updateProgress = (exercise: 'production' | 'recognition', success: boolean) => {
    setProgress(current => {
      const day = current[todayKey] ?? emptyDay()
      return {
        ...current,
        [todayKey]: exercise === 'production'
          ? { ...day, productionAttempts: day.productionAttempts + 1, productionWithin35: day.productionWithin35 + Number(success) }
          : { ...day, recognitionAttempts: day.recognitionAttempts + 1, recognitionCorrect: day.recognitionCorrect + Number(success) },
      }
    })
  }

  const playGuitarPosition = async (stringIndex: number, fret: number) => {
    try {
      setError('')
      await guitarAudio.playString(stringIndex, fret, .8)
      return true
    } catch {
      setError('The recorded guitar sound could not be loaded. Check your connection and browser audio settings.')
      return false
    }
  }

  const playPrompt = (note: 'A' | 'C', octave: number) => {
    const midi = (octave + 1) * 12 + (note === 'A' ? 9 : 0)
    const position = guitarPositionForMidi(midi)
    if (position) void playGuitarPosition(position.stringIndex, position.fret)
  }

  const startListening = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone practice requires a supported browser and a secure HTTPS connection.')
      setListeningState('error')
      return
    }
    setListeningState('requesting'); setError(''); setCandidateFrequency(null); setProductionResult(null)
    let stream: MediaStream | null = null
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false })
      const context = createAudioContext({ latencyHint: 'interactive' })
      await context.resume()
      const analyser = context.createAnalyser()
      analyser.fftSize = 8192
      analyser.smoothingTimeConstant = 0
      context.createMediaStreamSource(stream).connect(analyser)
      streamRef.current = stream
      contextRef.current = context
      setListeningState('listening')
      const samples = new Float32Array(analyser.fftSize)
      const recent: number[] = []
      let lastChecked = 0
      const analyse = (time: number) => {
        if (time - lastChecked > 70) {
          lastChecked = time
          analyser.getFloatTimeDomainData(samples)
          const result = detectPitch(samples, context.sampleRate, 80, 700)
          if (result && result.confidence > .72) {
            recent.push(result.frequency)
            if (recent.length > 7) recent.shift()
            const sorted = [...recent].sort((a, b) => a - b)
            setCandidateFrequency(sorted[Math.floor(sorted.length / 2)])
            setSignal(Math.min(1, result.level * 9))
          } else setSignal(result ? Math.min(1, result.level * 9) : 0)
        }
        frameRef.current = requestAnimationFrame(analyse)
      }
      frameRef.current = requestAnimationFrame(analyse)
    } catch (caught) {
      stream?.getTracks().forEach(track => track.stop())
      const denied = caught instanceof DOMException && (caught.name === 'NotAllowedError' || caught.name === 'SecurityError')
      setError(denied ? 'Microphone permission was blocked. Allow it in your browser settings and try again.' : 'Fretbook could not open this microphone.')
      setListeningState('error')
    }
  }

  const checkProduction = () => {
    if (!candidateFrequency || productionResult) return
    const detected = describePitch(candidateFrequency)
    const cents = centsFromTarget(candidateFrequency, target.frequency)
    const result = { note: detected.note, octave: detected.octave, frequency: candidateFrequency, cents, success: Math.abs(cents) <= 35 }
    setProductionResult(result)
    updateProgress('production', result.success)
  }

  const nextProduction = (nextRange = range, nextSet = promptSet) => {
    setTarget(createEarPrompt(nextRange, nextSet === 'ca'))
    setCandidateFrequency(null)
    setProductionResult(null)
    setError('')
  }

  const startRecognition = () => {
    const next = createRecognitionPrompt()
    setRecognition(next)
    setRecognitionAnswer(null)
    setError('')
    void playGuitarPosition(next.stringIndex, next.fret)
  }

  const answerRecognition = (answer: boolean) => {
    if (!recognition || recognitionAnswer !== null) return
    setRecognitionAnswer(answer)
    updateProgress('recognition', answer === recognition.isA)
  }

  const setQuizNotes = (notes: EarNoteName[]) => {
    setSelectedNotes(notes)
    setQuizTone(null)
    setQuizAnswer(null)
    setQuizReady(false)
  }

  const toggleQuizNote = (note: EarNoteName) => {
    if (selectedNotes.includes(note)) {
      if (selectedNotes.length <= 2) return
      setQuizNotes(selectedNotes.filter(item => item !== note))
    } else setQuizNotes(EAR_NOTE_NAMES.filter(item => item === note || selectedNotes.includes(item)))
  }

  const startQuiz = () => {
    const note = chooseAdaptiveNote(selectedNotes, learningModel.notes)
    if (!note) return
    const tone = createGuitarTone(note)
    setQuizTone(tone)
    setQuizAnswer(null)
    setQuizReady(false)
    let opened = false
    const beginAnswering = () => {
      if (opened) return
      opened = true
      quizStartedAtRef.current = performance.now()
      setQuizReady(true)
    }
    const fallback = window.setTimeout(beginAnswering, 1200)
    void playGuitarPosition(tone.stringIndex, tone.fret).then(success => {
      if (!success) {
        window.clearTimeout(fallback)
        setQuizTone(null)
        setQuizReady(false)
        return
      }
      window.clearTimeout(fallback)
      beginAnswering()
    })
  }

  const answerQuiz = (answer: EarNoteName) => {
    if (!quizTone || quizAnswer || !quizReady) return
    const correct = answer === quizTone.note
    const responseMs = Math.max(200, Math.min(60_000, performance.now() - quizStartedAtRef.current))
    const now = Date.now()
    setQuizAnswer(answer)
    setQuizReady(false)
    updateProgress('recognition', correct)
    setLearningModel(current => {
      const old = current.notes[quizTone.note] ?? { attempts: 0, correct: 0, totalResponseMs: 0, lastSeen: 0, streak: 0 }
      return {
        version: 1,
        notes: {
          ...current.notes,
          [quizTone.note]: {
            attempts: old.attempts + 1,
            correct: old.correct + Number(correct),
            totalResponseMs: old.totalResponseMs + responseMs,
            lastSeen: now,
            streak: correct ? old.streak + 1 : 0,
          },
        },
        history: [...current.history, { note: quizTone.note, correct, responseMs, at: now }].slice(-400),
      }
    })
  }

  const productionAccuracy = today.productionAttempts ? Math.round(today.productionWithin35 / today.productionAttempts * 100) : 0
  const recognitionAccuracy = today.recognitionAttempts ? Math.round(today.recognitionCorrect / today.recognitionAttempts * 100) : 0
  const quizSummary = useMemo(() => {
    const history = learningModel.history
    const correct = history.filter(item => item.correct).length
    const averageMs = history.length ? history.reduce((sum, item) => sum + item.responseMs, 0) / history.length : 0
    const practiced = EAR_NOTE_NAMES.filter(note => learningModel.notes[note]?.attempts)
    const weakest = [...practiced].sort((a, b) => noteWeakness(learningModel.notes[b]) - noteWeakness(learningModel.notes[a]))
    const recent = history.slice(-20)
    const previous = history.slice(-40, -20)
    const recentAccuracy = recent.length ? recent.filter(item => item.correct).length / recent.length : 0
    const previousAccuracy = previous.length ? previous.filter(item => item.correct).length / previous.length : 0
    return {
      attempts: history.length,
      accuracy: history.length ? Math.round(correct / history.length * 100) : 0,
      averageMs,
      mastered: practiced.filter(note => (learningModel.notes[note]?.attempts ?? 0) >= 5 && noteMastery(learningModel.notes[note]) >= .8).length,
      weakest,
      trend: previous.length >= 5 ? Math.round((recentAccuracy - previousAccuracy) * 100) : null,
    }
  }, [learningModel])
  const quizAnalysis = useMemo(() => {
    if (quizSummary.attempts < 5) return 'Complete at least five quiz questions to start your note analysis.'
    const weakest = quizSummary.weakest[0]
    if (!weakest) return 'Keep practicing to build a reliable note profile.'
    const stat = learningModel.notes[weakest]
    const accuracy = stat ? Math.round(stat.correct / stat.attempts * 100) : 0
    const response = averageResponseMs(stat)
    const trend = quizSummary.trend === null ? '' : quizSummary.trend > 2 ? ` Your recent accuracy is up ${quizSummary.trend} points.` : quizSummary.trend < -2 ? ` Your recent accuracy is down ${Math.abs(quizSummary.trend)} points.` : ' Your recent accuracy is steady.'
    return `${weakest} currently needs the most attention (${accuracy}% correct, ${(response / 1000).toFixed(1)}s average). The adaptive quiz will repeat it more often.${trend}`
  }, [learningModel.notes, quizSummary])
  const sessionProgress = Math.round((Math.min(10, today.productionAttempts) + Math.min(10, today.recognitionAttempts)) / 20 * 100)
  const streak = useMemo(() => {
    let count = 0
    const cursor = new Date()
    if ((progress[localDateKey(cursor)]?.productionAttempts ?? 0) < 10 || (progress[localDateKey(cursor)]?.recognitionAttempts ?? 0) < 10) cursor.setDate(cursor.getDate() - 1)
    while (true) {
      const day = progress[localDateKey(cursor)]
      if (!day || day.productionAttempts < 10 || day.recognitionAttempts < 10) break
      count++
      cursor.setDate(cursor.getDate() - 1)
    }
    return count
  }, [progress])

  return <div className="page ear-training-page">
    <div className="page-title-row"><div><p className="eyebrow">Pitch memory and voice</p><h1>Ear training</h1><p>Sing from memory, identify several chosen notes, and build a personal practice model using recorded guitar sounds.</p></div><div className="ear-privacy"><ShieldCheck /><span>Audio and progress stay on this device</span></div></div>

    <div className="ear-training-layout">
      <main className="ear-exercises">
        <section className="ear-card production-card">
          <div className="ear-card-head"><span className="ear-card-icon"><Target /></span><div><p className="field-label">Exercise 1</p><h2>Sing the note</h2><p>Imagine it first. The detected note stays hidden until you check your attempt.</p></div></div>
          <div className="ear-options">
            <label><span>Voice range</span><select aria-label="Voice range" value={range} onChange={event => { const next = event.target.value as VoiceRange; setRange(next); nextProduction(next, promptSet) }}>{Object.entries(VOICE_RANGES).map(([id, item]) => <option value={id} key={id}>{item.label}</option>)}</select></label>
            <label><span>Prompts</span><select aria-label="Production prompts" value={promptSet} onChange={event => { const next = event.target.value as 'a' | 'ca'; setPromptSet(next); nextProduction(range, next) }}><option value="a">A focus</option><option value="ca">C and A</option></select></label>
          </div>
          <div className="recall-mode" aria-label="Recall mode"><button className={recallMode === 'cold' ? 'active' : ''} aria-pressed={recallMode === 'cold'} onClick={() => setRecallMode('cold')}>Cold recall</button><button className={recallMode === 'bridge' ? 'active' : ''} aria-pressed={recallMode === 'bridge'} onClick={() => setRecallMode('bridge')}>C → A bridge</button></div>

          <div className={`production-prompt${productionResult?.success ? ' success' : productionResult ? ' retry' : ''}`}>
            <small>Your prompt</small><strong>{target.note}<sup>{target.octave}</sup></strong><span>{target.frequency.toFixed(1)} Hz target</span>
            {recallMode === 'bridge' && target.note === 'A' && !productionResult && <button className="anchor-button" onClick={() => playPrompt('C', VOICE_RANGES[range].cOctave)}><Volume2 /> Play C anchor</button>}
          </div>

          {!productionResult ? <div className="production-capture">
            <div className="capture-status"><span className={`capture-dot${candidateFrequency ? ' ready' : ''}`} /><strong>{candidateFrequency ? 'Pitch captured—check when ready' : listeningState === 'listening' ? 'Listening for one steady hum…' : 'Start listening, then hum once'}</strong><div className="capture-signal"><i style={{ width: `${signal * 100}%` }} /></div></div>
            <div className="ear-actions"><button className={`button${listeningState === 'listening' ? ' listening' : ''}`} disabled={listeningState === 'requesting'} onClick={listeningState === 'listening' ? stopListening : startListening}>{listeningState === 'listening' ? <><MicOff /> Stop microphone</> : <><Mic /> {listeningState === 'requesting' ? 'Requesting…' : 'Start listening'}</>}</button><button className="button primary" disabled={!candidateFrequency} onClick={checkProduction}><Check /> Check attempt</button></div>
          </div> : <div className="production-feedback" aria-live="polite">
            <span className="feedback-icon">{productionResult.success ? <Check /> : <X />}</span>
            <div><strong>{productionResult.success ? 'On target' : `${Math.abs(productionResult.cents).toFixed(0)} cents ${productionResult.cents < 0 ? 'flat' : 'sharp'}`}</strong><p>You sang {productionResult.note}{productionResult.octave} at {productionResult.frequency.toFixed(1)} Hz.</p></div>
            <div className="ear-actions"><button className="button" onClick={() => playPrompt(target.note, target.octave)}><Volume2 /> Hear target</button><button className="button primary" onClick={() => nextProduction()}><RefreshCw /> Next prompt</button></div>
          </div>}
          {error && <p className="ear-error" role="alert">{error}</p>}
        </section>

        <section className="ear-card recognition-card">
          <div className="ear-card-head"><span className="ear-card-icon"><Ear /></span><div><p className="field-label">Exercise 2</p><h2>Is this A?</h2><p>Identify A among nearby notes played on different guitar strings and frets.</p></div></div>
          <div className="recognition-stage">
            <button className="recognition-play" onClick={recognition && recognitionAnswer === null ? () => void playGuitarPosition(recognition.stringIndex, recognition.fret) : startRecognition}><Volume2 /> {recognition && recognitionAnswer === null ? 'Replay guitar' : recognition ? 'Play next tone' : 'Play first tone'}</button>
            <div className="recognition-answer"><button disabled={!recognition || recognitionAnswer !== null} onClick={() => answerRecognition(true)}>A</button><button disabled={!recognition || recognitionAnswer !== null} onClick={() => answerRecognition(false)}>Not A</button></div>
            {recognitionAnswer !== null && recognition && <div className={`recognition-feedback${recognitionAnswer === recognition.isA ? ' correct' : ' incorrect'}`} aria-live="polite"><strong>{recognitionAnswer === recognition.isA ? 'Correct' : 'Not quite'}</strong><span>The note was {recognition.note}{recognition.octave}.</span><button onClick={() => void playGuitarPosition(recognition.stringIndex, recognition.fret)}>Replay</button></div>}
          </div>
        </section>

        <section className="ear-card note-quiz-card">
          <div className="ear-card-head"><span className="ear-card-icon"><BrainCircuit /></span><div><p className="field-label">Exercise 3</p><h2>Multi-note quiz</h2><p>Choose two or more notes. Fretbook’s adaptive model repeats notes you miss or recognize slowly.</p></div></div>

          <div className="quiz-config">
            <div className="quiz-config-head"><strong>Notes in this quiz</strong><span>{selectedNotes.length} selected</span></div>
            <div className="quiz-presets" aria-label="Quiz note presets"><button onClick={() => setQuizNotes(['C', 'A'])}>C + A</button><button onClick={() => setQuizNotes(defaultQuizNotes)}>Natural notes</button><button onClick={() => setQuizNotes([...EAR_NOTE_NAMES])}>All 12</button></div>
            <div className="quiz-note-picker" aria-label="Select quiz notes">{EAR_NOTE_NAMES.map(note => <button key={note} className={selectedNotes.includes(note) ? 'selected' : ''} aria-pressed={selectedNotes.includes(note)} aria-label={`${selectedNotes.includes(note) ? 'Remove' : 'Include'} ${note} ${selectedNotes.includes(note) ? 'from' : 'in'} quiz`} disabled={selectedNotes.includes(note) && selectedNotes.length <= 2} onClick={() => toggleQuizNote(note)}>{note}</button>)}</div>
          </div>

          <div className="quiz-stage">
            <button className="quiz-listen" disabled={Boolean(quizTone && quizAnswer === null && !quizReady)} onClick={quizTone && quizAnswer === null ? () => void playGuitarPosition(quizTone.stringIndex, quizTone.fret) : startQuiz}><Volume2 /> {quizTone && quizAnswer === null && !quizReady ? 'Loading guitar…' : quizTone && quizAnswer === null ? 'Replay guitar note' : quizTone ? 'Play next quiz note' : 'Play first quiz note'}</button>
            <div className="quiz-answer-grid" aria-label="Quiz answers">{selectedNotes.map(note => <button key={note} disabled={!quizTone || quizAnswer !== null || !quizReady} onClick={() => answerQuiz(note)}>{note}</button>)}</div>
            {quizTone && quizAnswer && <div className={`quiz-feedback${quizAnswer === quizTone.note ? ' correct' : ' incorrect'}`} aria-live="polite"><span className="feedback-icon">{quizAnswer === quizTone.note ? <Check /> : <X />}</span><div><strong>{quizAnswer === quizTone.note ? 'Correct' : `That was ${quizTone.note}`}</strong><small>{quizTone.note}{quizTone.octave} · {guitarStrings[quizTone.stringIndex]} string, fret {quizTone.fret}</small></div><button onClick={startQuiz}>Next note</button></div>}
          </div>

          <div className="learning-dashboard">
            <div className="learning-title"><div><BarChart3 /><span><strong>Your note model</strong><small>Updates after every quiz answer</small></span></div><em>Adaptive</em></div>
            <div className="learning-overview"><div><span>Questions</span><strong>{quizSummary.attempts}</strong></div><div><span>Accuracy</span><strong>{quizSummary.accuracy}%</strong></div><div><span>Avg. answer</span><strong>{quizSummary.averageMs ? `${(quizSummary.averageMs / 1000).toFixed(1)}s` : '—'}</strong></div><div><span>Mastered</span><strong>{quizSummary.mastered}/12</strong></div></div>
            <div className="learning-analysis"><BrainCircuit /><p><strong>Practice analysis</strong>{quizAnalysis}</p></div>
            <div className="note-stat-list">{selectedNotes.map(note => { const stat = learningModel.notes[note]; const mastery = Math.round(noteMastery(stat) * 100); return <div className="note-stat" key={note}><strong>{note}</strong><div><i style={{ width: `${mastery}%` }} /></div><span>{stat?.attempts ? `${Math.round(stat.correct / stat.attempts * 100)}% · ${(averageResponseMs(stat) / 1000).toFixed(1)}s` : 'New'}</span></div> })}</div>
          </div>
        </section>
      </main>

      <aside className="ear-routine-card">
        <div className="routine-heading"><div><p className="field-label">Today’s routine</p><h2>15 quiet minutes</h2></div><span>{streak} day streak</span></div>
        <div className="routine-progress"><div><i style={{ width: `${sessionProgress}%` }} /></div><strong>{sessionProgress}%</strong></div>
        <ol className="routine-list"><li><span>2 min</span><div><strong>Warm up</strong><small>Gentle hums and slow slides.</small></div></li><li><span>3 min</span><div><strong>Recall C</strong><small>Imagine, sing, then verify.</small></div></li><li><span>4 min</span><div><strong>Build C → A</strong><small>Minor third downward, then direct A.</small></div></li><li><span>3 min</span><div><strong>Recognize A</strong><small>Use Exercise 2 for ten tones.</small></div></li><li><span>3 min</span><div><strong>Cold prompts</strong><small>Use Exercise 1 for ten attempts.</small></div></li></ol>
        <div className="ear-stats"><div><span>Production</span><strong>{today.productionWithin35}/{today.productionAttempts}</strong><small>{productionAccuracy}% within ±35¢</small></div><div><span>Recognition</span><strong>{today.recognitionCorrect}/{today.recognitionAttempts}</strong><small>{recognitionAccuracy}% correct</small></div></div>
        <div className="ear-milestone"><strong>When to add another note</strong><p>Reach 8/10 recognition and 7/10 productions within ±35 cents on three practice days.</p></div>
        <button className="reset-ear-day" onClick={() => setProgress(current => ({ ...current, [todayKey]: emptyDay() }))}><RefreshCw /> Reset today’s counters</button>
      </aside>
    </div>
  </div>
}
