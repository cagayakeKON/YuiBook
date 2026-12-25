import { Fragment } from 'react'

/** 长的邮箱在点和 @ 那里换行，不从一个词中间断开 */
export const Email = ({ children }: { children: string }) =>
  children.split(/(?<=\.)|(?=@)/).map((part, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: 同一个邮箱里几段的顺序不变
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ))
