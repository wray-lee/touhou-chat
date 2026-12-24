const $ = id => document.getElementById(id)
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e }
let key = localStorage.getItem('key') || '', me = null, open = 0, fresh = false, last = 0, on = false, busy = false, tick = 0, since = 0, seq = 0 // fresh: the next message starts a new talk
const reduce = matchMedia('(prefers-reduced-motion: reduce)')
const waited = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return s < 60 ? s + ' 秒' : Math.floor(s / 60) + ' 分 ' + String(s % 60).padStart(2, '0') + ' 秒' }
const stopWait = () => { if (tick) { clearInterval(tick); tick = 0 }; since = 0 }
function yinYang() {
  const ns = 'http://www.w3.org/2000/svg', mk = (t, a) => { const n = document.createElementNS(ns, t); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); return n }
  const s = mk('svg', { viewBox: '0 0 24 24', class: 'orb', 'aria-hidden': 'true' })
  s.append(mk('circle', { cx: '12', cy: '12', r: '10.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5' }),
    mk('path', { fill: 'currentColor', 'fill-rule': 'evenodd', d: 'M12 1.5a10.5 10.5 0 0 1 0 21 5.25 5.25 0 0 1 0-10.5 5.25 5.25 0 0 0 0-10.5zM12 15.75a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z' }),
    mk('circle', { cx: '12', cy: '6.75', r: '1.5', fill: 'currentColor' }))
  return s
}
function swap(update, focus) {
  if (!document.startViewTransition || reduce.matches) { update(); focus?.(); return }
  const t = document.startViewTransition(update)
  if (focus) t.finished.finally(focus)
}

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

function turn(who, text, looked, at, hidden, seal) {
  const t = el('div', '', 'turn'), side = el('div'), head = el('div', '', 'side-head'), main = el('div')
  head.append(el('b', who))
  if (seal) { const s = el('span', '答', 'seal'); s.setAttribute('aria-hidden', 'true'); head.append(s) }
  side.append(head)
  if (at) { const w = el('time', new Date(at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })); w.dateTime = new Date(at).toISOString(); side.append(w) }
  main.append(el('p', text))
  if (looked?.length) main.append(steps(looked))
  if (hidden) main.append(el('p', at ? '联网查了 ' + hidden + ' 次，{BOT_NAME} 还没公开查了什么。' : '正在联网查，已经查了 ' + hidden + ' 次。', at ? 'looked wait' : 'looked'))
  else if (looked && !looked.length && at) main.append(el('p', '没有联网，凭记忆答的。', 'looked'))
  t.append(side, main)
  return t
}

function clear() { stopWait(); last = 0; busy = false; $('log').replaceChildren() }
function markNav() { for (const b of $('talks').querySelectorAll('button')) { if (Number(b.dataset.id) === open) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current') } }
function paint(d, init) {
  const box = $('log'), wide = getComputedStyle(box).overflowY === 'auto', low = init || box.scrollHeight - box.scrollTop - box.clientHeight < 80
  busy = !!d.live
  $('who').textContent = d.title
  box.querySelector(':scope > p')?.remove()
  const first = last === 0, prevNow = box.querySelector('.now')
  for (const m of d.msgs) {
    if (m.id <= last) continue // two refreshes can overlap
    const node = turn(m.role === 'user' ? m.name : m.role === 'claude' ? '{BOT_NAME}' : '提示', m.text, m.role === 'claude' ? m.looked : null, m.at, m.hidden, m.role === 'claude')
    if (!first) node.classList.add('fresh')
    prevNow ? box.insertBefore(node, prevNow) : box.append(node)
    last = m.id
  }
  if (d.live) {
    const text = d.live.text || '在想', hiddenNote = d.live.hidden ? '正在联网查，已经查了 ' + d.live.hidden + ' 次。' : ''
    if (!prevNow) {
      const t = turn('{BOT_NAME}', text, [], 0, d.live.hidden, false), wait = el('span', '', 'thinking'), clk = el('span', waited(d.live.ms ?? 0), 'elapsed')
      t.classList.add('now'); t.setAttribute('aria-hidden', 'true')
      wait.append(yinYang(), clk); t.firstChild.append(wait); box.append(t)
      stopWait(); since = Date.now() - (d.live.ms ?? 0)
      tick = setInterval(() => { const c = box.querySelector('.now .elapsed'); if (c) c.textContent = waited(Date.now() - since) }, 1000)
    } else {
      const p = prevNow.querySelector('p'); if (p && p.textContent !== text) p.textContent = text
      let h = prevNow.querySelector('.looked')
      if (hiddenNote) { if (!h) { h = el('p', hiddenNote, 'looked'); prevNow.lastChild.append(h) } else if (h.textContent !== hiddenNote) h.textContent = hiddenNote }
      else h?.remove()
    }
  } else if (prevNow) { stopWait(); prevNow.remove() }
  if (wide && low) box.scrollTop = init && !busy ? 0 : box.scrollHeight
  else if (!wide && init && busy) box.querySelector('.now')?.scrollIntoView({ block: 'end' })
}
async function show(id, animate = false, focus = null) {
  if (id && id === open) return
  const my = ++seq
  if (!animate) { open = id; fresh = !id; clear(); history.replaceState(null, '', '#' + (id || '')); return refresh() }
  if (!id) {
    open = 0; fresh = true; clearTimeout(timer)
    swap(() => { clear(); history.replaceState(null, '', '#'); markNav(); $('who').textContent = me ? '新对局' : '还没有对局'; $('log').replaceChildren(el('p', me ? '写下第一句，就开一局新的。' : '填好密钥就能开第一局。')); form() }, () => { if (my === seq) focus?.() })
    return refresh()
  }
  let d
  try { d = await api(`/api/talk?id=${id}&after=0`) }
  catch (e) { if (my !== seq) return; if (e.status === 404) return show(0); $('state').textContent = '连不上，正在重试。'; return refresh() }
  if (my !== seq) return
  clearTimeout(timer)
  swap(() => { open = id; fresh = false; clear(); history.replaceState(null, '', '#' + id); markNav(); paint(d, true); form() }, () => { if (my === seq) (focus || (() => $('who').focus({ preventScroll: true })))() })
  timer = setTimeout(refresh, document.hidden ? 15000 : d.live ? 1000 : 4000)
}

async function talks() {
  const d = await api('/api/talks')
  on = d.on
  $('text').maxLength = d.max; $('max').textContent = '，最多 ' + d.max + ' 字'
  $('state').textContent = on ? '开放中。有密钥的人能说话，所有人都能看。' : '现在没开放，只能看以前的对局。'
  $('talks').replaceChildren(...d.talks.map(t => {
    const li = el('li'), b = el('button', t.title)
    b.dataset.id = t.id
    b.append(el('small', t.busy ? '{BOT_NAME} 正在答' : t.n + ' 条', t.busy ? 'busy' : ''))
    if (t.id === open) b.setAttribute('aria-current', 'true')
    b.onclick = () => show(t.id, true)
    li.append(b)
    return li
  }))
  if (!d.talks.length) $('talks').append(el('li', '还没有对局'))
  if (!open && !fresh) { const want = Number(location.hash.slice(1)); const t = d.talks.find(t => t.id === want) || d.talks[0]; if (t) show(t.id) }
}

async function talk() {
  if (!open) { $('who').textContent = me ? '新对局' : '还没有对局'; $('log').replaceChildren(el('p', me ? '写下第一句，就开一局新的。' : '填好密钥就能开第一局。')); return }
  const id = open, my = seq, box = $('log'), d = await api(`/api/talk?id=${id}&after=${last}`)
  if (id !== open || my !== seq) return
  if (box.querySelector('.looked.wait') && d.msgs.some(m => m.role === 'claude')) { clear(); return talk() } // a new answer can publish what earlier ones hid
  paint(d, false)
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
$('fresh').onclick = () => show(0, true, () => $('text').focus())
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
