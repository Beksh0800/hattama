// Новая версия сайта после деплоя: старая вкладка иначе работает со старым кодом, пока её не перезагрузят.
// Сравниваем имя главного скрипта в свежем index.html с тем, что загружено сейчас (Vite меняет хэш в имени).
import { useEffect, useState } from 'react';
import { hasUnsaved } from './draft';

const CHECK_EVERY_MS = 5 * 60 * 1000;
const scriptOf = (html: string) => /<script[^>]+src="([^"]*\/assets\/index-[^"]+\.js)"/.exec(html)?.[1] ?? null;
const current = scriptOf(document.documentElement.outerHTML);

async function latest(): Promise<string | null> {
  if (!current || import.meta.env.DEV) return null;
  try {
    const res = await fetch('/index.html', { cache: 'no-store' });
    const next = res.ok ? scriptOf(await res.text()) : null;
    return next && next !== current ? next : null;
  } catch {
    return null;
  }
}

export function useNewVersion(): boolean {
  const [outdated, setOutdated] = useState(false);
  useEffect(() => {
    let stop = false;
    const check = async () => {
      const next = stop ? null : await latest();
      if (!next) return;
      // Вкладка в фоне и ничего не набрано — обновляем незаметно (один раз на версию, чтобы не зациклиться)
      if (document.hidden && !hasUnsaved() && sessionStorage.getItem('hattama:reloadedFor') !== next) {
        sessionStorage.setItem('hattama:reloadedFor', next);
        window.location.reload();
      } else setOutdated(true);
    };
    const timer = window.setInterval(() => void check(), CHECK_EVERY_MS);
    const onVisible = () => document.visibilityState === 'visible' && void check();
    document.addEventListener('visibilitychange', onVisible);
    void check();
    return () => {
      stop = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return outdated;
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}
