import { describe, expect, it } from 'vitest'
import { contactText, wifiText } from '../src/lib/templates'
import { makeQrSvg, PRESETS } from '../src/lib/qr'

describe('结构化二维码', () => {
  it('Wi-Fi 保留空格并转义特殊字符，开放网络不会带入密码', () => {
    const wifi = { ssid: ' 网络;,:\\', security: 'WPA', password: 'P";\\,:', hidden: true } as const
    expect(wifiText(wifi)).toBe('WIFI:T:WPA;S: 网络\\;\\,\\:\\\\;P:P\\"\\;\\\\\\,\\:;H:true;;')
    expect(wifiText({ ...wifi, password: '' })).toBe('')
    expect(wifiText({ ...wifi, ssid: '' })).toBe('')
    expect(wifiText({ ...wifi, ssid: 'free', security: 'nopass', hidden: false })).toBe('WIFI:T:nopass;S:free;;')
  })

  it('vCard 使用 CRLF 并转义换行和分隔符，跳过空字段，按编码后的字节限制', () => {
    const contact = { name: '花,园', phone: '+1 555 0100', organization: '甲;乙\\丙\nTEL:xxx', email: '' }
    expect(contactText(contact)).toBe('BEGIN:VCARD\r\nVERSION:3.0\r\nN:花\\,园;;;;\r\nFN:花\\,园\r\nORG:甲\\;乙\\\\丙\\nTEL:xxx\r\nTEL:+1 555 0100\r\nEND:VCARD')
    expect(contactText({ ...contact, name: ' ' })).toBe('')
    expect(() => makeQrSvg(contactText({ ...contact, name: '花'.repeat(220) }), {
      ...PRESETS[0], shape: 'square', logo: '', gradient: false,
    })).toThrow('超出')
  })
})
