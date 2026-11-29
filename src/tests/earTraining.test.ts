import { describe, expect, it } from 'vitest'
import { centsFromTarget, chooseAdaptiveNote, createEarPrompt, createGuitarTone, createRecognitionPrompt, guitarPositionForMidi, localDateKey, noteMastery, noteWeakness } from '../music/earTraining'

describe('ear training exercises', () => {
  it('builds the requested A and C voice-range prompts', () => {
    expect(createEarPrompt('lower')).toMatchObject({ note: 'A', octave: 3, frequency: 220 })
    expect(createEarPrompt('higher', true, () => 0)).toMatchObject({ note: 'C', octave: 5 })
  })

  it('generates both A targets and nearby distractors', () => {
    expect(createRecognitionPrompt(() => 0)).toMatchObject({ note: 'A', isA: true, stringIndex: 0, fret: 5 })
    expect(createRecognitionPrompt(() => .75)).toMatchObject({ note: 'B', isA: false })
  })

  it('maps quiz notes to playable recorded-guitar positions', () => {
    expect(createGuitarTone('A', () => 0)).toMatchObject({ note: 'A', octave: 2, stringIndex: 0, fret: 5, midi: 45 })
    expect(guitarPositionForMidi(69)).toEqual({ stringIndex: 5, fret: 5 })
  })

  it('weights unseen or weak notes more heavily in the adaptive quiz', () => {
    const strong = { attempts: 10, correct: 10, totalResponseMs: 10_000, lastSeen: Date.now(), streak: 10 }
    expect(noteMastery(strong)).toBeGreaterThan(.8)
    expect(noteWeakness(undefined)).toBeGreaterThan(noteWeakness(strong))
    expect(chooseAdaptiveNote(['C', 'D'], { C: strong }, () => .9)).toBe('D')
  })

  it('measures vocal error in cents and stores local dates predictably', () => {
    expect(centsFromTarget(440, 440)).toBe(0)
    expect(centsFromTarget(466.1637615, 440)).toBeCloseTo(100, 4)
    expect(localDateKey(new Date(2026, 10, 29))).toBe('2026-11-29')
  })
})
