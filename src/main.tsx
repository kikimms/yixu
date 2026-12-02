import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createClient, type User } from "@supabase/supabase-js";
import { ArrowRight, Camera, Check, ImagePlus, Layers, Loader2, LogOut, Plus, Search, Shirt, Trash2, X } from "lucide-react";
import "./styles.css";
import { WeatherCard } from "./WeatherCard";

type Item = { id: string; name: string; category: string; subcategory: string; image_path: string; image_url?: string };
type Piece = { id: string; x: number; y: number; w: number };
type Outfit = { id: string; name: string; pieces: Piece[] };

const cats = ["上衣", "下装", "连衣裙", "鞋履", "配饰"];
const subcats: Record<string, string[]> = { 上衣: ["短袖", "长袖", "卫衣", "外套"], 配饰: ["饰品", "包袋"] };
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const bucket = (import.meta.env.VITE_SUPABASE_BUCKET as string | undefined) || "wardrobe";
const demoEmail = "demo@yixu.app";
const demoPassword = "YixuDemo2026!";
const ready = Boolean(url && anon && !url.includes("你的项目编号"));
const supabase = ready ? createClient(url!, anon!) : null;
let supportsSubcategory = true;
function missingSubcategory(message: string) { return message.toLowerCase().includes("subcategory") && (message.toLowerCase().includes("column") || message.toLowerCase().includes("schema cache")); }
const localKey = "yixu-local-product-v1";
type LocalData = { items: Item[]; outfits: Outfit[] };
function readLocal(): LocalData {
  try {
    const saved = JSON.parse(localStorage.getItem(localKey) || "{}");
    return { items: Array.isArray(saved.items) ? saved.items : [], outfits: Array.isArray(saved.outfits) ? saved.outfits : [] };
  } catch { return { items: [], outfits: [] }; }
}
function writeLocal(data: LocalData) { localStorage.setItem(localKey, JSON.stringify(data)); }
async function dataUrl(file: File): Promise<string> {
  return await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error("图片读取失败")); reader.readAsDataURL(file); });
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [outfits, setOutfits] = useState<Outfit[]>([]);
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [selected, setSelected] = useState("");
  const [tab, setTab] = useState<"home" | "closet" | "board" | "outfits" | "me">("home");
  const [category, setCategory] = useState("全部");
  const [subcategory, setSubcategory] = useState("全部");
  const [query, setQuery] = useState("");
  const [onlyAdded, setOnlyAdded] = useState<string[]>([]);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<Item | null>(null);
  const [editingOutfit, setEditingOutfit] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [schemaReady, setSchemaReady] = useState(true);
  const board = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; px: number; py: number; x: number; y: number } | null>(null);

  useEffect(() => {
    if (!supabase) { setUser({ id: "local", email: "本机体验" } as User); return; }
    supabase.auth.getUser().then(({ data }) => setUser(data.user));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => setUser(session?.user ?? null));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (user) void refresh();
    else {
      setItems([]);
      setOutfits([]);
      setPieces([]);
    }
  }, [user]);

  const activeItems = useMemo(() => items, [items]);
  const filteredItems = useMemo(() => items.filter((item) =>
    (category === "全部" || item.category === category) &&
    (subcategory === "全部" || item.subcategory === subcategory) &&
    (!onlyAdded.length || onlyAdded.includes(item.id)) &&
    item.name.toLowerCase().includes(query.trim().toLowerCase())), [items, category, subcategory, onlyAdded, query]);
  const picked = pieces.find((piece) => piece.id === selected);

  async function refresh() {
    if (!supabase) { const data = readLocal(); setItems(data.items); setOutfits(data.outfits); return; }
    setError("");
    const [garments, saved] = await Promise.all([
      supabase.from("garments").select("id,name,category,subcategory,image_path").order("created_at", { ascending: false }),
      supabase.from("outfits").select("id,name,pieces").order("created_at", { ascending: false }),
    ]);
    let garmentError = garments.error;
    let garmentRows: Partial<Item>[] = garments.data ?? [];
    if (garmentError && missingSubcategory(garmentError.message)) {
      supportsSubcategory = false;
      setSchemaReady(false);
      const fallback = await supabase.from("garments").select("id,name,category,image_path").order("created_at", { ascending: false });
      garmentError = fallback.error;
      garmentRows = fallback.data ?? [];
    }
    if (garmentError || saved.error) {
      setError(authErrorText(garmentError?.message || saved.error?.message || "读取失败"));
      return;
    }
    const withUrls = await Promise.all(
      garmentRows.map(async (item) => {
        const signed = await supabase.storage.from(bucket).createSignedUrl(item.image_path!, 60 * 60);
        return { ...item, category: item.category === "外套" ? "上衣" : item.category === "包袋" ? "配饰" : item.category, subcategory: (item as Partial<Item>).subcategory || (item.category === "外套" ? "外套" : item.category === "包袋" ? "包袋" : ""), image_url: signed.data?.signedUrl };
      }),
    );
    setItems(withUrls as Item[]);
    setOutfits((saved.data ?? []).map((row) => ({ id: row.id, name: row.name, pieces: row.pieces as Piece[] })));
  }

  function flash(text: string) {
    setMessage(text);
    window.setTimeout(() => setMessage(""), 2400);
  }

  function mark(next: Piece[]) {
    setPieces(next);
    setDirty(true);
  }

  function navigate(next: typeof tab) {
    if (tab === "board" && next !== "board" && dirty && !window.confirm("这套搭配还有未保存的修改。确定离开并放弃修改吗？")) return;
    if (tab === "board" && next !== "board") { setDirty(false); setEditingOutfit(null); setPieces([]); setSelected(""); }
    setTab(next);
  }

  function add(item: Item) {
    if (pieces.some((piece) => piece.id === item.id)) {
      setSelected(item.id);
      navigate("board");
      return;
    }
    const next = [...pieces, { id: item.id, x: 8 + (pieces.length % 2) * 43, y: 8 + (Math.floor(pieces.length / 2) % 3) * 27, w: 38 }];
    mark(next);
    setSelected(item.id);
    navigate("board");
  }

  function movePiece(id: string, x: number, y: number) {
    mark(pieces.map((piece) => (piece.id === id ? { ...piece, x: clamp(x, 0, 100 - piece.w), y: clamp(y, 0, 100 - piece.w * 0.8) } : piece)));
  }

  async function uploadClothing(file: File, name: string, category: string, subcategory = "") {
    if (!user) return;
    const photo = await preparePhoto(file);
    const id = crypto.randomUUID();
    if (!supabase) {
      const image = await dataUrl(photo);
      const data = readLocal();
      data.items.unshift({ id, name, category, subcategory, image_path: id, image_url: image });
      try { writeLocal(data); } catch { throw new Error("本机存储空间不足，请选择较小的图片或减少上传数量。"); }
      return id;
    }
    const path = `${user.id}/${id}.${photo.type === "image/png" ? "png" : photo.type === "image/webp" ? "webp" : "jpg"}`;
    const upload = await supabase.storage.from(bucket).upload(path, photo, { contentType: photo.type, upsert: false });
    if (upload.error) throw upload.error;
    let insert = await supabase.from("garments").insert(supportsSubcategory ? { id, owner: user.id, name, category, subcategory, image_path: path } : { id, owner: user.id, name, category, image_path: path });
    if (insert.error && missingSubcategory(insert.error.message)) {
      supportsSubcategory = false;
      insert = await supabase.from("garments").insert({ id, owner: user.id, name, category, image_path: path });
    }
    if (insert.error) {
      await supabase.storage.from(bucket).remove([path]);
      throw insert.error;
    }
    return id;
  }

  async function updateClothing(item: Item, name: string, category: string, subcategory: string, file: File | null) {
    if (!user) return;
    if (!supabase) {
      const data = readLocal();
      const row = data.items.find((candidate) => candidate.id === item.id);
      if (!row) throw new Error("没有找到这件衣物，请刷新页面重试。");
      const next = { ...row, name, category, subcategory, image_url: file ? await dataUrl(await preparePhoto(file)) : row.image_url };
      data.items = data.items.map((candidate) => candidate.id === item.id ? next : candidate);
      try { writeLocal(data); } catch { throw new Error("本机存储空间不足，修改未保存。"); }
      await refresh(); setEditingItem(null); setCategory("全部"); setSubcategory("全部"); setOnlyAdded([]); flash("衣物信息已更新");
      return;
    }
    let path = item.image_path;
    if (file) {
      const photo = await preparePhoto(file);
      path = `${user.id}/${crypto.randomUUID()}.${photo.type === "image/png" ? "png" : photo.type === "image/webp" ? "webp" : "jpg"}`;
      const uploaded = await supabase.storage.from(bucket).upload(path, photo, { contentType: photo.type });
      if (uploaded.error) throw uploaded.error;
    }
    let result = await supabase.from("garments").update(supportsSubcategory ? { name, category, subcategory, image_path: path } : { name, category, image_path: path }).eq("id", item.id);
    if (result.error && missingSubcategory(result.error.message)) {
      supportsSubcategory = false;
      result = await supabase.from("garments").update({ name, category, image_path: path }).eq("id", item.id);
    }
    if (result.error) {
      if (file) await supabase.storage.from(bucket).remove([path]);
      throw result.error;
    }
    if (file) await supabase.storage.from(bucket).remove([item.image_path]);
    await refresh();
    setEditingItem(null);
    setCategory("全部"); setSubcategory("全部"); setOnlyAdded([]);
    flash("衣物信息已更新");
  }

  async function saveOutfit(name: string) {
    if (!user || pieces.length === 0) return;
    if (!supabase) {
      const data = readLocal();
      const entry = { id: editingOutfit || crypto.randomUUID(), name, pieces: pieces.map((piece) => ({ ...piece })) };
      if (editingOutfit) data.outfits = data.outfits.map((outfit) => outfit.id === editingOutfit ? entry : outfit);
      else data.outfits.unshift(entry);
      try { writeLocal(data); } catch { throw new Error("本机存储空间不足，搭配未保存。"); }
      await refresh(); flash("穿搭已保存"); setDirty(false); setEditingOutfit(null); setTab("outfits");
      return;
    }
    const result = editingOutfit
      ? await supabase.from("outfits").update({ name, pieces }).eq("id", editingOutfit)
      : await supabase.from("outfits").insert({ owner: user.id, name, pieces });
    if (result.error) throw result.error;
    await refresh();
    flash("穿搭已保存");
    setDirty(false);
    setEditingOutfit(null);
    setTab("outfits");
  }

  async function deleteItem(item: Item): Promise<boolean> {
    if (outfits.some((outfit) => outfit.pieces.some((piece) => piece.id === item.id))) {
      setError("这件衣服已用于保存的穿搭，请先删除相关穿搭。");
      return false;
    }
    if (!supabase) {
      const data = readLocal(); data.items = data.items.filter((candidate) => candidate.id !== item.id);
      writeLocal(data); await refresh(); setPieces((current) => current.filter((piece) => piece.id !== item.id)); return true;
    }
    const result = await supabase.from("garments").delete().eq("id", item.id);
    if (result.error) {
      setError(authErrorText(result.error.message));
      return false;
    }
    await supabase.storage.from(bucket).remove([item.image_path]);
    setPieces((current) => current.filter((piece) => piece.id !== item.id));
    await refresh();
    return true;
  }

  async function deleteOutfit(outfit: Outfit) {
    if (!supabase) { const data = readLocal(); data.outfits = data.outfits.filter((row) => row.id !== outfit.id); writeLocal(data); await refresh(); return; }
    const result = await supabase.from("outfits").delete().eq("id", outfit.id);
    if (result.error) setError(authErrorText(result.error.message));
    await refresh();
  }

  if (!user) return <AuthScreen />;

  return (
    <main>
      {(message || error) && <div className={error ? "toast error" : "toast"}>{error || message}</div>}
      {!ready && <div className="local-banner">本机体验模式 · 衣物和穿搭保存在当前浏览器</div>}
      {ready && !schemaReady && <div className="local-banner">二级分类暂不可用；需更新线上数据库后才能保存具体分类。</div>}
      <header><b>衣序 <small>YIXU</small></b><span>让已有的衣服，拥有更多可能。</span><button className="ghost" onClick={() => navigate("me")}>我的</button></header>

      <nav className="tabs" aria-label="主导航">
        <button data-active={tab === "home"} onClick={() => navigate("home")}>首页</button>
        <button data-active={tab === "closet"} onClick={() => navigate("closet")}><Shirt size={18} />衣橱</button>
        <button data-active={tab === "board" || tab === "outfits"} onClick={() => navigate("outfits")}><Layers size={18} />穿搭</button>
        <button data-active={tab === "me"} onClick={() => navigate("me")}>我的</button>
      </nav>

      {tab === "home" && <>
        <section className="hero">
          <div><p>YOUR EVERYDAY EDIT</p><h1>衣服不必多，<br />喜欢就很好。</h1><span>重新发现衣橱里的老朋友，<br />给日常一点新的灵感。</span><button onClick={() => items.length ? navigate("board") : setUploadOpen(true)}>{items.length ? "搭一套新穿搭" : "上传第一件衣物"}<ArrowRight size={18} /></button></div>
          <div className="hero-preview">{items.length ? <><div className="preview-stack">{items.slice(0, 3).map((item) => <img key={item.id} src={item.image_url} alt={item.name} />)}</div><strong>衣橱里已有 {items.length} 件衣物</strong><button className="ghost" onClick={() => navigate("closet")}>去衣橱看看 →</button></> : <><Shirt size={42} /><h2>衣橱还空着</h2><p>上传第一件衣物，开始搭配日常。</p></>}</div>
        </section>
        {items.length > 0 && <section className="home-recent"><div className="section-title"><h2>衣橱里的新朋友</h2><button className="ghost" onClick={() => navigate("closet")}>查看全部 →</button></div><div className="grid">{items.slice(0,4).map((item) => <GarmentCard key={item.id} item={item} onOpen={() => setEditingItem(item)} onAdd={() => add(item)} />)}</div></section>}
        <WeatherCard />
      </>}

      {tab === "closet" && (
        <section className="closet">
          <div className="section-title"><div><p className="eyebrow">MY WARDROBE</p><h1>我的衣橱 <small>{items.length} 件</small></h1></div><button onClick={() => setUploadOpen(true)}><Plus size={18} />添加衣物</button></div>
          <div className="chips"><button data-active={category === "全部"} onClick={() => { setCategory("全部"); setSubcategory("全部"); setOnlyAdded([]); }}>全部</button>{cats.map((cat) => <button key={cat} data-active={category === cat} onClick={() => { setCategory(cat); setSubcategory("全部"); setOnlyAdded([]); }}>{cat}</button>)}</div>
          {schemaReady && (subcats[category] || []).length > 0 && <div className="chips secondary-chips"><button data-active={subcategory === "全部"} onClick={() => setSubcategory("全部")}>全部</button>{subcats[category].map((sub) => <button key={sub} data-active={subcategory === sub} onClick={() => setSubcategory(sub)}>{sub}</button>)}</div>}
          <label className="search"><Search size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索衣物名称" /></label>
          {onlyAdded.length > 0 && <div className="added-note">已保存 {onlyAdded.length} 件衣物 · 正在查看刚添加的衣物 <button className="ghost" onClick={() => setOnlyAdded([])}>查看全部</button></div>}
          {items.length === 0 ? (
            <div className="empty"><Shirt size={36} /><h3>快来上传第一件衣物吧</h3><p>整理好衣橱，就能开始搭配喜欢的日常。</p><button onClick={() => setUploadOpen(true)}>添加衣物</button></div>
          ) : filteredItems.length === 0 ? (
            <div className="empty"><Search size={32} /><h3>这里还没有找到衣物</h3><p>试试其他分类或名称，也可以上传新衣物。</p><button onClick={() => { setCategory("全部"); setSubcategory("全部"); setQuery(""); setOnlyAdded([]); }}>清空筛选</button></div>
          ) : (
            <div className="grid">
              {filteredItems.map((item) => <GarmentCard key={item.id} item={item} onOpen={() => setEditingItem(item)} onAdd={() => add(item)} />)}
            </div>
          )}
        </section>
      )}

      {tab === "board" && (
        <section className="editor">
          <aside>
            <h2>从衣橱挑选单品</h2>
            {items.length === 0 && <button onClick={() => setUploadOpen(true)}>先添加衣物</button>}
            {items.map((item) => (
              <button className="mini" key={item.id} onClick={() => add(item)}>
                <img src={item.image_url} alt={item.name} />
                <span>{item.name}</span>
              </button>
            ))}
          </aside>
          <div>
            <div className="board-head">
              <div><button className="ghost" onClick={() => navigate("outfits")}>← 返回穿搭</button><h2>{editingOutfit ? "编辑穿搭" : "新的穿搭灵感"}</h2></div>
              <button className="secondary" onClick={() => { if (!dirty || window.confirm("确定放弃当前修改，开始新搭配吗？")) { setPieces([]); setEditingOutfit(null); setDirty(false); } }}><Plus size={16} />新搭配</button>
            </div>
            <div className="board" ref={board} onPointerDown={(event) => { if (event.target === event.currentTarget) setSelected(""); }}>
              {pieces.length === 0 && <Empty title="从一件衣服开始" text="点左侧单品加入搭配板。" />}
              {pieces.map((piece) => {
                const item = activeItems.find((candidate) => candidate.id === piece.id);
                if (!item) return null;
                return (
                  <button
                    className={`piece ${selected === piece.id ? "selected" : ""}`}
                    key={piece.id}
                    style={{ left: `${piece.x}%`, top: `${piece.y}%`, width: `${piece.w}%` }}
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      setSelected(piece.id);
                      drag.current = { id: piece.id, px: event.clientX, py: event.clientY, x: piece.x, y: piece.y };
                      event.currentTarget.setPointerCapture(event.pointerId);
                    }}
                    onPointerMove={(event) => {
                      if (!drag.current || drag.current.id !== piece.id || !board.current) return;
                      const rect = board.current.getBoundingClientRect();
                      movePiece(piece.id, drag.current.x + ((event.clientX - drag.current.px) / rect.width) * 100, drag.current.y + ((event.clientY - drag.current.py) / rect.height) * 100);
                    }}
                    onPointerUp={() => { drag.current = null; }}
                  >
                    <img draggable={false} src={item.image_url} alt={item.name} />
                  </button>
                );
              })}
            </div>
            <div className="board-tools">
              {picked ? <div className="piece-tools"><label>调整大小 <input type="range" min="12" max="65" value={picked.w} onChange={(event) => mark(pieces.map((piece) => piece.id === selected ? { ...piece, w: Number(event.target.value) } : piece))} /></label><button className="secondary" onClick={() => { mark(pieces.filter((piece) => piece.id !== selected)); setSelected(""); }}><Trash2 size={16} />移除单品</button></div> : <span>点选单品后可以拖动和缩放</span>}
              <SaveOutfit key={editingOutfit || "new"} initialName={outfits.find((outfit) => outfit.id === editingOutfit)?.name || ""} disabled={pieces.length === 0} onSave={saveOutfit} />
            </div>
          </div>
        </section>
      )}

      {tab === "outfits" && (
        <section className="outfits">
          <div className="section-title"><div><p className="eyebrow">SAVED LOOKS</p><h1>我的穿搭本</h1></div><button onClick={() => navigate("board")}><Plus size={18} />新建搭配</button></div>
          {outfits.length === 0 ? <Empty title="还没有保存穿搭" text="从衣橱挑选单品，搭一套喜欢的日常。" /> : (
            <div className="grid">
              {outfits.map((outfit) => (
                <article className="outfit" key={outfit.id}>
                  <button className="look" onClick={() => { setPieces(outfit.pieces); setEditingOutfit(outfit.id); setDirty(false); setTab("board"); }}>
                    {outfit.pieces.map((piece) => {
                      const item = items.find((candidate) => candidate.id === piece.id);
                      return item ? <img key={piece.id} src={item.image_url} alt={item.name} style={{ left: `${piece.x}%`, top: `${piece.y}%`, width: `${piece.w}%` }} /> : null;
                    })}
                  </button>
                  <div><b>{outfit.name}</b><small>{outfit.pieces.length} 件单品 · 点击继续编辑</small></div>
                  <button className="icon" onClick={() => void deleteOutfit(outfit)}><Trash2 size={16} /></button>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
      {tab === "me" && <section className="closet me"><p className="eyebrow">YOUR SPACE</p><h1>我的衣序</h1><p>{user.email}</p><div className="stats"><span><b>{items.length}</b>件衣物</span><span><b>{outfits.length}</b>套搭配</span></div>{supabase && <button className="secondary" onClick={() => supabase.auth.signOut()}><LogOut size={16} />退出登录</button>}</section>}
      {uploadOpen && <UploadDialog allowSubcategory={schemaReady} initialCategory={category === "全部" ? "" : category} onClose={() => setUploadOpen(false)} onSave={async (entries, report) => {
        const saved: string[] = [];
        for (const entry of entries) {
          try { saved.push(await uploadClothing(entry.file, entry.name, entry.category, entry.subcategory) || ""); report(entry.file, "已保存"); }
          catch (e) { report(entry.file, e instanceof Error ? e.message : "上传失败，请重试"); }
        }
        if (saved.length) { await refresh(); setOnlyAdded(saved); setCategory("全部"); setSubcategory("全部"); setQuery(""); flash(`已保存 ${saved.length} 件衣物`); setTab("closet"); }
        return saved;
      }} />}
      {editingItem && <EditDialog allowSubcategory={schemaReady} item={editingItem} onClose={() => setEditingItem(null)} onSave={updateClothing} onDelete={deleteItem} onAdd={() => { const item = editingItem; setEditingItem(null); add(item); }} />}
    </main>
  );
}

function AuthScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function enterDemo() {
    if (!supabase) return;
    setEmail(demoEmail);
    setPassword(demoPassword);
    setBusy(true);
    setMsg("正在进入示例账号…");
    const login = await supabase.auth.signInWithPassword({ email: demoEmail, password: demoPassword });
    if (!login.error) {
      setBusy(false);
      return;
    }
    if (!login.error.message.toLowerCase().includes("invalid login credentials")) {
      setBusy(false);
      setMsg(authErrorText(login.error.message));
      return;
    }
    const signup = await supabase.auth.signUp({ email: demoEmail, password: demoPassword });
    if (signup.error) {
      setBusy(false);
      setMsg(authErrorText(signup.error.message));
      return;
    }
    const retry = await supabase.auth.signInWithPassword({ email: demoEmail, password: demoPassword });
    setBusy(false);
    if (retry.error) setMsg(authErrorText(retry.error.message));
  }

  async function submit(mode: "in" | "up") {
    if (!supabase) return;
    if (!email.trim() || !password) {
      setMsg("请先填写邮箱和密码。");
      return;
    }
    if (password.length < 6) {
      setMsg("密码至少需要 6 位。");
      return;
    }
    setBusy(true);
    setMsg("");
    const result = mode === "in"
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password });
    setBusy(false);
    if (result.error) setMsg(authErrorText(result.error.message));
    else if (mode === "up") setMsg("账号已创建。如果 Supabase 开启了邮箱确认，请先去邮箱点确认链接。");
  }

  return (
    <main className="auth">
      <section>
        <p>YIXU ONLINE</p>
        <h1>登录你的线上衣橱</h1>
        <input placeholder="邮箱" value={email} onChange={(event) => setEmail(event.target.value)} />
        <input placeholder="密码" type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
        <button onClick={() => void submit("in")} disabled={busy}>{busy ? <Loader2 className="spin" /> : <ArrowRight />}登录</button>
        <button className="secondary" onClick={() => void enterDemo()} disabled={busy}>{busy ? "进入中…" : "使用示例账号体验"}</button>
        <button className="ghost" onClick={() => void submit("up")} disabled={busy}>注册自己的账号</button>
        <small className="demo-hint">示例账号：demo@yixu.app / YixuDemo2026!</small>
        {msg && <span>{msg}</span>}
      </section>
    </main>
  );
}

function GarmentCard({ item, onOpen, onAdd }: { item: Item; onOpen: () => void; onAdd: () => void }) {
  return <article className="item"><button className="photo" onClick={onOpen}><img src={item.image_url} alt={item.name} /></button><div><b>{item.name}</b><small>{item.category}{item.subcategory ? ` / ${item.subcategory}` : ""}</small></div><button className="item-add" onClick={onAdd} aria-label={`将${item.name}加入搭配`}><Plus size={18} /></button></article>;
}

type Draft = { key: string; file: File; preview: string; name: string; category: string; subcategory: string; status: string };
function UploadDialog({ allowSubcategory, initialCategory, onClose, onSave }: { allowSubcategory: boolean; initialCategory: string; onClose: () => void; onSave: (entries: Draft[], report: (file: File, status: string) => void) => Promise<string[]> }) {
  const visibleSubcats = allowSubcategory ? subcats : {} as Record<string, string[]>;
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [uniform, setUniform] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  useEffect(() => () => draftsRef.current.forEach((draft) => URL.revokeObjectURL(draft.preview)), []);
  function addFiles(files: FileList | null) {
    if (!files) return;
    const all = Array.from(files);
    const valid = all.filter((file) => ["image/jpeg", "image/png", "image/webp"].includes(file.type) && file.size <= 12 * 1024 * 1024);
    if (valid.length !== all.length) setError(`${all.length - valid.length} 张图片格式或大小不符合要求，已跳过。`);
    setDrafts((current) => [...current, ...valid.map((file) => ({ key: crypto.randomUUID(), file, preview: URL.createObjectURL(file), name: file.name.replace(/\.[^.]+$/, "").slice(0, 60), category: initialCategory, subcategory: "", status: "" }))]);
  }
  function change(key: string, patch: Partial<Draft>) { setDrafts((current) => current.map((draft) => draft.key === key ? { ...draft, ...patch } : draft)); }
  async function save() {
    if (!drafts.length) { setError("请先选择衣物照片。"); return; }
    if (drafts.some((draft) => !draft.name.trim() || !draft.category)) { setError("请为每件衣物填写名称并确认类别。"); return; }
    setBusy(true); setError("");
    const saved = await onSave(drafts, (file, status) => setDrafts((current) => current.map((draft) => draft.file === file ? { ...draft, status } : draft)));
    setBusy(false);
    if (saved.length === drafts.length) onClose();
    else setDrafts((current) => current.filter((draft) => draft.status !== "已保存"));
  }
  return <div className="overlay" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}><section className="dialog upload-dialog" role="dialog" aria-modal="true" aria-label="添加衣物"><div className="dialog-head"><div><p className="eyebrow">ADD TO WARDROBE</p><h2>添加衣物</h2></div><button className="icon-button" onClick={onClose} disabled={busy} aria-label="关闭"><X /></button></div><div className="upload-zone"><ImagePlus size={34} /><h3>选一张或多张衣物照片</h3><p>随后逐件填写名称、手动确认类别。</p><div className="upload-actions"><label>从相册或设备选择<input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }} /></label><label><Camera size={17} />拍照上传<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }} /></label></div><small>支持 JPG、PNG、WebP，单张上限 12MB</small></div>{drafts.length > 0 && <><div className="batch-tools"><b>已选择 {drafts.length} 张</b><select aria-label="统一设置类别" value={uniform} onChange={(event) => setUniform(event.target.value)}><option value="">所选图片统一设置类别</option>{cats.map((cat) => <option key={cat}>{cat}</option>)}</select><button className="secondary" onClick={() => { if (uniform) setDrafts((current) => current.map((draft) => ({ ...draft, category: uniform, subcategory: "" }))); }}>应用到全部</button></div>{drafts.map((draft, index) => <div className="batch-card" key={draft.key}><img src={draft.preview} alt={`第 ${index + 1} 张衣物预览`} /><div><b>{index + 1} / {drafts.length}</b><label>名称<input value={draft.name} maxLength={60} onChange={(event) => change(draft.key, { name: event.target.value })} /></label><label>类别（必选）<select value={draft.category} onChange={(event) => change(draft.key, { category: event.target.value, subcategory: "" })}><option value="">请选择类别</option>{cats.map((cat) => <option key={cat}>{cat}</option>)}</select></label>{visibleSubcats[draft.category] && <label>具体分类（可选）<select value={draft.subcategory} onChange={(event) => change(draft.key, { subcategory: event.target.value })}><option value="">暂不选择</option>{visibleSubcats[draft.category].map((sub) => <option key={sub}>{sub}</option>)}</select></label>}{draft.status && <small className={draft.status === "已保存" ? "ok" : "error-text"}>{draft.status}</small>}<button className="text-button" onClick={() => { URL.revokeObjectURL(draft.preview); setDrafts((current) => current.filter((row) => row.key !== draft.key)); }}>移除这张</button></div></div>)}</>}{error && <p className="error-text" role="status">{error}</p>}<button className="primary-wide" disabled={busy} onClick={() => void save()}>{busy ? <><Loader2 className="spin" />保存中…</> : <><Check size={18} />保存衣物</>}</button></section></div>;
}

function EditDialog({ allowSubcategory, item, onClose, onSave, onDelete, onAdd }: { allowSubcategory: boolean; item: Item; onClose: () => void; onSave: (item: Item, name: string, category: string, subcategory: string, file: File | null) => Promise<void>; onDelete: (item: Item) => Promise<boolean>; onAdd: () => void }) {
  const visibleSubcats = allowSubcategory ? subcats : {} as Record<string, string[]>;
  const [name, setName] = useState(item.name);
  const [category, setCategory] = useState(item.category === "外套" ? "上衣" : item.category === "包袋" ? "配饰" : item.category);
  const [subcategory, setSubcategory] = useState(item.subcategory || (item.category === "外套" ? "外套" : item.category === "包袋" ? "包袋" : ""));
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState(item.image_url);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { if (!file) return; const next = URL.createObjectURL(file); setPreview(next); return () => URL.revokeObjectURL(next); }, [file]);
  async function save() { if (!name.trim() || !category) { setError("请填写名称和类别。"); return; } setBusy(true); try { await onSave(item, name.trim(), category, subcategory, file); } catch (e) { setError(e instanceof Error ? e.message : "保存失败，请重试"); } finally { setBusy(false); } }
  return <div className="overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="dialog" role="dialog" aria-modal="true" aria-label="编辑衣物"><div className="dialog-head"><h2>编辑衣物</h2><button className="icon-button" onClick={onClose} aria-label="关闭"><X /></button></div><div className="edit-photo"><img src={preview} alt={name} /></div><label className="field">更换图片<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { const next = event.target.files?.[0] || null; if (next && next.size > 12 * 1024 * 1024) { setError("单张图片不能超过 12MB。"); return; } setFile(next); }} /></label><label className="field">名称<input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} /></label><label className="field">类别<select value={category} onChange={(event) => { setCategory(event.target.value); setSubcategory(""); }}>{cats.map((cat) => <option key={cat}>{cat}</option>)}</select></label>{visibleSubcats[category] && <label className="field">具体分类（可选）<select value={subcategory} onChange={(event) => setSubcategory(event.target.value)}><option value="">暂不选择</option>{visibleSubcats[category].map((sub) => <option key={sub}>{sub}</option>)}</select></label>}{error && <p className="error-text" role="status">{error}</p>}<button className="primary-wide" disabled={busy} onClick={() => void save()}>{busy ? "保存中…" : "保存修改"}</button><div className="dialog-actions"><button className="secondary" onClick={onAdd}>加入搭配</button><button className="danger" onClick={() => { if (window.confirm(`确定删除“${item.name}”吗？`)) void onDelete(item).then((removed) => { if (removed) onClose(); }); }}><Trash2 size={16} />删除衣物</button></div></section></div>;
}

function SaveOutfit({ disabled, initialName, onSave }: { disabled: boolean; initialName: string; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState(initialName);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onSave(name.trim());
      setName("");
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败，请重试");
    } finally {
      setBusy(false);
    }
  }
  return <div className="save"><input placeholder="给这套穿搭起个名字" value={name} onChange={(event) => setName(event.target.value)} maxLength={60} /><button disabled={disabled || busy || !name.trim()} onClick={() => void submit()}>{busy ? "保存中" : initialName ? "保存修改" : "保存穿搭"}</button>{error && <small className="error-text">{error}</small>}</div>;
}

function Empty({ title, text }: { title: string; text: string }) {
  return <div className="empty"><Shirt size={34} /><h3>{title}</h3><p>{text}</p></div>;
}

function SetupScreen() {
  return (
    <main className="auth">
      <section>
        <p>YIXU ONLINE</p>
        <h1>等待 Supabase 配置</h1>
        <span>注册 Supabase 后，把项目 URL 和 anon key 填到 Vercel 环境变量里，线上版就能连接数据库和图片存储。</span>
      </section>
    </main>
  );
}

function authErrorText(message: string) {
  const lower = message.toLowerCase();
  if (lower.includes("anonymous sign-ins")) return "请填写邮箱和密码后再注册或登录。";
  if (lower.includes("invalid login credentials")) return "邮箱或密码不正确。";
  if (lower.includes("jwt issued at future")) return "登录状态时间不同步，请退出后重新登录；如果还出现，请把设备时间设置为自动同步。";
  if (lower.includes("email not confirmed")) return "邮箱还没有确认，请先去邮箱点击 Supabase 的确认链接。";
  if (lower.includes("password")) return "密码不符合要求，请换一个更长、更难猜的密码。";
  if (lower.includes("email")) return "邮箱格式不正确，或这个邮箱暂时不能注册。";
  return message;
}

async function preparePhoto(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("请选择 JPG、PNG 或 WebP 图片。");
  if (file.size <= 1200 * 1024) return file;
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("照片无法读取"));
      img.src = objectUrl;
    });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("浏览器无法处理这张照片");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob) throw new Error("照片压缩失败");
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { message: string }> {
  state = { message: "" };

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : "页面加载失败，请刷新后重试。" };
  }

  render() {
    if (this.state.message) {
      return (
        <main className="auth">
          <section>
            <p>YIXU ONLINE</p>
            <h1>页面加载失败</h1>
            <span>{this.state.message}</span>
            <button onClick={() => window.location.reload()}>刷新页面</button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById("root")!).render(<ErrorBoundary><App /></ErrorBoundary>);
