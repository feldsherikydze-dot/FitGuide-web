// Хаб «Питание» — порт NutritionHubActivity.
// 4 вкладки: КБЖУ, Кухня, Спортпит, Дневник.
// Как в Android и «Дневнике»: шапка и вкладки закреплены, прокручивается только контент.

import { useState } from 'react';
import type React from 'react';
import { clsx } from 'clsx';
import { PageHeader } from '../components/ui';
import { KbjuTab } from './nutrition/KbjuTab';
import { KitchenTab } from './nutrition/KitchenTab';
import { SportPitTab } from './nutrition/SportPitTab';
import { DiaryTab } from './nutrition/DiaryTab';

const TABS = [
  { key: 'kbju', label: 'КБЖУ' },
  { key: 'kitchen', label: 'Кухня' },
  { key: 'sportpit', label: 'Спортпит' },
  { key: 'diary', label: 'Дневник' },
];

const RENDER: Record<string, () => React.ReactElement> = {
  kbju: () => <KbjuTab />,
  kitchen: () => <KitchenTab />,
  sportpit: () => <SportPitTab />,
  diary: () => <DiaryTab />,
};

export function NutritionHubPage() {
  // Выбранная вкладка переживает переход в карточку добавки и назад — как Activity в Android.
  const [tab, setTabState] = useState<string>(() => {
    try {
      return sessionStorage.getItem('nutrition_tab') || 'kbju';
    } catch {
      return 'kbju';
    }
  });
  const setTab = (key: string) => {
    setTabState(key);
    try {
      sessionStorage.setItem('nutrition_tab', key);
    } catch {
      /* приватный режим — просто не запоминаем */
    }
  };
  const Comp = RENDER[tab] || KbjuTab;

  return (
    <div className="h-[100dvh] overflow-hidden flex flex-col w-full">
      <div className="flex-none max-w-2xl mx-auto w-full space-y-4">
        <PageHeader
          title="Питание"
          subtitle="Калории, макросы и спортпит под твою цель"
          onBack={() => window.history.back()}
        />

        <div className="mx-3 bg-[var(--p-labels)] rounded-xl border border-[var(--p-outline)] p-1 flex">
          {TABS.map(t => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={clsx('flex-1 py-2 px-1 rounded-lg text-[13px] font-medium transition-colors',
                tab === t.key
                  ? 'bg-[var(--p-circle)] text-[var(--p-on-circle)]'
                  : 'text-[var(--color-text-secondary)] hover:bg-black/5')}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-0 fg-scroll fg-no-scrollbar">
        <div className="max-w-2xl mx-auto w-full p-2">
          <Comp />
        </div>
      </div>
    </div>
  );
}
