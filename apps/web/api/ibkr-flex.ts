import { makeFlexHandler } from '../server/ibkr-flex-handler.js'

export const config = { maxDuration: 60 }
export default { fetch: makeFlexHandler(process.env) }
