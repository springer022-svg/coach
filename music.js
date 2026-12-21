/* Ride Music: Spotify playlists whose beat fits the cadence of the ride.
   window.MUSIC: connect / back (sign-in without a secret, PKCE), segments (cadence per block of the workout),
   build (playlist for a ride), now (play matching songs at once).
   Songs come from your own Spotify library and top songs. Spotify gives no tempo to new apps, so the beats per minute
   come from ReccoBeats, which only ever gets song ids. The Spotify sign-in stays on this device. */
(function () {
  "use strict";
  const K = { id: "coach.spId", tok: "coach.spTok", pkce: "coach.spPkce", bpm: "coach.spBpm", pl: "coach.spPl" };
  const API = "https://api.spotify.com/v1", AUTH = "https://accounts.spotify.com", BEATS = "https://api.reccobeats.com/v1";
  const SCOPE = "user-library-read user-top-read playlist-modify-private user-modify-playback-state";
  const get = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full: works without */ } };
  const fail = (code, status) => Object.assign(new Error(code), { code, status });
  const home = () => location.origin + location.pathname;
  const clientId = () => localStorage.getItem(K.id) || "";
  const connected = () => !!(get(K.tok) || {}).refresh;

  // ------------------------------------------------------------ sign-in
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  async function connect() {
    if (!/^[0-9a-f]{32}$/i.test(clientId())) throw fail("id");
    const verifier = b64(crypto.getRandomValues(new Uint8Array(48))), state = "sp-" + b64(crypto.getRandomValues(new Uint8Array(12)));
    put(K.pkce, { verifier, state });
    const challenge = b64(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    location.href = AUTH + "/authorize?" + new URLSearchParams({ client_id: clientId(), response_type: "code", redirect_uri: home(), scope: SCOPE, state, code_challenge_method: "S256", code_challenge: challenge });
  }
  async function token(body) {
    const r = await fetch(AUTH + "/api/token", { method: "POST", credentials: "omit", referrerPolicy: "no-referrer", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(Object.assign({ client_id: clientId() }, body)) });
    if (!r.ok) { if (r.status === 400 || r.status === 401) { localStorage.removeItem(K.tok); throw fail("auth", r.status); } throw fail("net", r.status); }
    const j = await r.json(), old = get(K.tok) || {};
    put(K.tok, { access: j.access_token, refresh: j.refresh_token || old.refresh, until: Date.now() + (j.expires_in - 60) * 1000 });
    return j.access_token;
  }
  /** back from Spotify with ?code=…&state=sp-…: null if this isn't ours, else true or false */
  async function back() {
    const u = new URL(location.href), state = u.searchParams.get("state") || "";
    if (state.indexOf("sp-") !== 0) return null;
    const code = u.searchParams.get("code"), mine = get(K.pkce);
    for (const k of ["code", "state", "error"]) u.searchParams.delete(k);
    history.replaceState(null, "", u.pathname + u.search + u.hash);
    localStorage.removeItem(K.pkce);
    if (!code || !mine || mine.state !== state) return false;
    try { await token({ grant_type: "authorization_code", code, redirect_uri: home(), code_verifier: mine.verifier }); return true; } catch (e) { return false; }
  }
  function forget() { for (const k of [K.tok, K.pkce, K.pl]) localStorage.removeItem(k); }
  let refreshing = null; // the refresh code works once: two calls at the same time must share one renewal
  async function access() {
    const t = get(K.tok); if (!t || !t.refresh) throw fail("auth");
    if (t.access && t.until > Date.now()) return t.access;
    if (!refreshing) refreshing = token({ grant_type: "refresh_token", refresh_token: t.refresh }).finally(() => { refreshing = null; });
    return refreshing;
  }
  async function sp(path, opt, again) {
    const r = await fetch(API + path, Object.assign({ credentials: "omit", referrerPolicy: "no-referrer" }, opt || {}, { headers: { Authorization: "Bearer " + await access(), "Content-Type": "application/json" } }));
    if (r.status === 401) { if (again) { localStorage.removeItem(K.tok); throw fail("auth", 401); } put(K.tok, Object.assign(get(K.tok) || {}, { until: 0 })); return sp(path, opt, true); } // renew once
    if (r.status === 429) throw fail("busy", 429);
    if (!r.ok) { let why = ""; try { const j = await r.json(); why = (j.error && (j.error.reason || j.error.message)) || ""; } catch (e) { /* no body */ } throw Object.assign(fail(r.status === 403 ? "denied" : "spotify", r.status), { why }); }
    const t = await r.text(); try { return t ? JSON.parse(t) : null; } catch (e) { return null; }
  }

  // ------------------------------------------------------------ your songs and their tempo
  let library = null;
  async function songs() {
    if (library) return library;
    const seen = new Map(), add = (t) => { if (t && t.id && t.uri && t.type === "track" && !t.is_local && t.duration_ms > 60000 && t.duration_ms < 600000) seen.set(t.id, { id: t.id, uri: t.uri, ms: t.duration_ms, name: t.name, artist: ((t.artists || [])[0] || {}).name || "" }); };
    const tops = await Promise.all(["short_term", "medium_term", "long_term"].map((r) => sp("/me/top/tracks?limit=50&time_range=" + r)));
    for (const r of tops) for (const t of (r && r.items) || []) add(t);
    for (let o = 0; o < 400; o += 50) { const r = await sp("/me/tracks?limit=50&offset=" + o); for (const x of (r && r.items) || []) add(x.track || x.item); if (!r || !r.next) break; }
    await tempo([...seen.keys()]);
    const bpm = get(K.bpm) || {};
    library = [...seen.values()].filter((s) => bpm[s.id] && bpm[s.id][0] > 0).map((s) => Object.assign(s, { bpm: bpm[s.id][0], energy: bpm[s.id][1] }));
    return library;
  }
  async function tempo(ids) {
    const have = get(K.bpm) || {}, miss = ids.filter((i) => !have[i]);
    let failed = null, got = 0;
    for (let i = 0; i < miss.length; i += 40) {
      const part = miss.slice(i, i + 40);
      try {
        const r = await fetch(BEATS + "/audio-features?ids=" + part.join(","), { credentials: "omit", referrerPolicy: "no-referrer" });
        if (!r.ok) throw fail("bpm", r.status);
        for (const f of (await r.json()).content || []) {
          const id = String(f.href || "").split("/").pop().split("?")[0];
          if (part.includes(id) && f.tempo > 0) { have[id] = [Math.round(f.tempo * 10) / 10, Math.round((f.energy || 0) * 100) / 100]; got++; }
        }
        for (const id of part) if (!have[id]) have[id] = [0, 0]; // not in their database: don't ask again
      } catch (e) { failed = e; break; }
    }
    put(K.bpm, have);
    if (failed && !got && !ids.some((i) => have[i] && have[i][0])) throw fail("bpm");
  }

  // ------------------------------------------------------------ which beat fits which block
  // cadence against your usual one, by intensity (% of FTP); "88rpm" in the workout text wins
  const SHIFT = [[60, -4], [76, 0], [88, 2], [106, 4], [999, 10]];
  const cadence = (pct, usual) => Math.round(usual + SHIFT.find((x) => pct < x[0])[1]);
  /** workout blocks -> [{ min, rpm, pct }]; neighbours with the same cadence and very short pieces are joined, because a song can't change every 30 seconds */
  function segments(blocks, mins, usual) {
    const raw = [];
    for (const b of blocks || []) for (let i = 0; i < b.reps; i++) for (const s of b.steps) { const pct = s.ramp ? (s.lo + s.hi) / 2 : s.hi; raw.push({ min: s.min, pct, rpm: s.rpm || cadence(pct, usual) }); }
    if (!raw.length) raw.push({ min: mins || 60, pct: 68, rpm: cadence(68, usual) });
    const out = [];
    for (const s of raw) {
      const p = out[out.length - 1];
      if (p && (Math.abs(p.rpm - s.rpm) < 2 || s.min < 2.5 || p.min < 2.5)) { const hard = s.pct > p.pct ? s : p; p.rpm = hard.rpm; p.pct = hard.pct; p.min += s.min; } else out.push(Object.assign({}, s));
    }
    return out;
  }
  /** how far a song is off the cadence, in per cent: one beat per turn (90) or one per pedal stroke (180) */
  const off = (bpm, rpm) => Math.min(Math.abs(bpm - rpm) / rpm, Math.abs(bpm - 2 * rpm) / (2 * rpm)) * 100;
  /** songs in ride order: each block is filled with the closest beats; harder blocks prefer more energetic songs */
  function arrange(segs, lib) {
    const used = new Set(), list = [];
    let end = 0, at = 0; // minutes: end of the block, end of the music so far
    for (const s of segs) {
      end += s.min;
      const want = Math.min(1, Math.max(0.3, s.pct / 110));
      while (at < end - 1.5) {
        let best = null, bs = 1e9;
        for (const t of lib) {
          const o = off(t.bpm, s.rpm); if (used.has(t.id) || o > 6) continue;
          const over = Math.max(0, at + t.ms / 60000 - end - 1); // running far into the next block counts against a song
          const v = o + Math.abs(t.energy - want) * 5 + over * 1.5;
          if (v < bs) { bs = v; best = t; }
        }
        if (!best) break;
        used.add(best.id); list.push(Object.assign({ rpm: s.rpm }, best)); at += best.ms / 60000;
      }
      if (at < end) at = Math.max(at, end - 1.5); // nothing left that fits: the next block still starts with its own beat
    }
    return list;
  }

  /** ride: { d, title, segs } -> { url, list, mins } */
  async function build(ride) {
    const list = arrange(ride.segs, await songs());
    if (!list.length) throw fail("none");
    const uris = list.map((t) => t.uri), made = get(K.pl) || {}, body = JSON.stringify({ uris: uris.slice(0, 100) });
    let id = made[ride.d];
    if (id) { try { await sp("/playlists/" + id + "/items", { method: "PUT", body }); } catch (e) { if (e.status !== 404 && e.status !== 403) throw e; id = null; } }
    if (!id) {
      const rpm = ride.segs.map((s) => s.rpm), lo = Math.min(...rpm), hi = Math.max(...rpm);
      const p = await sp("/me/playlists", { method: "POST", body: JSON.stringify({ name: "Ride · " + ride.title, description: "Beat matched to " + (lo === hi ? lo : lo + "–" + hi) + " rpm, in ride order", public: false }) });
      id = p.id;
      await sp("/playlists/" + id + "/items", { method: "POST", body });
    }
    for (let i = 100; i < uris.length; i += 100) await sp("/playlists/" + id + "/items", { method: "POST", body: JSON.stringify({ uris: uris.slice(i, i + 100) }) });
    put(K.pl, { [ride.d]: id });
    return { url: "https://open.spotify.com/playlist/" + id, list, mins: list.reduce((a, t) => a + t.ms / 60000, 0) };
  }
  const madeFor = (d) => { const id = (get(K.pl) || {})[d]; return id ? "https://open.spotify.com/playlist/" + id : null; };
  /** play songs for this cadence right now on the device where Spotify is open */
  async function now(rpm, pct) {
    const fit = (await songs()).filter((t) => off(t.bpm, rpm) <= 5);
    if (!fit.length) throw fail("none");
    const want = Math.min(1, Math.max(0.3, pct / 110));
    // shuffle inside the good ones, so it isn't the same song every time
    const list = fit.map((t) => [off(t.bpm, rpm) + Math.abs(t.energy - want) * 5 + Math.random() * 3, t]).sort((a, b) => a[0] - b[0]).slice(0, 15).map((x) => x[1]);
    try { await sp("/me/player/play", { method: "PUT", body: JSON.stringify({ uris: list.map((t) => t.uri) }) }); } catch (e) { throw e.status === 404 ? fail("device") : e; }
    return list[0];
  }
  window.MUSIC = { K, connect, back, connected, clientId, forget, segments, arrange, build, madeFor, now, cadence, off };
})();
