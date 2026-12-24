// A key only gives the right to speak. A talk is one Claude Code session; everyone can read it and every key holder can go on with it.
import http from 'node:http'
import { spawn } from 'node:child_process'
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const DATA = process.env.DATA_DIR || '/data'
const ADMIN = process.env.ADMIN_KEY || ''
if (ADMIN.length < 24) throw new Error('ADMIN_KEY must be at least 24 characters')
const CLAUDE = process.env.CLAUDE_BIN || 'claude', MODEL = process.env.MODEL || 'opus', EFFORT = process.env.EFFORT || 'high', BOT_NAME = process.env.BOT_NAME || 'Claude'
// Claude Code only warns about a wrong effort and then uses its default
if (!['low', 'medium', 'high', 'xhigh', 'max'].includes(EFFORT)) throw new Error('EFFORT must be low, medium, high, xhigh or max')
if (!/^[\p{L}\p{N} ._-]{1,30}$/u.test(BOT_NAME)) throw new Error('BOT_NAME: 1 to 30 letters, digits, spaces, dots, _ or -') // it goes into HTML and JS
const named = f => readFileSync(f, 'utf8').replaceAll('{BOT_NAME}', BOT_NAME)
const WIKIS = ['thbwiki.cc', 'upload.thbwiki.cc', 'zh.moegirl.org.cn', 'storage.moegirl.org.cn', 'commons.wikimedia.org', 'upload.wikimedia.org', 'en.touhouwiki.net', 'dic.nicovideo.jp', 'dic.pixiv.net', 'ja.wikipedia.org']
// asked for its hardest question, a model repeats the same famous trivia; a random work + primary-source angle prevents that
const WORKS = ('东方灵异传 东方封魔录 东方梦时空 东方幻想乡 东方怪绮谈 '+ '东方红魔乡 东方红魔乡：新典 东方妖妖梦 东方永夜抄 东方花映塚 东方风神录 东方地灵殿 东方星莲船 东方神灵庙 东方辉针城 东方绀珠传 东方天空璋 东方鬼形兽 东方虹龙洞 东方兽王园 东方锦上京 '+ '东方文花帖（游戏） 东方文花帖DS 妖精大战争 弹幕天邪鬼 秘封噩梦日记 弹幕狂们的黑市 '+ '东方萃梦想 东方绯想天 东方非想天则 东方心绮楼 东方深秘录 东方凭依华 东方刚欲异闻 '+ '蓬莱人形 莲台野夜行 梦违科学世纪 卯酉东海道 大空魔术 未知之花·魅知之旅 鸟船遗迹 伊奘诺物质 燕石博物志 旧约酒馆 虹色的北斗七星 七夕坂梦幻能 灵长新益京 幺乐团的历史 黄昏作游戏OST '+ '东方香霖堂 东方儚月抄（漫画） 东方儚月抄（小说） 东方儚月抄（四格） 东方三月精E 东方三月精S 东方三月精O 东方三月精V 东方茨歌仙 东方铃奈庵 东方智灵奇传 东方醉蝶华 '+ '东方文花帖（书籍） 东方紫香花 东方文果真报 东方求闻史纪 东方求闻口授 魔理沙的魔法书（GoM） 秘封俱乐部异界摄影记录（GoU） 东方幻存神签 东方外来韦编 东方Project人妖名鉴').split(' ')
const ANGLES = [
  '冷门自机路线的对话、胜负台词或结局（ED）细节',
  'Music Room 曲目评论、omake 设定文档或作者后记/访谈里的冷门说法',
  '符卡评语（文花帖/DS/天邪鬼/魔法书/噩梦日记）或不同难度/机体的符卡差异',
  '书籍或漫画某一话里绕开主线大事件的配角、物件、地点或因果链',
  '把两部以上作品的暗线、时间线或不同角色视角差拼起来才能推出的事实',
  '老玩家最常记错、常和二创混为一谈的冷门原作细节',
  '官方立绘、封面或插画里的冷门画面细节（必须先抓原图用 Read 真看到再出，不问常见发色瞳色）',
]
// off for now: nobody sees that or what it looked up. With PUBLISH=1 the model gets the tool SHOW and decides itself
const PUBLISH = process.env.PUBLISH === '1'
const SHOW = 'mcp__page__show', MCP = JSON.stringify({ mcpServers: !PUBLISH ? {} : { page: { command: process.execPath, args: [fileURLToPath(new URL('./show.mjs', import.meta.url))] } } })
const PARALLEL = 2, RUN_MS = 5 * 60_000
for (const d of ['home', 'claude', 'empty']) mkdirSync(DATA + '/' + d, { recursive: true })
writeFileSync(DATA + '/prompt.md', named(process.env.CONTEXT || '/app/context.md'))
const db = new DatabaseSync(DATA + '/chat.db')
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS keys(id INTEGER PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL DEFAULT 1, daily INTEGER NOT NULL, day TEXT NOT NULL DEFAULT '', used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS talks(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, session TEXT NOT NULL, started INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS conf(k TEXT PRIMARY KEY, v TEXT NOT NULL);`)
const MSGS = "CREATE TABLE IF NOT EXISTS msgs(id INTEGER PRIMARY KEY AUTOINCREMENT, talk_id INTEGER NOT NULL REFERENCES talks(id) ON DELETE CASCADE, role TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', text TEXT NOT NULL, looked TEXT NOT NULL DEFAULT '[]', at INTEGER NOT NULL);"
// before 2026-12-24 every key had exactly one talk
if (db.prepare("SELECT 1 FROM pragma_table_info('keys') WHERE name='session'").get()) db.exec(`BEGIN;
INSERT INTO talks(id,title,session,started) SELECT id, name, session, started FROM keys WHERE id IN (SELECT key_id FROM msgs);
ALTER TABLE msgs RENAME TO old; ${MSGS}
INSERT INTO msgs(id,talk_id,role,name,text,looked,at) SELECT o.id, o.key_id, o.role, CASE o.role WHEN 'user' THEN k.name ELSE '' END, o.text, o.looked, o.at FROM old o JOIN keys k ON k.id=o.key_id;
DROP TABLE old; ALTER TABLE keys DROP COLUMN session; ALTER TABLE keys DROP COLUMN started; COMMIT;`)
db.exec(MSGS)
db.exec('CREATE TABLE IF NOT EXISTS pics(id INTEGER PRIMARY KEY AUTOINCREMENT, talk_id INTEGER NOT NULL REFERENCES talks(id) ON DELETE CASCADE, type TEXT NOT NULL, data BLOB NOT NULL)')
const all = (q, ...a) => db.prepare(q).all(...a), get = (q, ...a) => db.prepare(q).get(...a), run = (q, ...a) => db.prepare(q).run(...a)
const conf = k => get('SELECT v FROM conf WHERE k=?', k)?.v ?? ''
const setConf = (k, v) => run('INSERT INTO conf VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, v)
const sha = s => createHash('sha256').update(s).digest('hex')
const same = (a, b) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)))
const newKey = () => 'th-' + randomBytes(24).toString('base64url')
const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10) // Tokyo
const maxText = () => Number(conf('max')) || 2000 // letters in one message, set on the admin page
const isOn = () => conf('on') === '1' && conf('token') !== ''

// Claude Code keeps its own copy of every conversation and fetched picture; drop those without a talk
function tidy() {
  const root = DATA + '/claude/projects/', keep = new Set(all('SELECT session FROM talks').map(t => t.session))
  try { for (const d of readdirSync(root)) for (const f of readdirSync(root + d)) if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(\.jsonl)?$/.test(f) && !keep.has(f.slice(0, 36))) rmSync(root + d + '/' + f, { recursive: true, force: true }) }
  catch (e) { if (e.code !== 'ENOENT') console.log('tidy', e.message) }
}
tidy()

const live = new Map() // talk id -> { key, text, looked, child }
const stop = id => { live.get(id)?.child.kill('SIGKILL'); live.delete(id) }
const stopKey = key => { for (const [id, l] of live) if (l.key === key) stop(id) }

function ask(talk, key, text) {
  const args = ['-p', '--model', MODEL, '--effort', EFFORT, '--system-prompt-file', DATA + '/prompt.md',
    '--tools', 'WebSearch,WebFetch,Read', '--allowedTools', [SHOW, 'WebSearch', ...WIKIS.map(d => `WebFetch(domain:${d})`), `Read(/${DATA}/claude/projects/**/tool-results/**)`].join(','), '--permission-mode', 'dontAsk',
    '--strict-mcp-config', '--mcp-config', MCP, '--setting-sources', '', '--settings', '{"cleanupPeriodDays":36500}', '--disable-slash-commands', '--output-format', 'stream-json', '--include-partial-messages', '--verbose',
    talk.started ? '--resume' : '--session-id', talk.session]
  const pass = Object.entries(process.env).filter(([k]) => /^(PATH|ANTHROPIC_BASE_URL|ANTHROPIC_DEFAULT_[A-Z]+_MODEL|CLAUDE_CODE_WEB_SEARCH_MODEL)$/.test(k))
  const env = { ...Object.fromEntries(pass),
    ANTHROPIC_AUTH_TOKEN: conf('token'), HOME: DATA + '/home', CLAUDE_CONFIG_DIR: DATA + '/claude', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1', ENABLE_TOOL_SEARCH: 'false' }
  const child = spawn(CLAUDE, args, { cwd: DATA + '/empty', env, stdio: ['pipe', 'pipe', 'pipe'] })
  const me = { key: key.id, text: '', looked: [], show: false, at: Date.now(), child }, asked = new Map(), saved = new Map()
  // looked: [{ search | open, state: 'busy' | 'ok' | 'failed', hits: [{ title, url }], pic: id in pics, hide }]
  // hide: only a count is shown, because what it looked up can give away its question; the model calls SHOW to publish
  // WebFetch saves a picture to a file and says where, Read then looks at it; saved: that file -> the step that fetched it
  live.set(talk.id, me)
  const timer = setTimeout(() => child.kill('SIGKILL'), RUN_MS)
  let buf = '', err = '', ok = false
  child.stdin.on('error', () => {})
  // Claude Code reads files named with @ and runs lines that start with /, even when every tool is off
  child.stdin.end(`【${key.name}】${text}\n〔取材：${WORKS[randomInt(WORKS.length)]}｜角度：${ANGLES[randomInt(ANGLES.length)]}〕`.replaceAll('@', '＠').replace(/^\s*\//, '／'))
  child.stderr.on('data', d => { err = (err + d).slice(-600) })
  child.stdout.setEncoding('utf8').on('data', d => {
    const lines = (buf + d).split('\n'); buf = lines.pop()
    for (const l of lines) { let m; try { m = JSON.parse(l) } catch { continue } read(m) }
  })
  function read(m) {
    if (live.get(talk.id) !== me) return // stopped by the admin
    const e = m.event
    if (m.type === 'system' && m.subtype === 'init') run('UPDATE talks SET started=1 WHERE id=?', talk.id)
    else if (e?.type === 'content_block_start' && e.content_block.type === 'text' && me.text) me.text += '\n\n'
    else if (e?.type === 'content_block_delta' && e.delta.type === 'text_delta') me.text += e.delta.text
    else if (m.type === 'assistant') for (const b of m.message.content) { if (b.name === SHOW) { me.show = true; for (const s of me.looked) delete s.hide } else if (b.type === 'tool_use') { const got = b.name === 'Read' && saved.get(b.input.file_path); if (got) { asked.set(b.id, got); continue }
      const s = { [b.name === 'WebSearch' ? 'search' : 'open']: String(b.input.query || b.input.url || b.input.file_path?.split('/').pop() || b.name).slice(0, 300), state: 'busy', hits: [], hide: true }; asked.set(b.id, s); me.looked.push(s) } }
    else if (m.type === 'user' && Array.isArray(m.message.content)) for (const b of m.message.content) { const s = b.type === 'tool_result' && asked.get(b.tool_use_id); if (!s) continue; s.state = b.is_error ? 'failed' : 'ok'
      for (const c of [b.content].flat()) {
        const text = typeof c === 'string' ? c : c?.text, file = s.open && text?.match(/saved to (\/\S+\/tool-results\/[^\s\]]+)/)?.[1]
        if (file) saved.set(file, s)
        if (s.open && text?.startsWith('The server returned HTTP ')) s.state = 'failed' // Claude Code does not mark a 4xx as an error
        if (c?.type === 'image' && /^image\/(png|jpeg|webp|gif)$/.test(c.source?.media_type)) s.pic = Number(run('INSERT INTO pics(talk_id,type,data) VALUES(?,?,?)', talk.id, c.source.media_type, Buffer.from(c.source.data, 'base64')).lastInsertRowid)
      }
      if (s.search && Array.isArray(m.tool_use_result?.results)) s.hits = m.tool_use_result.results.flatMap(r => Array.isArray(r?.content) ? r.content : []).filter(h => /^https?:\/\//.test(h?.url)).slice(0, 10).map(h => ({ title: String(h.title || h.url).slice(0, 150), url: h.url.slice(0, 600) })) }
    else if (m.type === 'result') { ok = !m.is_error && m.subtype === 'success'; if (!ok) err += ' ' + String(m.result ?? m.subtype).slice(0, 300) }
  }
  let ended = false
  const end = code => {
    if (ended) return
    ended = true
    clearTimeout(timer)
    if (live.get(talk.id) !== me) return // stopped by the admin
    live.delete(talk.id)
    if (ok && me.text.trim() && me.show) run(`UPDATE msgs SET looked=replace(looked, ',"hide":true', '') WHERE talk_id=?`, talk.id)
    if (ok && me.text.trim()) return void run('INSERT INTO msgs(talk_id,role,text,looked,at) VALUES(?,?,?,?,?)', talk.id, 'claude', me.text.trim(), JSON.stringify(me.looked), Date.now())
    console.log('run failed: talk', talk.id, 'key', key.id, 'exit', code, err.trim())
    const blocked = err.includes('safeguards') // still counts, or one key could retry it for ever
    run('INSERT INTO msgs(talk_id,role,text,at) VALUES(?,?,?,?)', talk.id, 'note', blocked ? '这一句被模型的安全过滤挡下了，换个说法。一直被挡就开一局新的。' : '这一句没答成，不算次数。再发一次试试。', Date.now())
    if (!blocked) run('UPDATE keys SET used=max(used-1,0) WHERE id=?', key.id)
    if (!get("SELECT 1 FROM msgs WHERE talk_id=? AND role='claude'", talk.id)) run('UPDATE talks SET session=?, started=0 WHERE id=?', randomUUID(), talk.id)
  }
  child.on('error', e => { err += e.message; end(-1) }).on('close', end)
}

const holder = req => { const k = req.headers['x-key']; return typeof k === 'string' && k ? get('SELECT * FROM keys WHERE hash=?', sha(k)) : undefined }
const left = k => Math.max(0, k.daily - (k.day === today() ? k.used : 0))
const checkDaily = n => { if (!Number.isInteger(n) || n < 1 || n > 500) throw new Fail(400, '每天次数写 1 到 500。') }
const talks = () => all('SELECT t.id, t.title, count(m.id) n, max(m.at) at FROM talks t JOIN msgs m ON m.talk_id=t.id GROUP BY t.id ORDER BY at DESC').map(t => ({ ...t, busy: live.has(t.id) }))
class Fail extends Error { constructor(status, text) { super(text); this.status = status } }

const routes = {
  'GET /api/talks': () => ({ on: isOn(), max: maxText(), talks: talks() }),
  'GET /api/talk': (req, url) => {
    const id = Number(url.searchParams.get('id')), t = get('SELECT id, title FROM talks WHERE id=?', id), l = live.get(id)
    if (!t) throw new Fail(404, '这一局已经撤下了。')
    return { ...t, msgs: all('SELECT id, role, name, text, looked, at FROM msgs WHERE talk_id=? AND id>? ORDER BY id', id, Number(url.searchParams.get('after')) || 0).map(m => {
      const looked = JSON.parse(m.looked), open = looked.filter(s => !s.hide)
      return PUBLISH ? { ...m, looked: open, hidden: looked.length - open.length } : { ...m, looked: null }
    }), live: l ? { text: l.text, ms: Math.max(0, Date.now() - l.at), hidden: PUBLISH ? l.looked.length : 0 } : null }
  },
  'GET /api/me': req => { const k = holder(req); if (!k?.enabled) throw new Fail(401, '密钥不对，或者已经停用。'); return { name: k.name, left: left(k) } },
  // without a talk id this starts a new talk
  'POST /api/say': (req, url, b) => {
    const k = holder(req), text = typeof b.text === 'string' ? b.text.trim() : ''
    if (!k?.enabled) throw new Fail(401, '密钥不对，或者已经停用。')
    if (!isOn()) throw new Fail(503, '现在没开放，只能看。')
    if (!text || text.length > maxText()) throw new Fail(400, `一次写 1 到 ${maxText()} 个字，这次写了 ${text.length} 个。`)
    let t = b.talk ? get('SELECT * FROM talks WHERE id=?', Number(b.talk)) : null
    if (b.talk && !t) throw new Fail(404, '这一局已经撤下了。')
    if (t && live.has(t.id)) throw new Fail(409, '这一局的上一句还没答完。')
    if ([...live.values()].some(l => l.key === k.id)) throw new Fail(409, '你在别的对局里的上一句还没答完。')
    if (live.size >= PARALLEL) throw new Fail(429, '正在和别人比，过一会儿再发。')
    if (left(k) <= 0) throw new Fail(429, '今天的次数用完了，明天再来。')
    t ??= get('INSERT INTO talks(title,session) VALUES(?,?) RETURNING *', [...text.replace(/\s+/g, ' ')].slice(0, 24).join(''), randomUUID())
    run('UPDATE keys SET used=CASE WHEN day=? THEN used+1 ELSE 1 END, day=? WHERE id=?', today(), today(), k.id)
    run('INSERT INTO msgs(talk_id,role,name,text,at) VALUES(?,?,?,?,?)', t.id, 'user', k.name, text, Date.now())
    ask(t, k, text)
    return { talk: t.id, left: left(k) - 1 }
  },
  'GET /api/admin': () => ({ on: conf('on') === '1', token: conf('token') !== '', max: maxText(), keys: all('SELECT * FROM keys ORDER BY id').map(k => ({ id: k.id, name: k.name, enabled: !!k.enabled, daily: k.daily, left: left(k) })), talks: talks() }),
  'POST /api/admin/service': (req, url, b) => { setConf('on', b.on === true ? '1' : '0'); if (b.on !== true) for (const id of [...live.keys()]) stop(id); return {} },
  'POST /api/admin/token': (req, url, b) => { if (typeof b.token !== 'string' || !/^[\x21-\x7e]{8,400}$/.test(b.token)) throw new Fail(400, '网关密钥格式不对。'); setConf('token', b.token); return {} },
  'POST /api/admin/max': (req, url, b) => { if (!Number.isInteger(b.max) || b.max < 1 || b.max > 4000) throw new Fail(400, '字数写 1 到 4000。'); setConf('max', String(b.max)); return {} },
  'POST /api/admin/new': (req, url, b) => {
    const name = typeof b.name === 'string' ? b.name.trim() : ''
    if (!name || name.length > 20) throw new Fail(400, '名字写 1 到 20 个字。')
    checkDaily(b.daily)
    const key = newKey()
    run('INSERT INTO keys(name,hash,daily) VALUES(?,?,?)', name, sha(key), b.daily)
    return { key }
  },
  'POST /api/admin/key': (req, url, b) => {
    const k = get('SELECT id FROM keys WHERE id=?', Number(b.id))
    if (!k) throw new Fail(404, '没有这个密钥。')
    if (b.do === 'enable') run('UPDATE keys SET enabled=1 WHERE id=?', k.id)
    else if (b.do === 'disable') { stopKey(k.id); run('UPDATE keys SET enabled=0 WHERE id=?', k.id) }
    else if (b.do === 'daily') { checkDaily(b.daily); run('UPDATE keys SET daily=? WHERE id=?', b.daily, k.id) }
    else if (b.do === 'rotate') { const key = newKey(); run('UPDATE keys SET hash=? WHERE id=?', sha(key), k.id); return { key } }
    else if (b.do === 'delete') { stopKey(k.id); run('DELETE FROM keys WHERE id=?', k.id) }
    else throw new Fail(400, '不认识的操作。')
    return {}
  },
  'POST /api/admin/drop': (req, url, b) => {
    const t = get('SELECT * FROM talks WHERE id=?', Number(b.id))
    if (!t) return {}
    stop(t.id); run('DELETE FROM talks WHERE id=?', t.id)
    tidy()
    return {}
  },
}

const page = (f, type) => ({ body: named(new URL('./public/' + f, import.meta.url)), type })
const files = { '/': page('index.html', 'text/html'), '/admin': page('admin.html', 'text/html'), '/style.css': page('style.css', 'text/css'), '/app.js': page('app.js', 'text/javascript'), '/admin.js': page('admin.js', 'text/javascript'), '/paper.svg': page('paper.svg', 'image/svg+xml') }

async function body(req) {
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw new Fail(415, '格式不对。')
  const parts = []; let n = 0
  for await (const c of req) { if ((n += c.length) > 16_384) throw new Fail(413, '内容太长了。'); parts.push(c) }
  try { const b = JSON.parse(Buffer.concat(parts).toString('utf8')); if (b && typeof b === 'object') return b } catch {}
  throw new Fail(400, '格式不对。')
}

http.createServer(async (req, res) => {
  const send = (status, type, data) => res.writeHead(status, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; style-src 'self'; img-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" }).end(data)
  try {
    const url = new URL(req.url, 'http://x'), f = files[url.pathname]
    // the browser asks for the admin key itself; every POST needs a JSON body, so another site cannot ride on that login
    if (/^\/(api\/)?admin/.test(url.pathname)) {
      const given = Buffer.from(String(req.headers.authorization || '').replace(/^Basic /i, ''), 'base64').toString('utf8')
      if (!same(given.slice(given.indexOf(':') + 1), ADMIN)) /* any user name */ { res.setHeader('WWW-Authenticate', 'Basic realm="admin", charset="UTF-8"'); throw new Fail(401, '要先登录。') }
    }
    if (req.method === 'GET' && url.pathname === '/pic') {
      const p = PUBLISH && get("SELECT type, data FROM pics p WHERE id=? AND EXISTS (SELECT 1 FROM msgs m, json_each(m.looked) s WHERE m.talk_id=p.talk_id AND s.value->>'pic'=p.id AND s.value->>'hide' IS NULL)", Number(url.searchParams.get('id')))
      if (!p) throw new Fail(404, '这张图已经撤下了。')
      return res.writeHead(200, { 'Content-Type': p.type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" }).end(p.data)
    }
    if (req.method === 'GET' && f) return send(200, f.type, f.body)
    const h = routes[req.method + ' ' + url.pathname]
    if (!h) throw new Fail(404, '没有这一页。')
    send(200, 'application/json', JSON.stringify(h(req, url, req.method === 'POST' ? await body(req) : null)))
  } catch (e) {
    if (!(e instanceof Fail)) console.log('error', e.message)
    if (!res.headersSent) send(e.status || 500, 'application/json', JSON.stringify({ error: e instanceof Fail ? e.message : '服务器出错了。' }))
  }
}).listen(Number(process.env.PORT || 8080))
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { for (const id of [...live.keys()]) stop(id); process.exit(0) })
