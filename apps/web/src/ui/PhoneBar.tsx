import { styled } from '@mui/material/styles'

/** 手机书架最上面的一行：名字和几个按钮。大屏幕上它们在导航栏里 */
export const PhoneBar = styled('div')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  height: 60,
  paddingLeft: 2,
  marginRight: -8,
  '& > [role=img]': { flex: 1, fontSize: 'clamp(17px,6cqi,24px)', minWidth: 0, overflow: 'hidden' },
  [theme.breakpoints.up('sm')]: { display: 'none' },
}))
