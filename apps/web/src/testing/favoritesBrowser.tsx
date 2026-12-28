import { favoriteRecord } from '@yuibook/shared'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Providers } from '../app/Providers.tsx'
import { dataStore } from '../data/index.ts'
import { FavoritesPage } from '../features/favorites/index.ts'
import { startI18n } from '../i18n/index.ts'

/** 与正式页面共用查询、排序、分组与滚动逻辑。只向当前测试标签页的内存写入。 */
export async function mountFavorites(mixed = false, flagged: number[] = []) {
  await startI18n('zh-Hans')
  const root = document.getElementById('root')
  if (!root) throw new Error('root')
  root.style.height = '100dvh'
  dataStore.write(
    Array.from({ length: 100 }, (_, n) => {
      const id = `group-${n}`
      return { collection: 'tags', id, record: { id, v: 1, updatedAt: 1, name: `分组${n + 1}`, order: n } }
    }),
  )
  dataStore.write(
    Array.from({ length: 10000 }, (_, i) => {
      const id = `entry-${i}`
      const text = `見本${i + 1}`
      return {
        collection: 'favorites',
        id,
        record: favoriteRecord.parse({
          id,
          text,
          kind: mixed && i % 5 === 1 ? 'sentence' : mixed && i % 5 === 2 ? 'grammar' : 'word',
          lang: 'ja',
          ...(flagged.includes(i) && { review: true }),
          reading: 'みほん',
          tags: [`group-${i % 100}`],
          meaning: '范例'.repeat(1 + (i % 25)),
          source: { from: 'own' },
          ...(mixed && { otherSources: [{ source: { from: 'lookup' }, explainLang: 'en', meaning: 'extra-context-' + (i + 1) + '!' }] }),
          sentence: i % 3 ? { text: `これは${text}です。`, translation: '这是例子。' } : null,
          updatedAt: 1,
          createdAt: 10000 - i,
        }),
      }
    }),
  )
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <Providers>
          <FavoritesPage />
        </Providers>
      ),
    },
  ])
  createRoot(root).render(<RouterProvider router={router} />)
}
