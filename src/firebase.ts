import { initializeApp, getApps } from "firebase/app";
import { getAuth, signInAnonymously } from "firebase/auth";
import {
  getDatabase,
  ref,
  onValue,
  set,
  onDisconnect,
  serverTimestamp,
  remove,
} from "firebase/database";
import { packet, type Options } from "./link";

// Share the first sign-in if a route changes while Firebase is loading.
let pendingLogin: ReturnType<typeof signInAnonymously> | undefined;
async function viewerId(auth: ReturnType<typeof getAuth>) {
  await auth.authStateReady();
  if (auth.currentUser) return auth.currentUser.uid;
  pendingLogin ??= signInAnonymously(auth).finally(() => {
    pendingLogin = undefined;
  });
  return (await pendingLogin).user.uid;
}

// Only the current public projection is stored in the relay.
export async function cloud({ host, code, receive, status }: Options) {
  const app =
    getApps()[0] ||
    initializeApp(JSON.parse(import.meta.env.VITE_FIREBASE_CONFIG));
  const uid = await viewerId(getAuth(app));
  const db = getDatabase(app);
  const room = ref(db, "rooms/" + code);
  const presence = ref(db, "presence/" + code);
  const me = ref(db, "presence/" + code + "/" + uid);
  let offset = 0,
    online = false,
    viewers = false,
    stopped = false,
    revision = 0,
    retry: number | undefined;
  const hostStatus = () => status(viewers ? "Доска подключена" : "Ждём доску");
  const err = () => {
    if (!stopped) status("Проверьте код комнаты");
  };
  const offs = [
    onValue(ref(db, ".info/serverTimeOffset"), (s) => (offset = s.val() || 0)),
  ];
  function push(attempt = 0) {
    if (!host || !online || stopped) return;
    clearTimeout(retry);
    const version = ++revision;
    const p = packet(host);
    void set(room, {
      uid,
      at: serverTimestamp(),
      data: JSON.stringify(p.frame),
    }).then(
      () => {
        if (!stopped && online && version === revision) hostStatus();
      },
      () => {
        if (stopped || !online || version !== revision) return;
        if (attempt >= 2) {
          status("Запись отклонена. Смените код");
          return;
        }
        // Recreate the current frame at retry time so the clock stays accurate.
        status("Повторяем подключение…");
        retry = window.setTimeout(
          () => push(attempt + 1),
          1000 * (attempt + 1),
        );
      },
    );
  }
  if (host)
    offs.push(
      onValue(presence, (s) => {
        viewers = s.exists();
        if (online && !stopped) hostStatus();
      }),
    );
  else
    offs.push(
      onValue(
        room,
        (s) => {
          const v = s.val();
          if (!v) {
            status("Комната не найдена");
            return;
          }
          const frame = JSON.parse(v.data);
          const elapsed = Math.max(0, Date.now() + offset - v.at);
          if (frame.running) frame.left = Math.max(0, frame.left - elapsed);
          if (frame.video?.playing) frame.video.position += elapsed / 1000;
          receive?.({ frame, at: Date.now() });
          status("В эфире");
        },
        err,
      ),
    );
  offs.push(
    onValue(ref(db, ".info/connected"), (s) => {
      online = !!s.val();
      if (!online) {
        status("Соединение…");
        return;
      }
      if (host) {
        push();
      } else
        void onDisconnect(me)
          .remove()
          .then(() => set(me, true))
          .catch(err);
    }),
  );
  const timer = window.setInterval(push, 60000);
  return {
    push,
    stop() {
      stopped = true;
      clearTimeout(retry);
      clearInterval(timer);
      offs.forEach((off) => off());
      if (!host) void remove(me).catch(() => {});
    },
  };
}
