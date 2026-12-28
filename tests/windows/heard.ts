import { makeEpub } from '@yuibook/importer/testing'
import { waveOf, wavOf } from '../../apps/web/src/testing/narrate.ts'
import { file } from '../files/rain.ts'
import { type Device, expect } from './world.ts'

/** 一本十句的书，和它配套的歌词、录音。时间都知道，能核对放到了哪里 */
export const LINES = ['一　朝の駅', '朝の駅に人はいない。', '冷たい雨が窓を叩く。', '時計の針が静かに進む。', '赤い傘が遠くに見えた。', '二　夜の町', '夜の町に灯がともる。', '黒い猫が屋根を渡る。', '川の水が低く歌う。', '最後の列車が出ていく。']
/** 每句隔这么久，第一句从 0.5 秒开始 */
export const STEP = 1.6
export const from = (n: number) => 0.5 + n * STEP
export const book = () =>
  makeEpub({
    title: '音の本',
    author: '某人',
    nav: [
      [LINES[0] ?? '', 'p1.xhtml'],
      [LINES[5] ?? '', 'p2.xhtml'],
    ],
    images: {},
    pages: [0, 5].map(
      (at) =>
        `<h2>${LINES[at]}</h2>${LINES.slice(at + 1, at + 5)
          .map((l) => `<p>　${l}</p>`)
          .join('')}`,
    ),
  })
export const lyrics = () => ({ name: 'my.lrc', mimeType: '', buffer: Buffer.from(LINES.map((line, i) => `[00:${from(i).toFixed(2).padStart(5, '0')}]${line}`).join('\n')) })
/** 听不见的录音。不能改成静音播放：静音的页面 Chromium 不交给系统的媒体控制 */
export const sound = async (seconds: number) => ({ name: 'my.wav', mimeType: 'audio/wav', buffer: Buffer.from(await wavOf(waveOf([], seconds).map((n) => n / 10)).arrayBuffer()) })

export async function withSound({ app }: Device, seconds: number | string = 20, lines = lyrics()) {
  await app.openImport.click()
  await app.importing.file.setInputFiles(file(book()))
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await app.reader.openSound()
  await app.reader.sound.upload.click()
  await app.recording.sound.setInputFiles(typeof seconds === 'string' ? seconds : await sound(seconds))
  await app.recording.lyrics.setInputFiles(lines)
  await expect(app.recording.status).toContainText('10 句中已有 10 句')
  await app.recording.submit.click()
  await expect(app.recording.dialog).toBeHidden()
  return (await app.reader.root.getAttribute('data-id')) ?? ''
}
