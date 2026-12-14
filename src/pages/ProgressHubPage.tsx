// «Мой прогресс» больше не отдельный хаб: все его вкладки живут в «Дневнике»
// (1.95). Маршрут оставлен, чтобы старые закладки и ссылки не бились.

import { Navigate } from 'react-router-dom';

export function ProgressHubPage() {
  return <Navigate to="/diary" replace />;
}
