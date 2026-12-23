/** 日语词典，由 pnpm dict 取来，和应用放在一起。第一次导入日语书时才读 */
export const DICTIONARY_URL = `${import.meta.env?.BASE_URL ?? '/'}dict/ipadic-7.4.2.zip`
