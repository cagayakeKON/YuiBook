/** 主进程只从这里取共用的规则，免得把网页的东西一起打包进来 */
export * from '@yuibook/shared/desktop'
export { isLoopback, readAddress, SERVER_PATH, serverInfo } from '@yuibook/shared/server'
