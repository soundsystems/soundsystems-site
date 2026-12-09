// Inline emphasis in changelog copy: `**named term**` is a semantic <strong>.
// Raw `**` never reaches the page (see the simple changelogs skill,
// references/surface-design.md, "Inline emphasis"). Only balanced `**...**`
// on one line counts; anything else stays literal text so it is visible and
// can be fixed at the source.
export type EmphasisPart = { readonly text: string; readonly strong: boolean }

const PAIR = /\*\*([^*\n]+?)\*\*/g

export const splitEmphasis = (text: string): readonly EmphasisPart[] => {
  const parts: EmphasisPart[] = []
  let last = 0
  for (const m of text.matchAll(PAIR)) {
    const start = m.index ?? 0
    if (start > last) parts.push({ text: text.slice(last, start), strong: false })
    parts.push({ text: m[1]!, strong: true })
    last = start + m[0].length
  }
  if (last < text.length) parts.push({ text: text.slice(last), strong: false })
  return parts
}
