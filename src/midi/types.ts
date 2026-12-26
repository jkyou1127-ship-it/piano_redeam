export interface Note {
  midi: number
  /** 초 단위 (템포 변화 반영) */
  start: number
  end: number
  /** 서스테인 페달까지 반영한 실제 소리 끝 */
  soundEnd: number
  /** 0..1 */
  vel: number
  track: number
}

export interface Track {
  name: string
  channel: number
  program: number
  drum: boolean
  noteCount: number
  low: number
  high: number
  hand: 'R' | 'L' | null
}

export interface TempoPoint { tick: number; time: number; bpm: number }
export interface Beat { time: number; down: boolean }

export interface Song {
  title: string
  format: number
  duration: number
  /** start 오름차순 */
  notes: Note[]
  tracks: Track[]
  tempos: TempoPoint[]
  beats: Beat[]
  /** 치명적이지 않은 문제(손상된 트랙 등) */
  warnings: string[]
}

/** 트랙 역할: 내가 연주 / 자동 반주 / 끔 */
export type Role = 'play' | 'auto' | 'off'
