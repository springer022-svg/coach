/* Ride Music: Spotify playlists whose beat fits the cadence of the ride.
   window.MUSIC: connect / back (sign-in without a secret, PKCE), segments (cadence per block of the workout),
   build (playlist for a ride and a genre), now (play matching songs at once), remove (never play a song again).
   Songs: what you played most lately on Spotify, plus songs that listeners of those also play (Last.fm), plus
   Spotify radios you copied into a playlist of your own. Never the liked songs.
   Spotify gives new apps neither genres, nor song radio, nor tempo. Genres and similar songs come from Last.fm (gets artist and
   song names), beats per minute from ReccoBeats (gets song ids). Sign-in and keys stay on this device. */
(function () {
  "use strict";
  const K = { id: "coach.spId", tok: "coach.spTok", pkce: "coach.spPkce", bpm: "coach.spBpm", pl: "coach.spPl", lf: "coach.lfKey", tags: "coach.lfTags", pool: "coach.spPool", no: "coach.spNo", genre: "coach.spGenre" };
  const API = "https://api.spotify.com/v1", AUTH = "https://accounts.spotify.com", BEATS = "https://api.reccobeats.com/v1", LASTFM = "https://ws.audioscrobbler.com/2.0/";
  const SCOPE = "user-top-read playlist-read-private playlist-modify-private user-modify-playback-state";
  const get = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full: works without */ } };
  const fail = (code, status) => Object.assign(new Error(code), { code, status });
  const home = () => location.origin + location.pathname;
  const clientId = () => localStorage.getItem(K.id) || "";
  const connected = () => !!(get(K.tok) || {}).refresh;

  /** older sign-ins may not read playlists yet */
  const mayRead = () => /playlist-read-private/.test((get(K.tok) || {}).scope || "");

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
    put(K.tok, { access: j.access_token, refresh: j.refresh_token || old.refresh, until: Date.now() + (j.expires_in - 60) * 1000, scope: j.scope || old.scope || "" });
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
  function forget() { for (const k of [K.tok, K.pkce, K.pl, K.pool]) localStorage.removeItem(k); }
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

  // ------------------------------------------------------------ Last.fm: genre of an artist, similar songs
  const lfKey = () => localStorage.getItem(K.lf) || "";
  async function lf(method, args, key, again) {
    const retry = () => new Promise((ok) => setTimeout(ok, 1500)).then(() => lf(method, args, key, true));
    let r; try { r = await fetch(LASTFM + "?" + new URLSearchParams(Object.assign({ method, api_key: key || lfKey(), format: "json", autocorrect: "1" }, args)), { credentials: "omit", referrerPolicy: "no-referrer" }); } catch (e) { if (!again) return retry(); throw fail("lfnet"); }
    let j = null; try { j = await r.json(); } catch (e) { /* not JSON */ }
    if (j && (j.error === 10 || j.error === 26)) throw fail("lfkey");
    if (j && j.error === 6) return null; // artist or song unknown there
    if (!r.ok || !j || j.error) { if (!again) return retry(); throw fail(j && j.error === 29 ? "lfbusy" : "lfnet", r.status); }
    return j;
  }
  /** true when Last.fm accepts the key */
  const checkKey = (key) => lf("chart.gettopartists", { limit: 1 }, key).then(() => true, (e) => { if (e.code === "lfkey") return false; throw e; });
  const many = (x) => (x ? [].concat(x) : []); // one single result comes without a list around it
  /** a few single failures don't stop the rest; a refused key or mostly failures do */
  async function most(list, n, fn) {
    let bad = 0, err = null;
    await each(list, n, async (x) => { if (err && (err.code === "lfkey" || bad > 5)) return; try { await fn(x); } catch (e) { bad++; err = e; } });
    if (err && (err.code === "lfkey" || bad > 5 || bad * 2 > list.length)) throw err;
  }
  async function each(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await fn(list[i++]); })); }

  // yes: tags that settle it; top: tags that only count among the artist's first three; no: tags that rule it out
  const ABROAD = /deutsch|german|french|fran[cç]ais|\buk\b|british|grime|ital|pol(ish|ski|and)|russian|turk|korea|k-?(pop|rap|hip)|latin|spanish|espa|dutch|swedish|danish|brazil|afro/i;
  const GENRES = {
    all: { name: "All" },
    rap: { name: "American Rap", yes: /\brap\b|hip[- ]?hop|\btrap\b|gangsta|\bdrill\b/i, no: ABROAD, tag: "american rap" },
    techno: { name: "Techno", yes: /techno/i, tag: "techno" },
    edm: { name: "EDM", yes: /\bedm\b|electro ?house|progressive house|big ?room|future bass|dubstep|electronic dance/i, top: /^dance$|^house$/i, tag: "edm" },
    house: { name: "House", yes: /\bhouse\b/i, tag: "house" },
    dnb: { name: "Drum & Bass", yes: /drum (and|&|n|'n'?) ?bass|\bdnb\b|liquid funk|neurofunk/i, tag: "drum and bass" },
    deutschrap: { name: "Deutschrap", yes: /deutsch ?rap|german (rap|hip)|deutscher hip/i, tag: "deutschrap" }
  };
  const genre = () => { const g = localStorage.getItem(K.genre); return GENRES[g] && (g === "all" || lfKey()) ? g : "all"; };
  function isGenre(tags, g) {
    const G = GENRES[g]; if (!G.yes) return true;
    const strong = tags.filter((t) => t[1] >= 20).map((t) => t[0]);
    if (G.no && strong.some((t) => G.no.test(t))) return false;
    return strong.some((t) => G.yes.test(t)) || (!!G.top && strong.slice(0, 3).some((t) => G.top.test(t)));
  }
  async function tagsFor(artists) {
    const have = get(K.tags) || {}, miss = [...new Set(artists)].filter((a) => a && !have[norm(a)]);
    try {
      await most(miss, 4, async (a) => {
        const r = await lf("artist.gettoptags", { artist: a });
        have[norm(a)] = many(r && r.toptags && r.toptags.tag).slice(0, 10).map((t) => [String(t.name), +t.count || 0]);
      });
    } finally { put(K.tags, have); }
    return (a) => have[norm(a)] || [];
  }

  // ------------------------------------------------------------ the songs to choose from, per genre
  // "Song (feat. X)", "Song - Remastered 2011" and "song" are the same song
  const bare = (t) => String(t || "").replace(/\s*[([](feat|ft|with)\b.*?[)\]]/gi, "").replace(/\s+-\s+.*(remaster|version|edit|mix).*$/i, "").trim();
  const norm = (t) => bare(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const keyOf = (s) => norm(s.artist) + "|" + norm(s.name);
  const song = (t, taste, own) => ({ id: t.id, uri: t.uri, ms: t.duration_ms, name: t.name, artist: ((t.artists || [])[0] || {}).name || "", taste: Math.round(taste * 100) / 100, own });
  const usable = (t) => t && t.id && t.uri && t.type === "track" && !t.is_local && t.duration_ms > 60000 && t.duration_ms < 600000;

  /** your most played songs: the last 4 weeks count most, then the last 6 months */
  async function mine() {
    const seen = new Map();
    for (const [range, hi, lo] of [["short_term", 1, 0.7], ["medium_term", 0.7, 0.4]]) {
      const l = many(((await sp("/me/top/tracks?limit=50&time_range=" + range)) || {}).items);
      l.forEach((t, i) => { if (!usable(t)) return; const s = song(t, hi - (hi - lo) * i / l.length, true), k = keyOf(s); if (!seen.has(k)) seen.set(k, s); });
    }
    return [...seen.values()];
  }
  /** a fresh pool: your songs of this genre and, by name only, songs similar to them, best first */
  async function start(g, step) {
    step("Your top songs…");
    let own = await mine(), next = [];
    if (lfKey()) {
      if (g !== "all") { const tags = await tagsFor(own.map((s) => s.artist)); own = own.filter((s) => isGenre(tags(s.artist), g)); }
      step("Similar songs…");
      const near = new Map(), have = new Set(own.map(keyOf));
      await most(own.slice(0, 15), 4, async (s) => {
        const r = await lf("track.getsimilar", { artist: s.artist, track: bare(s.name) || s.name, limit: 60 });
        for (const t of many(r && r.similartracks && r.similartracks.track)) {
          const x = { name: String(t.name), artist: String((t.artist && t.artist.name) || ""), v: (+t.match || 0) * s.taste }, k = keyOf(x);
          if (!x.artist || have.has(k)) continue;
          if (near.has(k)) near.get(k).v += x.v; else near.set(k, x);
        }
      });
      next = [...near.values()].sort((a, b) => b.v - a.v).slice(0, 240);
      const top = next.length ? next[0].v || 1 : 1; for (const x of next) x.v = 0.2 + 0.4 * x.v / top;
      if (g !== "all") { const tags = await tagsFor(next.map((x) => x.artist)); next = next.filter((x) => isGenre(tags(x.artist), g)); }
      // you hardly play this genre: its most played songs fill up
      if (g !== "all" && own.length + next.length < 80) {
        const r = await lf("tag.gettoptracks", { tag: GENRES[g].tag, limit: 150 });
        for (const t of many(r && r.tracks && r.tracks.track)) { const x = { name: String(t.name), artist: String((t.artist && t.artist.name) || ""), v: 0.1 }, k = keyOf(x); if (x.artist && !have.has(k) && !near.has(k)) next.push(x); }
      }
    }
    return { at: Date.now(), sim: !!lfKey(), songs: own, next };
  }
  // Spotify keeps its song radio closed to apps. A radio copied into a playlist of your own can be read:
  // every own playlist with "radio" in its name counts, and only its songs of the chosen genre are used.
  async function radios() {
    if (!mayRead()) return [];
    const out = [];
    for (let o = 0; o < 200; o += 50) { const r = await sp("/me/playlists?limit=50&offset=" + o); for (const p of many(r && r.items)) if (p && p.id && /radio/i.test(p.name || "")) out.push({ id: p.id, name: p.name, n: ((p.items || p.tracks) || {}).total || 0 }); if (!r || !r.next) break; }
    return out.slice(0, 12);
  }
  async function addRadios(pool, g, list) {
    let got = [];
    for (const p of list) for (let o = 0; o < 200; o += 100) {
      let r; try { r = await sp("/playlists/" + p.id + "/items?limit=100&offset=" + o); } catch (e) { if (e.status === 403 || e.status === 404) break; throw e; } // not yours: Spotify keeps it closed
      const l = many(r && r.items).map((x) => x && (x.item || x.track)).filter(usable);
      l.forEach((t, i) => got.push(song(t, 0.9 - 0.3 * (o + i) / 200, false)));
      if (!r || !r.next) break;
    }
    if (g !== "all" && got.length) { const tags = await tagsFor(got.map((s) => s.artist)); got = got.filter((s) => isGenre(tags(s.artist), g)); }
    const have = new Map(pool.songs.map((s) => [keyOf(s), s]));
    for (const s of got) { const k = keyOf(s), old = have.get(k); if (!old) { have.set(k, s); pool.songs.push(s); } else if (!old.own) old.taste = Math.max(old.taste, s.taste); }
  }
  /** find the next 40 similar songs on Spotify */
  async function extend(pool, step) {
    const part = pool.next.splice(0, 40), found = []; let err = null;
    step("Finding songs…");
    await each(part, 4, async (x) => {
      if (err) return;
      try {
        const r = await sp("/search?type=track&limit=5&q=" + encodeURIComponent(`track:"${bare(x.name).replace(/"/g, "")}" artist:"${x.artist.replace(/"/g, "")}"`));
        const t = many(r && r.tracks && r.tracks.items).find((y) => usable(y) && (y.artists || []).some((a) => norm(a.name) === norm(x.artist)));
        if (t) found.push(song(t, x.v, false));
      } catch (e) { err = e; }
    });
    const have = new Set(pool.songs.map(keyOf)), ids = new Set(pool.songs.map((s) => s.id));
    for (const s of found) { const k = keyOf(s); if (!have.has(k) && !ids.has(s.id)) { have.add(k); ids.add(s.id); pool.songs.push(s); } }
    if (err) throw err;
  }
  const blocked = () => new Set(get(K.no) || []);
  function withBeat(list) {
    const bpm = get(K.bpm) || {}, no = blocked();
    return list.filter((s) => bpm[s.id] && bpm[s.id][0] > 0 && !no.has(keyOf(s))).map((s) => Object.assign({}, s, { bpm: bpm[s.id][0], energy: bpm[s.id][1] }));
  }
  /** songs with a beat for this genre, enough to fill the blocks; fresh = look for more even if there are enough */
  async function songs(g, segs, step, fresh) {
    const all = get(K.pool) || {}, save = () => { all[g] = pool; put(K.pool, all); };
    let pool = all[g], soft = null;
    if (!pool || Date.now() - pool.at > 24 * 3600e3 || pool.sim !== !!lfKey()) pool = await start(g, step);
    const rad = await radios().catch((e) => { if (e.code === "auth") throw e; return null; }), sig = rad && rad.map((p) => p.id + ":" + p.n).join();
    if (rad && (pool.sig || "") !== sig) { step("Your radios…"); await addRadios(pool, g, rad); pool.sig = sig; }
    const total = segs.reduce((t, s) => t + s.min, 0);
    const enough = (lib) => lib.length >= 40 && lib.filter((t) => !t.own).length >= 25 && arrange(segs, lib).reduce((t, s) => t + s.ms / 60000, 0) >= total * 0.95;
    for (let more = fresh; ; more = false) {
      step("Checking the beat…");
      await tempo(pool.songs.map((s) => s.id));
      const lib = withBeat(pool.songs);
      if (soft || !pool.next.length || (!more && enough(lib))) { save(); if (!lib.length && soft) throw soft; return lib; }
      try { await extend(pool, step); } catch (e) { if (e.code === "auth") throw e; soft = e; } // busy: go on with what is there
    }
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
  // beats per turn of the pedals: 1 (90), 2 (180, one per leg) or 1.5 (three beats in two turns: 128 fits 85; that is how house, EDM and techno fit at all)
  const BEATS_PER_TURN = [1, 2, 1.5];
  /** how far a song is off the cadence, in per cent */
  const off = (bpm, rpm) => Math.min(...BEATS_PER_TURN.map((k) => Math.abs(bpm - k * rpm) / (k * rpm))) * 100;
  const onStroke = (bpm, rpm) => Math.abs(bpm - rpm) / rpm <= 0.06 || Math.abs(bpm - 2 * rpm) / (2 * rpm) <= 0.06; // a beat on every turn or every leg feels better than 1.5
  /** songs in ride order: the beat must fit (6 %), then taste, energy and a bit of luck decide; last = ids of the previous mix */
  function arrange(segs, lib, last) {
    const used = new Set(), list = [], heard = {}, luck = new Map(lib.map((t) => [t.id, last ? Math.random() * 4 + (last.has(t.id) ? 4 : 0) : 0]));
    let end = 0, at = 0; // minutes: end of the block, end of the music so far
    for (const s of segs) {
      end += s.min;
      const want = Math.min(1, Math.max(0.3, s.pct / 110));
      while (at < end - 1.5) {
        let best = null, bs = 1e9; const prev = list.length ? list[list.length - 1].artist : null;
        for (const t of lib) {
          const o = off(t.bpm, s.rpm); if (used.has(t.id) || o > 6) continue;
          const over = Math.max(0, at + t.ms / 60000 - end - 1); // running far into the next block counts against a song
          const v = o * 0.5 + Math.abs(t.energy - want) * 5 + over * 1.5 - (t.taste || 0) * 6 + luck.get(t.id) + (onStroke(t.bpm, s.rpm) ? 0 : 3) + (heard[t.artist] || 0) * 1.5 + (t.artist === prev ? 4 : 0);
          if (v < bs) { bs = v; best = t; }
        }
        if (!best) break;
        used.add(best.id); heard[best.artist] = (heard[best.artist] || 0) + 1; list.push(Object.assign({ rpm: s.rpm }, best)); at += best.ms / 60000;
      }
      if (at < end) at = Math.max(at, end - 1.5); // nothing left that fits: the next block still starts with its own beat
    }
    return list;
  }

  // what was made for a day: { id, list: [{ id, uri, name, artist, bpm, own }] }; older versions kept only the id
  const made = (d) => { const m = (get(K.pl) || {})[d]; return !m ? null : typeof m === "string" ? { id: m, list: [] } : m; };
  /** ride: { d, title, segs } -> { list, mins, own } */
  async function build(ride, step) {
    const g = genre(), old = made(ride.d), last = new Set(((old && old.list) || []).map((t) => t.id));
    const list = arrange(ride.segs, await songs(g, ride.segs, step || (() => {}), !!last.size), last);
    if (!list.length) throw fail("none");
    if (step) step("Saving…");
    const uris = list.map((t) => t.uri), body = JSON.stringify({ uris: uris.slice(0, 100) });
    const rpm = ride.segs.map((s) => s.rpm), lo = Math.min(...rpm), hi = Math.max(...rpm);
    const about = { name: "Ride · " + (g === "all" ? "" : GENRES[g].name + " · ") + ride.title, description: "Beat matched to " + (lo === hi ? lo : lo + "–" + hi) + " rpm, in ride order", public: false };
    let id = old && old.id;
    if (id) { try { await sp("/playlists/" + id + "/items", { method: "PUT", body }); await sp("/playlists/" + id, { method: "PUT", body: JSON.stringify(about) }).catch(() => { /* old name stays */ }); } catch (e) { if (e.status !== 404 && e.status !== 403) throw e; id = null; } }
    if (!id) {
      id = (await sp("/me/playlists", { method: "POST", body: JSON.stringify(about) })).id;
      await sp("/playlists/" + id + "/items", { method: "POST", body });
    }
    for (let i = 100; i < uris.length; i += 100) await sp("/playlists/" + id + "/items", { method: "POST", body: JSON.stringify({ uris: uris.slice(i, i + 100) }) });
    put(K.pl, { [ride.d]: { id, list: list.map((t) => ({ id: t.id, uri: t.uri, name: t.name, artist: t.artist, bpm: t.bpm, own: t.own })) } });
    return { list, mins: list.reduce((a, t) => a + t.ms / 60000, 0), own: list.filter((t) => t.own).length };
  }
  const madeFor = (d) => { const m = made(d); return m ? { url: "https://open.spotify.com/playlist/" + m.id, list: m.list } : null; };
  /** take a song out of the day's playlist and never pick it again */
  async function remove(d, songId) {
    const m = made(d), t = m && m.list.find((x) => x.id === songId); if (!t) return;
    const list = m.list.filter((x) => x !== t);
    await sp("/playlists/" + m.id + "/items", { method: "PUT", body: JSON.stringify({ uris: list.slice(0, 100).map((x) => x.uri) }) });
    put(K.no, [...new Set([...(get(K.no) || []), keyOf(t)])]);
    put(K.pl, { [d]: { id: m.id, list } });
  }
  /** play songs for this cadence right now on the device where Spotify is open */
  async function now(rpm, pct) {
    const fit = arrange([{ min: 45, rpm, pct }], await songs(genre(), [{ min: 45, rpm, pct }], () => {}), new Set());
    if (!fit.length) throw fail("none");
    try { await sp("/me/player/play", { method: "PUT", body: JSON.stringify({ uris: fit.map((t) => t.uri) }) }); } catch (e) { throw e.status === 404 ? fail("device") : e; }
    return fit[0];
  }
  window.MUSIC = { K, GENRES, genre, setGenre: (g) => localStorage.setItem(K.genre, g), lfKey, checkKey, isGenre, connect, back, connected, mayRead, clientId, forget, segments, arrange, build, madeFor, remove, now, cadence, off };
})();
