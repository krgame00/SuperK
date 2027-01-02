"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";
import { computeAnchoredPortalPosition } from "@/lib/workspace/portalMenuPosition";

export interface WorkspaceMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  itemRef?: Ref<HTMLButtonElement>;
  section?: string;
  onSelect: () => void;
}

export interface WorkspaceMenuHandle {
  openAndFocusItem(id: string): void;
  focusTrigger(): void;
}

export interface WorkspaceMenuProps {
  label: string;
  items: WorkspaceMenuItem[];
  disabled?: boolean;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  icon?: ReactNode;
  variant?: "default" | "primary";
  iconOnly?: boolean;
  header?: ReactNode;
  triggerClassName?: string;
}

export const WorkspaceMenu = forwardRef<WorkspaceMenuHandle, WorkspaceMenuProps>(
  function WorkspaceMenu(
    {
      label,
      items,
      disabled = false,
      triggerRef,
      icon,
      variant = "default",
      iconOnly = false,
      header,
      triggerClassName = "",
    },
    ref,
  ): ReactElement {
    const [open, setOpen] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);
    const menuId = useId();
    const ownTriggerRef = useRef<HTMLButtonElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
    const prevOpenRef = useRef(false);
    const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(null);
    const getTrigger = useCallback(
      () => triggerRef?.current || ownTriggerRef.current,
      [triggerRef],
    );

    const updateMenuPosition = useCallback(() => {
      const trigger = getTrigger();
      if (!trigger || typeof window === "undefined") return;
      const rect = trigger.getBoundingClientRect();
      const panelWidth = menuRef.current?.getBoundingClientRect().width || 288;
      setMenuPos(
        computeAnchoredPortalPosition(rect, window.innerWidth, window.innerHeight, panelWidth),
      );
    }, [getTrigger]);

    useLayoutEffect(() => {
      if (!open) return;
      updateMenuPosition();
      window.addEventListener("resize", updateMenuPosition);
      window.addEventListener("scroll", updateMenuPosition, true);
      return () => {
        window.removeEventListener("resize", updateMenuPosition);
        window.removeEventListener("scroll", updateMenuPosition, true);
      };
    }, [open, updateMenuPosition]);

    useImperativeHandle(
      ref,
      () => ({
        openAndFocusItem: (id: string) => {
          const idx = items.findIndex((item) => item.id === id);
          if (idx >= 0) {
            setActiveIndex(idx);
            if (open) {
              itemRefs.current[idx]?.focus();
            } else {
              setOpen(true);
            }
          }
        },
        focusTrigger: () => {
          (triggerRef?.current || ownTriggerRef.current)?.focus();
        },
      }),
      [items, open, triggerRef],
    );

    useEffect(() => {
      const handleOutsideClick = (e: MouseEvent) => {
        const target = e.target as Node;
        const inTrigger = containerRef.current?.contains(target) ?? false;
        const inMenu = menuRef.current?.contains(target) ?? false;
        if (!inTrigger && !inMenu) {
          setOpen(false);
        }
      };
      if (open) {
        document.addEventListener("mousedown", handleOutsideClick);
      }
      return () => document.removeEventListener("mousedown", handleOutsideClick);
    }, [open]);

    useEffect(() => {
      if (open && !prevOpenRef.current) {
        const firstEnabled = items.findIndex((item) => !item.disabled);
        const targetIndex = activeIndex >= 0 ? activeIndex : firstEnabled;
        if (targetIndex >= 0 && itemRefs.current[targetIndex]) {
          itemRefs.current[targetIndex]?.focus();
        }
      }
      prevOpenRef.current = open;
    }, [open, activeIndex, items]);

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key !== "Escape" && target.closest("select, input, textarea")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        getTrigger()?.focus();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (!open) {
          setOpen(true);
          const first = items.findIndex((i) => !i.disabled);
          setActiveIndex(first >= 0 ? first : 0);
        } else {
          let next = (activeIndex + 1) % items.length;
          while (items[next]?.disabled && next !== activeIndex) {
            next = (next + 1) % items.length;
          }
          setActiveIndex(next);
          itemRefs.current[next]?.focus();
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (!open) {
          setOpen(true);
          const last = items.findLastIndex ? items.findLastIndex((i) => !i.disabled) : items.length - 1;
          setActiveIndex(last >= 0 ? last : items.length - 1);
        } else {
          let prev = (activeIndex - 1 + items.length) % items.length;
          while (items[prev]?.disabled && prev !== activeIndex) {
            prev = (prev - 1 + items.length) % items.length;
          }
          setActiveIndex(prev);
          itemRefs.current[prev]?.focus();
        }
      } else if (e.key === "Home") {
        e.preventDefault();
        const first = items.findIndex((i) => !i.disabled);
        if (first >= 0) {
          setActiveIndex(first);
          itemRefs.current[first]?.focus();
        }
      } else if (e.key === "End") {
        e.preventDefault();
        let last = items.length - 1;
        while (last >= 0 && items[last]?.disabled) {
          last--;
        }
        if (last >= 0) {
          setActiveIndex(last);
          itemRefs.current[last]?.focus();
        }
      }
    };

    return (
      <div ref={containerRef} className="relative inline-block text-left" onKeyDown={handleKeyDown}>
        <button
          ref={triggerRef || ownTriggerRef}
          type="button"
          disabled={disabled}
          onClick={() => {
            setOpen((prev) => {
              if (!prev) {
                const first = items.findIndex((i) => !i.disabled);
                setActiveIndex(first >= 0 ? first : 0);
              }
              return !prev;
            });
          }}
          aria-label={iconOnly ? label : undefined}
          title={iconOnly ? label : undefined}
          className={`inline-flex h-9 sm:h-8 items-center gap-1.5 rounded-lg ${iconOnly ? "px-2" : "px-2.5 xl:px-3"} text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-40 shrink-0 whitespace-nowrap ${
            variant === "primary"
              ? "bg-primary text-primary-content hover:bg-primary-hover border border-transparent cursor-pointer"
              : "border border-border bg-surface text-foreground hover:bg-surface-hover cursor-pointer"
          } ${triggerClassName}`}
          aria-haspopup="menu"
          aria-expanded={open}
          id={menuId}
        >
          {icon}
          {!iconOnly && <span>{label}</span>}
          {(!iconOnly || !icon) && (
            <ChevronDown
              aria-hidden="true"
              className={`h-3.5 w-3.5 ${
                variant === "primary" ? "text-primary-content/80" : "text-muted"
              }`}
            />
          )}
        </button>

        {open && (() => {
          const menuNode = (
            <div
              ref={menuRef}
              onKeyDown={handleKeyDown}
              style={{
                top: `${menuPos?.top ?? 54}px`,
                right: `${menuPos?.right ?? 16}px`,
              }}
              className="fixed z-[110] w-72 max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-5rem)] overflow-y-auto origin-top-right rounded-lg border border-border bg-surface p-1.5 shadow-lg [scrollbar-width:thin]"
              role="menu"
              aria-labelledby={menuId}
            >
              {header}
              {items.map((item, idx) => (
                <div key={item.id} role="none">
                {item.section && item.section !== items[idx - 1]?.section && (
                  <div
                    role="presentation"
                    className={`px-2.5 pb-1 text-[11px] font-medium text-muted ${idx > 0 ? "mt-1.5 border-t border-border/70 pt-2" : "pt-1"}`}
                  >
                    {item.section}
                  </div>
                )}
                <button
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    setOpen(false);
                    getTrigger()?.focus();
                    item.onSelect();
                  }}
                  className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                    item.disabled
                      ? "opacity-40 cursor-not-allowed text-muted"
                      : activeIndex === idx
                      ? "bg-surface-hover text-foreground"
                      : "text-foreground hover:bg-surface-hover"
                  }`}
                >
                  {item.icon && <span className="h-4 w-4 shrink-0">{item.icon}</span>}
                  <span>{item.label}</span>
                </button>
                </div>
              ))}
            </div>
          );
          return typeof document !== "undefined" ? createPortal(menuNode, document.body) : menuNode;
        })()}
      </div>
    );
  },
);
