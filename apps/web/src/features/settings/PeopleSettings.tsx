import { styled } from '@mui/material/styles'
import type { NewLink, People } from '@yuibook/shared'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { admin, useAccount } from '../../data/account.ts'
import { troubleOf } from '../../data/sync/server.ts'
import { copyText } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { radius, role, typeSize } from '../../theme/index.ts'
import { Button, toast } from '../../ui/index.ts'
import { whyNot } from '../account/index.ts'
import { Block, Card, Group, Lead, Line } from './parts.tsx'

const Made = styled('div')({
  display: 'grid',
  gap: 10,
  justifyItems: 'start',
  marginTop: 16,
  padding: '14px 18px',
  borderRadius: radius.field,
  background: role('primary-container'),
  color: role('on-primary-container'),
  '--tonal-bg': role('paper'),
  '--tonal-fg': role('primary'),
  '& b': { fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 500 },
  '& code': { font: 'inherit', fontSize: typeSize.bodySmall, lineHeight: '22px', overflowWrap: 'anywhere', userSelect: 'all' },
  '& small': { fontSize: typeSize.caption, lineHeight: '20px' },
})

/** 管理员：做邀请链接、收回、帮人重设密码 */
export function PeopleSettings() {
  const { t } = useTranslation(['account', 'common'])
  const me = useAccount((s) => s.here?.id)
  const [all, setAll] = useState<People | null>(null)
  /** 刚做好的链接。email 是给谁重设密码的 */
  const [made, setMade] = useState<(NewLink & { email?: string }) | null>(null)
  const doing = useCallback(
    async (work: () => Promise<unknown>) => {
      try {
        await work()
        setAll(await admin.people())
      } catch (e) {
        toast(whyNot(troubleOf(e), t))
      }
    },
    [t],
  )
  useEffect(() => void doing(async () => undefined), [doing])
  return (
    <>
      <Lead>{t('people.lead')}</Lead>
      <Button testId={ids.account.invite} variant="filled" onClick={() => void doing(async () => setMade(await admin.invite()))}>
        {t('people.make')}
      </Button>
      {made && (
        <Made data-testid={ids.account.link} data-id={made.url}>
          <b>{made.email ? t('people.madeReset', { email: made.email }) : t('people.made')}</b>
          <code>{made.url}</code>
          <small>{t('people.until', { at: made.expiresAt })}</small>
          <Button testId={ids.account.copy} icon="copy" variant="tonal" onClick={async () => toast((await copyText(made.url)) ? t('people.copied') : t('common:message.copyFailed'))}>
            {t('people.copy')}
          </Button>
        </Made>
      )}
      {!!all?.invites.length && (
        <Block>
          <Group>{t('people.waiting')}</Group>
          <Card>
            {all.invites.map((i) => (
              <Line key={i.id} data-testid={ids.account.inviteRow} data-id={i.id === made?.id ? 'new' : i.id} title={t('people.until', { at: i.expiresAt })}>
                <Button
                  testId={ids.account.takeBack}
                  onClick={() =>
                    void doing(async () => {
                      await admin.removeInvite(i.id)
                      setMade((m) => (m?.id === i.id ? null : m))
                      toast(t('people.takenBack'))
                    })
                  }
                >
                  {t('people.takeBack')}
                </Button>
              </Line>
            ))}
          </Card>
        </Block>
      )}
      {all && (
        <Block>
          <Group>{t('people.all')}</Group>
          <Card>
            {all.people.map((p) => (
              <Line key={p.id} data-testid={ids.account.person} data-id={p.email} title={p.email} {...(p.id === me ? { hint: t('people.you') } : p.admin ? { hint: t('admin') } : {})}>
                {p.id !== me && (
                  <Button testId={ids.account.reset} onClick={() => void doing(async () => setMade({ ...(await admin.resetLink(p.id)), email: p.email }))}>
                    {t('people.reset')}
                  </Button>
                )}
              </Line>
            ))}
          </Card>
        </Block>
      )}
    </>
  )
}
