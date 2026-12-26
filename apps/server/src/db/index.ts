import Database from 'better-sqlite3'

export type Db = Database.Database

/**
 * 我们自己的表。只往后面加，已经发布的一步不改；数据库里记着做到了第几步。
 * 账号、登录的表由 Better Auth 自己建，见 auth/。
 */
const STEPS = [
  // 邀请、重设密码的链接。只存指纹，数据库被人看到也用不了
  `CREATE TABLE links (
    id TEXT PRIMARY KEY,
    hash TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL CHECK (kind IN ('invite', 'reset')),
    admin INTEGER NOT NULL DEFAULT 0,
    user_id TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at INTEGER
  ) STRICT`,
  // 用户的记录。每改一次换一个更大的号；删掉的留着一行，body 是空的，不然离线的设备不知道它没了
  `CREATE TABLE records (
    account TEXT NOT NULL,
    collection TEXT NOT NULL,
    id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    at INTEGER NOT NULL,
    body TEXT,
    PRIMARY KEY (account, collection, id)
  ) STRICT;
  CREATE UNIQUE INDEX records_seq ON records (account, seq);
  CREATE TABLE facts (name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  INSERT INTO facts VALUES ('epoch', lower(hex(randomblob(12))))`,
  // 外面的 AI。app_doors 里有的账号，总开关是开着的；app_changes 记着改之前的样子，用来撤销
  `CREATE TABLE app_doors (account TEXT PRIMARY KEY) STRICT;
  CREATE TABLE app_uses (account TEXT NOT NULL, app TEXT NOT NULL, used_at INTEGER NOT NULL, PRIMARY KEY (account, app)) STRICT;
  CREATE TABLE app_changes (
    id TEXT PRIMARY KEY,
    account TEXT NOT NULL,
    app TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('words', 'add', 'note', 'tag')),
    count INTEGER NOT NULL,
    at INTEGER NOT NULL,
    before TEXT NOT NULL,
    undone INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE INDEX app_changes_at ON app_changes (account, at)`,
  // 解释、问答、朗读的说明、用量，分成一格一格。和记录一样编号，另外数
  `CREATE TABLE rows (
    account TEXT NOT NULL,
    shelf TEXT NOT NULL,
    key TEXT NOT NULL,
    seq INTEGER NOT NULL,
    body TEXT,
    PRIMARY KEY (account, shelf, key)
  ) STRICT;
  CREATE UNIQUE INDEX rows_seq ON rows (account, seq);
  CREATE INDEX rows_shelf ON rows (account, shelf, seq)`,
  // 文件的清单，和每一段。段本身在硬盘上；free_since 是从什么时候起没有文件在用它
  `CREATE TABLE files (
    account TEXT NOT NULL,
    path TEXT NOT NULL,
    seq INTEGER NOT NULL,
    size INTEGER NOT NULL,
    type TEXT NOT NULL,
    parts TEXT,
    PRIMARY KEY (account, path)
  ) STRICT;
  CREATE UNIQUE INDEX files_seq ON files (account, seq);
  CREATE TABLE file_parts (account TEXT NOT NULL, hash TEXT NOT NULL, path TEXT NOT NULL, PRIMARY KEY (account, hash, path)) STRICT;
  CREATE INDEX file_parts_path ON file_parts (account, path);
  CREATE TABLE parts (
    account TEXT NOT NULL,
    hash TEXT NOT NULL,
    size INTEGER NOT NULL,
    packed INTEGER NOT NULL,
    free_since INTEGER,
    PRIMARY KEY (account, hash)
  ) STRICT;
  CREATE INDEX parts_free ON parts (free_since)`,
  // Better Auth 在异步回跳之前写同意记录。先持久化原有权限，用于失败与重启恢复。
  `CREATE TABLE app_approvals (
    account TEXT PRIMARY KEY,
    app TEXT NOT NULL,
    request TEXT NOT NULL,
    previous TEXT,
    cancelled INTEGER NOT NULL DEFAULT 0,
    forgotten INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE TABLE app_receipts (account TEXT NOT NULL, request TEXT NOT NULL, allowed INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(account, request)) STRICT;
  CREATE TABLE app_revisions (account TEXT PRIMARY KEY, version INTEGER NOT NULL) STRICT`,
  `CREATE TABLE app_tickets (
    hash TEXT PRIMARY KEY, account TEXT NOT NULL, app TEXT NOT NULL, kind TEXT NOT NULL,
    until_ms INTEGER NOT NULL, grant_id TEXT NOT NULL
  ) STRICT;
  CREATE INDEX ticket_owner ON app_tickets(account,app,until_ms);
  CREATE INDEX ticket_expiry ON app_tickets(until_ms);
  CREATE INDEX change_expiry ON app_changes(at);
  CREATE INDEX record_lookup ON records(account,collection,seq);
  ALTER TABLE parts ADD COLUMN reserved_until INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE records ADD COLUMN restored_seq INTEGER;
  CREATE TABLE erased_books(account TEXT NOT NULL,book TEXT NOT NULL, PRIMARY KEY(account,book)) STRICT;
  CREATE TRIGGER restored_book AFTER UPDATE OF body ON records WHEN NEW.collection='books' AND NEW.body IS NOT NULL AND json_extract(NEW.body,'$.removedAt') IS NULL
    BEGIN DELETE FROM erased_books WHERE account=NEW.account AND book=NEW.id;END;
  CREATE INDEX favorite_created ON records(account,collection,json_extract(body,'$.createdAt') DESC,id);
  CREATE INDEX edit_book ON records(account,collection,json_extract(body,'$.bookId')) WHERE collection='edits' AND body IS NOT NULL;
  CREATE INDEX favorite_text ON records(account,collection,json_extract(body,'$.text')) WHERE collection='favorites' AND body IS NOT NULL`,
  `CREATE INDEX sound_file ON rows(account,json_extract(body,'$.file')) WHERE body IS NOT NULL AND (shelf='words' OR shelf GLOB 'sounds/*')`,
]

/** 这份数据库的编号。从备份恢复以后会换一个，设备看到不一样就从头比一遍。每次都现读，开着时恢复也认得出 */
export const epochOf = (db: Db): string => (db.prepare("SELECT value FROM facts WHERE name = 'epoch'").get() as { value: string }).value

/** file 可以是 :memory:，测试用 */
export function openDb(file: string): Db {
  const db = new Database(file)
  try {
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    db.pragma('busy_timeout = 5000')
    db.transaction(() => {
      const done = db.pragma('user_version', { simple: true }) as number
      if (done > STEPS.length) throw new Error('数据库由更高版本创建，请先升级服务端')
      for (const step of STEPS.slice(done)) db.exec(step)
      db.pragma(`user_version = ${STEPS.length}`)
    }).immediate()
  } catch (e) {
    db.close()
    throw e
  }
  return db
}
