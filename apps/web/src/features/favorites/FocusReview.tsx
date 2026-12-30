import useMediaQuery from '@mui/material/useMediaQuery'
import { language } from '@yuibook/languages'
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type FavoriteView, nameHere, run, setWordReview } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { BookText, Button, FullPageDialog, Icon, IconButton, Leaving, Popup, Switch, useMenu, useToastPlace } from '../../ui/index.ts'
import { InlineText } from '../inline/index.ts'
import { SpeakWord, useWordFacts } from '../word/index.ts'
import { markedLine } from './markedLine.ts'
import { LISTED, ReviewEntry, ReviewOption, ReviewOptions, Screen, Study } from './reviewLook.ts'
import { type Choice, progress, type Round, roundSchema, startRound } from './round.ts'

const key = nameHere('yuibook.wordReview')
function follow(node: HTMLDivElement | null) {
  node?.scrollIntoView({ block: 'nearest' })
}

function load() {
  try {
    return roundSchema.safeParse(JSON.parse(localStorage.getItem(key) ?? 'null')).data ?? null
  } catch {
    return null
  }
}

function Options({ s, change }: { s: Round; change(next: Round): void }) {
  const { t } = useTranslation('favorites')
  const menu = useMenu()
  const title = t('practice.options')
  return (
    <>
      <IconButton testId={ids.favorites.reviewSettings} icon="gear" label={title} aria-expanded={!!menu.place} onClick={menu.open} />
      <Popup control={menu} label={title} testId={ids.favorites.reviewOptions} width={260}>
        <ReviewOptions>
          <h2>{t('practice.alwaysShow')}</h2>
          {(['reading', 'meaning'] as const).map((k) => (
            <ReviewOption key={k}>
              {t(`display.${k}`)}
              <Switch testId={k === 'reading' ? ids.favorites.reviewShowReading : ids.favorites.reviewShowMeaning} label={t(`display.${k}`)} checked={s[k]} onChange={(value) => change({ ...s, [k]: value })} />
            </ReviewOption>
          ))}
        </ReviewOptions>
      </Popup>
    </>
  )
}

function Card({ v, s, reveal }: { v: FavoriteView; s: Round; reveal: boolean }) {
  const { t } = useTranslation('favorites')
  const card = useRef<HTMLDivElement>(null)
  const lang = language(v.lang)
  const word = { lemma: v.text, reading: v.reading, pos: v.record.pos, type: v.record.type }
  const facts = useWordFacts(v.lang, word)
  const reading = v.reading || facts.reading
  const [said, say] = useState(false)
  const [oldReading, setReading] = useState(s.reading)
  const [oldMeaning, setMeaning] = useState(s.meaning)
  const [seen, show] = useState(false)
  if (oldReading !== s.reading) {
    setReading(s.reading)
    say(false)
  }
  if (oldMeaning !== s.meaning) {
    setMeaning(s.meaning)
    show(false)
  }
  return (
    <Study tabIndex={-1} ref={card} data-testid={ids.favorites.reviewCurrent} aria-live="polite">
      <div className="prompt">
        <div className="term">
          <BookText as="h2" lang={lang} data-long={lang.width(v.text) > 9 ? '' : undefined}>
            {v.text}
          </BookText>
          <SpeakWord testId={ids.favorites.itemSpeak} lang={v.lang} word={word} iconSize={24} />
        </div>
        {reading && reading !== v.text && (
          <div className="reading">
            {s.reading || said || reveal ? (
              <BookText lang={v.lang}>{reading}</BookText>
            ) : (
              <Button
                testId={ids.favorites.reviewReading}
                iconEnd="chevronDown"
                onClick={() => {
                  card.current?.focus({ preventScroll: true })
                  say(true)
                }}
              >
                {t('practice.reading')}
              </Button>
            )}
          </div>
        )}
        {v.sentence && (
          <figure>
            <blockquote>
              <BookText lang={v.lang}>
                <InlineText place={v.place} parts={markedLine(v)} />
              </BookText>
            </blockquote>
            {v.bookTitle && (
              <figcaption>
                <Icon name="book" size={17} />
                <BookText lang={v.book?.lang ?? v.lang}>{v.bookTitle}</BookText>
              </figcaption>
            )}
          </figure>
        )}
      </div>
      <div className="meaning">
        {s.meaning || seen || reveal ? (
          <span className="answer">{v.meaning || t('noMeaning')}</span>
        ) : (
          <Button
            testId={ids.favorites.reviewMeaning}
            icon="eye"
            onClick={() => {
              card.current?.focus({ preventScroll: true })
              show(true)
            }}
          >
            {t('practice.meaning')}
          </Button>
        )}
      </div>
    </Study>
  )
}

/** 提示放在“再练”“记住了”上面，不盖住它们。左边列着本轮单词时，对齐右边卡片的中间 */
function ToastRoom() {
  const listed = useMediaQuery(LISTED)
  useToastPlace('page-foot', listed ? Math.round(innerWidth / 2 + Math.min(320, Math.max(212, innerWidth * 0.23)) / 2) : undefined)
  return null
}

export function FocusReview({ shown, all, showEntry }: { shown: FavoriteView[]; all: FavoriteView[]; showEntry: boolean }) {
  const { t } = useTranslation('favorites')
  const [s, set] = useState(load)
  const [open, toggle] = useState(false)
  const [revealed, reveal] = useState('')
  const words = useMemo(() => new Map([...all, ...shown].filter((v) => v.kind === 'word').map((v) => [v.id, v])), [all, shown])
  const marked = useMemo(() => new Set([...words.values()].filter((v) => v.record.review).map((v) => v.id)), [words])
  const scope = useMemo(() => shown.filter((v) => marked.has(v.id)).map((v) => v.id), [shown, marked])
  const { index, left, last, known } = progress(s ?? startRound([]), marked)
  const v = s && words.get(s.queue[index] ?? '')
  function save(next: Round | null) {
    set(next)
    try {
      if (next) localStorage.setItem(key, JSON.stringify(next))
      else localStorage.removeItem(key)
    } catch {
      /* 存储空间不足时仍可完成本轮。 */
    }
  }
  function close() {
    toggle(false)
    if (!left.length) save(null)
  }
  function begin(next: Round) {
    save(next)
    reveal('')
    toggle(true)
  }
  function answer(choice: Choice) {
    if (!s || !v) return
    if (choice === 'known') run(setWordReview({ id: v.id, review: false }))
    reveal('')
    save({ ...s, answers: [...s.answers, { at: index, choice }] })
  }
  function undo() {
    if (!s || !last) return
    const previous = s.queue[last.at]
    if (previous && last.choice === 'known') run(setWordReview({ id: previous, review: true }))
    reveal('')
    save({ ...s, answers: s.answers.slice(0, -1) })
  }
  const resume = s && left.length > 0
  const position = v ? index + 1 : s?.queue.length
  return (
    <>
      {showEntry && (resume || scope.length > 0) && (
        <ReviewEntry>
          {scope.length > 0 && (
            <Button testId={ids.favorites.focusReview} onClick={() => begin(startRound(scope))}>
              {t('practice.start')} <small>{scope.length}</small>
            </Button>
          )}
          {resume && (
            <Button testId={ids.favorites.resumeReview} icon="play" onClick={() => begin(s)}>
              {t('practice.resume')} <small>{left.length}</small>
            </Button>
          )}
        </ReviewEntry>
      )}
      <Leaving>
        {open && s && (
          <FullPageDialog testId={ids.favorites.reviewPage} label={t('practice.start')} onClose={close}>
            <ToastRoom />
            <Screen
              tabIndex={-1}
              ref={(node) => {
                if (node && !node.contains(document.activeElement)) node.focus()
              }}
              onKeyDown={(e) => {
                if (!v || !e.currentTarget.contains(e.target as Node) || e.nativeEvent.isComposing || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable=true],[role=menu]'))) return
                if (![' ', '1', '2'].includes(e.key)) return
                e.preventDefault()
                if (e.repeat) return
                if (e.key === ' ') reveal(v.id)
                else answer(e.key === '1' ? 'again' : 'known')
              }}
            >
              <header>
                <IconButton testId={ids.favorites.reviewClose} icon="back" label={t('practice.close')} onClick={close} />
                <h1>{t('practice.start')}</h1>
                {v && (
                  <Button className="skip" testId={ids.favorites.reviewSkip} onClick={() => answer('skip')}>
                    {t('practice.skip')}
                  </Button>
                )}
                <IconButton testId={ids.favorites.reviewUndo} icon="restore" label={t('practice.undo')} disabled={!last || !words.has(s.queue[last.at] ?? '')} onClick={undo} />
                {v && (
                  <Options
                    s={s}
                    change={(next) => {
                      reveal('')
                      save(next)
                    }}
                  />
                )}
              </header>
              <article>
                <aside data-testid={ids.favorites.reviewQueue}>
                  <h2>{t('practice.queue')}</h2>
                  {s.queue.map((key, i) => {
                    const item = words.get(key)
                    return (
                      <div key={key} ref={index === i ? follow : null} aria-current={index === i} data-past={index < 0 || i < index ? '' : undefined}>
                        <small>{i + 1}</small>
                        {item ? <BookText lang={item.lang}>{item.text}</BookText> : '—'}
                        {item && !marked.has(key) && <Icon name="check" size={20} />}
                      </div>
                    )
                  })}
                </aside>
                <main>
                  <div className="progress">
                    {t('practice.round', { round: s.round })}
                    <progress aria-label={t('practice.queue')} value={position} max={s.queue.length} />
                    <span>
                      <b>{position}</b> / {s.queue.length}
                    </span>
                  </div>
                  {v ? (
                    <>
                      <Card key={v.id} v={v} s={s} reveal={revealed === v.id} />
                      <footer>
                        <Button variant="tonal" size="large" icon="retry" testId={ids.favorites.reviewAgain} onClick={() => answer('again')}>
                          {t('practice.again')}
                        </Button>
                        <Button variant="filled" size="large" icon="check" testId={ids.favorites.reviewKnown} onClick={() => answer('known')}>
                          {t('practice.known')}
                        </Button>
                      </footer>
                    </>
                  ) : (
                    <Study data-testid={ids.favorites.reviewSummary} aria-live="polite">
                      <div className="result">
                        <Icon name="check" size={70} />
                        <h2>{t('practice.done')}</h2>
                        <p>{t('practice.stats', { known, left: left.length })}</p>
                        {left.length > 0 && (
                          <Button variant="filled" size="large" icon="retry" testId={ids.favorites.reviewNext} onClick={() => begin(startRound(left, s))}>
                            {t('practice.next')}
                          </Button>
                        )}
                        <Button variant={left.length ? 'text' : 'filled'} size="large" testId={ids.favorites.reviewDone} onClick={close}>
                          {t('practice.close')}
                        </Button>
                      </div>
                    </Study>
                  )}
                </main>
              </article>
            </Screen>
          </FullPageDialog>
        )}
      </Leaving>
    </>
  )
}
