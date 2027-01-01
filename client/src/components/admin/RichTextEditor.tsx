'use client';

import React, { useEffect, useLayoutEffect, useRef } from 'react';
import type Quill from 'quill';
import 'quill/dist/quill.snow.css';

interface RichTextEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}

const RichTextEditor: React.FC<RichTextEditorProps> = ({
  value,
  onChange,
  placeholder = 'Yorum yaz…',
  className = '',
  disabled = false,
}) => {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<Quill | null>(null);
  const latest = useRef({ value, onChange, disabled });
  const lastHtml = useRef('');

  // Reconcile before the next keystroke. Reapplying an earlier value to
  // Quill after paint resets the selection while the user is still typing.
  useLayoutEffect(() => {
    latest.current = { value, onChange, disabled };
    const instance = editor.current;
    if (!instance) return;
    if (instance.isEnabled() !== !disabled) instance.enable(!disabled);
    if (value !== lastHtml.current) {
      lastHtml.current = value;
      instance.setContents(instance.clipboard.convert({ html: value }), 'silent');
      instance.history.clear();
    }
  }, [value, onChange, disabled]);

  useEffect(() => {
    const root = host.current;
    if (!root) return;
    let cancelled = false;
    const notify = () => {
      const instance = editor.current;
      if (!instance) return;
      lastHtml.current = instance.getLength() > 1 ? instance.getSemanticHTML() : '';
      latest.current.onChange(lastHtml.current);
    };
    // Mount Quill directly on its own DOM node. React owns only the outer container.
    void import('quill').then(({ default: QuillEditor }) => {
      if (cancelled) return;
      const node = document.createElement('div');
      root.appendChild(node);
      const instance = new QuillEditor(node, {
        theme: 'snow',
        placeholder,
        readOnly: latest.current.disabled,
        modules: {
          toolbar: [
            [{ header: [1, 2, 3, false] }],
            ['bold', 'italic', 'underline', 'strike'],
            [{ list: 'ordered' }, { list: 'bullet' }],
            [{ color: [] }, { background: [] }],
            ['link'], ['clean'],
          ],
        },
        formats: ['header', 'bold', 'italic', 'underline', 'strike', 'list', 'color', 'background', 'link'],
      });
      editor.current = instance;
      instance.root.setAttribute('aria-label', placeholder);
      instance.root.setAttribute('role', 'textbox');
      instance.root.setAttribute('aria-multiline', 'true');
      lastHtml.current = latest.current.value;
      if (lastHtml.current) instance.setContents(instance.clipboard.convert({ html: lastHtml.current }), 'silent');
      instance.on('text-change', notify);
    });
    return () => {
      cancelled = true;
      editor.current?.off('text-change', notify);
      editor.current = null;
      root.replaceChildren();
    };
  }, [placeholder]);

  return (
    <div className={`rich-text-editor ${className}`}>
      <div ref={host} className="quill bg-white dark:bg-gray-900" />
      <style jsx global>{`
        .rich-text-editor .quill {
          background: white;
        }
        .dark .rich-text-editor .quill {
          background: #1f2937;
        }
        .rich-text-editor .ql-container {
          font-size: 14px;
          min-height: 120px;
          border-bottom-left-radius: 0.5rem;
          border-bottom-right-radius: 0.5rem;
          border-color: #d1d5db;
        }
        .dark .rich-text-editor .ql-container {
          border-color: #374151;
          background: #1f2937;
          color: white;
        }
        .rich-text-editor .ql-editor {
          min-height: 120px;
          color: #111827;
        }
        .dark .rich-text-editor .ql-editor {
          color: #f9fafb;
        }
        .rich-text-editor .ql-editor.ql-blank::before {
          color: #9ca3af;
          font-style: normal;
        }
        .dark .rich-text-editor .ql-editor.ql-blank::before {
          color: #6b7280;
        }
        .rich-text-editor .ql-toolbar {
          border-top-left-radius: 0.5rem;
          border-top-right-radius: 0.5rem;
          border-color: #d1d5db;
          background: #f9fafb;
        }
        .dark .rich-text-editor .ql-toolbar {
          border-color: #374151;
          background: #111827;
        }
        .rich-text-editor .ql-toolbar .ql-stroke {
          stroke: #374151;
        }
        .dark .rich-text-editor .ql-toolbar .ql-stroke {
          stroke: #9ca3af;
        }
        .rich-text-editor .ql-toolbar .ql-fill {
          fill: #374151;
        }
        .dark .rich-text-editor .ql-toolbar .ql-fill {
          fill: #9ca3af;
        }
        .rich-text-editor .ql-toolbar button:hover,
        .rich-text-editor .ql-toolbar button.ql-active {
          color: #0066cc;
        }
        .dark .rich-text-editor .ql-toolbar button:hover,
        .dark .rich-text-editor .ql-toolbar button.ql-active {
          color: #60a5fa;
        }
        .rich-text-editor .ql-toolbar .ql-picker-label {
          color: #374151;
        }
        .dark .rich-text-editor .ql-toolbar .ql-picker-label {
          color: #9ca3af;
        }
      `}</style>
    </div>
  );
};

export default RichTextEditor;
