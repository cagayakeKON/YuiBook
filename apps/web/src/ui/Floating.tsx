import Paper from '@mui/material/Paper'
import { styled } from '@mui/material/styles'
import { elevation, radius } from '../theme/index.ts'

/** 一块不浮起来的面 */
export const Surface = styled(Paper)({})
/** 浮在画面上的小面板。不挡住后面，点别处就收起来 */
export const Floating = styled(Paper)({ position: 'absolute', zIndex: 7, borderRadius: radius.outer, boxShadow: elevation.float, animation: 'lift .16s ease-out', '[data-leaving] > &': { animation: 'drop .14s ease-in forwards' } })
