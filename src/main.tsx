import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { get, set } from "idb-keyval";
import {
  Monitor,
  Play,
  Copy,
  Download,
  Upload,
  Pencil,
  Trash2,
  Plus,
  Timer,
  Grid2X2,
  ArrowLeft,
  ChevronRight,
  UsersRound,
  FilePenLine,
} from "lucide-react";
import { Board, Host, Logo, Dot } from "./ui";
import { Editor } from "./editor";
import { demo } from "./demo";
import {
  asNewGame,
  begin,
  complete,
  draftTitle,
  library,
  type Game,
  type Draft,
} from "./drafts";
import { commitDraft, readDrafts, removeDraft } from "./draftStorage";
import {
  type Pack,
  type Session,
  valid,
  start,
  ANSWER_SECONDS,
  roundCount,
  allRounds,
  activeCards,
} from "./game";
import "@fontsource-variable/manrope";
import "katex/dist/katex.min.css";
import "./style.css";

function Setup({
  pack,
  launch,
  back,
}: {
  pack: Pack;
  launch: (teams: string[]) => void;
  back: () => void;
}) {
  const [teams, rename] = useState([
    "Команда 1",
    "Команда 2",
    "Команда 3",
    "Команда 4",
  ]);
  return (
    <div className="narrow">
      <button className="plain" onClick={back}>
        <ArrowLeft />В библиотеку
      </button>
      <h1>{pack.title}</h1>
      <p>
        {roundCount(pack) > 1 && "Раундов — " + roundCount(pack) + "　·　"}
        {pack.duration} с на вопрос　·　{ANSWER_SECONDS} с на ответ команды　·　
        {pack.penalty ? "Со штрафами" : "Без штрафов"}
      </p>
      <section className="card">
        <h3>
          <UsersRound /> Команды
        </h3>
        {teams.map((name, i) => (
          <div key={i} className="flex line">
            <Dot id={i} />
            <input
              aria-label={"Название команды " + (i + 1)}
              maxLength={28}
              value={name}
              onChange={(e) =>
                rename(teams.map((t, j) => (i === j ? e.target.value : t)))
              }
            />
            <button
              className="plain"
              disabled={teams.length === 2}
              onClick={() => rename(teams.filter((_, j) => i !== j))}
            >
              <Trash2 />
            </button>
          </div>
        ))}
        <button
          className="plain"
          disabled={teams.length >= 12}
          onClick={() => rename([...teams, "Команда " + (teams.length + 1)])}
        >
          <Plus />
          Добавить команду
        </button>
        <button
          className="primary wide"
          onClick={() => {
            const t = teams.map((x) => x.trim());
            if (t.includes("") || new Set(t).size < t.length)
              return alert("У команд должны быть разные непустые названия.");
            launch(t);
          }}
        >
          <Play />
          Начать игру
        </button>
      </section>
      <p>
        На каждой доске откройте этот сайт и нажмите «Подключить доску». Для
        всех досок используйте один и тот же код с пульта.
      </p>
    </div>
  );
}
function Join() {
  const [code, enter] = useState("");
  return (
    <main className="board">
      <form
        className="join"
        onSubmit={(e) => {
          e.preventDefault();
          location.hash = "board/" + code;
          document.documentElement.requestFullscreen?.().catch(() => {});
        }}
      >
        <Logo />
        <h1>Подключить доску</h1>
        <p>Введите шесть цифр с пульта ведущего</p>
        <input
          aria-label="Код комнаты"
          inputMode="numeric"
          placeholder="000000"
          autoFocus
          maxLength={6}
          value={code}
          onChange={(e) => enter(e.target.value.replace(/\D/g, ""))}
        />
        <button className="gold wide" disabled={code.length !== 6}>
          Подключиться
          <ChevronRight />
        </button>
        <a href="#">В библиотеку</a>
      </form>
    </main>
  );
}
function hasMedia(p: Pack) {
  return allRounds(p).some((topics) =>
    topics.some((t) => t.cards.some((c) => !!c.video || !!c.audio)),
  );
}
async function download({ localId: _id, ...p }: Game) {
  try {
    const archive = hasMedia(p);
    const blob = archive
      ? await (await import("./archive")).exportZip(p)
      : new Blob([JSON.stringify(p, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = p.title + (archive ? ".zip" : ".json");
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  } catch {
    alert("Не удалось скачать игру. Проверьте свободное место в браузере.");
  }
}
// A reload can interrupt IndexedDB just after the board receives an action.
// Bridge that window with a small per-tab snapshot, without copying the pack.
const pendingKey = "svoyak:pending-turn";
function restoreTurn(saved?: Session) {
  if (!saved) return saved;
  try {
    const raw = sessionStorage.getItem(pendingKey);
    if (!raw) return saved;
    const pending = JSON.parse(raw);
    if (pending.code === saved.code && pending.revision > (saved.revision ?? 0))
      return {
        ...saved,
        round: pending.round,
        undo: pending.undo,
        revision: pending.revision,
      };
  } catch {
    /* IndexedDB is still available in storage-restricted browsers. */
  }
  return saved;
}

function Library({ hosting }: { hosting: boolean }) {
  const [packs, list] = useState<Game[] | null>(null),
    [game, record] = useState<Session>(),
    [config, setup] = useState<Pack>(),
    [editing, edit] = useState<Draft>(),
    [drafts, setDrafts] = useState<Draft[]>([]);
  const [error, warn] = useState("");
  const [packing, packStatus] = useState("");
  useEffect(() => {
    Promise.all([get<Pack[]>("games"), get<Session>("session"), readDrafts()])
      .then(([a, b, saved]) => {
        list(library(a));
        setDrafts(saved);
        const restored = restoreTurn(b);
        if (restored && restored !== b) save(restored);
        else record(b);
      })
      .catch(() =>
        warn(
          "Не удалось открыть хранилище браузера. Разрешите сайту сохранять данные.",
        ),
      );
  }, []);
  function store(key: string, value: unknown) {
    void set(key, value).catch(() =>
      warn(
        "Не удалось сохранить данные. Проверьте свободное место и экспортируйте игру.",
      ),
    );
  }
  function save(s: Session) {
    const revision = (s.revision ?? 0) + 1;
    const next = { ...s, revision };
    const snapshot = JSON.stringify({
      code: s.code,
      revision,
      round: s.round,
      undo: s.undo,
    });
    try {
      sessionStorage.setItem(pendingKey, snapshot);
    } catch {
      /* Optional fallback. */
    }
    record(next);
    void set("session", next).then(
      () => {
        try {
          if (sessionStorage.getItem(pendingKey) === snapshot)
            sessionStorage.removeItem(pendingKey);
        } catch {
          /* Optional fallback. */
        }
      },
      () =>
        warn(
          "Не удалось сохранить партию. Проверьте свободное место в браузере.",
        ),
    );
  }
  function update(items: Game[]) {
    list(items);
    store("games", items);
  }
  function go() {
    setup(undefined);
    location.hash = "host";
  }
  function back() {
    edit(undefined);
    setup(undefined);
    location.hash = "";
  }
  if (!packs)
    return <div className="wrap">{error || "Открываем библиотеку…"}</div>;
  async function upload(file: File) {
    try {
      packStatus("Открываем игру…");
      const p: Pack = /\.zip$/i.test(file.name)
        ? await (await import("./archive")).importZip(file)
        : JSON.parse(await file.text());
      if (!valid(p)) throw Error();
      const items = [...packs!, asNewGame(p)];
      try {
        await set("games", items);
        list(items);
      } catch {
        alert(
          "Не удалось сохранить игру. Проверьте свободное место в браузере.",
        );
      }
    } catch {
      alert(
        "Выберите игру Свояка в формате JSON или ZIP со всеми аудио- и видеофайлами.",
      );
    } finally {
      packStatus("");
    }
  }
  return (
    <>
      {error && <div role="alert">{error}</div>}
      {hosting && game ? (
        <Host game={game} save={save} back={back} />
      ) : config ? (
        <Setup
          pack={config}
          back={back}
          launch={(names) => {
            if (
              game &&
              !game.round.final &&
              !confirm("Заменить текущую партию? Её счёт будет потерян.")
            )
              return;
            save(start(config, names));
            go();
          }}
        />
      ) : editing !== undefined ? (
        <Editor
          initial={editing}
          done={async (draft) => {
            const next = await commitDraft(draft);
            list(next);
            setDrafts((rows) => rows.filter((d) => d.id !== draft.id));
            back();
          }}
          back={(saved) => {
            if (saved)
              setDrafts((rows) =>
                [saved, ...rows.filter((d) => d.id !== saved.id)].sort(
                  (a, b) => b.updated - a.updated,
                ),
              );
            back();
          }}
        />
      ) : (
        <div className="wrap library" inert={!!packing}>
          {packing && (
            <div className="archiveStatus" role="status">
              {packing}
            </div>
          )}
          <header>
            <Logo />
            <a className="button" href="#join">
              <Monitor />
              Подключить доску
            </a>
          </header>
          <section className="hero">
            <div>
              <div className="eyebrow">Пульт ведущего</div>
              <h1>
                {game && !game.round.final
                  ? game.pack.title
                  : "Своя игра в классе"}
              </h1>
              {game && !game.round.final ? (
                <>
                  <p>
                    Код {game.code}　·　
                    {roundCount(game.pack) > 1 &&
                      "Раунд " +
                        ((game.round.index ?? 0) + 1) +
                        " из " +
                        roundCount(game.pack) +
                        "　·　"}
                    Сыграно на поле — {game.round.used.length}
                  </p>
                  <button className="gold" onClick={go}>
                    <Play />
                    Продолжить игру
                  </button>
                </>
              ) : (
                <>
                  <p>
                    Подготовьте вопросы, соберите команды и выведите игру на
                    большую доску.
                  </p>
                  <button className="gold" onClick={() => edit(begin())}>
                    <Plus />
                    Создать игру
                  </button>
                </>
              )}
            </div>
            <div className="art" aria-hidden="true">
              <div>100</div>
              <div>300</div>
              <div>
                500<span>✦</span>
              </div>
            </div>
          </section>
          {drafts.length > 0 && (
            <section aria-label="Черновики">
              <div className="between title">
                <h2>Черновики</h2>
              </div>
              {drafts.map((d) => {
                const cards = allRounds(d.pack).flatMap(activeCards);
                const date = new Date(d.updated).toLocaleString("ru-RU", {
                  day: "numeric",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                });
                return (
                  <section className="card libraryRow draftRow" key={d.id}>
                    <div className="thumb">
                      <FilePenLine size={26} />
                    </div>
                    <div className="grow">
                      <h3>{draftTitle(d)}</h3>
                      <div className="meta">
                        <span>
                          Заполнено {cards.filter(complete).length} из{" "}
                          {cards.length}
                        </span>
                        <span>·</span>
                        <time dateTime={new Date(d.updated).toISOString()}>
                          {date}
                        </time>
                      </div>
                    </div>
                    <div className="flex controls">
                      <button
                        className="plain"
                        title="Удалить черновик"
                        aria-label="Удалить черновик"
                        onClick={async () => {
                          if (
                            !confirm(
                              "Удалить черновик «" +
                                draftTitle(d) +
                                "»? Готовые игры сохранятся.",
                            )
                          )
                            return;
                          try {
                            await removeDraft(d.id);
                            setDrafts((rows) =>
                              rows.filter((item) => item.id !== d.id),
                            );
                          } catch {
                            warn(
                              "Не удалось удалить черновик. Попробуйте ещё раз.",
                            );
                          }
                        }}
                      >
                        <Trash2 />
                      </button>
                      <button onClick={() => edit(d)}>
                        <Pencil />
                        Продолжить
                      </button>
                    </div>
                  </section>
                );
              })}
            </section>
          )}
          <div className="between title">
            <h2>Мои игры</h2>
            <div className="flex">
              <label className="button">
                <Upload />
                Импорт
                <input
                  type="file"
                  accept=".json,.zip"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void upload(f);
                    e.target.value = "";
                  }}
                />
              </label>
              <button className="primary" onClick={() => edit(begin())}>
                <Plus />
                Новая игра
              </button>
            </div>
          </div>
          {!packs.length && (
            <p>
              Здесь появятся сохранённые игры.{" "}
              <button onClick={() => update([asNewGame(demo)])}>
                Добавить пример
              </button>
            </p>
          )}
          {packs.map((p, i) => (
            <section className="card libraryRow" key={i}>
              <div className="thumb">
                <Grid2X2 size={26} />
              </div>
              <div className="grow">
                <h3>{p.title}</h3>
                <div className="meta">
                  <Grid2X2 />
                  {roundCount(p) > 1
                    ? "Раундов — " + roundCount(p)
                    : p.topics.some((t) => t.cards.some((card) => card.removed))
                      ? "Ячеек — " + activeCards(p.topics).length
                      : p.topics.length + " × " + p.prices.length}
                  <Timer />
                  {p.duration} с
                </div>
              </div>
              <div className="flex controls">
                <button
                  className="plain"
                  title="Редактировать"
                  onClick={() =>
                    edit(drafts.find((d) => d.id === p.localId) ?? begin(p))
                  }
                >
                  <Pencil />
                </button>
                <button
                  className="plain"
                  title="Сделать копию"
                  onClick={() =>
                    update([
                      ...packs,
                      asNewGame({ ...p, title: p.title + " · копия" }),
                    ])
                  }
                >
                  <Copy />
                </button>
                <button
                  className="plain"
                  title={
                    hasMedia(p) ? "Скачать ZIP с медиафайлами" : "Скачать JSON"
                  }
                  onClick={async () => {
                    packStatus("Готовим файл игры…");
                    try {
                      await download(p);
                    } finally {
                      packStatus("");
                    }
                  }}
                >
                  <Download />
                </button>
                <button
                  className="plain"
                  title="Удалить"
                  onClick={() => {
                    if (confirm("Удалить «" + p.title + "» из библиотеки?"))
                      update(packs.filter((_, j) => j !== i));
                  }}
                >
                  <Trash2 />
                </button>
                <button className="primary" onClick={() => setup(p)}>
                  <Play />
                  Играть
                </button>
              </div>
            </section>
          ))}
          <p className="note">
            Игры, черновики и последняя партия хранятся в этом браузере. Для
            переноса скачайте игру. Комплекты с аудио или видео сохраняются в
            ZIP, остальные в JSON.
          </p>
          {game?.round.final && (
            <button onClick={go}>Итоги последней игры</button>
          )}
        </div>
      )}
    </>
  );
}
function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  if (hash === "#join") return <Join />;
  if (/^#board\/\d{6}$/.test(hash))
    return <Board key={hash} code={hash.slice(7)} />;
  return <Library hosting={hash === "#host"} />;
}
createRoot(document.getElementById("root")!).render(<App />);
