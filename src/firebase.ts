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

// Only the current public projection is stored in the relay.
export async function cloud({ host, code, receive, status }: Options) {
  const app =
    getApps()[0] ||
    initializeApp(JSON.parse(import.meta.env.VITE_FIREBASE_CONFIG));
  const auth = getAuth(app);
  await auth.authStateReady();
  const uid = auth.currentUser?.uid || (await signInAnonymously(auth)).user.uid;
  const db = getDatabase(app);
  const room = ref(db, "rooms/" + code);
  const presence = ref(db, "presence/" + code);
  const me = ref(db, "presence/" + code + "/" + uid);
  let offset = 0,
    online = false,
    viewers = false,
    foreign = false;
  const err = () => {
    foreign = true;
    status(host ? "Код занят. Смените код" : "Проверьте код комнаты");
  };
  const offs = [
    onValue(ref(db, ".info/serverTimeOffset"), (s) => (offset = s.val() || 0)),
  ];
  function push() {
    if (!host || !online || foreign) return;
    const p = packet(host);
    void set(room, {
      uid,
      at: serverTimestamp(),
      data: JSON.stringify(p.frame),
    }).catch(err);
  }
  if (host)
    offs.push(
      onValue(presence, (s) => {
        viewers = s.exists();
        if (online && !foreign)
          status(viewers ? "Доска подключена" : "Ждём доску");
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
          if (frame.running)
            frame.left = Math.max(
              0,
              frame.left - Math.max(0, Date.now() + offset - v.at),
            );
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
        status(viewers ? "Доска подключена" : "Ждём доску");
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
      clearInterval(timer);
      offs.forEach((off) => off());
      if (!host) void remove(me).catch(() => {});
    },
  };
}
