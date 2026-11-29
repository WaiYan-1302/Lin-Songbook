import { describe, expect, it } from 'vitest'
import { centsFromTarget, createEarPrompt, createRecognitionPrompt, localDateKey } from '../music/earTraining'

describe('ear training exercises', () => {
  it('builds the requested A and C voice-range prompts', () => {
    expect(createEarPrompt('lower')).toMatchObject({ note: 'A', octave: 3, frequency: 220 })
    expect(createEarPrompt('higher', true, () => 0)).toMatchObject({ note: 'C', octave: 5 })
  })

  it('generates both A targets and nearby distractors', () => {
    expect(createRecognitionPrompt(() => 0)).toMatchObject({ note: 'A', octave: 3, isA: true, waveform: 'sine' })
    expect(createRecognitionPrompt(() => .75)).toMatchObject({ note: 'B', octave: 5, isA: false, waveform: 'triangle' })
  })

  it('measures vocal error in cents and stores local dates predictably', () => {
    expect(centsFromTarget(440, 440)).toBe(0)
    expect(centsFromTarget(466.1637615, 440)).toBeCloseTo(100, 4)
    expect(localDateKey(new Date(2026, 10, 29))).toBe('2026-11-29')
  })
})
