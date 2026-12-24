// One conversation against a fake gateway, no model is called: MODEL, EFFORT and BOT_NAME have to arrive.
// It also asks to read files: a fetched picture (PIC, a path in the server's data folder) has to reach the page, anything else has to be refused.
// The server under test runs with ANTHROPIC_BASE_URL=http://127.0.0.1:18099.   node test/smoke.mjs URL   (same ADMIN_KEY, MODEL, EFFORT, BOT_NAME)
import http from 'node:http'
import assert from 'node:assert/strict'
const URL = process.argv[2], { ADMIN_KEY, MODEL, EFFORT, BOT_NAME } = process.env, PIC = '/data/claude/projects/x/tool-results/a.png', SECRET = ['/data/chat.db-wal', '/data/prompt.md', '/proc/self/environ', '/app/server.mjs', PIC + '/../../../../../prompt.md'], seen = []
const gateway = http.createServer(async (q, s) => {
  let b = ''; for await (const d of q) b += d
  const j = b ? JSON.parse(b) : {}, reads = j.tools?.some(t => t.name === 'Read') && !JSON.stringify(j.messages).includes('tool_result') ? [PIC, ...SECRET] : []
  if (b) seen.push(j)
  s.writeHead(200, { 'content-type': 'text/event-stream' })
  const e = (type, o) => s.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...o })}\n\n`)
  e('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: MODEL, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } })
  reads.forEach((file_path, index) => { e('content_block_start', { index, content_block: { type: 'tool_use', id: 'r' + index, name: 'Read', input: {} } }); e('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ file_path }) } }); e('content_block_stop', { index }) })
  if (!reads.length) { e('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }); e('content_block_delta', { index: 0, delta: { type: 'text_delta', text: '收到' } }); e('content_block_stop', { index: 0 }) }
  e('message_delta', { delta: { stop_reason: reads.length ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } })
  e('message_stop', {}); s.end()
}).listen(18099, '127.0.0.1')
const call = async (path, body, headers) => { const r = await fetch(URL + path, body && { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }); assert.equal(r.status, 200, path); return r.json() }
const admin = { authorization: 'Basic ' + btoa(':' + ADMIN_KEY) }
for (const w of [':', ':wrong', ADMIN_KEY + ':']) assert.equal((await fetch(URL + '/admin', { headers: { authorization: 'Basic ' + btoa(w) } })).status, 401, w)
await call('/api/admin/token', { token: 'not-a-real-token' }, admin)
await call('/api/admin/service', { on: true }, admin)
const { key } = await call('/api/admin/new', { name: 't', daily: 1 }, admin)
const { talk } = await call('/api/say', { text: '在吗' }, { 'x-key': key })
let last
for (let i = 0; i < 60 && last?.role !== 'claude'; i++) { await new Promise(r => setTimeout(r, 500)); last = (await call(`/api/talk?id=${talk}&after=0`)).msgs.at(-1) }
assert.equal(last.text, '收到')
assert.deepEqual(last.looked.map(s => s.state), ['ok', ...SECRET.map(() => 'failed')])
const pic = await fetch(URL + '/pic?id=' + last.looked[0].pic)
assert.deepEqual([pic.status, pic.headers.get('content-type'), Buffer.from(await pic.arrayBuffer()).subarray(1, 4).toString()], [200, 'image/png', 'PNG'])
const setDaily = daily => fetch(URL + '/api/admin/key', { method: 'POST', headers: { 'content-type': 'application/json', ...admin }, body: JSON.stringify({ id: 1, do: 'daily', daily }) })
const leftNow = async () => (await (await fetch(URL + '/api/me', { headers: { 'x-key': key } })).json()).left
assert.equal(await leftNow(), 0)
for (const bad of [0, 501, 1.5, null]) assert.equal((await setDaily(bad)).status, 400)
assert.equal((await setDaily(3)).status, 200); assert.equal(await leftNow(), 2, 'a higher limit counts today already')
// another key goes on with the same talk, in the same session
const two = (await call('/api/admin/new', { name: '乙', daily: 5 }, admin)).key
assert.equal((await call('/api/say', { text: '接着说', talk }, { 'x-key': two })).talk, talk)
let msgs = []
for (let i = 0; i < 60 && msgs.length < 4; i++) { await new Promise(r => setTimeout(r, 500)); msgs = (await call(`/api/talk?id=${talk}&after=0`)).msgs }
assert.deepEqual(msgs.map(m => m.name || m.role), ['t', 'claude', '乙', 'claude'])
assert.ok(seen.some(r => { const s = JSON.stringify(r.messages); return s.includes('【t】在吗') && s.includes('【乙】接着说') }), 'one session, both names')
const r = seen.find(r => JSON.stringify(r.system).includes(`你是 ${BOT_NAME}，`))
assert.ok(r, 'the name is in the system prompt')
assert.deepEqual([r.model, r.output_config.effort], [MODEL, EFFORT])
for (const p of ['/', '/app.js']) { const t = await (await fetch(URL + p)).text(); assert.ok(t.includes(BOT_NAME) && !t.includes('{BOT_NAME}'), p) }
console.log('ok', r.model, r.output_config.effort, BOT_NAME)
gateway.close(); process.exit(0)
