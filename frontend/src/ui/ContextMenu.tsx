import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAppStore } from '@/stores/appStore';

export function ContextMenu() {
  const menu = useAppStore((s) => s.contextMenu);
  const closeContextMenu = useAppStore((s) => s.closeContextMenu);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });

  useLayoutEffect(() => {
    if (!menu.open || !menuRef.current) return;
    const el = menuRef.current;
    const width = el.offsetWidth || 200;
    const height = el.offsetHeight || 160;
    const left = Math.max(8, Math.min(menu.x - (menu.alignRight ? width : 0), window.innerWidth - width - 8));
    const top =
      menu.y + height > window.innerHeight
        ? Math.max(8, menu.y - height - 40)
        : menu.y;
    setPos({ left, top });
  }, [menu.open, menu.x, menu.y, menu.alignRight, menu.items]);

  useEffect(() => {
    if (!menu.open) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (target?.closest?.('#v2Menu') || target?.closest?.('[data-v2menu]')) return;
      closeContextMenu(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeContextMenu(true);
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menu.open, closeContextMenu]);

  return (
    <div
      ref={menuRef}
      id="v2Menu"
      role="menu"
      className={`v2-menu${menu.open ? ' show' : ''}`}
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      inert={!menu.open ? true : undefined}
    >
      {menu.items.map((item, idx) =>
        item.type === 'separator' ? (
          <hr key={`sep-${idx}`} />
        ) : (
          <button
            key={`item-${idx}`}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              closeContextMenu(false);
              item.onSelect?.();
            }}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ),
      )}
    </div>
  );
}
