export type Modifier =
  | { kind: "gift" | "loss"; points: number }
  | { kind: "swap" }
  | { kind: "custom"; text: string; points: number };

export type Card = {
  secret?: boolean;
  modifier?: Modifier;
  q: string;
  a: string;
  s: string;
  qi?: string;
  ai?: string;
  si?: string;
};
export type Pack = {
  title: string;
  duration: number;
  penalty: boolean;
  sound: boolean;
  auto: boolean;
  prices: number[];
  topics: { name: string; cards: Card[] }[];
};
export const ANSWER_SECONDS = 15;
export type Round = {
  scores: number[];
  used: number[];
  turn: number;
  current: number | null;
  selected: number | null;
  replyUntil?: number;
  timedOut?: number;
  recipient?: number;
  outcome?: string;
  rejected: number[];
  left: number;
  deadline: number | null;
  reveal: 0 | 1 | 2;
  resolved: boolean;
  final: boolean;
};
export type Session = {
  code: string;
  pack: Pack;
  teams: string[];
  round: Round;
  undo: (Round & { replyLeft?: number })[];
};
export type Action =
  | { type: "open" | "pick" | "pass"; id: number }
  | { type: "apply"; id?: number }
  | { type: "decline" }
  | { type: "edit"; id: number; score: number }
  | {
      type:
        | "right"
        | "wrong"
        | "timeout"
        | "pause"
        | "resume"
        | "restart"
        | "answer"
        | "solution"
        | "close"
        | "finish"
        | "undo"
        | "cancel";
    };
export const makeCode = () =>
  String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
export function start(pack: Pack, teams: string[]): Session {
  return {
    pack,
    teams,
    code: makeCode(),
    undo: [],
    round: {
      scores: teams.map(() => 0),
      turn: 0,
      current: null,
      used: [],
      selected: null,
      rejected: [],
      deadline: null,
      left: 0,
      reveal: 0,
      resolved: false,
      final: false,
    },
  };
}
export const remaining = (r: Round, now: number) =>
  Math.max(0, r.deadline === null ? r.left : r.deadline - now);
export const replyRemaining = (r: Round, now: number) =>
  r.replyUntil === undefined
    ? ANSWER_SECONDS * 1000
    : Math.max(0, Math.min(ANSWER_SECONDS * 1000, r.replyUntil - now));
export const clock = (ms: number) =>
  [Math.floor(Math.ceil(ms / 1000) / 60), Math.ceil(ms / 1000) % 60]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
export function cardAt(p: Pack, id: number) {
  const topic = p.topics[Math.floor(id / p.prices.length)];
  const i = id % p.prices.length;
  return { ...topic.cards[i], name: topic.name, price: p.prices[i] };
}
export function validModifier(m: Modifier, secret = false) {
  if (!m || typeof m !== "object") return false;
  if (m.kind === "swap") return secret;
  if (!Number.isSafeInteger(m.points) || Math.abs(m.points) > 100000)
    return false;
  if (m.kind === "custom")
    return (
      typeof m.text === "string" && !!m.text.trim() && m.text.length <= 350
    );
  return (m.kind === "gift" || m.kind === "loss") && m.points > 0;
}
function formatPoints(n: number) {
  const form = new Intl.PluralRules("ru").select(n);
  return n + (form === "one" ? " балл" : form === "few" ? " балла" : " баллов");
}
export function rule(m: Modifier) {
  switch (m.kind) {
    case "gift":
      return (
        "Решите, получит ли команда справа от вас " +
        formatPoints(m.points) +
        " в подарок."
      );
    case "loss":
      return (
        "Команда, которая сидит дальше всех от ведущего, теряет " +
        formatPoints(m.points) +
        "."
      );
    case "swap":
      return "Обменяйтесь очками с командой, которая передала вам вопрос.";
    case "custom":
      return m.text;
  }
}
export function delta(m: Modifier) {
  return m.kind === "swap" ? 0 : m.kind === "loss" ? -m.points : m.points;
}
export function signed(points: number) {
  return (points > 0 ? "+" : "−") + Math.abs(points);
}

export function step(game: Session, event: Action, now = Date.now()): Session {
  const { pack, round: prev, teams, undo } = game;
  // Check the deadline here too, in case a late click beats the browser timer.
  const overdue =
    prev.selected !== null &&
    prev.replyUntil !== undefined &&
    now >= prev.replyUntil;
  if (overdue) event = { type: "timeout" };
  else if (event.type === "timeout") return game;
  if (event.type === "undo") {
    if (!undo.length) return game;
    const { replyLeft, ...old } = undo.at(-1)!;
    return {
      ...game,
      round: {
        ...old,
        replyUntil:
          old.selected === null
            ? undefined
            : now + (replyLeft ?? ANSWER_SECONDS * 1000),
        deadline: old.deadline === null ? null : now + old.left,
      },
      undo: undo.slice(0, -1),
    };
  }
  const before = { ...prev, left: remaining(prev, now) };
  const r = structuredClone(before);
  const save = () => ({
    ...game,
    round: r,
    undo: undo.slice(-59).concat({
      ...before,
      // Undoing a timeout gives the team a fresh attempt.
      replyLeft:
        prev.selected === null || overdue
          ? undefined
          : replyRemaining(prev, now),
    }),
  });
  if (
    event.type === "edit" &&
    teams[event.id] &&
    Number.isSafeInteger(event.score)
  ) {
    r.scores[event.id] = event.score;
    return save();
  }
  if (r.final) return game;
  if (event.type === "finish") {
    r.final = true;
    r.selected = null;
    delete r.replyUntil;
    r.current = null;
    r.deadline = null;
    return save();
  }
  if (r.current === null) {
    if (
      event.type !== "open" ||
      r.used.includes(event.id) ||
      !Number.isInteger(event.id) ||
      event.id < 0 ||
      event.id >= pack.topics.length * pack.prices.length
    )
      return game;
    delete r.timedOut;
    delete r.recipient;
    delete r.outcome;
    const card = cardAt(pack, event.id);
    const special = card.secret || card.modifier;
    Object.assign(r, {
      current: event.id,
      left: special ? 0 : pack.duration * 1000,
      deadline: !special && pack.auto ? now + pack.duration * 1000 : null,
      reveal: 0,
      rejected: [],
      selected: null,
      resolved: false,
    });
    return save();
  }
  const { price, secret, modifier } = cardAt(pack, r.current);
  const isTeam = (id: number) =>
    Number.isInteger(id) && id >= 0 && id < teams.length;
  if (secret && r.recipient === undefined) {
    if (event.type !== "pass" || !isTeam(event.id) || event.id === r.turn)
      return game;
    r.recipient = event.id;
    if (!modifier) {
      r.selected = event.id;
      r.replyUntil = now + ANSWER_SECONDS * 1000;
    }
    return save();
  }
  if (modifier && !r.resolved) {
    const actor = r.recipient ?? r.turn;
    if (event.type === "decline" && modifier.kind === "gift") {
      r.outcome = "Бонус не выдан";
    } else if (event.type === "apply") {
      const points = delta(modifier);
      if (modifier.kind === "swap") {
        if (actor === r.turn) return game;
        [r.scores[actor], r.scores[r.turn]] = [
          r.scores[r.turn],
          r.scores[actor],
        ];
        r.outcome =
          teams[r.turn] +
          " · " +
          r.scores[r.turn] +
          "   /   " +
          teams[actor] +
          " · " +
          r.scores[actor];
      } else if (points) {
        const id = event.id;
        if (
          id === undefined ||
          !isTeam(id) ||
          (modifier.kind === "gift" && id === actor)
        )
          return game;
        r.scores[id] += points;
        r.outcome = teams[id] + " · " + signed(points);
      } else r.outcome = "Выполнено";
    } else return game;
    r.resolved = true;
    return save();
  }
  if (modifier && event.type !== "close") return game;
  if (
    secret &&
    !r.resolved &&
    event.type !== "right" &&
    event.type !== "wrong" &&
    event.type !== "timeout"
  )
    return game;
  const clearPick = () => {
    r.selected = null;
    delete r.replyUntil;
  };
  if (event.type === "close") {
    r.used.push(r.current);
    r.current = null;
    r.deadline = null;
    clearPick();
    r.final = r.used.length === pack.prices.length * pack.topics.length;
    return save();
  }
  if (event.type === "answer" || event.type === "solution") {
    r.deadline = null;
    r.resolved = true;
    clearPick();
    r.reveal = event.type === "answer" ? 1 : 2;
    return save();
  }
  if (r.resolved) return game;
  if (r.selected !== null) {
    const id = r.selected;
    if (event.type === "right") {
      r.scores[id] += price;
      r.turn = id;
      r.resolved = true;
    } else if (event.type === "wrong" || event.type === "timeout") {
      if (overdue) r.timedOut = id;
      if (pack.penalty) r.scores[id] -= price;
      r.rejected.push(id);
      if (secret || r.rejected.length === teams.length) r.resolved = true;
      // A suspended tab may wake after the answer timer has already expired.
      else r.deadline = (overdue ? prev.replyUntil! : now) + r.left;
    } else if (event.type !== "cancel") return game;
    clearPick();
    return save();
  }
  if (event.type === "restart") {
    r.left = pack.duration * 1000;
    r.deadline = now + r.left;
    return save();
  }
  if (!r.left) return game;
  if (
    event.type === "pick" &&
    teams[event.id] &&
    !r.rejected.includes(event.id)
  ) {
    delete r.timedOut;
    r.selected = event.id;
    r.replyUntil = now + ANSWER_SECONDS * 1000;
    r.deadline = null;
  } else if (event.type === "pause" && r.deadline !== null) r.deadline = null;
  else if (event.type === "resume" && r.deadline === null)
    r.deadline = now + r.left;
  else return game;
  return save();
}

// Construct an allowlist for the projector. Never send the pack or the history.
export function screen({ pack: p, teams, round: r }: Session, now: number) {
  const base = { title: p.title, teams, scores: r.scores, turn: r.turn };
  if (r.final) return { ...base, mode: "final" as const };
  if (r.current === null)
    return {
      ...base,
      mode: "grid" as const,
      prices: p.prices,
      topics: p.topics.map((t) => t.name),
      used: r.used,
    };
  const c = cardAt(p, r.current);
  // Until the team is chosen, even the type of the hidden content stays local.
  if (c.secret && r.recipient === undefined)
    return {
      mode: "special" as const,
      passing: true,
      title: "Вопрос с секретом",
      actor: teams[r.turn],
      text: "Передайте вопрос другой команде. Отказаться от него нельзя.",
      outcome: undefined,
    };
  if (c.modifier)
    return {
      mode: "special" as const,
      passing: false,
      title: "Модификатор",
      actor:
        r.recipient === undefined
          ? teams[r.turn]
          : teams[r.turn] + " → " + teams[r.recipient],
      text: rule(c.modifier),
      outcome: r.outcome,
    };
  return {
    mode: "card" as const,
    topic: c.name,
    price: c.price,
    stage: r.reveal,
    responding: r.selected === null ? null : teams[r.selected],
    duration: r.selected === null ? p.duration : ANSWER_SECONDS,
    done: r.resolved,
    text: [c.q, c.a, c.s][r.reveal],
    image: [c.qi, c.ai, c.si][r.reveal] || "",
    left: r.selected === null ? remaining(r, now) : replyRemaining(r, now),
    running: r.selected !== null || r.deadline !== null,
  };
}
export type Screen = ReturnType<typeof screen>;
export function valid(p: Pack) {
  const text = (x: unknown) => typeof x === "string" && x.trim().length > 0;
  const img = (x: unknown) =>
    x === undefined ||
    x === "" ||
    (typeof x === "string" &&
      x.length < 2100000 &&
      /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(x));
  return (
    !!p &&
    text(p.title) &&
    Number.isInteger(p.duration) &&
    p.duration > 0 &&
    p.duration <= 3600 &&
    [p.auto, p.penalty, p.sound].every((v) => typeof v === "boolean") &&
    Array.isArray(p.prices) &&
    p.prices.length >= 1 &&
    p.prices.length <= 8 &&
    p.prices.every((x) => Number.isSafeInteger(x) && x > 0 && x <= 100000) &&
    Array.isArray(p.topics) &&
    p.topics.length >= 1 &&
    p.topics.length <= 10 &&
    p.topics.every(
      (t) =>
        t &&
        text(t.name) &&
        Array.isArray(t.cards) &&
        t.cards.length === p.prices.length &&
        t.cards.every(
          (c: Card) =>
            c &&
            (c.secret === undefined || typeof c.secret === "boolean") &&
            (c.modifier === undefined
              ? (text(c.q) || !!c.qi) && (text(c.a) || !!c.ai)
              : validModifier(c.modifier, c.secret)) &&
            [c.q, c.a, c.s].every((v) => typeof v === "string") &&
            [c.qi, c.ai, c.si].every(img),
        ),
    )
  );
}
