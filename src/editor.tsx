import { useLayoutEffect, useRef, useState } from "react";
import {
  type Draft,
  complete,
  addRound,
  removeRound,
  removeQuestion,
  changeColumns,
} from "./drafts";
import { saveDraft } from "./draftStorage";
import { CellSettings } from "./special";
import {
  ArrowLeft,
  Check,
  Plus,
  Trash2,
  ImagePlus,
  LockKeyhole,
  Sparkles,
} from "lucide-react";
import {
  valid,
  fieldAt,
  allRounds,
  activeCards,
  topicsAt,
  type Pack,
  type Card,
} from "./game";
import { blank } from "./demo";
import { MediaInput, readClip } from "./videos";
import { Rich } from "./ui";
export function Editor({
  initial,
  done,
  back,
}: {
  initial: Draft;
  done: (draft: Draft) => Promise<void>;
  back: (saved?: Draft) => void;
}) {
  const [p, set] = useState(initial.pack),
    [roundIndex, selectRound] = useState(initial.roundIndex ?? 0),
    [row, r] = useState(initial.row),
    [col, c] = useState(initial.col);
  const [state, report] = useState<"empty" | "saving" | "saved" | "failed">(
    initial.updated ? "saved" : "empty",
  );
  const [finishing, setFinishing] = useState(false);
  const [lastDeleted, remember] = useState<{ marker: Card; previous: Card }>();
  const [uploads, setUploads] = useState(0);
  const [retry, tryAgain] = useState(0);
  const saved = useRef<Draft | undefined>(
    initial.updated ? initial : undefined,
  );

  const firstView = useRef(true);
  // Start a transaction on edit, without waiting for a debounce timer or an unload event.
  useLayoutEffect(() => {
    if (firstView.current) {
      firstView.current = false;
      return;
    }
    // Moving around an untouched game must not create a draft.
    if (!initial.updated && p === initial.pack) return;
    let active = true;
    const draft = {
      id: initial.id,
      pack: p,
      roundIndex,
      row,
      col,
      updated: Date.now(),
    };
    report("saving");
    saveDraft(draft).then(
      () => {
        if (!active) return;
        saved.current = draft;
        report("saved");
      },
      () => {
        if (active) report("failed");
      },
    );
    return () => {
      active = false;
    };
  }, [p, roundIndex, row, col, initial, retry]);

  const busy = finishing || uploads > 0 || state === "saving";
  useLayoutEffect(() => {
    if (!busy && state !== "failed") return;
    function protect(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [busy, state]);
  const rounds = allRounds(p);
  const { topics, prices } = fieldAt(p, roundIndex);
  const card = topics[row].cards[col];
  function goToRound(index: number) {
    selectRound(index);
    r(0);
    c(0);
  }
  function change(f: (v: Pack) => void) {
    const next = structuredClone(p);
    f(next);
    set(next);
  }
  function changeCard(patch: Partial<Card>) {
    change((v) =>
      Object.assign(topicsAt(v, roundIndex)[row].cards[col], patch),
    );
  }
  function deleteSelected() {
    const name = topics[row].name.trim() || "Тема " + (row + 1);
    if (
      !confirm(
        "Удалить вопрос «" +
          name +
          "» за " +
          prices[col] +
          " баллов из раунда " +
          (roundIndex + 1) +
          "? Вместе с ним удалятся ответ, решение, рисунки, медиафайлы и настройки этой ячейки.",
      )
    )
      return;
    const next = structuredClone(p);
    const marker = removeQuestion(next, roundIndex, row, col);
    remember({ marker, previous: card });
    set(next);
  }
  function fillSlot(value: Card) {
    change((v) => {
      topicsAt(v, roundIndex)[row].cards[col] = value;
    });
    remember(undefined);
  }
  async function attachClip(file: File, kind: "audio" | "video") {
    setUploads((n) => n + 1);
    try {
      const clip = await readClip(file, kind);
      set((old) => {
        const next = structuredClone(old);
        const target = topicsAt(next, roundIndex)[row].cards[col];
        target.video = kind === "video" ? clip : undefined;
        target.audio = kind === "audio" ? clip : undefined;
        return next;
      });
    } catch (e) {
      alert(e instanceof Error ? e.message : "Не удалось загрузить файл.");
    } finally {
      setUploads((n) => n - 1);
    }
  }
  async function upload(file: File, k: string) {
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > 1500000
    )
      return alert("Выберите PNG, JPEG или WebP до 1,5 МБ.");
    const reader = new FileReader();
    setUploads((n) => n + 1);
    reader.onloadend = () => setUploads((n) => n - 1);
    reader.onerror = () => alert("Не удалось прочитать рисунок.");
    reader.onload = () =>
      set((old) => {
        const next = structuredClone(old);
        const q = topicsAt(next, roundIndex)[row]?.cards[col];
        if (q) Object.assign(q, { [k]: reader.result });
        return next;
      });
    reader.readAsDataURL(file);
  }
  async function submit() {
    for (const [i, field] of rounds.entries()) {
      if (!activeCards(field).length) {
        goToRound(i);
        return alert(
          "В раунде " +
            (i + 1) +
            " нет вопросов. Добавьте вопрос или удалите этот раунд.",
        );
      }
      const rowIndex = field.findIndex(
        (t) =>
          !t.name.trim() ||
          t.cards.some((item) => !item.removed && !complete(item)),
      );
      if (rowIndex < 0) continue;
      const topic = field[rowIndex];
      const missing = topic.cards.findIndex(
        (item) => !item.removed && !complete(item),
      );
      selectRound(i);
      r(rowIndex);
      c(Math.max(missing, 0));
      return alert(
        "Раунд " +
          (i + 1) +
          ". " +
          (!topic.name.trim()
            ? "Укажите название темы " + (rowIndex + 1) + "."
            : "Заполните ячейку «" +
              topic.name +
              "» за " +
              fieldAt(p, i).prices[missing] +
              " баллов."),
      );
    }
    if (!valid(p))
      return alert(
        "Проверьте название, время (1–3600 секунд), цены (1–100 000) и темы. В каждой ячейке заполните вопрос с ответом или настройки модификатора.",
      );
    setFinishing(true);
    try {
      await done({
        id: initial.id,
        pack: p,
        roundIndex,
        row,
        col,
        updated: Date.now(),
      });
    } catch {
      setFinishing(false);
      alert(
        "Не удалось сохранить игру. Проверьте свободное место в браузере и попробуйте ещё раз.",
      );
    }
  }
  return (
    <div className="wrap">
      <header className="editorHeader">
        <button
          className="plain"
          disabled={busy}
          onClick={() => {
            if (
              state !== "failed" ||
              confirm(
                "Не удалось сохранить последние изменения. Выйти без них?",
              )
            )
              back(saved.current);
          }}
        >
          <ArrowLeft />
          Библиотека
        </button>
        <div className="flex draftStatus" role="status">
          {finishing ? (
            "Сохраняем игру…"
          ) : uploads ? (
            "Загружаем файл…"
          ) : state === "failed" ? (
            <>
              <span className="failed">Черновик не сохранён</span>
              <button onClick={() => tryAgain((n) => n + 1)}>Повторить</button>
            </>
          ) : state === "saved" ? (
            <span className="flex saved">
              <Check />
              Черновик сохранён
            </span>
          ) : state === "saving" ? (
            "Сохраняем черновик…"
          ) : (
            "Черновик сохранится автоматически"
          )}
        </div>
        <button className="primary" disabled={busy} onClick={submit}>
          <Check />
          Сохранить игру
        </button>
      </header>
      <div inert={finishing}>
        <h1>Конструктор</h1>
        <section className="card">
          <div className="flex fields">
            <label>
              Название игры
              <input
                value={p.title}
                onChange={(e) => set({ ...p, title: e.target.value })}
                placeholder="Моя игра"
              />
            </label>
            <label>
              Секунд на каждый вопрос
              <input
                type="number"
                min={1}
                max={3600}
                value={p.duration || ""}
                onChange={(e) => set({ ...p, duration: +e.target.value })}
              />
            </label>
          </div>
          <div className="flex checks">
            {(["penalty", "auto", "sound"] as const).map((k, i) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={p[k]}
                  onChange={() => set({ ...p, [k]: !p[k] })}
                />
                {["Штраф за ошибку", "Автозапуск таймера", "Звук на пульте"][i]}
              </label>
            ))}
          </div>
        </section>
        <nav className="roundTabs" aria-label="Раунды игры">
          {rounds.map((field, i) => {
            const cards = activeCards(field);
            return (
              <button
                key={i}
                aria-pressed={roundIndex === i}
                aria-label={"Раунд " + (i + 1)}
                className={roundIndex === i ? "primary" : ""}
                onClick={() => {
                  if (i !== roundIndex) goToRound(i);
                }}
              >
                Раунд {i + 1}
                <small>
                  {cards.filter(complete).length}/{cards.length}
                </small>
              </button>
            );
          })}
          <button
            className="addRound"
            onClick={() => {
              change(addRound);
              goToRound(rounds.length);
            }}
          >
            <Plus />
            Добавить раунд
          </button>
        </nav>
        <div className="columns editor">
          <section className="card">
            <div className="between">
              <h3>
                Раунд {roundIndex + 1} · ×{roundIndex + 1}
              </h3>
              {rounds.length > 1 && (
                <button
                  className="plain"
                  disabled={!!uploads}
                  onClick={() => {
                    if (
                      !confirm(
                        "Удалить раунд " +
                          (roundIndex + 1) +
                          " со всеми его вопросами? Номера и цены следующих раундов пересчитаются.",
                      )
                    )
                      return;
                    change((v) => removeRound(v, roundIndex));
                    goToRound(Math.min(roundIndex, rounds.length - 2));
                  }}
                >
                  <Trash2 />
                  Удалить раунд
                </button>
              )}
            </div>
            <p className="roundHint">
              {roundIndex === 0
                ? "Здесь задаются базовые цены. Число столбцов общее для всех раундов."
                : "Цены первого раунда умножены на " +
                  (roundIndex + 1) +
                  ". Темы и вопросы у каждого раунда свои."}
            </p>
            <div
              className="matrix"
              style={{
                gridTemplateColumns:
                  "minmax(142px,2.4fr) repeat(" +
                  p.prices.length +
                  ", minmax(55px,1fr)) 40px",
              }}
            >
              <small>Тема / цена</small>
              {prices.map((price, i) => (
                <input
                  type="number"
                  min={1}
                  key={i}
                  readOnly={roundIndex !== 0}
                  aria-label={"Цена " + (i + 1)}
                  value={price || ""}
                  onChange={(e) =>
                    change((v) => (v.prices[i] = +e.target.value))
                  }
                />
              ))}
              <span />
              {topics.map((t, j) => (
                <div className="row" key={j}>
                  <input
                    placeholder={"Тема " + (j + 1)}
                    value={t.name}
                    onChange={(e) =>
                      change(
                        (v) =>
                          (topicsAt(v, roundIndex)[j].name = e.target.value),
                      )
                    }
                  />
                  {t.cards.map((item, i) => (
                    <button
                      key={i}
                      title={[
                        t.name,
                        prices[i],
                        item.secret ? "Секрет" : "",
                        item.modifier
                          ? item.withQuestion
                            ? "Модификатор и вопрос"
                            : "Модификатор"
                          : "",
                        item.removed
                          ? "Вопрос удалён"
                          : complete(item)
                            ? ""
                            : "Не заполнено",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      className={
                        "editTile " +
                        (item.removed ? "vacant " : "") +
                        (row === j && col === i ? "primary " : "") +
                        (!complete(item) && (item.modifier || item.secret)
                          ? "incomplete"
                          : "")
                      }
                      onClick={() => {
                        r(j);
                        c(i);
                      }}
                    >
                      {item.secret && <LockKeyhole />}
                      {item.modifier && <Sparkles />}
                      {item.removed && "—"}
                      {!item.removed &&
                        !item.secret &&
                        !item.modifier &&
                        (complete(item) ? <Check /> : prices[i])}
                    </button>
                  ))}
                  <button
                    title="Удалить тему"
                    disabled={!!uploads || topics.length === 1}
                    className="plain"
                    onClick={() => {
                      if (confirm("Удалить тему вместе с вопросами?")) {
                        change((v) => topicsAt(v, roundIndex).splice(j, 1));
                        r(0);
                      }
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex checks">
              <button
                disabled={topics.length >= 10}
                onClick={() =>
                  change((v) =>
                    topicsAt(v, roundIndex).push({
                      name: "",
                      cards: v.prices.map(blank),
                    }),
                  )
                }
              >
                <Plus />
                Тема
              </button>
              <button
                disabled={p.prices.length >= 8}
                onClick={() => change((v) => changeColumns(v, true))}
              >
                <Plus />
                {rounds.length > 1 ? "Столбец во все раунды" : "Столбец"}
              </button>
              <button
                disabled={!!uploads || p.prices.length === 1}
                onClick={() => {
                  if (
                    confirm(
                      rounds.length > 1
                        ? "Удалить последний столбец вместе с вопросами во всех раундах?"
                        : "Удалить последний столбец?",
                    )
                  ) {
                    change((v) => changeColumns(v, false));
                    c(0);
                  }
                }}
              >
                Убрать столбец
              </button>
            </div>
            <p className="note">
              <Check size={16} /> Вопрос заполнен　
              <LockKeyhole size={16} /> Секрет　
              <Sparkles size={16} /> Модификатор
            </p>
          </section>
          <section className="card">
            <div className="between cellHeading">
              <h3>
                {topics[row].name || "Тема " + (row + 1)} · {prices[col]}
              </h3>
              {!card.removed && (
                <button
                  className="plain deleteQuestion"
                  disabled={!!uploads}
                  onClick={deleteSelected}
                >
                  <Trash2 />
                  Удалить вопрос
                </button>
              )}
            </div>
            {card.removed ? (
              <div className="emptyQuestion">
                <p>Эта ячейка останется пустой на игровом поле.</p>
                <div className="flex">
                  {lastDeleted?.marker === card && (
                    <button onClick={() => fillSlot(lastDeleted.previous)}>
                      Отменить удаление
                    </button>
                  )}
                  <button className="primary" onClick={() => fillSlot(blank())}>
                    <Plus />
                    Добавить вопрос
                  </button>
                </div>
              </div>
            ) : (
              <CellSettings card={card} change={changeCard} />
            )}
            {!card.removed && (!card.modifier || card.withQuestion) && (
              <>
                <MediaInput
                  file={card.audio ?? card.video}
                  busy={!!uploads}
                  upload={attachClip}
                  remove={() =>
                    changeCard({ video: undefined, audio: undefined })
                  }
                />
                <p className="note">
                  Для формул используйте $…$ или $$…$$. Например,{" "}
                  {"$\\frac{1}{2}$"}.
                </p>
                {(["q", "a", "s"] as const).map((k, i) => {
                  const img = (k + "i") as "qi" | "ai" | "si";
                  return (
                    <div key={k} className="entry">
                      <div className="between">
                        <b>{["Условие", "Ответ", "Решение"][i]}</b>
                        <label className="link">
                          <ImagePlus /> Рисунок
                          <input
                            hidden
                            type="file"
                            accept="image/png,image/webp,image/jpeg"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) void upload(f, img);
                              e.target.value = "";
                            }}
                          />
                        </label>
                      </div>
                      <textarea
                        aria-label={["Условие", "Ответ", "Решение"][i]}
                        rows={i === 1 ? 2 : 4}
                        value={card[k]}
                        onChange={(e) => changeCard({ [k]: e.target.value })}
                      />
                      <Rich value={card[k]} image={card[img]} />
                      {card[img] && (
                        <button onClick={() => changeCard({ [img]: "" })}>
                          Убрать рисунок
                        </button>
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
