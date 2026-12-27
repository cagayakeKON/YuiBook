/** 用网页的矢量图标导出 PWA、Apple 主屏幕和安卓桌面资源。复用测试用的 Chromium。 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const web = new URL('../apps/web/public/', import.meta.url)
const android = new URL('../apps/android/android/app/src/main/res/', import.meta.url)
const svg = readFileSync(new URL('icon.svg', web), 'utf8')
const { chromium } = createRequire(new URL('../tests/package.json', import.meta.url))('@playwright/test')
const browser = await chromium.launch()

try {
  const page = await browser.newPage()
  await page.setContent(svg)
  const background = await page.locator('#background').getAttribute('fill')
  if (!background) throw new Error('icon.svg 缺少背景色')

  async function save(url, size, scale, shape) {
    const data = await page.evaluate(
      async ({ size, scale, shape }) => {
        const svg = document.querySelector('svg').cloneNode(true)
        const center = svg.viewBox.baseVal.width / 2
        const offset = center * (1 - scale)
        svg.querySelector('#book').setAttribute('transform', `translate(${offset} ${offset}) scale(${scale})`)
        const bg = svg.querySelector('#background')
        if (shape === 'transparent') bg.remove()
        if (shape === 'square') bg.removeAttribute('rx')
        if (shape === 'round') bg.setAttribute('rx', center)

        // 先放大四倍画出曲线，再按成品尺寸采样，小图也保留纸页的尖角。
        const large = document.createElement('canvas')
        large.width = large.height = size * 4
        const img = new Image()
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.outerHTML)}`
        await img.decode()
        large.getContext('2d').drawImage(img, 0, 0, large.width, large.height)
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = size
        const ctx = canvas.getContext('2d')
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(large, 0, 0, size, size)
        return canvas.toDataURL().split(',')[1]
      },
      { size, scale, shape },
    )
    writeFileSync(url, Buffer.from(data, 'base64'))
  }

  for (const size of [192, 512]) {
    await save(new URL(`icons/icon-${size}.png`, web), size, 0.86, 'rounded')
    // 最远的翻页尖角也要在直径为画布 80% 的安全圆内。
    await save(new URL(`icons/icon-maskable-${size}.png`, web), size, 0.71, 'square')
  }
  await save(new URL('icons/apple-touch-icon.png', web), 180, 0.86, 'square')

  for (const [density, ratio] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
    const dir = new URL(`mipmap-${density}/`, android)
    await save(new URL('ic_launcher.png', dir), 48 * ratio, 0.86, 'rounded')
    await save(new URL('ic_launcher_round.png', dir), 48 * ratio, 0.76, 'round')
    // 自适应图标的前景层为 108dp，书页留在中央 66dp 的安全圆里。
    await save(new URL('ic_launcher_foreground.png', dir), 108 * ratio, 0.55, 'transparent')
  }
  const colors = new URL('values/ic_launcher_background.xml', android)
  writeFileSync(colors, readFileSync(colors, 'utf8').replace(/(<color name="ic_launcher_background">)#[0-9a-f]+/i, `$1${background}`))
} finally {
  await browser.close()
}
