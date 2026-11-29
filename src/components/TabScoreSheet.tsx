import { Trash2 } from 'lucide-react'
import { TAB_STRINGS, tabNoteName, tabStepBeats, timeSignatureDetails, type TabBar, type TabStep, type TabTimeSignature } from '../music/tabEditor'

export type TabDisplayMode = 'tab' | 'notation'

type Props = {
  bars: TabBar[]
  steps: TabStep[]
  timeSignature: TabTimeSignature
  displayMode: TabDisplayMode
  selectedStep: number
  activeStep: number
  bpm: number
  selectedBarId: string
  onSelect: (index: number, barId: string) => void
  onSelectBar: (barId: string) => void
  onDeleteBar: (barId: string) => void
}

const SHARP_PITCHES = new Set([1, 3, 6, 8, 10])
const LETTER_INDEX: Record<string, number> = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 }

function notationY(stringIndex: number, fret: number) {
  const writtenMidi = TAB_STRINGS[stringIndex].midi + fret + 12
  const note = tabNoteName(stringIndex, fret)
  const octave = Math.floor(writtenMidi / 12) - 1
  const referenceE4 = 4 * 7 + LETTER_INDEX.E
  return 106 - (octave * 7 + LETTER_INDEX[note[0]] - referenceE4) * 6
}

function ledgerLines(y: number) {
  const lines: number[] = []
  if (y > 106) for (let line = 118; line <= y + 1; line += 12) lines.push(line)
  if (y < 58) for (let line = 46; line >= y - 1; line -= 12) lines.push(line)
  return lines
}

function NoteGlyph({ stringIndex, fret, step, x }: { stringIndex: number; fret: number; step: TabStep; x: number }) {
  const y = notationY(stringIndex, fret)
  const open = step.duration >= 2
  const whole = step.duration === 4
  const flags = step.duration <= .25 ? 2 : step.duration <= .5 ? 1 : 0
  const pitch = (TAB_STRINGS[stringIndex].midi + fret) % 12
  return <g>
    {ledgerLines(y).map(line => <line key={line} x1={x - 10} x2={x + 10} y1={line} y2={line} className="ledger-line" />)}
    {SHARP_PITCHES.has(pitch) && <text x={x - 14} y={y + 5} className="score-accidental">♯</text>}
    <ellipse cx={x} cy={y} rx="7" ry="4.8" className={open ? 'note-head open' : 'note-head'} transform={`rotate(-16 ${x} ${y})`} />
    {!whole && <line x1={x + 6} x2={x + 6} y1={y} y2={y - 34} className="note-stem" />}
    {flags > 0 && <path d={`M ${x + 6} ${y - 34} q 18 7 8 20`} className="note-flag" />}
    {flags > 1 && <path d={`M ${x + 6} ${y - 26} q 17 7 8 18`} className="note-flag" />}
    {step.triplet && <text x={x - 3} y={Math.max(22, y - 40)} className="tuplet-mark">3</text>}
  </g>
}

export function TabScoreSheet({ bars, steps, timeSignature, displayMode, selectedStep, activeStep, bpm, selectedBarId, onSelect, onSelectBar, onDeleteBar }: Props) {
  const signature = timeSignatureDetails(timeSignature)
  const capacity = signature.numerator * (4 / signature.denominator)
  const measures = bars.map((bar, barIndex) => {
    let duration = 0
    const events = steps.flatMap((step, index) => {
      if (step.barId !== bar.id) return []
      const beats = tabStepBeats(step)
      const event = { step, index, start: duration, beats }
      duration += beats
      return [event]
    })
    return { bar, number: barIndex + 1, duration, events }
  })

  return <div className={`score-paper ${displayMode}`} data-view={displayMode}>
    <div className="score-tempo-mark">♩ = {bpm}</div>
    <div className="score-measures">
      {!bars.length && <div className="no-score-bars"><strong>No bars yet</strong><span>Use “Add bar” to begin the score.</span></div>}
      {measures.map(measure => {
        const visualCapacity = Math.max(capacity, measure.duration)
        return <div className={`score-measure ${displayMode}${selectedBarId === measure.bar.id ? ' selected-bar' : ''}`} key={measure.bar.id}>
        <button className="delete-score-bar" aria-label={`Delete bar ${measure.number}`} title="Delete this bar" onClick={() => onDeleteBar(measure.bar.id)}><Trash2 /></button>
        <svg viewBox="0 0 300 164" role="img" aria-label={`Measure ${measure.number}, ${displayMode === 'tab' ? 'tablature' : 'standard notation'}`}>
          <text x="8" y="17" className="measure-number">{measure.number}</text>
          {displayMode === 'tab' ? <>
            {Array.from({ length: 6 }, (_, line) => <line key={line} x1="18" x2="282" y1={43 + line * 19} y2={43 + line * 19} className="tab-staff-line" />)}
            <text x="3" y="82" className="tab-clef">T</text><text x="3" y="97" className="tab-clef">A</text><text x="3" y="112" className="tab-clef">B</text>
            {measure.number === 1 && <><text x="25" y="76" className="time-signature">{signature.numerator}</text><text x="25" y="107" className="time-signature">{signature.denominator}</text></>}
            {measure.events.map(event => {
              const x = 54 + (event.start / visualCapacity) * 216
              const frets = event.step.frets.map((fret, stringIndex) => ({ fret, stringIndex })).filter(item => item.fret !== null)
              return <g key={event.step.id} className={activeStep === event.index ? 'score-event-playing' : ''}>
                {frets.length ? frets.map(({ fret, stringIndex }) => <text key={stringIndex} x={x} y={48 + (5 - stringIndex) * 19} className="tab-fret-number">{fret}</text>) : <text x={x} y="101" className="empty-position">·</text>}
                {event.step.triplet && <text x={x - 3} y="28" className="tuplet-mark">3</text>}
              </g>
            })}
          </> : <>
            {Array.from({ length: 5 }, (_, line) => <line key={line} x1="18" x2="282" y1={58 + line * 12} y2={58 + line * 12} className="music-staff-line" />)}
            <text x="20" y="103" className="treble-clef">𝄞</text>
            {measure.number === 1 && <><text x="54" y="79" className="time-signature">{signature.numerator}</text><text x="54" y="104" className="time-signature">{signature.denominator}</text></>}
            {measure.events.map(event => {
              const x = 82 + (event.start / visualCapacity) * 188
              const notes = event.step.frets.map((fret, stringIndex) => ({ fret, stringIndex })).filter(item => item.fret !== null) as { fret: number; stringIndex: number }[]
              return <g key={event.step.id} className={activeStep === event.index ? 'score-event-playing' : ''}>
                {notes.length ? notes.map(note => <NoteGlyph key={note.stringIndex} {...note} step={event.step} x={x} />) : <text x={x - 7} y="91" className="rest-mark">𝄽</text>}
              </g>
            })}
          </>}
          <line x1="282" x2="282" y1={displayMode === 'tab' ? 43 : 58} y2={displayMode === 'tab' ? 138 : 106} className="bar-line" />
        </svg>
        {!measure.events.length && <button className="empty-score-bar" onClick={() => onSelectBar(measure.bar.id)} aria-label={`Select empty bar ${measure.number}`}><span>Empty bar</span><small>Select it, then choose a fret</small></button>}
        {measure.events.map(event => {
          const offset = displayMode === 'tab' ? 54 : 82
          const width = displayMode === 'tab' ? 216 : 188
          const left = offset + (event.start / visualCapacity) * width
          const eventWidth = Math.max(24, event.beats / visualCapacity * width)
          return <button
            key={event.step.id}
            className={`score-position${selectedStep === event.index ? ' selected' : ''}${activeStep === event.index ? ' playing' : ''}`}
            style={{ left: `${left / 3}%`, width: `${Math.min(eventWidth, 62) / 3}%` }}
            aria-label={`Select score position ${event.index + 1}`}
            onClick={() => onSelect(event.index, measure.bar.id)}
          />
        })}
      </div>})}
    </div>
  </div>
}
