// serialize.js
import { unified } from 'unified';
import {slateToRemark} from 'remark-slate-transformer';
import remarkStringify from 'remark-stringify';

export function serialize(slateNodes) {
  return unified()
    .use(slateToRemark)
    .use(remarkStringify)
    .stringify({ type: 'root', children: slateNodes });
}
