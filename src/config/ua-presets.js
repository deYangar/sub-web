// 订阅UA / 规则UA 共用的预设列表，value 即 User-Agent 字符串本身
// 机场与规则站识别 UA 基本只看前缀，版本号落后一般不影响；各值出处见提交说明
export const UA_PRESETS = [
  { label: 'mihomo', value: 'clash.meta/1.19.34' },
  { label: 'Clash Party', value: 'mihomo.party/v2.0.5 (clash.meta)' },
  { label: 'Sparkle', value: 'clash.meta/alpha-1341769' },
  { label: 'FlClash', value: 'FlClash/v0.9.5 clash-verge Platform/windows' },
  { label: 'Loon', value: 'Loon/991 CFNetwork/3896.100.1.1.1 Darwin/27.0.0' },
  { label: 'Surge', value: 'Surge iOS/3618' },
  { label: 'Quantumult X', value: 'Quantumult%20X/1.0.29 (iPhone14,5; iOS 15.4.1)' },
  { label: 'Surfboard', value: 'Surfboard Profile Fetcher/2.14.0 (Build 168)' },
  { label: 'sing-box', value: 'SFI/1.12.1 (Build 1; sing-box 1.11.3; language en_US)' },
  { label: 'Chrome', value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36' }
];

/** 按名称或 UA 内容筛选预设，空关键字返回全部 */
export function searchUaPresets(queryString) {
  const q = (queryString || '').trim().toLowerCase();
  if (!q) return UA_PRESETS;
  return UA_PRESETS.filter(o => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q));
}
