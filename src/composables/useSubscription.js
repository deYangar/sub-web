import { validateForm } from '@/utils/validators'
import { processSubUrl } from '@/utils/formatters'

/**
 * 规范化远程配置链接：GitHub 网页地址（blob/raw 前缀）转为 raw.githubusercontent.com 直链
 * 网页地址抓下来是 HTML，后端解析不出规则
 */
export function normalizeRemoteConfigUrl(url) {
  if (!url) return url
  const m = url.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/)
  if (m) {
    return 'https://raw.githubusercontent.com/' + m[1] + '/' + m[2] + '/' + m[3]
  }
  return url
}

const stringParams = {
  remoteConfig: 'config',
  excludeRemarks: 'exclude',
  includeRemarks: 'include',
  filename: 'filename',
  devid: 'dev_id',
  //规则 UA 与订阅 UA（diyua）相互独立：规则 UA 管规则/远程配置/模板/脚本的拉取
  ruleUA: 'rule_ua'
}

const booleanParams = {
  emoji: 'emoji',
  nodeList: 'list',
  tfo: 'tfo',
  scv: 'scv',
  fdn: 'fdn',
  expand: 'expand',
  sort: 'sort',
  xudp: 'xudp',
  tls13: 'tls13'
}

//后端从未读取过的参数：界面已摘掉，导入老链接时静默丢弃，不回传也不落进自定义参数
const droppedParams = ['diydns', 'surge.doh', 'clash.doh']

//后端只给这几种格式写更新间隔：Clash 系走响应头 profile-update-interval，Surge / Surfboard 走文件首行的托管头
const intervalTargets = new Set(['clash', 'clashr', 'surge', 'surfboard'])

export function createSubscriptionForm() {
  return {
    sourceSubUrl: '',
    clientType: '',
    customBackend: '',
    remoteConfig: '',
    excludeRemarks: '',
    includeRemarks: '',
    filename: '',
    emoji: true,
    nodeList: false,
    extraset: false,
    sort: false,
    udp: null, // null 表示未指定，区别于显式关闭 UDP。
    tfo: false,
    scv: true,
    fdn: false,
    expand: true,
    appendType: false,
    insert: false,
    new_name: true,
    //订阅 UA：后端拉取订阅源时使用；默认留空不带参，走后端全局配置——有默认值时使用者看不出这是个可选项
    diyua: '',
    //规则 UA：后端拉取规则/远程配置/模板/脚本时使用，空串则走后端全局配置
    ruleUA: '',
    devid: '',
    interval: '',
    xudp: false,
    tls13: false,
    tpl: {
      singbox: { ipv6: false }
    }
  }
}

/** 目标格式是否支持更新间隔；clientType 形如 "surge&ver=4"。 */
export function supportsUpdateInterval(clientType) {
  return intervalTargets.has(String(clientType || '').split('&ver=')[0])
}

/** 生成和解析共享参数规则；解析成功前不修改调用方的表单。 */
export function useSubscription(defaultBackend = '') {
  const makeUrl = (form, advanced, customParams = []) => {
    if (!validateForm(form)) return ''

    const backend = form.customBackend || defaultBackend
    if (!backend) return ''

    const [target, version] = form.clientType.split('&ver=')
    const params = new URLSearchParams()
    params.set('target', target)
    if (target === 'surge' && version) params.set('ver', version)
    params.set('url', processSubUrl(form.sourceSubUrl))
    params.set('insert', form.insert)

    if (advanced === '2') {
      for (const [field, param] of Object.entries(stringParams)) {
        if (form[field]) params.set(param, form[field])
      }
      // GitHub 网页链接统一转为 raw 直链，后端才能抓到 ini/yaml 而非 HTML
      if (form.remoteConfig) params.set('config', normalizeRemoteConfigUrl(form.remoteConfig))
      if (form.appendType) params.set('append_type', true)
      for (const [field, param] of Object.entries(booleanParams)) {
        params.set(param, form[field])
      }
      if (form.udp !== null) params.set('udp', form.udp)
      if (target === 'clash') params.set('new_name', form.new_name)
      if (target === 'singbox' && form.tpl.singbox.ipv6) params.set('singbox.ipv6', '1')
      //更新间隔按天填写，后端按秒接收；目标格式不认的就不发
      if (supportsUpdateInterval(form.clientType) && form.interval !== '' && !isNaN(Number(form.interval))) params.set('interval', Math.ceil(Number(form.interval) * 86400))
      if (form.diyua.trim()) params.set('ua', form.diyua.trim())
      for (const { name, value } of customParams) {
        if (name && value !== null && value !== undefined) params.append(name, value)
      }
    }

    const separator = backend.includes('?') ? (/[?&]$/.test(backend) ? '' : '&') : '?'
    return backend + separator + params.toString()
  }

  const parseUrl = (input) => {
    const invalid = { success: false, message: '请输入正确的订阅地址!' }
    if (!input || !input.trim()) return { success: false, message: '订阅链接不能为空' }

    let url
    try {
      url = new URL(input)
    } catch {
      return invalid
    }
    if (!['http:', 'https:'].includes(url.protocol)) return invalid

    const params = url.searchParams
    const form = createSubscriptionForm()
    form.clientType = params.get('target') || ''
    form.sourceSubUrl = (params.get('url') || '').replace(/\|/g, '\n')
    if (!validateForm(form)) return invalid

    form.customBackend = url.origin + url.pathname + '?'
    const knownParams = new Set([
      'target', 'url', 'insert', 'append_type', 'udp', 'new_name', 'singbox.ipv6',
      'ua', 'diyua', 'rule_ua', 'interval', ...droppedParams,
      ...Object.values(stringParams), ...Object.values(booleanParams)
    ])
    if (form.clientType === 'surge') {
      form.clientType += '&ver=' + (params.get('ver') || '4')
      knownParams.add('ver')
    }
    for (const [field, param] of Object.entries(stringParams)) {
      form[field] = params.get(param) || ''
    }
    if (form.remoteConfig) form.remoteConfig = normalizeRemoteConfigUrl(form.remoteConfig)
    // 保留既有导入语义：缺失的布尔选项为 false，UDP 单独保留未指定状态。
    for (const [field, param] of Object.entries(booleanParams)) {
      form[field] = params.get(param) === 'true'
    }
    form.insert = params.get('insert') === 'true'
    form.appendType = params.get('append_type') === 'true'
    form.udp = params.has('udp') ? params.get('udp') === 'true' : null
    form.tpl.singbox.ipv6 = ['1', 'true'].includes(params.get('singbox.ipv6'))
    //更新间隔按秒存储，回填为天数展示
    form.interval = params.has('interval') ? Math.ceil(Number(params.get('interval')) / 86400) : ''
    form.diyua = params.get('ua') || params.get('diyua') || ''
    form.new_name = params.get('new_name') === 'true'

    const customParams = Array.from(params.entries())
      .filter(([name]) => !knownParams.has(name))
      .map(([name, value]) => ({ name, value }))
    return { success: true, form, customParams }
  }

  return { makeUrl, parseUrl }
}
