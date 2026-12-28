export const el = <T extends Element = HTMLElement>(parent: Element, html: string): T => {
  parent.insertAdjacentHTML('beforeend', html);
  return parent.lastElementChild as T;
};
export const setText = (e: Element, text: string) => {
  if (e.textContent !== text) e.textContent = text;
};
