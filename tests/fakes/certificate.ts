import { generateKeyPairSync, randomBytes, sign } from 'node:crypto'

/** 只给测试用的 HTTPS 证书，每次现做，仓库里不放私钥。浏览器那边开着 ignoreHTTPSErrors。 */
export function testCertificate(hosts: readonly string[]): { key: string; cert: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const der = (tag: number, ...parts: Uint8Array[]) => {
    const body = Buffer.concat(parts)
    const size = body.length < 128 ? [body.length] : body.length < 256 ? [0x81, body.length] : [0x82, body.length >> 8, body.length & 255]
    return Buffer.concat([Buffer.from([tag, ...size]), body])
  }
  const [seq, set] = [0x30, 0x31]
  const oid = (hex: string) => der(6, Buffer.from(hex, 'hex'))
  const algorithm = der(seq, oid('2a8648ce3d040302'))
  const name = der(seq, der(set, der(seq, oid('550403'), der(12, Buffer.from('YuiBook tests')))))
  const time = (at: number) => der(0x17, Buffer.from(`${new Date(at).toISOString().replace(/[-:T]/g, '').slice(2, 14)}Z`))
  const day = 24 * 3600 * 1000
  const names = der(seq, ...hosts.map((host) => der(0x82, Buffer.from(host))))
  const tbs = der(seq, der(0xa0, der(2, Buffer.from([2]))), der(2, Buffer.concat([Buffer.from([1]), randomBytes(8)])), algorithm, name, der(seq, time(Date.now() - day), time(Date.now() + 30 * day)), name, publicKey.export({ type: 'spki', format: 'der' }), der(0xa3, der(seq, der(seq, oid('551d11'), der(4, names)))))
  const cert = der(seq, tbs, algorithm, der(3, Buffer.from([0]), sign('sha256', tbs, privateKey)))
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    cert: `-----BEGIN CERTIFICATE-----\n${cert.toString('base64').replace(/.{64}/g, '$&\n')}\n-----END CERTIFICATE-----\n`,
  }
}
