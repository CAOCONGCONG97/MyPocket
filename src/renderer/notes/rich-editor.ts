import { Editor, Mark, mergeAttributes, type JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import Image from '@tiptap/extension-image'
import { NodeSelection } from '@tiptap/pm/state'
import { Placeholder } from '@tiptap/extensions'
import DOMPurify from 'dompurify'
import {
  HIGHLIGHT_COLORS,
  IMAGE_MAX_BYTES,
  TEXT_COLORS,
  isSafeImageSrc,
  isSafeLinkHref,
  type RichNode
} from '../../shared/rich-note'

const PASTE_TAGS = [
  'p', 'br', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'code', 'pre', 'blockquote',
  'ul', 'ol', 'li', 'hr', 'a', 'img', 'mark', 'label', 'input'
]
const PASTE_ATTRS = ['href', 'src', 'alt', 'start', 'type', 'checked', 'data-type', 'data-checked', 'data-note-color', 'data-note-hl']

/** 网页和 Word 的 HTML 先按白名单洗一遍，再交给编辑器按文档结构解析。样式、脚本、事件、iframe 都不留。 */
export function cleanPastedHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: PASTE_TAGS,
    ALLOWED_ATTR: PASTE_ATTRS,
    ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|data:image\/(?:png|jpeg|webp|gif);base64,)/i,
    KEEP_CONTENT: true
  })
}

const NoteColor = Mark.create({
  name: 'noteColor',
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-note-color'),
        renderHTML: (attributes) => ({ 'data-note-color': attributes.color })
      }
    }
  },
  parseHTML() {
    return [
      {
        tag: 'span[data-note-color]',
        getAttrs: (element) => (Object.hasOwn(TEXT_COLORS, element.getAttribute('data-note-color') ?? '') ? null : false)
      }
    ]
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes), 0]
  }
})

const NoteHighlight = Mark.create({
  name: 'noteHighlight',
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-note-hl'),
        renderHTML: (attributes) => ({ 'data-note-hl': attributes.color })
      }
    }
  },
  parseHTML() {
    return [
      {
        tag: 'mark[data-note-hl]',
        getAttrs: (element) => (Object.hasOwn(HIGHLIGHT_COLORS, element.getAttribute('data-note-hl') ?? '') ? null : false)
      }
    ]
  },
  renderHTML({ HTMLAttributes }) {
    return ['mark', mergeAttributes(HTMLAttributes), 0]
  }
})

/** 只收本地压缩过的 data 图片；网页里的远程图片不加载也不保存。 */
const NoteImage = Image.extend({
  parseHTML() {
    return [
      {
        tag: 'img[src]',
        getAttrs: (element) => (isSafeImageSrc(element.getAttribute('src')) ? null : false)
      }
    ]
  },
  addInputRules() {
    return []
  }
}).configure({ allowBase64: true, inline: false })

async function loadBitmap(file: Blob): Promise<ImageBitmap> {
  return createImageBitmap(file)
}

function canvasToDataUrl(canvas: HTMLCanvasElement, quality: number): string {
  return canvas.toDataURL('image/jpeg', quality)
}

/** 统一转成 JPEG 并缩到长边 1600 像素以内，压到 1 MB 以下。重新编码也会去掉照片里的位置等元数据。 */
export async function compressImage(file: Blob): Promise<string> {
  const bitmap = await loadBitmap(file)
  let scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  try {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const context = canvas.getContext('2d')
      if (!context) break
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      for (const quality of [0.85, 0.7, 0.55]) {
        const url = canvasToDataUrl(canvas, quality)
        if (isSafeImageSrc(url)) {
          return url
        }
      }
      scale *= 0.7
    }
  } finally {
    bitmap.close()
  }
  throw new Error(`图片压缩后仍超过 ${Math.round(IMAGE_MAX_BYTES / 1024 / 1024)} MB`)
}

function imageFiles(list: FileList | null | undefined): File[] {
  return Array.from(list ?? []).filter((file) => /^image\/(png|jpeg|webp|gif|bmp)$/.test(file.type))
}

type ToolButton = {
  id: string
  label: string
  title: string
  run: (editor: Editor) => void
  active?: (editor: Editor) => boolean
}

const BUTTONS: Array<ToolButton | '|'> = [
  { id: 'bold', label: 'B', title: '加粗 Ctrl+B', run: (e) => e.chain().focus().toggleBold().run(), active: (e) => e.isActive('bold') },
  { id: 'italic', label: 'I', title: '斜体 Ctrl+I', run: (e) => e.chain().focus().toggleItalic().run(), active: (e) => e.isActive('italic') },
  { id: 'underline', label: 'U', title: '下划线 Ctrl+U', run: (e) => e.chain().focus().toggleUnderline().run(), active: (e) => e.isActive('underline') },
  { id: 'strike', label: 'S', title: '删除线 Ctrl+Shift+S', run: (e) => e.chain().focus().toggleStrike().run(), active: (e) => e.isActive('strike') },
  '|',
  { id: 'h1', label: 'H1', title: '一级标题', run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run(), active: (e) => e.isActive('heading', { level: 1 }) },
  { id: 'h2', label: 'H2', title: '二级标题', run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(), active: (e) => e.isActive('heading', { level: 2 }) },
  '|',
  { id: 'bullet', label: '•', title: '无序列表', run: (e) => e.chain().focus().toggleBulletList().run(), active: (e) => e.isActive('bulletList') },
  { id: 'ordered', label: '1.', title: '有序列表', run: (e) => e.chain().focus().toggleOrderedList().run(), active: (e) => e.isActive('orderedList') },
  { id: 'task', label: '☑', title: '待办', run: (e) => e.chain().focus().toggleTaskList().run(), active: (e) => e.isActive('taskList') },
  '|',
  { id: 'quote', label: '❝', title: '引用', run: (e) => e.chain().focus().toggleBlockquote().run(), active: (e) => e.isActive('blockquote') },
  { id: 'code', label: '</>', title: '行内代码 Ctrl+E', run: (e) => e.chain().focus().toggleCode().run(), active: (e) => e.isActive('code') },
  { id: 'codeBlock', label: '{ }', title: '代码块', run: (e) => e.chain().focus().toggleCodeBlock().run(), active: (e) => e.isActive('codeBlock') },
  { id: 'hr', label: '—', title: '分割线', run: (e) => e.chain().focus().setHorizontalRule().run() }
]

const COLOR_NAMES: Record<string, string> = { red: '红', orange: '橙', green: '绿', blue: '蓝', yellow: '黄', pink: '粉' }

export type RichEditorHandle = {
  getDoc: () => RichNode
  isEmpty: () => boolean
  focus: () => void
  destroy: () => void
}

export function toolbarHtml(): string {
  const buttons = BUTTONS.map((item) =>
    item === '|'
      ? '<span class="rt-sep" aria-hidden="true"></span>'
      : `<button type="button" class="rt-btn rt-${item.id}" data-rt="${item.id}" title="${item.title}" aria-label="${item.title}">${item.label
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;')
          .replaceAll('>', '&gt;')}</button>`
  ).join('')
  const textColors = Object.keys(TEXT_COLORS)
    .map((key) => `<button type="button" class="rt-swatch" data-rt-color="${key}" title="${COLOR_NAMES[key]}色文字" aria-label="${COLOR_NAMES[key]}色文字"></button>`)
    .join('')
  const highlights = Object.keys(HIGHLIGHT_COLORS)
    .map((key) => `<button type="button" class="rt-swatch" data-rt-hl="${key}" title="${COLOR_NAMES[key]}色高亮" aria-label="${COLOR_NAMES[key]}色高亮"></button>`)
    .join('')
  return `
    <div class="rt-toolbar" role="toolbar" aria-label="格式">
      ${buttons}
      <span class="rt-sep" aria-hidden="true"></span>
      <button type="button" class="rt-btn" data-rt="link" title="链接 Ctrl+K" aria-label="链接">链接</button>
      <div class="rt-menu-wrap">
        <button type="button" class="rt-btn" data-rt="colors" title="文字颜色和高亮" aria-label="文字颜色和高亮">A<span class="rt-a-bar"></span></button>
        <div class="rt-menu" data-rt-menu hidden>
          <div class="rt-menu-row"><span>文字</span>${textColors}<button type="button" class="rt-clear" data-rt-color="">默认</button></div>
          <div class="rt-menu-row"><span>高亮</span>${highlights}<button type="button" class="rt-clear" data-rt-hl="">无</button></div>
        </div>
      </div>
    </div>
    <div class="rt-link-row" data-rt-link-row hidden>
      <input type="text" inputmode="url" autocomplete="off" data-rt-link-input placeholder="https://" aria-label="链接地址" />
      <button type="button" class="primary" data-rt-link-apply>确定</button>
      <button type="button" data-rt-link-remove>移除链接</button>
      <button type="button" data-rt-link-cancel>取消</button>
    </div>
  `
}

export function createRichEditor(options: {
  toolbar: HTMLElement
  mount: HTMLElement
  content: RichNode
  onError: (message: string) => void
}): RichEditorHandle {
  const { toolbar, mount, onError } = options
  let plainPasteArmed = false

  const insertImages = async (editor: Editor, files: File[]): Promise<void> => {
    for (const file of files) {
      try {
        const src = await compressImage(file)
        // 刚插入的图片处于选中状态，下一张要插在它后面而不是替换它
        const selection = editor.state.selection
        const chain = editor.chain().focus()
        if (selection instanceof NodeSelection) {
          chain.setTextSelection(selection.to)
        }
        chain.insertContent([{ type: 'image', attrs: { src } }, { type: 'paragraph' }]).run()
      } catch (caught) {
        onError(caught instanceof Error ? caught.message : '图片无法插入')
      }
    }
  }

  const editor: Editor = new Editor({
    element: mount,
    content: options.content as JSONContent,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2] },
        link: {
          openOnClick: false,
          autolink: true,
          linkOnPaste: true,
          defaultProtocol: 'https',
          protocols: ['mailto'],
          isAllowedUri: (url) => isSafeLinkHref(url),
          shouldAutoLink: (url) => isSafeLinkHref(url.includes(':') ? url : `https://${url}`),
          HTMLAttributes: { target: null, rel: 'noopener noreferrer nofollow' }
        }
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      NoteColor,
      NoteHighlight,
      NoteImage,
      Placeholder.configure({ placeholder: '写点什么… 选中文字可用上方按钮加格式' })
    ],
    editorProps: {
      attributes: { class: 'rt-content', spellcheck: 'false' },
      transformPastedHTML: (html) => cleanPastedHtml(html),
      handleKeyDown: (_view, event) => {
        plainPasteArmed = event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'v'
        if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
          event.preventDefault()
          openLinkRow()
          return true
        }
        return false
      },
      handlePaste: (view, event) => {
        const data = event.clipboardData
        if (!data) return false
        if (plainPasteArmed) {
          plainPasteArmed = false
          event.preventDefault()
          view.pasteText(data.getData('text/plain'))
          return true
        }
        const files = imageFiles(data.files)
        const html = data.getData('text/html')
        const htmlHasText = html ? (new DOMParser().parseFromString(cleanPastedHtml(html), 'text/html').body.textContent ?? '').trim().length > 0 : false
        if (files.length > 0 && !htmlHasText) {
          event.preventDefault()
          void insertImages(editor, files)
          return true
        }
        return false
      },
      handleDrop: (_view, event) => {
        const files = imageFiles((event as DragEvent).dataTransfer?.files)
        if (files.length === 0) return false
        event.preventDefault()
        void insertImages(editor, files)
        return true
      },
      handleClick: (_view, _pos, event) => {
        const anchor = (event.target as HTMLElement | null)?.closest('a[href]')
        if (!anchor || !(event.ctrlKey || event.metaKey)) return false
        event.preventDefault()
        void window.notes.openLink(anchor.getAttribute('href') ?? '').then((result) => {
          if (!result.ok && result.message) onError(result.message)
        })
        return true
      }
    }
  })

  mount.addEventListener('click', (event) => {
    if ((event.target as HTMLElement | null)?.closest('a[href]')) {
      event.preventDefault()
    }
  })

  const linkRow = toolbar.querySelector<HTMLElement>('[data-rt-link-row]')
  const linkInput = toolbar.querySelector<HTMLInputElement>('[data-rt-link-input]')
  const colorMenu = toolbar.querySelector<HTMLElement>('[data-rt-menu]')

  function openLinkRow(): void {
    if (!linkRow || !linkInput) return
    linkInput.value = (editor.getAttributes('link').href as string | undefined) ?? ''
    linkRow.hidden = false
    linkInput.focus()
  }

  function closeLinkRow(): void {
    if (linkRow) linkRow.hidden = true
    if (linkInput) linkInput.value = ''
    editor.commands.focus()
  }

  function applyLink(): void {
    const raw = linkInput?.value.trim() ?? ''
    if (!raw) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run()
      closeLinkRow()
      return
    }
    const href = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`
    if (!isSafeLinkHref(href)) {
      onError('链接只支持 http、https 和 mailto')
      return
    }
    if (editor.state.selection.empty && !editor.isActive('link')) {
      editor.chain().focus().insertContent({ type: 'text', text: raw, marks: [{ type: 'link', attrs: { href } }] }).run()
    } else {
      editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
    }
    onError('')
    closeLinkRow()
  }

  const refreshActive = (): void => {
    for (const item of BUTTONS) {
      if (item === '|' || !item.active) continue
      toolbar.querySelector(`[data-rt="${item.id}"]`)?.classList.toggle('active', item.active(editor))
    }
    toolbar.querySelector('[data-rt="link"]')?.classList.toggle('active', editor.isActive('link'))
  }

  const onToolbarClick = (event: MouseEvent): void => {
    const target = (event.target as HTMLElement | null)?.closest('button')
    if (!target || !toolbar.contains(target)) return
    const id = target.dataset.rt
    const tool = BUTTONS.find((item) => item !== '|' && item.id === id) as ToolButton | undefined
    if (tool) {
      tool.run(editor)
      return
    }
    if (id === 'link') {
      openLinkRow()
      return
    }
    if (id === 'colors' && colorMenu) {
      colorMenu.hidden = !colorMenu.hidden
      return
    }
    if (target.dataset.rtColor !== undefined) {
      const color = target.dataset.rtColor
      const chain = editor.chain().focus()
      ;(color ? chain.setMark('noteColor', { color }) : chain.unsetMark('noteColor')).run()
      if (colorMenu) colorMenu.hidden = true
      return
    }
    if (target.dataset.rtHl !== undefined) {
      const color = target.dataset.rtHl
      const chain = editor.chain().focus()
      ;(color ? chain.setMark('noteHighlight', { color }) : chain.unsetMark('noteHighlight')).run()
      if (colorMenu) colorMenu.hidden = true
      return
    }
    if (target.hasAttribute('data-rt-link-apply')) applyLink()
    else if (target.hasAttribute('data-rt-link-remove')) {
      if (linkInput) linkInput.value = ''
      applyLink()
    } else if (target.hasAttribute('data-rt-link-cancel')) closeLinkRow()
  }

  // 按住工具栏按钮时不让编辑区失焦，选区才不会丢
  const keepSelection = (event: MouseEvent): void => {
    if ((event.target as HTMLElement | null)?.closest('button')) event.preventDefault()
  }
  const onLinkKey = (event: KeyboardEvent): void => {
    if (event.key === 'Enter') {
      event.preventDefault()
      applyLink()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeLinkRow()
    }
  }

  toolbar.addEventListener('mousedown', keepSelection)
  toolbar.addEventListener('click', onToolbarClick)
  linkInput?.addEventListener('keydown', onLinkKey)
  editor.on('selectionUpdate', refreshActive)
  editor.on('transaction', refreshActive)
  refreshActive()

  return {
    getDoc: () => editor.getJSON() as RichNode,
    isEmpty: () => editor.isEmpty,
    focus: () => editor.commands.focus('end'),
    destroy: () => {
      toolbar.removeEventListener('mousedown', keepSelection)
      toolbar.removeEventListener('click', onToolbarClick)
      linkInput?.removeEventListener('keydown', onLinkKey)
      editor.destroy()
    }
  }
}
