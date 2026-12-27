import { calculatePriceVersionMetrics, fabricConsumptionKg } from './calculations.mjs'
import { formatFinalGarmentPrice } from './format.mjs'

// Synthetic scenarios for #266. A refresh restores the original prices.
const more = location.pathname === '/more'
const plans = [
  { name:'素色', swatch:'plain', qty:10000, length:96, fabric:66, trim:3.6 },
  { name:'彩条', swatch:'striped', qty:8000, length:100.6, fabric:66, trim:3.6 },
]
if (more) plans.push({ name:'印花', swatch:'printed', qty:5000, length:104, fabric:70, trim:3.8 })

const fields = [
  { key:'fabric', name:'面料', title:'棉混纺针织布', unit:'kg' },
  { key:'trim', name:'辅料', title:'领标及包装', unit:'套' },
]
const $ = id => document.getElementById(id)
const number = new Intl.NumberFormat('zh-CN', { minimumFractionDigits:2, maximumFractionDigits:4 })
const price = value => '¥' + number.format(value)
const money = value => '¥' + value.toFixed(2)
const qty = n => n.toLocaleString('zh-CN') + ' 件'
const swatch = p => '<i aria-hidden="true" class="swatch ' + p.swatch + '"></i>'
const labels = ['面料','辅料','加工费','其他费用']
let current = 1
let draft = { ...plans[current], fabric:72, trim:more ? 4 : plans[current].trim }
let destination = null
const changed = () => fields.filter(f => draft[f.key] !== plans[current][f.key])
const valid = () => fields.every(f => Number.isFinite(draft[f.key]))
const fabricLine = p => ({
  segmentLengthCm:p.length, netWidthCm:150, gsm:185, lossRate:5, purchaseUnit:'kg', unitPrice:p.fabric,
})
function metrics(p) {
  return calculatePriceVersionMetrics({
    pricingParameters:{ laborCurrency:'CNY', usdCnyRate:null, markupRate:5 },
    fabrics:[fabricLine(p)], trims:[{ usage:1, unitPrice:p.trim, lossRate:0 }],
    labor:{value:3}, otherCosts:[{amount:1}],
  })
}
if (more) {
  $('example').href = '/'
  $('example').textContent = '查看双方案示例 ↗'
}
$('total').textContent = qty(plans.reduce((sum, p) => sum + p.qty, 0))

function renderPlan() {
  $('shirt').setAttribute('class', draft.swatch)
  $('tabs').innerHTML = plans.map((p,i) => `
    <button type="button" aria-pressed="${i===current}" data-index="${i}">
      ${swatch(p)}${p.name}<small>${qty(p.qty)}</small>
    </button>`).join('')
  $('detail').textContent = draft.name + ' · 成本明细'
  $('cost-label').textContent = draft.name + ' · 单件成本'
  $('rows').innerHTML = fields.map(f => `
    <div class="grid entry">
      <div class="product"><span>${f.name}</span><b>${f.title}</b></div>
      <div class="usage">${f.key==='fabric' ? fabricConsumptionKg(fabricLine(draft)).toFixed(4) : 1} ${f.unit}/件</div>
      <div class="edit"><label>
        <input type="text" inputmode="decimal" autocomplete="off" data-key="${f.key}" aria-label="${f.name}单价（元/${f.unit}）"
          aria-describedby="warning" value="${draft[f.key]}" maxlength="12">
        <span>元/${f.unit}</span></label><small id="old-${f.key}"></small>
      </div>
      <strong class="row-price" id="amount-${f.key}"></strong>
    </div>`).join('')
  update()
}
function update() {
  const dirty = changed().length > 0
  $('status').textContent = dirty ? '未保存' : '已保存'
  $('status').className = dirty ? 'dirty' : ''
  $('undo').hidden = !dirty
  $('warning').hidden = valid()
  $('save').disabled = !dirty || !valid()
  for (const f of fields) {
    const old = plans[current][f.key]
    const input = document.querySelector('[data-key="' + f.key + '"]')
    input.setAttribute('aria-invalid', String(!Number.isFinite(draft[f.key])))
    input.parentElement.classList.toggle('modified', old !== draft[f.key])
    $('old-' + f.key).textContent = old === draft[f.key] ? '' : '原价 ' + price(old)
  }
  const m = metrics(draft)
  const parts = [m.fabricCost,m.trimCost,m.laborRmb,m.otherCost]
  $('cost').textContent = valid() ? money(m.preMarkupTotal) : '—'
  $('sale').textContent = valid() ? formatFinalGarmentPrice(m.garmentSellingPrice) : '—'
  $('amount-fabric').textContent = Number.isFinite(draft.fabric) ? money(m.fabricCost) : '—'
  $('amount-trim').textContent = Number.isFinite(draft.trim) ? money(m.trimCost) : '—'
  document.querySelector('.track').hidden = !valid()
  document.querySelectorAll('.track i').forEach((el,i) => { el.style.flexGrow = valid() ? parts[i] : 0 })
  $('legend').innerHTML = parts.map((v,i) =>
    '<span>' + labels[i] + ' <b>' + (Number.isFinite(v) ? money(v) : '—') + '</b></span>').join('')
  if (!$('comparison').hidden) renderComparison()
}
function renderComparison() {
  document.querySelector('tbody').innerHTML = plans.map((saved,i) => {
    const p = i === current ? draft : saved
    const m = metrics(p)
    const show = i !== current || valid()
    return `<tr class="${i===current?'active':''}">
      <th scope="row">${p.name}${i===current && changed().length ? '<small>未保存</small>' : ''}</th>
      <td>${Number.isFinite(p.fabric) ? number.format(p.fabric) : '—'}</td>
      <td>${Number.isFinite(p.trim) ? number.format(p.trim) : '—'}</td>
      <td>${show ? m.preMarkupTotal.toFixed(2) : '—'}</td>
      <td>${show ? formatFinalGarmentPrice(m.garmentSellingPrice,'') : '—'}</td></tr>`
  }).join('')
}

function switchTo(index) {
  current = index
  draft = { ...plans[current] }
  renderPlan()
  document.querySelector('[aria-pressed="true"]').focus({preventScroll:true})
}

// Manual edits always stay with their source. Only explicit checkboxes add a target.
function preview(target = null) {
  if (!valid()) {
    document.querySelector('[aria-invalid="true"]').focus()
    return
  }
  if (!changed().length) {
    if (target !== null) switchTo(target)
    return
  }
  destination = target
  $('question').textContent = '保存' + draft.name + '的修改'
  $('commit').textContent = destination === null ? '保存' : '保存并切换到' + plans[destination].name
  $('changes').innerHTML = changed().map(({key,name,unit,title}) => {
    const before = plans[current][key]
    const after = draft[key]
    const choices = plans.map((p,i) => {
      if (i===current || p[key]===after) return ''
      const different = before !== p[key]
      return `<label class="choice">
        <input type="checkbox" data-for="${i}" data-field="${key}">
        <span>${p.name}也改为 <b>${price(after)}/${unit}</b></span>
        <small class="${different?'different':''}">原价 ${price(p[key])}/${unit}</small>
      </label>`
    }).join('')
    return `<section class="change">
      <div class="line header"><h3>${name}单价</h3><span>${title}</span></div>
      <div class="line source"><div class="line">${swatch(draft)}${draft.name}</div>
        <div class="line"><del>${price(before)}</del><span>→</span><b>${price(after)}/${unit}</b></div></div>
      ${choices}
    </section>`
  }).join('')
  updateSelection()
  $('confirm').showModal()
}

function checked() {
  return Array.from($('changes').querySelectorAll('input:checked'), el => ({
    index:Number(el.dataset.for), key:el.dataset.field,
  }))
}
function updateSelection() {
  const selected = checked()
  for (const input of $('changes').querySelectorAll('input')) {
    const {field, for:index} = input.dataset
    const unit = fields.find(f => f.key === field).unit
    const old = plans[index][field]
    const label = input.parentElement.querySelector('small')
    label.textContent = (input.checked && old !== plans[current][field] ? '将覆盖原价 ' : '原价 ') + price(old) + '/' + unit
  }
  const extra = selected.map(({index,key}) => plans[index].name +
    (changed().length > 1 ? fields.find(f => f.key === key).name : ''))
  $('result').textContent = extra.length ? '同时修改' + extra.join('、') : '只改' + draft.name
}
function commit() {
  const edits = checked()
  const lines = changed().map(f => {
    const names = [draft.name,...edits.filter(e => e.key===f.key).map(e => plans[e.index].name)]
    return names.join('、') + '的' + f.name + '单价 ' + price(draft[f.key]) + '/' + f.unit
  })
  plans[current] = { ...draft }
  for (const {index,key} of edits) plans[index][key] = draft[key]
  const next = destination
  $('confirm').close()
  if (next===null) {
    update()
    $('compare').focus({preventScroll:true})
  } else switchTo(next)
  $('receipt').textContent = '已保存　' + lines.join('　·　')
}
$('tabs').onclick = event => {
  const button = event.target.closest('button')
  if (button && +button.dataset.index !== current) {
    $('receipt').textContent = ''
    preview(+button.dataset.index)
  }
}
$('rows').oninput = event => {
  const el = event.target
  const value = el.value.trim()
  draft[el.dataset.key] = /^(?:\d+\.?\d{0,4}|\.\d{1,4})$/.test(value) && Number(value)<=99999 ? Number(value) : NaN
  $('receipt').textContent = ''
  update()
}
$('compare').onclick = () => {
  const show = $('comparison').hidden
  $('comparison').hidden = !show
  $('compare').setAttribute('aria-expanded', String(show))
  $('compare').textContent = show ? '收起对比' : '对比方案'
  if (show) renderComparison()
}
$('undo').onclick = () => {
  $('receipt').textContent = ''
  switchTo(current)
}
$('save').onclick = () => preview()
$('changes').onchange = updateSelection
$('commit').onclick = commit
$('cancel').onclick = $('close').onclick = () => $('confirm').close()
$('confirm').onclose = () => { destination = null }
renderPlan()
if (location.pathname === '/save' || more) preview()
