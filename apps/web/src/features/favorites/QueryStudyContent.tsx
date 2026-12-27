import { styled } from '@mui/material/styles'
import { favoriteRecord, wordClass } from '@yuibook/shared'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { favoriteView, useData } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { role, typeSize, wordColors } from '../../theme/index.ts'
import { useMenu } from '../../ui/index.ts'
import { FollowUps, type PhoneTextProps } from '../lookup/index.ts'
import { Heading } from './Detail.tsx'
import { Excerpt } from './Excerpt.tsx'
import { Noting } from './Noting.tsx'
import { useWordPlaces, WordPlaces } from './WordPlaces.tsx'
import { WordStudy } from './WordStudy.tsx'

const Content = styled('div')({
  ...wordColors(),
  '& > h2': { fontSize: typeSize.body, fontWeight: 600, margin: '20px 0 10px', color: role('on-surface') },
})
/** 只提供学习内容。查询页负责返回、收藏、语言、搜索、加载与出错，收藏页负责列表翻页。 */
export function QueryStudyContent({ result: r, study, children, wide }: PhoneTextProps) {
  const { t } = useTranslation('favorites')
  const library = useData((s) => s.library)
  const records = useData((s) => s.records)
  const saved = records.favorites.get(r.draft.id)
  const form = useMenu()
  const v = useMemo(() => {
    // 仅读取草稿的展示数据。已收藏同名词也要优先使用本次查询的来源和解释语言。
    const record = favoriteRecord.parse({ ...r.draft, createdAt: 1, updatedAt: 1, tags: saved?.tags ?? [] })
    const view = favoriteView({ library, records }, record)
    return {
      ...view,
      text: r.query,
      meaning: r.meaning,
      reading: r.reading || view.reading,
      detail: r.note,
      unusual: r.unusual ?? view.unusual,
      // 独立查询的例句放在释义组，避免将第一条例句显示成书摘。
      ...(!view.place && r.ref.type === 'free' ? { sentence: '', line: [], translation: '' } : {}),
    }
  }, [library, records, r, saved])
  const word = r.kind === 'word'
  const encounters = useWordPlaces(v, word)
  const shown = encounters.shown
  const places = word ? <WordPlaces v={v} view={encounters} /> : null
  const notes = saved || v.notesDiffer ? <Noting v={saved ? { ...v, record: saved } : v} phoneStudy places={places} /> : places
  if (wide)
    return (
      <Content>
        {shown.sentence && (
          <div data-testid={ids.lookup.place}>
            <Excerpt v={shown} phoneStudy onForm={form.open} />
          </div>
        )}
        {places}
        <WordStudy v={v} shown={shown} study={study} formMenu={form} wide />
      </Content>
    )
  if (r.kind === 'sentence')
    return (
      <Content>
        {children}
        {notes}
        <h2>{t('study.ask')}</h2>
        <FollowUps inline r={r} />
      </Content>
    )
  return (
    <Content data-class={v.kind === 'word' ? wordClass(v.record) : undefined}>
      <Heading v={shown} phoneStudy query />
      {shown.sentence && (
        <div data-testid={ids.lookup.place}>
          <Excerpt v={shown} phoneStudy onForm={form.open} />
        </div>
      )}
      {notes}
      {study ? (
        <WordStudy v={v} shown={shown} formMenu={form} study={study}>
          {children}
        </WordStudy>
      ) : (
        children
      )}
    </Content>
  )
}
