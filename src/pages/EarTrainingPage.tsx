import { Check, Ear, Mic, MicOff, RefreshCw, ShieldCheck, Target, Volume2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createAudioContext } from '../audio/audioContext'
import { describePitch, detectPitch } from '../audio/pitchDetection'
import { centsFromTarget, createEarPrompt, createRecognitionPrompt, localDateKey, VOICE_RANGES, type EarPrompt, type RecognitionPrompt, type VoiceRange } from '../music/earTraining'
import { noteFrequency } from '../music/guitarTunings'

type ListeningState = 'idle' | 'requesting' | 'listening' | 'error'
type DayProgress = { productionAttempts: number; productionWithin35: number; recognitionAttempts: number; recognitionCorrect: number }
type Progress = Record<string, DayProgress>
type ProductionResult = { note: string; octave: number; frequency: number; cents: number; success: boolean }

const progressKey = 'fv:ear-training-progress'
const emptyDay = (): DayProgress => ({ productionAttempts: 0, productionWithin35: 0, recognitionAttempts: 0, recognitionCorrect: 0 })

function readProgress(): Progress {
  try { return JSON.parse(localStorage.getItem(progressKey) || '{}') as Progress }
  catch { return {} }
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
  const streamRef = useRef<MediaStream | null>(null)
  const contextRef = useRef<AudioContext | null>(null)
  const frameRef = useRef(0)
  const todayKey = localDateKey()
  const today = progress[todayKey] ?? emptyDay()

  useEffect(() => { localStorage.setItem(progressKey, JSON.stringify(progress)) }, [progress])
  useEffect(() => { localStorage.setItem('fv:ear-training-range', range) }, [range])

  const stopListening = useCallback(() => {
    cancelAnimationFrame(frameRef.current)
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
    if (contextRef.current && contextRef.current.state !== 'closed') void contextRef.current.close()
    contextRef.current = null
    setListeningState('idle')
    setSignal(0)
  }, [])
  useEffect(() => stopListening, [stopListening])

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

  const playTone = async (frequency: number, waveform: OscillatorType = 'sine') => {
    try {
      const context = createAudioContext({ latencyHint: 'interactive' })
      await context.resume()
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = waveform
      oscillator.frequency.value = frequency
      gain.gain.setValueAtTime(.0001, context.currentTime)
      gain.gain.exponentialRampToValueAtTime(.18, context.currentTime + .03)
      gain.gain.setValueAtTime(.18, context.currentTime + .8)
      gain.gain.exponentialRampToValueAtTime(.0001, context.currentTime + 1)
      oscillator.connect(gain).connect(context.destination)
      oscillator.start()
      oscillator.stop(context.currentTime + 1.02)
      oscillator.onended = () => void context.close()
    } catch {
      setError('Web Audio is unavailable in this browser. Try a current browser with audio enabled.')
    }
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
    void playTone(next.frequency, next.waveform)
  }

  const answerRecognition = (answer: boolean) => {
    if (!recognition || recognitionAnswer !== null) return
    setRecognitionAnswer(answer)
    updateProgress('recognition', answer === recognition.isA)
  }

  const productionAccuracy = today.productionAttempts ? Math.round(today.productionWithin35 / today.productionAttempts * 100) : 0
  const recognitionAccuracy = today.recognitionAttempts ? Math.round(today.recognitionCorrect / today.recognitionAttempts * 100) : 0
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
    <div className="page-title-row"><div><p className="eyebrow">Pitch memory and voice</p><h1>Ear training</h1><p>Use your familiar C as an internal anchor, learn to produce A on request, and verify only after your first clean attempt.</p></div><div className="ear-privacy"><ShieldCheck /><span>Microphone audio stays on this device</span></div></div>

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
            {recallMode === 'bridge' && target.note === 'A' && !productionResult && <button className="anchor-button" onClick={() => void playTone(noteFrequency('C', VOICE_RANGES[range].cOctave))}><Volume2 /> Play C anchor</button>}
          </div>

          {!productionResult ? <div className="production-capture">
            <div className="capture-status"><span className={`capture-dot${candidateFrequency ? ' ready' : ''}`} /><strong>{candidateFrequency ? 'Pitch captured—check when ready' : listeningState === 'listening' ? 'Listening for one steady hum…' : 'Start listening, then hum once'}</strong><div className="capture-signal"><i style={{ width: `${signal * 100}%` }} /></div></div>
            <div className="ear-actions"><button className={`button${listeningState === 'listening' ? ' listening' : ''}`} disabled={listeningState === 'requesting'} onClick={listeningState === 'listening' ? stopListening : startListening}>{listeningState === 'listening' ? <><MicOff /> Stop microphone</> : <><Mic /> {listeningState === 'requesting' ? 'Requesting…' : 'Start listening'}</>}</button><button className="button primary" disabled={!candidateFrequency} onClick={checkProduction}><Check /> Check attempt</button></div>
          </div> : <div className="production-feedback" aria-live="polite">
            <span className="feedback-icon">{productionResult.success ? <Check /> : <X />}</span>
            <div><strong>{productionResult.success ? 'On target' : `${Math.abs(productionResult.cents).toFixed(0)} cents ${productionResult.cents < 0 ? 'flat' : 'sharp'}`}</strong><p>You sang {productionResult.note}{productionResult.octave} at {productionResult.frequency.toFixed(1)} Hz.</p></div>
            <div className="ear-actions"><button className="button" onClick={() => void playTone(target.frequency)}><Volume2 /> Hear target</button><button className="button primary" onClick={() => nextProduction()}><RefreshCw /> Next prompt</button></div>
          </div>}
          {error && <p className="ear-error" role="alert">{error}</p>}
        </section>

        <section className="ear-card recognition-card">
          <div className="ear-card-head"><span className="ear-card-icon"><Ear /></span><div><p className="field-label">Exercise 2</p><h2>Is this A?</h2><p>Identify A among nearby notes across several octaves and two tone colors.</p></div></div>
          <div className="recognition-stage">
            <button className="recognition-play" onClick={recognition && recognitionAnswer === null ? () => void playTone(recognition.frequency, recognition.waveform) : startRecognition}><Volume2 /> {recognition && recognitionAnswer === null ? 'Replay tone' : recognition ? 'Play next tone' : 'Play first tone'}</button>
            <div className="recognition-answer"><button disabled={!recognition || recognitionAnswer !== null} onClick={() => answerRecognition(true)}>A</button><button disabled={!recognition || recognitionAnswer !== null} onClick={() => answerRecognition(false)}>Not A</button></div>
            {recognitionAnswer !== null && recognition && <div className={`recognition-feedback${recognitionAnswer === recognition.isA ? ' correct' : ' incorrect'}`} aria-live="polite"><strong>{recognitionAnswer === recognition.isA ? 'Correct' : 'Not quite'}</strong><span>The tone was {recognition.note}{recognition.octave}.</span><button onClick={() => void playTone(recognition.frequency, recognition.waveform)}>Replay</button></div>}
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
