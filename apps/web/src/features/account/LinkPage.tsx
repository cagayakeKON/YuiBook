import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { paths } from '../../navigation.ts'
import { accountDialog } from './store.ts'

/** 打开邀请或者重设密码的链接：回到书架，在上面问。地址里的那一串马上去掉，不留在浏览记录里 */
export function LinkPage() {
  const { hash } = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    void Promise.resolve(navigate(paths.shelf, { replace: true })).then(() => accountDialog.open({ at: 'code', code: hash.slice(1) }))
  }, [hash, navigate])
  return null
}
