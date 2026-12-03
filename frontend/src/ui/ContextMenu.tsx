import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '@/stores/appStore';

function supportsNativePopover(): boolean {
  return typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');
}

export function ContextMenu() {
  const menu = useAppStore((s) => s.contextMenu);
  const closeContextMenu = useAppStore((s) => s.closeContextMenu);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });
  const hasPopover = supportsNativePopover();
  const hostDialog =
    menu.open && menu.restoreEl?.isConnected
      ? (menu.restoreEl.closest('dialog') as HTMLDialogElement | null)
      : null;

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;

    if (!menu.open) {
      if (hasPopover && typeof el.hidePopover === 'function' && el.matches(':popover-open')) {
        el.hidePopover();
      }
      return;
    }

    if (hasPopover && typeof el.showPopover === 'function' && !el.matches(':popover-open')) {
      el.showPopover();
    }

    const width = el.offsetWidth || 200;
    const height = el.offsetHeight || 160;
    const left = Math.max(8, Math.min(menu.x - (menu.alignRight ? width : 0), window.innerWidth - width - 8));
    const top =
      menu.y + height > window.innerHeight
        ? Math.max(8, menu.y - height - 40)
        : menu.y;
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    setPos({ left, top });
  }, [menu.open, menu.x, menu.y, menu.alignRight, menu.items, hasPopover, hostDialog]);

  useEffect(() => {
    if (!menu.open) return;

    const onPointerDown = (e: PointerEvent) => {
      if (hasPopover) return;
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
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [menu.open, closeContextMenu, hasPopover]);

  const menuEl = (
    <div
      ref={menuRef}
      id="v2Menu"
      role="menu"
      popover={hasPopover ? 'auto' : undefined}
      className={`v2-menu${menu.open ? ' show' : ''}`}
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      inert={!menu.open ? true : undefined}
      onToggle={(e) => {
        const nativeEvt = e.nativeEvent as ToggleEvent;
        if (nativeEvt.newState === 'closed' && useAppStore.getState().contextMenu.open) {
          closeContextMenu(false);
        }
      }}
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

  if (hostDialog && hostDialog.isConnected) {
    return createPortal(menuEl, hostDialog);
  }

  return menuEl;
}
