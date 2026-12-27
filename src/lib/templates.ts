export interface Wifi {
  ssid: string
  security: 'WPA' | 'WEP' | 'nopass'
  password: string
  hidden: boolean
}

export function wifiText({ ssid, security, password, hidden }: Wifi) {
  if (!ssid || (security !== 'nopass' && !password)) return ''
  const escape = (text: string) => text.replace(/[\\;,:"]/g, '\\$&')
  const fields = [`T:${security}`, `S:${escape(ssid)}`]
  if (security !== 'nopass') fields.push(`P:${escape(password)}`)
  if (hidden) fields.push('H:true')
  return `WIFI:${fields.join(';')};;`
}

export interface Contact {
  name: string
  phone: string
  email: string
  organization: string
}

export function contactText({ name, phone, email, organization }: Contact) {
  if (!name.trim()) return ''
  const escape = (text: string) => text.trim().replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n')
  const fields = ['BEGIN:VCARD', 'VERSION:3.0', `N:${escape(name)};;;;`, `FN:${escape(name)}`]
  if (organization.trim()) fields.push(`ORG:${escape(organization)}`)
  if (phone.trim()) fields.push(`TEL:${escape(phone)}`)
  if (email.trim()) fields.push(`EMAIL:${escape(email)}`)
  fields.push('END:VCARD')
  return fields.join('\r\n')
}
