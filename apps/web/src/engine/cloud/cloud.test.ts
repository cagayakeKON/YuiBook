import 'fake-indexeddb/auto'
import type { BookRecord } from '@yuibook/shared'
import { beforeEach, describe, expect, test } from 'vitest'
import { type BookInCloud, useCloud, useSync } from '../../data/sync/index.ts'
import { queue } from '../queue/index.ts'
import { awayOf, registerCloud, startCloudWork, startDownload } from './index.ts'

const MB = 1024 * 1024
const book = (audio: string | null = 'audio/a.m4b') => ({ id: 'rain', record: { audio: audio && { id: 'a', file: audio } } as unknown as BookRecord })
const inCloud = (away: Record<string, number>): BookInCloud => ({ size: 999, away: new Map(Object.entries(away).map(([path, size]) => [`books/rain/${path}`, size])) })

describe('书架上说什么还在云端', () => {
  test('现在用的录音没有下载：说录音，大小把别的也算上', () => {
    expect(awayOf(book(), inCloud({ 'audio/a.m4b': 300 * MB, 'speech/s1.mp3': MB }))).toEqual({ kind: 'audio', bytes: 301 * MB })
  })
  test('都在这台设备上、云端没有这本书：什么都不说', () => {
    expect(awayOf(book(), inCloud({}))).toBeNull()
    expect(awayOf(book(), undefined)).toBeNull()
  })
  test('换掉的旧录音、几句朗读、还没拿来的正文：不说，用到时自己会拿', () => {
    expect(awayOf(book(), inCloud({ 'audio/old.m4b': 300 * MB }))).toBeNull()
    expect(awayOf(book(null), inCloud({ 'speech/s1.mp3': MB, 'text/c001.json': MB }))).toBeNull()
  })
  test('整章的朗读有很多：说朗读', () => {
    expect(awayOf(book(null), inCloud({ 'speech/a.mp3': 3 * MB, 'speech/b.mp3': 3 * MB }))).toEqual({ kind: 'speech', bytes: 6 * MB })
  })
})

describe('自己排队', () => {
  const states = () => Object.fromEntries(Object.values(queue.jobs.getState()).map((j) => [j.id, [j.state, j.error]]))
  beforeEach(async () => {
    registerCloud()
    await queue.start()
    startCloudWork()
  })
  test('有大的录音就自己排上去；没有登录时停下来等，登录好、同步过一遍就接着做', async () => {
    useCloud.setState({ big: new Map([['rain', 300 * MB]]) })
    await expect.poll(states).toEqual({ 'upload/rain': ['paused', 'cloud.signedOut'] })
    startDownload('snow')
    await expect.poll(states).toEqual({ 'upload/rain': ['paused', 'cloud.signedOut'], 'download/snow': ['paused', 'cloud.signedOut'] })
    // 自己暂停的不替用户开
    queue.pause('download/snow')
    const seen: string[] = []
    const off = queue.jobs.subscribe((jobs) => {
      for (const j of Object.values(jobs)) if (j.state === 'running') seen.push(j.id)
    })
    useSync.setState({ at: Date.now() })
    await expect.poll(states).toEqual({ 'upload/rain': ['paused', 'cloud.signedOut'], 'download/snow': ['paused', null] })
    off()
    expect(new Set(seen)).toEqual(new Set(['upload/rain']))
  })
})
