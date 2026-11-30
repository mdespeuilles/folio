/** Cleans the HTML put on the clipboard by other editors before ProseMirror parses it. */
export function normalizePastedHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const unwrap = (el: Element) => el.replaceWith(...el.childNodes)

  // Google Docs wraps the whole clipboard in a non-bold <b>.
  doc.querySelectorAll('b[id^="docs-internal-guid"], b[style*="font-weight:normal"], b[style*="font-weight: normal"]').forEach(unwrap)

  // Google Docs marks "checked" items with aria-checked; Notion and GitHub use an <input type=checkbox>.
  doc.querySelectorAll('li').forEach((li) => {
    const box = li.querySelector<HTMLInputElement>(':scope > input[type="checkbox"], :scope > label > input[type="checkbox"], :scope > p > input[type="checkbox"], :scope > div > input[type="checkbox"]')
    const role = li.getAttribute('role') === 'checkbox'
    if (!box && !role) return
    li.setAttribute('data-type', 'taskItem')
    li.setAttribute('data-checked', String(box ? box.hasAttribute('checked') : li.getAttribute('aria-checked') === 'true'))
    li.parentElement?.setAttribute('data-type', 'taskList')
    box?.remove()
    li.querySelectorAll('img[aria-roledescription="checkbox"]').forEach(el => el.remove())
  })

  // Lists nested beside their <li> (Google Docs) belong inside it.
  doc.querySelectorAll('ul > ul, ul > ol, ol > ul, ol > ol').forEach((list) => {
    const previous = list.previousElementSibling
    if (previous?.tagName === 'LI') previous.append(list)
  })

  // Notion exports callouts as <aside>.
  doc.querySelectorAll('aside').forEach((aside) => {
    const callout = doc.createElement('div')
    callout.setAttribute('data-callout', 'info')
    callout.append(...aside.childNodes)
    aside.replaceWith(callout)
  })

  // Native <details> markup.
  doc.querySelectorAll('details').forEach((details) => {
    const content = doc.createElement('div')
    content.setAttribute('data-type', 'detailsContent')
    const summary = details.querySelector(':scope > summary')
    content.append(...[...details.childNodes].filter(node => node !== summary))
    details.append(content)
  })

  // Images are blocks here: take them out of their paragraph.
  doc.querySelectorAll('p img, span img, a img').forEach((img) => {
    const block = img.closest('p') ?? img.parentElement
    if (!block || block === doc.body) return
    if (block.textContent?.trim()) block.after(img)
    else block.replaceWith(img)
  })

  // Google Docs uses <br> between blocks as spacing.
  doc.querySelectorAll('body > br').forEach(br => br.remove())
  return doc.body.innerHTML
}
