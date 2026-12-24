/**
 * The few HTML tree lookups the Yellowknife importer needs, over parse5's
 * standards-compliant parser.
 */
import { parse } from 'parse5';

export const parseHtml = html => parse(html);

// <template> keeps its children in a separate fragment.
export const childNodes = node => (node.content ?? node).childNodes ?? [];

export const attribute = (node, name) => node.attrs?.find(attr => attr.name === name)?.value;

export const hasClass = name => node => (attribute(node, 'class') ?? '').split(/\s+/).includes(name);

export const hasTag = (...names) => node => names.includes(node.tagName);

/** Matching elements below `root` (not `root` itself), in document order. */
export function findAll(root, matches) {
  return childNodes(root).flatMap(child => [
    ...(child.tagName && matches(child) ? [child] : []),
    ...findAll(child, matches),
  ]);
}

/** Text of a node and everything below it; comments are left out. */
export function textOf(node) {
  if (node.nodeName === '#text') return node.value;
  return childNodes(node).map(textOf).join('');
}
