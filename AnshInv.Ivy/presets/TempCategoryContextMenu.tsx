import React, { useEffect, useRef, useState } from 'react';
import { Check, FolderPlus, ArrowRight } from 'lucide-react';

interface TempCategoryContextMenuProps {
  x: number;
  y: number;
  itemKey: string;
  itemTitle: string;
  currentCategory: string;
  categories: ReadonlyArray<{ id: string; label: string }>;
  onMoveToCategory: (itemKey: string, categoryId: string) => void;
  onAddCategoryAndMove: (itemKey: string, categoryLabel: string) => void;
  onClose: () => void;
}

export const TempCategoryContextMenu: React.FC<TempCategoryContextMenuProps> = ({
  x,
  y,
  itemKey,
  itemTitle,
  currentCategory,
  categories,
  onMoveToCategory,
  onAddCategoryAndMove,
  onClose,
}) => {
  const [newCategoryName, setNewCategoryName] = useState('');
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const left = typeof window !== 'undefined' ? Math.max(8, Math.min(x, window.innerWidth - 245)) : x;
  const top = typeof window !== 'undefined' ? Math.max(8, Math.min(y, window.innerHeight - 340)) : y;

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    onAddCategoryAndMove(itemKey, trimmed);
    onClose();
  };

  return (
    <div
      ref={menuRef}
      style={{
        position: 'fixed',
        left,
        top,
        width: '232px',
        zIndex: 9999,
        background: 'rgba(13, 16, 23, 0.96)',
        backdropFilter: 'blur(14px)',
        border: '1px solid rgba(56, 189, 248, 0.4)',
        borderRadius: '8px',
        boxShadow: '0 14px 36px rgba(0, 0, 0, 0.72)',
        padding: '6px',
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
        color: '#f4f4f5',
      }}
    >
      <div
        style={{
          fontSize: '10.5px',
          fontWeight: 600,
          color: 'var(--accent-cyan)',
          padding: '3px 6px 5px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        Move: {itemTitle}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', maxHeight: '190px', overflowY: 'auto' }}>
        {categories.map((cat) => {
          const isCurrent = cat.id === currentCategory;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                onMoveToCategory(itemKey, cat.id);
                onClose();
              }}
              style={{
                width: '100%',
                justifyContent: 'space-between',
                padding: '5px 8px',
                fontSize: '11.5px',
                borderRadius: '5px',
                background: isCurrent ? 'rgba(56, 189, 248, 0.16)' : 'transparent',
                color: isCurrent ? '#ffffff' : '#d4d4d8',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '5px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                <ArrowRight size={11} color="var(--accent-cyan)" />
                {cat.label}
              </span>
              {isCurrent && <Check size={12} color="var(--accent-cyan)" />}
            </button>
          );
        })}
      </div>

      <form
        onSubmit={handleAddSubmit}
        style={{
          display: 'flex',
          gap: '4px',
          paddingTop: '5px',
          borderTop: '1px solid rgba(255, 255, 255, 0.1)',
        }}
      >
        <input
          type="text"
          value={newCategoryName}
          onChange={(e) => setNewCategoryName(e.target.value)}
          placeholder="New category..."
          autoFocus
          style={{
            flex: 1,
            fontSize: '11px',
            padding: '4px 6px',
            background: 'rgba(255, 255, 255, 0.06)',
            border: '1px solid rgba(255, 255, 255, 0.18)',
            borderRadius: '4px',
            color: '#ffffff',
          }}
        />
        <button
          type="submit"
          title="Create category and move poster there"
          style={{
            padding: '4px 7px',
            fontSize: '11px',
            background: 'var(--accent-primary)',
            color: '#ffffff',
            borderRadius: '4px',
          }}
        >
          <FolderPlus size={12} />
        </button>
      </form>
    </div>
  );
};

