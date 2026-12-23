# 生成 ../material3.html：app.html（阅读和播放）+ data.js（示例书的正文和解析）+ core.js（共用逻辑）+ m3/（外观和各个画面）+ 示例录音和封面图
# 运行：python build.py        封面图改过以后先运行 python art/paint.py
import base64, io, json, os
import numpy as np
from PIL import Image, ImageFilter
here = os.path.dirname(os.path.abspath(__file__))
read = lambda f: open(os.path.join(here, f), encoding='utf-8').read()
b64 = lambda b: base64.b64encode(b).decode()

data = read('data.js')  # 《夢十夜》《Oz》的正文和解析，其余几本在 app.html 里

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

out = read('app.html')
js = ''.join(map(read, ['core.js', 'm3/color.js', 'm3/shell.js', 'm3/crud.js', 'm3/boot.js']))
css = read('m3/m3.css') + read('m3/crud.css')
for mark, text in [('/*SHELL_CSS*/', css), ('/*ART_CSS*/', art), ('/*SHELL_JS*/', js), ('/*DATA*/', data), ('/*VOICE*/', voice)]:
    assert out.count(mark) == 1, mark
    out = out.replace(mark, text)
open(os.path.join(here, '..', 'material3.html'), 'w', encoding='utf-8', newline='\n').write(out)
print('material3.html', len(out) // 1024, 'KB')
