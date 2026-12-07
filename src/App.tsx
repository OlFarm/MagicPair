import { Fragment, useEffect, useState } from 'react';
import { Home } from './screens/Home';
import { Life } from './screens/Life';
import { NewTournament } from './screens/NewTournament';
import { Stats } from './screens/Stats';
import { TournamentView } from './screens/TournamentView';
import { useLang } from './store';

// Маршруты в хеше: сайт работает из любой папки на сервере без настройки перенаправлений.
function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => {
      setHash(location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash.replace(/^#/, '') || '/';
}

export function App() {
  // Смена языка пересоздаёт экран целиком: так ни одна подпись не останется на старом языке.
  const lang = useLang();
  return (
    <Fragment key={lang}>
      <Screen />
    </Fragment>
  );
}

function Screen() {
  const route = useHash();
  if (route === '/new') return <NewTournament />;
  if (route === '/stats') return <Stats />;
  // #/life/<id турнира> — счётчик открыт из турнира, из меню счётчика можно вернуться обратно.
  if (route === '/life' || route.startsWith('/life/')) return <Life />;
  if (route.startsWith('/t/')) {
    const id = route.slice(3);
    return <TournamentView key={id} id={id} />;
  }
  return <Home />;
}
