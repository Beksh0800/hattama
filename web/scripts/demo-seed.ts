// Демо-данные для показа программы: сотрудники, документы во всех статусах, замеры для «Нәтижелер».
// Всё создаётся через обычные функции и rules — так же, как это сделал бы человек в интерфейсе.
//
// Запуск (сборка esbuild, см. README):
//   SEED_TARGET=emulator|prod  DIRECTOR_EMAIL=…  DIRECTOR_PASSWORD=…  DEMO_PASSWORD=…  [DEMO_AI=1]  node demo-seed.js
// Демо-сотрудники: адреса @mektep-demo.test (несуществующий домен), пароль DEMO_PASSWORD.
// Замеры помечены «ДЕМО» в примечании; документы — в журнале событием от демо-сотрудников.
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword, updatePassword, type Auth } from 'firebase/auth';
import { addDoc, arrayUnion, collection, connectFirestoreEmulator, doc, getDocs, getFirestore, limit, query, updateDoc, where, type Firestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import {
  FILTER_CODES,
  textHash,
  type Brief,
  type Counts,
  type DocData,
  type DocType,
  type FilterCheck,
  type Issue,
  type Minutes,
  type Mode,
  type Risk,
  type Role,
} from '../../shared/document';

const env = (name: string, required = true) => {
  const value = process.env[name];
  if (required && !value) throw new Error(`Нет переменной ${name}`);
  return value ?? '';
};

const target = env('SEED_TARGET');
const emulator = target === 'emulator';
const config = {
  apiKey: emulator ? 'demo-key' : env('VITE_FIREBASE_API_KEY'),
  authDomain: emulator ? undefined : env('VITE_FIREBASE_AUTH_DOMAIN'),
  projectId: emulator ? 'demo-zhi' : env('VITE_FIREBASE_PROJECT_ID'),
  appId: emulator ? undefined : env('VITE_FIREBASE_APP_ID'),
};
const DEMO_PASSWORD = env('DEMO_PASSWORD');
const useAi = process.env.DEMO_AI === '1';

interface Session {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  fn: Functions;
  uid: string;
  name: string;
  role: Role;
}

let appCount = 0;
async function signIn(email: string, password: string): Promise<Session> {
  const app = initializeApp(config, `s${appCount++}`);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const fn = getFunctions(app, 'europe-west1');
  if (emulator) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    connectFunctionsEmulator(fn, '127.0.0.1', 5001);
  }
  const cred = await signInWithEmailAndPassword(auth, email, password);
  const token = await cred.user.getIdTokenResult();
  return { app, auth, db, fn, uid: cred.user.uid, name: cred.user.displayName ?? email, role: token.claims.role as Role };
}

const call = async <T = unknown>(s: Session, name: string, data: unknown) => (await httpsCallable(s.fn, name)(data)).data as T;

// Демо-сотрудник: если уже есть — входим, иначе директор создаёт и мы сразу меняем временный пароль
async function staff(director: Session, email: string, displayName: string, role: Role): Promise<Session> {
  try {
    return await signIn(email, DEMO_PASSWORD);
  } catch {
    const { password } = await call<{ password: string }>(director, 'createUser', { email, displayName, role });
    const s = await signIn(email, password);
    await updatePassword(s.auth.currentUser!, DEMO_PASSWORD);
    await call(s, 'passwordChanged', {});
    await s.auth.currentUser!.getIdToken(true);
    console.log(`  + ${displayName} (${role})`);
    return s;
  }
}

const now = () => new Date().toISOString();

async function event(s: Session, id: string, action: string, detail: Record<string, unknown> = {}) {
  await addDoc(collection(s.db, 'documents', id, 'events'), { at: now(), uid: s.uid, name: s.name, role: s.role, action, detail });
}

async function work(s: Session, id: string, patch: Partial<DocData>) {
  await updateDoc(doc(s.db, 'documents', id), { ...patch, updatedAt: now() });
}

type IssueSeed = Omit<Issue, 'id' | 'resolved'> & { resolved?: boolean };

interface DocSeed {
  title: string;
  type: DocType;
  mode: Mode;
  risk?: Risk;
  qCode?: string;
  brief: Brief;
  text?: string;
  // До какого статуса довести документ
  until: 'brief' | 'checking' | 'recheck' | 'ready' | 'approved' | 'stopped';
  issues?: IssueSeed[];
  // Итог независимой проверки
  counts?: Counts;
  minutes?: Minutes;
  ai?: boolean;
  stopNote?: string;
}

interface Team {
  director: Session;
  preparer: Session;
  deputy: Session;
  reviewer: Session;
}

async function createDoc(team: Team, seed: DocSeed, author: Session, checker: Session, rechecker: Session) {
  const { id } = await call<{ id: string }>(author, 'createDocument', {
    title: seed.title,
    type: seed.type,
    risk: seed.risk ?? 'green',
    mode: seed.mode,
    qCode: seed.qCode ?? null,
  });
  const red = seed.risk === 'red';
  await work(author, id, { dataConfirmed: !red });
  await event(author, id, 'limitSet', { type: seed.type, mode: seed.mode, risk: seed.risk ?? 'green', dataConfirmed: !red });
  await work(author, id, { brief: seed.brief });
  await event(author, id, 'briefSaved');
  if (seed.until === 'brief' || !seed.text) return id;

  // ИИ-жоба (по-настоящему, если DEMO_AI=1), затем правка человеком до итогового текста
  if (seed.ai && useAi && seed.mode === 'protocol') {
    try {
      await call(author, 'generateDraft', { docId: id });
    } catch (err) {
      console.warn(`  ! ЖИ: ${seed.title}: ${(err as Error).message}`);
    }
  }
  await updateDoc(doc(author.db, 'documents', id), { text: seed.text, filters: FILTER_CODES.map(() => blankFilter()), writers: arrayUnion(author.uid), updatedAt: now() });
  await event(author, id, 'textEdit', { chars: seed.text.length });
  await call(author, 'changeStatus', { docId: id, action: 'startCheck' });

  // Ақаулар: сначала фиксируем, потом закрываем
  const issues: Issue[] = (seed.issues ?? []).map((i, n) => ({ ...i, id: `demo${n + 1}`, resolved: false }));
  for (let n = 0; n < issues.length; n++) {
    await work(checker, id, { issues: issues.slice(0, n + 1) });
    await event(checker, id, 'issueAdd', { filter: issues[n]!.filter, severity: issues[n]!.severity });
  }
  const resolvedAll = issues.map((i, n) => ({ ...i, resolved: seed.issues![n]!.resolved !== false }));
  for (let n = 0; n < resolvedAll.length; n++) {
    if (!resolvedAll[n]!.resolved) continue;
    const step = resolvedAll.map((i, k) => (k <= n ? i : issues[k]!));
    await work(checker, id, { issues: step });
    await event(checker, id, 'issueResolve', { filter: issues[n]!.filter, severity: issues[n]!.severity });
  }
  if (seed.until === 'checking') return id;

  // F1–F6 по итоговому тексту
  const filters: FilterCheck[] = FILTER_CODES.map((code) => ({
    result: 'pass',
    note: FILTER_NOTES[code],
    by: checker.uid,
    byName: checker.name,
    at: now(),
    textHash: textHash(seed.text!),
  }));
  for (let n = 0; n < filters.length; n++) {
    await work(checker, id, { filters: filters.map((f, k) => (k <= n ? f : blankFilter())) });
    await event(checker, id, 'filter', { code: FILTER_CODES[n], result: 'pass' });
  }
  await call(checker, 'changeStatus', { docId: id, action: 'submit' });

  if (seed.minutes) {
    await work(author, id, { minutes: seed.minutes });
    const total = seed.minutes.every((m) => m !== null) ? seed.minutes.reduce((a, b) => a! + b!, 0) : null;
    await event(author, id, 'minutes', { total });
  }
  if (seed.until === 'recheck') return id;

  await call(rechecker, 'changeStatus', { docId: id, action: 'recheck', counts: seed.counts ?? { C: 0, M: 0, m: 0 } });
  if (seed.until === 'ready') return id;
  if (seed.until === 'stopped') {
    await call(team.director, 'changeStatus', { docId: id, action: 'stop', note: seed.stopNote ?? '' });
    return id;
  }
  await call(team.director, 'changeStatus', { docId: id, action: 'approve', note: 'Бекітуге жолданды.' });
  return id;
}

const blankFilter = (): FilterCheck => ({ result: null, note: '', by: null, byName: null, at: null, textHash: null });

const FILTER_NOTES: Record<(typeof FILTER_CODES)[number], string> = {
  F1: 'Мәтінде ЖСН, телефон, мекенжай, оқушы туралы дерек жоқ.',
  F2: 'Күні, уақыты, сандары брифтегі расталған фактілермен салыстырылды.',
  F3: 'Нормативтік сілтеме жоқ немесе ресми дереккөзбен тексерілді.',
  F4: 'Құжат нысаны мен деректемелері мектеп үлгісіне сәйкес.',
  F5: 'Мемлекеттік тілдегі мәтін оқылды, стиль ресми.',
  F6: 'Жауаптылар, мерзім және бақылау тармағы көрсетілген.',
};

// ——— Мазмұны ———

const DOCS: { seed: DocSeed; author: keyof Team; checker: keyof Team; rechecker: keyof Team }[] = [
  {
    author: 'preparer',
    checker: 'preparer',
    rechecker: 'reviewer',
    seed: {
      title: 'Мектепішілік пән олимпиадасын өткізу туралы',
      type: 'order',
      mode: 'protocol',
      qCode: 'Q01',
      ai: true,
      until: 'approved',
      brief: {
        purpose: 'Мектепішілік пән олимпиадасын ұйымдастыру және жауаптыларды белгілеу',
        audience: 'Пән мұғалімдері, әдістемелік бірлестік жетекшілері',
        facts:
          'Олимпиада 2026 жылғы 18–22 қараша аралығында өтеді\n5–11 сынып оқушылары қатысады\nЖауапты — директордың оқу ісі жөніндегі орынбасары\nТапсырмалар 15 қарашаға дейін дайындалады\nНәтижелер 25 қарашаға дейін жарияланады',
        structure: 'Кіріспе, «БҰЙЫРАМЫН» 1–5 тармақ, бақылау',
        deadline: '2026 жылғы 14 қараша',
      },
      text: `БҰЙРЫҚ

Мектепішілік пән олимпиадасын өткізу туралы

Оқушылардың пәндік білімін тереңдету және қабілетті оқушыларды анықтау мақсатында
БҰЙЫРАМЫН:

1. 2026 жылғы 18–22 қараша аралығында 5–11 сынып оқушылары арасында мектепішілік пән олимпиадасы өткізілсін.
2. Олимпиаданы ұйымдастыру директордың оқу ісі жөніндегі орынбасарына жүктелсін.
3. Әдістемелік бірлестік жетекшілері олимпиада тапсырмаларын 15 қарашаға дейін дайындасын.
4. Олимпиада нәтижелері 25 қарашаға дейін қорытындыланып, мектеп сайтында жариялансын.
5. Бұйрықтың орындалуын бақылау директордың оқу ісі жөніндегі орынбасарына жүктелсін.

Директор ____________`,
      issues: [
        {
          filter: 'F2',
          severity: 'M',
          before: '2026 жылғы 19–22 қараша аралығында',
          after: '2026 жылғы 18–22 қараша аралығында',
          source: 'Бриф: расталған факт 1',
        },
        { filter: 'F5', severity: 'm', before: 'жарияланасын', after: 'жариялансын', source: 'Мемлекеттік тіл нормасы' },
      ],
      counts: { C: 0, M: 0, m: 0 },
      minutes: [6, 4, 9, 5, 3],
    },
  },
  {
    author: 'preparer',
    checker: 'preparer',
    rechecker: 'reviewer',
    seed: {
      title: 'Аудандық білім бөліміне оқулықпен қамтамасыз етілу туралы ақпарат',
      type: 'letter',
      mode: 'protocol',
      qCode: 'Q02',
      ai: true,
      until: 'approved',
      brief: {
        purpose: 'Аудандық білім бөлімінің сұрауына оқулықпен қамтамасыз етілу туралы жауап беру',
        audience: 'Аудандық білім бөлімі',
        facts: 'Оқулықпен қамтамасыз етілу — 98 пайыз\nЖетіспейтіні — 7-сыныпқа арналған 12 дана информатика оқулығы\nТапсырыс 2026 жылғы 1 желтоқсанға дейін беріледі',
        structure: 'Сұрауға сілтеме, негізгі мәлімет, жетіспеушілік, шара, қолы',
        deadline: '2026 жылғы 10 қараша',
      },
      text: `Аудандық білім бөліміне

Сіздердің сұрауларыңызға жауап ретінде мектептің 2026–2027 оқу жылына оқулықпен қамтамасыз етілуі туралы мәлімет береміз.

Мектеп оқулықпен 98 пайызға қамтамасыз етілген. 7-сыныпқа арналған информатика оқулығы 12 данаға жетіспейді.

Жетіспейтін оқулықтарға тапсырыс 2026 жылғы 1 желтоқсанға дейін беріледі. Оған дейін оқушылар кітапхана қорындағы оқулықтарды кезекпен пайдаланады.

Директор ____________`,
      issues: [
        { filter: 'F2', severity: 'M', before: '14 данаға жетіспейді', after: '12 данаға жетіспейді', source: 'Бриф: расталған факт 2' },
        {
          filter: 'F6',
          severity: 'm',
          before: 'тапсырыс беріледі',
          after: 'тапсырыс 2026 жылғы 1 желтоқсанға дейін беріледі',
          source: 'Бриф: расталған факт 3',
        },
      ],
      counts: { C: 0, M: 0, m: 1 },
      minutes: [5, 3, 8, 4, 3],
    },
  },
  {
    author: 'deputy',
    checker: 'deputy',
    rechecker: 'reviewer',
    seed: {
      title: 'Ата-аналар жиналысы туралы хабарландыру',
      type: 'notice',
      mode: 'protocol',
      qCode: 'Q03',
      ai: true,
      until: 'approved',
      brief: {
        purpose: 'Ата-аналарды тоқсан қорытындысы бойынша жалпы жиналысқа шақыру',
        audience: 'Ата-аналар',
        facts: 'Жиналыс 2026 жылғы 21 қарашада, сағат 18:00-де өтеді\nОрны — мектептің акт залы\nКүн тәртібі: І тоқсан қорытындысы, оқушылардың қауіпсіздігі',
        structure: 'Тақырып, уақыт пен орын, күн тәртібі, өтініш',
        deadline: '2026 жылғы 17 қараша',
      },
      text: `ХАБАРЛАНДЫРУ

Құрметті ата-аналар!

2026 жылғы 21 қарашада, сағат 18:00-де мектептің акт залында жалпы ата-аналар жиналысы өтеді.

Күн тәртібі:
1. І тоқсанның оқу қорытындысы.
2. Оқушылардың мектептегі және жолдағы қауіпсіздігі.

Жиналысқа міндетті түрде қатысуларыңызды сұраймыз.

Мектеп әкімшілігі`,
      issues: [{ filter: 'F2', severity: 'M', before: 'сағат 17:00-де', after: 'сағат 18:00-де', source: 'Бриф: расталған факт 1' }],
      counts: { C: 0, M: 0, m: 0 },
      minutes: [4, 2, 6, 3, 2],
    },
  },
  {
    author: 'deputy',
    checker: 'deputy',
    rechecker: 'reviewer',
    seed: {
      title: 'Педагогикалық кеңестің күн тәртібі (қараша)',
      type: 'agenda',
      mode: 'protocol',
      qCode: 'Q04',
      ai: true,
      until: 'ready',
      brief: {
        purpose: 'Қарашадағы педагогикалық кеңестің күн тәртібін бекіту',
        audience: 'Педагогикалық ұжым',
        facts:
          'Кеңес 2026 жылғы 27 қарашада, сағат 15:00-де өтеді\nМәселе 1: І тоқсанның оқу нәтижелері — оқу ісі жөніндегі орынбасар\nМәселе 2: Жас мамандармен жұмыс — әдістемелік кеңес төрағасы\nМәселе 3: Әртүрлі',
        structure: 'Күні, уақыты, орны; мәселелер тізімі баяндамашыларымен',
        deadline: '2026 жылғы 20 қараша',
      },
      text: `ПЕДАГОГИКАЛЫҚ КЕҢЕСТІҢ КҮН ТӘРТІБІ

Өтетін күні: 2026 жылғы 27 қараша, сағат 15:00
Орны: мұғалімдер бөлмесі

1. І тоқсанның оқу нәтижелері.
   Баяндамашы: директордың оқу ісі жөніндегі орынбасары.
2. Жас мамандармен жұмыс: тәлімгерлік қорытындысы.
   Баяндамашы: әдістемелік кеңес төрағасы.
3. Әртүрлі.

Хатшы ____________`,
      issues: [{ filter: 'F4', severity: 'm', before: 'Орны көрсетілмеген', after: 'Орны: мұғалімдер бөлмесі', source: 'Мектептің хаттама үлгісі' }],
      counts: { C: 0, M: 0, m: 0 },
      minutes: [5, 3, 7, 3, null],
    },
  },
  {
    author: 'preparer',
    checker: 'preparer',
    rechecker: 'reviewer',
    seed: {
      title: 'Мектеп кезекшілігін ұйымдастыру туралы',
      type: 'order',
      mode: 'protocol',
      qCode: 'Q05',
      ai: true,
      until: 'recheck',
      brief: {
        purpose: 'ІІ тоқсанға мұғалімдер мен сыныптардың кезекшілік кестесін бекіту',
        audience: 'Педагогтар, сынып жетекшілері',
        facts: 'Кезекшілік 2026 жылғы 10 қарашадан 26 желтоқсанға дейін\nКезекшілік апта сайын ауысады\nКесте мектеп сайтында жарияланады\nЖауапты — тәрбие ісі жөніндегі орынбасар',
        structure: 'Кіріспе, «БҰЙЫРАМЫН» 1–4 тармақ',
        deadline: '2026 жылғы 7 қараша',
      },
      text: `БҰЙРЫҚ

Мектеп кезекшілігін ұйымдастыру туралы

Мектептегі тәртіп пен оқушылардың қауіпсіздігін қамтамасыз ету мақсатында
БҰЙЫРАМЫН:

1. 2026 жылғы 10 қарашадан 26 желтоқсанға дейінгі мұғалімдер мен сыныптардың кезекшілік кестесі бекітілсін (қосымша).
2. Кезекшілік апта сайын ауысып отырсын.
3. Кесте мектеп сайтында жариялансын.
4. Бұйрықтың орындалуын бақылау тәрбие ісі жөніндегі орынбасарға жүктелсін.

Директор ____________`,
      minutes: [4, 3, 6, 2, null],
    },
  },
  {
    author: 'preparer',
    checker: 'preparer',
    rechecker: 'reviewer',
    seed: {
      title: 'Спорт күніне шақыру',
      type: 'notice',
      mode: 'protocol',
      ai: true,
      until: 'checking',
      brief: {
        purpose: 'Оқушылар мен ата-аналарды мектептің спорт күніне шақыру',
        audience: 'Оқушылар, ата-аналар',
        facts: 'Спорт күні 2026 жылғы 29 қарашада, сағат 10:00-де басталады\nОрны — мектептің спорт залы\nСпорттық киім міндетті',
        structure: 'Тақырып, уақыт пен орын, талаптар',
        deadline: '2026 жылғы 24 қараша',
      },
      text: `ХАБАРЛАНДЫРУ

Құрметті оқушылар мен ата-аналар!

2026 жылғы 29 қарашада, сағат 11:00-де мектептің спорт залында «Спорт күні» өтеді.

Қатысушыларға спорттық киіммен келу міндетті.

Барлығын белсенді қатысуға шақырамыз!

Мектеп әкімшілігі`,
      issues: [
        { filter: 'F2', severity: 'C', before: 'сағат 11:00-де', after: 'сағат 10:00-де', source: 'Бриф: расталған факт 1', resolved: false },
      ],
    },
  },
  {
    author: 'preparer',
    checker: 'preparer',
    rechecker: 'reviewer',
    seed: {
      title: 'Қалалық әдістемелік кабинетке семинар өткізу туралы хат',
      type: 'letter',
      mode: 'protocol',
      until: 'brief',
      brief: {
        purpose: 'Мектеп базасында облыстық семинар өткізуге келісім сұрау',
        audience: 'Қалалық әдістемелік кабинет',
        facts: 'Семинар тақырыбы — «Функционалдық сауаттылықты дамыту»\nӨтетін күні — 2026 жылғы 12 желтоқсан\nҚатысушылар — 40 педагог\nМектеп акт залы мен 3 кабинет бөледі',
        structure: 'Өтініш, семинар туралы мәлімет, мектептің мүмкіндігі, қолы',
        deadline: '2026 жылғы 20 қараша',
      },
    },
  },
  {
    author: 'deputy',
    checker: 'deputy',
    rechecker: 'reviewer',
    seed: {
      title: 'Оқушының тәртібі туралы мінездеме',
      type: 'letter',
      mode: 'traditional',
      risk: 'red',
      until: 'brief',
      brief: {
        purpose: 'Сот сұрауы бойынша оқушыға мінездеме дайындау (тек адам дайындайды)',
        audience: 'Сыртқы мекеме',
        facts: 'Құжатта оқушы туралы дербес деректер болады — ЖИ-ге беруге тыйым салынған',
        structure: 'Ресми мінездеме үлгісі',
        deadline: '2026 жылғы 15 қараша',
      },
    },
  },
  {
    author: 'preparer',
    checker: 'preparer',
    rechecker: 'director',
    seed: {
      title: 'Жазғы демалыс лагері туралы хабарландыру',
      type: 'notice',
      mode: 'protocol',
      ai: true,
      until: 'stopped',
      stopNote: 'Лагерь мерзімі әлі бекітілмеген — хабарландыру уақытша қажет емес.',
      brief: {
        purpose: 'Жазғы мектеп жанындағы лагерь туралы алдын ала хабарлау',
        audience: 'Ата-аналар',
        facts: 'Лагерь 2027 жылғы маусымда ашылады\nТіркеу кейін жарияланады',
        structure: 'Қысқа хабарландыру',
        deadline: '2026 жылғы 30 қараша',
      },
      text: `ХАБАРЛАНДЫРУ

Құрметті ата-аналар!

2027 жылғы маусым айында мектеп жанынан жазғы демалыс лагері ашылады. Тіркеу тәртібі туралы қосымша хабарланады.

Мектеп әкімшілігі`,
      counts: { C: 0, M: 0, m: 0 },
    },
  },
  // Сол Q01–Q03 кодтары бойынша дәстүрлі тәсілмен (ЖИ-сіз) дайындалған құжаттар — салыстыру үшін
  {
    author: 'deputy',
    checker: 'deputy',
    rechecker: 'reviewer',
    seed: {
      title: 'Мектепішілік пән олимпиадасы туралы (дәстүрлі)',
      type: 'order',
      mode: 'traditional',
      qCode: 'Q01',
      until: 'approved',
      brief: {
        purpose: 'Олимпиаданы ұйымдастыру (салыстыру үшін ЖИ-сіз)',
        audience: 'Пән мұғалімдері',
        facts: 'Олимпиада 2026 жылғы 18–22 қараша аралығында өтеді\n5–11 сынып оқушылары қатысады',
        structure: 'Кіріспе, «БҰЙЫРАМЫН», бақылау',
        deadline: '2026 жылғы 14 қараша',
      },
      text: `БҰЙРЫҚ

Мектепішілік пән олимпиадасы туралы

Дарынды оқушыларды анықтау мақсатында
БҰЙЫРАМЫН:

1. 2026 жылғы 18–22 қараша аралығында 5–11 сынып оқушылары арасында пән олимпиадасы өткізілсін.
2. Ұйымдастыру директордың оқу ісі жөніндегі орынбасарына жүктелсін.
3. Бұйрықтың орындалуын бақылауды өзіме қалдырамын.

Директор ____________`,
      counts: { C: 0, M: 1, m: 1 },
      minutes: [8, 22, 10, 6, 4],
    },
  },
  {
    author: 'deputy',
    checker: 'deputy',
    rechecker: 'reviewer',
    seed: {
      title: 'Оқулықпен қамтамасыз етілу туралы ақпарат (дәстүрлі)',
      type: 'letter',
      mode: 'traditional',
      qCode: 'Q02',
      until: 'approved',
      brief: {
        purpose: 'Білім бөлімінің сұрауына жауап (салыстыру үшін ЖИ-сіз)',
        audience: 'Аудандық білім бөлімі',
        facts: 'Қамтамасыз етілу — 98 пайыз\nЖетіспейтіні — 12 дана',
        structure: 'Хат',
        deadline: '2026 жылғы 10 қараша',
      },
      text: `Аудандық білім бөліміне

Мектептің оқулықпен қамтамасыз етілуі 98 пайызды құрайды. 7-сыныптың информатика оқулығы 12 данаға жетіспейді, тапсырыс беріледі.

Директор ____________`,
      counts: { C: 0, M: 0, m: 1 },
      minutes: [6, 15, 9, 5, 3],
    },
  },
  {
    author: 'deputy',
    checker: 'deputy',
    rechecker: 'reviewer',
    seed: {
      title: 'Ата-аналар жиналысы туралы (дәстүрлі)',
      type: 'notice',
      mode: 'traditional',
      qCode: 'Q03',
      until: 'approved',
      brief: {
        purpose: 'Ата-аналарды жиналысқа шақыру (салыстыру үшін ЖИ-сіз)',
        audience: 'Ата-аналар',
        facts: 'Жиналыс 2026 жылғы 21 қарашада, сағат 18:00-де өтеді\nОрны — акт залы',
        structure: 'Хабарландыру',
        deadline: '2026 жылғы 17 қараша',
      },
      text: `ХАБАРЛАНДЫРУ

Құрметті ата-аналар! 2026 жылғы 21 қарашада, сағат 18:00-де акт залында жалпы ата-аналар жиналысы өтеді. Қатысуларыңызды сұраймыз.

Мектеп әкімшілігі`,
      counts: { C: 0, M: 0, m: 0 },
      minutes: [5, 12, 8, 4, 3],
    },
  },
];

// Q06–Q16: құжаттар бағдарламадан тыс дайындалғандай қолмен енгізілген замерлер (екі режим)
const MANUAL: { qCode: string; type: DocType; traditional: Minutes; protocol: Minutes; tCounts: Counts; pCounts: Counts }[] = [
  { qCode: 'Q06', type: 'order', traditional: [10, 25, 12, 8, 5], protocol: [7, 5, 12, 6, 4], tCounts: { C: 0, M: 1, m: 0 }, pCounts: { C: 0, M: 0, m: 0 } },
  { qCode: 'Q07', type: 'order', traditional: [9, 28, 14, 9, 5], protocol: [8, 6, 13, 7, 4], tCounts: { C: 0, M: 0, m: 2 }, pCounts: { C: 0, M: 0, m: 1 } },
  { qCode: 'Q08', type: 'letter', traditional: [7, 18, 10, 6, 4], protocol: [6, 4, 9, 5, 3], tCounts: { C: 0, M: 1, m: 1 }, pCounts: { C: 0, M: 0, m: 0 } },
  { qCode: 'Q09', type: 'letter', traditional: [8, 20, 9, 5, 4], protocol: [6, 4, 10, 5, 3], tCounts: { C: 0, M: 0, m: 1 }, pCounts: { C: 0, M: 0, m: 0 } },
  { qCode: 'Q10', type: 'notice', traditional: [6, 18, 11, 7, 4], protocol: [5, 3, 9, 5, 3], tCounts: { C: 0, M: 1, m: 0 }, pCounts: { C: 0, M: 0, m: 0 } },
  { qCode: 'Q11', type: 'notice', traditional: [7, 20, 12, 6, 5], protocol: [5, 4, 10, 6, 3], tCounts: { C: 0, M: 0, m: 1 }, pCounts: { C: 0, M: 0, m: 0 } },
  { qCode: 'Q12', type: 'agenda', traditional: [5, 14, 8, 5, 3], protocol: [4, 3, 7, 4, 3], tCounts: { C: 0, M: 0, m: 1 }, pCounts: { C: 0, M: 0, m: 0 } },
  { qCode: 'Q13', type: 'agenda', traditional: [6, 15, 9, 5, 3], protocol: [5, 3, 8, 4, 3], tCounts: { C: 0, M: 1, m: 0 }, pCounts: { C: 0, M: 0, m: 1 } },
  { qCode: 'Q14', type: 'order', traditional: [11, 26, 13, 9, 6], protocol: [8, 6, 14, 7, 5], tCounts: { C: 0, M: 0, m: 1 }, pCounts: { C: 0, M: 0, m: 0 } },
  { qCode: 'Q15', type: 'letter', traditional: [6, 17, 10, 6, 3], protocol: [5, 4, 9, 5, 3], tCounts: { C: 0, M: 0, m: 0 }, pCounts: { C: 0, M: 0, m: 0 } },
  { qCode: 'Q16', type: 'notice', traditional: [6, 16, 9, 6, 4], protocol: [5, 3, 8, 5, 3], tCounts: { C: 0, M: 1, m: 1 }, pCounts: { C: 0, M: 0, m: 0 } },
];

const DEMO_NOTE = 'ДЕМО — тестілік өлшеу, апробация нәтижесі емес';

async function main() {
  console.log(`Мақсат: ${target}`);
  const director = await signIn(env('DIRECTOR_EMAIL'), env('DIRECTOR_PASSWORD'));
  if (director.role !== 'director') throw new Error('Аккаунт директор емес');
  console.log(`Директор: ${director.name}`);

  // Повторный запуск не плодит дубли
  const seeded = await getDocs(query(collection(director.db, 'measurements'), where('note', '==', DEMO_NOTE), limit(1)));
  if (!seeded.empty) throw new Error('Демо-деректер бұрын енгізілген');

  const team: Team = {
    director,
    preparer: await staff(director, 'aigerim@mektep-demo.test', 'Айгерім Сапарова (демо)', 'preparer'),
    deputy: await staff(director, 'gulnar@mektep-demo.test', 'Гүлнар Ахметова (демо)', 'preparer'),
    reviewer: await staff(director, 'marat@mektep-demo.test', 'Марат Жұмабеков (демо)', 'reviewer'),
  };

  for (const d of DOCS) {
    await createDoc(team, d.seed, team[d.author], team[d.checker], team[d.rechecker]);
    console.log(`  ✓ ${d.seed.title} → ${d.seed.until}`);
  }

  for (const m of MANUAL) {
    for (const mode of ['traditional', 'protocol'] as const) {
      await addDoc(collection(team.reviewer.db, 'measurements'), {
        qCode: m.qCode,
        type: m.type,
        mode,
        minutes: m[mode],
        counts: mode === 'traditional' ? m.tCounts : m.pCounts,
        note: DEMO_NOTE,
        createdBy: team.reviewer.uid,
        createdAt: now(),
      });
    }
  }
  console.log(`  ✓ Қолмен енгізілген замерлер: ${MANUAL.length} жұп`);
  process.exit(0);
}

main().catch((err) => {
  console.error('ҚАТЕ:', err?.message ?? err, err?.details ?? '');
  process.exit(1);
});
