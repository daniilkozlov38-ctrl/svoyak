import { useLayoutEffect, useRef } from "react";
import { ArrowRightLeft, Gift, LockKeyhole, Sparkles } from "lucide-react";
import {
  ANSWER_SECONDS,
  delta,
  rule,
  signed,
  type Card,
  type Modifier,
  type Screen,
  type Session,
  type Action,
} from "./game";

export function CellSettings({
  card,
  change,
}: {
  card: Card;
  change: (patch: Partial<Card>) => void;
}) {
  const m = card.modifier;
  function select(kind: string) {
    switch (kind) {
      case "gift":
      case "loss":
        change({ modifier: { kind, points: 1000 } });
        break;
      case "flip":
        change({ modifier: { kind } });
        break;
      case "swap":
        change({ secret: true, modifier: { kind } });
        break;
      case "custom":
        change({ modifier: { kind, text: "", points: 0 } });
        break;
      default:
        change({ modifier: undefined, withQuestion: undefined });
    }
  }
  return (
    <div className="cellSettings">
      <label>
        Содержимое ячейки
        <select
          value={m?.kind ?? "question"}
          onChange={(e) => select(e.target.value)}
        >
          <option value="question">Вопрос</option>
          <optgroup label="Модификаторы">
            <option value="gift">Бонус команде справа</option>
            <option value="loss">Штраф самой дальней команде</option>
            <option value="flip">Плюс на минус</option>
            <option value="swap">Обмен очками после передачи</option>
            <option value="custom">Своё правило</option>
          </optgroup>
        </select>
      </label>
      {m && (
        <label className="flex secretToggle">
          <input
            type="checkbox"
            checked={!!card.withQuestion}
            onChange={(e) => change({ withQuestion: e.target.checked })}
          />
          Вопрос после модификатора
        </label>
      )}
      <label className="flex secretToggle">
        <input
          type="checkbox"
          checked={!!card.secret}
          disabled={m?.kind === "swap"}
          onChange={(e) => change({ secret: e.target.checked })}
        />
        Вопрос с секретом
      </label>
      {card.secret && (
        <p className="note">
          {m
            ? "Правило откроется после передачи ячейки другой команде."
            : card.audio
              ? "После передачи появится аудиозапись. На ответ будет 15 секунд после прослушивания."
              : card.video
                ? "После передачи появится видео. На ответ будет 15 секунд после просмотра."
                : "После передачи вопрос откроется на доске. У получателя одна попытка и " +
                  ANSWER_SECONDS +
                  " секунд на ответ."}
        </p>
      )}
      {m?.kind === "custom" && (
        <label>
          Текст на доске
          <textarea
            rows={4}
            maxLength={350}
            value={m.text}
            placeholder="Напишите правило для команд"
            onChange={(e) =>
              change({ modifier: { ...m, text: e.target.value } })
            }
          />
        </label>
      )}
      {m && "points" in m && (
        <label>
          {m.kind === "custom" ? "Изменение счёта" : "Баллы"}
          <input
            type="number"
            min={m.kind === "custom" ? -100000 : 1}
            max={100000}
            value={Number.isNaN(m.points) ? "" : m.points}
            onChange={(e) =>
              change({ modifier: { ...m, points: e.target.valueAsNumber } })
            }
          />
        </label>
      )}
      {m &&
        (m.kind === "custom" ? (
          <p className="note">
            Укажите число от −100 000 до 100 000. На пульте выберите, чей счёт
            изменится. При нуле достаточно отметить выполнение.
          </p>
        ) : (
          <p className="previewRule">
            {"points" in m &&
            !(m.points > 0 && m.points <= 100000 && Number.isInteger(m.points))
              ? "Укажите целое число от 1 до 100 000."
              : rule(m)}
          </p>
        ))}
      {m?.kind === "gift" && (
        <p className="note">
          После выбора откроется второй слайд. Команда, которая решала, получит
          +1000 за подарок или −1000 за отказ. Сумма подарка соседу задаётся
          отдельно.
        </p>
      )}
      {m && (
        <p className="note">
          {card.withQuestion
            ? card.secret
              ? "Модификатор и вопрос получит одна команда. После применения правила у неё будет одна попытка на 15 секунд."
              : "Примените правило, затем откройте вопрос на пульте. Баллы за ответ считаются отдельно."
            : "Модификатор занимает всю ячейку. Таймер не запускается."}
        </p>
      )}
    </div>
  );
}

export type SpecialFrame = Extract<Screen, { mode: "special" }>;
export function SpecialBoard({ data }: { data: SpecialFrame }) {
  const Symbol = data.passing ? LockKeyhole : Sparkles;
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = panel.current!;
    const fit = () => {
      el.style.fontSize = "";
      let size = parseFloat(getComputedStyle(el).fontSize);
      while (size > 4 && el.scrollHeight > el.clientHeight + 1) {
        size -= 0.5;
        el.style.fontSize = size + "px";
      }
    };
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    fit();
    return () => observer.disconnect();
  }, [data.title, data.actor, data.text, data.outcome]);
  return (
    <section
      className={"specialBoard " + (data.passing ? "passing" : "")}
      ref={panel}
      key={data.title}
    >
      <Symbol aria-hidden="true" />
      <h1>{data.title}</h1>
      <div className="specialActor">{data.actor}</div>
      <div className="specialRule">{data.text}</div>
      {data.outcome && (
        <strong className="specialResult">{data.outcome}</strong>
      )}
    </section>
  );
}

export function SpecialHost({
  g,
  data,
  modifier: m,
  withQuestion,
  act,
}: {
  g: Session;
  data: SpecialFrame;
  modifier?: Modifier;
  withQuestion?: boolean;
  act: (a: Action) => void;
}) {
  const { round: r, teams } = g;
  const points = m ? delta(m) : 0;
  const actor = r.recipient ?? r.turn;
  const swap = m?.kind === "swap";
  const gift = m?.kind === "gift";
  const Symbol = data.passing
    ? LockKeyhole
    : swap
      ? ArrowRightLeft
      : gift
        ? Gift
        : Sparkles;
  return (
    <div className="columns specialHost">
      <section className="card">
        <div className="flex">
          <Symbol />
          <h3>{data.title}</h3>
        </div>
        <h2>{data.actor}</h2>
        <div className="prompt">{data.text}</div>
        {data.outcome && <p role="status">{data.outcome}</p>}
      </section>
      <aside className="card">
        {r.resolved ? (
          <>
            <h3>Итог</h3>
            {teams.map((team, i) => (
              <div className="between tally" key={i}>
                <span>{team}</span>
                <b>{r.scores[i]}</b>
              </div>
            ))}
            <button
              className="primary wide"
              onClick={() =>
                act({ type: withQuestion ? "showQuestion" : "close" })
              }
            >
              {withQuestion ? "Открыть вопрос" : "Закрыть ячейку"}
            </button>
          </>
        ) : data.passing ? (
          <>
            <h3>Кому передать вопрос?</h3>
            <p>
              Выбирает {teams[r.turn]}.{" "}
              {m
                ? "После выбора откроется модификатор."
                : "Сразу после передачи у команды будет " +
                  ANSWER_SECONDS +
                  " секунд на ответ."}
            </p>
            {teams.map(
              (team, id) =>
                id !== r.turn && (
                  <button
                    className="wide between"
                    key={id}
                    onClick={() => act({ type: "pass", id })}
                  >
                    <span>{team}</span>
                    <span>{r.scores[id]}</span>
                  </button>
                ),
            )}
          </>
        ) : m?.kind === "flip" ? (
          <>
            <h3>Смена знака</h3>
            <div className="between tally">
              <span>{teams[actor]}</span>
              <b>
                {signed(r.scores[actor])} → {signed(-r.scores[actor])}
              </b>
            </div>
            <button
              className="primary wide"
              onClick={() => act({ type: "apply" })}
            >
              Сменить знак
            </button>
          </>
        ) : swap ? (
          <>
            <h3>Обмен очками</h3>
            {[r.turn, actor].map((id, i) => (
              <div className="between tally" key={id}>
                <span>{teams[id]}</span>
                <b>
                  {r.scores[id]} → {r.scores[i ? r.turn : actor]}
                </b>
              </div>
            ))}
            <button
              className="primary wide"
              onClick={() => act({ type: "apply" })}
            >
              Обменять очки
            </button>
          </>
        ) : points ? (
          <>
            <h3>
              {gift
                ? "Кто сидит справа?"
                : m?.kind === "loss"
                  ? "Кто дальше всех от ведущего?"
                  : "Чей счёт изменить?"}
            </h3>
            {gift && <p>Решает {teams[actor]}</p>}
            {teams.map(
              (team, id) =>
                (!gift || id !== actor) && (
                  <button
                    className="wide between"
                    key={id}
                    onClick={() => act({ type: "apply", id })}
                  >
                    <span>{team}</span>
                    <b>{signed(points)}</b>
                  </button>
                ),
            )}
            {gift && (
              <button
                className="plain wide"
                onClick={() => act({ type: "decline" })}
              >
                Не давать бонус
              </button>
            )}
          </>
        ) : (
          <button
            className="primary wide"
            onClick={() => act({ type: "apply" })}
          >
            Выполнено
          </button>
        )}
      </aside>
    </div>
  );
}
