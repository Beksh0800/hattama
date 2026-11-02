import { useRef, useState, type KeyboardEvent } from 'react';
import type { Tab } from '../types/ui';
import './Tabs.css';

interface TabsProps {
  tabs: Tab[];
  variant?: 'default' | 'underline' | 'pill';
  activeTab?: string;
  onChange?: (tabId: string) => void;
  className?: string;
}

// Вкладки по шаблону ARIA: экранная читалка слышит «вкладка, выбрана»; Tab — на выбранную вкладку,
// стрелки ← → (Home, End) — между вкладками
export default function Tabs({
  tabs,
  variant = 'default',
  activeTab: controlledActive,
  onChange,
  className = '',
}: TabsProps) {
  const [internalActive, setInternalActive] = useState(tabs[0]?.id || '');
  const activeId = controlledActive ?? internalActive;
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const select = (tabId: string) => {
    if (onChange) {
      onChange(tabId);
    } else {
      setInternalActive(tabId);
    }
  };

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const last = tabs.length - 1;
    const next = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    select(tabs[next]!.id);
    refs.current[next]?.focus();
  };

  return (
    <div role="tablist" className={`tabs ${variant !== 'default' ? `tabs-${variant}` : ''} ${className}`}>
      {tabs.map((tab, index) => {
        const active = activeId === tab.id;
        return (
          <button
            key={tab.id}
            ref={(element) => {
              refs.current[index] = element;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            className={`tab ${active ? 'tab-active' : ''}`}
            onClick={() => select(tab.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
