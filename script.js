import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  setDoc,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDMnk2RYsvUOFCca_DwvWwsFM2j5biXXVU",
  authDomain: "gen-lang-client-0913522699.firebaseapp.com",
  projectId: "gen-lang-client-0913522699",
  storageBucket: "gen-lang-client-0913522699.firebasestorage.app",
  messagingSenderId: "699625275597"
};
const DATABASE_ID = "ai-studio-android-cedricin-700652b7-30ae-47fb-95ef-4604ecbdf57b";

const ALLOWED_EMAILS = [
  "cedricishimwe000@gmail.com",
  "cedricishimwe00645@gmail.com"
];

const MAX_CONTENT_LEN = 650000;
const MAX_MEDIA_LEN = 550000;
const MAX_COMBINED_LEN = 780000;
const MAX_AVATAR_LEN = 350000;
const MAX_CLOUD_VIDEO_BYTES = 390000;

const IMAGE_PREFIX = "[[IMAGE:";
const IMAGE_SUFFIX = "]]";
const VIDEO_PREFIX = "[[VIDEO:";
const VIDEO_SUFFIX = "]]";
const HEADING_PREFIX = "## ";

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app, DATABASE_ID);
const googleProvider = new GoogleAuthProvider();

const defaultConfig = {
  siteTitle: "CEDRICINFO.NET",
  siteBio: "Ikoranabuhanga, udushya n'amashusho agezweho.",
  adminName: "Cedric",
  adminRole: "Founder & Admin",
  adminAvatarUrl: "",
  aiAssistantEnabled: true,
  videosEnabled: true,
  showPlaceholders: true,
  bilingualLabels: true
};

let state = {
  config: { ...defaultConfig },
  posts: []
};
let currentUser = null;
let activeTab = "HOME";
let adminTab = "posts";
let footerTaps = [];

function isVerifiedFounder(user) {
  return (
    !!user &&
    user.emailVerified === true &&
    ALLOWED_EMAILS.includes((user.email || "").trim().toLowerCase())
  );
}

function showToast(msg) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => toast.classList.remove("show"), 3000);
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined) continue;
    if (k === "class") node.className = v;
    else if (k === "style") node.setAttribute("style", v);
    else if (k.startsWith("on") && typeof v === "function") {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else {
      node.setAttribute(k, String(v));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function safeMediaUrl(url) {
  const s = (url || "").trim();
  if (
    s.startsWith("https://") ||
    s.startsWith("http://") ||
    s.startsWith("data:image/") ||
    s.startsWith("data:video/")
  ) {
    return s;
  }
  return "";
}

function getYouTubeId(url) {
  const s = (url || "").trim();
  const m = s.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}

function buildVideoPlayerNode(rawUrl) {
  const media = safeMediaUrl(rawUrl);
  const wrap = el("div", { style: "width:100%;" });
  if (!media) return wrap;

  const ytId = getYouTubeId(media);
  if (ytId) {
    wrap.appendChild(
      el("iframe", {
        src: `https://www.youtube.com/embed/${ytId}`,
        title: "YouTube video",
        allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture",
        allowfullscreen: "true",
        style: "width:100%;height:260px;border:0;border-radius:18px;background:#000;"
      })
    );
    return wrap;
  }

  if (media.startsWith("data:video/") || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(media)) {
    wrap.appendChild(
      el("video", { class: "reader-video", controls: "true", playsinline: "true", src: media })
    );
    return wrap;
  }

  wrap.appendChild(
    el("a", { href: media, target: "_blank", rel: "noopener noreferrer", class: "btn btn-primary" }, "Fungura Link ya Video ↗")
  );
  return wrap;
}

function toMillis(ts) {
  if (!ts) return Date.now();
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts === "number") return ts;
  return Date.now();
}

function serializeBlocks(blocks) {
  return blocks
    .map((b) => {
      if (b.type === "heading") {
        const t = (b.value || "").trim();
        return t ? HEADING_PREFIX + t : null;
      }
      if (b.type === "image") {
        const u = safeMediaUrl(b.value);
        return u ? IMAGE_PREFIX + u + IMAGE_SUFFIX : null;
      }
      if (b.type === "video") {
        const u = safeMediaUrl(b.value);
        return u ? VIDEO_PREFIX + u + VIDEO_SUFFIX : null;
      }
      const t = (b.value || "").trim();
      return t || null;
    })
    .filter(Boolean)
    .join("\n");
}

function parseBlocks(raw) {
  if (!raw) return [];
  const out = [];
  let buf = [];
  const flush = () => {
    const text = buf.join("\n").trim();
    if (text) out.push({ type: "paragraph", value: text });
    buf = [];
  };
  for (const line of String(raw).split(/\r?\n/)) {
    const t = line.trim();
    if (t.startsWith(IMAGE_PREFIX) && t.endsWith(IMAGE_SUFFIX)) {
      flush();
      const src = safeMediaUrl(t.slice(IMAGE_PREFIX.length, -IMAGE_SUFFIX.length));
      if (src) out.push({ type: "image", value: src });
    } else if (t.startsWith(VIDEO_PREFIX) && t.endsWith(VIDEO_SUFFIX)) {
      flush();
      const src = safeMediaUrl(t.slice(VIDEO_PREFIX.length, -VIDEO_SUFFIX.length));
      if (src) out.push({ type: "video", value: src });
    } else if (t.startsWith(HEADING_PREFIX)) {
      flush();
      const h = t.slice(HEADING_PREFIX.length).trim();
      if (h) out.push({ type: "heading", value: h });
    } else if (!t) {
      flush();
    } else {
      buf.push(line);
    }
  }
  flush();
  return out;
}

function extractExcerpt(raw) {
  return parseBlocks(raw)
    .filter((b) => b.type !== "image" && b.type !== "video")
    .map((b) => b.value)
    .join(" ");
}

function compressImageFile(file, maxDim = 720, quality = 0.72, maxChars = 110000) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        let q = quality;
        let data = canvas.toDataURL("image/jpeg", q);
        while (data.length > maxChars && q > 0.35) {
          q -= 0.1;
          data = canvas.toDataURL("image/jpeg", q);
        }
        resolve(data.length <= maxChars ? data : "");
      };
      img.onerror = () => resolve("");
      img.src = reader.result;
    };
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
}

function readSmallVideoAsDataUri(file) {
  return new Promise((resolve) => {
    if (file.size > MAX_CLOUD_VIDEO_BYTES) {
      resolve(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || "");
      resolve(res.length <= MAX_MEDIA_LEN ? res : null);
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

function visibleTabs() {
  const tabs = [
    { id: "HOME", rw: "Ahabanza", en: "Home", icon: "⌂" },
    { id: "TECH", rw: "Ikoranabuhanga", en: "Tech", icon: "⌘" }
  ];
  if (state.config.videosEnabled) {
    tabs.push({ id: "VIDEOS", rw: "Amashusho", en: "Videos", icon: "▶" });
  }
  tabs.push({ id: "ABOUT", rw: "Ibyerekeye", en: "About", icon: "◉" });
  return tabs;
}

function tabLabel(tab) {
  return state.config.bilingualLabels ? `${tab.rw} / ${tab.en}` : tab.en;
}

function renderFooter() {
  return el(
    "footer",
    {
      id: "secretFooter",
      onClick: () => {
        const now = Date.now();
        footerTaps = footerTaps.filter((t) => now - t < 2500);
        footerTaps.push(now);
        if (footerTaps.length >= 5) {
          footerTaps = [];
          if (isVerifiedFounder(currentUser)) {
            openAdminPanel();
          } else {
            document.getElementById("authError").style.display = "none";
            document.getElementById("authOverlay").classList.add("open");
          }
        }
      }
    },
    `${state.config.siteTitle}  •  2026`
  );
}

function placeholderGrid(count = 2) {
  if (!state.config.showPlaceholders) return el("div");
  const grid = el("div", { class: "placeholder-grid" });
  for (let i = 0; i < count; i++) {
    grid.appendChild(
      el("div", { class: "glass mirror-card" }, [
        el("div", { class: "mirror-dot" }),
        el("div", { style: "display:flex;flex-direction:column;gap:8px;" }, [
          el("div", { class: "mirror-line" }),
          el("div", { class: "mirror-line short" })
        ])
      ])
    );
  }
  return grid;
}

function postCard(post) {
  const card = el("article", {
    class: "glass post-card" + (post.featured ? " glass-accent" : ""),
    onClick: () => openReader(post)
  });

  const src = safeMediaUrl(post.mediaUrl);
  if (post.type === "VIDEO") {
    const ytId = getYouTubeId(src);
    if (ytId) {
      card.appendChild(
        el("div", { style: "position:relative;height:190px;background:#000;overflow:hidden;" }, [
          el("img", { src: `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`, alt: post.title, style: "width:100%;height:100%;object-fit:cover;opacity:0.85;" }),
          el("div", { style: "position:absolute;inset:0;display:grid;place-items:center;" }, el("div", { class: "play-circle" }, "▶"))
        ])
      );
    } else {
      card.appendChild(el("div", { class: "video-thumb" }, el("div", { class: "play-circle" }, "▶")));
    }
  } else if (src) {
    card.appendChild(el("img", { src, alt: post.title }));
  }

  const excerpt = extractExcerpt(post.content);
  card.appendChild(
    el("div", { class: "post-body" }, [
      el("div", { class: "row space-between" }, [
        el("span", { class: "badge" }, post.type === "VIDEO" ? "VIDEO" : (post.tag || post.type)),
        el("span", { style: "font-size:11px;color:var(--muted);" }, new Date(post.displayMillis).toLocaleDateString())
      ]),
      el("h3", {}, post.title),
      excerpt ? el("p", {}, excerpt.slice(0, 150) + (excerpt.length > 150 ? "…" : "")) : null
    ])
  );
  return card;
}

function render() {
  const tabs = visibleTabs();
  if (!tabs.some((t) => t.id === activeTab)) activeTab = "HOME";
  const currentTab = tabs.find((t) => t.id === activeTab);

  document.getElementById("headerTitle").textContent = state.config.siteTitle;
  document.getElementById("headerSubtitle").textContent = tabLabel(currentTab);
  document.getElementById("aiFab").style.display = state.config.aiAssistantEnabled ? "inline-flex" : "none";

  const nav = document.getElementById("bottomNav");
  nav.innerHTML = "";
  nav.style.gridTemplateColumns = `repeat(${tabs.length}, 1fr)`;
  for (const t of tabs) {
    nav.appendChild(
      el(
        "button",
        {
          type: "button",
          class: "nav-btn" + (t.id === activeTab ? " active" : ""),
          onClick: () => { activeTab = t.id; render(); }
        },
        [
          el("span", { style: "font-size:16px;" }, t.icon),
          el("span", {}, state.config.bilingualLabels ? t.rw : t.en)
        ]
      )
    );
  }

  const main = document.getElementById("appMain");
  main.innerHTML = "";

  if (activeTab === "HOME") {
    main.appendChild(
      el("section", { class: "glass glass-accent hero" }, [
        el("span", { class: "badge" }, state.config.bilingualLabels ? "IKORANABUHANGA / TECH HUB" : "TECH HUB"),
        el("h1", {}, state.config.siteTitle),
        el("p", {}, state.config.siteBio),
        el("div", { class: "row" }, [
          el("button", { class: "btn-primary", type: "button", onClick: () => { activeTab = "TECH"; render(); } },
            state.config.bilingualLabels ? "Ikoranabuhanga" : "Explore"
          ),
          state.config.videosEnabled
            ? el("button", { class: "btn-ghost", type: "button", onClick: () => { activeTab = "VIDEOS"; render(); } },
                state.config.bilingualLabels ? "▶ Amashusho" : "▶ Videos"
              )
            : null,
          state.config.aiAssistantEnabled
            ? el("button", { class: "btn-ghost", type: "button", onClick: () => document.getElementById("aiOverlay").classList.add("open") }, "✦ AI")
            : null
        ])
      ])
    );
    main.appendChild(el("h2", { class: "section-title" }, state.config.bilingualLabels ? "Ahabanza / Featured" : "Featured"));
    if (state.posts.length === 0) main.appendChild(placeholderGrid(3));
    else state.posts.slice(0, 6).forEach((p) => main.appendChild(postCard(p)));
  } else if (activeTab === "TECH") {
    main.appendChild(el("h2", { class: "section-title" }, state.config.bilingualLabels ? "Ikoranabuhanga / Tech" : "Tech"));
    const items = state.posts.filter((p) => p.type !== "VIDEO");
    if (items.length === 0) main.appendChild(placeholderGrid(3));
    else items.forEach((p) => main.appendChild(postCard(p)));
  } else if (activeTab === "VIDEOS") {
    main.appendChild(el("h2", { class: "section-title" }, state.config.bilingualLabels ? "Amashusho / Videos" : "Videos"));
    const items = state.posts.filter((p) => p.type === "VIDEO");
    if (items.length === 0) main.appendChild(placeholderGrid(2));
    else items.forEach((p) => main.appendChild(postCard(p)));
  } else if (activeTab === "ABOUT") {
    main.appendChild(el("h2", { class: "section-title" }, state.config.bilingualLabels ? "Ibyerekeye / About" : "About"));
    const avatarSrc = safeMediaUrl(state.config.adminAvatarUrl);
    const avatarNode = avatarSrc
      ? el("img", { src: avatarSrc, alt: state.config.adminName, class: "avatar" })
      : el("div", { class: "avatar" }, (state.config.adminName || "C").charAt(0).toUpperCase());

    main.appendChild(
      el("section", { class: "glass glass-accent profile-card" }, [
        avatarNode,
        el("h2", {}, state.config.adminName),
        el("span", { class: "badge" }, state.config.adminRole),
        el("p", { style: "color:var(--muted);max-width:440px;" }, state.config.siteBio)
      ])
    );
  }

  main.appendChild(renderFooter());
}

function openReader(post) {
  const box = document.getElementById("readerContent");
  box.innerHTML = "";
  box.appendChild(
    el("div", { class: "row space-between" }, [
      el("span", { class: "badge" }, post.tag || post.type),
      el("button", { class: "btn-ghost", type: "button", onClick: () => document.getElementById("readerOverlay").classList.remove("open") }, "✕")
    ])
  );

  const media = safeMediaUrl(post.mediaUrl);
  if (post.type === "VIDEO" && media) {
    box.appendChild(buildVideoPlayerNode(media));
  } else if (media) {
    box.appendChild(el("img", { src: media, alt: post.title, class: "reader-image" }));
  }

  box.appendChild(el("h2", { style: "font-size:24px;" }, post.title));
  box.appendChild(el("div", { style: "font-size:12px;color:var(--muted);" }, new Date(post.displayMillis).toLocaleDateString()));

  if (post.type === "ARTICLE") {
    for (const b of parseBlocks(post.content)) {
      if (b.type === "heading") box.appendChild(el("div", { class: "reader-heading" }, b.value));
      else if (b.type === "image") box.appendChild(el("img", { src: b.value, alt: post.title, class: "reader-image" }));
      else if (b.type === "video") box.appendChild(buildVideoPlayerNode(b.value));
      else box.appendChild(el("p", { class: "reader-paragraph" }, b.value));
    }
  } else if (post.content) {
    box.appendChild(el("p", { class: "reader-paragraph" }, post.content));
  }

  document.getElementById("readerOverlay").classList.add("open");
}

function openAdminPanel() {
  document.getElementById("adminOverlay").classList.add("open");
  renderAdminBody();
}

async function saveSiteConfigToCloud(nextConfig, msg) {
  if (!isVerifiedFounder(currentUser)) return showToast("Injira na Google ya Founder mbere.");
  const payload = {
    siteTitle: (nextConfig.siteTitle || "CEDRICINFO.NET").trim().slice(0, 80),
    siteBio: (nextConfig.siteBio || "").trim().slice(0, 400),
    adminName: (nextConfig.adminName || "Cedric").trim().slice(0, 80),
    adminRole: (nextConfig.adminRole || "Founder & Admin").trim().slice(0, 80),
    adminAvatarUrl: (nextConfig.adminAvatarUrl || "").trim().slice(0, MAX_AVATAR_LEN),
    aiAssistantEnabled: !!nextConfig.aiAssistantEnabled,
    videosEnabled: !!nextConfig.videosEnabled,
    showPlaceholders: !!nextConfig.showPlaceholders,
    bilingualLabels: !!nextConfig.bilingualLabels,
    updatedAt: serverTimestamp()
  };
  try {
    await setDoc(doc(db, "config", "site"), payload);
    showToast(msg);
  } catch (err) {
    showToast(err.message || "Byanze kubika.");
  }
}

function renderAdminBody() {
  document.getElementById("adminTabs").querySelectorAll("button").forEach((btn) => {
    btn.className = btn.dataset.adminTab === adminTab ? "btn-primary" : "btn-ghost";
  });

  const body = document.getElementById("adminBody");
  body.innerHTML = "";

  if (adminTab === "posts") {
    body.appendChild(
      el("div", { class: "row" }, [
        el("button", { class: "btn-primary", type: "button", onClick: () => renderPostEditor(null, "ARTICLE") }, "+ Inkuru / Article"),
        el("button", { class: "btn-primary", type: "button", onClick: () => renderPostEditor(null, "VIDEO") }, "+ Video / Amashusho"),
        el("button", { class: "btn-ghost", type: "button", onClick: () => renderPostEditor(null, "PHOTO") }, "+ Ifoto / Photo")
      ])
    );

    if (state.posts.length === 0) {
      body.appendChild(el("p", { class: "muted-text", style: "margin-top:8px;" }, "Hitamo Inkuru, Video, cyangwa Ifoto — irahita iba public kw'isi yose."));
    } else {
      state.posts.forEach((p) => {
        body.appendChild(
          el("div", { class: "block-item" }, [
            el("div", { class: "row space-between" }, [
              el("div", {}, [
                el("span", { class: "badge" }, p.type),
                el("div", { style: "font-weight:700;margin-top:4px;" }, p.title)
              ]),
              el("div", { class: "row" }, [
                el("button", { class: "btn-ghost", type: "button", onClick: () => renderPostEditor(p, p.type) }, "Edit"),
                el("button", {
                  class: "btn-danger", type: "button",
                  onClick: async () => {
                    try {
                      await deleteDoc(doc(db, "posts", p.id));
                      showToast("Byasibwe live!");
                    } catch (err) {
                      showToast(err.message || "Byanze gusiba.");
                    }
                  }
                }, "Delete")
              ])
            ])
          ])
        );
      });
    }
  } else if (adminTab === "profile") {
    const currentAvatar = state.config.adminAvatarUrl || "";
    const titleIn = el("input", { value: state.config.siteTitle });
    const bioIn = el("textarea", {}, state.config.siteBio);
    const nameIn = el("input", { value: state.config.adminName });
    const roleIn = el("input", { value: state.config.adminRole });
    const avatarUrlIn = el("input", { value: currentAvatar.startsWith("data:") ? "" : currentAvatar, placeholder: "https://..." });
    const avatarFile = el("input", { type: "file", accept: "image/*" });
    let pendingAvatar = currentAvatar;

    avatarFile.addEventListener("change", async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const data = await compressImageFile(f, 420, 0.78, MAX_AVATAR_LEN);
      if (data) {
        pendingAvatar = data;
        showToast("Ifoto yateguwe");
      } else {
        showToast("Ifoto ni nini cyane, koresha URL.");
      }
    });

    body.append(
      el("div", {}, [el("label", {}, "Site Title"), titleIn]),
      el("div", {}, [el("label", {}, "Bio"), bioIn]),
      el("div", {}, [el("label", {}, "Admin Name"), nameIn]),
      el("div", {}, [el("label", {}, "Role"), roleIn]),
      el("div", {}, [el("label", {}, "Upload Avatar Photo"), avatarFile]),
      el("div", {}, [el("label", {}, "Cyangwa Avatar URL"), avatarUrlIn]),
      el("button", {
        class: "btn-primary", type: "button",
        onClick: () => saveSiteConfigToCloud({
          ...state.config,
          siteTitle: titleIn.value,
          siteBio: bioIn.value,
          adminName: nameIn.value,
          adminRole: roleIn.value,
          adminAvatarUrl: avatarUrlIn.value.trim() || pendingAvatar
        }, "Profile iri live!")
      }, "Publish Changes")
    );
  } else if (adminTab === "features") {
    const toggles = [
      ["aiAssistantEnabled", "Cedric AI Assistant"],
      ["videosEnabled", "Amashusho / Videos Tab"],
      ["showPlaceholders", "Glass Placeholder Cards"],
      ["bilingualLabels", "Bilingual Labels (RW / EN)"]
    ];
    for (const [key, label] of toggles) {
      const cb = el("input", { type: "checkbox", style: "width:auto;" });
      cb.checked = !!state.config[key];
      cb.addEventListener("change", () => {
        saveSiteConfigToCloud({ ...state.config, [key]: cb.checked }, "Saved live!");
      });
      body.appendChild(el("div", { class: "block-item row space-between" }, [el("span", {}, label), cb]));
    }
  }
}

function renderPostEditor(existing, forcedType) {
  let type = forcedType || (existing ? existing.type : "ARTICLE");
  let mediaUrl = existing ? (existing.mediaUrl || "") : "";
  let blocks = existing && existing.type === "ARTICLE"
    ? parseBlocks(existing.content)
    : [{ type: "paragraph", value: "" }];
  if (blocks.length === 0) blocks = [{ type: "paragraph", value: "" }];

  const body = document.getElementById("adminBody");
  body.innerHTML = "";

  const typeSel = el("select", {}, [
    el("option", { value: "ARTICLE" }, "Inkuru / Article"),
    el("option", { value: "VIDEO" }, "Video / Amashusho"),
    el("option", { value: "PHOTO" }, "Ifoto / Photo")
  ]);
  typeSel.value = type;

  const titleIn = el("input", { value: existing ? existing.title : "", placeholder: type === "VIDEO" ? "Izina rya Video" : "Umutwe w'inkuru / Title" });
  const tagIn = el("input", { value: existing ? existing.tag : (type === "VIDEO" ? "Videos" : "Tech"), placeholder: "Tag (AI, Tech, Videos)" });
  const featuredCb = el("input", { type: "checkbox", style: "width:auto;" });
  featuredCb.checked = !!(existing && existing.featured);

  const simpleContent = el("textarea", { placeholder: "Ibisobanuro..." }, existing && type !== "ARTICLE" ? existing.content : "");
  const dynamicArea = el("div", { style: "display:flex;flex-direction:column;gap:12px;" });
  const mediaStatus = el("div", { style: "font-size:12px;color:var(--accent);" });
  const videoPreviewBox = el("div");

  function updateVideoPreview() {
    videoPreviewBox.innerHTML = "";
    if (safeMediaUrl(mediaUrl)) videoPreviewBox.appendChild(buildVideoPlayerNode(mediaUrl));
  }

  function renderDynamic() {
    dynamicArea.innerHTML = "";
    if (type === "VIDEO") {
      const urlIn = el("input", { value: mediaUrl.startsWith("data:") ? "" : mediaUrl, placeholder: "YouTube link cyangwa MP4 URL..." });
      urlIn.addEventListener("input", () => { mediaUrl = urlIn.value.trim(); updateVideoPreview(); });
      const fileIn = el("input", { type: "file", accept: "video/*" });
      fileIn.addEventListener("change", async (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        const dataUri = await readSmallVideoAsDataUri(f);
        if (dataUri) {
          mediaUrl = dataUri;
          mediaStatus.textContent = `Video nto (${Math.round(f.size / 1024)} KB) iteguye kujya public kuri bose!`;
          updateVideoPreview();
        } else {
          mediaStatus.textContent = `Iyi video ni nini (${Math.round(f.size / 1024)} KB > 390 KB). Yishyire kuri YouTube cyangwa host y'amashusho hanyuma ushyiremo link hejuru kugira ngo isi yose iyirebe.`;
        }
      });
      updateVideoPreview();
      dynamicArea.append(
        el("div", {}, [el("label", {}, "Hitamo agavideo gato (≤ 390 KB)"), fileIn]),
        mediaStatus,
        el("div", {}, [el("label", {}, "Cyangwa YouTube / MP4 Link (Public)"), urlIn]),
        videoPreviewBox,
        el("div", {}, [el("label", {}, "Ibisobanuro bya Video"), simpleContent])
      );
    } else {
      const coverUrl = el("input", { value: mediaUrl.startsWith("data:") ? "" : mediaUrl, placeholder: "Cover Image URL..." });
      coverUrl.addEventListener("input", () => { mediaUrl = coverUrl.value.trim(); });
      const coverFile = el("input", { type: "file", accept: "image/*" });
      coverFile.addEventListener("change", async (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        const data = await compressImageFile(f, 720, 0.72, 220000);
        if (data) {
          mediaUrl = data;
          mediaStatus.textContent = "Ifoto nkuru yateguwe.";
        } else {
          mediaStatus.textContent = "Ifoto ni nini cyane, koresha URL.";
        }
      });
      dynamicArea.append(
        el("div", {}, [el("label", {}, "Ifoto nkuru (Cover file)"), coverFile]),
        mediaStatus,
        el("div", {}, [el("label", {}, "Cyangwa Cover URL"), coverUrl])
      );

      if (type === "PHOTO") {
        dynamicArea.appendChild(el("div", {}, [el("label", {}, "Ibisobanuro by'ifoto"), simpleContent]));
      } else {
        const blocksBox = el("div", { style: "display:flex;flex-direction:column;gap:10px;" });
        const renderBlocks = () => {
          blocksBox.innerHTML = "";
          blocks.forEach((b, idx) => {
            const card = el("div", { class: "block-item" });
            const label =
              b.type === "heading" ? "Heading" :
              b.type === "image" ? "Inline Photo" :
              b.type === "video" ? "Inline Video" : "Paragraph";

            card.appendChild(
              el("div", { class: "row space-between" }, [
                el("span", { class: "badge" }, label),
                el("div", { class: "row" }, [
                  el("button", { type: "button", class: "btn-ghost", onClick: () => { if (idx > 0) { [blocks[idx - 1], blocks[idx]] = [blocks[idx], blocks[idx - 1]]; renderBlocks(); } } }, "↑"),
                  el("button", { type: "button", class: "btn-ghost", onClick: () => { if (idx < blocks.length - 1) { [blocks[idx + 1], blocks[idx]] = [blocks[idx], blocks[idx + 1]]; renderBlocks(); } } }, "↓"),
                  el("button", { type: "button", class: "btn-danger", onClick: () => { blocks.splice(idx, 1); renderBlocks(); } }, "✕")
                ])
              ])
            );
            if (b.type === "heading") {
              const inp = el("input", { value: b.value, placeholder: "Umutwe muto..." });
              inp.addEventListener("input", () => { b.value = inp.value; });
              card.appendChild(inp);
            } else if (b.type === "image") {
              if (safeMediaUrl(b.value)) card.appendChild(el("img", { src: safeMediaUrl(b.value), alt: "Inline photo" }));
              const inp = el("input", { value: (b.value || "").startsWith("data:") ? "" : b.value, placeholder: "Image URL..." });
              inp.addEventListener("input", () => { b.value = inp.value.trim(); });
              card.appendChild(inp);
            } else if (b.type === "video") {
              if (safeMediaUrl(b.value)) card.appendChild(buildVideoPlayerNode(b.value));
              const inp = el("input", { value: b.value, placeholder: "YouTube cyangwa MP4 URL..." });
              inp.addEventListener("input", () => { b.value = inp.value.trim(); });
              card.appendChild(inp);
            } else {
              const ta = el("textarea", { placeholder: "Andika igika..." }, b.value);
              ta.addEventListener("input", () => { b.value = ta.value; });
              card.appendChild(ta);
            }
            blocksBox.appendChild(card);
          });
        };
        renderBlocks();

        const inlinePhotoInput = el("input", { type: "file", accept: "image/*", style: "display:none;" });
        inlinePhotoInput.addEventListener("change", async (e) => {
          const f = e.target.files && e.target.files[0];
          if (f) {
            const dataUri = await compressImageFile(f, 700, 0.7, 110000);
            if (dataUri) {
              blocks.push({ type: "image", value: dataUri });
              renderBlocks();
            } else {
              showToast("Ifoto ni nini cyane, koresha URL.");
            }
          }
          inlinePhotoInput.value = "";
        });

        dynamicArea.append(
          el("label", {}, "Umubiri w'inkuru (Text, Amafoto & Video URL)"),
          blocksBox,
          inlinePhotoInput,
          el("div", { class: "row" }, [
            el("button", { type: "button", class: "btn-ghost", onClick: () => { blocks.push({ type: "paragraph", value: "" }); renderBlocks(); } }, "+ Text"),
            el("button", { type: "button", class: "btn-ghost", onClick: () => { blocks.push({ type: "heading", value: "" }); renderBlocks(); } }, "+ Heading"),
            el("button", { type: "button", class: "btn-ghost", onClick: () => inlinePhotoInput.click() }, "+ Photo File"),
            el("button", { type: "button", class: "btn-ghost", onClick: () => { blocks.push({ type: "image", value: "" }); renderBlocks(); } }, "+ Photo URL"),
            el("button", { type: "button", class: "btn-primary", onClick: () => { blocks.push({ type: "video", value: "" }); renderBlocks(); } }, "+ Video URL")
          ])
        );
      }
    }
  }

  typeSel.addEventListener("change", () => { type = typeSel.value; renderDynamic(); });
  renderDynamic();

  body.append(
    el("div", { class: "row space-between" }, [
      el("h3", {}, existing ? "Edit Post" : "Publish Public Post"),
      el("button", { type: "button", class: "btn-ghost", onClick: renderAdminBody }, "← Back")
    ]),
    el("div", {}, [el("label", {}, "Ubwoko"), typeSel]),
    el("div", {}, [el("label", {}, "Title"), titleIn]),
    el("div", {}, [el("label", {}, "Tag"), tagIn]),
    dynamicArea,
    el("div", { class: "row" }, [featuredCb, el("span", {}, "Featured on Home")]),
    el("button", {
      class: "btn-primary", type: "button",
      onClick: async () => {
        if (!isVerifiedFounder(currentUser)) return showToast("Injira na Google ya Founder mbere.");
        const title = titleIn.value.trim().slice(0, 200);
        if (!title) return showToast("Shyiramo umutwe / title.");
        const cleanMedia = safeMediaUrl(mediaUrl);
        if (type === "VIDEO" && !cleanMedia) return showToast("Shyiramo link ya video cyangwa agavideo gato.");
        const cleanContent = (type === "ARTICLE" ? serializeBlocks(blocks) : simpleContent.value.trim());
        if (cleanContent.length > MAX_CONTENT_LEN || cleanMedia.length > MAX_MEDIA_LEN || cleanContent.length + cleanMedia.length > MAX_COMBINED_LEN) {
          return showToast("Inkuru ni nini cyane kuri Firestore. Koresha URL ku mafoto/video.");
        }
        const tag = (tagIn.value.trim() || type).slice(0, 50);
        try {
          if (existing) {
            await updateDoc(doc(db, "posts", existing.id), {
              type,
              title,
              content: cleanContent,
              mediaUrl: cleanMedia,
              tag,
              featured: featuredCb.checked,
              updatedAt: serverTimestamp()
            });
            showToast("Byavuguruwe live!");
          } else {
            await addDoc(collection(db, "posts"), {
              authorId: currentUser.uid,
              type,
              title,
              content: cleanContent,
              mediaUrl: cleanMedia,
              tag,
              featured: featuredCb.checked,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            });
            showToast("Byagiye public kw'isi yose!");
          }
          if (type === "VIDEO") activeTab = "VIDEOS";
          render();
          renderAdminBody();
        } catch (err) {
          showToast(err.message || "Byanze kohereza kuri Firebase.");
        }
      }
    }, existing ? "Save Changes" : "Publish Live")
  );
}

onSnapshot(collection(db, "posts"), (snap) => {
  state.posts = snap.docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        type: data.type || "ARTICLE",
        title: data.title || "",
        content: data.content || "",
        mediaUrl: data.mediaUrl || "",
        tag: data.tag || "Tech",
        featured: !!data.featured,
        displayMillis: toMillis(data.updatedAt || data.createdAt)
      };
    })
    .sort((a, b) => (b.featured - a.featured) || (b.displayMillis - a.displayMillis));
  render();
}, (err) => {
  console.error("Posts listener error:", err);
});

onSnapshot(doc(db, "config", "site"), (snap) => {
  if (snap.exists()) {
    state.config = { ...defaultConfig, ...snap.data() };
  }
  render();
}, (err) => {
  console.error("Config listener error:", err);
});

onAuthStateChanged(auth, (user) => {
  currentUser = user;
  if (!isVerifiedFounder(user)) {
    document.getElementById("adminOverlay").classList.remove("open");
  }
});

document.querySelectorAll("[data-close]").forEach((btn) => {
  btn.addEventListener("click", () => document.getElementById(btn.dataset.close).classList.remove("open"));
});

document.getElementById("adminTabs").querySelectorAll("button").forEach((btn) => {
  btn.addEventListener("click", () => {
    adminTab = btn.dataset.adminTab;
    renderAdminBody();
  });
});

document.getElementById("googleSignInBtn").addEventListener("click", async () => {
  const errBox = document.getElementById("authError");
  errBox.style.display = "none";
  try {
    const res = await signInWithPopup(auth, googleProvider);
    if (!isVerifiedFounder(res.user)) {
      const rejected = res.user && res.user.email ? res.user.email : "iyi konti";
      await signOut(auth);
      errBox.textContent = `Access denied for ${rejected}. Injira na konti ya Founder.`;
      errBox.style.display = "block";
      return;
    }
    document.getElementById("authOverlay").classList.remove("open");
    openAdminPanel();
  } catch (err) {
    errBox.textContent = err.message || "Google Sign-In yanze.";
    errBox.style.display = "block";
  }
});

document.getElementById("adminLogoutBtn").addEventListener("click", async () => {
  await signOut(auth);
  document.getElementById("adminOverlay").classList.remove("open");
  showToast("Signed out");
});

document.getElementById("aiFab").addEventListener("click", () => {
  document.getElementById("aiOverlay").classList.add("open");
});

document.getElementById("aiSendBtn").addEventListener("click", () => {
  const q = document.getElementById("aiInput").value.trim();
  if (!q) return;
  document.getElementById("aiReply").textContent =
    "Cedric AI ikoresha Firebase AI Logic muri Android app yawe (nta API key ishyirwa mu rubuga rwa public).";
});

render();