// loadDocument.js
import * as Y from 'yjs';
import { slateNodesToInsertDelta } from '@slate-yjs/core';
import { deserialize } from './deserialize.js';
import db from '../DB.js'; // DB 모듈

export async function loadDocument(docId) {
  const noteData = await db.getNote(docId); // { content: "가나다\n**dkssud**" }
  const rawContent = noteData?.content || '';

  const slateNodes = deserialize(rawContent);

  const ydoc = new Y.Doc();
  const sharedType = ydoc.get('content', Y.XmlText);
  sharedType.applyDelta(slateNodesToInsertDelta(slateNodes));

  return ydoc;
}
