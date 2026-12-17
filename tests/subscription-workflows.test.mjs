import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'
import { readFileSync } from 'node:fs'

const server = await createServer({ server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom' })
after(() => server.close())
const { default: page } = await server.ssrLoadModule('/src/views/Subconverter.vue')

const { useSubscription, createSubscriptionForm } = await server.ssrLoadModule('/src/composables/useSubscription.js')
const { useGeneratedLinks } = await server.ssrLoadModule('/src/composables/useGeneratedLinks.js')
const { ConfigUploadService } = await server.ssrLoadModule('/src/services/configUploadService.js')
const { ShortUrlService } = await server.ssrLoadModule('/src/services/shortUrlService.js')
const { makeUrl, parseUrl } = useSubscription('https://default.example/sub?')
const { CLIENT_TYPES } = await server.ssrLoadModule('/src/config/client-types.js')


function createPage() {
  const vm = {
    ...page.data(),
    messages: [],
    $message: { success() {}, warning() {}, error() {} }
  }
  for (const [name, method] of Object.entries(page.methods)) vm[name] = method.bind(vm)
  for (const [name, computed] of Object.entries(page.computed)) {
    Object.defineProperty(vm, name, { get: () => computed.call(vm) })
  }
  vm.$message.error = message => vm.messages.push(message)
  vm.copyToClipboard = async () => true
  vm.form.clientType = 'clash'
  vm.form.customBackend = 'https://converter.example/sub?'
  vm.form.sourceSubUrl = 'https://source.example/A'
  return vm
}

const importedUrl = 'https://converter.example/sub?target=clash&url=https%3A%2F%2Fsource.example%2FA'

test('import and regenerate preserves explicit UDP', async () => {
  const vm = createPage()
  vm.loadConfig = importedUrl + '&udp=true'
  await vm.confirmLoadConfig()
  vm.makeUrlClick()
  assert.equal(new URL(vm.customSubUrl).searchParams.get('udp'), 'true')
})

test('invalid import leaves the current form unchanged', async () => {
  const vm = createPage()
  const original = structuredClone(vm.form)
  vm.loadConfig = 'https://other.example/sub?target=surge'
  await vm.confirmLoadConfig()
  assert.deepEqual(vm.form, original)
})

test('generating B invalidates the short link for A', async () => {
  const vm = createPage()
  vm.$axios = { post: async () => ({ data: { Code: 1, ShortUrl: 'https://short.example/A' } }) }
  vm.makeUrlClick()
  await vm.makeShortUrlClick()
  vm.form.sourceSubUrl = 'https://source.example/B'
  vm.makeUrlClick()
  assert.equal(vm.curtomShortSubUrl, '')
})


function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

for (const udp of ['true', 'false', null]) {
  test(`UDP round trip preserves ${udp === null ? 'absence' : udp}`, () => {
    const result = parseUrl(importedUrl + (udp === null ? '' : '&udp=' + udp))
    assert.equal(result.success, true)
    const output = makeUrl(result.form, '2', result.customParams)
    assert.equal(new URL(output).searchParams.get('udp'), udp)
  })
}

test('round trip preserves Surge version, filters, explicit booleans, and repeated custom values', () => {
  const form = createSubscriptionForm()
  Object.assign(form, {
    clientType: 'surge&ver=3',
    sourceSubUrl: 'https://source.example/A?a=1&b=2\r\nss://example',
    remoteConfig: 'https://config.example/test?token=a+b',
    excludeRemarks: '香港|日本',
    includeRemarks: 'a & b',
    filename: '节点 #1',
    emoji: false,
    scv: false,
    expand: false,
    udp: false,
    insert: true
  })
  const customParams = [{ name: 'extra', value: 'a+b' }, { name: 'extra', value: '' }]
  const url = makeUrl(form, '2', customParams)
  assert.equal(new URL(url).searchParams.get('url'), 'https://source.example/A?a=1&b=2|ss://example')
  const result = parseUrl(url)
  assert.equal(result.success, true)
  assert.equal(result.form.clientType, form.clientType)
  for (const field of ['remoteConfig', 'excludeRemarks', 'includeRemarks', 'filename', 'emoji', 'scv', 'expand', 'udp', 'insert']) {
    assert.equal(result.form[field], form[field], field)
  }
  assert.deepEqual(result.customParams, customParams)
  assert.equal(makeUrl(result.form, '2', result.customParams), url)
})

test('Clash new field name survives a round trip', () => {
  const result = parseUrl(importedUrl + '&new_name=false')
  const output = new URL(makeUrl(result.form, '2', []))
  assert.equal(output.searchParams.get('new_name'), 'false')
})

test('parameters the backend never reads are not generated and are dropped on import', () => {
  const dead = ['diydns', 'surge.doh', 'clash.doh']
  for (const clientType of ['clash', 'surge&ver=4', 'singbox']) {
    const form = createSubscriptionForm()
    Object.assign(form, { sourceSubUrl: 'ss://example', clientType })
    const params = new URL(makeUrl(form, '2', [])).searchParams
    for (const name of dead) assert.equal(params.has(name), false, name + ' must not be generated for ' + clientType)
  }

  //老链接里带着它们：不回传，也不能被当成自定义参数原样带回来
  const result = parseUrl(importedUrl + '&diydns=true&surge.doh=true&clash.doh=true&extra=keep')
  assert.equal(result.success, true)
  assert.deepEqual(result.customParams, [{ name: 'extra', value: 'keep' }])
  const output = new URL(makeUrl(result.form, '2', result.customParams)).searchParams
  for (const name of dead) assert.equal(output.has(name), false, name + ' must be dropped on import')
  assert.equal(output.get('extra'), 'keep')

  const source = readFileSync(new URL('../src/views/Subconverter.vue', import.meta.url), 'utf8')
  for (const text of ['diydns', 'surge.doh', 'clash.doh', '开启私有化DNS', 'Surge.DoH', 'Clash.DoH']) {
    assert.equal(source.includes(text), false, 'option must be removed from the page: ' + text)
  }
})

test('new switches and fields survive a round trip', () => {
  const result = parseUrl(importedUrl + '&xudp=true&tls13=true&dev_id=dev123&interval=172800&ua=clash.meta%2F1.19.0')
  const output = new URL(makeUrl(result.form, '2', []))
  assert.equal(output.searchParams.get('xudp'), 'true')
  assert.equal(output.searchParams.get('tls13'), 'true')
  assert.equal(output.searchParams.get('dev_id'), 'dev123')
  assert.equal(output.searchParams.get('interval'), '172800')
  assert.equal(output.searchParams.get('ua'), 'clash.meta/1.19.0')
})

test('update interval is only sent for formats the backend writes it into', () => {
  //后端实测：Clash 系走响应头，Surge / Surfboard 走文件首行的托管头，其余格式完全不体现
  const supported = ['Clash', 'ClashR', 'Surge', 'Surge3', 'Surfboard']
  assert.deepEqual(Object.keys(CLIENT_TYPES).sort(), [...supported, 'Loon', 'Mellow', 'Quantumult', 'QuantumultX', 'V2Ray', 'singbox', 'ss', 'ssd', 'ssr', 'sssub', 'Trojan'].sort())

  const vm = createPage()
  for (const [label, clientType] of Object.entries(CLIENT_TYPES)) {
    vm.form.clientType = clientType
    vm.form.interval = '2'
    const expects = supported.includes(label)
    assert.equal(vm.updateIntervalSupported, expects, label)
    const params = new URL(vm.makeUrl(vm.form, '2', [])).searchParams
    assert.equal(params.has('interval'), expects, label + ' interval')
    if (expects) assert.equal(params.get('interval'), '172800')
  }

  //切换到不支持的格式后，之前填的间隔留在表单里但不进链接；切回来照常发出
  vm.form.clientType = 'singbox'
  vm.form.interval = '3'
  assert.equal(new URL(vm.makeUrl(vm.form, '2', [])).searchParams.has('interval'), false)
  vm.form.clientType = 'clash'
  assert.equal(new URL(vm.makeUrl(vm.form, '2', [])).searchParams.get('interval'), '259200')

  const source = readFileSync(new URL('../src/views/Subconverter.vue', import.meta.url), 'utf8')
  assert.equal(source.includes(':disabled="!updateIntervalSupported"'), true)
})

test('SingBox-IPV6 only applies to singbox target and defaults land in generated links', () => {
  const clashForm = createSubscriptionForm()
  Object.assign(clashForm, { sourceSubUrl: 'ss://example', clientType: 'clash' })
  clashForm.tpl.singbox.ipv6 = true
  assert.equal(new URL(makeUrl(clashForm, '2', [])).searchParams.has('singbox.ipv6'), false)

  const singForm = createSubscriptionForm()
  Object.assign(singForm, { sourceSubUrl: 'ss://example', clientType: 'singbox' })
  singForm.tpl.singbox.ipv6 = true
  const params = new URL(makeUrl(singForm, '2', [])).searchParams
  assert.equal(params.get('singbox.ipv6'), '1')
  assert.equal(params.has('ua'), false)
  assert.equal(params.has('diydns'), false)
})

test('subscription UA has no default so the field is visibly optional', () => {
  assert.equal(createSubscriptionForm().diyua, '')
  const form = createSubscriptionForm()
  Object.assign(form, { sourceSubUrl: 'ss://example', clientType: 'clash' })
  const params = new URL(makeUrl(form, '2', [])).searchParams
  assert.equal(params.has('ua'), false)
  assert.equal(parseUrl(makeUrl(form, '2', [])).form.diyua, '')
  form.diyua = '   '
  assert.equal(new URL(makeUrl(form, '2', [])).searchParams.has('ua'), false)
  form.diyua = 'clash.meta/1.19.34'
  assert.equal(new URL(makeUrl(form, '2', [])).searchParams.get('ua'), 'clash.meta/1.19.34')
})

test('legacy diyua parameter imports as the custom UA field', () => {
  const { form } = parseUrl(importedUrl + '&diyua=sing-box%2F1.9.0')
  assert.equal(form.diyua, 'sing-box/1.9.0')
})

test('rule UA is independent from the subscription UA', () => {
  const form = createSubscriptionForm()
  Object.assign(form, { sourceSubUrl: 'ss://example', clientType: 'clash', ruleUA: 'RuleFetcher/1.0' })
  const params = new URL(makeUrl(form, '2', [])).searchParams
  assert.equal(params.get('rule_ua'), 'RuleFetcher/1.0')
  assert.equal(params.has('ua'), false)
  const parsed = parseUrl(importedUrl + '&ua=SubFetcher%2F2.0&rule_ua=RuleFetcher%2F1.0')
  assert.equal(parsed.success, true)
  assert.equal(parsed.form.diyua, 'SubFetcher/2.0')
  assert.equal(parsed.form.ruleUA, 'RuleFetcher/1.0')
  const roundTrip = new URL(makeUrl(parsed.form, '2', [])).searchParams
  assert.equal(roundTrip.get('rule_ua'), 'RuleFetcher/1.0')
  assert.equal(roundTrip.get('ua'), 'SubFetcher/2.0')
})

const { UA_PRESETS, searchUaPresets } = await server.ssrLoadModule('/src/config/ua-presets.js')

test('UA presets are usable as both subscription UA and rule UA', () => {
  assert.ok(UA_PRESETS.length >= 10)
  const values = UA_PRESETS.map(o => o.value)
  assert.equal(new Set(values).size, values.length)
  for (const { label, value } of UA_PRESETS) {
    assert.ok(label && value, 'preset needs label and value')
    assert.equal(value, value.trim(), 'preset value must not carry surrounding whitespace: ' + label)
  }
  const form = createSubscriptionForm()
  Object.assign(form, { sourceSubUrl: 'ss://example', clientType: 'clash' })
  const chrome = UA_PRESETS.find(o => o.label === 'Chrome').value
  form.diyua = chrome
  form.ruleUA = UA_PRESETS.find(o => o.label === 'Loon').value
  const params = new URL(makeUrl(form, '2', [])).searchParams
  assert.equal(params.get('ua'), chrome)
  assert.equal(params.get('rule_ua'), 'Loon/991 CFNetwork/3896.100.1.1.1 Darwin/27.0.0')
  const parsed = parseUrl(makeUrl(form, '2', []))
  assert.equal(parsed.form.diyua, chrome)
  assert.equal(parsed.form.ruleUA, form.ruleUA)
})

test('UA preset suggestions filter by name or value and page wires the same list to both fields', async () => {
  assert.deepEqual(searchUaPresets(''), UA_PRESETS)
  assert.deepEqual(searchUaPresets('  '), UA_PRESETS)
  assert.equal(searchUaPresets('loon').length, 1)
  assert.deepEqual(searchUaPresets('CLASH').map(o => o.label).sort(), ['Clash Party', 'FlClash', 'Sparkle', 'mihomo'])
  assert.equal(searchUaPresets('Quantumult%20X')[0].label, 'Quantumult X')
  assert.deepEqual(searchUaPresets('no-such-client'), [])

  const vm = createPage()
  const cbResults = []
  vm.uaSearch('surge', r => cbResults.push(r))
  assert.deepEqual(cbResults[0].map(o => o.label), ['Surge'])
  const source = readFileSync(new URL('../src/views/Subconverter.vue', import.meta.url), 'utf8')
  assert.equal(source.match(/v-model="form\.(diyua|ruleUA)"/g).length, 2)
  assert.equal(source.match(/:fetch-suggestions="uaSearch"/g).length, 2)
})

test('rule UA is omitted when empty', () => {
  const form = createSubscriptionForm()
  Object.assign(form, { sourceSubUrl: 'ss://example', clientType: 'clash' })
  assert.equal(new URL(makeUrl(form, '2', [])).searchParams.has('rule_ua'), false)
})

test('basic generation includes only source, target, version, and insert', () => {
  const form = createSubscriptionForm()
  Object.assign(form, { sourceSubUrl: 'ss://example', clientType: 'surge&ver=4', udp: true, remoteConfig: 'https://config.example/' })
  const params = new URL(makeUrl(form, '1', [{ name: 'x', value: 'y' }])).searchParams
  assert.deepEqual([...params.keys()], ['target', 'ver', 'url', 'insert'])
})

test('missing boolean options preserve import semantics and text fields remain strings', () => {
  const { form } = parseUrl(importedUrl)
  assert.equal(form.emoji, false)
  assert.equal(form.scv, false)
  assert.equal(form.expand, false)
  assert.equal(form.new_name, false)
  assert.equal(form.remoteConfig, '')
  const other = parseUrl(importedUrl).form
  form.tpl.singbox.ipv6 = true
  assert.equal(other.tpl.singbox.ipv6, false)
})

test('invalid import never replaces form or custom parameter state', async () => {
  for (const url of ['', 'broken', 'ftp://example/sub?target=clash&url=ss://example', importedUrl.replace('target=clash', 'target='), importedUrl.replace('url=https%3A%2F%2Fsource.example%2FA', 'url=%20')]) {
    const vm = createPage()
    const form = vm.form
    const custom = vm.customParams
    custom.push({ name: 'original', value: 'value' })
    vm.loadConfig = url
    assert.equal(await vm.confirmLoadConfig(), false, url)
    assert.equal(vm.form, form)
    assert.equal(vm.customParams, custom)
    assert.equal(vm.parsing, false)
  }
})

test('generation validates required values and chooses the configured backend internally', () => {
  const form = createSubscriptionForm()
  assert.equal(makeUrl(form, '2', []), '')
  Object.assign(form, { clientType: 'clash', sourceSubUrl: '  ' })
  assert.equal(makeUrl(form, '2', []), '')
  form.sourceSubUrl = 'ss://example'
  assert.equal(new URL(makeUrl(form, '2', [])).origin, 'https://default.example')
  form.customBackend = 'https://custom.example/sub?token=x'
  const output = new URL(makeUrl(form, '2', []))
  assert.equal(output.origin, 'https://custom.example')
  assert.equal(output.searchParams.get('token'), 'x')
  assert.equal(output.searchParams.get('target'), 'clash')
})

test('late response for A cannot replace B or end B’s pending state', async () => {
  const links = useGeneratedLinks()
  const a = deferred(), b = deferred()
  links.setLongUrl('A')
  const pendingA = links.shorten(() => a.promise)
  links.setLongUrl('B')
  const pendingB = links.shorten(() => b.promise)
  a.resolve('short A')
  assert.equal(await pendingA, null)
  assert.equal(links.importUrl, 'B')
  assert.equal(links.pending, true)
  b.resolve('short B')
  assert.equal(await pendingB, 'short B')
  assert.equal(links.importUrl, 'short B')
  assert.equal(links.pending, false)
})

test('obsolete errors are ignored; current failures reset pending and allow retry', async () => {
  const links = useGeneratedLinks()
  const a = deferred()
  links.setLongUrl('A')
  const pending = links.shorten(() => a.promise)
  links.setLongUrl('B')
  a.reject(new Error('old error'))
  assert.equal(await pending, null)
  await assert.rejects(links.shorten(async () => { throw new Error('current error') }), /current error/)
  assert.equal(links.pending, false)
  assert.equal(links.importUrl, 'B')
  await links.shorten(async () => 'short B')
  assert.equal(links.importUrl, 'short B')
})

test('duplicate shorten action does not dispatch another request', async () => {
  const links = useGeneratedLinks()
  const request = deferred()
  let calls = 0
  const shorten = () => { calls++; return request.promise }
  links.setLongUrl('A')
  const pending = links.shorten(shorten)
  assert.equal(await links.shorten(shorten), null)
  assert.equal(calls, 1)
  request.resolve('short A')
  await pending
})

test('page imports the new long link after regeneration', async () => {
  const vm = createPage()
  vm.$axios = { post: async () => ({ data: { Code: 1, ShortUrl: 'https://short.example/A' } }) }
  vm.makeUrlClick()
  await vm.makeShortUrlClick()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  let opened
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { open: url => { opened = url } } })
  try {
    vm.clashInstall()
    assert.equal(new URL(opened).searchParams.get('url'), 'https://short.example/A')
    vm.form.sourceSubUrl = 'https://source.example/B'
    vm.makeUrlClick()
    vm.clashInstall()
    assert.equal(new URL(opened).searchParams.get('url'), vm.customSubUrl)
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else delete globalThis.window
  }
})

for (const mode of ['success', 'false', 'throw']) {
  test(`upload retains URL when clipboard outcome is ${mode}`, async () => {
    let copiedUrl
    const axios = { post: async (endpoint, body) => {
      assert.equal(body.content, 'configuration')
      return { data: { code: 0, data: { url: 'https://config.example/result' } } }
    } }
    const result = await ConfigUploadService.uploadConfig(axios, 'configuration', async url => {
      copiedUrl = url
      if (mode === 'throw') throw new Error('clipboard denied')
      return mode === 'success'
    })
    assert.deepEqual(result, { url: 'https://config.example/result', copied: mode === 'success' })
    assert.equal(copiedUrl, result.url)
  })
}

test('rejected or malformed uploads never attempt copying', async () => {
  for (const data of [{ code: 1, msg: 'rejected' }, { code: 0, data: {} }, null]) {
    let copied = false
    await assert.rejects(ConfigUploadService.uploadConfig({ post: async () => ({ data }) }, 'config', async () => { copied = true }))
    assert.equal(copied, false)
  }
})

test('page blocks duplicate uploads and retains manual-copy recovery on success', async () => {
  const vm = createPage()
  const request = deferred()
  let calls = 0
  vm.$axios = { post: () => { calls++; return request.promise } }
  vm.dialogUploadConfigVisible = true
  const upload = vm.handleConfigUpload('first')
  assert.equal(vm.uploading, true)
  await vm.handleConfigUpload('second')
  vm.handleUploadCancel()
  assert.equal(vm.uploadConfig, 'first')
  assert.equal(vm.dialogUploadConfigVisible, true)
  assert.equal(calls, 1)
  // No browser clipboard exists in this test: the module must retain the upload result.
  request.resolve({ data: { code: 0, data: { url: 'https://config.example/result' } } })
  await upload
  assert.equal(vm.form.remoteConfig, 'https://config.example/result')
  assert.equal(vm.uploadResultUrl, vm.form.remoteConfig)
  assert.equal(vm.dialogUploadConfigVisible, true)
  assert.equal(vm.uploading, false)
})

test('failed upload retains existing remote config and allows retry', async () => {
  const vm = createPage()
  vm.form.remoteConfig = 'https://config.example/original'
  vm.$axios = { post: async () => { throw new Error('upload rejected') } }
  await vm.handleConfigUpload('configuration')
  assert.equal(vm.form.remoteConfig, 'https://config.example/original')
  assert.equal(vm.uploading, false)
  assert.match(vm.messages[0], /upload rejected/)
})

test('short-link resolution checks query parameters instead of the target substring', async () => {
  const fetchUrl = async (url, options) => {
    assert.equal(url, 'https://short.example/target-name')
    assert.equal(options.redirect, 'follow')
    return { url: importedUrl }
  }
  assert.equal(await ShortUrlService.resolveUrl('https://short.example/target-name', fetchUrl), importedUrl)
  const unexpectedFetch = async () => { assert.fail('direct URLs must not be fetched') }
  assert.equal(await ShortUrlService.resolveUrl(importedUrl, unexpectedFetch), importedUrl)
  assert.equal(await ShortUrlService.resolveUrl('invalid', unexpectedFetch), 'invalid')
  const cause = new TypeError('network')
  await assert.rejects(
    ShortUrlService.resolveUrl('https://short.example/a', async () => { throw cause }),
    error => {
      assert.match(error.message, /跨域/)
      assert.equal(error.cause, cause)
      return true
    }
  )
})

test('backend version URL is derived from every supported backend form', async () => {
  const { BackendService } = await server.ssrLoadModule('/src/services/backendService.js')
  const cases = [
    ['https://h.example/sub?', 'https://h.example/version'],
    ['https://h.example/sub', 'https://h.example/version'],
    ['https://h.example/sub?token=x', 'https://h.example/version'],
    ['https://h.example/api/sub?', 'https://h.example/api/version']
  ]
  for (const [backend, expected] of cases) {
    let requested
    const $axios = { get: async url => { requested = url; return { data: 'subconverter v0.9.0 backend' } } }
    await BackendService.getBackendVersion($axios, backend)
    assert.equal(requested, expected)
  }
})
