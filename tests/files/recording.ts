import { randomBytes } from 'node:crypto'
import { narrate, waveOf, wavOf } from '../../apps/web/src/testing/narrate.ts'

/** 示例书《羅生門》的六句 */
const RASHO = [
  'ある日の暮方の事である。',
  '一人の下人が、羅生門の下で雨やみを待っていた。',
  '広い門の下には、この男のほかに誰もいない。',
  'ただ、所々丹塗の剥げた、大きな円柱に、蟋蟀が一匹とまっている。',
  '羅生門が、朱雀大路にある以上は、この男のほかにも、雨やみをする市女笠や揉烏帽子が、もう二三人はありそうなものである。',
  'それが、この男のほかには誰もいない。',
] as const

/** 假的录音，测试里的播放器当它有 60 秒。内容以 bad 开头的打不开，以 slow 开头的打开得慢 */
export const recording = (name = 'my.m4b', content = 'ok') => ({ name, mimeType: 'audio/mp4', buffer: Buffer.from(content) })
/** 大到要在后台任务里传的录音：分三份 */
export const large = (name = 'big.m4b', megabytes = 9) => ({ name, mimeType: 'audio/mp4', buffer: Buffer.concat([Buffer.from('ok'), randomBytes(megabytes * 1_000_000 - 2)]) })
/** 真的念出这几句的录音（用声音代替）：每句从第几秒开始，识别出来是什么字，都知道 */
export async function spoken(name = 'my.wav') {
  const { words, starts, end } = narrate(RASHO)
  return { file: { name, mimeType: 'audio/wav', buffer: Buffer.from(await wavOf(waveOf(words, Math.max(60, end))).arrayBuffer()) }, words, starts }
}
/** 每行隔 8 秒的歌词，和《羅生門》的录音是一套 */
export const lyrics = (lines: readonly string[] = RASHO, name = 'my.lrc') => ({ name, mimeType: '', buffer: Buffer.from(['[ti:羅生門]', ...lines.map((line, i) => `[00:${String(i * 8).padStart(2, '0')}.00]${line}`)].join('\n')) })
/** 去掉第 3 句 */
export const partly = () => lyrics(RASHO.filter((_, i) => i !== 2))
/** 第 2 行改了几个字 */
export const wrong = () => lyrics(RASHO.map((line, i) => (i === 1 ? '一人の下人が、門の下で雪を見ていた。' : line)))
