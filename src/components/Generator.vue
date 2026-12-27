<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { contactText, wifiText, type Wifi } from '../lib/templates'
import Icon from './Icon.vue'
import { MAX_TEXT_BYTES, PRESETS, makeQrSvg, textBytes, type QrStyle, type Shape } from '../lib/qr'
import { dataUrlToBlob, decodeCanvas, imageCanvas, rasterize, saveBlob } from '../lib/image'

defineOptions({ name: 'QrGenerator' })

const plainText = defineModel<string>({ required: true })
const modes = { text: '文字 / 网址', wifi: 'Wi-Fi', contact: '联系人' }
const mode = ref<keyof typeof modes>('text')
const wifi = reactive<Wifi>({ ssid: '', password: '', security: 'WPA', hidden: false })
const contact = reactive({ name: '', phone: '', email: '', organization: '' })
const reveal = ref(false)
const content = computed(() => mode.value === 'wifi' ? wifiText(wifi) : mode.value === 'contact' ? contactText(contact) : plainText.value)
const preview = ref<HTMLElement>()
const compact = window.matchMedia('(max-width: 620px)')
const expanded = ref(!compact.matches)
function layout() { expanded.value = !compact.matches }
function mask() { reveal.value = false }
function clearPassword() {
  mask()
  wifi.password = ''
}
function useText() { mode.value = 'text' }
function clearContact() {
  Object.assign(contact, { name: '', phone: '', email: '', organization: '' })
}
function clearWifi() {
  clearPassword()
  wifi.ssid = ''
  wifi.hidden = false
}
compact.addEventListener('change', layout)
window.addEventListener('blur', mask)
watch([mode, () => wifi.security], clearPassword)
defineExpose({ useText, clearPassword })
const emit = defineEmits<{ notify: [text: string] }>()
const style = reactive<QrStyle>({ foreground: PRESETS[1].foreground, background: PRESETS[1].background, accent: PRESETS[1].accent, gradient: false, shape: 'rounded', logo: '', level: 'H', centerText: '', caption: '' })
const hasCenterOverlay = computed(() => !!(style.logo || style.centerText?.trim()))
const shapes: { value: Shape; label: string }[] = [{ value: 'square', label: '方块' }, { value: 'rounded', label: '圆角' }, { value: 'dots', label: '圆点' }, { value: 'pill', label: '胶囊' }, { value: 'diamond', label: '菱形' }]
const size = ref(1024)
const png = ref('')
const svg = ref('')
const error = ref('')
const actionError = ref('')
const busy = ref(false)
const logoBusy = ref(false)
const bytes = computed(() => textBytes(content.value))
const ready = computed(() => !!png.value && !busy.value && !logoBusy.value && !error.value)
const verified = shallowRef<{ style: QrStyle; size: number }>()
const styleChanged = computed(() => {
  const last = verified.value
  const keys = Object.keys(style) as (keyof QrStyle)[]
  return last && (last.size !== size.value || keys.some(key => style[key] !== last.style[key]))
})
function restoreStyle() {
  if (!verified.value || logoBusy.value) return
  Object.assign(style, verified.value.style)
  size.value = verified.value.size
}
const activePreset = computed(() => PRESETS.findIndex(preset => preset.foreground === style.foreground && preset.background === style.background && preset.accent === style.accent))
let controller: AbortController | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let alive = true
let lastContent = content.value

watch([content, style, size], () => {
  clearTimeout(timer)
  controller?.abort()
  const contentChanged = content.value !== lastContent
  lastContent = content.value
  if (contentChanged || !content.value.length) {
    png.value = ''
    svg.value = ''
  }
  error.value = ''
  actionError.value = ''
  busy.value = false
  if (!content.value.length) return
  if (bytes.value > MAX_TEXT_BYTES) {
    error.value = `内容过长，超出 ${bytes.value - MAX_TEXT_BYTES} 字节，原文已保留`
    return
  }
  busy.value = true
  const request = new AbortController()
  controller = request
  timer = setTimeout(async () => {
    try {
      const result = makeQrSvg(content.value, style)
      const original = content.value
      const canvas = await rasterize(result.svg, size.value, request.signal)
      const decoded = await decodeCanvas(canvas, request.signal)
      if (request.signal.aborted || !alive) return
      if (decoded !== original) throw new Error('当前样式不易识别，请增大尺寸、移除 Logo 或改用方块码点')
      svg.value = result.svg
      png.value = canvas.toDataURL('image/png')
      verified.value = { style: { ...style }, size: size.value }
    } catch (cause) {
      if (!request.signal.aborted && alive) {
        png.value = ''
        svg.value = ''
        error.value = cause instanceof Error ? cause.message : '生成失败，请重新输入'
      }
    } finally {
      if (!request.signal.aborted && alive) busy.value = false
    }
  }, 220)
}, { deep: true, immediate: true })

function setPreset(index: number) {
  const { foreground, background, accent } = PRESETS[index]
  style.foreground = foreground
  style.background = background
  style.accent = accent
}
async function pasteText() {
  try {
    if (!navigator.clipboard?.readText) throw new Error('无法读取剪贴板，请使用 Ctrl / ⌘ + V 粘贴')
    const previous = plainText.value
    const value = await navigator.clipboard.readText()
    if (alive && mode.value === 'text' && previous === plainText.value) plainText.value = value
  } catch { actionError.value = '无法读取剪贴板，请点击输入框后按 Ctrl / ⌘ + V 粘贴' }
}
async function uploadLogo(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  logoBusy.value = true
  actionError.value = ''
  try {
    const image = await imageCanvas(file, 256, { fillBackground: false })
    if (alive) { style.logo = image.toDataURL('image/png'); style.centerText = '' }
  } catch (cause) { if (alive) actionError.value = cause instanceof Error ? cause.message : 'Logo 读取失败' }
  finally { if (alive) logoBusy.value = false }
}
async function exportImage(format: 'png' | 'svg') {
  if (!ready.value) return
  actionError.value = ''
  try {
    if (window.funqr) {
      if (window.funqr.saveFile(format === 'png' ? png.value : svg.value, format)) emit('notify', '已保存二维码')
      return
    }
    const blob = format === 'svg' ? new Blob([svg.value], { type: 'image/svg+xml' }) : dataUrlToBlob(png.value)
    saveBlob(blob, `FunQR-${size.value}.${format}`)
    emit('notify', '已开始下载二维码')
  } catch (cause) { actionError.value = cause instanceof Error ? cause.message : '保存失败，请重试' }
}
async function copyImage() {
  if (!ready.value) return
  actionError.value = ''
  try {
    if (window.utools?.copyImage) {
      if (!window.utools.copyImage(png.value)) throw new Error('复制失败')
    } else {
      if (!navigator.clipboard?.write || !window.ClipboardItem) throw new Error('当前环境不支持复制图片，请下载 PNG')
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': dataUrlToBlob(png.value) })])
    }
    emit('notify', '二维码图片已复制')
  } catch (cause) { actionError.value = cause instanceof Error ? cause.message : '复制失败，请下载 PNG' }
}
onUnmounted(() => {
  alive = false
  clearTimeout(timer)
  controller?.abort()
  compact.removeEventListener('change', layout)
  window.removeEventListener('blur', mask)
})
</script>

<template>
  <div class="generator workspace">
    <section class="editor-column" aria-label="二维码内容">
      <div class="content-tabs" role="group" aria-label="二维码类型">
        <button v-for="(label, key) in modes" :key="key" :aria-pressed="mode === key" @click="mode = key">{{ label }}</button>
        <button v-if="mode !== 'text'" class="clear-template" @click="mode === 'wifi' ? clearWifi() : clearContact()">清空</button>
      </div>
      <template v-if="mode === 'text'">
        <div class="text-editor" :class="{ invalid: bytes > MAX_TEXT_BYTES }">
          <label class="sr-only" for="qr-content">二维码内容</label>
          <textarea id="qr-content" v-model="plainText" spellcheck="false" placeholder="输入文字、网址，或粘贴一段想分享的内容…" />
          <div class="editor-tools">
            <button @click="pasteText"><Icon name="clipboard" />粘贴内容</button>
            <button v-if="plainText" class="clear-text" @click="plainText = ''">清空</button>
            <span :class="{ danger: bytes > MAX_TEXT_BYTES }">{{ bytes }} / {{ MAX_TEXT_BYTES }} 字节</span>
          </div>
        </div>
        <button v-if="!plainText" class="sample-link" @click="plainText = 'https://farfarfun.github.io'">试试示例网址 <Icon name="arrow" /></button>
      </template>
      <div v-else-if="mode === 'wifi'" class="template-fields">
        <label>网络名称<input v-model="wifi.ssid" autocomplete="off" spellcheck="false" placeholder="SSID" /></label>
        <label>安全类型<select v-model="wifi.security">
          <option value="WPA">WPA / WPA2</option><option value="WEP">WEP</option><option value="nopass">开放网络</option>
        </select></label>
        <div v-if="wifi.security !== 'nopass'" class="password-box">
          <input v-model="wifi.password" aria-label="Wi-Fi 密码" :type="reveal ? 'text' : 'password'" autocomplete="new-password" spellcheck="false" placeholder="Wi-Fi 密码" />
          <button :aria-pressed="reveal" @click="reveal = !reveal">{{ reveal ? '隐藏' : '显示' }}</button>
        </div>
        <label class="hidden-network"><input v-model="wifi.hidden" type="checkbox" />隐藏网络</label>
        <p class="template-tip">{{ wifi.security === 'nopass' ? '仅写入网络名称与连接设置' : '扫码者可读取密码，请谨慎分享' }}</p>
      </div>
      <div v-else class="template-fields">
        <label>姓名<input v-model="contact.name" autocomplete="off" placeholder="必填" /></label>
        <label>电话<input v-model="contact.phone" type="tel" autocomplete="off" placeholder="选填" /></label>
        <label>电子邮箱<input v-model="contact.email" type="email" autocomplete="off" placeholder="选填" /></label>
        <label>单位<input v-model="contact.organization" autocomplete="off" placeholder="选填" /></label>
      </div>
      <div v-if="mode !== 'text' || plainText" class="input-tip">
        <template v-if="mode === 'text'"><Icon name="shield" />内容仅在本机处理，不保存历史记录</template>
        <template v-else>
          <details v-if="content" class="template-preview">
            <summary>查看写入字段</summary>
            <pre>{{ mode === 'wifi' ? wifiText({ ...wifi, password: '••••••' }) : content }}</pre>
          </details>
          <span v-else>{{ mode === 'wifi' ? '请填写网络名称和必要的密码' : '请填写联系人姓名' }}</span>
          <span :class="{ danger: bytes > MAX_TEXT_BYTES }">{{ bytes }} / {{ MAX_TEXT_BYTES }} 字节</span>
        </template>
        <button v-if="ready" class="jump-preview" @click="preview?.scrollIntoView({ block: 'nearest' })">查看预览</button>
      </div>
    </section>

    <section ref="preview" class="preview-column" aria-label="二维码预览">
      <div class="preview-stage">
        <div class="preview-heading"><span>LIVE PREVIEW</span><span class="preview-badge">你的专属二维码</span></div>
        <div class="qr-paper" :class="{ 'has-caption': !!verified?.style.caption?.trim() }" :style="{ background: png ? verified?.style.background : undefined }">
          <img v-if="png && !error" :src="png" alt="生成的二维码" class="qr-image" />
          <div v-else class="empty-qr"><Icon :name="busy ? 'sparkle' : 'qr'" /><strong>{{ busy ? '正在生成与检查…' : error ? '调整一下，再试试' : '让分享，有点不一样' }}</strong><span>{{ busy ? '正在本机回读二维码' : error ? '请查看下方提示' : '输入内容，二维码即刻呈现' }}</span></div>
        </div>
        <div class="preview-state" :class="{ ready }" role="status"><Icon v-if="ready" name="check" /><span>{{ ready ? '本机回读已通过' : logoBusy ? '正在读取 Logo' : busy ? '正在校验，暂不可导出' : error ? '未通过本机校验' : '等待输入内容' }}</span></div>
        <div class="stage-decoration" aria-hidden="true"><Icon name="sparkle" /></div>
      </div>
      <div v-if="error" class="error-message" role="alert">
        {{ error }}
        <div v-if="bytes <= MAX_TEXT_BYTES" class="repair-actions">
          <button v-if="style.logo" @click="style.logo = ''">移除 Logo</button>
          <button v-if="style.centerText" @click="style.centerText = ''">移除中心文字</button>
          <button @click="setPreset(0); style.gradient = false">提高对比</button>
          <button v-if="style.shape !== 'square'" @click="style.shape = 'square'">改用方块</button>
          <button v-if="size !== 2048" @click="size = 2048; style.shape = 'square'">2048 px 方块</button>
          <button v-if="styleChanged" :disabled="logoBusy" @click="restoreStyle">恢复上次通过的样式</button>
        </div>
      </div>
      <p v-if="actionError" class="error-message" role="alert">{{ actionError }}</p>
      <div class="export-settings"><label for="export-size">PNG 宽度</label><select id="export-size" v-model.number="size"><option :value="512">512 px</option><option :value="1024">1024 px</option><option :value="2048">2048 px</option></select></div>
      <div class="export-actions"><button class="primary-button" :disabled="!ready" @click="exportImage('png')"><Icon name="download" />下载 PNG</button><button class="secondary-button" :disabled="!ready" @click="copyImage"><Icon name="copy" />复制图片</button></div>
      <button class="svg-export" :disabled="!ready" @click="exportImage('svg')">导出 SVG 矢量图 <Icon name="arrow" /></button>
      <p class="export-note">本机校验不能保证所有设备都可识别，印刷前请试扫。</p>
    </section>

    <details class="style-options" :open="expanded" @toggle="expanded = ($event.target as HTMLDetailsElement).open">
      <summary>美化二维码 <span>配色 · 码点 · Logo · 文字</span></summary>
      <div class="presets" aria-label="配色预设"><button v-for="(preset, index) in PRESETS" :key="preset.name" :aria-label="preset.name" :aria-pressed="activePreset === index" :class="{ active: activePreset === index }" @click="setPreset(index)"><span class="preset-color" :style="{ background: preset.background, color: preset.foreground }"><Icon name="qr" /></span><span>{{ preset.name }}</span></button></div>

      <div class="style-controls">
        <div class="control-row"><span class="control-label">码点样式</span><div class="shape-options"><button v-for="item in shapes" :key="item.value" :aria-pressed="style.shape === item.value" :class="{ active: style.shape === item.value }" @click="style.shape = item.value"><i :class="item.value"></i>{{ item.label }}</button></div></div>
        <div class="control-row"><span class="control-label">自定义配色</span><div class="color-controls"><label><input v-model="style.foreground" type="color" aria-label="码点颜色" /><span>码点</span></label><label><input v-model="style.background" type="color" aria-label="背景颜色" /><span>背景</span></label><label class="gradient-toggle"><input v-model="style.gradient" type="checkbox" /><span>双色渐变</span></label><input v-if="style.gradient" v-model="style.accent" type="color" class="accent-color" aria-label="渐变颜色" /></div></div>
        <div class="control-row"><span class="control-label">中心 Logo <small>可选</small></span><div class="logo-controls"><label class="logo-upload"><img v-if="style.logo" :src="style.logo" alt="已选 Logo" /><Icon v-else name="image" /><span>{{ logoBusy ? '读取中…' : style.logo ? '更换图片' : '添加图片' }}</span><input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp" :disabled="logoBusy" aria-label="上传中心 Logo" @change="uploadLogo" /></label><button v-if="style.logo" class="icon-button" aria-label="移除 Logo" @click="style.logo = ''"><Icon name="close" /></button></div></div>
      </div>
      <details class="extra-controls"><summary>添加文字</summary><div class="extra-fields"><label for="center-text">中心短文字 <small>最多 4 字，与 Logo 二选一</small></label><input id="center-text" :value="style.centerText" maxlength="4" placeholder="如：喜、店名" @input="style.centerText = ($event.target as HTMLInputElement).value; if (style.centerText.trim()) style.logo = ''" /><label for="caption-text">底部说明文字 <small>最多 24 字</small></label><input id="caption-text" v-model="style.caption" maxlength="24" placeholder="如：扫码查看详情" /><label for="error-level">容错等级 <small>{{ hasCenterOverlay ? '使用 Logo 或中心文字时自动锁定高容错 H' : '长内容可调低以减少码点密度' }}</small></label><select id="error-level" :value="hasCenterOverlay ? 'H' : style.level" :disabled="hasCenterOverlay" @change="style.level = ($event.target as HTMLSelectElement).value as QrStyle['level']"><option value="H">高 · H（30%，默认）</option><option value="Q">较高 · Q（25%）</option><option value="M">中 · M（15%）</option><option value="L">低 · L（7%，码点最疏）</option></select></div></details>
    </details>
  </div>
</template>
