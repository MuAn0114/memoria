const Y = require('yjs');
const { getContent, integratedUpsertNote } = require('./DB.js');
const { deserialize } = require('./yjs_util/deserialize.js');
const { serialize } = require('./yjs_util/serialize.js');
const { slateNodesToInsertDelta, yTextToSlateElement } = require('@slate-yjs/core');

class MemoriaYjsBridge {
  async loadDocument(note_id, subject_id) {
    const noteData = await getContent(note_id, subject_id);
    const ydoc = new Y.Doc();
    const ytext = ydoc.get('content', Y.XmlText);

    if (noteData?.content) {
      const slateNodes = deserialize(noteData.content); // MD → Slate
      const delta = slateNodesToInsertDelta(slateNodes); // Slate → Delta
      ytext.applyDelta(delta);
    }

    const ymeta = ydoc.getMap('metadata');
    ymeta.set('title', noteData?.title || '');
    ymeta.set('note_id', noteData?.note_id || note_id);
    ymeta.set('group_id', noteData?.group_id || null);

    return ydoc;
  }

  async saveDocument(ydoc, subject_id) {
    const ytext = ydoc.get('content', Y.XmlText);
    const ymeta = ydoc.getMap('metadata');

    const slateNodes = yTextToSlateElement(ytext); // Delta → Slate
    const markdown = serialize(slateNodes); // Slate → MD

    const saveData = {
      subject_id,
      note_id: ymeta.get('note_id') || -2,
      title: ymeta.get('title') || '',
      content: markdown,
      group_id: ymeta.get('group_id') || null
    };

    return await integratedUpsertNote(saveData);
  }
}

module.exports = MemoriaYjsBridge;
