import { useState } from "react";
import { ArrowLeft, Check, Plus, Trash2, ImagePlus } from "lucide-react";
import { valid, type Pack, type Card } from "./game";
import { blank } from "./demo";
import { Rich } from "./ui";
export function Editor({
  initial,
  done,
  back,
}: {
  initial: Pack;
  done: (p: Pack) => void;
  back: () => void;
}) {
  const [p, set] = useState(initial),
    [row, r] = useState(0),
    [col, c] = useState(0);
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
    reader.onload = () =>
      set((old) => {
        const next = structuredClone(old);
        const q = next.topics[row]?.cards[col];
        if (q) Object.assign(q, { [k]: reader.result });
        return next;
      });
    reader.readAsDataURL(file);
  }
  function submit() {
    if (!valid(p))
      return alert(
        "Проверьте название, время (1–3600 секунд), цены (1–100 000), темы и все условия с ответами. Решение можно оставить пустым.",
      );
    done(p);
  }
  return (
    <div className="wrap">
      <header>
        <button
          className="plain"
          onClick={() => {
            if (p === initial || confirm("Выйти без сохранения?")) back();
          }}
        >
          <ArrowLeft />
          Библиотека
        </button>
        <button className="primary" onClick={submit}>
          <Check />
          Сохранить игру
        </button>
      </header>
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
                onChange={(e) => change((v) => (v.prices[i] = +e.target.value))}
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
                    className={row === j && col === i ? "primary" : ""}
                    onClick={() => {
                      r(j);
                      c(i);
                    }}
                  >
                    {(item.q || item.qi) && (item.a || item.ai) ? (
                      <Check />
                    ) : (
                      p.prices[i]
                    )}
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
            Выберите ячейку, чтобы изменить вопрос. Галочкой отмечены
            заполненные ячейки.
          </p>
        </section>
        <section className="card">
          <h3>
            {p.topics[row].name || "Тема " + (row + 1)} · {p.prices[col]}
          </h3>
          <p className="note">
            Для формул используйте $…$ или $$…$$. Например, {"$\\frac{1}{2}$"}.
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
        </section>
      </div>
    </div>
  );
}
