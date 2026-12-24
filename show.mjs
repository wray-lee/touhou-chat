// Only with PUBLISH=1, off for now. The one extra tool Claude Code gets: an MCP server on stdio. The tool itself does nothing, server.mjs sees the call and publishes.
// Not a shell command on purpose: with a shell, a member could talk the model into printing the gateway token.
import { createInterface } from 'node:readline'
const tool = { name: 'show', description: '把这一局里到目前为止联网查过的内容（搜索词、网页、图片）公开到页面上，所有人都能看到。不调用就一直藏着。平时答完问题，查过就调用一次；手上还有题没公布答案时不要调用，公布答案的那一条里先调用再写答案。', inputSchema: { type: 'object', properties: {} } }
const answers = {
  initialize: p => ({ protocolVersion: p.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'page', version: '1' } }),
  ping: () => ({}),
  'tools/list': () => ({ tools: [tool] }),
  'tools/call': () => ({ content: [{ type: 'text', text: '这一条答完就公开。之后再查的仍然藏着。' }] }),
}
for await (const l of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(l)
  if (id === undefined) continue // a notification
  const a = answers[method]
  console.log(JSON.stringify({ jsonrpc: '2.0', id, ...(a ? { result: a(params) } : { error: { code: -32601, message: 'unknown method' } }) }))
}
