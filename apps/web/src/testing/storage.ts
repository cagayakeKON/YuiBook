/** 内存里的本机数据库，给 tests/ 里的用。那边没有装 rxdb */

/** tests/ 里没有装它，从这里拿 */
export { default as Dexie } from 'dexie'
export { getRxStorageMemory } from 'rxdb/plugins/storage-memory'
