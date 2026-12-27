/// <reference types="vite/client" />

interface Window {
  funqr?: {
    saveFile(data: string, format: 'png' | 'svg' | 'txt'): boolean
    readImageFile(path: string): string
    onEnter?(callback: (action: { code: string; payload?: unknown }) => void): () => void
  }
  utools?: {
    onPluginEnter(callback: (action: { code: string; payload?: unknown }) => void): void
    onPluginOut?(callback: () => void): void
    screenCapture?(callback: (image: string) => void): void
    copyText?(text: string): boolean
    copyImage?(image: string): boolean
    isDarkColors?(): boolean
    registerTool?(name: string, handler: (params?: Record<string, unknown> | null) => unknown | Promise<unknown>): void
  }
}
