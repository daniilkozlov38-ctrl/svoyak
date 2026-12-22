import { useLayoutEffect, useRef, useState } from "react";
import { type Draft, complete } from "./drafts";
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
import { valid, type Pack, type Card } from "./game";
import { blank } from "./demo";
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
    [row, r] = useState(initial.row),
    [col, c] = useState(initial.col);
  const [state, report] = useState<"empty" | "saving" | "saved" | "failed">(
    initial.updated ? "saved" : "empty",
  );
  const [finishing, setFinishing] = useState(false);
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
    const draft = { id: initial.id, pack: p, row, col, updated: Date.now() };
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
  }, [p, row, col, initial, retry]);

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
  const card = p.topics[row].cards[col];
  function change(f: (v: Pack) => void) {
    const next = structuredClone(p);
    f(next);
    set(next);
  }
  function changeCard(patch: Partial<Card>) {
    change((v) => Object.assign(v.topics[row].cards[col], patch));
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
        const q = next.topics[row]?.cards[col];
        if (q) Object.assign(q, { [k]: reader.result });
        return next;
      });
    reader.readAsDataURL(file);
  }
  async function submit() {
    if (!valid(p))
      return alert(
        "Проверьте название, время (1–3600 секунд), цены (1–100 000) и темы. В каждой ячейке заполните вопрос с ответом или настройки модификатора.",
      );
    setFinishing(true);
    try {
      await done({ id: initial.id, pack: p, row, col, updated: Date.now() });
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
            "Загружаем рисунок…"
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
        <div className="columns editor">
          <section className="card">
            <h3>Игровое поле</h3>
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
              {p.prices.map((price, i) => (
                <input
                  type="number"
                  min={1}
                  key={i}
                  aria-label={"Цена " + (i + 1)}
                  value={price || ""}
                  onChange={(e) =>
                    change((v) => (v.prices[i] = +e.target.value))
                  }
                />
              ))}
              <span />
              {p.topics.map((t, j) => (
                <div className="row" key={j}>
                  <input
                    placeholder={"Тема " + (j + 1)}
                    value={t.name}
                    onChange={(e) =>
                      change((v) => (v.topics[j].name = e.target.value))
                    }
                  />
                  {t.cards.map((item, i) => (
                    <button
                      key={i}
                      title={[
                        t.name,
                        p.prices[i],
                        item.secret ? "Секрет" : "",
                        item.modifier ? "Модификатор" : "",
                        complete(item) ? "" : "Не заполнено",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      className={
                        "editTile " +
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
                      {!item.secret &&
                        !item.modifier &&
                        (complete(item) ? <Check /> : p.prices[i])}
                    </button>
                  ))}
                  <button
                    title="Удалить тему"
                    disabled={p.topics.length === 1}
                    className="plain"
                    onClick={() => {
                      if (confirm("Удалить тему вместе с вопросами?")) {
                        change((v) => v.topics.splice(j, 1));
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
                disabled={p.topics.length >= 10}
                onClick={() =>
                  change((v) =>
                    v.topics.push({ name: "", cards: v.prices.map(blank) }),
                  )
                }
              >
                <Plus />
                Тема
              </button>
              <button
                disabled={p.prices.length >= 8}
                onClick={() =>
                  change((v) => {
                    v.prices.push((v.prices.at(-1) || 0) + 100);
                    v.topics.forEach((t) => t.cards.push(blank()));
                  })
                }
              >
                <Plus />
                Столбец
              </button>
              <button
                disabled={p.prices.length === 1}
                onClick={() => {
                  if (confirm("Удалить последний столбец?")) {
                    change((v) => {
                      v.prices.pop();
                      v.topics.forEach((t) => t.cards.pop());
                    });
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
            <h3>
              {p.topics[row].name || "Тема " + (row + 1)} · {p.prices[col]}
            </h3>
            <CellSettings card={card} change={changeCard} />
            {!card.modifier && (
              <>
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
