const SKIP_SELECTOR = '[data-dsq-layer], [data-dsq-file-overlay], script, style, textarea, input, [hidden]'

interface TextMap {
  readonly value: string
  readonly nodes: readonly Text[]
  readonly offsets: readonly number[]
}

function textMap(root: ParentNode, compact: boolean): TextMap | null {
  const chars: string[] = []
  const nodes: Text[] = []
  const offsets: number[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (!(node instanceof Text)) continue
    if (node.parentElement?.closest(SKIP_SELECTOR)) continue
    const raw = node.data
    for (let index = 0; index < raw.length; index += 1) {
      const char = raw[index] ?? ''
      if (/\s/u.test(char)) {
        if (compact || chars.length === 0 || chars[chars.length - 1] === ' ') continue
        chars.push(' ')
        nodes.push(node)
        offsets.push(index)
        continue
      }
      chars.push(char)
      nodes.push(node)
      offsets.push(index)
    }
  }
  return { value: chars.join(''), nodes, offsets }
}

function normalizedNeedle(text: string, compact: boolean): string {
  const normalized = text.replace(/\s+/g, ' ')
  return compact ? normalized.replace(/\s+/g, '') : normalized
}

function rangeFromMap(map: TextMap, start: number, length: number): Range | null {
  const startNode = map.nodes[start]
  const endNode = map.nodes[start + length - 1]
  if (startNode === undefined || endNode === undefined) return null
  const startOffset = map.offsets[start]
  const endOffset = map.offsets[start + length - 1]
  if (startOffset === undefined || endOffset === undefined) return null
  const range = document.createRange()
  range.setStart(startNode, startOffset)
  range.setEnd(endNode, endOffset + 1)
  return range
}

/** Find selected prose again in a rendered preview page/body, ignoring whitespace drift. */
export function findDocumentTextRange(root: ParentNode, text: string): Range | null {
  const needle = text.trim()
  if (!needle) return null
  for (const compact of [false, true]) {
    const map = textMap(root, compact)
    if (map === null) continue
    const query = normalizedNeedle(needle, compact)
    if (!query) continue
    const at = map.value.indexOf(query)
    if (at < 0) continue
    const range = rangeFromMap(map, at, query.length)
    if (range !== null) return range
  }
  return null
}
