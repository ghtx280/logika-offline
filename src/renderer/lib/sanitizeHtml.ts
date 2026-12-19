// Базова санітизація HTML із ZIP-курсу перед вставкою через {@html}/innerHTML.
const BAD_TAGS = 'script,style,iframe,object,embed,form,input,button,textarea,select,link,meta,base';
export function sanitizeHtml(html: string): string {
  const raw = String(html || '');
  if (!raw) return '';
  if (typeof DOMParser === 'undefined') {
    return raw.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  }
  const doc = new DOMParser().parseFromString('<div>' + raw + '</div>', 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return '';
  root.querySelectorAll(BAD_TAGS).forEach(el => el.remove());
  root.querySelectorAll('*').forEach(el => {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      const value = attr.value || '';
      if (name.startsWith('on')) el.removeAttribute(attr.name);
      else if ((name === 'href' || name === 'src' || name === 'xlink:href') && /^\s*(javascript:|vbscript:|data:text\/html)/i.test(value)) el.removeAttribute(attr.name);
      else if (name === 'style' && /expression\s*\(|javascript:|url\s*\(/i.test(value)) el.removeAttribute(attr.name);
    }
  });
  return root.innerHTML;
}
