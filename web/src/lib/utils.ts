const GRADIENTS: ReadonlyArray<readonly [string, string]> = [
  ["#cbb692", "#a8885f"],
  ["#b9c2b4", "#8e9c8b"],
  ["#d3b2a3", "#b3836f"],
  ["#bfb7cc", "#9a90ad"],
  ["#c8b98f", "#a69363"],
  ["#a9bcc4", "#7f99a3"],
]

export function hashSeed(seed: string): number {
  let hash = 0
  for (const ch of seed) {
    hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0
  }
  return hash
}

export function gradientFor(seed: string): { from: string; to: string } {
  const [from, to] = GRADIENTS[hashSeed(seed) % GRADIENTS.length]
  return { from, to }
}

export function initialOf(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return "书"
  return Array.from(trimmed)[0].toUpperCase()
}
