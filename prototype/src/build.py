# 生成 ../index.html 和 ../material3.html：app.html（阅读和播放）+ core.js（共用逻辑）+ shell.css / shell.js（书架、收藏、查询）+ 示例书、录音和封面图；m3/ 是 Material 3 版的外观
# 运行：python build.py        封面图改过以后先运行 python art/paint.py
import base64, io, json, os
import numpy as np
from PIL import Image, ImageFilter
here = os.path.dirname(os.path.abspath(__file__))
read = lambda f: open(os.path.join(here, f), encoding='utf-8').read()
b64 = lambda b: base64.b64encode(b).decode()

v1 = read('../old/index-v1.html')  # 《夢十夜》《Oz》的正文和解析
data = v1[v1.index('const G={'):v1.index('const oz=[')].replace('const yume=[', 'let yume=[')
data += v1[v1.index('const oz=['):v1.index('const A1=')]

j = json.loads(read('yume.json'))
voice = 'const VOICE={dur:%s,seg:%s,b64:"%s"};' % (j['dur'], json.dumps(j['seg']).replace(' ', ''), b64(open(os.path.join(here, 'yume.mp3'), 'rb').read()))

# 每张场景图一大一小：大图做封面和书架背景，模糊的小图做色彩
art = ''
for k in ['yume', 'rasho', 'ginga', 'neko', 'oz', 'alice']:
    p = os.path.join(here, 'art', k + '.webp')
    m = np.asarray(Image.open(p).convert('RGB').resize((640, 400), Image.LANCZOS).filter(ImageFilter.GaussianBlur(24)), np.float32)
    m = m + np.random.default_rng(1).normal(0, 1.1, m.shape[:2] + (1,))  # 一点噪点，放大后不会出现色阶
    s = io.BytesIO(); Image.fromarray(np.clip(m, 0, 255).astype(np.uint8)).save(s, 'webp', quality=90)
    art += '.a-%s{background-image:url(data:image/webp;base64,%s)}.f-%s{background-image:url(data:image/webp;base64,%s)}\n' % (k, b64(open(p, 'rb').read()), k, b64(s.getvalue()))

def build(name, css, js, swap=()):
    out = read('app.html')
    for a, t in swap:
        assert out.count(a) == 1, a
        out = out.replace(a, t)
    for mark, text in [('/*SHELL_CSS*/', read(css)), ('/*ART_CSS*/', art), ('/*SHELL_JS*/', js), ('/*DATA*/', data), ('/*VOICE*/', voice)]:
        assert out.count(mark) == 1, mark
        out = out.replace(mark, text)
    open(os.path.join(here, '..', name), 'w', encoding='utf-8', newline='\n').write(out)
    print(name, len(out) // 1024, 'KB')

build('index.html', 'shell.css', read('core.js') + read('shell.js'))

# Material 3 版：阅读和功能相同，外观、导航和各个画面另写一套
app = read('app.html'); cut = lambda a, z: app[app.index(a):app.index(z, app.index(a)) + len(z)]
build('material3.html', 'm3/m3.css', read('core.js') + read('m3/color.js') + read('m3/shell.js'), [
    (cut('<title>', '</title>'), '<title>YuiBook 原型 Material 3</title>'),
    (cut('<meta name="claude:search"', '>'), '<meta name="claude:search" content="Material 3 version of the YuiBook prototype, an app for learning a language by reading novels, with a Chinese interface. The whole colour scheme is generated from the book being read, in light and dark. The book being read lies open on the shelf with the other books as spines beside it, and each book has its own shape as a mark. Saved words, sentences and grammar grouped by book with a detail pane, one search box for words, phrases, sentences and pictures answered by Claude, and a reader with audiobook playback and sentence analysis.">\n<script>try{const t=JSON.parse(localStorage.getItem("yb3m-set2")||"{}").theme;if(t=="light"||t=="dark")document.documentElement.dataset.theme=t}catch{}</script>'),
    (cut('<link rel="stylesheet"', '>'), '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Google+Sans+Flex:wght@400..700&family=Noto+Sans+SC:wght@400;500;700&family=Noto+Sans+JP:wght@400;500;700&family=Shippori+Mincho:wght@500;600&family=Literata:wght@500;600&display=swap">'),
    ("localStorage.getItem('yb3-'+k)", "localStorage.getItem('yb3m-'+k)"), ("localStorage.setItem('yb3-'+k", "localStorage.setItem('yb3m-'+k"),
    ("const dk=()=>document.documentElement.dataset.theme=='dark';", "const dk=()=>(document.documentElement.dataset.theme||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':''))=='dark';"),
])
