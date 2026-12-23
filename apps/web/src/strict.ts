import { config } from 'zod'

// 网页不许临时生成脚本（见 vite.config.ts）。zod 默认会试一下能不能，不关掉的话，每次打开都会多一条报错。
// 要在任何数据格式定义以前执行，所以 main.tsx 最先引用这个文件
config({ jitless: true })
