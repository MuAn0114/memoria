// deserialize.js
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import {remarkToSlate} from 'remark-slate-transformer';

export function deserialize(markdown) {
  const tree = unified()
    .use(remarkParse)
    .use(remarkToSlate)
    .processSync(markdown)
    .result;

  return tree.length > 0
    ? tree
    : [{ type: 'paragraph', children: [{ text: '' }] }];
}