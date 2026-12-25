import { styled } from '@mui/material/styles'
import type { NewLink, People } from '@yuibook/shared'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { admin, useAccount } from '../../data/account.ts'
import { copyText } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { radius, role, typeSize } from '../../theme/index.ts'
import { Button, Email, toast } from '../../ui/index.ts'
import { accountRequest } from '../account/index.ts'
import { Block, Card, Group, Lead, Line } from './parts.tsx'

const Made = styled('div')({
  display: 'grid',
  gap: 10,
  justifyItems: 'start',
  marginTop: 16,
  maxWidth: '100%',
  overflowWrap: 'anywhere',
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
  const [issuing, setIssuing] = useState(false)
  const [all, setAll] = useState<People | null>(null)
  /** 刚做好的链接。email 是给谁重设密码的 */
  const [made, setMade] = useState<(NewLink & { email?: string }) | null>(null)
  const doing = useCallback(
    async (work: () => Promise<unknown>) => {
      const result = await accountRequest(async () => {
        await work()
        return admin.people()
      }, t)
      if (result.ok) setAll(result.value)
    },
    [t],
  )
  useEffect(() => void doing(async () => undefined), [doing])
  const issue = async (email?: string, id?: string) => {
    if (issuing) return
    setIssuing(true)
    setMade(null)
    await doing(async () => setMade(id && email ? { ...(await admin.resetLink(id)), email } : await admin.invite()))
    setIssuing(false)
  }
  const link = made && (
    <Made data-testid={ids.account.link}>
      <b>{made.email ? t('people.madeReset', { email: made.email }) : t('people.made')}</b>
      <code data-testid={ids.account.linkValue}>{made.url}</code>
      <small>{t('people.until', { at: made.expiresAt })}</small>
      {made.email && <small>{t('people.replaced')}</small>}
      <Button testId={ids.account.copy} icon="copy" variant="tonal" onClick={async () => toast((await copyText(made.url)) ? t('people.copied') : t('common:message.copyFailed'))}>
        {t('people.copy')}
      </Button>
    </Made>
  )
  return (
    <>
      <Lead>{t('people.lead')}</Lead>
      <Button testId={ids.account.invite} variant="filled" disabled={issuing} onClick={() => void issue()}>
        {t('people.make')}
      </Button>
      {!made?.email && link}
      {!!all?.invites.length && (
        <Block>
          <Group>{t('people.waiting')}</Group>
          <Card>
            {all.invites.map((i) => (
              <Line key={i.id} data-testid={ids.account.inviteRow} data-id={i.id === made?.id ? 'new' : i.id} title={t('people.number', { id: i.id.slice(0, 8), at: i.createdAt })} hint={t('people.until', { at: i.expiresAt })}>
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
          <Lead>{t('people.replaced')}</Lead>
          <Card>
            {all.people.map((p) => (
              <Line key={p.id} data-testid={ids.account.person} data-id={p.email} title={<Email>{p.email}</Email>} {...(p.id === me ? { hint: t('people.you') } : p.admin ? { hint: t('admin') } : {})}>
                {p.id !== me && (
                  <Button testId={ids.account.reset} disabled={issuing} onClick={() => void issue(p.email, p.id)}>
                    {t('people.reset')}
                  </Button>
                )}
                {made?.email === p.email && link}
              </Line>
            ))}
          </Card>
        </Block>
      )}
    </>
  )
}
