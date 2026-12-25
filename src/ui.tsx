import { useEffect, useState, useRef, useLayoutEffect } from "react";
import katex from "katex";
import {
  Trophy,
  Flag,
  Check,
  Pause,
  Play,
  RotateCcw,
  Undo2,
  X,
  Monitor,
  ArrowLeft,
  RefreshCw,
  ChevronRight,
  Maximize2,
  Pencil,
} from "lucide-react";
import {
  type Action,
  type Session,
  type Screen,
  screen,
  cardAt,
  fieldAt,
  roundCount,
  clock,
  remaining,
  replyRemaining,
  exclusiveSecret,
  step,
  makeCode,
} from "./game";
import { fitBoard } from "./boardLayout";
import { HostClip, BoardClip } from "./videos";
import { SpecialBoard, SpecialHost } from "./special";
import { connect, type Link, type Packet } from "./link";
export const colors = [
  "#ff765f",
  "#56adff",
  "#45c8a9",
  "#ffc150",
  "#c4a0ff",
  "#ff8bbd",
  "#83d5e5",
  "#acc95a",
  "#ea9b76",
  "#9b9cff",
  "#75da84",
  "#eacc90",
];
export function MathText({ value }: { value: string }) {
  return (
    <>
      {value.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+\$)/g).map((part, i) => {
        if (i % 2 === 0) return part;
        const display = part.startsWith("$$");
        const n = display ? 2 : 1;
        return (
          <span
            key={i}
            dangerouslySetInnerHTML={{
              __html: katex.renderToString(part.slice(n, -n), {
                displayMode: display,
                throwOnError: false,
                trust: false,
                maxSize: 10,
                maxExpand: 500,
              }),
            }}
          />
        );
      })}
    </>
  );
}
export function Rich({ value, image }: { value: string; image?: string }) {
  return (
    <div className="rich">
      <MathText value={value} />
      {image && <img src={image} alt="Иллюстрация" />}
    </div>
  );
}
function useNow() {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => set(Date.now()), 180);
    return () => clearInterval(t);
  }, []);
  return now;
}
export function Logo() {
  return (
    <span className="logo">
      <img src="./mark.svg" alt="" />
      Свояк
    </span>
  );
}
export function Dot({ id }: { id: number }) {
  return <i style={{ background: colors[id] }} />;
}
type GridData = Extract<Screen, { mode: "grid" }>;
function Grid({
  data,
  onOpen,
}: {
  data: GridData;
  onOpen?: (index: number) => void;
}) {
  return (
    <div
      className="grid"
      style={{
        gridTemplateColumns:
          "minmax(0,2.4fr) repeat(" + data.prices.length + ", minmax(0,1fr))",
        gridTemplateRows: "repeat(" + data.topics.length + ",minmax(0,1fr))",
      }}
    >
      {data.topics.map((name, j) => (
        <div className="row" key={j}>
          <div className="topic">{name}</div>
          {data.prices.map((price, i) => {
            const id = j * data.prices.length + i;
            if (data.omitted?.includes(id))
              return <span aria-hidden="true" key={id} className="omitted" />;
            return data.used.includes(id) ? (
              <span className="used" key={id}>
                ·
              </span>
            ) : onOpen ? (
              <button key={id} onClick={() => onOpen(id)}>
                {price}
              </button>
            ) : (
              <span className="tile" key={id}>
                {price}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
function Scores({
  data,
  edit,
}: {
  data: { teams: string[]; scores: number[]; turn: number };
  edit?: (id: number) => void;
}) {
  return (
    <div className="scores">
      {data.teams.map((name, i) => (
        <div key={i} className={data.turn === i ? "turn" : ""}>
          <div>
            <Dot id={i} />
            {name}
          </div>
          {edit ? (
            <button
              className="plain"
              title="Исправить счёт"
              onClick={() => edit(i)}
            >
              {data.scores[i]}
            </button>
          ) : (
            <b>{data.scores[i]}</b>
          )}
        </div>
      ))}
    </div>
  );
}
function Final({
  teams,
  scores,
  completed,
}: {
  teams: string[];
  scores: number[];
  completed?: number;
}) {
  return (
    <div className="final">
      <Trophy size={48} />
      <h1>{completed ? "Итоги раунда " + completed : "Итоги игры"}</h1>
      {teams
        .map((name, i) => ({ name, i, score: scores[i] }))
        .sort((a, b) => b.score - a.score)
        .map(({ name, score, i }) => (
          <div key={i}>
            <strong>{1 + scores.filter((n) => n > score).length}</strong>
            <Dot id={i} />
            {name}
            <b>{score}</b>
          </div>
        ))}
    </div>
  );
}
function Question({
  code,
  data,
  at,
}: {
  code: string;
  data: Extract<Screen, { mode: "card" }>;
  at: number;
}) {
  const now = useNow(),
    box = useRef<HTMLDivElement>(null);
  const left = Math.max(
    0,
    data.left - (data.running ? Math.max(0, now - at) : 0),
  );
  const low = left <= (data.responding ? 5000 : 10000);
  useLayoutEffect(
    () => fitBoard(box.current!),
    [data.text, data.image, data.stage, data.solution, !!data.video],
  );
  return (
    <div className={"question" + (data.video ? " videoQuestion" : "")}>
      <div className="eyebrow">
        {data.label && data.label + "　/　"}
        {data.topic}　/　{data.price}
        {data.paused && (
          <div className="pausedBadge">
            <Pause /> Пауза
          </div>
        )}
        {data.responding && (
          <div className="responding">Отвечает {data.responding}</div>
        )}
      </div>
      {data.stage ? (
        !data.solution && <h1>{data.stage === 1 ? "Ответ" : "Решение"}</h1>
      ) : (
        <div className={"time " + (low ? "low" : "")}>{clock(left)}</div>
      )}
      {data.video && (
        <BoardClip key={data.video.id} code={code} video={data.video} at={at} />
      )}
      <div
        className={data.solution ? "fit resultSlide" : "fit"}
        ref={box}
        key={data.text}
        hidden={!!data.video && !data.text && !data.image}
      >
        {data.solution ? (
          <div className="resultContent">
            <h1>Ответ</h1>
            <Rich value={data.text} image={data.image} />
            <h2>Решение</h2>
            <Rich value={data.solution.text} image={data.solution.image} />
          </div>
        ) : data.stage ? (
          <Rich value={data.text} image={data.image} />
        ) : (
          <div className="questionPrompt">
            <div className="rich">
              <MathText value={data.text} />
            </div>
            {data.image && <img src={data.image} alt="Иллюстрация к вопросу" />}
          </div>
        )}
      </div>
      {!data.stage && (
        <div className="bar">
          <span
            style={{
              width: (100 * left) / data.duration / 1000 + "%",
              background: low ? "#ff745c" : "",
            }}
          />
        </div>
      )}
    </div>
  );
}
export function Board({ code }: { code: string }) {
  const [p, set] = useState<Packet>(),
    [status, info] = useState("Соединение…");
  useEffect(
    () =>
      connect({
        code,
        status: info,
        receive: (packet) => set({ ...packet, at: Date.now() }),
      }).stop,
    [code],
  );
  const d = p?.frame;
  return (
    <main className="board">
      {!d ? (
        <div className="join">
          <Logo />
          <h1>{code}</h1>
          <p>{status}</p>
          <a href="#">Ввести другой код</a>
        </div>
      ) : d.mode === "final" || d.mode === "break" ? (
        <Final {...d} />
      ) : d.mode === "special" ? (
        <SpecialBoard data={d} />
      ) : d.mode === "card" ? (
        <Question code={code} data={d} at={p!.at} />
      ) : (
        <>
          <header>
            <Logo />
            <strong>
              {d.label && d.label + " · "}
              {d.title}
            </strong>
            <span>
              Выбирает　
              <Dot id={d.turn} />
              {d.teams[d.turn]}
            </span>
          </header>
          <Grid data={d} />
          <Scores data={d} />
        </>
      )}
      {d && status !== "В эфире" && <small className="offline">{status}</small>}
      <button
        className="fullscreen"
        title="На весь экран"
        onClick={() =>
          document.fullscreenElement
            ? document.exitFullscreen()
            : document.documentElement.requestFullscreen?.()
        }
      >
        <Maximize2 />
      </button>
    </main>
  );
}
let audio: AudioContext | undefined;
function chime(freq: number) {
  try {
    const ctx = (audio ??= new AudioContext());
    void ctx.resume();
    const osc = ctx.createOscillator(),
      gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.36);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.38);
  } catch {
    /* Sound is optional. */
  }
}
function ScoreEditor({
  teams,
  scores,
  focus,
  onSave,
  onCancel,
}: {
  teams: string[];
  scores: number[];
  focus: number;
  onSave: (scores: number[]) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState(() => scores.map(String));
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const input = dialog.querySelectorAll("input")[focus];
    input.focus();
    input.select();
    return () => dialog.close();
  }, [focus]);
  const next = values.map((value) => {
    const v = value.trim().replace(/^−/, "-");
    return /^[+-]?\d+$/.test(v) ? Number(v) : NaN;
  });
  const valid = next.every(Number.isSafeInteger);
  const changed = next.some((value, i) => value !== scores[i]);
  return (
    <dialog
      className="scoreEditor"
      ref={ref}
      aria-labelledby="scoreTitle"
      onCancel={onCancel}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && changed) onSave(next);
        }}
      >
        <h2 id="scoreTitle">Изменить счёт</h2>
        <p>Введите новый общий счёт одной или нескольких команд.</p>
        <div className="scoreRows">
          {teams.map((team, i) => (
            <label key={i}>
              <span>
                <Dot id={i} />
                {team}
              </span>
              <input
                aria-label={team}
                autoComplete="off"
                value={values[i]}
                aria-invalid={!Number.isSafeInteger(next[i])}
                onChange={(e) => {
                  const value = e.target.value;
                  setValues((old) =>
                    old.map((v, id) => (id === i ? value : v)),
                  );
                }}
              />
            </label>
          ))}
        </div>
        {!valid && (
          <p className="scoreError" role="alert">
            Укажите целое число баллов для каждой команды.
          </p>
        )}
        <div className="flex">
          <button type="button" onClick={onCancel}>
            Отмена
          </button>
          <button
            className="primary"
            type="submit"
            disabled={!valid || !changed}
          >
            Сохранить счёт
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function Host({
  game: g,
  save,
  back,
}: {
  game: Session;
  save: (g: Session) => void;
  back: () => void;
}) {
  const now = useNow(),
    r = g.round,
    p = g.pack,
    index = r.index ?? 0,
    count = roundCount(p),
    c = r.current === null ? null : cardAt(fieldAt(p, index), r.current);
  const [status, info] = useState("Соединение…");
  const ref = useRef(g),
    link = useRef<Link | null>(null);
  const left = remaining(r, now);
  const reply = replyRemaining(r, now);
  const frame = screen(g, now);
  const special = frame.mode === "special" ? frame : null;
  const exclusive = exclusiveSecret(r);
  const expired = !!c && !special && !exclusive && !left && !r.reveal;
  const automatic = frame.mode === "card" && frame.done && !r.reveal;
  const answerShown = automatic || r.reveal === 1;
  const solutionShown = automatic || r.reveal === 2;
  useEffect(() => {
    link.current = connect({
      code: g.code,
      host: () => ref.current,
      status: info,
    });
    return link.current.stop;
  }, [g.code]);
  useEffect(() => {
    ref.current = g;
    link.current?.push();
  }, [g]);
  useEffect(() => {
    if (expired && p.sound) chime(330);
  }, [expired, p.sound]);
  function doIt(e: Action) {
    const next = step(g, e);
    if (next === g) return;
    if (p.sound) {
      if (
        e.type === "wrong" ||
        (r.selected !== null && next.round.timedOut === r.selected)
      )
        chime(185);
      else if (e.type === "right") chime(880);
      else if (e.type === "open") chime(554);
    }
    save(next);
  }
  useEffect(() => {
    if (expired && !r.resolved) doIt({ type: "timeout" });
  }, [g, expired]);
  useEffect(() => {
    if (r.selected === null || r.final || r.pausedReply !== undefined) return;
    if (r.replyUntil === undefined) {
      // An older saved session can have a selected team without a deadline.
      save({
        ...g,
        round: { ...r, replyUntil: Date.now() + replyRemaining(r, now) },
      });
    } else if (reply === 0) doIt({ type: "timeout" });
  }, [g, reply]);
  const [editing, adjust] = useState<number | null>(null);
  return (
    <div className="wrap host">
      {editing !== null && (
        <ScoreEditor
          key={r.scores.join(",")}
          teams={g.teams}
          scores={r.scores}
          focus={editing}
          onCancel={() => adjust(null)}
          onSave={(scores) => {
            adjust(null);
            doIt({ type: "editScores", scores });
          }}
        />
      )}
      <header>
        <button className="plain" onClick={back}>
          <ArrowLeft />
          Библиотека
        </button>
        <div className="flex">
          <span
            className={"status " + (status === "Доска подключена" ? "ok" : "")}
          >
            {status}
          </span>
          <a
            className="code"
            title="Открыть доску в новой вкладке"
            target="_blank"
            rel="noopener"
            href={"#board/" + g.code}
          >
            <Monitor />
            {g.code}
          </a>
          <button
            className="plain"
            title="Сменить код"
            onClick={() => {
              if (confirm("Отключить доску и создать новый код?"))
                save({ ...g, code: makeCode() });
            }}
          >
            <RefreshCw />
          </button>
        </div>
      </header>
      <div className="between title">
        <h2>
          {!r.final && count > 1 && (
            <span className="roundLabel">
              Раунд {index + 1} из {count}
            </span>
          )}
          {c ? c.name + " · " + c.price : p.title}
        </h2>
        <div className="flex scoreActions">
          <button onClick={() => adjust(0)}>
            <Pencil />
            Изменить счёт
          </button>
          <button
            disabled={!g.undo.length}
            onClick={() => doIt({ type: "undo" })}
          >
            <Undo2 />
            Отменить
          </button>
          {!r.final && (
            <button
              onClick={() => {
                if (confirm("Завершить игру и показать итоги?"))
                  doIt({ type: "finish" });
              }}
            >
              <Flag />
              Завершить
            </button>
          )}
        </div>
      </div>
      {frame.mode === "final" ? (
        <Final {...frame} />
      ) : frame.mode === "break" ? (
        <div className="intermission">
          <Final {...frame} />
          <button
            className="primary"
            onClick={() => doIt({ type: "nextRound" })}
          >
            Начать раунд {frame.completed + 1}
            <ChevronRight />
          </button>
        </div>
      ) : frame.mode === "grid" ? (
        <>
          <p>
            Выбирает <b>{g.teams[r.turn]}</b>　·　Сыграно {r.used.length} из{" "}
            {frame.size}
          </p>
          <Grid data={frame} onOpen={(id) => doIt({ type: "open", id })} />
          <Scores data={frame} edit={adjust} />
        </>
      ) : !c ? null : special ? (
        <SpecialHost
          g={g}
          data={special}
          modifier={c.modifier}
          withQuestion={c.withQuestion}
          act={doIt}
        />
      ) : (
        <div className="columns">
          <section className="card">
            <div className="between">
              {exclusive ? (
                <b>Вопрос с секретом · {g.teams[r.recipient!]}</b>
              ) : (
                <b className={"time " + (left <= 10000 ? "low" : "")}>
                  {clock(left)}
                </b>
              )}
              {!exclusive && r.selected !== null && (
                <span className="flex">
                  <Pause size={18} />
                  Вопрос на паузе
                </span>
              )}
              {(!r.resolved || expired) && r.selected === null && (
                <div className="flex">
                  <button
                    disabled={!left}
                    onClick={() =>
                      doIt({ type: r.deadline ? "pause" : "resume" })
                    }
                  >
                    {r.deadline ? (
                      <>
                        <Pause />
                        Пауза
                      </>
                    ) : (
                      <>
                        <Play />
                        {r.questionPaused ? "Продолжить" : "Пуск"}
                      </>
                    )}
                  </button>
                  <button
                    title="Начать отсчёт заново"
                    onClick={() => doIt({ type: "restart" })}
                  >
                    <RotateCcw />
                  </button>
                </div>
              )}
            </div>
            <div className="prompt">
              <Rich value={c.q} image={c.qi} />
              {(c.audio || c.video) && r.playback && !automatic && (
                <HostClip
                  key={r.playback.id}
                  code={g.code}
                  state={r.playback}
                  file={c.audio ?? c.video!}
                  act={doIt}
                />
              )}
            </div>
            <hr />
            <div className="between">
              <b>Ответ</b>
              <button
                disabled={r.selected !== null || answerShown}
                onClick={() => doIt({ type: "answer" })}
              >
                {answerShown ? "На доске" : "Показать ответ"}
              </button>
            </div>
            <Rich value={c.a} image={c.ai} />
            {(c.s.trim() || c.si) && (
              <>
                <hr />
                <div className="between">
                  <b>Решение</b>
                  <button
                    disabled={r.selected !== null || solutionShown}
                    onClick={() => doIt({ type: "solution" })}
                  >
                    {solutionShown ? "На доске" : "Показать решение"}
                  </button>
                </div>
                <Rich value={c.s} image={c.si} />
              </>
            )}
          </section>
          <aside className="card">
            <h3>
              {expired
                ? "Время вышло"
                : r.resolved
                  ? "Вопрос разыгран"
                  : r.selected === null
                    ? "Кто отвечает?"
                    : "Отвечает " + g.teams[r.selected]}
            </h3>
            {r.selected !== null && (
              <div className="between replyClock">
                <div
                  className={"time " + (reply <= 5000 ? "low" : "")}
                  role="timer"
                  aria-label="Время на ответ"
                >
                  {clock(reply)}
                </div>
                <button
                  disabled={!reply}
                  onClick={() =>
                    doIt({
                      type: r.pausedReply === undefined ? "pause" : "resume",
                    })
                  }
                >
                  {r.pausedReply === undefined ? (
                    <>
                      <Pause />
                      Пауза
                    </>
                  ) : (
                    <>
                      <Play />
                      {r.playback?.waiting ? "Пуск" : "Продолжить"}
                    </>
                  )}
                </button>
              </div>
            )}
            {r.timedOut !== undefined && !r.reveal && (
              <p className="timeout" role="status">
                Время вышло у команды «{g.teams[r.timedOut]}»
                {p.penalty ? " · −" + c.price : ""}
              </p>
            )}
            {r.selected !== null && (
              <>
                <div className="flex votes">
                  <button
                    className="yes"
                    onClick={() => doIt({ type: "right" })}
                  >
                    <Check />
                    Верно +{c.price}
                  </button>
                  <button
                    className="no"
                    onClick={() => doIt({ type: "wrong" })}
                  >
                    <X />
                    Неверно {p.penalty ? "−" + c.price : ""}
                  </button>
                </div>
                {!exclusive && (
                  <button
                    className="plain"
                    onClick={() => doIt({ type: "cancel" })}
                  >
                    Снять выбор
                  </button>
                )}
              </>
            )}
            {g.teams.map((team, id) => (
              <div className="team" key={id}>
                <button
                  className={id === r.selected ? "chosen" : ""}
                  disabled={
                    r.selected !== null ||
                    expired ||
                    r.rejected.includes(id) ||
                    r.resolved
                  }
                  onClick={() => doIt({ type: "pick", id })}
                >
                  <Dot id={id} />
                  {team}
                  {r.rejected.includes(id) && <X />}
                </button>
                <button
                  className="plain"
                  title="Исправить счёт"
                  onClick={() => adjust(id)}
                >
                  {r.scores[id]}
                </button>
              </div>
            ))}
            {r.selected === null && (
              <button
                className="primary wide"
                onClick={() => doIt({ type: "close" })}
              >
                Закрыть вопрос
                <ChevronRight />
              </button>
            )}
            <p className="note">
              Нажмите на счёт, чтобы исправить его вручную.
            </p>
          </aside>
        </div>
      )}
    </div>
  );
}
