/** 试一种编码。只有编码名不支持、严格解码遇到坏字节时才让调用方换一种。 */
export function decodeAs(bytes: Uint8Array, encoding: string, { fatal } = { fatal: true }): string | undefined {
  let decoder: TextDecoder
  try {
    decoder = new TextDecoder(encoding, { fatal })
  } catch (error) {
    if (error instanceof RangeError) return undefined
    throw error
  }
  try {
    return decoder.decode(bytes)
  } catch (error) {
    if (fatal && error instanceof TypeError) return undefined
    throw error
  }
}
