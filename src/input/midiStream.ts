export type MidiMessage =
  | { type: 'on'; midi: number; vel: number }
  | { type: 'off'; midi: number }
  | { type: 'pedal'; down: boolean }

/** 원시 MIDI 바이트 스트림 → 메시지. 여러 메시지가 붙거나 쪼개져 와도, 러닝 스테이터스여도 처리한다. */
export class MidiStreamParser {
  private status = 0
  private data: number[] = []
  private sysex = false

  constructor(private emit: (m: MidiMessage) => void) {}

  push(bytes: ArrayLike<number>) {
    for (let i = 0; i < bytes.length; i++) this.byte(bytes[i] & 0xff)
  }

  private byte(b: number) {
    if (b >= 0xf8) return // 실시간 메시지(클럭, 액티브 센싱)는 어디든 끼어들 수 있다
    if (b >= 0x80) {
      this.sysex = b === 0xf0
      this.status = b < 0xf0 ? b : 0
      this.data = []
      return
    }
    if (this.sysex || !this.status) return
    this.data.push(b)
    const kind = this.status & 0xf0
    if (this.data.length < (kind === 0xc0 || kind === 0xd0 ? 1 : 2)) return
    const [d1, d2] = this.data
    this.data = []
    if (kind === 0x90 && d2 > 0) this.emit({ type: 'on', midi: d1, vel: d2 / 127 })
    else if (kind === 0x80 || kind === 0x90) this.emit({ type: 'off', midi: d1 })
    else if (kind === 0xb0 && d1 === 64) this.emit({ type: 'pedal', down: d2 >= 64 })
    else if (kind === 0xb0 && (d1 === 123 || d1 === 120)) this.emit({ type: 'pedal', down: false })
  }
}
