import { Suspense, lazy, useEffect, useState } from 'react';
import { HashRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { Layout } from './components/Layout';
import { SplashPage } from './pages/SplashPage';
import { useProfileStore } from './core/store';
import { getJSON, KEYS } from './core/storage';

// Тяжёлые страницы грузятся отдельными чанками (code-split): первый экран
// открывается быстрее на мобильной сети, а чанк подтягивается при переходе.
// SplashPage остаётся в основном бандле — он показывается первым.
const HubPage = lazy(() => import('./pages/HubPage').then((m) => ({ default: m.HubPage })));
const OnboardingPage = lazy(() => import('./pages/OnboardingPage').then((m) => ({ default: m.OnboardingPage })));
const CoachPage = lazy(() => import('./pages/CoachPage').then((m) => ({ default: m.CoachPage })));
const CoachOnboardingPage = lazy(() => import('./pages/CoachOnboardingPage').then((m) => ({ default: m.CoachOnboardingPage })));
const ProgramHubPage = lazy(() => import('./pages/ProgramHubPage').then((m) => ({ default: m.ProgramHubPage })));
const MyProgramsPage = lazy(() => import('./pages/MyProgramsPage').then((m) => ({ default: m.MyProgramsPage })));
const ProgramGeneratorPage = lazy(() => import('./pages/ProgramGeneratorPage').then((m) => ({ default: m.ProgramGeneratorPage })));
const LegendsPage = lazy(() => import('./pages/LegendsPage').then((m) => ({ default: m.LegendsPage })));
const CustomProgramPage = lazy(() => import('./pages/CustomProgramPage').then((m) => ({ default: m.CustomProgramPage })));
const ProgramsPage = lazy(() => import('./pages/ProgramsPage').then((m) => ({ default: m.ProgramsPage })));
const ProgramDetailPage = lazy(() => import('./pages/ProgramsPage').then((m) => ({ default: m.ProgramDetailPage })));
const WorkoutPage = lazy(() => import('./pages/WorkoutPage').then((m) => ({ default: m.WorkoutPage })));
const ProgressHubPage = lazy(() => import('./pages/ProgressHubPage').then((m) => ({ default: m.ProgressHubPage })));
const ExercisesPage = lazy(() => import('./pages/ExercisesPage').then((m) => ({ default: m.ExercisesPage })));
const MuscleGroupPage = lazy(() => import('./pages/MuscleGroupPage').then((m) => ({ default: m.MuscleGroupPage })));
const ExerciseDetailPage = lazy(() => import('./pages/ExerciseDetailPage').then((m) => ({ default: m.ExerciseDetailPage })));
const AssessmentPage = lazy(() => import('./pages/AssessmentPage').then((m) => ({ default: m.AssessmentPage })));
const DiaryPage = lazy(() => import('./pages/DiaryPage').then((m) => ({ default: m.DiaryPage })));
const NutritionHubPage = lazy(() => import('./pages/NutritionHubPage').then((m) => ({ default: m.NutritionHubPage })));
const SportPitDetailPage = lazy(() => import('./pages/SportPitDetailPage').then((m) => ({ default: m.SportPitDetailPage })));
const KnowledgePage = lazy(() => import('./pages/KnowledgePage').then((m) => ({ default: m.KnowledgePage })));
const KnowledgeDetailPage = lazy(() => import('./pages/KnowledgePage').then((m) => ({ default: m.KnowledgeDetailPage })));
const AnatomyPage = lazy(() => import('./pages/AnatomyPage').then((m) => ({ default: m.AnatomyPage })));
const AnatomyDetailPage = lazy(() => import('./pages/AnatomyPage').then((m) => ({ default: m.AnatomyDetailPage })));
const SearchPage = lazy(() => import('./pages/SearchPage').then((m) => ({ default: m.SearchPage })));
const TimerPage = lazy(() => import('./pages/TimerPage').then((m) => ({ default: m.TimerPage })));
const MusicPage = lazy(() => import('./pages/MusicPage').then((m) => ({ default: m.MusicPage })));
const MusicEqPage = lazy(() => import('./pages/MusicEqPage').then((m) => ({ default: m.MusicEqPage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

// Пока грузится чанк страницы — лёгкая заглушка в цветах темы.
function PageFallback() {
  return (
    <div className="fg-page-min flex items-center justify-center text-[13px]" style={{ color: 'var(--color-text-secondary)' }}>
      Загрузка…
    </div>
  );
}

function AppRoutes() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<HubPage />} />
          <Route path="/onboarding" element={<OnboardingPage />} />
          <Route path="/coach" element={<CoachPage />} />
          <Route path="/coach/onboarding" element={<CoachOnboardingPage />} />
          <Route path="/programs" element={<ProgramHubPage />} />
          <Route path="/programs/mine" element={<MyProgramsPage />} />
          <Route path="/programs/new" element={<ProgramGeneratorPage />} />
          <Route path="/programs/legends" element={<LegendsPage />} />
          <Route path="/programs/custom" element={<CustomProgramPage />} />
          <Route path="/programs/:id" element={<ProgramDetailPage />} />
          <Route path="/workout" element={<WorkoutPage />} />
          <Route path="/progress" element={<ProgressHubPage />} />
          <Route path="/exercises" element={<ExercisesPage />} />
          <Route path="/exercises/selection" element={<MuscleGroupPage />} />
          <Route path="/exercises/:groupId" element={<MuscleGroupPage />} />
          <Route path="/exercise/:exerciseId" element={<ExerciseDetailPage />} />
          <Route path="/assessment" element={<AssessmentPage />} />
          <Route path="/diary" element={<DiaryPage />} />
          <Route path="/nutrition" element={<NutritionHubPage />} />
          <Route path="/sportpit/:key" element={<SportPitDetailPage />} />
          <Route path="/knowledge" element={<KnowledgePage />} />
          <Route path="/atlas" element={<AnatomyPage />} />
          <Route path="/atlas/:id" element={<AnatomyDetailPage />} />
          {/* Старый адрес атласа остаётся рабочим: на него могут вести закладки. */}
          <Route path="/knowledge/anatomy" element={<Navigate to="/atlas" replace />} />
          <Route path="/knowledge/anatomy/:id" element={<AnatomyDetailPage />} />
          <Route path="/knowledge/:number" element={<KnowledgeDetailPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/timer" element={<TimerPage />} />
          <Route path="/music" element={<MusicPage />} />
          <Route path="/music/eq" element={<MusicEqPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

/**
 * Стартовый экран показывается при каждом запуске приложения — как в Android
 * (SplashActivity → MainActivity). Нажатие «Старт» убирает его и открывает
 * главный экран; если профиля ещё нет — экран знакомства.
 */
function Shell() {
  const navigate = useNavigate();
  const [splashDone, setSplashDone] = useState(false);
  // Настройка «стартовый экран» — как в Android (splash_enabled).
  // Выключается в Настройках.
  const [splashEnabled, setSplashEnabled] = useState(
    () => getJSON<boolean>(KEYS.SPLASH_ENABLED, true)
  );

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEYS.SPLASH_ENABLED) {
        setSplashEnabled(e.newValue !== 'false');
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Пока висит сплэш — заранее подгружаем первый экран, чтобы «Старт»
  // открывался мгновенно (чанки страниц всё равно остаются отдельными).
  useEffect(() => {
    if (splashEnabled && !splashDone) {
      void import('./pages/HubPage');
      void import('./pages/OnboardingPage');
    }
  }, [splashEnabled, splashDone]);

  // Определяем начальный маршрут ДО рендера приложения
  const determineInitialRoute = () => {
    const onboardingDone = getJSON<boolean>('onboarding_done', false);
    const { profile } = useProfileStore.getState();
    const hasRequired = profile?.gender && profile?.age > 0 && profile?.heightCm > 0 && profile?.weightKg > 0;
    const fresh = !onboardingDone && !hasRequired;
    if (fresh) return '/onboarding';
    // Ссылку на конкретный экран не теряем: обновление страницы или прямой
    // адрес (/#/progress) должны вернуть туда же, а не на главный.
    const current = window.location.hash.replace(/^#/, '') || '/';
    if (current !== '/' && current !== '') return current;
    if (!splashEnabled) return '/settings';
    return '/';
  };

  // Если сплеш отключён или уже пройден — рендерим приложение сразу
  if (!splashEnabled || splashDone) {
    return <AppRoutes />;
  }

  // Иначе рендерим ТОЛЬКО SplashPage; после «Старт» переходим на нужный маршрут
  return (
    <SplashPage
      onDone={() => {
        navigate(determineInitialRoute(), { replace: true });
        setSplashDone(true);
      }}
    />
  );
}

function App() {
  return (
    <HashRouter>
      <Shell />
    </HashRouter>
  );
}

export default App;
