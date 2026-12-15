// FitGuide Web — атлас мышц: единый вход в анатомию и базу упражнений.
// Список с поиском по мышцам и упражнениям, карточка мышцы с вкладками
// «Анатомия» и «Упражнения» (полный список базы для этой группы).
// Данные — src/data/anatomy.json (общий с Android assets/anatomy.json).

import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronRight, AlertCircle } from 'lucide-react';
import { PageHeader, MaskIcon, asset } from '../components/ui';
import { MuscleIcon } from '../components/MuscleIcon';
import { useExercises } from '../hooks/useExercises';
import {
  ratingStars, isBasicExercise, isIsolationExercise, levelBadgeOf,
} from '../core/exercises';
import { buildExerciseIndex, byGroupPrimary, pluralExercises } from '../core/exerciseIndex';
import { filterAnatomyExercises } from '../core/anatomyFilter';
import { slotColor, blend, contrastOn } from '../core/palette';
import type { Exercise } from '../data/types';
import anatomy from '../data/anatomy.json';

interface MusclePart {
  name: string;
  function: string;
  how: string;
  ex: string[];
}

interface Muscle {
  id: string;
  key: string;
  view: string;
  title: string;
  latin: string;
  tagline: string;
  where: string;
  functions: string[];
  parts: MusclePart[];
  best: string[];
  feel: string;
  mistakes: string[];
  fact: string;
}

const MUSCLES = (anatomy as { muscles: Muscle[] }).muscles;
const CARDIO = {
  id: 'g17',
  key: 'cardio',
  title: 'Кардио',
  latin: '',
  tagline: 'Выносливость, сердце и жиросжигание',
};

function exerciseSubtitle(ex: Exercise): string {
  const parts: string[] = [];
  if (ex.target) parts.push(ex.target);
  if (ex.type) parts.push(ex.type);
  if (ex.rating) parts.push(ratingStars(ex.rating));
  return parts.join(' · ');
}

/** Бейдж уровня — как в базе упражнений (ExerciseAdapter.bindLevelBadge). */
function levelBadge(ex: Exercise): { text: string; bg: string; color: string } | null {
  const level = levelBadgeOf(ex.difficulty);
  if (!level) return null;
  const bg = blend(slotColor('labelsButtons'), slotColor('circleIcons'), level.intensity);
  return { text: level.text, bg, color: contrastOn(bg) };
}

function sortExercises(list: Exercise[]): Exercise[] {
  const rank = (ex: Exercise) => {
    if (isBasicExercise(ex)) return 0;
    if (isIsolationExercise(ex)) return 1;
    return (ex.type || '').toLowerCase().includes('кардио') ? 2 : 3;
  };
  return list.slice().sort((a, b) => {
    const byType = rank(a) - rank(b);
    if (byType !== 0) return byType;
    const byRating = (b.rating || 0) - (a.rating || 0);
    if (byRating !== 0) return byRating;
    return (a.name || '').localeCompare(b.name || '', 'ru');
  });
}

function sectionOf(ex: Exercise): string {
  if (isBasicExercise(ex)) return 'Базовые';
  if (isIsolationExercise(ex)) return 'Изолирующие';
  if ((ex.type || '').toLowerCase().includes('кардио')) return 'Кардио';
  return ex.type || 'Упражнения';
}

export function AnatomyPage() {
  const navigate = useNavigate();
  const { exercises, muscleGroups } = useExercises();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();

  const index = useMemo(
    () => buildExerciseIndex(muscleGroups, exercises),
    [muscleGroups, exercises],
  );

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of MUSCLES) map.set(m.id, byGroupPrimary(index, m.id).length);
    map.set('g17', byGroupPrimary(index, 'g17').length);
    return map;
  }, [index]);

  // Мышцы: совпадения по названию, латыни, функции, месту и пучкам,
  // плюс синонимы из мышечных групп базы («плечи» → дельтовидные).
  const matchedMuscles = useMemo(() => {
    if (!q) return MUSCLES;
    const ids = new Set<string>();
    for (const m of MUSCLES) {
      const hay = [m.title, m.latin, m.tagline, m.where, m.key]
        .concat(m.parts.map(p => p.name + ' ' + p.function))
        .join(' ')
        .toLowerCase();
      if (hay.includes(q)) ids.add(m.id);
    }
    for (const g of muscleGroups) {
      const subHay = (g.subgroups || [])
        .map(sg => `${sg.name || ''} ${sg.muscles || ''}`)
        .join(' ')
        .toLowerCase();
      if (g.name.toLowerCase().includes(q) || subHay.includes(q)) {
        if (MUSCLES.some(m => m.id === g.id)) ids.add(g.id);
      }
    }
    return MUSCLES.filter(m => ids.has(m.id));
  }, [q, muscleGroups]);

  const cardioHit = !q || CARDIO.title.toLowerCase().includes(q)
    || CARDIO.tagline.toLowerCase().includes(q);

  const exerciseHits = useMemo(() => {
    if (!q) return [] as Exercise[];
    return exercises.filter(ex => !ex.hidden && (
      (ex.name || '').toLowerCase().includes(q)
      || (ex.target || '').toLowerCase().includes(q)
    ));
  }, [q, exercises]);

  const showSearch = q.length > 0;

  return (
    <div className="max-w-2xl mx-auto w-full">
      <PageHeader
        title="Атлас мышц"
        subtitle="Анатомия и база упражнений: где мышца, за что отвечает и чем её тренировать"
        onBack={() => navigate('/')}
      />

      <div
        className="flex items-center min-h-[54px] mx-3 mb-2 px-4 py-2.5 rounded-[16px]"
        style={{ background: 'var(--color-surface-variant)', border: '1px solid var(--color-outline)' }}
      >
        <MaskIcon src={asset('icons/ic_search.svg')} color="var(--color-text-secondary)" size={20} />
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Упражнение или мышца…"
          className="flex-1 min-w-0 ml-2.5 bg-transparent outline-none text-[15px]"
          style={{ color: 'var(--color-text-main)' }}
        />
        {query && (
          <button
            onClick={() => setQuery('')}
            aria-label="Очистить"
            className="w-11 h-11 flex items-center justify-center flex-shrink-0 active:opacity-70"
          >
            <MaskIcon src={asset('icons/ic_close.svg')} color="var(--color-text-secondary)" size={20} />
          </button>
        )}
      </div>

      <div className="px-3.5 pt-1.5 pb-6">
        {showSearch && matchedMuscles.length > 0 && (
          <div className="px-1 pt-2 pb-1.5 text-[12px] font-bold uppercase tracking-wider"
            style={{ color: 'var(--p-labels-text)' }}>
            Мышцы
          </div>
        )}
        {matchedMuscles.map(m => (
          <MuscleCard
            key={m.id}
            title={m.title}
            latin={m.latin}
            tagline={m.tagline}
            count={counts.get(m.id) || 0}
            onClick={() => navigate(`/atlas/${m.id}`)}
            icon={<MuscleIcon name={m.key} height={64} />}
          />
        ))}

        {cardioHit && !showSearch && (
          <MuscleCard
            title={CARDIO.title}
            latin=""
            tagline={CARDIO.tagline}
            count={counts.get('g17') || 0}
            onClick={() => navigate('/atlas/g17')}
            icon={<MaskIcon src={asset('icons/ic_heart.svg')} color="var(--p-circle)" size={44} />}
          />
        )}

        {showSearch && exerciseHits.length > 0 && (
          <div className="px-1 pt-4 pb-1.5 text-[12px] font-bold uppercase tracking-wider"
            style={{ color: 'var(--p-labels-text)' }}>
            Упражнения
          </div>
        )}
        {exerciseHits.map(ex => {
          const badge = levelBadge(ex);
          return (
          <button
            key={ex.id}
            onClick={() => navigate(`/exercise/${ex.id}`)}
            className="w-full text-left flex items-center mb-2.5 px-3.5 py-3 rounded-[18px] active:opacity-80"
            style={{
              background: 'var(--p-labels)',
              border: '1px solid var(--p-outline)',
            }}
          >
            <span className="w-11 h-11 flex items-center justify-center flex-shrink-0">
              <MaskIcon src={asset('icons/ic_dumbbell.svg')} color="var(--p-circle)" size={30} />
            </span>
            <span className="flex-1 min-w-0 ml-3">
              <span className="block text-[14.5px] font-medium leading-snug" style={{ color: 'var(--color-text-main)' }}>
                {ex.name}
              </span>
              <span className="block mt-0.5 text-[11.5px] truncate" style={{ color: 'var(--color-text-secondary)' }}>
                {exerciseSubtitle(ex)}
              </span>
            </span>
            {badge && (
              <span
                className="flex-shrink-0 ml-2 px-2 py-[3px] rounded-[7px] text-[10.5px] font-bold"
                style={{ background: badge.bg, color: badge.color }}
              >
                {badge.text}
              </span>
            )}
            <ChevronRight className="w-[18px] h-[18px] flex-shrink-0" style={{ color: 'var(--p-outline)' }} />
          </button>
          );
        })}

        {showSearch && matchedMuscles.length === 0 && exerciseHits.length === 0 && (
          <p className="px-8 py-14 text-center text-[15px]" style={{ color: 'var(--color-text-secondary)' }}>
            Ничего не найдено — попробуйте другое слово.
          </p>
        )}
      </div>
    </div>
  );
}

function MuscleCard({ title, latin, tagline, count, icon, onClick }: {
  title: string;
  latin: string;
  tagline: string;
  count: number;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full text-left flex items-center mb-2.5 active:opacity-80"
      style={{
        background: 'var(--p-labels)',
        border: '1px solid var(--p-outline)',
        borderRadius: 18,
        padding: '10px 14px',
      }}
    >
      <span className="w-[62px] flex justify-center flex-shrink-0">{icon}</span>
      <span className="flex-1 min-w-0 ml-3">
        <span className="block text-[15px] font-medium truncate" style={{ color: 'var(--color-text-main)' }}>
          {title}
        </span>
        {latin && (
          <span className="block text-[11px] italic truncate" style={{ color: 'var(--color-text-secondary)' }}>
            {latin}
          </span>
        )}
        <span className="block text-[12px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
          {tagline}
        </span>
        <span className="block mt-0.5 text-[11px] font-medium" style={{ color: 'var(--color-primary, var(--p-circle))' }}>
          {pluralExercises(count)}
        </span>
      </span>
      <ChevronRight className="w-[18px] h-[18px] flex-shrink-0" style={{ color: 'var(--p-outline)' }} />
    </button>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h3
        className="text-[12px] font-bold uppercase tracking-wider mb-2 px-1"
        style={{ color: 'var(--p-labels-text)' }}
      >
        {title}
      </h3>
      <div className="text-[15px] leading-[1.7]" style={{ color: 'var(--color-text-main)' }}>
        {children}
      </div>
    </section>
  );
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((s, i) => (
        <li key={i} className="flex gap-2">
          <span style={{ color: 'var(--p-labels-text)' }}>•</span>
          <span>{s}</span>
        </li>
      ))}
    </ul>
  );
}

export function AnatomyDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { exercises, muscleGroups, findById } = useExercises();
  const [tab, setTab] = useState<'anatomy' | 'exercises'>('anatomy');

  // Фильтр вкладки «Упражнения» — как в «Базе упражнений»: пучок, тип, поиск.
  const [exQuery, setExQuery] = useState('');
  const [exSubgroup, setExSubgroup] = useState('');
  const [exType, setExType] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);

  const muscle = useMemo(() => MUSCLES.find(m => m.id === id), [id]);
  const cardio = id === 'g17';
  const group = useMemo(() => muscleGroups.find(g => g.id === id), [muscleGroups, id]);
  const subgroups = group?.subgroups || [];

  // Переход к другой мышце — чистый фильтр, иначе выбранный пучок чужой группы
  // оставит пустой список без объяснения.
  useEffect(() => {
    setExQuery('');
    setExSubgroup('');
    setExType('');
    setFilterOpen(false);
  }, [id]);

  const index = useMemo(
    () => buildExerciseIndex(muscleGroups, exercises),
    [muscleGroups, exercises],
  );
  const list = useMemo(
    () => sortExercises(byGroupPrimary(index, id)),
    [index, id],
  );

  const filtered = useMemo(
    () => filterAnatomyExercises(list, { query: exQuery, subgroup: exSubgroup, type: exType }),
    [list, exQuery, exSubgroup, exType],
  );
  const filterActive = !!exQuery.trim() || !!exSubgroup || !!exType;
  const activeFilterCount = (exQuery.trim() ? 1 : 0) + (exSubgroup ? 1 : 0) + (exType ? 1 : 0);

  if (!muscle && !cardio) {
    return (
      <div className="max-w-2xl mx-auto w-full">
        <PageHeader title="Атлас мышц" onBack={() => navigate('/atlas')} />
        <div className="text-center py-12" style={{ color: 'var(--color-text-secondary)' }}>
          <AlertCircle className="w-10 h-10 mx-auto mb-3" />
          <p>Мышца не найдена</p>
        </div>
      </div>
    );
  }

  const title = muscle ? muscle.title : CARDIO.title;
  const latin = muscle ? muscle.latin : '';
  const tagline = muscle ? muscle.tagline : CARDIO.tagline;
  const showExercises = cardio || tab === 'exercises';

  const exButton = (exId: string) => {
    const ex = findById(exId);
    if (!ex || ex.hidden) return null;
    return (
      <button
        key={exId}
        onClick={() => navigate(`/exercise/${ex.id}`)}
        className="w-full text-left flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 active:opacity-70"
        style={{
          background: 'var(--p-labels)',
          border: '1px solid var(--p-outline)',
          borderRadius: 12,
          marginTop: 6,
          color: 'var(--color-text-main)',
        }}
      >
        <span className="text-[13.5px] leading-snug">{ex.name}</span>
        <span className="text-[11px] flex-shrink-0" style={{ color: 'var(--color-text-secondary)' }}>
          {ratingStars(ex.rating || 0)}
        </span>
      </button>
    );
  };

  const exerciseRow = (ex: Exercise) => {
    const badge = levelBadge(ex);
    return (
    <button
      key={ex.id}
      onClick={() => navigate(`/exercise/${ex.id}`)}
      className="w-full text-left flex items-center gap-3 rounded-[14px] px-3.5 py-3 mb-2 active:opacity-80"
      style={{
        background: 'var(--p-labels)',
        border: '1px solid var(--p-outline)',
      }}
    >
      <span className="w-9 h-9 flex items-center justify-center flex-shrink-0">
        <MaskIcon src={asset('icons/ic_dumbbell.svg')} color="var(--p-circle)" size={26} />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[14px] leading-snug" style={{ color: 'var(--color-text-main)' }}>
          {ex.name}
        </span>
        <span className="block mt-0.5 text-[11.5px]" style={{ color: 'var(--color-text-secondary)' }}>
          {exerciseSubtitle(ex)}
        </span>
        {badge && (
          <span
            className="inline-block mt-1.5 px-2 py-[2px] rounded-[7px] text-[11px] font-bold"
            style={{ background: badge.bg, color: badge.color }}
          >
            {badge.text}
          </span>
        )}
      </span>
      <ChevronRight className="w-[18px] h-[18px] flex-shrink-0" style={{ color: 'var(--p-outline)' }} />
    </button>
    );
  };

  let lastSection = '';

  return (
    <div className="max-w-2xl mx-auto w-full">
      <PageHeader title={title} subtitle={latin} onBack={() => navigate('/atlas')} />

      <div className="px-4 pb-10">
        <div className="flex justify-center pt-1">
          {muscle ? (
            <MuscleIcon name={muscle.key} height={210} />
          ) : (
            <MaskIcon src={asset('icons/ic_heart.svg')} color="var(--p-circle)" size={110} />
          )}
        </div>
        <p className="text-center text-[14px] mt-1" style={{ color: 'var(--color-text-main)' }}>
          {tagline}
        </p>

        {muscle && (
          <div className="flex justify-center gap-2 mt-4">
            {(['anatomy', 'exercises'] as const).map(key => {
              const active = tab === key;
              return (
                <button
                  key={key}
                  onClick={() => setTab(key)}
                  className="px-3.5 py-2 rounded-full text-[13px] font-medium active:opacity-80"
                  style={{
                    background: active ? 'var(--p-circle)' : 'var(--p-labels)',
                    color: active ? 'var(--p-on-circle)' : 'var(--color-text-main)',
                    border: '1px solid var(--p-outline)',
                  }}
                >
                  {key === 'anatomy' ? 'Анатомия' : `Упражнения · ${list.length}`}
                </button>
              );
            })}
          </div>
        )}

        {!showExercises && muscle && (
          <>
            <Section title="Где находится">
              <p>{muscle.where}</p>
            </Section>

            <Section title="Что делает">
              <Bullets items={muscle.functions} />
            </Section>

            <Section title="Пучки и головки">
              <div className="space-y-3">
                {muscle.parts.map((p, i) => (
                  <div
                    key={i}
                    className="rounded-2xl p-3.5"
                    style={{ background: 'var(--p-labels)', border: '1px solid var(--p-outline)' }}
                  >
                    <div className="text-[15px] font-semibold" style={{ color: 'var(--color-text-main)' }}>
                      {p.name}
                    </div>
                    <p className="text-[13.5px] leading-relaxed mt-1" style={{ color: 'var(--color-text-secondary)' }}>
                      {p.function}
                    </p>
                    <p className="text-[13.5px] leading-relaxed mt-1.5" style={{ color: 'var(--color-text-main)' }}>
                      <b>Как включить:</b> {p.how}
                    </p>
                    {p.ex.map(exButton)}
                  </div>
                ))}
              </div>
            </Section>

            <Section title="Лучшие упражнения">
              <div>{muscle.best.map(exButton)}</div>
            </Section>

            <Section title="Как почувствовать">
              <p>{muscle.feel}</p>
            </Section>

            <Section title="Типичные ошибки">
              <Bullets items={muscle.mistakes} />
            </Section>

            <Section title="Интересный факт">
              <p>{muscle.fact}</p>
            </Section>
          </>
        )}

        {showExercises && (
          <div className="mt-5">
            {list.length > 0 && (
              <>
                <p className="text-[13px] leading-relaxed mb-2" style={{ color: 'var(--color-text-secondary)' }}>
                  {filterActive
                    ? `Показано ${filtered.length} из ${list.length} — нажмите, чтобы открыть карточку.`
                    : `${pluralExercises(list.length)} — нажмите, чтобы открыть карточку.`}
                </p>

                {/* Кнопка «Фильтр»: пока не нажали — вариантов не видно. */}
                <div className="mb-3">
                  <button
                    onClick={() => setFilterOpen(v => !v)}
                    aria-expanded={filterOpen}
                    className={`fg-chip flex items-center gap-1.5 ${filterOpen || filterActive ? 'fg-chip-on' : ''}`}
                  >
                    <MaskIcon
                      src={asset('icons/ic_equalizer.svg')}
                      color={filterOpen || filterActive ? 'var(--p-on-circle)' : 'var(--p-labels-text)'}
                      size={16}
                    />
                    Фильтр{activeFilterCount > 0 ? ` · ${activeFilterCount}` : ''}
                  </button>
                </div>

                {filterOpen && (
                  <>
                    {subgroups.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mb-1.5">
                        <button
                          onClick={() => setExSubgroup('')}
                          className={`fg-chip ${exSubgroup === '' ? 'fg-chip-on' : ''}`}
                        >
                          Все пучки
                        </button>
                        {subgroups.map(sg => (
                          <button
                            key={sg.id}
                            onClick={() => setExSubgroup(sg.id)}
                            className={`fg-chip ${exSubgroup === sg.id ? 'fg-chip-on' : ''}`}
                          >
                            {sg.name}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1.5 mb-3">
                      {[
                        { v: '', label: 'Все' },
                        { v: 'basic', label: 'Базовые' },
                        { v: 'isolation', label: 'Изолирующие' },
                      ].map(t => (
                        <button
                          key={t.v}
                          onClick={() => setExType(t.v)}
                          className={`fg-chip ${exType === t.v ? 'fg-chip-on' : ''}`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>

                    {/* Поиск — внизу панели, под чипами. */}
                    <div
                      className="flex items-center min-h-[50px] px-4 py-2 rounded-[16px]"
                      style={{ background: 'var(--color-surface-variant)', border: '1px solid var(--color-outline)' }}
                    >
                      <MaskIcon src={asset('icons/ic_search.svg')} color="var(--color-text-secondary)" size={20} />
                      <input
                        value={exQuery}
                        onChange={e => setExQuery(e.target.value)}
                        placeholder="Найти упражнение…"
                        className="flex-1 min-w-0 ml-2.5 bg-transparent outline-none text-[15px]"
                        style={{ color: 'var(--color-text-main)' }}
                      />
                      {exQuery && (
                        <button
                          onClick={() => setExQuery('')}
                          aria-label="Очистить"
                          className="w-9 h-9 flex items-center justify-center flex-shrink-0 active:opacity-70"
                        >
                          <MaskIcon src={asset('icons/ic_close.svg')} color="var(--color-text-secondary)" size={18} />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </>
            )}

            {filtered.map(ex => {
              const section = sectionOf(ex);
              const header = section !== lastSection ? section : null;
              lastSection = section;
              return (
                <div key={ex.id}>
                  {header && (
                    <div className="px-1 pt-3 pb-1.5 text-[12px] font-bold uppercase tracking-wider"
                      style={{ color: 'var(--p-labels-text)' }}>
                      {header}
                    </div>
                  )}
                  {exerciseRow(ex)}
                </div>
              );
            })}
            {filtered.length === 0 && list.length > 0 && (
              <p className="text-center py-10 text-[14px]" style={{ color: 'var(--color-text-secondary)' }}>
                Под такой отбор упражнений нет — измените пучок, тип или запрос.
              </p>
            )}
            {list.length === 0 && (
              <p className="text-center py-10 text-[14px]" style={{ color: 'var(--color-text-secondary)' }}>
                Для этой мышцы упражнений в базе пока нет.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
