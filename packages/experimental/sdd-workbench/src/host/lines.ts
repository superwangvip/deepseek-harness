/** Line splitting that preserves the source line ending and final-newline state. */

/** One document as lines plus the shape needed to serialize it unchanged. */
export interface LineDocument {
  readonly lines: string[]
  readonly eol: '\n' | '\r\n'
  readonly finalNewline: boolean
}

/**
 * Split text without losing its EOL convention.
 * @param text - complete file text.
 * @returns mutable lines and the source's serialization shape.
 */
export function splitLines(text: string): LineDocument {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const finalNewline = text.endsWith('\n')
  const body = finalNewline ? text.slice(0, -1) : text
  return { lines: body.split(/\r\n|\n/), eol, finalNewline }
}

/**
 * Serialize lines with the source's EOL and final-newline state.
 * @param doc - lines and shape.
 * @returns complete file text.
 */
export function joinLines(doc: LineDocument): string {
  return doc.lines.join(doc.eol) + (doc.finalNewline ? doc.eol : '')
}
