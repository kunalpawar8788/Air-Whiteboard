import katex from 'katex'

export function Maths({ latex, block = false }: { latex: string; block?: boolean }) {
  const html = katex.renderToString(latex, { displayMode: block, throwOnError: false })
  return <span className={block ? 'block overflow-x-auto overflow-y-hidden' : ''} dangerouslySetInnerHTML={{ __html: html }} />
}
