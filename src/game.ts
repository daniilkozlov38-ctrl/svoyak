import { validClip } from "./media.ts";
export type Modifier =
  | { kind: "gift" | "loss"; points: number }
  | { kind: "swap" }
  | { kind: "flip" }
  | { kind: "custom"; text: string; points: number };

export type Card = {
  video?: Blob;
  audio?: Blob;
  removed?: true;
  secret?: boolean;
  modifier?: Modifier;
  // Older packs may keep dormant question fields on modifier-only cards.
  withQuestion?: boolean;
  q: string;
  a: string;
  s: string;
  qi?: string;
  ai?: string;
  si?: string;
};
export type Topic = { name: string; cards: Card[] };
export type Pack = {
  title: string;
  duration: number;
  penalty: boolean;
  sound: boolean;
  auto: boolean;
  prices: number[];
  // Keep the first field in place so existing games, drafts and JSON still work.
  topics: Topic[];
  extraRounds?: Topic[][];
};
export const ANSWER_SECONDS = 15;
export const SECRET_SECONDS = 60;
export type Round = {
  index?: number;
  scores: number[];
  used: number[];
  turn: number;
  current: number | null;
  selected: number | null;
  replyUntil?: number;
  pausedReply?: number;
  questionPaused?: boolean;
  playback?: {
    id: string;
    playing: boolean;
    position: number;
    at: number;
    waiting: boolean;
  };
  timedOut?: number;
  recipient?: number;
  outcome?: string;
  afterModifier?: true;
  rejected: number[];
  left: number;
  deadline: number | null;
  reveal: 0 | 1 | 2;
  resolved: boolean;
  final: boolean;
};
export type Session = {
  revision?: number;
  code: string;
  pack: Pack;
  teams: string[];
  round: Round;
  undo: (Round & { replyLeft?: number })[];
};
export type Action =
  | { type: "open" | "pick" | "pass"; id: number }
  | { type: "apply"; id?: number }
  | {
      type: "video";
      id: string;
      command: "play" | "pause" | "ended";
      position: number;
    }
  | { type: "decline" }
  | { type: "edit"; id: number; score: number }
  | { type: "editScores"; scores: number[] }
  | { type: "showQuestion" }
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
        | "nextRound"
        | "finish"
        | "undo"
        | "cancel";
    };
export const makeCode = () =>
  String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
export const roundCount = (p: Pack) => 1 + (p.extraRounds?.length ?? 0);
export const allRounds = (p: Pack) => [p.topics, ...(p.extraRounds ?? [])];
export const topicsAt = (p: Pack, index = 0) =>
  index === 0 ? p.topics : p.extraRounds![index - 1];
export function activeCards(topics: Topic[]) {
  return topics.flatMap((t) => t.cards).filter((card) => !card.removed);
}

export function fieldAt(p: Pack, index = 0) {
  const topics = topicsAt(p, index);
  const omitted: number[] = [];
  // IDs keep their original row and price, even when a middle cell is removed.
  topics.forEach((topic, row) =>
    topic.cards.forEach((card, col) => {
      if (card.removed) omitted.push(row * p.prices.length + col);
    }),
  );
  return {
    topics,
    omitted,
    size: topics.length * p.prices.length - omitted.length,
    prices: p.prices.map((price) => price * (index + 1)),
  };
}

function newRound(index: number, scores: number[], turn: number): Round {
  return {
    index,
    scores,
    turn,
    current: null,
    used: [],
    selected: null,
    rejected: [],
    deadline: null,
    left: 0,
    reveal: 0,
    resolved: false,
    final: false,
  };
}
export function start(pack: Pack, teams: string[]): Session {
  return {
    pack,
    teams,
    code: makeCode(),
    undo: [],
    round: newRound(
      0,
      teams.map(() => 0),
      0,
    ),
  };
}
export const remaining = (r: Round, now: number) =>
  Math.max(0, r.deadline === null ? r.left : r.deadline - now);
// The recipient stays on the round after a miss, but no longer has priority.
export const exclusiveSecret = (r: Round) =>
  r.recipient !== undefined && !r.rejected.includes(r.recipient);
const replySeconds = (r: Round) =>
  exclusiveSecret(r) ? SECRET_SECONDS : ANSWER_SECONDS;
export const replyRemaining = (r: Round, now: number) =>
  r.replyUntil === undefined
    ? (r.pausedReply ?? replySeconds(r) * 1000)
    : Math.max(0, Math.min(replySeconds(r) * 1000, r.replyUntil - now));
export const clock = (ms: number) =>
  [Math.floor(Math.ceil(ms / 1000) / 60), Math.ceil(ms / 1000) % 60]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
export function cardAt(p: Pick<Pack, "topics" | "prices">, id: number) {
  const topic = p.topics[Math.floor(id / p.prices.length)];
  const i = id % p.prices.length;
  return { ...topic.cards[i], name: topic.name, price: p.prices[i] };
}
export function validModifier(m: Modifier, secret = false) {
  if (!m || typeof m !== "object") return false;
  if (m.kind === "swap") return secret;
  if (m.kind === "flip") return true;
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
    case "flip":
      return "Поменяйте знак своего счёта. Плюс станет минусом, минус станет плюсом, а ноль останется нулём.";
    case "swap":
      return "Обменяйтесь очками с командой, которая передала вам вопрос.";
    case "custom":
      return m.text;
  }
}
export function delta(m: Modifier) {
  return "points" in m ? (m.kind === "loss" ? -m.points : m.points) : 0;
}
export function signed(points: number) {
  return points === 0 ? "0" : (points > 0 ? "+" : "−") + Math.abs(points);
}

function positionAt(play: NonNullable<Round["playback"]>, now: number) {
  return play.position + (play.playing ? Math.max(0, now - play.at) / 1000 : 0);
}

// All questions use the same clocks, including those opened after a modifier.
function beginQuestion(r: Round, card: Card, pack: Pack, now: number) {
  r.resolved = false;
  delete r.outcome;
  if (card.video || card.audio) {
    r.playback = {
      id: Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-"),
      playing: false,
      position: 0,
      at: now,
      waiting: !!card.secret || pack.auto,
    };
  }
  if (r.recipient !== undefined) {
    r.selected = r.recipient;
    if (r.playback) r.pausedReply = SECRET_SECONDS * 1000;
    else r.replyUntil = now + SECRET_SECONDS * 1000;
  } else {
    r.left = pack.duration * 1000;
    r.deadline = pack.auto && !r.playback ? now + r.left : null;
  }
}

function questionExpired(r: Round, now: number) {
  return (
    r.current !== null &&
    r.selected === null &&
    !r.resolved &&
    r.deadline !== null &&
    now >= r.deadline
  );
}

export function step(game: Session, event: Action, now = Date.now()): Session {
  const { pack, round: prev, teams, undo } = game;
  // Check the deadline here too, in case a late click beats the browser timer.
  const overdue =
    prev.selected !== null &&
    prev.replyUntil !== undefined &&
    now >= prev.replyUntil;
  if (overdue) event = { type: "timeout" };
  else if (event.type === "timeout") {
    if (!questionExpired(prev, now)) return game;
    // Expiry isn't a separate host decision. Undo should still reverse the last ruling.
    const round = { ...prev, resolved: true, left: 0, deadline: null };
    // A restart from the host should bring the clip back at the beginning.
    if (round.playback)
      round.playback = {
        ...round.playback,
        playing: false,
        position: 0,
        waiting: false,
        at: now,
      };
    return { ...game, round };
  }
  if (event.type === "undo") {
    if (!undo.length) return game;
    const { replyLeft, ...old } = undo.at(-1)!;
    return {
      ...game,
      round: {
        ...old,
        playback: old.playback && { ...old.playback, at: now },
        replyUntil:
          old.selected === null || old.pausedReply !== undefined
            ? undefined
            : now + (replyLeft ?? replySeconds(old) * 1000),
        deadline: old.deadline === null ? null : now + old.left,
      },
      undo: undo.slice(0, -1),
    };
  }
  const before = { ...prev, left: remaining(prev, now) };
  if (prev.playback)
    before.playback = {
      ...prev.playback,
      position: positionAt(prev.playback, now),
      at: now,
    };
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
  if (event.type === "edit" || event.type === "editScores") {
    if (event.type === "edit") {
      if (
        !Number.isInteger(event.id) ||
        event.id < 0 ||
        event.id >= teams.length
      )
        return game;
      r.scores[event.id] = event.score;
    } else {
      if (!Array.isArray(event.scores) || event.scores.length !== teams.length)
        return game;
      r.scores = [...event.scores];
    }
    if (!r.scores.every(Number.isSafeInteger)) return game;
    const changed = r.scores.flatMap((score, i) =>
      score === prev.scores[i] ? [] : [teams[i] + " · " + signed(score)],
    );
    if (!changed.length) return game;
    if (r.current !== null && r.outcome)
      r.outcome = "Счёт исправлен. " + changed.join("   /   ");
    return save();
  }
  if (r.final) return game;
  if (event.type === "finish") {
    delete r.playback;
    r.final = true;
    r.selected = null;
    delete r.replyUntil;
    delete r.pausedReply;
    r.current = null;
    r.deadline = null;
    return save();
  }
  const index = r.index ?? 0;
  const field = fieldAt(pack, index);
  const { size } = field;
  const last = index + 1 === roundCount(pack);
  if (r.current === null) {
    if (event.type === "nextRound") {
      if (last || r.used.length !== size) return game;
      return { ...save(), round: newRound(index + 1, r.scores, r.turn) };
    }
    if (
      event.type !== "open" ||
      r.used.includes(event.id) ||
      !Number.isInteger(event.id) ||
      event.id < 0 ||
      event.id >= field.prices.length * field.topics.length ||
      field.omitted.includes(event.id)
    )
      return game;
    delete r.timedOut;
    delete r.recipient;
    delete r.outcome;
    delete r.questionPaused;
    const card = cardAt(field, event.id);
    delete r.afterModifier;
    delete r.playback;
    Object.assign(r, {
      current: event.id,
      left: 0,
      deadline: null,
      reveal: 0,
      rejected: [],
      selected: null,
      resolved: false,
    });
    if (!card.secret && !card.modifier) beginQuestion(r, card, pack, now);
    return save();
  }
  const card = cardAt(field, r.current);
  const { price, secret } = card;
  const modifier = r.afterModifier ? undefined : card.modifier;
  const isTeam = (id: number) =>
    Number.isInteger(id) && id >= 0 && id < teams.length;
  if (secret && r.recipient === undefined) {
    if (event.type !== "pass" || !isTeam(event.id) || event.id === r.turn)
      return game;
    r.recipient = event.id;
    if (!modifier) beginQuestion(r, card, pack, now);
    return save();
  }
  const play = r.playback;
  if (event.type === "video") {
    if (
      !play ||
      play.id !== event.id ||
      r.reveal ||
      !Number.isFinite(event.position) ||
      event.position < 0
    )
      return game;
    play.playing = event.command === "play";
    play.position = event.position;
    if (event.command === "ended" && play.waiting && !r.resolved) {
      play.waiting = false;
      if (r.selected !== null && r.pausedReply !== undefined) {
        r.replyUntil = now + r.pausedReply;
        delete r.pausedReply;
      } else if (r.selected === null) r.deadline = now + r.left;
    }
    // Playback controls should not displace scoring actions in the undo stack.
    return { ...game, round: r };
  }
  if (play) {
    if (
      ["pick", "resume", "restart", "right", "wrong", "timeout"].includes(
        event.type,
      )
    )
      play.waiting = false;
    if (["pick", "right", "wrong", "timeout"].includes(event.type))
      play.playing = false;
  }
  if (modifier && !r.resolved) {
    const actor = r.recipient ?? r.turn;
    if (event.type === "decline" && modifier.kind === "gift") {
      r.outcome = "Бонус не выдан";
    } else if (event.type === "apply") {
      const points = delta(modifier);
      if (modifier.kind === "flip") {
        const score = r.scores[actor];
        r.scores[actor] = score === 0 ? 0 : -score;
        r.outcome =
          teams[actor] +
          " · " +
          signed(score) +
          " → " +
          signed(r.scores[actor]);
      } else if (modifier.kind === "swap") {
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
    if (modifier.kind === "gift") {
      const change = event.type === "decline" ? -1000 : 1000;
      r.scores[actor] += change;
      r.outcome += "   /   " + teams[actor] + " · " + signed(change);
    }
    r.resolved = true;
    return save();
  }
  if (modifier && card.withQuestion) {
    if (event.type !== "showQuestion") return game;
    r.afterModifier = true;
    beginQuestion(r, card, pack, now);
    return save();
  }
  if (modifier && event.type !== "close") return game;
  if (
    r.selected !== null &&
    (event.type === "pause" || event.type === "resume")
  ) {
    if (event.type === "pause" && r.replyUntil !== undefined) {
      r.pausedReply = replyRemaining(r, now);
      delete r.replyUntil;
    } else if (event.type === "resume" && r.pausedReply !== undefined) {
      r.replyUntil = now + r.pausedReply;
      delete r.pausedReply;
    } else return game;
    return save();
  }
  const exclusive = exclusiveSecret(r);
  if (
    exclusive &&
    !r.resolved &&
    event.type !== "right" &&
    event.type !== "wrong" &&
    event.type !== "timeout"
  )
    return game;
  const clearPick = () => {
    r.selected = null;
    delete r.replyUntil;
    delete r.pausedReply;
  };
  if (event.type === "close") {
    delete r.playback;
    r.used.push(r.current);
    r.current = null;
    r.deadline = null;
    clearPick();
    r.final = last && r.used.length === size;
    return save();
  }
  if (event.type === "answer" || event.type === "solution") {
    r.deadline = null;
    r.resolved = true;
    clearPick();
    delete r.playback;
    r.reveal = event.type === "answer" ? 1 : 2;
    return save();
  }
  // Keep the host's restart option after the main clock runs out.
  if (
    event.type === "restart" &&
    r.resolved &&
    !exclusive &&
    !r.reveal &&
    !r.left
  )
    r.resolved = false;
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
      if (r.rejected.length === teams.length) r.resolved = true;
      else {
        // Only start the shared clock once other teams can see it's their turn.
        if (exclusive) r.left = pack.duration * 1000;
        const resumeAt = overdue && !exclusive ? prev.replyUntil! : now;
        r.deadline = resumeAt + r.left;
        delete r.questionPaused;
      }
    } else if (event.type !== "cancel") return game;
    clearPick();
    if (r.resolved) delete r.playback;
    return save();
  }
  if (event.type === "restart") {
    delete r.questionPaused;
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
  } else if (event.type === "pause" && r.deadline !== null) {
    r.deadline = null;
    r.questionPaused = true;
  } else if (event.type === "resume" && r.deadline === null) {
    r.deadline = now + r.left;
    delete r.questionPaused;
  } else return game;
  return save();
}

// Construct an allowlist for the projector. Never send the pack or the history.
export function screen({ pack: p, teams, round: r }: Session, now: number) {
  const base = { title: p.title, teams, scores: r.scores, turn: r.turn };
  if (r.final) return { ...base, mode: "final" as const };
  const index = r.index ?? 0;
  const field = fieldAt(p, index);
  const label =
    roundCount(p) > 1 ? "Раунд " + (index + 1) + " из " + roundCount(p) : "";
  if (r.current === null && r.used.length === field.size)
    return { ...base, mode: "break" as const, completed: index + 1 };
  if (r.current === null)
    return {
      ...base,
      mode: "grid" as const,
      label,
      prices: field.prices,
      topics: field.topics.map((t) => t.name),
      used: r.used,
      omitted: field.omitted,
      size: field.size,
    };
  const c = cardAt(field, r.current);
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
  if (c.modifier && !r.afterModifier)
    return {
      mode: "special" as const,
      passing: false,
      title:
        c.modifier.kind === "gift" && r.resolved
          ? "Результат выбора"
          : c.modifier.kind === "flip"
            ? "Плюс на минус"
            : "Модификатор",
      actor:
        r.recipient === undefined
          ? teams[r.turn]
          : teams[r.turn] + " → " + teams[r.recipient],
      text:
        c.modifier.kind === "gift" && r.resolved
          ? "Если ты подарил баллы, то получай себе бонус в 1000 баллов. Если ты зажал баллы другой команде, получай штраф в 1000 баллов."
          : rule(c.modifier),
      outcome: r.outcome,
    };
  // A reconnect or a heartbeat can race the host's timeout effect.
  const done = r.resolved || questionExpired(r, now);
  const automatic = done && r.reveal === 0;
  const stage = automatic ? 1 : r.reveal;
  const clip = c.audio ?? c.video;
  return {
    mode: "card" as const,
    label,
    topic: c.name,
    price: c.price,
    stage,
    responding: r.selected === null ? null : teams[r.selected],
    duration: r.selected === null ? p.duration : replySeconds(r),
    done,
    text: [c.q, c.a, c.s][stage],
    image: [c.qi, c.ai, c.si][stage] || "",
    solution:
      automatic && (c.s.trim() || c.si)
        ? { text: c.s, image: c.si || "" }
        : undefined,
    // Keep the existing wire field for playback. MIME distinguishes audio and video.
    video:
      stage === 0 && clip && r.playback
        ? {
            id: r.playback.id,
            size: clip.size,
            type: clip.type,
            position: positionAt(r.playback, now),
            playing: r.playback.playing,
          }
        : undefined,
    left: r.selected === null ? remaining(r, now) : replyRemaining(r, now),
    paused:
      !done &&
      (r.selected === null ? !!r.questionPaused : r.pausedReply !== undefined),
    running:
      !done &&
      (r.selected === null ? r.deadline !== null : r.pausedReply === undefined),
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
  function validCard(c: Card) {
    if (!c) return false;
    if (c.removed === true) {
      return (
        c.video === undefined &&
        c.audio === undefined &&
        c.q === "" &&
        c.a === "" &&
        c.s === "" &&
        !c.qi &&
        !c.ai &&
        !c.si &&
        c.secret === undefined &&
        c.modifier === undefined &&
        c.withQuestion === undefined
      );
    }
    return (
      c.removed === undefined &&
      (c.video === undefined || validClip("video", c.video)) &&
      (c.audio === undefined ||
        (c.video === undefined && validClip("audio", c.audio))) &&
      (c.secret === undefined || typeof c.secret === "boolean") &&
      (c.withQuestion === undefined ||
        (typeof c.withQuestion === "boolean" && !!c.modifier)) &&
      (c.modifier === undefined || validModifier(c.modifier, c.secret)) &&
      ((!!c.modifier && !c.withQuestion) ||
        ((text(c.q) || !!c.qi || !!c.video || !!c.audio) &&
          (text(c.a) || !!c.ai))) &&
      [c.q, c.a, c.s].every((v) => typeof v === "string") &&
      [c.qi, c.ai, c.si].every(img)
    );
  }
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
    (p.extraRounds === undefined || Array.isArray(p.extraRounds)) &&
    allRounds(p).every(
      (topics) =>
        Array.isArray(topics) &&
        topics.length >= 1 &&
        topics.length <= 10 &&
        topics.every(
          (t) =>
            t &&
            text(t.name) &&
            Array.isArray(t.cards) &&
            t.cards.length === p.prices.length &&
            t.cards.every(validCard),
        ) &&
        activeCards(topics).length > 0,
    )
  );
}
