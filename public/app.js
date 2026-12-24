const $ = id => document.getElementById(id)
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e }
let key = localStorage.getItem('key') || '', me = null, open = 0, last = 0, first = null, on = false, name = '', busy = false

async function api(path, body) {
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { ...(key && { 'X-Key': key }), ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) })
  const d = await r.json().catch(() => ({ error: '服务器没有回应，稍后再试。' }))
  if (!r.ok) throw Object.assign(new Error(d.error), { status: r.status })
  return d
}

function link(url, text) {
  let u; try { u = new URL(url) } catch {}
  if (!u || !/^https?:$/.test(u.protocol)) return el('span', text)
  const a = el('a', text); a.href = u.href; a.target = '_blank'; a.rel = 'noopener noreferrer'
  return a
}

function steps(looked, done) {
  const ol = el('ol', '', 'looked')
  for (const s of looked) {
    const li = el('li'), end = s.state === 'busy' ? (done ? '，没等到结果' : '，进行中') : s.state === 'failed' ? '，没成功' : ''
    if (s.search) li.append('搜索「' + s.search + '」' + (end || '，找到 ' + s.hits.length + ' 个网页'))
    else li.append('打开 ', link(s.open, s.open), end)
    if (done && s.hits.length) {
      const d = el('details'), ul = el('ul')
      d.append(el('summary', '看搜到的网页'), ul)
      for (const h of s.hits) { const i = el('li'); let host = ''; try { host = new URL(h.url).hostname } catch {}; i.append(link(h.url, h.title), ' ' + host); ul.append(i) }
      li.append(d)
    }
    ol.append(li)
  }
  return ol
}

function turn(who, text, looked, at) {
  const t = el('div', '', 'turn'), side = el('div'), main = el('div')
  side.append(el('b', who))
  if (at) { const w = el('time', new Date(at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })); w.dateTime = new Date(at).toISOString(); side.append(el('br'), w) }
  main.append(el('p', text))
  if (looked?.length) main.append(steps(looked, !!at))
  else if (looked && at) main.append(el('p', '没有联网，凭记忆答的。', 'looked'))
  t.append(side, main)
  return t
}

function clear() { last = 0; first = null; $('log').replaceChildren() }
function show(id) { if (id === open) return; open = id; name = ''; busy = false; clear(); history.replaceState(null, '', '#' + id); refresh() }

async function talks() {
  const d = await api('/api/talks')
  on = d.on
  $('state').textContent = on ? '开放中。有密钥的人能说话，所有人都能看。' : '现在没开放，只能看以前的对局。'
  $('talks').replaceChildren(...d.talks.map(t => {
    const li = el('li'), b = el('button', t.name)
    b.append(el('small', t.busy ? '{BOT_NAME} 正在答' : t.n + ' 条', t.busy ? 'busy' : ''))
    if (t.id === open) b.setAttribute('aria-current', 'true')
    b.onclick = () => show(t.id)
    li.append(b)
    return li
  }))
  if (!d.talks.length) $('talks').append(el('li', '还没有人上场'))
  if (!open) { const want = Number(location.hash.slice(1)); const t = d.talks.find(t => t.id === want) || (me && { id: me.id }) || d.talks[0]; if (t) show(t.id) }
}

async function talk() {
  if (!open) return
  const id = open, box = $('log'), d = await api(`/api/talk?id=${id}&after=${last}`)
  if (id !== open) return
  if (first !== null && d.first !== first) { clear(); first = d.first; return talk() } // the admin started this one over
  first = d.first; name = d.name; busy = !!d.live
  $('who').textContent = name + ' 对 {BOT_NAME}'
  const wide = getComputedStyle(box).overflowY === 'auto', low = box.scrollHeight - box.scrollTop - box.clientHeight < 80
  box.querySelector('.now')?.remove()
  for (const m of d.msgs) { if (m.id <= last) continue; /* two refreshes can overlap */ box.append(turn(m.role === 'user' ? name : m.role === 'claude' ? '{BOT_NAME}' : '提示', m.text, m.role === 'claude' ? m.looked : null, m.at)); last = m.id }
  if (d.live) { const t = turn('{BOT_NAME}', d.live.text || '在想', d.live.looked); t.classList.add('now'); t.setAttribute('aria-hidden', 'true'); box.append(t) }
  if (!last && !d.live) box.replaceChildren(el('p', '这一局还没开始。'))
  else box.querySelector(':scope > p')?.remove()
  if (wide && low) box.scrollTop = box.scrollHeight
}

function form() {
  $('enter').hidden = !!me; $('say').hidden = !me
  if (!me) return
  const mine = open === me.id || !open
  $('mine').hidden = mine
  $('left').textContent = me.name + '，今天还能发 ' + me.left + ' 次'
  $('say').querySelector('button').disabled = !on || !mine || busy || me.left <= 0
}

let timer
async function refresh() {
  clearTimeout(timer)
  try { await talks(); await talk() }
  catch (e) { if (e.status === 404) { open = 0; clear(); $('who').textContent = '还没选对局' } else $('state').textContent = '连不上，正在重试。' }
  form()
  clearTimeout(timer)
  timer = setTimeout(refresh, document.hidden ? 15000 : busy ? 1000 : 4000)
}

async function login() {
  if (!key) return
  try { me = await api('/api/me'); localStorage.setItem('key', key); show(me.id) }
  catch (e) { if (e.status === 401) { key = ''; localStorage.removeItem('key') } $('error').textContent = e.message }
}

$('enter').onsubmit = async e => { e.preventDefault(); $('error').textContent = ''; key = $('key').value.trim(); $('key').value = ''; await login(); form(); if (me) $('text').focus() }
$('leave').onclick = () => { key = ''; me = null; localStorage.removeItem('key'); form(); $('key').focus() }
$('mine').onclick = () => { show(me.id); $('text').focus() }
$('text').onkeydown = e => {
  if (e.key !== 'Enter' || e.shiftKey) return
  e.preventDefault()
  if (e.isComposing || e.keyCode === 229) return // Enter that confirms an IME candidate
  if (!$('say').querySelector('button').disabled) $('say').requestSubmit()
}
$('say').onsubmit = async e => {
  e.preventDefault()
  $('error').textContent = ''
  const text = $('text').value.trim()
  if (!text) return
  $('say').querySelector('button').disabled = true
  try { me.left = (await api('/api/say', { text })).left; $('text').value = '' }
  catch (x) { $('error').textContent = x.message; if (x.status === 401) $('leave').click() }
  refresh()
}
document.onvisibilitychange = () => { if (!document.hidden) refresh() }
await login()
refresh()
