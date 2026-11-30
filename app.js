// =========================================================
// ১. Firebase ইনিশিয়ালাইজেশন
// =========================================================
const firebaseConfig = {
  apiKey: "AIzaSyBR9cx11EjwDzoCshY_8_j-pBix_brYA50",
  authDomain: "ads-earning-26019.firebaseapp.com",
  databaseURL: "https://ads-earning-26019-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "ads-earning-26019",
  storageBucket: "ads-earning-26019.firebasestorage.app",
  messagingSenderId: "226920017119",
  appId: "1:226920017119:web:f9e5d2baac8cc86ab30d6a"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.database();

// =========================================================
// ২. ডায়নামিক কনফিগারেশন (Firebase `config` নোড থেকে লোড হবে)
// =========================================================
const DEFAULT_SPIN_SEGMENTS = [
  { label: "0.001 TON",  type: "ton",  value: 0.001,  weight: 30, color: "#1d4ed8" },
  { label: "0.005 TON",  type: "ton",  value: 0.005,  weight: 10, color: "#7c3aed" },
  { label: "+2 স্পিন",    type: "spin", value: 2,      weight: 18, color: "#059669" },
  { label: "0.002 TON",  type: "ton",  value: 0.002,  weight: 22, color: "#0284c7" },
  { label: "0.010 TON",  type: "ton",  value: 0.010,  weight: 4,  color: "#d97706" },
  { label: "0.0005 TON", type: "ton",  value: 0.0005, weight: 11, color: "#334155" },
  { label: "0.025 TON",  type: "ton",  value: 0.025,  weight: 2,  color: "#db2777" },
  { label: "0.003 TON",  type: "ton",  value: 0.003,  weight: 3,  color: "#4f46e5" }
];

const DEFAULT_CONFIG = {
  botUsername: "",
  adsgramBlockId: "",
  adsgramTaskBlockId: "",
  monetagZoneId: "",
  adsterraDirectLink: "",
  adsterraBannerKey: "",
  telegramChannelUrl: "",
  tonConnectManifestUrl: "",
  noticeText: "নিচের টাস্কগুলো সম্পন্ন করে ফ্রি স্পিন অর্জন করুন। এরপর স্পিন পেজ থেকে হুইল ঘুরিয়ে সরাসরি TON জিতে উইথড্র নিন!",
  maintenanceMode: false,
  maintenanceMessage: "সিস্টেম আপডেটের কাজ চলছে। কিছুক্ষণ পর আবার চেষ্টা করুন।",
  welcomeSpins: 2,
  minWithdrawTon: 0.05,
  rewardSpins: {
    dailyBonus: 3,
    adsgram: 2,
    adsgramTask: 4,
    monetag: 2,
    adsterra: 1,
    tgChannel: 5,
    referBonus: 5
  },
  limits: {
    adsgram: 20,
    monetag: 25,
    adsterra: 15
  },
  spinSegments: DEFAULT_SPIN_SEGMENTS
};

let CONFIG = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
let SPIN_SEGMENTS = [...DEFAULT_SPIN_SEGMENTS];
let isConfigLoaded = false;

// =========================================================
// ৩. টেলিগ্রাম WebApp ও রিয়েল ইউজার যাচাই (কোনো Demo নেই)
// =========================================================
const tg = window.Telegram ? window.Telegram.WebApp : null;
if (tg) {
  tg.ready();
  tg.expand();
  try {
    tg.setHeaderColor("#0b1120");
    tg.setBackgroundColor("#0b1120");
  } catch (e) {}
}

const tgUser = (tg && tg.initData && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.id)
  ? tg.initDataUnsafe.user
  : null;

const USER_ID = tgUser ? String(tgUser.id) : null;
const userRef = USER_ID ? db.ref(`users/${USER_ID}`) : null;

let serverTimeOffset = 0;
db.ref(".info/serverTimeOffset").on("value", (snap) => {
  serverTimeOffset = snap.val() || 0;
});

function getServerNow() {
  return Date.now() + serverTimeOffset;
}

function getBangladeshDateStr() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date(getServerNow()));
}

function roundTon(num) {
  return Math.round((Number(num || 0) + Number.EPSILON) * 10000) / 10000;
}

let userData = {
  id: USER_ID || "",
  name: tgUser ? ([tgUser.first_name, tgUser.last_name].filter(Boolean).join(" ") || "Telegram User") : "",
  username: tgUser?.username || "",
  photoUrl: tgUser?.photo_url || "",
  spins: 0,
  tonBalance: 0,
  totalTonEarned: 0,
  totalSpins: 0,
  totalTasks: 0,
  referCount: 0,
  referredBy: null,
  isBanned: false,
  lastDailyClaim: 0,
  lastResetDate: getBangladeshDateStr(),
  dailyCounts: { adsgram: 0, monetag: 0, adsterra: 0 },
  completedSocial: {},
  tonAddress: "",
  walletType: "",
  spinHistory: {},
  withdrawHistory: {}
};

let isFirebaseLoaded = false;
let isSpinning = false;
let isWithdrawing = false;
let isAdsterraRunning = false;
let currentWheelDeg = 0;
let activeLeaderboardTab = "ton";
let cachedLeaderboardUsers = [];
let adsgramController = null;
let loadedMonetagZone = "";
let loadedBannerKey = "";
let tonConnectInitialized = false;
let tonConnectUI = null;

function haptic(type = "light") {
  try { tg?.HapticFeedback?.impactOccurred(type); } catch (e) {}
}

function showToast(msg) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.innerText = msg;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2800);
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function shortenAddress(addr) {
  if (!addr || addr.length < 14) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-6)}`;
}

function renderBlockedScreen(title, message) {
  const main = document.querySelector("main.container");
  const nav = document.querySelector("nav.bottom-nav");
  if (nav) nav.style.display = "none";
  if (main) {
    main.innerHTML = `
      <div class="card" style="text-align:center; padding:28px 18px; margin-top:30px;">
        <div style="font-size:38px; margin-bottom:10px;">🔒</div>
        <h3 style="font-size:16px; margin-bottom:8px; color:#f8fafc;">${escapeHtml(title)}</h3>
        <p style="font-size:13px; color:#94a3b8; line-height:1.6;">${escapeHtml(message)}</p>
      </div>
    `;
  }
}

// =========================================================
// ৪. Firebase থেকে Config লোড ও লাইভ আপডেট
// =========================================================
function applyFirebaseConfig(remote) {
  if (!remote || typeof remote !== "object") return;

  CONFIG = {
    ...DEFAULT_CONFIG,
    ...remote,
    rewardSpins: {
      ...DEFAULT_CONFIG.rewardSpins,
      ...(remote.rewardSpins || {})
    },
    limits: {
      ...DEFAULT_CONFIG.limits,
      ...(remote.limits || {})
    }
  };

  if (Array.isArray(remote.spinSegments) && remote.spinSegments.length > 0) {
    SPIN_SEGMENTS = remote.spinSegments.filter(s => s && s.label && Number(s.weight) > 0);
  } else if (remote.spinSegments && typeof remote.spinSegments === "object") {
    const segList = Object.values(remote.spinSegments).filter(s => s && s.label && Number(s.weight) > 0);
    if (segList.length > 0) SPIN_SEGMENTS = segList;
  } else {
    SPIN_SEGMENTS = [...DEFAULT_SPIN_SEGMENTS];
  }

  isConfigLoaded = true;

  if (CONFIG.maintenanceMode) {
    renderBlockedScreen("মেইনটেন্যান্স চলছে", CONFIG.maintenanceMessage);
    return;
  }

  initAdsgramSdk();
  initAdsgramTaskWidget();
  initMonetagSdk();
  renderBannerSlot();
  initTonConnect();
  drawSpinWheel();
  renderAll();
}

function initFirebaseConfigListener() {
  return new Promise((resolve) => {
    const configRef = db.ref("config");
    let resolved = false;

    configRef.on("value", async (snap) => {
      if (snap.exists()) {
        applyFirebaseConfig(snap.val());
      } else {
        // প্রথমবার Firebase খালি থাকলে ডিফল্ট স্ট্রাকচার তৈরি করার চেষ্টা করবে
        try {
          await configRef.set(DEFAULT_CONFIG);
        } catch (e) {}
        applyFirebaseConfig(DEFAULT_CONFIG);
      }

      if (!resolved) {
        resolved = true;
        resolve();
      }
    }, (err) => {
      console.error("Config Load Error:", err);
      applyFirebaseConfig(DEFAULT_CONFIG);
      if (!resolved) {
        resolved = true;
        resolve();
      }
    });
  });
}

// =========================================================
// ৫. Firebase ইউজার সিঙ্ক ও রেফারেল সিস্টেম
// =========================================================
async function initUserInFirebase() {
  if (!USER_ID || !userRef) return;

  try {
    const todayStr = getBangladeshDateStr();
    const snapshot = await userRef.once("value");

    if (!snapshot.exists()) {
      const startParam = tg?.initDataUnsafe?.start_param || "";
      let referrerId = null;

      if (startParam.startsWith("ref_")) {
        const candidateId = startParam.replace("ref_", "").trim();
        if (/^\d+$/.test(candidateId) && candidateId !== USER_ID) {
          const refSnap = await db.ref(`users/${candidateId}/id`).once("value");
          if (refSnap.exists()) referrerId = candidateId;
        }
      }

      const newUser = {
        ...userData,
        spins: Number(CONFIG.welcomeSpins || 0),
        referredBy: referrerId,
        lastResetDate: todayStr,
        createdAt: firebase.database.ServerValue.TIMESTAMP
      };

      await userRef.set(newUser);

      // রেফারারকে অ্যাটমিকভাবে স্পিন বোনাস দেওয়া
      if (referrerId) {
        const bonusSpins = Number(CONFIG.rewardSpins.referBonus || 0);
        const referrerRef = db.ref(`users/${referrerId}`);
        if (bonusSpins > 0) {
          await referrerRef.child("spins").transaction(s => (s || 0) + bonusSpins);
        }
        await referrerRef.child("referCount").transaction(r => (r || 0) + 1);
      }
    } else {
      const existing = snapshot.val();
      const updates = {
        name: userData.name,
        username: userData.username
      };
      if (tgUser.photo_url) updates.photoUrl = tgUser.photo_url;

      if (existing.lastResetDate !== todayStr) {
        updates.lastResetDate = todayStr;
        updates.dailyCounts = { adsgram: 0, monetag: 0, adsterra: 0 };
      }

      await userRef.update(updates);
    }

    userRef.on("value", (snap) => {
      if (snap.exists()) {
        const val = snap.val();
        userData = {
          ...userData,
          ...val,
          spins: Number(val.spins || 0),
          tonBalance: roundTon(val.tonBalance || 0),
          totalTonEarned: roundTon(val.totalTonEarned || 0),
          totalSpins: Number(val.totalSpins || 0),
          referCount: Number(val.referCount || 0),
          isBanned: Boolean(val.isBanned),
          dailyCounts: {
            adsgram: Number(val.dailyCounts?.adsgram || 0),
            monetag: Number(val.dailyCounts?.monetag || 0),
            adsterra: Number(val.dailyCounts?.adsterra || 0)
          },
          completedSocial: val.completedSocial || {},
          spinHistory: val.spinHistory || {},
          withdrawHistory: val.withdrawHistory || {}
        };
        isFirebaseLoaded = true;

        if (userData.isBanned) {
          renderBlockedScreen(
            "অ্যাকাউন্ট সাসপেন্ডেড",
            "নিয়ম ভঙ্গের কারণে আপনার অ্যাকাউন্টটি ব্লক করা হয়েছে। বিস্তারিত জানতে অ্যাডমিনের সাথে যোগাযোগ করুন।"
          );
          return;
        }

        if (!CONFIG.maintenanceMode) {
          renderAll();
        }
      }
    });
  } catch (err) {
    console.error("Firebase Sync Error:", err);
    showToast("❌ সার্ভারের সাথে সংযোগ সমস্যা!");
  }
}

async function addSpins(spinCount, extraUpdates = {}) {
  if (!isFirebaseLoaded || !userRef) return showToast("অনুগ্রহ করে একটু অপেক্ষা করুন...");
  if (userData.isBanned) return showToast("❌ আপনার অ্যাকাউন্ট ব্লক করা হয়েছে।");

  try {
    await userRef.child("spins").transaction(s => (s || 0) + Number(spinCount));
    if (Object.keys(extraUpdates).length > 0) {
      await userRef.update(extraUpdates);
    }
  } catch (e) {
    showToast("❌ ডাটা সেভ করা যায়নি!");
  }
}

// =========================================================
// ৬. সব পেজের ডাটা রেন্ডার করা
// =========================================================
function renderHeader() {
  const nameEl = document.getElementById("userName");
  const idEl = document.getElementById("userId");
  const avatarEl = document.getElementById("userAvatar");
  const spinsEl = document.getElementById("headerSpins");
  const tonEl = document.getElementById("headerTon");

  if (nameEl) nameEl.innerText = userData.name || "Telegram User";
  if (idEl) idEl.innerText = `ID: ${USER_ID || "--"}`;
  if (spinsEl) spinsEl.innerText = userData.spins || 0;
  if (tonEl) tonEl.innerText = roundTon(userData.tonBalance).toFixed(4);
  if (avatarEl) {
    if (tgUser?.photo_url || userData.photoUrl) {
      avatarEl.innerHTML = `<img src="${escapeHtml(tgUser?.photo_url || userData.photoUrl)}" alt="Avatar">`;
    } else {
      avatarEl.innerText = (tgUser?.first_name || userData.name || "U").charAt(0).toUpperCase();
    }
  }
}

function renderBannerSlot() {
  const slot = document.querySelector(".banner-slot");
  if (!slot) return;

  const key = (CONFIG.adsterraBannerKey || "").trim();
  if (!key) {
    slot.style.display = "none";
    return;
  }

  slot.style.display = "block";
  if (loadedBannerKey === key) return;
  loadedBannerKey = key;

  slot.innerHTML = "";
  window.atOptions = {
    key: key,
    format: "iframe",
    height: 50,
    width: 320,
    params: {}
  };
  const s = document.createElement("script");
  s.type = "text/javascript";
  s.src = `https://www.highperformanceformat.com/${encodeURIComponent(key)}/invoke.js`;
  slot.appendChild(s);
}

function renderHomePage() {
  const homeTon = document.getElementById("homeTon");
  if (!homeTon) return;

  const noticeBox = document.querySelector(".notice-box");
  if (noticeBox && CONFIG.noticeText) {
    noticeBox.innerHTML = `📢 <strong>নোটিশ:</strong> ${escapeHtml(CONFIG.noticeText)}`;
  }

  homeTon.innerText = roundTon(userData.tonBalance).toFixed(4);
  document.getElementById("homeSpins").innerText = userData.spins || 0;
  document.getElementById("dailyBonusRewardText").innerText = `+${CONFIG.rewardSpins.dailyBonus} স্পিন`;

  const adsToday = userData.dailyCounts.adsgram + userData.dailyCounts.monetag + userData.dailyCounts.adsterra;
  document.getElementById("statAdsToday").innerText = adsToday;
  document.getElementById("statTotalSpins").innerText = userData.totalSpins || 0;

  const dailyBtn = document.getElementById("dailyBonusBtn");
  const hoursPassed = (getServerNow() - (userData.lastDailyClaim || 0)) / (1000 * 60 * 60);
  if (userData.lastDailyClaim > 0 && hoursPassed < 24) {
    dailyBtn.disabled = true;
    dailyBtn.innerText = "আজকের ডেইলি স্পিন নেওয়া হয়েছে ✓";
  } else {
    dailyBtn.disabled = false;
    dailyBtn.innerText = "ডেইলি স্পিন ক্লেইম করুন";
  }

  // টাস্ক কাউন্টার ও লিমিট (Firebase থেকে)
  const adsgramCountEl = document.getElementById("adsgramCount");
  if (adsgramCountEl) {
    adsgramCountEl.innerText = userData.dailyCounts.adsgram;
    document.getElementById("adsgramLimit").innerText = CONFIG.limits.adsgram;
    document.getElementById("adsgramRewardText").innerText = `+${CONFIG.rewardSpins.adsgram} স্পিন / অ্যাড`;

    document.getElementById("monetagCount").innerText = userData.dailyCounts.monetag;
    document.getElementById("monetagLimit").innerText = CONFIG.limits.monetag;
    document.getElementById("monetagRewardText").innerText = `+${CONFIG.rewardSpins.monetag} স্পিন / অ্যাড`;

    document.getElementById("adsterraCount").innerText = userData.dailyCounts.adsterra;
    document.getElementById("adsterraLimit").innerText = CONFIG.limits.adsterra;
    document.getElementById("adsterraRewardText").innerText = `+${CONFIG.rewardSpins.adsterra} স্পিন / ভিজিট`;

    document.getElementById("adsgramTaskRewardText").innerText = `+${CONFIG.rewardSpins.adsgramTask} স্পিন`;
    document.getElementById("tgJoinRewardText").innerText = `+${CONFIG.rewardSpins.tgChannel} স্পিন (একবার)`;

    // Adsgram Task কার্ডের বর্ণনা ও ভিজিবিলিটি
    const taskWidget = document.getElementById("adsgramTaskWidget");
    if (taskWidget && taskWidget.parentElement) {
      const descP = taskWidget.parentElement.querySelector("p");
      if (descP) {
        descP.innerText = "স্পন্সর টাস্কটি সম্পন্ন করে সাথে সাথে ফ্রি স্পিন বোনাস বুঝে নিন।";
      }
      if (!CONFIG.adsgramTaskBlockId) {
        taskWidget.parentElement.style.display = "none";
      } else {
        taskWidget.parentElement.style.display = "block";
      }
    }

    const btnTg = document.getElementById("btnTgJoin");
    if (btnTg) {
      if (userData.completedSocial["tg_channel"]) {
        btnTg.disabled = true;
        btnTg.innerText = "সম্পন্ন ✓";
      } else {
        btnTg.disabled = false;
        btnTg.innerText = "জয়েন";
      }
    }
  }
}

function renderSpinPage() {
  const spinCountEl = document.getElementById("spinPageSpins");
  if (!spinCountEl) return;

  spinCountEl.innerText = userData.spins || 0;
  document.getElementById("spinPageTon").innerText = roundTon(userData.tonBalance).toFixed(4);

  const btnSpin = document.getElementById("btnSpinNow");
  const btnNeed = document.getElementById("btnNeedSpins");
  if (!isSpinning) {
    if ((userData.spins || 0) <= 0) {
      btnSpin.disabled = true;
      btnSpin.innerText = "স্পিন শেষ! টাস্ক করে স্পিন নিন";
      if (btnNeed) btnNeed.style.display = "flex";
    } else {
      btnSpin.disabled = false;
      btnSpin.innerText = "🎡 স্পিন করুন (১ স্পিন খরচ)";
      if (btnNeed) btnNeed.style.display = "none";
    }
  }

  const listEl = document.getElementById("recentSpinsList");
  const arr = Object.values(userData.spinHistory || {});
  if (arr.length > 0) {
    arr.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    listEl.innerHTML = arr.slice(0, 10).map(item => `
      <div class="history-item">
        <div>
          <strong>🎡 ${escapeHtml(item.label)}</strong><br>
          <small style="color:var(--text-muted);">${escapeHtml(item.timeStr || "")}</small>
        </div>
        <span class="status-paid">জিতেছেন</span>
      </div>
    `).join("");
  } else {
    listEl.innerHTML = `<p style="font-size:12px; color:var(--text-muted); text-align:center; padding:8px 0;">এখনো কোনো স্পিন করা হয়নি।</p>`;
  }
}

function renderReferPage() {
  const referLinkBox = document.getElementById("referLinkBox");
  if (!referLinkBox) return;

  document.getElementById("referBonusText").innerText = `+${CONFIG.rewardSpins.referBonus} স্পিন`;
  document.getElementById("referCount").innerText = userData.referCount || 0;

  const botUsername = (CONFIG.botUsername || "").replace(/^@/, "").trim();
  if (botUsername && USER_ID) {
    referLinkBox.innerText = `https://t.me/${botUsername}?startapp=ref_${USER_ID}`;
  } else {
    referLinkBox.innerText = "রেফারেল লিংক লোড হচ্ছে...";
  }
}

function renderWithdrawPage() {
  const histEl = document.getElementById("withdrawHistoryList");
  if (!histEl) return;

  const minWithdraw = Number(CONFIG.minWithdrawTon || 0.05);
  const ton = roundTon(userData.tonBalance);

  document.getElementById("withdrawTon").innerText = ton.toFixed(4);
  document.getElementById("minWithdrawText").innerText = `মিনিমাম উইথড্র: ${minWithdraw.toFixed(4)} TON`;
  document.getElementById("minWithdrawInputLabel").innerText = minWithdraw;

  const withdrawInput = document.getElementById("withdrawAmount");
  if (withdrawInput) withdrawInput.min = minWithdraw;

  const percent = Math.min(100, Math.floor((ton / minWithdraw) * 100));
  document.getElementById("withdrawPercent").innerText = `${percent}%`;
  document.getElementById("withdrawProgress").style.width = `${percent}%`;

  const walletDisplay = document.getElementById("activeWalletDisplay");
  const walletBadge = document.getElementById("activeWalletTypeBadge");
  const manualInput = document.getElementById("manualTonAddress");

  if (userData.tonAddress) {
    walletDisplay.innerText = userData.tonAddress;
    walletDisplay.style.color = "#34d399";
    walletBadge.classList.add("connected");
    walletBadge.innerText = userData.walletType === "tonconnect" ? "TON Connect ✓" : "সেট-আপ সম্পন্ন ✓";
    if (manualInput && !manualInput.value && userData.walletType === "manual") {
      manualInput.value = userData.tonAddress;
    }
  } else {
    walletDisplay.innerText = "কোনো TON ওয়ালেট যুক্ত করা হয়নি";
    walletDisplay.style.color = "#94a3b8";
    walletBadge.classList.remove("connected");
    walletBadge.innerText = "সেট নেই";
  }

  const historyArray = Object.values(userData.withdrawHistory || {});
  if (historyArray.length > 0) {
    historyArray.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    histEl.innerHTML = historyArray.map(item => {
      const statusLower = (item.status || "Pending").toLowerCase();
      const statusClass =
        statusLower === "paid" ? "status-paid" :
        statusLower === "rejected" ? "status-rejected" : "status-pending";

      return `
        <div class="history-item">
          <div>
            <strong>TON</strong> (${escapeHtml(shortenAddress(item.tonAddress))})<br>
            <small style="color:var(--text-muted)">${escapeHtml(item.date)} • ${escapeHtml(item.tonAmount)} TON</small>
          </div>
          <span class="${statusClass}">${escapeHtml(item.status || "Pending")}</span>
        </div>
      `;
    }).join("");
  } else {
    histEl.innerHTML = `<p style="font-size:12px; color:var(--text-muted); text-align:center; padding:10px 0;">এখনো কোনো উইথড্র হিস্ট্রি নেই।</p>`;
  }
}

function renderAll() {
  renderHeader();
  renderHomePage();
  renderSpinPage();
  renderReferPage();
  renderWithdrawPage();
  if (document.getElementById("leaderboardList")) {
    renderLeaderboardUI();
  }
}

// =========================================================
// ৭. ডেইলি বোনাস ও অ্যাড নেটওয়ার্ক টাস্ক (১০০% Firebase Config)
// =========================================================
async function claimDailyBonus() {
  haptic("medium");
  if (!isFirebaseLoaded || !isConfigLoaded) return showToast("লোড হচ্ছে, অপেক্ষা করুন...");

  const serverNow = getServerNow();
  const hoursPassed = (serverNow - (userData.lastDailyClaim || 0)) / (1000 * 60 * 60);
  if (userData.lastDailyClaim > 0 && hoursPassed < 24) {
    return showToast("২৪ ঘণ্টা পর আবার চেষ্টা করুন!");
  }

  const bonus = Number(CONFIG.rewardSpins.dailyBonus || 0);
  if (bonus <= 0) return showToast("ডেইলি বোনাস সাময়িকভাবে বন্ধ আছে।");

  await addSpins(bonus, { lastDailyClaim: serverNow });
  showToast(`🎉 +${bonus} ফ্রি স্পিন যোগ হয়েছে!`);
}

function initAdsgramSdk() {
  const blockId = String(CONFIG.adsgramBlockId || "").trim();
  if (window.Adsgram && blockId) {
    try {
      adsgramController = window.Adsgram.init({ blockId: blockId });
    } catch (e) {
      adsgramController = null;
    }
  } else {
    adsgramController = null;
  }
}

function initMonetagSdk() {
  const zoneId = String(CONFIG.monetagZoneId || "").trim();
  if (!zoneId || loadedMonetagZone === zoneId) return;
  if (typeof window[`show_${zoneId}`] === "function") {
    loadedMonetagZone = zoneId;
    return;
  }

  loadedMonetagZone = zoneId;
  const s = document.createElement("script");
  s.src = "https://libtl.com/sdk.js";
  s.setAttribute("data-zone", zoneId);
  s.setAttribute("data-sdk", `show_${zoneId}`);
  s.async = true;
  document.head.appendChild(s);
}

function watchAdsgramAd() {
  haptic();
  if (!isFirebaseLoaded || !isConfigLoaded) return showToast("অপেক্ষা করুন...");
  if (userData.dailyCounts.adsgram >= CONFIG.limits.adsgram) {
    return showToast("আজকের Adsgram লিমিট শেষ!");
  }
  if (!adsgramController) {
    return showToast("বর্তমানে কোনো Adsgram অ্যাড নেই, পরে চেষ্টা করুন।");
  }

  const btn = document.getElementById("btnAdsgram");
  btn.disabled = true;
  btn.innerText = "লোড হচ্ছে...";

  adsgramController.show()
    .then(async () => {
      const reward = Number(CONFIG.rewardSpins.adsgram || 0);
      await addSpins(reward, {
        "dailyCounts/adsgram": userData.dailyCounts.adsgram + 1,
        totalTasks: (userData.totalTasks || 0) + 1
      });
      showToast(`✅ +${reward} স্পিন যোগ হয়েছে!`);
    })
    .catch(() => {
      showToast("❌ অ্যাড সম্পূর্ণ দেখুন বা আবার চেষ্টা করুন।");
    })
    .finally(() => {
      btn.disabled = false;
      btn.innerText = "দেখুন";
    });
}

function watchMonetagAd() {
  haptic();
  if (!isFirebaseLoaded || !isConfigLoaded) return showToast("অপেক্ষা করুন...");
  if (userData.dailyCounts.monetag >= CONFIG.limits.monetag) {
    return showToast("আজকের Monetag লিমিট শেষ!");
  }

  const zoneId = String(CONFIG.monetagZoneId || "").trim();
  const monetagFn = zoneId ? window[`show_${zoneId}`] : null;
  if (!zoneId || typeof monetagFn !== "function") {
    return showToast("অ্যাড লোড হচ্ছে বা বর্তমানে উপলব্ধ নয়, একটু পর চেষ্টা করুন।");
  }

  const btn = document.getElementById("btnMonetag");
  btn.disabled = true;
  btn.innerText = "লোড হচ্ছে...";

  monetagFn()
    .then(async () => {
      const reward = Number(CONFIG.rewardSpins.monetag || 0);
      await addSpins(reward, {
        "dailyCounts/monetag": userData.dailyCounts.monetag + 1,
        totalTasks: (userData.totalTasks || 0) + 1
      });
      showToast(`✅ +${reward} স্পিন যোগ হয়েছে!`);
    })
    .catch(() => {
      showToast("❌ Monetag অ্যাড লোড হতে পারেনি।");
    })
    .finally(() => {
      btn.disabled = false;
      btn.innerText = "দেখুন";
    });
}

function visitAdsterraLink() {
  haptic();
  if (!isFirebaseLoaded || !isConfigLoaded) return showToast("অপেক্ষা করুন...");
  if (isAdsterraRunning) return;
  if (userData.dailyCounts.adsterra >= CONFIG.limits.adsterra) {
    return showToast("আজকের ভিজিট লিমিট শেষ!");
  }

  const directLink = (CONFIG.adsterraDirectLink || "").trim();
  if (!directLink || !/^https?:\/\//i.test(directLink)) {
    return showToast("বর্তমানে কোনো ভিজিট লিংক সক্রিয় নেই।");
  }

  isAdsterraRunning = true;
  const btn = document.getElementById("btnAdsterra");
  btn.disabled = true;

  if (tg && tg.openLink) {
    tg.openLink(directLink);
  } else {
    window.open(directLink, "_blank");
  }

  const waitMs = 15000;
  const startTime = Date.now();
  btn.innerText = "15s...";
  showToast("ওয়েবসাইটে ১৫ সেকেন্ড অপেক্ষা করুন...");

  const timer = setInterval(async () => {
    const elapsed = Date.now() - startTime;
    const remain = Math.max(0, Math.ceil((waitMs - elapsed) / 1000));
    btn.innerText = `${remain}s...`;

    if (elapsed >= waitMs) {
      clearInterval(timer);
      const reward = Number(CONFIG.rewardSpins.adsterra || 0);
      await addSpins(reward, {
        "dailyCounts/adsterra": userData.dailyCounts.adsterra + 1,
        totalTasks: (userData.totalTasks || 0) + 1
      });
      isAdsterraRunning = false;
      btn.disabled = false;
      btn.innerText = "ভিজিট";
      showToast(`✅ ভিজিট সম্পন্ন! +${reward} স্পিন`);
    }
  }, 1000);
}

function completeSocialTask(taskId) {
  haptic();
  if (!isFirebaseLoaded || !isConfigLoaded || userData.completedSocial[taskId]) return;

  const channelUrl = (CONFIG.telegramChannelUrl || "").trim();
  if (!channelUrl || !/^https?:\/\//i.test(channelUrl)) {
    return showToast("বর্তমানে চ্যানেল টাস্ক সক্রিয় নেই।");
  }

  if (tg && tg.openTelegramLink && channelUrl.startsWith("https://t.me/")) {
    tg.openTelegramLink(channelUrl);
  } else if (tg && tg.openLink) {
    tg.openLink(channelUrl);
  } else {
    window.open(channelUrl, "_blank");
  }

  const btn = document.getElementById("btnTgJoin");
  btn.disabled = true;
  btn.innerText = "যাচাই হচ্ছে...";

  setTimeout(async () => {
    const reward = Number(CONFIG.rewardSpins.tgChannel || 0);
    await addSpins(reward, {
      [`completedSocial/${taskId}`]: true,
      totalTasks: (userData.totalTasks || 0) + 1
    });
    showToast(`🎉 চ্যানেল টাস্ক সম্পন্ন! +${reward} স্পিন`);
  }, 5000);
}

let adsgramTaskListenerAttached = false;
function initAdsgramTaskWidget() {
  const widget = document.getElementById("adsgramTaskWidget");
  if (!widget) return;

  const taskBlockId = String(CONFIG.adsgramTaskBlockId || "").trim();
  if (taskBlockId) {
    widget.setAttribute("data-block-id", taskBlockId);
  }

  if (!adsgramTaskListenerAttached) {
    adsgramTaskListenerAttached = true;
    widget.addEventListener("reward", async () => {
      const reward = Number(CONFIG.rewardSpins.adsgramTask || 0);
      await addSpins(reward, {
        totalTasks: (userData.totalTasks || 0) + 1
      });
      showToast(`✅ স্পন্সর টাস্ক সম্পন্ন! +${reward} স্পিন`);
    });
  }
}

// =========================================================
// ৮. লাকি স্পিন হুইল (Canvas + অ্যাটমিক TON পুরস্কার)
// =========================================================
function drawSpinWheel() {
  const canvas = document.getElementById("spinWheelCanvas");
  if (!canvas || SPIN_SEGMENTS.length === 0) return;
  const ctx = canvas.getContext("2d");

  const dpr = window.devicePixelRatio || 1;
  const size = 264;
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const cx = size / 2;
  const cy = size / 2;
  const radius = size / 2;
  const count = SPIN_SEGMENTS.length;
  const sliceAngle = (2 * Math.PI) / count;

  ctx.clearRect(0, 0, size, size);

  for (let i = 0; i < count; i++) {
    const seg = SPIN_SEGMENTS[i];
    const startAngle = -Math.PI / 2 - sliceAngle / 2 + i * sliceAngle;
    const endAngle = startAngle + sliceAngle;

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, startAngle, endAngle);
    ctx.closePath();
    ctx.fillStyle = seg.color || "#1d4ed8";
    ctx.fill();

    ctx.lineWidth = 2;
    ctx.strokeStyle = "#0b1120";
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(startAngle + sliceAngle / 2);
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 11.5px 'Segoe UI', sans-serif";
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = 3;
    ctx.fillText(seg.label, radius - 14, 4);
    ctx.restore();
  }
}

function pickWeightedSegmentIndex() {
  const totalWeight = SPIN_SEGMENTS.reduce((sum, seg) => sum + Number(seg.weight || 0), 0);
  let rand = Math.random() * totalWeight;
  for (let i = 0; i < SPIN_SEGMENTS.length; i++) {
    rand -= Number(SPIN_SEGMENTS[i].weight || 0);
    if (rand <= 0) return i;
  }
  return 0;
}

async function spinWheel() {
  haptic("medium");
  if (!isFirebaseLoaded || !userRef) return showToast("লোড হচ্ছে, অপেক্ষা করুন...");
  if (isSpinning) return;

  if ((userData.spins || 0) <= 0) {
    return showToast("আপনার স্পিন শেষ! হোম পেজ থেকে টাস্ক করে স্পিন নিন।");
  }

  const btnSpin = document.getElementById("btnSpinNow");
  const resultBox = document.getElementById("spinResultBox");
  const canvas = document.getElementById("spinWheelCanvas");
  if (!canvas || !btnSpin) return;

  isSpinning = true;
  btnSpin.disabled = true;
  btnSpin.innerText = "ঘুরছে...";
  if (resultBox) resultBox.classList.remove("show");

  try {
    const tx = await userRef.child("spins").transaction(curr => {
      if ((curr || 0) < 1) return;
      return curr - 1;
    });
    if (!tx.committed) {
      isSpinning = false;
      renderSpinPage();
      return showToast("❌ পর্যাপ্ত স্পিন নেই!");
    }
  } catch (err) {
    isSpinning = false;
    renderSpinPage();
    return showToast("❌ সার্ভার সমস্যা, আবার চেষ্টা করুন!");
  }

  const winIndex = pickWeightedSegmentIndex();
  const winSeg = SPIN_SEGMENTS[winIndex];
  const sliceDeg = 360 / SPIN_SEGMENTS.length;
  const targetMod = (360 - winIndex * sliceDeg) % 360;
  const currentMod = ((currentWheelDeg % 360) + 360) % 360;
  let delta = targetMod - currentMod;
  if (delta < 0) delta += 360;

  const maxJitter = Math.max(4, (sliceDeg / 2) - 4);
  const jitter = (Math.random() * (maxJitter * 2)) - maxJitter;
  currentWheelDeg += (5 * 360) + delta + jitter;
  canvas.style.transform = `rotate(${currentWheelDeg}deg)`;

  setTimeout(async () => {
    try {
      haptic("heavy");

      if (winSeg.type === "ton") {
        const val = Number(winSeg.value || 0);
        await userRef.child("tonBalance").transaction(b => roundTon((b || 0) + val));
        await userRef.child("totalTonEarned").transaction(t => roundTon((t || 0) + val));
      } else if (winSeg.type === "spin") {
        const val = Number(winSeg.value || 0);
        await userRef.child("spins").transaction(s => (s || 0) + val);
      }

      await userRef.child("totalSpins").transaction(ts => (ts || 0) + 1);

      const spinKey = userRef.child("spinHistory").push().key;
      const timeStr = new Date(getServerNow()).toLocaleTimeString("bn-BD", {
        timeZone: "Asia/Dhaka",
        hour: "2-digit",
        minute: "2-digit"
      });
      await userRef.child(`spinHistory/${spinKey}`).set({
        label: winSeg.label,
        type: winSeg.type,
        value: winSeg.value,
        timeStr: timeStr,
        createdAt: getServerNow()
      });

      if (resultBox) {
        resultBox.innerText = winSeg.type === "ton"
          ? `🎉 অভিনন্দন! আপনি জিতেছেন ${winSeg.label}!`
          : `🎉 দারুণ! আপনি ফ্রি পেয়েছেন ${winSeg.label}!`;
        resultBox.classList.add("show");
      }
      showToast(`🎉 অভিনন্দন! জিতেছেন ${winSeg.label}`);
    } catch (e) {
      showToast("❌ পুরস্কার যোগ করতে সমস্যা হয়েছে।");
    } finally {
      isSpinning = false;
      renderSpinPage();
    }
  }, 4300);
}

// =========================================================
// ৯. লাইভ লিডারবোর্ড লজিক
// =========================================================
function loadLeaderboardData() {
  const listEl = document.getElementById("leaderboardList");
  if (!listEl) return;

  db.ref("users").on("value", (snap) => {
    const users = [];
    snap.forEach(child => {
      const u = child.val();
      if (u && u.id && !u.isBanned) {
        users.push({
          id: String(u.id),
          name: u.name || "Telegram User",
          username: u.username || "",
          totalTonEarned: roundTon(u.totalTonEarned ?? u.tonBalance ?? 0),
          referCount: Number(u.referCount || 0),
          totalSpins: Number(u.totalSpins || 0)
        });
      }
    });
    cachedLeaderboardUsers = users;
    renderLeaderboardUI();
  }, (err) => {
    console.error("Leaderboard Error:", err);
    listEl.innerHTML = `<p style="font-size:12px; color:var(--danger); text-align:center; padding:16px 0;">লিডারবোর্ড লোড করা যায়নি।</p>`;
  });
}

function switchLeaderboardTab(tab) {
  haptic();
  activeLeaderboardTab = tab;
  document.getElementById("tabLbTon")?.classList.toggle("active", tab === "ton");
  document.getElementById("tabLbRefer")?.classList.toggle("active", tab === "refer");
  renderLeaderboardUI();
}

function renderLeaderboardUI() {
  const podiumEl = document.getElementById("lbPodium");
  const listEl = document.getElementById("leaderboardList");
  if (!podiumEl || !listEl) return;

  if (cachedLeaderboardUsers.length === 0) {
    podiumEl.innerHTML = "";
    listEl.innerHTML = `<p style="font-size:12px; color:var(--text-muted); text-align:center; padding:16px 0;">এখনো কোনো র‍্যাংকিং ডাটা নেই।</p>`;
    return;
  }

  const isTon = activeLeaderboardTab === "ton";

  const sorted = [...cachedLeaderboardUsers].sort((a, b) => {
    if (isTon) {
      if (b.totalTonEarned !== a.totalTonEarned) return b.totalTonEarned - a.totalTonEarned;
      return b.totalSpins - a.totalSpins;
    } else {
      if (b.referCount !== a.referCount) return b.referCount - a.referCount;
      return b.totalTonEarned - a.totalTonEarned;
    }
  });

  const myIdx = sorted.findIndex(u => u.id === USER_ID);
  const myRankText = document.getElementById("myRankText");
  const myScoreLabel = document.getElementById("myScoreLabel");
  const myScoreValue = document.getElementById("myScoreValue");

  if (myRankText && myScoreLabel && myScoreValue) {
    myRankText.innerText = myIdx >= 0 ? `র‍্যাংক: #${myIdx + 1}` : "র‍্যাংক: #--";
    myScoreLabel.innerText = isTon ? "মোট TON আয়" : "মোট সফল রেফার";
    const myTon = roundTon(userData.totalTonEarned ?? userData.tonBalance ?? 0).toFixed(4);
    myScoreValue.innerText = isTon ? `${myTon} TON` : `${userData.referCount || 0} জন`;
  }

  const top3 = [
    { user: sorted[1], rank: 2, cls: "rank-2", medal: "🥈" },
    { user: sorted[0], rank: 1, cls: "rank-1", medal: "👑" },
    { user: sorted[2], rank: 3, cls: "rank-3", medal: "🥉" }
  ];

  podiumEl.innerHTML = top3.map(slot => {
    if (!slot.user) {
      return `
        <div class="podium-card ${slot.cls}">
          <div class="podium-crown">${slot.medal}</div>
          <div class="podium-avatar">?</div>
          <div class="podium-name">খালি</div>
          <div class="podium-score">--</div>
        </div>
      `;
    }
    const u = slot.user;
    const score = isTon ? `${u.totalTonEarned.toFixed(4)} TON` : `${u.referCount} রেফার`;
    const sub = isTon ? `${u.totalSpins} স্পিন` : `${u.totalTonEarned.toFixed(3)} TON`;
    return `
      <div class="podium-card ${slot.cls}">
        <div class="podium-crown">${slot.medal}</div>
        <div class="podium-avatar">${escapeHtml(u.name.charAt(0).toUpperCase())}</div>
        <div class="podium-name">${escapeHtml(u.name)}</div>
        <div class="podium-score">${escapeHtml(score)}</div>
        <div class="podium-sub">#${slot.rank} • ${escapeHtml(sub)}</div>
      </div>
    `;
  }).join("");

  const rest = sorted.slice(3, 50);
  if (rest.length === 0) {
    listEl.innerHTML = `<p style="font-size:12px; color:var(--text-muted); text-align:center; padding:12px 0;">আরও ইউজার জয়েন করলে পূর্ণ তালিকা দেখা যাবে।</p>`;
    return;
  }

  listEl.innerHTML = rest.map((u, idx) => {
    const rank = idx + 4;
    const isMe = u.id === USER_ID;
    const score = isTon ? `${u.totalTonEarned.toFixed(4)} TON` : `${u.referCount} রেফার`;
    const sub = u.username ? `@${u.username}` : `ID: ${u.id}`;

    return `
      <div class="lb-row ${isMe ? "is-me" : ""}">
        <div class="lb-left">
          <div class="lb-rank-num">#${rank}</div>
          <div class="lb-avatar-sm">${escapeHtml(u.name.charAt(0).toUpperCase())}</div>
          <div class="lb-user-meta">
            <div class="lb-user-name">${escapeHtml(u.name)} ${isMe ? "(আপনি)" : ""}</div>
            <div class="lb-user-sub">${escapeHtml(sub)} • ${u.totalSpins} স্পিন</div>
          </div>
        </div>
        <div class="lb-right">
          <div class="lb-score-val">${escapeHtml(score)}</div>
        </div>
      </div>
    `;
  }).join("");
}

// =========================================================
// ১০. রেফার পেজ ফাংশন
// =========================================================
function copyReferLink() {
  haptic();
  const link = document.getElementById("referLinkBox").innerText;
  if (!link.startsWith("https://t.me/")) {
    return showToast("বটের ইউজারনেম Firebase-এ সেট করা হয়নি।");
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(link)
      .then(() => showToast("📋 রেফারেল লিংক কপি হয়েছে!"))
      .catch(() => fallbackCopy(link));
  } else {
    fallbackCopy(link);
  }
}

function fallbackCopy(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
    showToast("📋 রেফারেল লিংক কপি হয়েছে!");
  } catch (e) {
    showToast("কপি করা যায়নি।");
  }
  document.body.removeChild(ta);
}

function shareReferLink() {
  haptic();
  const link = document.getElementById("referLinkBox").innerText;
  if (!link.startsWith("https://t.me/")) {
    return showToast("বটের ইউজারনেম Firebase-এ সেট করা হয়নি।");
  }
  const text = encodeURIComponent("টাস্ক করে ফ্রি স্পিন নিন এবং স্পিন ঘুরিয়ে সরাসরি TON আয় করুন! এখনই জয়েন করুন:");
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${text}`;

  if (tg && tg.openTelegramLink) {
    tg.openTelegramLink(shareUrl);
  } else {
    window.open(shareUrl, "_blank");
  }
}

// =========================================================
// ১১. TON Connect + ম্যানুয়াল অ্যাড্রেস + সরাসরি TON উইথড্র
// =========================================================
function isValidTonAddress(addr) {
  return /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(String(addr || "").trim());
}

function initTonConnect() {
  if (tonConnectInitialized) return;
  const btnRoot = document.getElementById("ton-connect-btn");
  if (!btnRoot || !window.TON_CONNECT_UI) return;

  tonConnectInitialized = true;
  const manifestUrl = (CONFIG.tonConnectManifestUrl || "").trim()
    ? CONFIG.tonConnectManifestUrl.trim()
    : new URL("tonconnect-manifest.json", window.location.href).href;

  tonConnectUI = new window.TON_CONNECT_UI.TonConnectUI({
    manifestUrl: manifestUrl,
    buttonRootId: "ton-connect-btn"
  });

  tonConnectUI.onStatusChange(async (wallet) => {
    if (!isFirebaseLoaded || !userRef) return;

    if (wallet && wallet.account && wallet.account.address) {
      const friendlyAddress = window.TON_CONNECT_UI.toUserFriendlyAddress(wallet.account.address);
      if (userData.tonAddress !== friendlyAddress || userData.walletType !== "tonconnect") {
        await userRef.update({
          tonAddress: friendlyAddress,
          walletType: "tonconnect"
        });
        showToast("✅ TON Wallet কানেক্ট হয়েছে!");
      }
    } else if (userData.walletType === "tonconnect") {
      await userRef.update({
        tonAddress: "",
        walletType: ""
      });
      showToast("TON Wallet ডিসকানেক্ট করা হয়েছে।");
    }
  });
}

async function saveManualTonAddress() {
  haptic();
  if (!isFirebaseLoaded || !userRef) return showToast("অপেক্ষা করুন...");

  const input = document.getElementById("manualTonAddress");
  const addr = input.value.trim();

  if (!isValidTonAddress(addr)) {
    return showToast("❌ সঠিক TON অ্যাড্রেস দিন (EQ... বা UQ... ৪৮ অক্ষরের)!");
  }

  try {
    await userRef.update({
      tonAddress: addr,
      walletType: "manual"
    });
    showToast("✅ TON অ্যাড্রেস সফলভাবে সেভ হয়েছে!");
  } catch (e) {
    showToast("❌ অ্যাড্রেস সেভ করতে সমস্যা হয়েছে।");
  }
}

function fillMaxWithdraw() {
  haptic();
  const input = document.getElementById("withdrawAmount");
  if (!input) return;
  input.value = roundTon(userData.tonBalance).toFixed(4);
}

async function submitWithdraw(e) {
  e.preventDefault();
  haptic("medium");

  if (!isFirebaseLoaded || !isConfigLoaded || !userRef) return showToast("ডাটা লোড হচ্ছে, অপেক্ষা করুন...");
  if (isWithdrawing) return;

  const tonAddr = (userData.tonAddress || "").trim();
  if (!isValidTonAddress(tonAddr)) {
    return showToast("❌ আগে আপনার TON Wallet কানেক্ট অথবা অ্যাড্রেস সেট-আপ করুন!");
  }

  const minWithdraw = Number(CONFIG.minWithdrawTon || 0.05);
  const amountStr = document.getElementById("withdrawAmount").value.trim();
  const tonAmountNum = roundTon(parseFloat(amountStr));

  if (isNaN(tonAmountNum) || tonAmountNum < minWithdraw) {
    return showToast(`সর্বনিম্ন উইথড্র ${minWithdraw.toFixed(4)} TON!`);
  }

  isWithdrawing = true;
  const submitBtn = document.getElementById("withdrawSubmitBtn");
  submitBtn.disabled = true;
  submitBtn.innerText = "প্রসেস হচ্ছে...";

  let deducted = false;
  try {
    const txResult = await userRef.child("tonBalance").transaction((currentBal) => {
      const bal = roundTon(currentBal || 0);
      if (bal < tonAmountNum) return;
      return roundTon(bal - tonAmountNum);
    });

    if (!txResult.committed) {
      return showToast("❌ আপনার পর্যাপ্ত TON ব্যালেন্স নেই!");
    }
    deducted = true;

    const tonAmountFixed = tonAmountNum.toFixed(4);
    const reqKey = db.ref("withdraws").push().key;
    const nowTime = getServerNow();
    const dateStr = new Date(nowTime).toLocaleDateString("bn-BD", { timeZone: "Asia/Dhaka" });

    const withdrawData = {
      id: reqKey,
      userId: USER_ID,
      username: userData.username || "",
      userName: userData.name || "",
      method: "TON",
      walletType: userData.walletType || "manual",
      tonAddress: tonAddr,
      tonAmount: tonAmountFixed,
      date: dateStr,
      createdAt: nowTime,
      status: "Pending"
    };

    const multiUpdate = {};
    multiUpdate[`withdraws/${reqKey}`] = withdrawData;
    multiUpdate[`users/${USER_ID}/withdrawHistory/${reqKey}`] = withdrawData;

    await db.ref().update(multiUpdate);

    document.getElementById("withdrawAmount").value = "";
    showToast("✅ TON উইথড্র রিকোয়েস্ট সফলভাবে পাঠানো হয়েছে!");
  } catch (err) {
    console.error(err);
    if (deducted) {
      // আপডেট ফেইল করলে ব্যালেন্স রিফান্ড
      await userRef.child("tonBalance").transaction(b => roundTon((b || 0) + tonAmountNum));
    }
    showToast("❌ উইথড্র পাঠাতে সমস্যা হয়েছে!");
  } finally {
    isWithdrawing = false;
    submitBtn.disabled = false;
    submitBtn.innerText = "TON উইথড্র পাঠান";
  }
}

// =========================================================
// ১২. অ্যাপ চালু করা
// =========================================================
document.addEventListener("DOMContentLoaded", async () => {
  if (!USER_ID) {
    renderBlockedScreen(
      "টেলিগ্রাম থেকে ওপেন করুন",
      "এই মিনি অ্যাপটি শুধুমাত্র টেলিগ্রাম বটের ভেতরে চলে। অনুগ্রহ করে অফিশিয়াল টেলিগ্রাম বট থেকে অ্যাপটি ওপেন করুন।"
    );
    return;
  }

  await initFirebaseConfigListener();
  if (!CONFIG.maintenanceMode) {
    await initUserInFirebase();
    loadLeaderboardData();
  }
});
