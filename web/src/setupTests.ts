// Подключает проверки вида toBeInTheDocument() и их типы для Vitest
import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// findBy*/waitFor по умолчанию ждут 1 с — на медленной машине CI экран иногда не успевает (тесты падали случайно)
configure({ asyncUtilTimeout: 5000 });
