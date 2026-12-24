const $ = id => document.getElementById(id)
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e }

async function api(path, body) {
  const r = await fetch('/api/admin' + path, { method: body ? 'POST' : 'GET', headers: body && { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
  const d = await r.json().catch(() => ({ error: '服务器没有回应，稍后再试。' }))
  if (!r.ok) throw new Error(d.error)
  return d
}
const act = f => async e => { e?.preventDefault(); $('error').textContent = ''; try { await f(); await draw() } catch (x) { $('error').textContent = x.message } }
function fresh(name, key) { $('fresh').replaceChildren(name + ' 的密钥，只显示这一次：', el('code', key)) }

let on = false
async function draw() {
  const d = await api('')
  on = d.on
  $('max').value = d.max
  $('service').textContent = !d.token ? '还没填模型网关密钥，填好才能开放。' : on ? '开放中。' : '已关闭：没有人能说话，旧对局照样能看。'
  $('toggle').textContent = on ? '关闭服务' : '开放服务'
  $('toggle').className = on ? 'danger' : ''
  $('toggle').disabled = !on && !d.token
  $('keys').replaceChildren(...d.keys.map(k => {
    const li = el('li'), btn = (text, what, cls, ask) => { const b = el('button', text, cls); b.setAttribute('aria-label', text + '：' + k.name); b.onclick = act(async () => { if (ask && !confirm(ask)) return; const r = await api('/key', { id: k.id, do: what }); if (r.key) fresh(k.name, r.key) }); return b }
    const daily = el('button', '改次数', 'plain'); daily.setAttribute('aria-label', '改次数：' + k.name)
    daily.onclick = act(async () => { const n = prompt(k.name + ' 每天能发几次，1 到 500：', k.daily); if (n !== null) await api('/key', { id: k.id, do: 'daily', daily: Number(n) }) })
    li.append(el('span', `${k.name}：${k.enabled ? '可用' : '已停用'}，今天剩 ${k.left}/${k.daily} 次`),
      k.enabled ? btn('停用', 'disable', 'plain') : btn('启用', 'enable', 'plain'),
      daily,
      btn('换密钥', 'rotate', 'plain', `${k.name} 手里的旧密钥会马上失效。继续？`),
      btn('删除', 'delete', 'danger', `删掉 ${k.name} 的密钥，对局会留着。继续？`))
    return li
  }))
  if (!d.keys.length) $('keys').append(el('li', '还没有密钥，在上面新建一个。'))
  $('talks').replaceChildren(...d.talks.map(t => {
    const li = el('li'), b = el('button', '删除', 'danger'); b.setAttribute('aria-label', '删除：' + t.title)
    b.onclick = act(async () => { if (confirm(`删掉对局“${t.title}”和里面的全部对话。不能恢复。继续？`)) await api('/drop', { id: t.id }) })
    li.append(el('span', `${t.title}：${t.n} 条${t.busy ? '，正在答' : ''}`), b)
    return li
  }))
  if (!d.talks.length) $('talks').append(el('li', '还没有对局。'))
}

$('toggle').onclick = act(() => api('/service', { on: !on }))
$('token').onsubmit = act(async () => { await api('/token', { token: $('tok').value.trim() }); $('tok').value = '' })
$('limit').onsubmit = act(() => api('/max', { max: Number($('max').value) }))
$('new').onsubmit = act(async () => { const name = $('name').value.trim(); const r = await api('/new', { name, daily: Number($('daily').value) }); $('name').value = ''; fresh(name, r.key) })
act(async () => {})()
