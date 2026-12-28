import type { Locator, Page } from '@playwright/test'
import { resources, type UiLanguage } from '@yuibook/locales'

/** 一个画面里找东西的办法：只用 testid，要找某一项再加 data-id */
export class Base {
  readonly page: Page
  constructor(page: Page) {
    this.page = page
  }
  /**
   * 手机和电脑上同一个功能长得不一样，但名字一样，所以只找看得见的那一个。
   * 合上的书要过一小会儿才拆完（data-closed），人看不见，工具却当作看得见，也不算。
   */
  get(id: string, item?: string): Locator {
    const all = this.page.getByTestId(id).and(this.page.locator(':not([data-closed] *)'))
    return (item === undefined ? all : all.and(this.page.locator(`[data-id="${item}"]`))).filter({ visible: true })
  }
  /** 手指按住 0.9 秒再松开。moved 是按住以后又挪开了多远，像在滚动 */
  async hold(target: Locator, { moved = 0 } = {}) {
    await target.scrollIntoViewIfNeeded()
    await target.evaluate(async (el, moved) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      const at = { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', clientX: x + width / 2, clientY: y + height / 2 }
      el.dispatchEvent(new PointerEvent('pointerdown', at))
      if (moved) el.dispatchEvent(new PointerEvent('pointermove', { ...at, clientY: at.clientY + moved }))
      await new Promise((done) => setTimeout(done, 900))
      el.dispatchEvent(new PointerEvent('pointerup', at))
      // 松手后重新命中，手指下面可能已经是菜单或遮罩。
      el.dispatchEvent(new Event('touchend', { bubbles: true }))
      const up = { ...at, clientY: at.clientY - 5, detail: 1 }
      if (!moved) {
        const hit = document.elementFromPoint(up.clientX, up.clientY)
        if (!hit) throw new Error('松手位置不在视口内')
        if (hit.dispatchEvent(new MouseEvent('click', up))) throw new Error('长按松手后补发的点击没有被拦截')
      }
    }, moved)
  }
  /** 选文件的输入框一直是看不见的 */
  file(id: string): Locator {
    return this.page.getByTestId(id)
  }
}

type Tree = { [key: string]: string | Tree }
/** 从文字文件里取界面上的字，不在测试里写死 */
export function text(ns: keyof (typeof resources)['zh-Hans'], key: string, values: Record<string, string | number> = {}, lang: UiLanguage = 'zh-Hans'): string {
  const found = key.split('.').reduce<string | Tree | undefined>((o, k) => (typeof o === 'object' ? o[k] : undefined), resources[lang][ns] as Tree)
  if (typeof found !== 'string') throw new Error(`没有这条文字：${ns}:${key}`)
  return found.replace(/\{\{(\w+)[^}]*\}\}/g, (_, k: string) => String(values[k] ?? ''))
}
