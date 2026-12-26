import type { Components, Theme } from '@mui/material/styles'
import { hideScrollbar } from '../mixins.ts'
import { role } from '../roles.ts'
import { radius } from '../tokens.ts'

const field = (color: string, width: number) => ({ boxShadow: `inset 0 0 0 ${width}px ${color}` })

/** 放在侧边面板里时，面板自己的底色已经深一层，输入框再深一层才看得出来 */
const ground = `var(--field-ground, ${role('surface-container')})`

export const fields: Components<Theme> = {
  MuiInputBase: {
    styleOverrides: {
      root: ({ theme }) => ({
        ...theme.typography.body1,
        color: role('on-surface'),
        letterSpacing: 0,
        variants: [
          // 弹窗里的输入框
          {
            props: { look: 'field' },
            style: { borderRadius: 14, padding: '11px 16px', background: role('paper'), ...field(role('outline-variant'), 1), '&.Mui-focused': field(role('primary'), 2), '& ::placeholder': { opacity: 0.7 } },
          },
          // 笔记：一块底色，没有框
          {
            props: { look: 'note' },
            style: { borderRadius: radius.field, padding: '14px 18px', background: ground, lineHeight: '28px', '&.Mui-focused': field(role('primary'), 2) },
          },
          // 搜索：一整条圆的
          {
            props: { look: 'search' },
            style: {
              minHeight: 52,
              gap: 12,
              padding: '0 8px 0 18px',
              borderRadius: 26,
              background: ground,
              color: role('on-surface-variant'),
              transition: 'background .2s, box-shadow .2s',
              '&.Mui-focused': { background: role('paper'), ...field(role('primary'), 2) },
            },
          },
          { props: { look: 'search', size: 'small' }, style: { minHeight: 44, gap: 8, padding: '0 6px 0 14px', borderRadius: 22, fontSize: 15 } },
          {
            props: { look: 'search', size: 'hero' },
            style: {
              minHeight: 64,
              borderRadius: 32,
              padding: '0 12px 0 24px',
              background: role('paper'),
              fontSize: 18,
              lineHeight: '28px',
              '&.Mui-focused': { boxShadow: `0 0 0 3px ${role('accent')}` },
            },
          },
        ],
      }),
      input: {
        height: 'auto',
        padding: 0,
        // 提示放不下时写成省略号，不切掉半个字
        textOverflow: 'ellipsis',
        resize: 'none',
        color: role('on-surface'),
        '&::placeholder': { color: role('on-surface-variant'), opacity: 1 },
        '&::-webkit-search-cancel-button': { display: 'none' },
        ...hideScrollbar,
      },
    },
  },
  MuiFormLabel: {
    styleOverrides: {
      root: ({ theme }) => ({ ...theme.typography.body2, color: role('on-surface-variant'), '&.Mui-focused': { color: role('primary') } }),
    },
  },
  MuiSelect: {
    defaultProps: { variant: 'standard', disableUnderline: true },
    styleOverrides: {
      root: ({ theme }) => ({ ...theme.typography.button, flex: 'none', height: 44, borderRadius: 22, '&&': { color: role('on-surface-variant') }, '&&:hover': { color: role('on-surface') } }),
      select: {
        display: 'flex',
        alignItems: 'center',
        minHeight: 44,
        maxWidth: 200,
        borderRadius: 22,
        '&&': { padding: '0 30px 0 12px', color: 'inherit' },
        '&:focus': { backgroundColor: 'transparent', borderRadius: 22 },
        '&:focus-visible': { outline: `2px solid ${role('primary')}` },
      },
      icon: { right: 8, top: 13, width: 18, height: 18, color: 'inherit' },
    },
  },
}
