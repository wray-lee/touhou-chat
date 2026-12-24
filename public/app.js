const $ = id => document.getElementById(id)
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e }
let key = localStorage.getItem('key') || '', me = null, open = 0, fresh = false, last = 0, on = false, busy = false // fresh: the next message starts a new talk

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

function steps(looked) {
  const ol = el('ol', '', 'looked')
  for (const s of looked) {
    const li = el('li'), end = s.state === 'busy' ? '，没等到结果' : s.state === 'failed' ? '，没成功' : ''
    if (s.search) li.append('搜索「' + s.search + '」' + (end || '，找到 ' + s.hits.length + ' 个网页'))
    else { let t = s.open; try { t = decodeURI(t) } catch {}; li.append('打开 ', link(s.open, t), end) }
    if (s.pic) { const i = el('img'); i.src = '/pic?id=' + s.pic; i.alt = '{BOT_NAME} 看的那张图'; const a = el('a'); a.href = i.src; a.target = '_blank'; a.append(i); li.append(a) }
    if (s.hits.length) {
      const d = el('details'), ul = el('ul')
      d.append(el('summary', '看搜到的网页'), ul)
      for (const h of s.hits) { const i = el('li'); let host = ''; try { host = new URL(h.url).hostname } catch {}; i.append(link(h.url, h.title), ' ' + host); ul.append(i) }
      li.append(d)
    }
    ol.append(li)
  }
  return ol
}

function turn(who, text, looked, at, hidden) {
  const t = el('div', '', 'turn'), side = el('div'), main = el('div')
  side.append(el('b', who))
  if (at) { const w = el('time', new Date(at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })); w.dateTime = new Date(at).toISOString(); side.append(el('br'), w) }
  main.append(el('p', text))
  if (looked?.length) main.append(steps(looked))
  if (hidden) main.append(el('p', at ? '联网查了 ' + hidden + ' 次，{BOT_NAME} 还没公开查了什么。' : '正在联网查，已经查了 ' + hidden + ' 次。', at ? 'looked wait' : 'looked'))
  else if (looked && !looked.length && at) main.append(el('p', '没有联网，凭记忆答的。', 'looked'))
  t.append(side, main)
  return t
}

function clear() { last = 0; busy = false; $('log').replaceChildren() }
function show(id) { if (id && id === open) return; open = id; fresh = !id; clear(); history.replaceState(null, '', '#' + (id || '')); refresh() }

async function talks() {
  const d = await api('/api/talks')
  on = d.on
  $('text').maxLength = d.max; $('max').textContent = '，最多 ' + d.max + ' 字'
  $('state').textContent = on ? '开放中。有密钥的人能说话，所有人都能看。' : '现在没开放，只能看以前的对局。'
  $('talks').replaceChildren(...d.talks.map(t => {
    const li = el('li'), b = el('button', t.title)
    b.append(el('small', t.busy ? '{BOT_NAME} 正在答' : t.n + ' 条', t.busy ? 'busy' : ''))
    if (t.id === open) b.setAttribute('aria-current', 'true')
    b.onclick = () => show(t.id)
    li.append(b)
    return li
  }))
  if (!d.talks.length) $('talks').append(el('li', '还没有对局'))
  if (!open && !fresh) { const want = Number(location.hash.slice(1)); const t = d.talks.find(t => t.id === want) || d.talks[0]; if (t) show(t.id) }
}

async function talk() {
  if (!open) { $('who').textContent = me ? '新对局' : '还没有对局'; $('log').replaceChildren(el('p', me ? '写下第一句，就开一局新的。' : '填好密钥就能开第一局。')); return }
  const id = open, box = $('log'), d = await api(`/api/talk?id=${id}&after=${last}`)
  if (id !== open) return
  if (box.querySelector('.wait') && d.msgs.some(m => m.role === 'claude')) { clear(); return talk() } // a new answer can publish what earlier ones hid
  busy = !!d.live
  $('who').textContent = d.title
  const wide = getComputedStyle(box).overflowY === 'auto', low = box.scrollHeight - box.scrollTop - box.clientHeight < 80
  box.querySelector('.now')?.remove()
  for (const m of d.msgs) { if (m.id <= last) continue; /* two refreshes can overlap */ box.append(turn(m.role === 'user' ? m.name : m.role === 'claude' ? '{BOT_NAME}' : '提示', m.text, m.role === 'claude' ? m.looked : null, m.at, m.hidden)); last = m.id }
  if (d.live) { const t = turn('{BOT_NAME}', d.live.text || '在想', [], 0, d.live.hidden); t.classList.add('now'); t.setAttribute('aria-hidden', 'true'); box.append(t) }
  box.querySelector(':scope > p')?.remove()
  if (wide && low) box.scrollTop = box.scrollHeight
}

function form() {
  $('enter').hidden = !!me; $('say').hidden = !me
  if (!me) return
  const wait = !on ? '服务没开放，现在发不了，要等站长打开' : me.left <= 0 ? '今天的次数用完了，明天再来' : busy ? '这一局正在答，答完才能接着发' : ''
  $('left').textContent = me.name + '：' + (wait || '今天还能发 ' + me.left + ' 次')
  $('fresh').hidden = !open
  $('say').querySelector('button').disabled = !!wait
}

let timer
async function refresh() {
  clearTimeout(timer)
  try { await talks(); await talk() }
  catch (e) { if (e.status === 404) { show(0); fresh = false; return } $('state').textContent = '连不上，正在重试。' }
  form()
  clearTimeout(timer)
  timer = setTimeout(refresh, document.hidden ? 15000 : busy ? 1000 : 4000)
}

async function login() {
  if (!key) return
  try { me = await api('/api/me'); localStorage.setItem('key', key) }
  catch (e) { if (e.status === 401) { key = ''; localStorage.removeItem('key') } $('error').textContent = e.message }
}

$('enter').onsubmit = async e => { e.preventDefault(); $('error').textContent = ''; key = $('key').value.trim(); $('key').value = ''; await login(); await refresh(); if (me) $('text').focus() }
$('leave').onclick = () => { key = ''; me = null; localStorage.removeItem('key'); form(); $('key').focus() }
$('fresh').onclick = () => { show(0); $('text').focus() }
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
  try { const r = await api('/api/say', { text, talk: open }); me.left = r.left; $('text').value = ''; if (!open) return show(r.talk) }
  catch (x) { $('error').textContent = x.message; if (x.status === 401) $('leave').click() }
  refresh()
}
document.onvisibilitychange = () => { if (!document.hidden) refresh() }
await login()
refresh()
