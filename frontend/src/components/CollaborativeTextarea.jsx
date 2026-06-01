import React, { useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';

// Prefix/Suffix diffing to extract insertions/deletions from textarea value modifications
const getDiff = (oldStr, newStr) => {
  let start = 0;
  let oldEnd = oldStr.length;
  let newEnd = newStr.length;

  while (start < oldEnd && start < newEnd && oldStr[start] === newStr[start]) {
    start++;
  }

  while (oldEnd > start && newEnd > start && oldStr[oldEnd - 1] === newStr[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }

  const removedLength = oldEnd - start;
  const insertedText = newStr.substring(start, newEnd);

  return { start, removedLength, insertedText };
};

const CollaborativeTextarea = ({
  socket,
  documentId,
  userRole,
  yDoc,
  onTextChange,
  collaboratorsCursors,
  setCollaboratorsCursors,
}) => {
  const textareaRef = useRef(null);
  const [textVal, setTextVal] = useState('');
  const isViewer = userRole === 'viewer';
  
  // Track if the change is local (to avoid infinite loops)
  const isLocalChange = useRef(false);
  const yTextRef = useRef(null);

  useEffect(() => {
    if (!yDoc) return;

    const yText = yDoc.getText('markdown');
    yTextRef.current = yText;
    
    // Set initial text value
    setTextVal(yText.toString());
    onTextChange(yText.toString());

    // Yjs text observer
    const observer = (event) => {
      // If the change came from our own local edit, ignore (it's already in the textarea)
      if (isLocalChange.current) {
        return;
      }

      const textarea = textareaRef.current;
      if (!textarea) return;

      // Capture current cursor position
      let start = textarea.selectionStart;
      let end = textarea.selectionEnd;

      // Adjust cursor position based on changes
      let index = 0;
      event.delta.forEach((op) => {
        if (op.retain) {
          index += op.retain;
        } else if (op.insert) {
          const insertLength = op.insert.length;
          if (index <= start) {
            start += insertLength;
            end += insertLength;
          }
          index += insertLength;
        } else if (op.delete) {
          const deleteLength = op.delete;
          if (index < start) {
            const deletedBeforeCursor = Math.min(deleteLength, start - index);
            start -= deletedBeforeCursor;
            end -= deletedBeforeCursor;
          }
          if (index < end) {
            const deletedBeforeSelectionEnd = Math.min(deleteLength, end - index);
            end = Math.max(start, end - deletedBeforeSelectionEnd);
          }
        }
      });

      // Update local React state and text area
      const newText = yText.toString();
      setTextVal(newText);
      onTextChange(newText);

      // Restore cursor position in the next tick
      setTimeout(() => {
        if (textarea) {
          textarea.setSelectionRange(start, end);
        }
      }, 0);
    };

    yText.observe(observer);

    return () => {
      yText.unobserve(observer);
    };
  }, [yDoc, onTextChange]);

  // Handle local text changes
  const handleChange = (e) => {
    if (isViewer) return;

    const textarea = e.target;
    const newValue = textarea.value;
    const oldValue = textVal;

    // Calculate diff
    const { start, removedLength, insertedText } = getDiff(oldValue, newValue);

    // Apply diff to Yjs document
    isLocalChange.current = true;
    
    yDoc.transact(() => {
      if (removedLength > 0) {
        yTextRef.current.delete(start, removedLength);
      }
      if (insertedText.length > 0) {
        yTextRef.current.insert(start, insertedText);
      }
    });

    isLocalChange.current = false;

    // Send the raw Yjs update to socket server
    const stateUpdate = Y.encodeStateAsUpdate(yDoc);
    socket.emit('document-update', stateUpdate);

    // Update state and parent Markdown rendering state
    setTextVal(newValue);
    onTextChange(newValue);

    // Update local cursor position and broadcast presence
    handleCursorMove();
  };

  // Broadcast user cursor presence (line, column, character index)
  const handleCursorMove = () => {
    const textarea = textareaRef.current;
    if (!textarea || !socket) return;

    const val = textarea.value;
    const selectionStart = textarea.selectionStart;

    // Calculate current line and column numbers
    const linesBefore = val.substring(0, selectionStart).split('\n');
    const line = linesBefore.length;
    const col = linesBefore[linesBefore.length - 1].length + 1;

    // Generate random/fixed color for user
    const hash = [...socket.id || ''].reduce((acc, char) => char.charCodeAt(0) + ((acc << 5) - acc), 0);
    const color = `hsl(${Math.abs(hash) % 360}, 75%, 60%)`;

    socket.emit('presence-update', {
      cursor: {
        line,
        col,
        index: selectionStart,
        color,
      },
    });
  };

  return (
    <div className="textarea-wrapper" style={{ height: '100%' }}>
      <textarea
        ref={textareaRef}
        value={textVal}
        onChange={handleChange}
        onKeyUp={handleCursorMove}
        onMouseUp={handleCursorMove}
        onScroll={handleCursorMove}
        className="collab-textarea"
        placeholder={isViewer ? "Viewing mode only. You do not have permissions to edit." : "Type your markdown here..."}
        readOnly={isViewer}
      />
    </div>
  );
};

export default CollaborativeTextarea;
