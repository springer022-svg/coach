/* Ride Music: Spotify playlists whose beat fits the cadence of the ride.
   window.MUSIC: connect / back (sign-in without a secret, PKCE), segments (cadence per block of the workout),
   build (playlist for a ride and a genre), now (play matching songs at once), remove (never play a song again).
   Songs: what you played most lately on Spotify, plus songs by artists their listeners also play, plus
   Spotify radios you copied into a playlist of your own. Never the liked songs.
   Spotify gives new apps neither genres, nor song radio, nor tempo. All three come from open services without a key: genre and
   country of an artist from MusicBrainz (gets artist names), similar artists from ListenBrainz (gets MusicBrainz ids), beats per
   minute from ReccoBeats (gets song ids). The Spotify sign-in stays on this device. */
(function () {
  "use strict";
  const K = { id: "coach.spId", tok: "coach.spTok", pkce: "coach.spPkce", bpm: "coach.spBpm", pl: "coach.spPl", who: "coach.spWho", pool: "coach.spPool", no: "coach.spNo", genre: "coach.spGenre" };
  const API = "https://api.spotify.com/v1", AUTH = "https://accounts.spotify.com", BEATS = "https://api.reccobeats.com/v1", BRAINZ = "https://musicbrainz.org/ws/2", LISTEN = "https://api.listenbrainz.org/1";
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

  // ------------------------------------------------------------ genre of an artist, similar artists
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  /** open services: one call at a time with a pause, one retry; they ask for about one call a second (MusicBrainz) */
  const lanes = {};
  function calm(lane, gap, url) {
    const go = async (again) => {
      try { const r = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" }); if (r.status === 400 || r.status === 404) return null; if (!r.ok) throw fail("open", r.status); return await r.json(); }
      catch (e) { if (again) throw fail("open", e.status); await wait(3000); return go(true); }
    };
    const p = (lanes[lane] || Promise.resolve()).then(() => go()); lanes[lane] = p.catch(() => {}).then(() => wait(gap)); return p;
  }
  const many = (x) => (x ? [].concat(x) : []); // one single result comes without a list around it
  async function each(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await fn(list[i++]); })); }

  // yes: tags that settle it; abroad / german: where the artist comes from decides too; like: known artists of the genre (MusicBrainz ids), the way in when
  // MusicBrainz can't be reached or you hardly play the genre
  const HIPHOP = /\brap\b|hip[- ]?hop|\btrap\b|\bdrill\b|^rage$/i;
  const GERMAN = /^(DE|AT|CH|Germany|Austria|Switzerland|Berlin|Hamburg|Bremen|Munich|München|Cologne|Köln|Bonn|Düsseldorf|Dortmund|Essen|Duisburg|Frankfurt.*|Offenbach.*|Stuttgart|Mannheim|Leipzig|Vienna|Wien|Zürich|Bern|Basel)$/i;
  // two letters: a country code from MusicBrainz; ListenBrainz gives a country, region or city by name
  const OTHER = /^(?!US$|CA$)[A-Z]{2}$|^(United Kingdom|England|Scotland|Wales|Ireland|London|Manchester|Birmingham|France|Paris|Marseille|Italy|Spain|Portugal|Netherlands|Amsterdam|Belgium|Sweden|Norway|Denmark|Finland|Poland|Russia|Ukraine|Turkey|Greece|Romania|Japan|South Korea|China|India|Australia|New Zealand|Brazil|Mexico|Argentina|Colombia|Chile|Puerto Rico|Nigeria|Ghana|South Africa)$/;
  const ABROAD = /^(uk|french|german|italian|polish|russian|turkish|korean|k-|latin|spanish|grime|afro|deutsch)/i;
  const GENRES = {
    all: { name: "All" },
    rap: { name: "American Rap", yes: HIPHOP, abroad: true, like: { "Travis Scott": "e4a51f17-a57b-47b1-b37b-f552d0f8e9e6", "Drake": "9fff2f8a-21e6-47de-a2b8-7f449929d43f", "Future": "48262e82-db9f-4a92-b650-dfef979b73ec", "Kendrick Lamar": "381086ea-f511-4aba-bdf9-71c753dc5077", "Gunna": "100b8734-f4f0-4536-9960-47f7c59d1b4c" } },
    techno: { name: "Techno", yes: /techno/i, like: { "Charlotte de Witte": "1de4e373-e597-4087-bf3d-256ec597749e", "Amelie Lens": "67db280d-c3e4-49d9-978e-4050f4e209ef", "I Hate Models": "f9a4de7f-d3c6-4de8-8892-7aca52610edd", "Ben Klock": "c5af0c3f-e401-43ed-a096-b504606a05cb" } },
    edm: { name: "EDM", yes: /\bedm\b|electro house|progressive house|big room|future bass|dubstep|brostep/i, like: { "Martin Garrix": "3e1f2ee4-16be-4406-bf18-6173840cf2b1", "Avicii": "c85cfd6b-b1e9-4a50-bd55-eb725f04f7d5", "David Guetta": "302bd7b9-d012-4360-897a-93b00c855680", "Calvin Harris": "8dd98bdc-80ec-4e93-8509-2f46bafc09a7", "Skrillex": "ae002c5d-aac6-490b-a39a-30aa9e2edf2b" } },
    house: { name: "House", yes: /^((deep|tech|afro|melodic|funky|bass|chicago|french|future|slap|piano|jackin) )?house$/i, like: { "FISHER": "886dc0c9-3351-4d2d-b762-060cf1e66929", "John Summit": "2547c5e3-314c-4332-981d-f18c902a4086", "Fred again..": "bca46a0c-25c9-42ca-98c2-e64c8a5e337e" } },
    dnb: { name: "Drum & Bass", yes: /drum (and|&|n) bass|liquid funk|neurofunk|jump[- ]up|drumstep/i, like: { "Chase & Status": "82e454e2-38ee-4e69-89a6-cc65167753d1", "Sub Focus": "8cf49f40-b8fe-4a63-b4ea-f922d6145bb4" } },
    deutschrap: { name: "Deutschrap", yes: HIPHOP, german: true, like: { "Capital Bra": "b725da05-6d6e-4a28-b2c4-c639c24fc1cd", "Luciano": "4600b3b7-57ad-410d-b65d-ca0df36822dd", "RAF Camora": "a5386648-7b2c-4e0a-8094-ac5d16b91e54" } }
  };
  const genre = () => { const g = localStorage.getItem(K.genre); return GENRES[g] ? g : "all"; };
  /** who: { mb: id, t: [[tag, 0-100]], c: country code or area } */
  function isGenre(who, g) {
    const G = GENRES[g]; if (!G.yes) return true; if (!who) return false;
    const strong = who.t.filter((t) => t[1] >= 45).map((t) => t[0]);
    if (!strong.some((t) => G.yes.test(t))) return false;
    const german = GERMAN.test(who.c) || who.t.some((t) => /deutschrap|^german/i.test(t[0]));
    if (G.german) return german;
    return !(G.abroad && (german || OTHER.test(who.c) || strong.some((t) => ABROAD.test(t))));
  }
  const about = (id, area, tags) => { const l = tags.filter((t) => t.count > 0).sort((p, q) => q.count - p.count), top = l.length ? l[0].count : 1; return { mb: id, c: area || "", t: l.slice(0, 10).map((t) => [t.name || t.tag, Math.round(100 * t.count / top)]) }; };
  const known = () => { const have = get(K.who) || {}; return (name) => have[norm(name)] || null; };
  /** artists by name -> MusicBrainz; what it doesn't answer is left open and asked again another day. true = all answered */
  async function byName(names) {
    const have = get(K.who) || {}, todo = new Map(); let bad = 0;
    for (const n of names) if (n && !(norm(n) in have)) todo.set(norm(n), n);
    const miss = [...todo.values()];
    for (let i = 0; i < miss.length && bad < 2; i += 12) {
      const part = miss.slice(i, i + 12); let j;
      try { j = await calm("mb", 1100, BRAINZ + "/artist?fmt=json&limit=100&query=" + encodeURIComponent(part.map((n) => 'artist:"' + n.replace(/[\\"]/g, " ") + '"').join(" OR "))); } catch (e) { bad++; continue; }
      for (const n of part) {
        // several artists can share a name: the one people have described most is the known one
        const l = many(j && j.artists).filter((x) => norm(x.name) === norm(n)).map((x) => [many(x.tags).reduce((t, z) => t + z.count, 0), x]).sort((p, q) => q[0] - p[0]);
        have[norm(n)] = l.length ? about(l[0][1].id, l[0][1].country || (l[0][1].area || {}).name, many(l[0][1].tags)) : null;
      }
    }
    put(K.who, have); return !bad;
  }
  /** artists by MusicBrainz id -> ListenBrainz: genre tags and origin of 40 at once; list: [{ name, mb }] */
  async function byId(list) {
    const have = get(K.who) || {}, miss = list.filter((a) => a.mb && !have[norm(a.name)]); let bad = 0;
    for (let i = 0; i < miss.length && bad < 2; i += 40) {
      const part = miss.slice(i, i + 40);
      try {
        const j = await calm("lb", 400, LISTEN + "/metadata/artist/?inc=" + encodeURIComponent("artist tag") + "&artist_mbids=" + part.map((a) => a.mb).join(","));
        for (const x of many(j)) { const a = part.find((y) => y.mb === (x.artist_mbid || x.mbid)); if (a) have[norm(a.name)] = about(a.mb, x.area, many((x.tag || {}).artist)); }
      } catch (e) { bad++; }
    }
    put(K.who, have); return !bad;
  }
  /** adds the artists that listeners of these also play; near: Map name -> { name, mb, v } */
  async function similar(seeds, near) {
    let bad = 0;
    for (const s of seeds) {
      if (bad > 1) break; // the service is down or asks for a break
      try {
        const j = await calm("lb", 400, LISTEN + "/lb-radio/artist/" + s.mb + "?mode=easy&max_similar_artists=15&max_recordings_per_artist=1&pop_begin=70&pop_end=100");
        for (const l of Object.values(j || {})) { const x = many(l)[0]; if (!x || !x.similar_artist_name || x.similar_artist_mbid === s.mb) continue; const k = norm(x.similar_artist_name), n = near.get(k) || { name: x.similar_artist_name, mb: x.similar_artist_mbid, v: 0 }; n.v += s.v * 0.5; near.set(k, n); }
      } catch (e) { bad++; }
    }
    return !bad;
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
  /** a fresh pool: your songs of this genre, and the artists their listeners also play, best first */
  async function start(g, step) {
    step("Your top songs…");
    const all = await mine(), G = GENRES[g], near = new Map();
    step("Checking genres…");
    let whole = await byName(all.map((s) => s.artist));
    // the known artists of the genre and those around them: finds your artists too when MusicBrainz is busy
    if (G.like) { const first = Object.keys(G.like).map((name) => ({ name, mb: G.like[name], v: 0.15 })); for (const a of first) near.set(norm(a.name), Object.assign({}, a)); whole = await similar(first, near) && whole; whole = await byId([...near.values()]) && whole; }
    let who = known();
    const own = g === "all" ? all : all.filter((s) => isGenre(who(s.artist), g));
    // the artists you play most lead the way
    const lead = new Map(); for (const s of own) { const w = who(s.artist); if (w) { const k = norm(s.artist), l = lead.get(k) || { name: s.artist, mb: w.mb, v: 0 }; l.v += s.taste; lead.set(k, l); } }
    step("Similar artists…");
    for (const [k, a] of lead) { const n = near.get(k); if (n) n.v += a.v; else near.set(k, Object.assign({}, a)); }
    whole = await similar([...lead.values()].sort((a, b) => b.v - a.v).slice(0, 10), near) && whole;
    let next = [...near.values()].sort((a, b) => b.v - a.v).slice(0, 100);
    if (g !== "all") { whole = await byId(next) && whole; who = known(); next = next.filter((a) => isGenre(who(a.name), g)); }
    if (g !== "all" && !own.length && !next.length) throw fail("open");
    const top = next.length ? next[0].v || 1 : 1;
    // something didn't answer: good for now, but build it again soon
    return { at: Date.now() - (whole ? 0 : 23 * 3600e3), songs: own, next: next.slice(0, 50).map((a) => ({ name: a.name, v: Math.round((0.2 + 0.4 * a.v / top) * 100) / 100, page: 0 })) };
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
    if (g !== "all" && got.length) { await byName(got.map((s) => s.artist)); const who = known(); got = got.filter((s) => isGenre(who(s.artist), g)); }
    const have = new Map(pool.songs.map((s) => [keyOf(s), s]));
    for (const s of got) { const k = keyOf(s), old = have.get(k); if (!old) { have.set(k, s); pool.songs.push(s); } else if (!old.own) old.taste = Math.max(old.taste, s.taste); }
  }
  /** the best-known songs of the next 12 similar artists; every artist comes round again once with further songs */
  async function extend(pool, step) {
    const part = pool.next.splice(0, 12), found = []; let err = null;
    step("Finding songs…");
    await each(part, 4, async (a) => {
      if (err) return;
      try {
        const r = await sp("/search?type=track&limit=10&offset=" + a.page * 10 + "&q=" + encodeURIComponent('artist:"' + a.name.replace(/"/g, "") + '"'));
        many(r && r.tracks && r.tracks.items).filter((t) => usable(t) && norm(((t.artists || [])[0] || {}).name) === norm(a.name)).forEach((t, i) => found.push(song(t, a.v - 0.01 * i, false)));
        if (!a.page) pool.next.push(Object.assign({}, a, { page: 1 }));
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
    if (!pool || Date.now() - pool.at > 24 * 3600e3) pool = await start(g, step);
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
  window.MUSIC = { K, GENRES, genre, setGenre: (g) => localStorage.setItem(K.genre, g), isGenre, connect, back, connected, mayRead, clientId, forget, segments, arrange, build, madeFor, remove, now, cadence, off };
})();
