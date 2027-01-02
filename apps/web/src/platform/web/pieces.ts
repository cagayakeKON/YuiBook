/** 从录音里切出一小段。由 engine 的切分代码实现，playing 是切出来直接播放的 */
interface Cutter {
  /** at 是切出来的第一个音在录音的第几秒。next 是后面从第几秒接着，null 是到头了 */
  cut(from: number, to: number, playing?: boolean): Promise<{ sound: Blob; at: number; next: number | null }>
}
export type OpenSound = (file: Blob) => Promise<Cutter>
/** 一个可以交给播放器的地址。at 是它的开头在录音的第几秒 */
export interface Place {
  source: string
  at: number
  next?: number | null
}

/** 往回留两分钟。跳回前几句、单句循环都不用重新切 */
const BACK = 120
/** 往后切十分钟。128 kbps 的录音约 10 MB */
const AHEAD = 600

/** 整份录音放不了时，切成小段放。只留正在放的和备好的下一段 */
export function createPieces(file: Blob, open: OpenSound) {
  let cutter: Promise<Cutter> | undefined
  let ready: Place[] = []
  let coming: { from: number; piece: Promise<Place> } | undefined
  let closed = false
  async function make(from: number): Promise<Place> {
    cutter ??= open(file)
    const { sound, at, next } = await (await cutter).cut(Math.max(0, from - BACK), from + AHEAD, true)
    const piece = { source: URL.createObjectURL(sound), at, next }
    if (closed) URL.revokeObjectURL(piece.source)
    else ready.push(piece)
    return piece
  }
  return {
    /** 有这一秒的那一段。已经切好的马上给，不隔一拍 */
    at(second: number): Place | Promise<Place> {
      const here = ready.find((p) => second >= p.at && (typeof p.next !== 'number' || second < p.next))
      if (here) return here
      if (coming?.from === second) return coming.piece
      const mine = {
        from: second,
        piece: make(second).finally(() => {
          if (coming === mine) coming = undefined
        }),
      }
      coming = mine
      return mine.piece
    },
    /** 已经换成这一段了，别的放掉。不写就全部放掉 */
    keep(piece?: Place) {
      closed = !piece
      for (const p of ready) if (p !== piece) URL.revokeObjectURL(p.source)
      ready = ready.filter((p) => p === piece)
    },
  }
}
