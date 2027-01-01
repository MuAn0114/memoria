// saveDocument.js
import { serialize } from './serialize.js';
import db from '../DB.js';

export async function saveDocument(docId, editor) {
  const markdown = serialize(editor.children);
  await db.updateNote(docId, { content: markdown });
}
