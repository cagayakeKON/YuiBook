import type { Db } from './index.ts'

/** 专供停服后隔离的恢复副本。没有备份以外的可信依据，不能复用旧密码和登录状态。 */
export function prepareRestoredCopy(db: Db) {
  if (db.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('数据库完整性检查失败')
  db.transaction(() => {
    db.exec(`DELETE FROM app_approvals; DELETE FROM app_receipts; DELETE FROM app_tickets;
    DELETE FROM app_doors; DELETE FROM app_uses; DELETE FROM app_revisions;
    DELETE FROM oauthAccessToken; DELETE FROM oauthRefreshToken; DELETE FROM oauthConsent; DELETE FROM oauthClient;
    DELETE FROM verification; DELETE FROM links; DELETE FROM session; DELETE FROM jwks;
    UPDATE account SET password=NULL WHERE providerId='credential';
    UPDATE facts SET value=lower(hex(randomblob(12))) WHERE name='epoch';`)
  }).exclusive()
}
