import useMediaQuery from '@mui/material/useMediaQuery'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { attempt } from '../../errors.ts'
import { isAndroidNative, pickNativeLookupImage, shrinkImage } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { radius, typeSize } from '../../theme/index.ts'
import { Button, Dialog, SkeletonLines, toast } from '../../ui/index.ts'
import { useAskImage } from './AskForm.tsx'
import { IMAGE_SIZE, lookup, useLookup } from './store.ts'

/** 系统选择、解码和确认分开。预览与提交共用缩小后的同一份数据，取消后不进历史。 */
export function useLookupPhoto() {
  const { t } = useTranslation(['lookup', 'common'])
  const phone = useMediaQuery((theme) => theme.breakpoints.down('sm'))
  const native = isAndroidNative()
  const file = useRef<HTMLInputElement>(null)
  const direct = useAskImage(null)
  const [preview, setPreview] = useState<string | null>(null)
  const pending = useRef(false)
  const request = useRef(0)
  const turn = useLookup((s) => s.turn)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 跳到另一条查询应丢弃上一次选图和解码结果
  useEffect(() => {
    setPreview(null)
    pending.current = false
    return () => {
      request.current++
    }
  }, [turn])
  const cancel = () => {
    request.current++
    setPreview(null)
    pending.current = false
  }
  const prepare = async (selected?: Blob) => {
    if (pending.current) return
    if (selected && !phone && !native) {
      direct(selected)
      return
    }
    pending.current = true
    const id = ++request.current
    const prepared = await attempt(
      async () => {
        const blob = selected ?? (await pickNativeLookupImage())
        if (!blob || id !== request.current) return null
        setPreview('')
        return shrinkImage(blob, IMAGE_SIZE)
      },
      { area: 'lookup', code: 'lookup.picture', level: 'warning' },
    )
    if (id !== request.current) return
    pending.current = false
    if (!prepared.ok) {
      setPreview(null)
      toast(t('common:message.badImage'))
      return
    }
    setPreview(prepared.value)
  }
  const pick = () => {
    if (native) void prepare()
    else file.current?.click()
  }
  const nodes = (
    <>
      {!native && (
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          data-testid={ids.lookup.file}
          onChange={(e) => {
            const chosen = e.target.files?.[0]
            e.target.value = ''
            if (chosen) void prepare(chosen)
          }}
        />
      )}
      <Dialog
        testId={ids.lookup.imagePreview}
        open={preview !== null}
        title={t('phone.imageTitle')}
        size="small"
        onClose={cancel}
        actions={
          <>
            <Button testId={ids.lookup.imageCancel} onClick={cancel}>
              {t('common:action.cancel')}
            </Button>
            <Button
              testId={ids.lookup.imageConfirm}
              variant="filled"
              disabled={!preview}
              onClick={() => {
                if (preview) {
                  cancel()
                  void lookup.ask('', { image: preview })
                }
              }}
            >
              {t('phone.imageConfirm')}
            </Button>
          </>
        }
      >
        {preview ? (
          <img alt={t('phone.imageTitle')} src={preview} style={{ display: 'block', width: '100%', maxHeight: '40dvh', objectFit: 'contain', borderRadius: radius.row }} />
        ) : (
          <div role="status" aria-label={t('phone.imagePreparing')}>
            <SkeletonLines widths={[86, 65, 94]} />
          </div>
        )}
        <p style={{ margin: '12px 0 0', fontSize: typeSize.caption, lineHeight: 1.6 }}>{t('phone.imageNotice')}</p>
      </Dialog>
    </>
  )
  return { pick, nodes }
}
