import { AxeBuilder } from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { ids } from '@yuibook/web/src/testids.ts'

/** 正文里的词和句子，大小由字决定，不受 44×44 的限制 */
const IN_TEXT = [ids.reader.word, ids.reader.sentence, ids.reader.particle, ids.lookup.part, ids.favorites.emptyWord]
/** 封面上的字是画的一部分，按钮的名字里只念书名 */
const COVERS = [ids.shelf.bookCover, ids.shelf.art, ids.shelf.spine]

/** 用尺子量出来的问题：横向滚动、太小的按钮、被切掉的字、叠在一起的字、没有铺满 */
export const layoutProblems = (page: Page, { pseudo = false } = {}): Promise<string[]> =>
  page.evaluate(
    ([inText, pseudo, table, kinds]) => {
      const problems: string[] = []
      // 分段选择放不下时本来就能横着滚。真的语言要放得下，假语言不用
      const SEGMENTS = `.MuiToggleButtonGroup-root,[data-testid="${kinds}"]`
      // 五列的表格在手机上放不下，本来就是在自己的框里横着滚
      const TABLE = `[data-testid="${table}"]`
      const name = (el: Element) => {
        const id = el.closest('[data-testid]')?.getAttribute('data-testid') ?? ''
        return `${id} <${el.tagName.toLowerCase()}> “${(el.textContent ?? '').trim().slice(0, 24)}”`
      }
      const shown = (el: Element) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      const all = [...document.body.querySelectorAll('*')].filter(shown)
      const styles = new Map(all.map((el) => [el, getComputedStyle(el)]))

      // 横向滚动
      const { scrollWidth, clientWidth } = document.documentElement
      if (scrollWidth > clientWidth + 1) problems.push(`整页能横着滚：${scrollWidth} > ${clientWidth}`)
      for (const el of all) {
        const s = styles.get(el)
        if (s && /auto|scroll/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1 && !(pseudo && el.matches(SEGMENTS)) && !el.matches(TABLE) && !/pre|textarea/i.test(el.tagName)) problems.push(`横着滚：${name(el)} ${el.scrollWidth} > ${el.clientWidth}`)
      }

      // 能点的地方
      const CLICKABLE = 'button, a[href], [role=button], [role=tab], [role=menuitem], [role=option], [role=switch], [role=combobox], label[data-testid], textarea, input:not([type=hidden]):not([type=radio]):not([type=checkbox])'
      for (const el of all.filter((e) => e.matches(CLICKABLE))) {
        if (inText.some((id) => el.closest(`[data-testid="${id}"]`) === el)) continue
        // 输入框外面有一层底色的，点那一层也行
        const box = (el.matches('input, textarea') && (el.closest('label') ?? el.closest('.MuiInputBase-root'))) || el
        const r = box.getBoundingClientRect()
        if (r.width < 1 || r.height < 1) continue
        // 点击范围可以比看得见的大，见 hitArea
        const more = getComputedStyle(box, '::after')
        const grown = more.position === 'absolute' && more.content !== 'none'
        const w = Math.max(r.width, grown ? Number.parseFloat(more.width) : 0)
        const h = Math.max(r.height, grown ? Number.parseFloat(more.height) : 0)
        if (w < 43.5 || h < 43.5) problems.push(`太小：${name(el)} ${Math.round(w)}×${Math.round(h)}`)
      }

      /** 被外面的框挡住的部分不算 */
      const cut = (r: DOMRect, el: Element): DOMRect => {
        let { left, right, top, bottom } = r
        for (let box: Element | null = el; box && box !== document.body; box = box.parentElement) {
          const s = styles.get(box)
          if (!s || (s.overflowX === 'visible' && s.overflowY === 'visible')) continue
          const o = box.getBoundingClientRect()
          left = Math.max(left, o.left)
          right = Math.min(right, o.right)
          top = Math.max(top, o.top)
          bottom = Math.min(bottom, o.bottom)
        }
        return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top))
      }
      /** 盖在别的东西上面的一层，有自己的底色 */
      const layered = (el: Element, other: Element) => {
        for (let box: Element | null = el; box && !box.contains(other); box = box.parentElement) {
          const s = styles.get(box)
          if (s && /fixed|sticky|absolute/.test(s.position) && s.backgroundColor !== 'rgba(0, 0, 0, 0)') return true
        }
        return false
      }

      // 有字的每一小块
      const pieces: { el: Element; r: DOMRect }[] = []
      for (const el of all) {
        const s = styles.get(el)
        // 只给读屏软件听的字，看不见
        if (s?.clipPath !== 'none' || el.closest('rt, svg, [aria-hidden=true]')) continue
        const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.nodeValue?.trim())
        if (!own.length) continue
        // 切掉的字。写了省略号的不算
        for (let box: Element | null = el; box && box !== document.body; box = box.parentElement) {
          const b = styles.get(box)
          if (!b || b.position === 'fixed') break
          if (box.matches(`${SEGMENTS},${TABLE}`)) break
          // 竖排的字，字框比行宽一点，量不准
          if (b.writingMode !== 'horizontal-tb') break
          const clips = b.overflowX === 'hidden' || b.overflowX === 'clip'
          if (!clips) continue
          if (b.textOverflow === 'ellipsis' || b.webkitLineClamp !== 'none') break
          const outer = box.getBoundingClientRect()
          for (const n of own) {
            const range = document.createRange()
            range.selectNodeContents(n)
            // 跨栏的词在每一页上都有一个独立的字框。合并后的框会把两页之间的空白算成被裁切的文字。
            for (const r of range.getClientRects()) {
              if (r.width && outer.width > 1 && r.top < outer.bottom && r.bottom > outer.top && (r.right > outer.right + 2 || r.left < outer.left - 2) && r.left < outer.right && r.right > outer.left) problems.push(`字被切掉：${name(el)}`)
            }
          }
          break
        }
        for (const n of own) {
          const range = document.createRange()
          range.selectNodeContents(n)
          for (const whole of range.getClientRects()) {
            // 注音比字宽时，字的框会跟着变宽，伸到旁边的空处。只量字本身
            const spare = el.closest('ruby') ? Math.max(0, whole.width - [...(n.nodeValue ?? '')].length * Number.parseFloat(s.fontSize)) / 2 : 0
            const r = cut(new DOMRect(whole.x + spare, whole.y, whole.width - 2 * spare, whole.height), el)
            if (r.width < 4 || r.height < 4) continue
            const x = r.left + r.width / 2
            const y = r.top + r.height / 2
            const top = document.elementFromPoint(x, y)
            if (top && (top === el || el.contains(top) || top.contains(el))) pieces.push({ el, r })
          }
        }
      }
      for (const [i, a] of pieces.entries())
        for (const b of pieces.slice(i + 1)) {
          if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue
          const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left)
          const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top)
          // 行高比字高，上下行的框会碰到一点，超过三分之一才是真的叠住
          if (w > 3 && h > Math.min(a.r.height, b.r.height) * 0.35 && !layered(a.el, b.el) && !layered(b.el, a.el)) problems.push(`字叠在一起：${name(a.el)} 和 ${name(b.el)}`)
        }
      return [...new Set(problems)].slice(0, 12)
    },
    [IN_TEXT, pseudo, ids.settings.usageTableBox, ids.favorites.kinds] as const,
  )

/** 内容离画面左右两边最远空了多少。宽屏时要铺满，不能缩在中间 */
export const emptySides = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const main = document.querySelector('main')
    if (!main) return Number.POSITIVE_INFINITY
    const boxes = [...document.querySelectorAll('main *, main ~ section, main ~ section *')].filter((el) => el.checkVisibility()).map((el) => el.getBoundingClientRect())
    const seen = boxes.filter((r) => r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth)
    const outer = main.getBoundingClientRect()
    return Math.round(Math.max(Math.min(...seen.map((r) => r.left)) - outer.left, innerWidth - Math.max(...seen.map((r) => r.right))))
  })

export async function axeProblems(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    // 菜单和提示条本来就浮在画面外面
    .disableRules(['region'])
    // 查询框背后的正文只是装饰；页数盖在书的画上，工具认不出画的颜色
    .exclude('[data-backdrop]')
    .exclude(`[data-over] [data-testid=${ids.reader.folio}]`)
    .analyze()
  for (const v of violations) if (v.id === 'label-content-name-mismatch') v.nodes = v.nodes.filter((n) => !COVERS.some((id) => n.html.includes(`"${id}"`)))
  return violations.flatMap((v) => v.nodes.slice(0, 4).map((n) => `${v.id}：${n.html.slice(0, 160)} ${(n.any[0]?.message ?? n.all[0]?.message ?? n.none[0]?.message ?? '').slice(0, 170)}`))
}
