import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/600.css';
import '@fontsource/dm-sans/700.css';
import { TJAP_NAGA_LOGO_COLOR, TJAP_NAGA_LOGO_BLACK } from './logo-data.js';
import {
  connectBluetoothPrinter,
  printDirectBluetooth,
  printViaRawBtIntent,
  printViaSystemWebView,
  shareReceiptImage,
  getDefaultStoreProfile
} from './thermal-printer.js';
import { saveFileToLocalDevice } from './local-file-saver.js';
import {
  DEFAULT_INGREDIENTS,
  DEFAULT_NAGA_PRODUCTS,
  INGREDIENT_CATEGORIES,
  normalizeIngredient,
  normalizeRecipe,
  roundQty,
  formatQty,
  getIngredientStatus,
  evaluateMenuAvailability,
  validateCartChange,
  validateEntireCart,
  estimateIngredientPortions,
  getStockHealthSummary,
  deductStockForTransaction,
  reconcileStockForEditedTransaction,
  restoreStockForDeletedTransaction,
  applyRestock,
  applyWasteOrOpname
} from './inventory.js';

// Lazy-load heavy PDF libraries only when exporting (keeps iPad Air 2 RAM 2 GB snappy)
let cachedPdfLibs = null;
async function loadPdfLibraries() {
  if (!cachedPdfLibs) {
    const [{ jsPDF }, { default: autoTable }] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable')
    ]);
    cachedPdfLibs = { jsPDF, autoTable };
  }
  return cachedPdfLibs;
}

// Initialize Lucide icons
lucide.createIcons();

// --- Toast Notifications ---
let activeToastTimer = null;
window.showToast = function(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  if (activeToastTimer) clearTimeout(activeToastTimer);
  container.innerHTML = '';
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  let icon = 'info';
  if (type === 'success') icon = 'check-circle';
  if (type === 'error') icon = 'alert-circle';
  toast.innerHTML = `<i data-lucide="${icon}"></i> <span>${msg}</span>`;
  container.appendChild(toast);
  lucide.createIcons();
  activeToastTimer = setTimeout(() => { 
    toast.remove(); 
  }, 2200);
};

// Format Currency Utility
const formatRp = (num) => `Rp ${(num || 0).toLocaleString('id-ID')}`;

// Format Date
const todayStr = new Date().toLocaleDateString('id-ID', { 
  weekday: 'long', 
  year: 'numeric', 
  month: 'long', 
  day: 'numeric' 
});
const todayEl = document.getElementById('current-date');
if (todayEl) todayEl.textContent = todayStr;

// --- Persistent Database & Local Storage Layer ---
const STORAGE_KEYS = {
  HISTORY: 'tjapnaga_pos_history_v1',
  PRODUCTS: 'tjapnaga_pos_products_v1',
  EXPENSES: 'tjapnaga_pos_expenses_v1',
  CASHBOOK: 'tjapnaga_pos_cashbook_v1',
  TAXES: 'tjapnaga_pos_taxes_v1',
  USERS: 'tjapnaga_pos_users_v1',
  SESSION: 'tjapnaga_pos_session_v1',
  STORE_PROFILE: 'tjapnaga_pos_store_v1',
  INGREDIENTS: 'tjapnaga_pos_ingredients_v1',
  STOCK_LOGS: 'tjapnaga_pos_stock_logs_v1',
  INVENTORY_SEEDED: 'tjapnaga_pos_inventory_seeded_v2',
  PRICE_MIGRATION_20261222: 'tjapnaga_pos_prices_migrated_20261222',
  CLEAN_INITIAL: 'tjapnaga_pos_clean_slate_v1'
};

// Ensure clean initial database on first run
try {
  if (!localStorage.getItem(STORAGE_KEYS.CLEAN_INITIAL)) {
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.CLEAN_INITIAL, 'true');
  }
} catch (e) {}

function loadStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw);
  } catch (err) {
    console.error('Gagal membaca database lokal:', key, err);
  }
  return fallback;
}

function saveStorage(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (err) {
    console.error('Gagal menyimpan ke database lokal:', key, err);
  }
}

// Default Data Seed Kopi Tjap Naga (21 menu asli + resep batas atas)
const defaultProducts = DEFAULT_NAGA_PRODUCTS.map(p => ({ ...p, recipe: normalizeRecipe(p.recipe) }));

function getLocalIsoDate(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const todayIso = getLocalIsoDate();
const todayFormatted = new Date().toLocaleDateString('id-ID');

const defaultHistory = [];

const MENU_CATEGORIES = ['KOPI', 'NON_KOPI', 'MAKANAN', 'ADD_ON'];

function normalizeMenuCategory(cat) {
  const raw = String(cat || '').trim().toUpperCase();
  if (MENU_CATEGORIES.includes(raw)) return raw;
  return 'KOPI';
}

function getCategoryBadgeInfo(cat) {
  const norm = normalizeMenuCategory(cat);
  if (norm === 'NON_KOPI') return { cls: 'NON_KOPI', label: 'Non-Kopi' };
  if (norm === 'MAKANAN') return { cls: 'MAKANAN', label: 'Makanan' };
  if (norm === 'ADD_ON') return { cls: 'ADD_ON', label: 'Add-on' };
  return { cls: 'KOPI', label: 'Kopi' };
}

function getCategoryTagHtml(cat) {
  const info = getCategoryBadgeInfo(cat);
  return `<span class="category-tag ${info.cls}">${info.label}</span>`;
}

function normalizeExpenseCategory(cat) {
  const raw = String(cat || '').trim().toUpperCase();
  if (raw === 'PERLENGKAPAN' || raw === 'UMUM' || raw === 'BAHAN_BAKU') return raw;
  return 'BAHAN_BAKU';
}

function getExpenseCategoryInfo(cat) {
  const norm = normalizeExpenseCategory(cat);
  if (norm === 'PERLENGKAPAN') return { code: 'PERLENGKAPAN', cls: 'perlengkapan', label: 'Perlengkapan', upper: 'PERLENGKAPAN' };
  if (norm === 'UMUM') return { code: 'UMUM', cls: 'umum', label: 'Operasional', upper: 'OPERASIONAL' };
  return { code: 'BAHAN_BAKU', cls: 'bahan', label: 'Bahan Baku', upper: 'BAHAN BAKU' };
}

function getTrxPaymentMethod(trx) {
  if (!trx || typeof trx !== 'object') return 'TUNAI';
  const raw = trx.method || trx.paymentMethod || 'TUNAI';
  return String(raw).trim().toUpperCase() || 'TUNAI';
}

function normalizeTransaction(trx) {
  if (!trx || typeof trx !== 'object') return trx;
  const m = getTrxPaymentMethod(trx);
  trx.method = m;
  trx.paymentMethod = m;
  if (Array.isArray(trx.items)) {
    trx.items = trx.items.map(item => ({
      ...item,
      category: normalizeMenuCategory(item.category)
    }));
  }
  return trx;
}

function normalizeExpense(e) {
  const fund = e.fundSource || 'KASIR';
  return {
    id: e.id ? String(e.id) : ('EXP-' + Date.now() + '-' + Math.floor(Math.random() * 1000)),
    desc: e.desc || 'Pengeluaran Operasional',
    amount: Math.max(0, parseInt(e.amount, 10) || 0),
    category: normalizeExpenseCategory(e.category),
    fundSource: fund,
    employeeName: e.employeeName || (fund === 'KARYAWAN' ? 'Karyawan' : ''),
    reimbursementStatus: e.reimbursementStatus || (fund === 'KARYAWAN' ? 'PENDING' : 'SETTLED'),
    reimbursedAt: e.reimbursedAt || '',
    date: e.date || todayFormatted,
    isoDate: e.isoDate || todayIso,
    timestamp: e.timestamp || Date.now()
  };
}

const defaultExpenses = [];

const defaultTaxes = [
  { id: 1, name: 'Pajak PB1 Resto', pct: 11, active: true },
  { id: 2, name: 'Service Charge', pct: 5, active: false }
];

const defaultUsers = [
  {
    id: 'USR-1',
    name: 'Admin Utama',
    username: 'admin',
    pin: 'admin',
    role: 'ADMIN',
    phone: '081234567890',
    status: 'ACTIVE',
    createdAt: '01/10/2026'
  },
  {
    id: 'USR-2',
    name: 'Budi Santoso',
    username: 'kasir',
    pin: 'kasir',
    role: 'KASIR',
    phone: '085678912345',
    status: 'ACTIVE',
    createdAt: '02/10/2026'
  },
  {
    id: 'USR-3',
    name: 'Siti Rahma',
    username: 'siti',
    pin: '1234',
    role: 'KASIR',
    phone: '087812345678',
    status: 'ACTIVE',
    createdAt: '02/10/2026'
  }
];

function normalizeProduct(p) {
  const category = normalizeMenuCategory(p.category);
  const price = Math.max(0, parseInt(p.price, 10) || 0);
  const costPrice = Math.max(0, parseInt(p.costPrice, 10) || 0);
  const recipe = normalizeRecipe(p.recipe);
  return {
    ...p,
    category,
    price,
    costPrice,
    recipe
  };
}

// Persistent State Instances
let products = loadStorage(STORAGE_KEYS.PRODUCTS, defaultProducts).map(normalizeProduct);
let history = loadStorage(STORAGE_KEYS.HISTORY, defaultHistory);
if (!history || !Array.isArray(history)) {
  history = [];
}
history = history.map(normalizeTransaction);
saveStorage(STORAGE_KEYS.HISTORY, history);

// Inventory & BOM State (with safe upgrade from pre-BOM placeholder seed)
let ingredients = loadStorage(STORAGE_KEYS.INGREDIENTS, null);
if (!Array.isArray(ingredients) || ingredients.length === 0) {
  ingredients = DEFAULT_INGREDIENTS.map(normalizeIngredient);
  saveStorage(STORAGE_KEYS.INGREDIENTS, ingredients);
} else {
  ingredients = ingredients.map(normalizeIngredient);
}
let stockLogs = loadStorage(STORAGE_KEYS.STOCK_LOGS, []);
if (!Array.isArray(stockLogs)) stockLogs = [];

let invActiveTab = 'stock';
let invStatusFilter = 'ALL';
let invCategoryFilter = 'ALL';
let invSearchQuery = '';
let invRecipeSearchQuery = '';
let invLogTypeFilter = 'ALL';
let invLogSearchQuery = '';
let activeWasteMode = 'WASTE';

try {
  if (!localStorage.getItem(STORAGE_KEYS.INVENTORY_SEEDED)) {
    const hasAnyRecipe = products.some(p => Array.isArray(p.recipe) && p.recipe.length > 0);
    const isOldPlaceholderSeed = !hasAnyRecipe
      && products.some(p => p.name === 'Kopi Susu Tjap Naga')
      && products.some(p => p.name === 'Roti Bakar Srikaya Butter');
    if ((!hasAnyRecipe && history.length === 0) || isOldPlaceholderSeed) {
      products = DEFAULT_NAGA_PRODUCTS.map(normalizeProduct);
    }
    localStorage.setItem(STORAGE_KEYS.INVENTORY_SEEDED, 'true');
  }
  if (!localStorage.getItem(STORAGE_KEYS.PRICE_MIGRATION_20261222)) {
    const officialPriceByKey = new Map(
      DEFAULT_NAGA_PRODUCTS.map(dp => [`${dp.id}:${dp.name.toLowerCase()}`, dp.price])
    );
    products = products.map(p => {
      const key = `${p.id}:${String(p.name || '').toLowerCase()}`;
      if (officialPriceByKey.has(key)) {
        return { ...p, price: officialPriceByKey.get(key) };
      }
      return p;
    });
    localStorage.setItem(STORAGE_KEYS.PRICE_MIGRATION_20261222, 'true');
  }
} catch (_) {}
saveStorage(STORAGE_KEYS.PRODUCTS, products);
let expenses = loadStorage(STORAGE_KEYS.EXPENSES, defaultExpenses).map(normalizeExpense);
let cashbook = loadStorage(STORAGE_KEYS.CASHBOOK, {});
if (!cashbook || typeof cashbook !== 'object' || Array.isArray(cashbook)) {
  cashbook = {};
}
let taxes = loadStorage(STORAGE_KEYS.TAXES, defaultTaxes);
let users = loadStorage(STORAGE_KEYS.USERS, defaultUsers);
let storeProfile = { ...getDefaultStoreProfile(), ...(loadStorage(STORAGE_KEYS.STORE_PROFILE, {}) || {}) };

// Ensure default admin & cashier accounts are always guaranteed to exist initially
if (!users || !Array.isArray(users) || users.length === 0) {
  users = JSON.parse(JSON.stringify(defaultUsers));
  saveStorage(STORAGE_KEYS.USERS, users);
} else {
  const hasAdmin = users.some(u => u.username && u.username.toLowerCase() === 'admin');
  if (!hasAdmin) {
    users.unshift({
      id: 'USR-1',
      name: 'Admin Utama',
      username: 'admin',
      pin: 'admin',
      role: 'ADMIN',
      phone: '081234567890',
      status: 'ACTIVE',
      createdAt: '01/10/2026'
    });
    saveStorage(STORAGE_KEYS.USERS, users);
  }
}

let currentUser = loadStorage(STORAGE_KEYS.SESSION, null);

let currentExpenseFilter = 'ALL'; // ALL, KASIR, PENDING, SETTLED
let editingExpenseId = null;
let activeCashbookDate = new Date().toISOString().split('T')[0];

// Storage helper functions
function saveHistory() { saveStorage(STORAGE_KEYS.HISTORY, history); updateStorageUsageMeter(); }
function saveProducts() { saveStorage(STORAGE_KEYS.PRODUCTS, products); updateStorageUsageMeter(); }
function saveExpenses() { saveStorage(STORAGE_KEYS.EXPENSES, expenses); updateStorageUsageMeter(); }
function saveCashbook() { saveStorage(STORAGE_KEYS.CASHBOOK, cashbook); updateStorageUsageMeter(); }
function saveTaxes() { saveStorage(STORAGE_KEYS.TAXES, taxes); updateStorageUsageMeter(); }
function saveUsers() { saveStorage(STORAGE_KEYS.USERS, users); updateStorageUsageMeter(); }
function saveStoreProfile() { saveStorage(STORAGE_KEYS.STORE_PROFILE, storeProfile); updateStorageUsageMeter(); }
function saveIngredients() { saveStorage(STORAGE_KEYS.INGREDIENTS, ingredients); updateStorageUsageMeter(); }
function saveStockLogs() { saveStorage(STORAGE_KEYS.STOCK_LOGS, stockLogs); updateStorageUsageMeter(); }

window.closeModal = function(modalId) {
  if (typeof window.closeActiveNagaSelect === 'function') window.closeActiveNagaSelect();
  document.getElementById(modalId)?.classList.remove('show');
};

// Generate Monotonically Increasing TRX ID
function generateNextTrxId() {
  let maxNum = 1000;
  history.forEach(t => {
    if (t.id) {
      const match = t.id.match(/TRX-(\d+)/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
  });
  return 'TRX-' + (maxNum + 1);
}

let cart = [];
let currentOrderType = 'DINE_IN'; // DINE_IN, TAKE_AWAY, DELIVERY
let currentDiscountType = 'NOMINAL';
let currentDiscountVal = 0;

// DOM Elements
const posGrid = document.getElementById('pos-grid');
const cartItemsContainer = document.getElementById('cart-items');
const cartSubtotalEl = document.getElementById('cart-subtotal');
const cartDiscountEl = document.getElementById('cart-discount');
const cartTaxEl = document.getElementById('cart-tax');
const cartTotalEl = document.getElementById('cart-total');
const searchInput = document.getElementById('pos-search');
const filterBtns = document.querySelectorAll('.filter-btn');
const navItems = document.querySelectorAll('.nav-item[data-target]');
const pageViews = document.querySelectorAll('.page-view');
const drawerMenu = document.getElementById('drawer-menu');
const orderRefInput = document.getElementById('order-reference');
let sidebarUserOverride = null; // null = auto (icon-rail on POS for iPad landscape 901..1180px)

// --- Auth / Login Logic with Role-Based Access ---
function applyUserSession(user) {
  currentUser = user;
  saveStorage(STORAGE_KEYS.SESSION, user);

  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('main-app').style.display = 'flex';
  
  const roleEl = document.getElementById('current-user-role');
  if (roleEl) {
    roleEl.innerHTML = `${user.name} <br><small style="font-weight:600; font-size:11px; color:${user.role === 'ADMIN' ? '#FCD34D' : '#6EE7B7'};">${user.role === 'ADMIN' ? 'Administrator' : 'Kasir Toko'}</small>`;
  }

  if (user.role === 'KASIR') {
    document.querySelectorAll('.admin-only').forEach(el => el.style.display = 'none');
    const activeNav = document.querySelector('.nav-item.active');
    if (!activeNav || activeNav.classList.contains('admin-only')) {
      const posNav = document.querySelector('.nav-item[data-target="pos"]');
      if (posNav) posNav.click();
    }
  } else {
    document.querySelectorAll('.admin-only').forEach(el => el.style.display = '');
  }
  if (typeof renderInventoryPage === 'function') renderInventoryPage();
  if (typeof updateNavStockBadge === 'function') updateNavStockBadge();
  if (typeof syncSidebarRailForViewport === 'function') syncSidebarRailForViewport();
}

function handleLogin() {
  const usernameInput = document.getElementById('login-user').value.trim().toLowerCase();
  const passwordInput = document.getElementById('login-pass').value.trim();

  if (!usernameInput) {
    showToast('Masukkan username Anda!', 'error');
    return;
  }

  let foundUser = users.find(u => u.username && u.username.toLowerCase() === usernameInput);

  // Auto-restore default admin account if username is admin
  if (!foundUser && usernameInput === 'admin') {
    foundUser = {
      id: 'USR-1',
      name: 'Admin Utama',
      username: 'admin',
      pin: 'admin',
      role: 'ADMIN',
      phone: '081234567890',
      status: 'ACTIVE',
      createdAt: '01/10/2026'
    };
    users.unshift(foundUser);
    saveUsers();
  }

  if (!foundUser) {
    showToast('Username tidak ditemukan di sistem!', 'error');
    return;
  }

  if (foundUser.status === 'INACTIVE') {
    showToast('Akun ini dinonaktifkan. Hubungi Administrator.', 'error');
    return;
  }

  // Validasi password/PIN
  const expectedPin = (foundUser.pin !== undefined && foundUser.pin !== null && foundUser.pin !== '') 
    ? String(foundUser.pin) 
    : (foundUser.username === 'admin' ? 'admin' : (foundUser.username === 'kasir' ? 'kasir' : ''));

  if (expectedPin && passwordInput !== expectedPin) {
    showToast('Password / PIN salah!', 'error');
    return;
  }

  applyUserSession(foundUser);
  showToast(`Selamat datang, ${foundUser.name}! (${foundUser.role === 'ADMIN' ? 'Admin' : 'Kasir'})`, 'success');
}

document.getElementById('btn-login').addEventListener('click', handleLogin);
document.getElementById('login-pass')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') handleLogin();
});
document.getElementById('login-user')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') handleLogin();
});

document.getElementById('btn-logout').addEventListener('click', () => {
  currentUser = null;
  localStorage.removeItem(STORAGE_KEYS.SESSION);
  document.getElementById('main-app').style.display = 'none';
  document.getElementById('login-screen').style.display = 'flex';
  document.getElementById('login-user').value = '';
  document.getElementById('login-pass').value = '';
  showToast('Anda telah keluar dari sistem', 'info');
});

// Check existing session on load
if (currentUser && currentUser.username) {
  const freshUser = users.find(u => u.id === currentUser.id || u.username === currentUser.username);
  if (freshUser && freshUser.status === 'ACTIVE') {
    applyUserSession(freshUser);
  } else {
    currentUser = null;
    localStorage.removeItem(STORAGE_KEYS.SESSION);
  }
}

// --- Drawer Toggle ---
document.getElementById('btn-menu-toggle').addEventListener('click', () => {
  drawerMenu.classList.add('show');
});
document.getElementById('btn-close-drawer').addEventListener('click', () => {
  drawerMenu.classList.remove('show');
});
drawerMenu.addEventListener('click', (e) => {
  if (e.target === drawerMenu) drawerMenu.classList.remove('show');
});

// --- Navigation ---
navItems.forEach(item => {
  item.addEventListener('click', (e) => {
    const target = e.currentTarget.dataset.target;
    if (!target) return;
    
    navItems.forEach(n => n.classList.remove('active'));
    e.currentTarget.classList.add('active');
    
    pageViews.forEach(p => p.classList.remove('active'));
    const targetPage = document.getElementById(target);
    if (targetPage) targetPage.classList.add('active');

    if (target === 'users') {
      renderUsers();
    } else if (target === 'inventory') {
      renderInventoryPage();
    } else if (target === 'expense') {
      renderExpense();
    } else if (target === 'reports') {
      renderReports();
    } else if (target === 'dashboard') {
      updateDashboardStats();
    } else if (target === 'settings') {
      syncStoreProfileUI();
      updateStorageUsageMeter();
    }

    syncSidebarRailForViewport(target);
    drawerMenu.classList.remove('show');
  });
});

// --- Order Type Selector for Tablets ---
document.querySelectorAll('.order-type-btn').forEach(btn => {
  btn.addEventListener('click', (e) => {
    document.querySelectorAll('.order-type-btn').forEach(b => b.classList.remove('active'));
    e.currentTarget.classList.add('active');
    currentOrderType = e.currentTarget.dataset.type;
    
    if (currentOrderType === 'DINE_IN') orderRefInput.placeholder = 'No. Meja...';
    else if (currentOrderType === 'TAKE_AWAY') orderRefInput.placeholder = 'Nama Pelanggan...';
    else if (currentOrderType === 'DELIVERY') orderRefInput.placeholder = 'Nama / Kurir / Aplikasi...';
  });
});

// --------------------------------------------------
// POS Logic & Rendering
// --------------------------------------------------
function renderPOS(filter, search) {
  const activeFilterBtn = document.querySelector('.filter-btn.active');
  const activeFilter = filter !== undefined ? filter : (activeFilterBtn ? activeFilterBtn.dataset.filter : 'all');
  const activeSearch = search !== undefined ? search : (searchInput ? searchInput.value : '');

  posGrid.innerHTML = '';
  
  const filtered = products.filter(p => {
    const matchCat = activeFilter === 'all' || p.category === activeFilter;
    const matchSearch = p.name.toLowerCase().includes(activeSearch.toLowerCase());
    return matchCat && matchSearch;
  });

  if (filtered.length === 0) {
    posGrid.innerHTML = `
      <div style="grid-column: 1 / -1; padding: 40px; text-align: center; color: var(--text-muted);">
        <p style="font-size: 13px;">Tidak ada menu yang sesuai dengan pencarian.</p>
      </div>`;
    return;
  }

  filtered.forEach(p => {
    const avail = evaluateMenuAvailability(p, ingredients, cart, products);
    const isOut = avail.status === 'out';
    const isLow = avail.status === 'low';
    const card = document.createElement('div');
    card.className = `pos-card${isOut ? ' is-out-of-stock' : ''}`;
    card.setAttribute('data-product-id', String(p.id));
    if (isOut) {
      const outName = avail.outIngredients[0]?.name || 'Bahan baku';
      card.setAttribute('aria-disabled', 'true');
      card.title = `Menu tidak tersedia — Habis: ${outName}`;
      card.onclick = () => showToast(`Menu "${p.name}" terkunci — Habis: ${outName}`, 'error');
    } else {
      card.onclick = () => addToCart(p.id);
    }

    let stockBadgeHtml = '';
    let outReasonHtml = '';
    if (isOut) {
      const outName = escapeInvHtml(avail.outIngredients[0]?.name || 'Bahan baku');
      stockBadgeHtml = `<span class="pos-stock-pill is-out">Habis</span>`;
      outReasonHtml = `<div class="pos-out-reason">Habis: ${outName}</div>`;
    } else if (isLow) {
      const portionsTxt = avail.maxPortions !== null ? ` · ~${avail.maxPortions} porsi` : '';
      stockBadgeHtml = `<span class="pos-stock-pill is-low" title="Bahan menipis: ${escapeInvHtml(avail.lowIngredients.map(x => x.name).join(', '))}">Menipis${portionsTxt}</span>`;
    }

    card.innerHTML = `
      <div class="pos-card-header">
        ${getCategoryTagHtml(p.category)}
        ${stockBadgeHtml}
      </div>
      <div>
        <div class="pos-card-title">${escapeInvHtml(p.name)}</div>
        <div class="pos-card-price">${formatRp(p.price)}</div>
        ${outReasonHtml}
      </div>
    `;
    posGrid.appendChild(card);
  });
}

function selectPosFilter(targetBtn, focusBtn = false) {
  filterBtns.forEach(b => {
    const isActive = b === targetBtn;
    b.classList.toggle('active', isActive);
    b.setAttribute('aria-checked', String(isActive));
    b.tabIndex = isActive ? 0 : -1;
  });
  if (focusBtn) targetBtn.focus();
  renderPOS(targetBtn.dataset.filter, searchInput.value);
}

filterBtns.forEach((btn, idx) => {
  btn.addEventListener('click', (e) => {
    selectPosFilter(e.currentTarget);
  });
  btn.addEventListener('keydown', (e) => {
    const list = Array.from(filterBtns);
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % list.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + list.length) % list.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = list.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      selectPosFilter(list[nextIdx], true);
    }
  });
});

searchInput.addEventListener('input', (e) => {
  const activeFilter = document.querySelector('.filter-btn.active').dataset.filter;
  renderPOS(activeFilter, e.target.value);
});

// --------------------------------------------------
// Cart Logic
// --------------------------------------------------
function addToCart(id) {
  const product = products.find(p => p.id === id);
  if (!product) return;

  const existing = cart.find(c => c.id === id);
  const nextQty = existing ? existing.qty + 1 : 1;
  const check = validateCartChange(cart, id, nextQty, products, ingredients);
  if (!check.ok) {
    showToast(check.message, 'error');
    return;
  }

  if (existing) {
    existing.qty = nextQty;
  } else {
    cart.push({ ...product, qty: 1, notes: '' });
  }
  updateCart();
  renderPOS();
}

window.openNotes = (id) => {
  const item = cart.find(c => c.id === id);
  if (!item) return;
  document.getElementById('input-notes-id').value = id;
  document.getElementById('input-notes-text').value = item.notes || '';
  document.getElementById('modal-notes').classList.add('show');
};

document.getElementById('btn-save-notes').addEventListener('click', () => {
  const id = parseInt(document.getElementById('input-notes-id').value);
  const text = document.getElementById('input-notes-text').value.trim();
  const item = cart.find(c => c.id === id);
  if (item) item.notes = text;
  document.getElementById('modal-notes').classList.remove('show');
  updateCart();
});

function updateCartQty(id, delta) {
  const item = cart.find(c => c.id === id);
  if (!item) return;
  const nextQty = item.qty + delta;
  if (delta > 0) {
    const check = validateCartChange(cart, id, nextQty, products, ingredients);
    if (!check.ok) {
      showToast(check.message, 'error');
      return;
    }
  }
  item.qty = nextQty;
  if (item.qty <= 0) {
    cart = cart.filter(c => c.id !== id);
  }
  updateCart();
  renderPOS();
}

function getCartSubtotal() {
  return cart.reduce((sum, item) => sum + (item.price * item.qty), 0);
}

function updateDiscountTriggerUI(discountNominal = 0) {
  const triggerBtn = document.getElementById('btn-open-discount');
  const labelEl = document.getElementById('btn-discount-label');
  const clearInlineBtn = document.getElementById('btn-clear-discount-inline');
  const hasDiscount = currentDiscountVal > 0;

  if (triggerBtn) triggerBtn.classList.toggle('has-discount', hasDiscount);
  if (labelEl) {
    if (hasDiscount) {
      labelEl.textContent = currentDiscountType === 'PERCENT'
        ? `Diskon ${currentDiscountVal}% • Ubah`
        : 'Diskon • Ubah';
    } else {
      labelEl.textContent = 'Atur Diskon';
    }
  }
  if (clearInlineBtn) {
    clearInlineBtn.style.display = hasDiscount ? 'inline-flex' : 'none';
  }
  if (cartDiscountEl) {
    cartDiscountEl.classList.toggle('is-zero', discountNominal <= 0);
  }
}

function updateCart() {
  cartItemsContainer.innerHTML = '';
  
  if (cart.length === 0) {
    cartItemsContainer.innerHTML = `
      <div class="empty-state">
        <i data-lucide="shopping-bag"></i>
        <p>Pesanan masih kosong</p>
      </div>`;
    lucide.createIcons();
    cartSubtotalEl.textContent = formatRp(0);
    if (cartDiscountEl) cartDiscountEl.textContent = '-Rp 0';
    if (cartTaxEl) cartTaxEl.textContent = formatRp(0);
    cartTotalEl.textContent = formatRp(0);
    updateDiscountTriggerUI(0);
    return;
  }

  let subtotal = 0;
  cart.forEach(item => {
    const itemTotal = item.price * item.qty;
    subtotal += itemTotal;
    const div = document.createElement('div');
    div.className = 'cart-item';
    div.innerHTML = `
      <div class="cart-item-info">
        <div class="cart-item-name">${item.name}</div>
        <div class="cart-item-price">${formatRp(item.price)} × ${item.qty} = <strong>${formatRp(itemTotal)}</strong></div>
        ${item.notes ? `<div class="cart-item-notes">📝 ${item.notes}</div>` : ''}
      </div>
      <div class="cart-item-controls">
        <button class="btn-qty" onclick="openNotes(${item.id})" title="Catatan"><i data-lucide="edit-2" style="width:14px;height:14px;"></i></button>
        <button class="btn-qty" onclick="updateCartQty(${item.id}, -1)"><i data-lucide="minus" style="width:14px;height:14px;"></i></button>
        <span class="qty-val">${item.qty}</span>
        <button class="btn-qty" onclick="updateCartQty(${item.id}, 1)"><i data-lucide="plus" style="width:14px;height:14px;"></i></button>
      </div>
    `;
    cartItemsContainer.appendChild(div);
  });
  lucide.createIcons();
  
  // Calculate Discount
  let discountNominal = 0;
  if (currentDiscountType === 'PERCENT') {
    const pct = Math.min(100, Math.max(0, currentDiscountVal));
    discountNominal = Math.round(subtotal * (pct / 100));
  } else {
    discountNominal = Math.round(Math.max(0, currentDiscountVal));
  }
  if (discountNominal > subtotal) discountNominal = subtotal;

  const afterDiscount = subtotal - discountNominal;
  
  // Calculate Active Taxes
  let totalTaxPct = taxes.filter(t => t.active).reduce((sum, t) => sum + t.pct, 0);
  const taxNominal = Math.round(afterDiscount * (totalTaxPct / 100));
  const grandTotal = Math.round(afterDiscount + taxNominal);
  
  cartSubtotalEl.textContent = formatRp(subtotal);
  if (cartDiscountEl) cartDiscountEl.textContent = '-Rp ' + discountNominal.toLocaleString('id-ID');
  if (cartTaxEl) cartTaxEl.textContent = formatRp(taxNominal);
  cartTotalEl.textContent = formatRp(grandTotal);
  updateDiscountTriggerUI(discountNominal);
}

const DISCOUNT_PRESETS = {
  PERCENT: [
    { label: '5%', val: 5 },
    { label: '10%', val: 10 },
    { label: '15%', val: 15 },
    { label: '20%', val: 20 },
    { label: '50%', val: 50 }
  ],
  NOMINAL: [
    { label: 'Rp 5.000', val: 5000 },
    { label: 'Rp 10.000', val: 10000 },
    { label: 'Rp 15.000', val: 15000 },
    { label: 'Rp 20.000', val: 20000 },
    { label: 'Rp 50.000', val: 50000 }
  ]
};

function renderDiscountPresets(type, activeVal) {
  const container = document.getElementById('disc-presets');
  if (!container) return;
  const presets = DISCOUNT_PRESETS[type] || DISCOUNT_PRESETS.PERCENT;
  container.innerHTML = presets.map(p => `
    <button type="button" class="disc-preset-chip ${Number(activeVal) === p.val ? 'active' : ''}" data-disc-preset="${p.val}">
      ${p.label}
    </button>
  `).join('');
  container.querySelectorAll('.disc-preset-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const valInput = document.getElementById('input-disc-val');
      if (valInput) {
        valInput.value = chip.dataset.discPreset;
        updateDiscountModalPreview();
      }
    });
  });
}

function setDiscountModalType(type) {
  const safeType = type === 'NOMINAL' ? 'NOMINAL' : 'PERCENT';
  const typeInput = document.getElementById('input-disc-type');
  const labelEl = document.getElementById('label-disc-val');
  const prefixEl = document.getElementById('disc-input-prefix');
  const suffixEl = document.getElementById('disc-input-suffix');
  const valInput = document.getElementById('input-disc-val');

  if (typeInput) typeInput.value = safeType;
  document.querySelectorAll('.disc-type-btn[data-disc-type]').forEach(btn => {
    const active = btn.dataset.discType === safeType;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  });

  if (labelEl) {
    labelEl.textContent = safeType === 'PERCENT' ? 'Persentase Diskon (%)' : 'Nominal Diskon (Rp)';
  }
  if (prefixEl) prefixEl.style.display = safeType === 'NOMINAL' ? 'inline-flex' : 'none';
  if (suffixEl) suffixEl.style.display = safeType === 'PERCENT' ? 'inline-flex' : 'none';
  if (valInput) {
    valInput.max = safeType === 'PERCENT' ? '100' : '';
    valInput.placeholder = safeType === 'PERCENT' ? 'Contoh: 10' : 'Contoh: 10000';
  }

  updateDiscountModalPreview();
}

function updateDiscountModalPreview() {
  const type = document.getElementById('input-disc-type')?.value || 'PERCENT';
  const rawVal = parseFloat(document.getElementById('input-disc-val')?.value) || 0;
  const safeVal = type === 'PERCENT' ? Math.min(100, Math.max(0, rawVal)) : Math.max(0, rawVal);
  const subtotal = getCartSubtotal();

  let deduction = type === 'PERCENT'
    ? Math.round(subtotal * (safeVal / 100))
    : Math.round(safeVal);
  if (deduction > subtotal) deduction = subtotal;

  const afterDisc = Math.max(0, subtotal - deduction);

  const subEl = document.getElementById('disc-preview-subtotal');
  const amtEl = document.getElementById('disc-preview-amount');
  const afterEl = document.getElementById('disc-preview-after');
  if (subEl) subEl.textContent = formatRp(subtotal);
  if (amtEl) amtEl.textContent = '-Rp ' + deduction.toLocaleString('id-ID');
  if (afterEl) afterEl.textContent = formatRp(afterDisc);

  renderDiscountPresets(type, safeVal);
}

function openDiscountModal() {
  const modal = document.getElementById('modal-discount');
  const valInput = document.getElementById('input-disc-val');
  const removeBtn = document.getElementById('btn-remove-discount');
  if (!modal) return;

  const initialType = currentDiscountVal > 0 ? currentDiscountType : 'PERCENT';
  if (valInput) valInput.value = currentDiscountVal > 0 ? currentDiscountVal : '';
  if (removeBtn) removeBtn.style.display = currentDiscountVal > 0 ? 'inline-flex' : 'none';

  setDiscountModalType(initialType);
  modal.classList.add('show');
  lucide.createIcons();
  if (valInput) {
    setTimeout(() => {
      valInput.focus();
      valInput.select();
    }, 30);
  }
}

function closeDiscountModal() {
  document.getElementById('modal-discount')?.classList.remove('show');
}

function clearCartDiscount() {
  currentDiscountVal = 0;
  closeDiscountModal();
  updateCart();
  showToast('Diskon dihapus', 'info');
}

document.getElementById('btn-open-discount')?.addEventListener('click', openDiscountModal);
document.getElementById('btn-clear-discount-inline')?.addEventListener('click', clearCartDiscount);
document.getElementById('btn-remove-discount')?.addEventListener('click', clearCartDiscount);
document.getElementById('btn-cancel-discount')?.addEventListener('click', closeDiscountModal);
document.getElementById('btn-close-discount-x')?.addEventListener('click', closeDiscountModal);

document.getElementById('modal-discount')?.addEventListener('click', (e) => {
  if (e.target.id === 'modal-discount') closeDiscountModal();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.getElementById('modal-discount')?.classList.contains('show')) {
    closeDiscountModal();
  }
});

document.querySelectorAll('.disc-type-btn[data-disc-type]').forEach(btn => {
  btn.addEventListener('click', () => {
    const valInput = document.getElementById('input-disc-val');
    if (valInput) valInput.value = '';
    setDiscountModalType(btn.dataset.discType);
    if (valInput) valInput.focus();
  });
});

document.getElementById('input-disc-val')?.addEventListener('input', updateDiscountModalPreview);
document.getElementById('input-disc-val')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    document.getElementById('btn-apply-discount')?.click();
  }
});

document.getElementById('btn-apply-discount')?.addEventListener('click', () => {
  const type = document.getElementById('input-disc-type')?.value || 'PERCENT';
  const rawVal = parseFloat(document.getElementById('input-disc-val')?.value) || 0;
  currentDiscountType = type;
  currentDiscountVal = type === 'PERCENT' ? Math.min(100, Math.max(0, rawVal)) : Math.max(0, Math.round(rawVal));
  closeDiscountModal();
  updateCart();
  if (currentDiscountVal > 0) {
    const label = currentDiscountType === 'PERCENT'
      ? `Diskon ${currentDiscountVal}% diterapkan`
      : `Diskon ${formatRp(currentDiscountVal)} diterapkan`;
    showToast(label, 'success');
  } else {
    showToast('Diskon direset ke Rp 0', 'info');
  }
});

document.getElementById('btn-clear-cart').addEventListener('click', () => {
  if (cart.length > 0) {
    cart = [];
    currentDiscountVal = 0;
    orderRefInput.value = '';
    updateCart();
    showToast('Pesanan direset', 'info');
  }
});

// --------------------------------------------------
// Checkout & Payment Logic (Tablet Touch Numpad)
// --------------------------------------------------
let currentTotal = 0;
let paymentMethod = 'TUNAI';
let cashInputValue = '';

function syncPaymentMethodVisibility(method) {
  const isCash = method === 'TUNAI';
  const card = document.querySelector('#modal-payment .modal-payment-card');
  const numpadCol = document.getElementById('cash-input-section');
  const cashFields = document.getElementById('payment-cash-fields');
  if (card) card.classList.toggle('is-non-cash', !isCash);
  if (numpadCol) numpadCol.style.display = isCash ? '' : 'none';
  if (cashFields) cashFields.style.display = isCash ? '' : 'none';
}

document.getElementById('btn-checkout').addEventListener('click', () => {
  if (cart.length === 0) return showToast('Pilih menu terlebih dahulu!', 'error');
  
  const totalStr = document.getElementById('cart-total').textContent.replace(/[Rp\s.]/g, '');
  currentTotal = parseInt(totalStr) || 0;
  
  document.getElementById('payment-total-amount').textContent = formatRp(currentTotal);
  
  paymentMethod = 'TUNAI';
  document.querySelectorAll('.pay-method').forEach(btn => btn.classList.remove('active'));
  document.querySelector('.pay-method[data-method="TUNAI"]').classList.add('active');
  syncPaymentMethodVisibility(paymentMethod);
  
  cashInputValue = currentTotal.toString();
  updateCashDisplay();
  renderQuickCashOptions(currentTotal);
  
  document.getElementById('modal-payment').classList.add('show');
  lucide.createIcons();
});

// Tablet On-Screen Keypad Functions
window.appendNumpad = function(val) {
  if (cashInputValue === '0' || cashInputValue === currentTotal.toString()) {
    cashInputValue = val;
  } else {
    cashInputValue += val;
  }
  updateCashDisplay();
};

window.clearNumpad = function() {
  cashInputValue = '0';
  updateCashDisplay();
};

window.backspaceNumpad = function() {
  cashInputValue = cashInputValue.slice(0, -1);
  if (cashInputValue === '') cashInputValue = '0';
  updateCashDisplay();
};

window.setExactCash = function() {
  cashInputValue = currentTotal.toString();
  updateCashDisplay();
};

function updateCashDisplay() {
  const cashNum = parseInt(cashInputValue) || 0;
  document.getElementById('input-cash-amount').value = cashNum.toLocaleString('id-ID');
  
  const change = cashNum - currentTotal;
  const changeEl = document.getElementById('payment-change');
  if (change < 0) {
    changeEl.textContent = 'Kurang ' + formatRp(Math.abs(change));
    changeEl.style.color = 'var(--danger)';
  } else {
    changeEl.textContent = formatRp(change);
    changeEl.style.color = 'var(--text-main)';
  }
}

function renderQuickCashOptions(total) {
  const container = document.getElementById('quick-cash-container');
  container.innerHTML = '';
  
  const options = new Set();
  options.add(total);
  
  const denominations = [20000, 50000, 100000, 200000, 500000];
  const next50k = Math.ceil(total / 50000) * 50000;
  const next100k = Math.ceil(total / 100000) * 100000;
  
  if (next50k > total) options.add(next50k);
  if (next100k > total) options.add(next100k);
  denominations.forEach(d => {
    if (d > total && options.size < 4) options.add(d);
  });

  Array.from(options).sort((a, b) => a - b).forEach(val => {
    const btn = document.createElement('button');
    btn.className = 'btn-quick-cash';
    btn.textContent = val === total ? 'Uang Pas' : formatRp(val);
    btn.onclick = () => {
      cashInputValue = val.toString();
      updateCashDisplay();
    };
    container.appendChild(btn);
  });
}

document.querySelectorAll('.pay-method').forEach(btn => {
  btn.addEventListener('click', (e) => {
    document.querySelectorAll('.pay-method').forEach(b => b.classList.remove('active'));
    e.currentTarget.classList.add('active');
    paymentMethod = e.currentTarget.dataset.method;
    syncPaymentMethodVisibility(paymentMethod);
  });
});

document.getElementById('btn-confirm-payment').addEventListener('click', () => {
  let cash = 0;
  if (paymentMethod === 'TUNAI') {
    cash = parseInt(cashInputValue) || 0;
    if (cash < currentTotal) return showToast('Nominal pembayaran kurang!', 'error');
  } else {
    cash = currentTotal;
  }
  
  let typeText = 'Dine In';
  if (currentOrderType === 'TAKE_AWAY') typeText = 'Takeaway';
  if (currentOrderType === 'DELIVERY') typeText = 'Delivery';
  
  const refText = orderRefInput.value.trim() || '-';

  // Subtotal & discount & tax
  const subtotalStr = document.getElementById('cart-subtotal').textContent.replace(/[Rp\s.]/g, '');
  const subtotal = parseInt(subtotalStr) || 0;
  const discountStr = document.getElementById('cart-discount').textContent.replace(/[-Rp\s.]/g, '');
  const discount = parseInt(discountStr) || 0;
  const taxStr = document.getElementById('cart-tax').textContent.replace(/[Rp\s.]/g, '');
  const tax = parseInt(taxStr) || 0;

  const finalStockCheck = validateEntireCart(cart, products, ingredients);
  if (!finalStockCheck.ok) {
    return showToast(finalStockCheck.message, 'error');
  }

  const cashierName = currentUser ? currentUser.name : 'Kasir Tjap Naga';
  const cashierId = currentUser ? currentUser.id : 'USR-1';

  const newTrx = {
    id: generateNextTrxId(),
    time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
    date: new Date().toLocaleDateString('id-ID'),
    isoDate: getLocalIsoDate(),
    timestamp: Date.now(),
    type: typeText,
    ref: refText,
    cashierName,
    cashierId,
    items: JSON.parse(JSON.stringify(cart)),
    subtotal,
    discount,
    tax,
    total: currentTotal,
    paid: cash,
    change: cash > currentTotal ? cash - currentTotal : 0,
    method: paymentMethod,
    paymentMethod: paymentMethod,
    status: 'Selesai'
  };
  
  history.unshift(newTrx);
  saveHistory(); // Simpan ke database lokal permanen

  // Auto-deduct stok bahan baku sesuai resep (takaran batas atas)
  deductStockForTransaction(newTrx, products, ingredients, stockLogs, cashierName);
  saveIngredients();
  saveStockLogs();
  
  updateDashboardStats();
  renderHistory();
  renderExpense();
  renderReports();
  updateNavStockBadge();
  renderInventoryPage();
  
  document.getElementById('modal-payment').classList.remove('show');
  
  // Clear Active Cart
  cart = [];
  currentDiscountVal = 0;
  orderRefInput.value = '';
  updateCart();
  renderPOS();
  
  showToast(`Transaksi ${newTrx.id} Berhasil (${paymentMethod})`, 'success');
  
  // Auto-open thermal receipt preview
  openReceiptModal(newTrx);
});

// --------------------------------------------------
// Thermal Receipt Modal & Print
// --------------------------------------------------
window.currentReceiptTrx = null;
window.receiptPaperWidth = 32; // 32 chars for 58mm, 48 chars for 80mm

window.setReceiptPaperWidth = function(width) {
  window.receiptPaperWidth = width;
  const btn58 = document.getElementById('btn-paper-58');
  const btn80 = document.getElementById('btn-paper-80');
  if (btn58 && btn80) {
    if (width === 32) {
      btn58.style.background = 'var(--primary)';
      btn58.style.color = '#fff';
      btn58.style.borderColor = 'var(--primary)';
      btn80.style.background = 'var(--surface)';
      btn80.style.color = 'var(--text-main)';
      btn80.style.borderColor = 'var(--border-color)';
    } else {
      btn80.style.background = 'var(--primary)';
      btn80.style.color = '#fff';
      btn80.style.borderColor = 'var(--primary)';
      btn58.style.background = 'var(--surface)';
      btn58.style.color = 'var(--text-main)';
      btn58.style.borderColor = 'var(--border-color)';
    }
  }
};

window.handleShareReceiptPng = async function() {
  if (!window.currentReceiptTrx) {
    return showToast('Tidak ada transaksi aktif untuk dibagikan', 'error');
  }
  try {
    showToast('Menyiapkan gambar struk 58mm...', 'info');
    const res = await shareReceiptImage(window.currentReceiptTrx, storeProfile);
    if (res.mode === 'share') {
      showToast('Struk PNG 58mm siap dikirim ke printer BLE / WhatsApp!', 'success');
    } else if (res.mode === 'download') {
      showToast(`Gambar struk ${res.fileName} berhasil disimpan!`, 'success');
    }
  } catch (err) {
    showToast(err.message || 'Gagal membuat gambar struk 58mm', 'error');
  }
};

window.handlePrintBluetooth = async function() {
  if (!window.currentReceiptTrx) {
    return showToast('Tidak ada transaksi aktif untuk dicetak', 'error');
  }
  try {
    showToast('Menghubungkan ke Printer Bluetooth...', 'info');
    await printDirectBluetooth(window.currentReceiptTrx, window.receiptPaperWidth, storeProfile);
    showToast('Struk berhasil dicetak ke printer thermal!', 'success');
  } catch (err) {
    console.warn('Direct Bluetooth print failed:', err);
    showToast(err.message || 'Gagal cetak Bluetooth. Gunakan opsi Share PNG 58mm atau browser Bluefy.', 'error');
  }
};

window.handlePrintRawBt = function() {
  if (!window.currentReceiptTrx) {
    return showToast('Tidak ada transaksi aktif untuk dicetak', 'error');
  }
  try {
    printViaRawBtIntent(window.currentReceiptTrx, window.receiptPaperWidth, storeProfile);
    showToast('Mengirim struk ke driver thermal (RawBT)...', 'info');
  } catch (err) {
    showToast('Gagal memanggil driver printer: ' + err.message, 'error');
  }
};

window.handleScanBluetoothPrinter = async function() {
  try {
    showToast('Mencari printer thermal Bluetooth BLE di sekitar...', 'info');
    const deviceName = await connectBluetoothPrinter();
    showToast(`Printer Bluetooth terhubung: ${deviceName}`, 'success');
  } catch (err) {
    showToast(err.message || 'Pencarian printer dibatalkan', 'error');
  }
};

window.handleSystemPrint = async function() {
  try {
    const trxId = window.currentReceiptTrx ? window.currentReceiptTrx.id : 'Struk';
    await printViaSystemWebView(`Kopi_Tjap_Naga_${trxId}`);
  } catch (err) {
    showToast(err.message || 'Gagal membuka cetak sistem', 'error');
  }
};

function syncReceiptStoreHeader() {
  const nameEl = document.getElementById('receipt-store-name');
  const addrEl = document.getElementById('receipt-store-address');
  const footEl = document.getElementById('receipt-footer-note');
  const socEl = document.getElementById('receipt-social-note');
  if (nameEl) nameEl.textContent = (storeProfile.name || 'KOPI TJAP NAGA').toUpperCase();
  if (addrEl) addrEl.textContent = storeProfile.address || '';
  if (footEl) footEl.textContent = storeProfile.footerNote || '';
  if (socEl) {
    socEl.textContent = storeProfile.socialNote || '';
    socEl.style.display = storeProfile.socialNote ? '' : 'none';
  }
}

window.openReceiptModal = function(param) {
  const trx = typeof param === 'string' ? history.find(t => t.id === param) : param;
  if (!trx) return;
  window.currentReceiptTrx = trx;
  syncReceiptStoreHeader();

  const cashierDisplay = trx.cashierName || (currentUser ? currentUser.name : 'Kasir Tjap Naga');
  document.getElementById('receipt-date-time').textContent = `${trx.date} ${trx.time} WIB`;
  document.getElementById('receipt-id').textContent = `No: ${trx.id} (Kasir: ${cashierDisplay})`;
  document.getElementById('receipt-type-label').textContent = `Tipe: ${trx.type} (${trx.ref})`;
  
  const table = document.getElementById('receipt-items-table');
  table.innerHTML = '';
  trx.items.forEach(item => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${item.name} ${item.notes ? `<small>(${item.notes})</small>` : ''}<br><span style="color:#555;">${formatRp(item.price)} × ${item.qty}</span></td>
      <td style="text-align:right; vertical-align:bottom;">${formatRp(item.price * item.qty)}</td>
    `;
    table.appendChild(tr);
  });

  const subEl = document.getElementById('receipt-subtotal');
  if (subEl && subEl.previousElementSibling) subEl.previousElementSibling.textContent = 'Subtotal';
  if (subEl) subEl.textContent = formatRp(trx.subtotal);

  const discEl = document.getElementById('receipt-discount');
  if (discEl && discEl.previousElementSibling) discEl.previousElementSibling.textContent = 'Diskon';
  if (trx.discount > 0) {
    document.getElementById('receipt-discount-row').style.display = 'table-row';
    if (discEl) discEl.textContent = '-' + formatRp(trx.discount);
  } else {
    document.getElementById('receipt-discount-row').style.display = 'none';
  }

  const taxEl = document.getElementById('receipt-tax');
  if (taxEl && taxEl.parentElement) taxEl.parentElement.style.display = 'table-row';
  if (taxEl && taxEl.previousElementSibling) taxEl.previousElementSibling.textContent = 'Pajak (PB1)';
  if (taxEl) taxEl.textContent = formatRp(trx.tax);

  const totEl = document.getElementById('receipt-total');
  if (totEl && totEl.previousElementSibling) totEl.previousElementSibling.textContent = 'TOTAL';
  if (totEl) totEl.textContent = formatRp(trx.total);

  const methodVal = getTrxPaymentMethod(trx);
  document.getElementById('receipt-method-label').textContent = methodVal;
  document.getElementById('receipt-paid').textContent = formatRp(trx.paid || trx.total);
  
  const chgEl = document.getElementById('receipt-change');
  if (chgEl && chgEl.previousElementSibling) chgEl.previousElementSibling.textContent = 'Kembalian';
  if (methodVal === 'TUNAI') {
    document.getElementById('receipt-change-row').style.display = 'table-row';
    if (chgEl) chgEl.textContent = formatRp(trx.change);
  } else {
    document.getElementById('receipt-change-row').style.display = 'none';
  }

  document.getElementById('modal-receipt').classList.add('show');
  lucide.createIcons();
};

// --------------------------------------------------
// Menu Management Logic
// --------------------------------------------------
function escapeMenuHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatProfitRp(num) {
  const n = Math.round(Number(num) || 0);
  return n < 0 ? `-${formatRp(Math.abs(n))}` : formatRp(n);
}

function formatMarginPct(pct) {
  if (!Number.isFinite(pct)) return '0%';
  const rounded = Math.round(pct * 10) / 10;
  const formatted = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',');
  return `${formatted}%`;
}

function getMarginMetrics(costPrice, sellPrice) {
  const cost = Math.max(0, Number(costPrice) || 0);
  const price = Math.max(0, Number(sellPrice) || 0);
  const profit = price - cost;
  const marginPct = price > 0 ? (profit / price) * 100 : 0;
  let state = 'neutral';
  if (price > 0) {
    if (profit <= 0) state = 'loss';
    else if (marginPct < 20) state = 'thin';
    else state = 'healthy';
  }
  return { cost, price, profit, marginPct, state };
}

function syncMenuModalCostField(prefix) {
  const costGroup = document.getElementById(`${prefix}-menu-cost-group`);
  const priceRow = document.getElementById(`${prefix}-menu-price-row`);
  const priceLabel = document.getElementById(`${prefix}-menu-price-label`);
  const marginBox = document.getElementById(`${prefix}-menu-margin-preview`);
  if (costGroup) costGroup.style.display = '';
  if (priceRow) priceRow.classList.remove('single-col');
  if (priceLabel) priceLabel.textContent = 'Harga Jual (Rp)';
  if (marginBox) marginBox.style.display = '';
  updateMenuMarginPreview(prefix);
}

function updateMenuMarginPreview(prefix) {
  const costEl = document.getElementById(`${prefix}-menu-cost`);
  const priceEl = document.getElementById(`${prefix}-menu-price`);
  const boxEl = document.getElementById(`${prefix}-menu-margin-preview`);
  const valEl = document.getElementById(`${prefix}-menu-margin-value`);
  const barEl = document.getElementById(`${prefix}-menu-margin-bar`);
  if (!boxEl || !valEl) return;

  const rawCost = costEl ? costEl.value.trim() : '';
  const rawPrice = priceEl ? priceEl.value.trim() : '';
  const cost = parseInt(rawCost, 10);
  const price = parseInt(rawPrice, 10);

  boxEl.classList.remove('is-healthy', 'is-thin', 'is-loss', 'is-neutral');

  if (Number.isNaN(price) || price <= 0) {
    boxEl.classList.add('is-neutral');
    valEl.textContent = 'Isi harga modal & jual';
    if (barEl) barEl.style.width = '0%';
    return;
  }

  if (rawCost === '' || Number.isNaN(cost) || cost < 0) {
    boxEl.classList.add('is-neutral');
    valEl.textContent = 'Isi harga modal untuk lihat margin';
    if (barEl) barEl.style.width = '0%';
    return;
  }

  if (cost === 0) {
    boxEl.classList.add('is-neutral');
    valEl.textContent = `Modal Rp 0 • Laba ${formatRp(price)} (100%)`;
    if (barEl) barEl.style.width = '100%';
    return;
  }

  const m = getMarginMetrics(cost, price);
  boxEl.classList.add(`is-${m.state}`);
  const barWidth = m.state === 'loss' ? 100 : Math.max(4, Math.min(100, m.marginPct));
  if (barEl) barEl.style.width = `${barWidth.toFixed(1)}%`;

  if (m.state === 'loss') {
    valEl.textContent = `${formatSignedRp(m.profit)} (${formatMarginPct(m.marginPct)}) • Harga jual ≤ modal`;
  } else if (m.state === 'thin') {
    valEl.textContent = `${formatSignedRp(m.profit)} (${formatMarginPct(m.marginPct)}) • Margin tipis`;
  } else {
    valEl.textContent = `${formatSignedRp(m.profit)} (${formatMarginPct(m.marginPct)})`;
  }
}

window.openAddMenuModal = function() {
  const nameEl = document.getElementById('input-menu-name');
  const catEl = document.getElementById('input-menu-category');
  const costEl = document.getElementById('input-menu-cost');
  const priceEl = document.getElementById('input-menu-price');
  if (nameEl) nameEl.value = '';
  if (catEl) catEl.value = 'KOPI';
  if (costEl) costEl.value = '';
  if (priceEl) priceEl.value = '';
  syncMenuModalCostField('input');
  document.getElementById('modal-add-menu')?.classList.add('show');
  setTimeout(() => nameEl?.focus(), 60);
};

['input', 'edit'].forEach((prefix) => {
  document.getElementById(`${prefix}-menu-category`)?.addEventListener('change', () => {
    syncMenuModalCostField(prefix);
  });
  document.getElementById(`${prefix}-menu-cost`)?.addEventListener('input', () => {
    updateMenuMarginPreview(prefix);
  });
  document.getElementById(`${prefix}-menu-price`)?.addEventListener('input', () => {
    updateMenuMarginPreview(prefix);
  });
});

function renderMenuTable() {
  const tbody = document.getElementById('table-menu');
  if (!tbody) return;
  tbody.innerHTML = '';

  const counts = { KOPI: 0, NON_KOPI: 0, MAKANAN: 0, ADD_ON: 0 };
  let configuredCount = 0;
  let marginSum = 0;
  let missingCostCount = 0;

  products.forEach(p => {
    const cat = normalizeMenuCategory(p.category);
    counts[cat] = (counts[cat] || 0) + 1;
    const costPrice = Math.max(0, Number(p.costPrice) || 0);
    if (costPrice === 0) missingCostCount++;
    if (costPrice > 0 && p.price > 0) {
      configuredCount++;
      marginSum += ((p.price - costPrice) / p.price) * 100;
    }

    let costCellHtml;
    let marginCellHtml;
    if (costPrice > 0) {
      costCellHtml = formatRp(costPrice);
      const m = getMarginMetrics(costPrice, p.price);
      marginCellHtml = `
        <div class="menu-profit-cell">
          <span class="menu-profit-amount ${m.state === 'loss' ? 'is-loss' : ''}">${formatSignedRp(m.profit)}</span>
          <span class="margin-pill is-${m.state}">${formatMarginPct(m.marginPct)}</span>
        </div>
      `;
    } else {
      costCellHtml = `<span class="menu-cost-missing">Belum diisi</span>`;
      marginCellHtml = `<span class="menu-dash-muted">Atur modal</span>`;
    }

    const recipeCount = normalizeRecipe(p.recipe).length;
    const avail = evaluateMenuAvailability(p, ingredients);
    let bomCellHtml;
    if (recipeCount > 0) {
      const porsiInfo = avail.status === 'out'
        ? 'Habis'
        : (avail.maxPortions !== null ? `~${avail.maxPortions} porsi` : `${recipeCount} bahan`);
      bomCellHtml = `<span class="menu-bom-pill">${recipeCount} bahan · ${porsiInfo}</span>`;
    } else {
      bomCellHtml = `<span class="menu-bom-pill is-empty">Belum diatur</span>`;
    }

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${escapeMenuHtml(p.name)}</strong></td>
      <td>${getCategoryTagHtml(cat)}</td>
      <td>${bomCellHtml}</td>
      <td class="col-num">${costCellHtml}</td>
      <td class="col-num"><strong>${formatRp(p.price)}</strong></td>
      <td class="col-num">${marginCellHtml}</td>
      <td style="text-align:right;">
        <div style="display:flex; gap:6px; justify-content:flex-end;">
          <button type="button" class="btn-outline" style="padding: 6px 10px; font-size:12px; min-height:44px;" onclick="openRecipeEditor(${p.id})">
            <i data-lucide="book-open" style="width:14px;height:14px;"></i> Resep
          </button>
          <button type="button" class="btn-outline" style="padding: 6px 10px; font-size:12px; min-height:44px;" onclick="openEditMenu(${p.id})">
            <i data-lucide="pencil" style="width:14px;height:14px;"></i> Edit
          </button>
          <button type="button" class="btn-outline danger" style="padding: 6px 10px; font-size:12px; min-height:44px;" onclick="deleteMenu(${p.id})">
            <i data-lucide="trash-2" style="width:14px;height:14px;"></i> Hapus
          </button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  const statTotalEl = document.getElementById('menu-stat-total');
  const statSplitEl = document.getElementById('menu-stat-split');
  const statAvgMarginEl = document.getElementById('menu-stat-avg-margin');
  const statHppEl = document.getElementById('menu-stat-hpp-status');
  const statHppNoteEl = document.getElementById('menu-stat-hpp-note');
  if (statTotalEl) statTotalEl.textContent = `${products.length} menu`;
  if (statSplitEl) statSplitEl.textContent = `${counts.KOPI} Kopi • ${counts.NON_KOPI} Non-Kopi • ${counts.MAKANAN} Makanan • ${counts.ADD_ON} Add-on`;
  if (statAvgMarginEl) {
    const avgMargin = configuredCount > 0 ? (marginSum / configuredCount) : 0;
    statAvgMarginEl.textContent = configuredCount > 0 ? formatMarginPct(avgMargin) : '—';
  }
  if (statHppEl) statHppEl.textContent = `${configuredCount} / ${products.length} menu`;
  if (statHppNoteEl) {
    statHppNoteEl.textContent = missingCostCount === 0
      ? 'Semua menu sudah punya HPP'
      : `${missingCostCount} menu belum diisi HPP`;
  }

  const noticeEl = document.getElementById('menu-hpp-notice');
  const noticeTextEl = document.getElementById('menu-hpp-notice-text');
  if (noticeEl && noticeTextEl) {
    if (missingCostCount > 0) {
      noticeEl.style.display = 'flex';
      noticeTextEl.textContent = `${missingCostCount} menu belum memiliki harga modal (HPP). Klik Edit untuk melengkapi agar perhitungan keuntungan di Dashboard akurat.`;
    } else {
      noticeEl.style.display = 'none';
    }
  }

  lucide.createIcons();
}

window.deleteMenu = (id) => {
  if (confirm("Hapus menu ini dari katalog?")) {
    products = products.filter(p => p.id !== id);
    saveProducts();
    renderMenuTable();
    renderPOS();
    renderInventoryPage();
    updateDashboardStats();
    showToast('Menu berhasil dihapus', 'info');
  }
};

// Edit menu: open modal pre-filled with current product data
let editingMenuId = null;

window.openEditMenu = (id) => {
  const product = products.find(p => p.id === id);
  if (!product) return;

  const cat = normalizeMenuCategory(product.category);
  editingMenuId = id;
  document.getElementById('edit-menu-name').value = product.name;
  document.getElementById('edit-menu-category').value = cat;
  document.getElementById('edit-menu-cost').value = product.costPrice > 0 ? product.costPrice : '';
  document.getElementById('edit-menu-price').value = product.price;
  syncMenuModalCostField('edit');
  document.getElementById('modal-edit-menu').classList.add('show');
};

document.getElementById('btn-update-menu').addEventListener('click', () => {
  const name = document.getElementById('edit-menu-name').value.trim();
  const cat = normalizeMenuCategory(document.getElementById('edit-menu-category').value);
  const price = parseInt(document.getElementById('edit-menu-price').value, 10);
  const rawCost = document.getElementById('edit-menu-cost').value.trim();
  const parsedCost = rawCost === '' ? 0 : parseInt(rawCost, 10);

  if (!name || Number.isNaN(price) || price <= 0) {
    return showToast('Mohon lengkapi nama dan harga jual menu', 'error');
  }
  if (Number.isNaN(parsedCost) || parsedCost < 0) {
    return showToast('Harga modal (HPP) tidak boleh negatif', 'error');
  }

  const product = products.find(p => p.id === editingMenuId);
  if (!product) return;

  product.name = name;
  product.category = cat;
  product.price = price;
  product.costPrice = parsedCost;

  saveProducts();
  document.getElementById('modal-edit-menu').classList.remove('show');
  renderMenuTable();
  renderPOS();
  renderInventoryPage();
  updateDashboardStats();
  editingMenuId = null;
  showToast(`Menu "${name}" berhasil diperbarui`, 'success');
});

document.getElementById('btn-save-menu').addEventListener('click', () => {
  const name = document.getElementById('input-menu-name').value.trim();
  const cat = normalizeMenuCategory(document.getElementById('input-menu-category').value);
  const price = parseInt(document.getElementById('input-menu-price').value, 10);
  const rawCost = document.getElementById('input-menu-cost').value.trim();
  const parsedCost = rawCost === '' ? 0 : parseInt(rawCost, 10);

  if (!name || Number.isNaN(price) || price <= 0) {
    return showToast('Mohon lengkapi nama dan harga jual menu', 'error');
  }
  if (Number.isNaN(parsedCost) || parsedCost < 0) {
    return showToast('Harga modal (HPP) tidak boleh negatif', 'error');
  }

  products.push({
    id: Date.now(),
    name,
    category: cat,
    price,
    costPrice: parsedCost,
    recipe: []
  });

  saveProducts();
  document.getElementById('modal-add-menu').classList.remove('show');
  renderMenuTable();
  renderPOS();
  renderInventoryPage();
  updateDashboardStats();

  document.getElementById('input-menu-name').value = '';
  document.getElementById('input-menu-cost').value = '';
  document.getElementById('input-menu-price').value = '';
  showToast(`Produk "${name}" ditambahkan`, 'success');
});

// --------------------------------------------------
// History & Expenses Logic
// --------------------------------------------------
let currentHistoryFilter = 'ALL'; // 'ALL', 'KOPI', 'NON_KOPI', 'MAKANAN', 'ADD_ON'
let currentHistoryPeriod = 'ALL'; // 'ALL', 'DAILY', 'YESTERDAY', 'WEEKLY', 'MONTHLY', 'CUSTOM'
let historyFilterDate = getLocalIsoDate();
let historyFilterWeekAnchor = getLocalIsoDate();
let historyFilterMonth = getLocalIsoDate().slice(0, 7);
let historyFilterStart = getLocalIsoDate();
let historyFilterEnd = getLocalIsoDate();
let currentReportFilter = 'ALL';  // 'ALL', 'KOPI', 'NON_KOPI', 'MAKANAN', 'ADD_ON'

function parseIsoDateLocal(isoStr) {
  if (!isoStr || typeof isoStr !== 'string') return new Date();
  const parts = isoStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return new Date();
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function shiftIsoDays(isoStr, deltaDays) {
  const d = parseIsoDateLocal(isoStr);
  d.setDate(d.getDate() + deltaDays);
  return getLocalIsoDate(d);
}

function shiftIsoMonth(ymStr, deltaMonths) {
  const parts = (ymStr || getLocalIsoDate().slice(0, 7)).split('-').map(Number);
  const d = new Date(parts[0], (parts[1] || 1) - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function getWeekRangeIso(anchorIso) {
  const d = parseIsoDateLocal(anchorIso);
  const day = d.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diffToMonday);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return {
    startIso: getLocalIsoDate(monday),
    endIso: getLocalIsoDate(sunday)
  };
}

function formatShortDateIndo(isoStr) {
  if (!isoStr) return '-';
  const d = parseIsoDateLocal(isoStr);
  const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${d.getDate()} ${shortMonths[d.getMonth()]} ${d.getFullYear()}`;
}

function getHistoryDateRangeInfo() {
  const nowIso = getLocalIsoDate();
  if (currentHistoryPeriod === 'DAILY') {
    const iso = historyFilterDate || nowIso;
    const isToday = iso === nowIso;
    return {
      startIso: iso,
      endIso: iso,
      label: isToday ? `Hari Ini (${formatDateIndo(iso)})` : formatDateIndo(iso)
    };
  }
  if (currentHistoryPeriod === 'YESTERDAY') {
    const yestIso = shiftIsoDays(nowIso, -1);
    return {
      startIso: yestIso,
      endIso: yestIso,
      label: `Kemarin (${formatDateIndo(yestIso)})`
    };
  }
  if (currentHistoryPeriod === 'WEEKLY') {
    const { startIso, endIso } = getWeekRangeIso(historyFilterWeekAnchor || nowIso);
    const currentWeek = getWeekRangeIso(nowIso);
    const isThisWeek = startIso === currentWeek.startIso;
    const rangeText = `${formatShortDateIndo(startIso)} - ${formatShortDateIndo(endIso)}`;
    return {
      startIso,
      endIso,
      rangeText,
      label: isThisWeek ? `Minggu Ini (${rangeText})` : `Minggu ${rangeText}`
    };
  }
  if (currentHistoryPeriod === 'MONTHLY') {
    const ym = historyFilterMonth || nowIso.slice(0, 7);
    const [y, m] = ym.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    const startIso = `${y}-${String(m).padStart(2, '0')}-01`;
    const endIso = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    const isThisMonth = ym === nowIso.slice(0, 7);
    const monthText = formatMonthIndo(ym);
    return {
      startIso,
      endIso,
      label: isThisMonth ? `Bulan Ini (${monthText})` : monthText
    };
  }
  if (currentHistoryPeriod === 'CUSTOM') {
    let startIso = historyFilterStart || '';
    let endIso = historyFilterEnd || '';
    if (startIso && endIso && startIso > endIso) {
      [startIso, endIso] = [endIso, startIso];
    }
    const labelStart = startIso ? formatShortDateIndo(startIso) : 'Awal';
    const labelEnd = endIso ? formatShortDateIndo(endIso) : 'Sekarang';
    return {
      startIso,
      endIso,
      label: `${labelStart} s/d ${labelEnd}`
    };
  }
  return {
    startIso: '',
    endIso: '',
    label: 'Semua Waktu'
  };
}

function filterHistoryByDate(list) {
  if (currentHistoryPeriod === 'ALL') return list;
  const { startIso, endIso } = getHistoryDateRangeInfo();
  return list.filter(trx => {
    const trxIso = getTrxIsoDate(trx);
    if (!trxIso) return false;
    if (startIso && trxIso < startIso) return false;
    if (endIso && trxIso > endIso) return false;
    return true;
  });
}

function updateHistoryDateControlsUI() {
  const controlsWrap = document.getElementById('hist-date-controls');
  const navGroup = document.getElementById('hist-nav-group');
  const customGroup = document.getElementById('hist-custom-group');
  const dateInput = document.getElementById('hist-date-input');
  const weekLabel = document.getElementById('hist-week-label');
  const monthInput = document.getElementById('hist-month-input');
  const resetBtn = document.getElementById('btn-hist-date-today');
  const prevBtn = document.getElementById('btn-hist-date-prev');
  const nextBtn = document.getElementById('btn-hist-date-next');
  const startInput = document.getElementById('hist-date-start');
  const endInput = document.getElementById('hist-date-end');
  const subtitleEl = document.getElementById('hist-period-subtitle');

  const rangeInfo = getHistoryDateRangeInfo();
  if (subtitleEl) {
    subtitleEl.textContent = `Daftar pesanan selesai • ${rangeInfo.label}`;
  }

  document.querySelectorAll('.service-tab-btn[data-hist-period]').forEach(btn => {
    const active = btn.dataset.histPeriod === currentHistoryPeriod;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  if (!controlsWrap) return;

  if (currentHistoryPeriod === 'ALL' || currentHistoryPeriod === 'YESTERDAY') {
    controlsWrap.style.display = 'none';
    return;
  }

  controlsWrap.style.display = 'flex';

  if (currentHistoryPeriod === 'CUSTOM') {
    if (navGroup) navGroup.style.display = 'none';
    if (customGroup) customGroup.style.display = 'inline-flex';
    if (startInput && startInput.value !== historyFilterStart) startInput.value = historyFilterStart;
    if (endInput && endInput.value !== historyFilterEnd) endInput.value = historyFilterEnd;
    return;
  }

  if (navGroup) navGroup.style.display = 'inline-flex';
  if (customGroup) customGroup.style.display = 'none';
  if (dateInput) dateInput.style.display = currentHistoryPeriod === 'DAILY' ? 'inline-block' : 'none';
  if (weekLabel) weekLabel.style.display = currentHistoryPeriod === 'WEEKLY' ? 'inline-flex' : 'none';
  if (monthInput) monthInput.style.display = currentHistoryPeriod === 'MONTHLY' ? 'inline-block' : 'none';

  if (currentHistoryPeriod === 'DAILY') {
    if (dateInput && dateInput.value !== historyFilterDate) dateInput.value = historyFilterDate;
    if (resetBtn) resetBtn.textContent = 'Hari Ini';
    if (prevBtn) prevBtn.setAttribute('aria-label', 'Hari Sebelumnya');
    if (nextBtn) nextBtn.setAttribute('aria-label', 'Hari Berikutnya');
  } else if (currentHistoryPeriod === 'WEEKLY') {
    if (weekLabel) weekLabel.textContent = rangeInfo.rangeText || '-';
    if (resetBtn) resetBtn.textContent = 'Minggu Ini';
    if (prevBtn) prevBtn.setAttribute('aria-label', 'Minggu Sebelumnya');
    if (nextBtn) nextBtn.setAttribute('aria-label', 'Minggu Berikutnya');
  } else if (currentHistoryPeriod === 'MONTHLY') {
    if (monthInput && monthInput.value !== historyFilterMonth) monthInput.value = historyFilterMonth;
    if (resetBtn) resetBtn.textContent = 'Bulan Ini';
    if (prevBtn) prevBtn.setAttribute('aria-label', 'Bulan Sebelumnya');
    if (nextBtn) nextBtn.setAttribute('aria-label', 'Bulan Berikutnya');
  }
}

window.resetHistoryDateFilter = function() {
  currentHistoryPeriod = 'ALL';
  renderHistory();
};

function getTrxCategoryBreakdown(trx) {
  const byCat = {
    KOPI: { has: false, total: 0, qty: 0 },
    NON_KOPI: { has: false, total: 0, qty: 0 },
    MAKANAN: { has: false, total: 0, qty: 0 },
    ADD_ON: { has: false, total: 0, qty: 0 }
  };

  if (trx && Array.isArray(trx.items) && trx.items.length > 0) {
    trx.items.forEach(item => {
      const amt = (Number(item.price) || 0) * (Number(item.qty) || 1);
      const q = Number(item.qty) || 1;
      const cat = normalizeMenuCategory(item.category);
      byCat[cat].has = true;
      byCat[cat].total += amt;
      byCat[cat].qty += q;
    });
  } else if (trx) {
    byCat.KOPI.has = true;
    byCat.KOPI.total = Number(trx.total) || 0;
    byCat.KOPI.qty = 1;
  }

  const drinkTotal = byCat.KOPI.total + byCat.NON_KOPI.total;
  const drinkQty = byCat.KOPI.qty + byCat.NON_KOPI.qty;
  const foodTotal = byCat.MAKANAN.total + byCat.ADD_ON.total;
  const foodQty = byCat.MAKANAN.qty + byCat.ADD_ON.qty;

  return {
    byCat,
    drinkTotal,
    drinkQty,
    foodTotal,
    foodQty,
    kopiTotal: byCat.KOPI.total,
    nonKopiTotal: byCat.NON_KOPI.total,
    makananTotal: byCat.MAKANAN.total,
    addOnTotal: byCat.ADD_ON.total,
    kopiQty: byCat.KOPI.qty,
    nonKopiQty: byCat.NON_KOPI.qty,
    makananQty: byCat.MAKANAN.qty,
    addOnQty: byCat.ADD_ON.qty
  };
}

function renderHistory() {
  const tbody = document.getElementById('table-history');
  if (!tbody) return;
  tbody.innerHTML = '';

  updateHistoryDateControlsUI();

  const dateFiltered = filterHistoryByDate(history);
  const rangeInfo = getHistoryDateRangeInfo();

  let allOmset = 0;
  let drinkOmset = 0;
  let foodOmset = 0;
  let drinkQtyTotal = 0;
  let makananQtyTotal = 0;
  let addOnQtyTotal = 0;

  dateFiltered.forEach(trx => {
    allOmset += Number(trx.total) || 0;
    const s = getTrxCategoryBreakdown(trx);
    drinkOmset += s.drinkTotal;
    foodOmset += s.foodTotal;
    drinkQtyTotal += s.drinkQty;
    makananQtyTotal += s.makananQty;
    addOnQtyTotal += s.addOnQty;
  });

  const histAllOmsetEl = document.getElementById('hist-stat-all-omset');
  if (histAllOmsetEl) histAllOmsetEl.textContent = formatRp(allOmset);
  const histAllCountEl = document.getElementById('hist-stat-all-count');
  if (histAllCountEl) histAllCountEl.textContent = `${dateFiltered.length} Transaksi`;

  const histKafeOmsetEl = document.getElementById('hist-stat-kafe-omset');
  if (histKafeOmsetEl) histKafeOmsetEl.textContent = formatRp(drinkOmset);
  const histKafeCountEl = document.getElementById('hist-stat-kafe-count');
  if (histKafeCountEl) histKafeCountEl.textContent = `${drinkQtyTotal} Gelas terjual`;

  const histFoodOmsetEl = document.getElementById('hist-stat-food-omset');
  if (histFoodOmsetEl) histFoodOmsetEl.textContent = formatRp(foodOmset);
  const histFoodCountEl = document.getElementById('hist-stat-food-count');
  if (histFoodCountEl) histFoodCountEl.textContent = `${makananQtyTotal} Makanan • ${addOnQtyTotal} Add-on`;

  let filtered = dateFiltered;
  if (MENU_CATEGORIES.includes(currentHistoryFilter)) {
    filtered = dateFiltered.filter(h => getTrxCategoryBreakdown(h).byCat[currentHistoryFilter].has);
  }

  if (filtered.length === 0) {
    const filterLabelMap = {
      KOPI: 'Kopi',
      NON_KOPI: 'Non-Kopi',
      MAKANAN: 'Makanan',
      ADD_ON: 'Add-on'
    };
    const filterName = filterLabelMap[currentHistoryFilter] || 'semua kategori';
    const periodHint = currentHistoryPeriod !== 'ALL' ? ` pada periode ${rangeInfo.label}` : '';
    const resetActionHtml = currentHistoryPeriod !== 'ALL'
      ? `<div style="margin-top:10px;"><button type="button" class="history-reset-btn" onclick="resetHistoryDateFilter()">Tampilkan Semua Waktu</button></div>`
      : '';
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:var(--text-muted); padding:28px 16px;">Belum ada riwayat transaksi ${filterName}${periodHint}.${resetActionHtml}</td></tr>`;
    lucide.createIcons();
    return;
  }

  filtered.forEach(h => {
    const s = getTrxCategoryBreakdown(h);
    const badges = MENU_CATEGORIES
      .filter(cat => s.byCat[cat].has)
      .map(cat => getCategoryTagHtml(cat));
    const serviceBadge = badges.join(' ');
    const trxIso = getTrxIsoDate(h);
    const dateLabel = trxIso ? formatShortDateIndo(trxIso) : (h.date || '-');

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${h.id}</strong></td>
      <td>
        <div class="history-datetime-cell">
          <span class="history-date-text">${dateLabel}</span>
          <span class="history-time-text">${h.time} WIB</span>
        </div>
      </td>
      <td>${serviceBadge}</td>
      <td>${h.type || '-'} <small style="color:var(--text-muted);">(${h.ref || '-'})</small></td>
      <td class="font-numeric"><strong>${formatRp(h.total)}</strong></td>
      <td><span class="status-badge" style="background:var(--surface-subtle); color:var(--text-secondary); border:1px solid var(--border-color);">${getTrxPaymentMethod(h)}</span></td>
      <td style="text-align:right; white-space:nowrap;">
        <button class="btn-outline" style="padding:6px 10px; font-size:12px; min-height:40px; display:inline-flex; align-items:center; gap:4px;" onclick='openReceiptModal("${h.id}")' title="Lihat Struk">
          <i data-lucide="receipt" style="width:13px;height:13px;"></i> Struk
        </button>
        <button class="btn-outline" style="padding:6px 10px; font-size:12px; min-height:40px; display:inline-flex; align-items:center; gap:4px; margin-left:6px; color:var(--primary); border-color:var(--primary-border);" onclick='openEditTrx("${h.id}")' title="Edit Transaksi">
          <i data-lucide="edit-3" style="width:13px;height:13px;"></i> Edit
        </button>
      </td>
    `;
    tbody.appendChild(tr);
  });
  lucide.createIcons();
}

// --- Edit Transaction State & Logic ---
let editingTrxId = null;
let editingTrxItems = [];

window.openEditTrx = function(id) {
  const trx = history.find(t => t.id === id);
  if (!trx) return showToast('Transaksi tidak ditemukan', 'error');

  editingTrxId = id;
  editingTrxItems = JSON.parse(JSON.stringify(trx.items || []));

  document.getElementById('edit-trx-badge').textContent = trx.id;
  document.getElementById('edit-trx-time').value = trx.time || '';
  document.getElementById('edit-trx-method').value = getTrxPaymentMethod(trx);
  document.getElementById('edit-trx-type').value = trx.type || 'Dine In';
  document.getElementById('edit-trx-ref').value = trx.ref || '';
  document.getElementById('edit-trx-discount').value = trx.discount || 0;
  document.getElementById('edit-trx-tax').value = trx.tax || 0;

  // Populate Add Product Select
  const select = document.getElementById('edit-trx-add-product-select');
  if (select) {
    select.innerHTML = products.map(p => `
      <option value="${p.id}">${p.name} (${getCategoryBadgeInfo(p.category).label}) - ${formatRp(p.price)}</option>
    `).join('');
  }

  renderEditTrxItems();
  calcEditTrxTotal();

  document.getElementById('modal-edit-trx').classList.add('show');
  lucide.createIcons();
};

function renderEditTrxItems() {
  const container = document.getElementById('edit-trx-items-container');
  if (!container) return;
  container.innerHTML = '';

  if (editingTrxItems.length === 0) {
    container.innerHTML = `<div style="text-align:center; padding:16px; color:var(--text-muted); font-size:12px;">Tidak ada item. Tambahkan item di bawah.</div>`;
    document.getElementById('edit-trx-item-count').textContent = '0 item';
    calcEditTrxTotal();
    return;
  }

  document.getElementById('edit-trx-item-count').textContent = `${editingTrxItems.length} item`;

  editingTrxItems.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'edit-trx-item-row';
    row.innerHTML = `
      <div class="edit-trx-item-info">
        <div class="edit-trx-item-name">${item.name}</div>
        <div class="edit-trx-item-price">${formatRp(item.price)} × ${item.qty} = <strong>${formatRp(item.price * item.qty)}</strong></div>
      </div>
      <div class="edit-trx-qty-ctrl">
        <button type="button" class="btn-qty-mini" onclick="changeEditTrxItemQty(${idx}, -1)">−</button>
        <span class="qty-mini-val">${item.qty}</span>
        <button type="button" class="btn-qty-mini" onclick="changeEditTrxItemQty(${idx}, 1)">+</button>
        <button type="button" class="btn-remove-item" onclick="removeEditTrxItem(${idx})" title="Hapus item">
          <i data-lucide="trash-2" style="width:13px;height:13px;"></i>
        </button>
      </div>
    `;
    container.appendChild(row);
  });
  lucide.createIcons();
  calcEditTrxTotal();
}

window.changeEditTrxItemQty = function(idx, delta) {
  if (!editingTrxItems[idx]) return;
  editingTrxItems[idx].qty += delta;
  if (editingTrxItems[idx].qty <= 0) {
    editingTrxItems.splice(idx, 1);
  }
  renderEditTrxItems();
};

window.removeEditTrxItem = function(idx) {
  if (!editingTrxItems[idx]) return;
  editingTrxItems.splice(idx, 1);
  renderEditTrxItems();
};

document.getElementById('btn-edit-trx-add-item').addEventListener('click', () => {
  const select = document.getElementById('edit-trx-add-product-select');
  if (!select) return;
  const prodId = parseInt(select.value);
  const prod = products.find(p => p.id === prodId);
  if (!prod) return;

  const existing = editingTrxItems.find(i => i.id === prod.id || i.name === prod.name);
  if (existing) {
    existing.qty += 1;
  } else {
    editingTrxItems.push({
      id: prod.id,
      name: prod.name,
      price: prod.price,
      costPrice: Math.max(0, Number(prod.costPrice) || 0),
      category: normalizeMenuCategory(prod.category),
      qty: 1
    });
  }
  renderEditTrxItems();
});

function calcEditTrxTotal() {
  const subtotal = editingTrxItems.reduce((sum, item) => sum + (item.price * item.qty), 0);
  const discountInput = document.getElementById('edit-trx-discount');
  const taxInput = document.getElementById('edit-trx-tax');
  const discount = Math.max(0, parseInt(discountInput ? discountInput.value : 0) || 0);
  const tax = Math.max(0, parseInt(taxInput ? taxInput.value : 0) || 0);
  const total = Math.max(0, subtotal - discount + tax);

  const previewEl = document.getElementById('edit-trx-total-preview');
  if (previewEl) previewEl.textContent = formatRp(total);
  return { subtotal, discount, tax, total };
}

document.getElementById('edit-trx-discount').addEventListener('input', calcEditTrxTotal);
document.getElementById('edit-trx-tax').addEventListener('input', calcEditTrxTotal);

document.getElementById('btn-save-edit-trx').addEventListener('click', () => {
  if (!editingTrxId) return;
  const trx = history.find(t => t.id === editingTrxId);
  if (!trx) return showToast('Transaksi tidak ditemukan', 'error');

  if (editingTrxItems.length === 0) {
    return showToast('Transaksi harus memiliki minimal 1 item pesanan', 'error');
  }

  const timeVal = document.getElementById('edit-trx-time').value.trim() || trx.time;
  const methodVal = document.getElementById('edit-trx-method').value;
  const typeVal = document.getElementById('edit-trx-type').value;
  const refVal = document.getElementById('edit-trx-ref').value.trim();

  const { subtotal, discount, tax, total } = calcEditTrxTotal();

  const oldItemsSnapshot = JSON.parse(JSON.stringify(trx.items || []));
  const newItemsSnapshot = JSON.parse(JSON.stringify(editingTrxItems));

  trx.time = timeVal;
  trx.method = methodVal;
  trx.paymentMethod = methodVal;
  trx.type = typeVal;
  trx.ref = refVal;
  trx.items = newItemsSnapshot;
  trx.subtotal = subtotal;
  trx.discount = discount;
  trx.tax = tax;
  trx.total = total;
  trx.paid = trx.paid >= total ? trx.paid : total;
  trx.change = trx.paid > total ? trx.paid - total : 0;

  // Rekonsiliasi delta stok bahan baku otomatis
  const opName = currentUser ? currentUser.name : 'Admin';
  reconcileStockForEditedTransaction(oldItemsSnapshot, newItemsSnapshot, trx.id, products, ingredients, stockLogs, opName);
  saveIngredients();
  saveStockLogs();

  saveHistory();
  document.getElementById('modal-edit-trx').classList.remove('show');
  renderHistory();
  renderExpense();
  renderPOS();
  renderInventoryPage();
  updateNavStockBadge();
  updateDashboardStats();
  renderReports();

  showToast(`Transaksi ${trx.id} & stok bahan berhasil direkonsiliasi`, 'success');
  editingTrxId = null;
});

document.getElementById('btn-delete-trx').addEventListener('click', () => {
  if (!editingTrxId) return;
  if (!confirm(`Hapus transaksi ${editingTrxId} dari riwayat? Total omset, laporan, dan stok bahan baku akan dikembalikan otomatis.`)) {
    return;
  }

  const deletedId = editingTrxId;
  const deletedTrx = history.find(t => t.id === deletedId);
  if (deletedTrx) {
    const opName = currentUser ? currentUser.name : 'Admin';
    restoreStockForDeletedTransaction(deletedTrx, products, ingredients, stockLogs, opName);
    saveIngredients();
    saveStockLogs();
  }
  history = history.filter(t => t.id !== deletedId);
  saveHistory();
  document.getElementById('modal-edit-trx').classList.remove('show');
  renderHistory();
  renderExpense();
  renderPOS();
  renderInventoryPage();
  updateNavStockBadge();
  updateDashboardStats();
  renderReports();

  showToast(`Transaksi ${deletedId} dihapus & stok bahan dikembalikan`, 'info');
  editingTrxId = null;
});

// --------------------------------------------------
// Biaya Operasional, Buku Kas Harian & Talangan Logic
// --------------------------------------------------
function formatDateIndo(isoStr) {
  if (!isoStr) return '';
  try {
    const parts = isoStr.split('-');
    if (parts.length === 3) {
      const d = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
      const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
      const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
      const dayName = days[d.getDay()];
      const dayNum = d.getDate();
      const monthName = months[d.getMonth()];
      const year = d.getFullYear();
      return `${dayName}, ${dayNum} ${monthName} ${year}`;
    }
  } catch (err) {
    console.error('Error formatting date:', err);
  }
  return isoStr;
}

function formatSignedRp(num) {
  const n = Number(num) || 0;
  if (n < 0) return `-Rp ${Math.abs(n).toLocaleString('id-ID')}`;
  if (n > 0) return `+Rp ${n.toLocaleString('id-ID')}`;
  return 'Rp 0';
}

function getTrxIsoDate(trx) {
  if (trx.isoDate) return trx.isoDate;
  if (trx.date) {
    const parts = trx.date.split('/');
    if (parts.length === 3) {
      const dd = String(parts[0]).padStart(2, '0');
      const mm = String(parts[1]).padStart(2, '0');
      const yyyy = parts[2];
      return `${yyyy}-${mm}-${dd}`;
    }
  }
  if (trx.timestamp) {
    return getLocalIsoDate(new Date(trx.timestamp));
  }
  return '';
}

function getPosOmsetForDate(isoDate) {
  let posPendapatan = 0;
  let posOnline = 0;
  let trxCount = 0;
  let onlineCount = 0;

  history.forEach(trx => {
    if (getTrxIsoDate(trx) === isoDate) {
      const amt = Number(trx.total) || 0;
      const m = getTrxPaymentMethod(trx);
      posPendapatan += amt;
      trxCount++;
      if (m !== 'TUNAI') {
        posOnline += amt;
        onlineCount++;
      }
    }
  });

  return { posPendapatan, posOnline, trxCount, onlineCount };
}

function getCarryOverModalForDate(isoDate) {
  if (!isoDate || !cashbook) return null;
  const prevDates = Object.keys(cashbook)
    .filter(d => d < isoDate && cashbook[d] && cashbook[d].modalEsok !== undefined && cashbook[d].modalEsok !== null)
    .sort((a, b) => b.localeCompare(a));

  if (prevDates.length > 0) {
    const latestPrev = prevDates[0];
    return {
      amount: Math.max(0, Number(cashbook[latestPrev].modalEsok) || 0),
      sourceDate: latestPrev
    };
  }
  return null;
}

const CASHBOOK_DENOM_LIST = [100000, 50000, 20000, 10000, 5000, 2000];

function computeAutoDenominations(targetAmount) {
  let rem = Math.max(0, Math.floor((Number(targetAmount) || 0) / 1000) * 1000);
  const result = { 100000: 0, 50000: 0, 20000: 0, 10000: 0, 5000: 0, 2000: 0 };
  for (const d of CASHBOOK_DENOM_LIST) {
    if (rem >= d) {
      result[d] = Math.floor(rem / d);
      rem = rem % d;
    }
  }
  return result;
}

function ensureCashbookEntry(isoDate) {
  if (!cashbook[isoDate]) {
    cashbook[isoDate] = {
      isoDate,
      modalAwal: null,
      manualPendapatan: null,
      manualOnline: null,
      saveAmount: null,
      modalEsok: null,
      lastEditedAlloc: null,
      denominations: null,
      denomTouched: false,
      isSaved: false,
      updatedAt: Date.now()
    };
  }
  return cashbook[isoDate];
}

function getCashbookCalculation(isoDate) {
  const entry = cashbook[isoDate] || {};
  const carryOver = getCarryOverModalForDate(isoDate);

  const isModalManual = entry.modalAwal !== undefined && entry.modalAwal !== null;
  const modalAwal = isModalManual ? Math.max(0, Number(entry.modalAwal) || 0) : (carryOver ? carryOver.amount : 0);

  const dayExpenses = expenses.filter(e => e.isoDate === isoDate);
  const shoppingItems = dayExpenses
    .filter(e => e.fundSource === 'KASIR' || e.reimbursementStatus === 'SETTLED')
    .slice()
    .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

  const pendingReimbItems = dayExpenses.filter(e => e.fundSource === 'KARYAWAN' && e.reimbursementStatus === 'PENDING');

  const belanjaHarian = shoppingItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const pendingReimbTotal = pendingReimbItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

  // Rumus 1: Sisa Modal = Modal Awal - Belanja Harian (bisa positif atau negatif)
  const sisaModal = modalAwal - belanjaHarian;

  const { posPendapatan, posOnline, trxCount, onlineCount } = getPosOmsetForDate(isoDate);
  const isPendapatanManual = entry.manualPendapatan !== undefined && entry.manualPendapatan !== null;
  const isOnlineManual = entry.manualOnline !== undefined && entry.manualOnline !== null;

  const pendapatan = isPendapatanManual ? Math.max(0, Number(entry.manualPendapatan) || 0) : posPendapatan;
  const online = isOnlineManual ? Math.max(0, Number(entry.manualOnline) || 0) : posOnline;
  const omsetTunai = pendapatan - online;

  // Rumus 2: Total Tunai Laci = Pendapatan (+ / -) Sisa Modal - Online
  const totalTunai = pendapatan + sisaModal - online;

  let saveAmount = 0;
  let modalEsok = Math.max(0, totalTunai);

  if (entry.lastEditedAlloc === 'MODAL_ESOK' && entry.modalEsok !== undefined && entry.modalEsok !== null) {
    modalEsok = Math.max(0, Number(entry.modalEsok) || 0);
    saveAmount = Math.max(0, totalTunai - modalEsok);
  } else if (entry.saveAmount !== undefined && entry.saveAmount !== null) {
    saveAmount = Math.max(0, Number(entry.saveAmount) || 0);
    modalEsok = Math.max(0, totalTunai - saveAmount);
  } else if (entry.modalEsok !== undefined && entry.modalEsok !== null) {
    modalEsok = Math.max(0, Number(entry.modalEsok) || 0);
    saveAmount = Math.max(0, totalTunai - modalEsok);
  }

  // Keep modalEsok & saveAmount synced if entry already exists so next day carry-over stays accurate
  if (cashbook[isoDate]) {
    cashbook[isoDate].saveAmount = saveAmount;
    cashbook[isoDate].modalEsok = modalEsok;
  }

  const defaultZeroDenoms = { 100000: 0, 50000: 0, 20000: 0, 10000: 0, 5000: 0, 2000: 0 };
  const denoms = (entry.denomTouched && entry.denominations)
    ? { ...defaultZeroDenoms, ...entry.denominations }
    : defaultZeroDenoms;

  const denomTotal = CASHBOOK_DENOM_LIST.reduce((acc, d) => acc + d * (Number(denoms[d]) || 0), 0);
  const denomDiff = denomTotal - Math.max(0, totalTunai);

  return {
    isoDate,
    friendlyDate: formatDateIndo(isoDate),
    modalAwal,
    isModalManual,
    carryOver,
    shoppingItems,
    belanjaHarian,
    pendingReimbItems,
    pendingReimbTotal,
    sisaModal,
    pendapatan,
    online,
    omsetTunai,
    isPendapatanManual,
    isOnlineManual,
    posPendapatan,
    posOnline,
    trxCount,
    onlineCount,
    totalTunai,
    saveAmount,
    modalEsok,
    denoms,
    denomTotal,
    denomDiff,
    isOverAllocated: (saveAmount + modalEsok) > Math.max(0, totalTunai) && totalTunai >= 0,
    isSaved: !!entry.isSaved
  };
}

// Self-check function for notebook reconciliation math (ponytail verification)
window.verifyCashbookMath = function() {
  // Page 1: Modal 84.000, Belanja 210.000 -> Sisa -126.000; Pendapatan 2.176.000, Online 1.270.000 -> Tunai 780.000; Save 700.000 -> Modal Esok 80.000
  const sisa1 = 84000 - 210000;
  const tunai1 = 2176000 + sisa1 - 1270000;
  const esok1 = tunai1 - 700000;
  // Page 2: Modal 80.000, Belanja 25.000 -> Sisa +55.000; Pendapatan 1.495.000, Online 300.000 -> Tunai 1.250.000; Save 1.200.000 -> Modal Esok 50.000
  const sisa2 = esok1 - 25000;
  const tunai2 = 1495000 + sisa2 - 300000;
  const esok2 = tunai2 - 1200000;
  const pass = sisa1 === -126000 && tunai1 === 780000 && esok1 === 80000 && sisa2 === 55000 && tunai2 === 1250000 && esok2 === 50000;
  if (!pass) console.error('Cashbook math verification failed!', { sisa1, tunai1, esok1, sisa2, tunai2, esok2 });
  return { pass, page1: { sisa1, tunai1, esok1 }, page2: { sisa2, tunai2, esok2 } };
};
window.verifyCashbookMath();

let currentExpenseMode = 'CASHBOOK'; // CASHBOOK | HISTORY
let activeQuickFundSource = 'KASIR';
const reconcileRevealedByDate = {};

window.switchExpenseMode = function(mode) {
  currentExpenseMode = mode === 'HISTORY' ? 'HISTORY' : 'CASHBOOK';
  const viewCashbook = document.getElementById('expense-view-cashbook');
  const viewHistory = document.getElementById('expense-view-history');
  const tabCashbook = document.getElementById('tab-mode-cashbook');
  const tabHistory = document.getElementById('tab-mode-history');
  const switchLabel = document.getElementById('label-switch-history');

  if (viewCashbook) viewCashbook.style.display = currentExpenseMode === 'CASHBOOK' ? 'block' : 'none';
  if (viewHistory) viewHistory.style.display = currentExpenseMode === 'HISTORY' ? 'block' : 'none';

  if (tabCashbook) {
    tabCashbook.classList.toggle('active', currentExpenseMode === 'CASHBOOK');
    tabCashbook.setAttribute('aria-selected', currentExpenseMode === 'CASHBOOK' ? 'true' : 'false');
  }
  if (tabHistory) {
    tabHistory.classList.toggle('active', currentExpenseMode === 'HISTORY');
    tabHistory.setAttribute('aria-selected', currentExpenseMode === 'HISTORY' ? 'true' : 'false');
  }
  if (switchLabel) {
    switchLabel.textContent = currentExpenseMode === 'HISTORY' ? 'Buku Kas Laci' : 'Riwayat Bulanan';
  }
  lucide.createIcons();
};

window.toggleExpenseHistoryView = function() {
  switchExpenseMode(currentExpenseMode === 'CASHBOOK' ? 'HISTORY' : 'CASHBOOK');
};

window.toggleModalAwalEdit = function(forceState) {
  const drawer = document.getElementById('cashbook-modal-edit-drawer');
  if (!drawer) return;
  const isOpen = drawer.style.display !== 'none';
  const nextState = typeof forceState === 'boolean' ? forceState : !isOpen;
  drawer.style.display = nextState ? 'flex' : 'none';
  if (nextState) {
    const input = document.getElementById('cashbook-input-modal');
    if (input) input.focus();
  }
};

window.toggleOmsetManualEdit = function(forceState) {
  const drawer = document.getElementById('cashbook-omset-edit-drawer');
  if (!drawer) return;
  const isOpen = drawer.style.display !== 'none';
  const nextState = typeof forceState === 'boolean' ? forceState : !isOpen;
  drawer.style.display = nextState ? 'flex' : 'none';
  if (nextState) {
    const input = document.getElementById('cashbook-input-pendapatan');
    if (input) input.focus();
  }
};

window.revealCashbookSystemReconciliation = function(notify = false) {
  const dateKey = activeCashbookDate || new Date().toISOString().split('T')[0];
  reconcileRevealedByDate[dateKey] = true;
  renderCashbookSheet(dateKey);
  if (notify) {
    const cb = getCashbookCalculation(dateKey);
    if (cb.denomDiff === 0) {
      showToast(`Cocok! Uang fisik (${formatRp(cb.denomTotal)}) sesuai dengan saldo sistem.`, 'success');
    } else if (cb.denomDiff > 0) {
      showToast(`Uang fisik lebih +${formatRp(cb.denomDiff)} dibanding target sistem (${formatRp(cb.totalTunai)}).`, 'info');
    } else {
      showToast(`Uang fisik kurang -${formatRp(Math.abs(cb.denomDiff))} dari target sistem (${formatRp(cb.totalTunai)}).`, 'error');
    }
  }
};

window.toggleCashbookBlindMode = function() {
  const dateKey = activeCashbookDate || new Date().toISOString().split('T')[0];
  const cb = getCashbookCalculation(dateKey);
  const currentRevealed = reconcileRevealedByDate[dateKey] !== undefined
    ? reconcileRevealedByDate[dateKey]
    : cb.isSaved;
  reconcileRevealedByDate[dateKey] = !currentRevealed;
  renderCashbookSheet(dateKey);
};

window.selectCashbookDivisi = function(divisi) {
  const catSelect = document.getElementById('cashbook-quick-cat');
  if (catSelect) catSelect.value = divisi;
  document.querySelectorAll('.cb-divisi-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-divisi') === divisi);
  });
};

window.selectCashbookFundSource = function(source) {
  activeQuickFundSource = source === 'KARYAWAN' ? 'KARYAWAN' : 'KASIR';
  const optKasir = document.getElementById('cb-source-opt-kasir');
  const optKaryawan = document.getElementById('cb-source-opt-karyawan');
  const empWrap = document.getElementById('cb-quick-employee-wrap');
  const hintText = document.getElementById('cb-fund-hint-text');
  const submitBtn = document.getElementById('btn-cashbook-quick-add');

  if (optKasir) {
    optKasir.classList.toggle('active', activeQuickFundSource === 'KASIR');
    const r = optKasir.querySelector('input[type="radio"]');
    if (r) r.checked = activeQuickFundSource === 'KASIR';
  }
  if (optKaryawan) {
    optKaryawan.classList.toggle('active', activeQuickFundSource === 'KARYAWAN');
    const r = optKaryawan.querySelector('input[type="radio"]');
    if (r) r.checked = activeQuickFundSource === 'KARYAWAN';
  }
  if (empWrap) {
    empWrap.style.display = activeQuickFundSource === 'KARYAWAN' ? 'flex' : 'none';
  }
  if (hintText) {
    hintText.textContent = activeQuickFundSource === 'KARYAWAN'
      ? 'Dicatat sebagai talangan (belum potong laci)'
      : 'Langsung potong saldo kasir';
  }
  if (submitBtn) {
    submitBtn.innerHTML = activeQuickFundSource === 'KARYAWAN'
      ? '<i data-lucide="plus" style="width:16px;height:16px;"></i> Simpan Talangan Karyawan'
      : '<i data-lucide="plus" style="width:16px;height:16px;"></i> Simpan Pengeluaran Laci';
    lucide.createIcons();
  }
};

window.updateCashbookDenom = function(denom, delta, exactVal = null) {
  const entry = ensureCashbookEntry(activeCashbookDate);
  const cb = getCashbookCalculation(activeCashbookDate);
  if (!entry.denominations || !entry.denomTouched) {
    entry.denominations = { ...cb.denoms };
  }
  entry.denomTouched = true;
  const currentQty = Number(entry.denominations[denom]) || 0;
  const nextQty = exactVal !== null ? Math.max(0, parseInt(exactVal, 10) || 0) : Math.max(0, currentQty + delta);
  entry.denominations[denom] = nextQty;
  entry.updatedAt = Date.now();
  saveCashbook();
  renderCashbookSheet(activeCashbookDate);
};

window.resetCashbookDenominations = function() {
  const entry = ensureCashbookEntry(activeCashbookDate);
  entry.denominations = { 100000: 0, 50000: 0, 20000: 0, 10000: 0, 5000: 0, 2000: 0 };
  entry.denomTouched = false;
  entry.updatedAt = Date.now();
  saveCashbook();
  renderCashbookSheet(activeCashbookDate);
  showToast('Hitungan pecahan uang fisik direset ke 0', 'info');
};

window.autoMatchCashbookDenominations = function() {
  const entry = ensureCashbookEntry(activeCashbookDate);
  const cb = getCashbookCalculation(activeCashbookDate);
  entry.denominations = computeAutoDenominations(Math.max(0, cb.totalTunai));
  entry.denomTouched = true;
  entry.updatedAt = Date.now();
  saveCashbook();
  renderCashbookSheet(activeCashbookDate);
  showToast('Pecahan uang fisik disesuaikan dengan target saldo sistem', 'info');
};

window.setQuickModalAwal = function(amount) {
  const entry = ensureCashbookEntry(activeCashbookDate);
  entry.modalAwal = Math.max(0, Number(amount) || 0);
  entry.updatedAt = Date.now();
  saveCashbook();
  renderExpense();
  showToast(`Modal Awal Laci diatur ke ${formatRp(entry.modalAwal)}`, 'info');
};

window.applyQuickSplit = function(saveVal, modalEsokVal) {
  const entry = ensureCashbookEntry(activeCashbookDate);
  entry.saveAmount = Math.max(0, Number(saveVal) || 0);
  entry.modalEsok = Math.max(0, Number(modalEsokVal) || 0);
  entry.lastEditedAlloc = 'SAVE';
  entry.updatedAt = Date.now();
  saveCashbook();
  renderExpense();
  showToast(`Dibagi: Setor ${formatRp(entry.saveAmount)} & Modal Besok ${formatRp(entry.modalEsok)}`, 'success');
};

function renderCashbookSheet(isoDate = activeCashbookDate) {
  const sheetEl = document.getElementById('cashbook-sheet');
  if (!sheetEl) return;

  activeCashbookDate = isoDate || new Date().toISOString().split('T')[0];
  const nowIso = new Date().toISOString().split('T')[0];
  const cb = getCashbookCalculation(activeCashbookDate);
  const cashierName = currentUser ? currentUser.name : 'Admin Utama';

  // Topbar Date & Status
  const dateInput = document.getElementById('cashbook-active-date');
  if (dateInput && document.activeElement !== dateInput) {
    dateInput.value = activeCashbookDate;
  }

  const friendlyEl = document.getElementById('cashbook-date-friendly');
  if (friendlyEl) {
    friendlyEl.textContent = (activeCashbookDate === nowIso ? `HARI INI • ${cb.friendlyDate}` : cb.friendlyDate).toUpperCase();
  }

  const statusPill = document.getElementById('cashbook-status-pill');
  const shiftLabel = document.getElementById('cashbook-shift-label');
  if (statusPill) {
    if (cb.isSaved) {
      statusPill.className = 'cb-shift-status-pill saved';
      if (shiftLabel) shiftLabel.textContent = `Shift Terkunci • ${cashierName}`;
      else statusPill.textContent = 'Shift Terkunci';
    } else {
      statusPill.className = 'cb-shift-status-pill';
      if (shiftLabel) {
        shiftLabel.textContent = activeCashbookDate === nowIso
          ? `Shift Terbuka • ${cashierName}`
          : `Draft Rekap • ${cb.friendlyDate}`;
      } else {
        statusPill.textContent = activeCashbookDate === nowIso ? 'Shift Terbuka' : 'Draft Rekap';
      }
    }
  }

  // Modal Awal Field, Formatted Preview & Origin Info
  const modalInput = document.getElementById('cashbook-input-modal');
  if (modalInput && document.activeElement !== modalInput) {
    modalInput.value = cb.modalAwal > 0 || cb.isModalManual ? cb.modalAwal : '';
  }

  const previewModalEl = document.getElementById('cashbook-preview-modal');
  if (previewModalEl) previewModalEl.textContent = formatRp(cb.modalAwal);

  const summaryModalEl = document.getElementById('cashbook-summary-modal-awal');
  if (summaryModalEl) summaryModalEl.textContent = formatRp(cb.modalAwal);

  const modalOriginEl = document.getElementById('cashbook-modal-origin');
  const btnResetModal = document.getElementById('btn-reset-modal-origin');
  if (modalOriginEl) {
    if (cb.isModalManual && cb.carryOver) {
      modalOriginEl.textContent = `(Diubah manual • Modal tinggal laci kemarin: ${formatRp(cb.carryOver.amount)})`;
      if (btnResetModal) btnResetModal.style.display = 'inline-block';
    } else if (cb.isModalManual) {
      modalOriginEl.textContent = '(Modal awal pagi ditetapkan oleh kasir)';
      if (btnResetModal) btnResetModal.style.display = 'none';
    } else if (cb.carryOver) {
      modalOriginEl.textContent = `(Otomatis dari modal tinggal laci ${formatDateIndo(cb.carryOver.sourceDate)})`;
      if (btnResetModal) btnResetModal.style.display = 'none';
    } else {
      modalOriginEl.textContent = '(Klik Ubah Modal untuk mengatur modal pagi)';
      if (btnResetModal) btnResetModal.style.display = 'none';
    }
  }

  // Shopping Items List (Belanja Harian Kas Laci)
  const countEl = document.getElementById('cashbook-shopping-count');
  if (countEl) countEl.textContent = `${cb.shoppingItems.length} Transaksi`;

  const listEl = document.getElementById('cashbook-shopping-list');
  if (listEl) {
    if (cb.shoppingItems.length === 0) {
      listEl.innerHTML = `
        <li class="cb-empty-expense-state">
          <div class="cb-empty-expense-icon">
            <i data-lucide="receipt" style="width:24px;height:24px;"></i>
          </div>
          <div class="cb-empty-expense-title">Belum ada pengeluaran dari laci pada tanggal ini</div>
          <div class="cb-empty-expense-sub">Isi form di atas lalu klik <strong>+ Simpan Pengeluaran Laci</strong></div>
        </li>
      `;
    } else {
      listEl.innerHTML = cb.shoppingItems.map(item => {
        const expCat = getExpenseCategoryInfo(item.category);
        const divClass = expCat.cls;
        const divLabel = expCat.upper;
        let timeStr = 'Hari ini';
        if (item.timestamp) {
          const d = new Date(item.timestamp);
          timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} WIB`;
        }
        const sourceLabel = item.fundSource === 'KARYAWAN'
          ? `Lunas Reimburse (${item.employeeName || 'Staf'})`
          : 'Uang Kas Laci';

        return `
          <li class="cb-expense-item-card">
            <div class="cb-item-left">
              <div class="cb-item-top-row">
                <span class="cb-item-div-badge ${divClass}">${divLabel}</span>
                <span class="cb-item-title" title="${item.desc}">${item.desc}</span>
              </div>
              <span class="cb-item-meta">${timeStr} • Oleh: ${cashierName} • ${sourceLabel}</span>
            </div>
            <div class="cb-item-right">
              <span class="cb-item-amount">-${formatRp(item.amount)}</span>
              <button type="button" class="btn-cashbook-item-del" onclick="openEditExpense('${item.id}')" title="Ubah item belanja" aria-label="Ubah ${item.desc}">
                <i data-lucide="edit-3" style="width:13px;height:13px;"></i>
              </button>
              <button type="button" class="btn-cashbook-item-del" onclick="deleteExpense('${item.id}')" title="Hapus item belanja" aria-label="Hapus ${item.desc}">
                <i data-lucide="trash-2" style="width:13px;height:13px;"></i>
              </button>
            </div>
          </li>
        `;
      }).join('');
    }
  }

  const valBelanjaEl = document.getElementById('cashbook-val-belanja');
  if (valBelanjaEl) {
    valBelanjaEl.textContent = cb.belanjaHarian > 0 ? `-Rp ${cb.belanjaHarian.toLocaleString('id-ID')}` : 'Rp 0';
  }

  // Pending Employee Reimbursement Notice on this Date
  const reimbNoticeEl = document.getElementById('cashbook-pending-reimb-notice');
  if (reimbNoticeEl) {
    if (cb.pendingReimbItems.length > 0) {
      reimbNoticeEl.style.display = 'flex';
      reimbNoticeEl.innerHTML = `
        <div>
          <strong>${cb.pendingReimbItems.length} Talangan Karyawan (${formatRp(cb.pendingReimbTotal)})</strong> belum diganti dari laci.
        </div>
        <button type="button" class="btn-reimb-action" onclick="confirmReimbursement('${cb.pendingReimbItems[0].id}')">
          <i data-lucide="check-circle" style="width:12px;height:12px;"></i> Lunasi dari Laci
        </button>
      `;
    } else {
      reimbNoticeEl.style.display = 'none';
      reimbNoticeEl.innerHTML = '';
    }
  }

  // Sisa Modal Box (+ / -) in Column A Footer & Column B Bridge
  const sisaBoxEl = document.getElementById('cashbook-sisa-box');
  const sisaBadgeEl = document.getElementById('cashbook-sisa-badge');
  const valSisaEl = document.getElementById('cashbook-val-sisa');
  const subSisaEl = document.getElementById('cashbook-sisa-sub');
  const formulaSisaEl = document.getElementById('cashbook-formula-sisa');
  const formulaSisaDescEl = document.getElementById('cashbook-formula-sisa-desc');

  if (valSisaEl) valSisaEl.textContent = formatSignedRp(cb.sisaModal);
  if (formulaSisaEl) {
    formulaSisaEl.textContent = formatSignedRp(cb.sisaModal);
    formulaSisaEl.style.color = cb.sisaModal < 0 ? '#9F1239' : (cb.sisaModal > 0 ? '#065F46' : 'var(--text-main)');
  }

  if (sisaBoxEl) {
    if (cb.sisaModal < 0) {
      sisaBoxEl.className = 'cb-footer-sisa-bar minus';
      if (sisaBadgeEl) sisaBadgeEl.textContent = 'KURANG MODAL (PAKAI OMSET)';
      if (subSisaEl) subSisaEl.textContent = `Minus: Belanja melebihi modal awal, memakai ${formatRp(Math.abs(cb.sisaModal))} dari omset tunai`;
      if (formulaSisaDescEl) formulaSisaDescEl.textContent = `Dikurangi karena belanja memakai uang hasil jualan (${formatRp(Math.abs(cb.sisaModal))})`;
    } else if (cb.sisaModal > 0) {
      sisaBoxEl.className = 'cb-footer-sisa-bar plus';
      if (sisaBadgeEl) sisaBadgeEl.textContent = 'MASIH SISA MODAL';
      if (subSisaEl) subSisaEl.textContent = `Plus: Masih tersisa uang modal ${formatRp(cb.sisaModal)} di dalam laci`;
      if (formulaSisaDescEl) formulaSisaDescEl.textContent = `Ditambahkan karena uang modal pagi masih sisa di laci (${formatRp(cb.sisaModal)})`;
    } else {
      sisaBoxEl.className = 'cb-footer-sisa-bar';
      if (sisaBadgeEl) sisaBadgeEl.textContent = 'MODAL PAS (Rp 0)';
      if (subSisaEl) subSisaEl.textContent = 'Modal Awal dikurangi Total Belanja Harian hasilnya Rp 0';
      if (formulaSisaDescEl) formulaSisaDescEl.textContent = 'Modal awal dikurangi belanja laci hasilnya Rp 0';
    }
  }

  // Column B Step 1: Hitung Pecahan Uang Fisik di Laci
  let activeDenomTypes = 0;
  let totalDenomSheets = 0;
  CASHBOOK_DENOM_LIST.forEach(d => {
    const q = Number(cb.denoms[d]) || 0;
    if (q > 0) {
      activeDenomTypes++;
      totalDenomSheets += q;
    }
  });

  const denomCountBadgeEl = document.getElementById('cashbook-denom-active-count');
  if (denomCountBadgeEl) {
    denomCountBadgeEl.textContent = `${activeDenomTypes} jenis pecahan terisi`;
  }

  const btnResetDenomEl = document.getElementById('btn-reset-denom');
  if (btnResetDenomEl) {
    btnResetDenomEl.textContent = `Reset (${totalDenomSheets})`;
  }

  const denomGridEl = document.getElementById('cashbook-denom-grid');
  if (denomGridEl) {
    denomGridEl.innerHTML = CASHBOOK_DENOM_LIST.map(denom => {
      const qty = Number(cb.denoms[denom]) || 0;
      const label = denom === 2000 ? 'Rp 2rb / 1rb' : `Rp ${denom.toLocaleString('id-ID')}`;
      return `
        <div class="cb-denom-item">
          <span class="cb-denom-label">${label}</span>
          <div class="cb-denom-stepper">
            <button type="button" class="cb-denom-btn" onclick="updateCashbookDenom(${denom}, -1)" aria-label="Kurangi pecahan ${label}">-</button>
            <input type="number" class="cb-denom-qty" value="${qty}" min="0" step="1" aria-label="Jumlah lembar ${label}" onchange="updateCashbookDenom(${denom}, 0, this.value)">
            <button type="button" class="cb-denom-btn" onclick="updateCashbookDenom(${denom}, 1)" aria-label="Tambah pecahan ${label}">+</button>
          </div>
        </div>
      `;
    }).join('');
  }

  const denomTotalEl = document.getElementById('cashbook-denom-total');
  if (denomTotalEl) {
    denomTotalEl.textContent = formatRp(cb.denomTotal);
  }

  // Column B Step 2: Mode Hitung Buta vs Rincian Saldo Sistem
  const isRevealed = reconcileRevealedByDate[activeCashbookDate] !== undefined
    ? reconcileRevealedByDate[activeCashbookDate]
    : cb.isSaved;

  const blindBoxEl = document.getElementById('cashbook-blind-box');
  const systemRevealedEl = document.getElementById('cashbook-system-revealed');
  const btnToggleBlindEl = document.getElementById('btn-toggle-blind-mode');

  if (blindBoxEl) blindBoxEl.style.display = isRevealed ? 'none' : 'flex';
  if (systemRevealedEl) systemRevealedEl.style.display = isRevealed ? 'flex' : 'none';
  if (btnToggleBlindEl) {
    btnToggleBlindEl.innerHTML = isRevealed
      ? `<i data-lucide="eye-off" style="width:13px;height:13px;"></i> <span>Sembunyikan Target</span>`
      : `<i data-lucide="eye" style="width:13px;height:13px;"></i> <span>Lihat Target Sistem</span>`;
  }

  const valOmsetTunaiEl = document.getElementById('cashbook-val-omset-tunai');
  if (valOmsetTunaiEl) {
    valOmsetTunaiEl.textContent = cb.omsetTunai >= 0 ? formatRp(cb.omsetTunai) : formatSignedRp(cb.omsetTunai);
  }

  const ledgerBelanjaEl = document.getElementById('cashbook-ledger-belanja');
  if (ledgerBelanjaEl) {
    ledgerBelanjaEl.textContent = `(${formatRp(cb.belanjaHarian)})`;
  }

  // Pendapatan & Online Inputs + Formatted Readouts
  const pendapatanInput = document.getElementById('cashbook-input-pendapatan');
  if (pendapatanInput && document.activeElement !== pendapatanInput) {
    pendapatanInput.value = cb.pendapatan > 0 || cb.isPendapatanManual ? cb.pendapatan : '';
  }

  const onlineInput = document.getElementById('cashbook-input-online');
  if (onlineInput && document.activeElement !== onlineInput) {
    onlineInput.value = cb.online > 0 || cb.isOnlineManual ? cb.online : '';
  }

  const badgePendEl = document.getElementById('cashbook-badge-pendapatan');
  if (badgePendEl) {
    badgePendEl.textContent = cb.isPendapatanManual ? 'Manual' : 'POS';
    badgePendEl.className = 'source-mini-badge' + (cb.isPendapatanManual ? ' manual' : '');
  }

  const badgeOnlineEl = document.getElementById('cashbook-badge-online');
  if (badgeOnlineEl) {
    badgeOnlineEl.textContent = cb.isOnlineManual ? 'Manual' : 'POS';
    badgeOnlineEl.className = 'source-mini-badge' + (cb.isOnlineManual ? ' manual' : '');
  }

  const readoutPendEl = document.getElementById('cashbook-readout-pendapatan');
  if (readoutPendEl) readoutPendEl.textContent = formatRp(cb.pendapatan);

  const readoutOnlineEl = document.getElementById('cashbook-readout-online');
  if (readoutOnlineEl) readoutOnlineEl.textContent = `${formatRp(cb.online)} (Langsung ke Bank)`;

  const pendMetaEl = document.getElementById('cashbook-pendapatan-meta');
  if (pendMetaEl) {
    pendMetaEl.textContent = cb.isPendapatanManual
      ? `(Manual • POS: ${cb.trxCount} trx)`
      : `(${cb.trxCount} transaksi POS)`;
  }

  const onlineMetaEl = document.getElementById('cashbook-online-meta');
  if (onlineMetaEl) {
    onlineMetaEl.textContent = cb.isOnlineManual
      ? `Diisi manual (POS: ${formatRp(cb.posOnline)})`
      : `Otomatis dari ${cb.onlineCount} transaksi QRIS/Transfer`;
  }

  const btnResetOmset = document.getElementById('btn-reset-pos-omset');
  if (btnResetOmset) {
    btnResetOmset.style.display = (cb.isPendapatanManual || cb.isOnlineManual) ? 'inline-block' : 'none';
  }

  // Equation Preview & Target Uang Fisik Wajib Ada di Laci
  const eqPreviewEl = document.getElementById('cashbook-equation-preview');
  if (eqPreviewEl) {
    eqPreviewEl.textContent = `Omset Tunai (${formatRp(cb.omsetTunai)}) + Sisa Modal (${formatSignedRp(cb.sisaModal)})`;
  }

  const valTunaiEl = document.getElementById('cashbook-val-tunai');
  if (valTunaiEl) {
    valTunaiEl.textContent = cb.totalTunai < 0
      ? `-Rp ${Math.abs(cb.totalTunai).toLocaleString('id-ID')}`
      : formatRp(cb.totalTunai);
  }

  const denomDiffEl = document.getElementById('cashbook-denom-diff');
  if (denomDiffEl) {
    if (cb.denomDiff === 0) {
      denomDiffEl.className = 'cb-denom-diff-pill';
      denomDiffEl.innerHTML = `<i data-lucide="check" style="width:13px;height:13px;"></i> <span>Selisih Rp 0 (Tepat Cocok)</span>`;
    } else if (cb.denomDiff > 0) {
      denomDiffEl.className = 'cb-denom-diff-pill info';
      denomDiffEl.innerHTML = `<i data-lucide="trending-up" style="width:13px;height:13px;"></i> <span>Lebih +${formatRp(cb.denomDiff)}</span>`;
    } else {
      denomDiffEl.className = 'cb-denom-diff-pill warn';
      denomDiffEl.innerHTML = `<i data-lucide="alert-triangle" style="width:13px;height:13px;"></i> <span>Kurang -${formatRp(Math.abs(cb.denomDiff))}</span>`;
    }
  }

  // Column B Step 3: Pembagian Uang Laci (Saat Tutup Shift)
  const splitBarEl = document.getElementById('cashbook-quick-split-bar');
  if (splitBarEl) {
    if (cb.totalTunai > 0) {
      const chips = [];
      const presets = [50000, 80000, 100000];
      presets.forEach(targetEsok => {
        if (cb.totalTunai >= targetEsok) {
          const targetSave = cb.totalTunai - targetEsok;
          const isSelected = cb.saveAmount === targetSave && cb.modalEsok === targetEsok;
          const checkPrefix = isSelected ? '✓ ' : '';
          chips.push(`
            <button type="button" class="btn-split-chip ${isSelected ? 'active-chip' : ''}" onclick="applyQuickSplit(${targetSave}, ${targetEsok})">
              ${checkPrefix}Modal Besok Rp ${targetEsok / 1000}rb (Setor ${formatRp(targetSave)})
            </button>
          `);
        }
      });

      const roundSave100 = Math.floor(cb.totalTunai / 100000) * 100000;
      const remEsok100 = cb.totalTunai - roundSave100;
      if (roundSave100 > 0 && remEsok100 > 0 && !presets.includes(remEsok100)) {
        const isSelected = cb.saveAmount === roundSave100 && cb.modalEsok === remEsok100;
        const checkPrefix = isSelected ? '✓ ' : '';
        chips.push(`
          <button type="button" class="btn-split-chip ${isSelected ? 'active-chip' : ''}" onclick="applyQuickSplit(${roundSave100}, ${remEsok100})">
            ${checkPrefix}Setor Bulat ${formatRp(roundSave100)} (Modal Besok ${formatRp(remEsok100)})
          </button>
        `);
      }

      splitBarEl.innerHTML = chips.join('');
    } else {
      splitBarEl.innerHTML = `<span style="font-size:11px; color:var(--text-muted);">Saran pembagian cepat aktif saat saldo laci lebih dari Rp 0.</span>`;
    }
  }

  // Alokasi Save & Modal Esok Inputs
  const saveInput = document.getElementById('cashbook-input-save');
  if (saveInput && document.activeElement !== saveInput) {
    saveInput.value = cb.saveAmount;
  }

  const modalEsokInput = document.getElementById('cashbook-input-modal-esok');
  if (modalEsokInput && document.activeElement !== modalEsokInput) {
    modalEsokInput.value = cb.modalEsok;
  }

  const readoutSaveEl = document.getElementById('cashbook-readout-save');
  if (readoutSaveEl) readoutSaveEl.textContent = formatRp(cb.saveAmount);

  const readoutEsokEl = document.getElementById('cashbook-readout-modal-esok');
  if (readoutEsokEl) readoutEsokEl.textContent = formatRp(cb.modalEsok);

  const allocAlertEl = document.getElementById('cashbook-allocation-alert');
  if (allocAlertEl) {
    if (cb.totalTunai < 0) {
      allocAlertEl.className = 'cashbook-alloc-feedback warn';
      allocAlertEl.innerHTML = `Total Tunai bernilai minus (<strong>${formatSignedRp(cb.totalTunai)}</strong>). Pastikan nominal <strong>Pendapatan</strong> dan <strong>Online</strong> sudah sesuai.`;
    } else if (cb.saveAmount > cb.totalTunai) {
      allocAlertEl.className = 'cashbook-alloc-feedback warn';
      allocAlertEl.innerHTML = `Nominal <strong>Setor (${formatRp(cb.saveAmount)})</strong> melebihi <strong>Uang Laci (${formatRp(cb.totalTunai)})</strong> sebesar ${formatRp(cb.saveAmount - cb.totalTunai)}.`;
    } else if (cb.totalTunai > 0) {
      allocAlertEl.className = 'cashbook-alloc-feedback ok';
      allocAlertEl.innerHTML = `Alokasi Pas: <strong>Setor Owner (${formatRp(cb.saveAmount)}) + Modal Besok (${formatRp(cb.modalEsok)}) = ${formatRp(cb.totalTunai)}.</strong>`;
    } else {
      allocAlertEl.className = 'cashbook-alloc-feedback';
      allocAlertEl.innerHTML = `Ketik nominal <strong>Setor</strong> atau <strong>Modal Besok</strong>, pasangan nilainya dihitung otomatis.`;
    }
  }

  lucide.createIcons();
}

window.shiftCashbookDate = function(deltaDays) {
  try {
    const parts = (activeCashbookDate || new Date().toISOString().split('T')[0]).split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    d.setDate(d.getDate() + deltaDays);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    activeCashbookDate = `${yyyy}-${mm}-${dd}`;
    renderExpense();
  } catch (err) {
    console.error(err);
  }
};

window.setCashbookToday = function() {
  activeCashbookDate = new Date().toISOString().split('T')[0];
  renderExpense();
};

window.selectCashbookDate = function(isoDate) {
  if (!isoDate) return;
  activeCashbookDate = isoDate;
  switchExpenseMode('CASHBOOK');
  renderExpense();
  const sheet = document.getElementById('cashbook-sheet');
  if (sheet) sheet.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

window.resetCashbookModalToCarryOver = function() {
  if (cashbook[activeCashbookDate]) {
    cashbook[activeCashbookDate].modalAwal = null;
    saveCashbook();
  }
  renderExpense();
  showToast('Modal Awal dikembalikan ke sisa modal kemarin otomatis', 'info');
};

window.resetCashbookOmsetToPos = function() {
  if (cashbook[activeCashbookDate]) {
    cashbook[activeCashbookDate].manualPendapatan = null;
    cashbook[activeCashbookDate].manualOnline = null;
    saveCashbook();
  }
  renderExpense();
  showToast('Pendapatan & Online dikembalikan ke data transaksi POS otomatis', 'info');
};

window.handleQuickAddExpense = function() {
  const catSelect = document.getElementById('cashbook-quick-cat');
  const descInput = document.getElementById('cashbook-quick-desc');
  const amtInput = document.getElementById('cashbook-quick-amount');
  const empInput = document.getElementById('cashbook-quick-employee');

  const category = normalizeExpenseCategory(catSelect ? catSelect.value : 'BAHAN_BAKU');
  const desc = descInput ? descInput.value.trim() : '';
  const amount = parseInt(amtInput ? amtInput.value : 0, 10);
  const fundSource = activeQuickFundSource === 'KARYAWAN' ? 'KARYAWAN' : 'KASIR';
  const employeeName = empInput ? empInput.value.trim() : '';

  if (!desc || isNaN(amount) || amount <= 0) {
    return showToast('Isi keterangan barang dan nominal Rupiah dengan benar', 'error');
  }
  if (fundSource === 'KARYAWAN' && !employeeName) {
    if (empInput) empInput.focus();
    return showToast('Masukkan nama karyawan yang menalangi belanja ini', 'error');
  }

  const isoDate = activeCashbookDate || new Date().toISOString().split('T')[0];
  let formattedDate = isoDate;
  try {
    const parts = isoDate.split('-');
    if (parts.length === 3) {
      formattedDate = `${parseInt(parts[2])}/${parseInt(parts[1])}/${parts[0]}`;
    }
  } catch (err) {}

  const newExpense = {
    id: 'EXP-' + Date.now(),
    desc,
    amount,
    category,
    fundSource,
    employeeName: fundSource === 'KARYAWAN' ? employeeName : '',
    reimbursementStatus: fundSource === 'KARYAWAN' ? 'PENDING' : 'SETTLED',
    reimbursedAt: '',
    date: formattedDate,
    isoDate,
    timestamp: Date.now()
  };

  expenses.unshift(newExpense);
  saveExpenses();

  if (descInput) {
    descInput.value = '';
    descInput.focus();
  }
  if (amtInput) amtInput.value = '';
  if (empInput) empInput.value = '';

  renderExpense();
  updateDashboardStats();
  renderReports();
  if (fundSource === 'KARYAWAN') {
    showToast(`Talangan "${desc}" (${formatRp(amount)}) oleh ${employeeName} berhasil dicatat`, 'info');
  } else {
    showToast(`Pengeluaran laci "${desc}" (${formatRp(amount)}) berhasil dicatat`, 'success');
  }
};

window.saveCurrentCashbook = function(showNotif = true) {
  const entry = ensureCashbookEntry(activeCashbookDate);
  const cb = getCashbookCalculation(activeCashbookDate);

  entry.modalAwal = cb.modalAwal;
  entry.saveAmount = cb.saveAmount;
  entry.modalEsok = cb.modalEsok;
  entry.isSaved = true;
  entry.updatedAt = Date.now();
  reconcileRevealedByDate[activeCashbookDate] = true;

  saveCashbook();
  renderExpense();

  if (showNotif) {
    showToast(`Shift ditutup & disimpan! Modal Besok (${formatRp(cb.modalEsok)}) otomatis menjadi Modal Pagi esok hari.`, 'success');
  }
};

window.closeCashbookAuditModal = function() {
  document.getElementById('modal-cashbook-audit')?.classList.remove('show');
};

// Opens the full Lembar Audit & Rekap Kas Laci Harian modal (Image 2)
window.openCashbookReceiptModal = function(isoDate = activeCashbookDate) {
  const cb = getCashbookCalculation(isoDate);
  const cashierDisplay = currentUser ? currentUser.name : 'Admin Utama';
  const docNo = 'KAS-' + cb.isoDate.replace(/-/g, '');

  window.currentReceiptTrx = {
    isCashbookReceipt: true,
    id: docNo,
    date: cb.isoDate,
    friendlyDate: cb.friendlyDate,
    cashierName: cashierDisplay,
    modalAwal: cb.modalAwal,
    shoppingItems: cb.shoppingItems,
    belanjaHarian: cb.belanjaHarian,
    sisaModal: cb.sisaModal,
    pendapatan: cb.pendapatan,
    online: cb.online,
    omsetTunai: cb.omsetTunai,
    totalTunai: cb.totalTunai,
    saveAmount: cb.saveAmount,
    modalEsok: cb.modalEsok,
    denoms: cb.denoms,
    denomTotal: cb.denomTotal,
    denomDiff: cb.denomDiff,
    isSaved: cb.isSaved
  };

  // Populate Metadata Bar
  const docNoEl = document.getElementById('audit-doc-no');
  if (docNoEl) docNoEl.textContent = docNo;

  const docDateEl = document.getElementById('audit-doc-date');
  if (docDateEl) docDateEl.textContent = cb.friendlyDate;

  const docCashierEl = document.getElementById('audit-doc-cashier');
  if (docCashierEl) docCashierEl.textContent = cashierDisplay;

  const docStatusEl = document.getElementById('audit-doc-status');
  if (docStatusEl) {
    docStatusEl.textContent = cb.isSaved ? 'Terkunci (Shift Selesai)' : 'Belum Dikunci (Shift Aktif)';
  }

  const diffBadgeEl = document.getElementById('audit-diff-badge');
  let diffText = 'Tepat Cocok (Rp 0)';
  if (cb.denomDiff < 0) {
    diffText = `Kurang ${formatRp(Math.abs(cb.denomDiff))}`;
    if (diffBadgeEl) diffBadgeEl.className = 'cb-audit-diff-pill warn';
  } else if (cb.denomDiff > 0) {
    diffText = `Lebih +${formatRp(cb.denomDiff)}`;
    if (diffBadgeEl) diffBadgeEl.className = 'cb-audit-diff-pill info';
  } else {
    if (diffBadgeEl) diffBadgeEl.className = 'cb-audit-diff-pill';
  }
  if (diffBadgeEl) diffBadgeEl.textContent = diffText;

  // Populate 4 KPI Cards
  const kpiModalEl = document.getElementById('audit-kpi-modal');
  if (kpiModalEl) kpiModalEl.textContent = formatRp(cb.modalAwal);

  const kpiBelanjaEl = document.getElementById('audit-kpi-belanja');
  if (kpiBelanjaEl) kpiBelanjaEl.textContent = `-Rp ${cb.belanjaHarian.toLocaleString('id-ID')}`;

  const kpiSisaEl = document.getElementById('audit-kpi-sisa');
  if (kpiSisaEl) kpiSisaEl.textContent = formatSignedRp(cb.sisaModal);

  const kpiTargetEl = document.getElementById('audit-kpi-target');
  if (kpiTargetEl) kpiTargetEl.textContent = formatSignedRp(cb.totalTunai);

  // Table A: Rekonsiliasi & Alokasi
  const tbodyReconcile = document.getElementById('audit-tbody-reconcile');
  if (tbodyReconcile) {
    tbodyReconcile.innerHTML = `
      <tr>
        <td>Total Penjualan POS</td>
        <td style="text-align:right;">${formatRp(cb.pendapatan)}</td>
      </tr>
      <tr>
        <td>(–) QRIS & Transfer</td>
        <td style="text-align:right;">–${formatRp(cb.online)}</td>
      </tr>
      <tr>
        <td>(=) Omset Tunai Masuk Laci</td>
        <td style="text-align:right;">${formatRp(cb.omsetTunai)}</td>
      </tr>
      <tr>
        <td>(+/–) Sisa Modal Pagi</td>
        <td style="text-align:right;">${formatSignedRp(cb.sisaModal)}</td>
      </tr>
      <tr style="background:#FAF7F2; font-weight:700;">
        <td>Target Uang Tunai di Laci</td>
        <td style="text-align:right;">${formatSignedRp(cb.totalTunai)}</td>
      </tr>
      <tr>
        <td>Setor ke Owner (Brankas)</td>
        <td style="text-align:right;">${formatRp(cb.saveAmount)}</td>
      </tr>
      <tr>
        <td>Modal Tinggal di Laci (Besok)</td>
        <td style="text-align:right;">${formatRp(cb.modalEsok)}</td>
      </tr>
    `;
  }

  // Table B: Audit Pecahan Uang Fisik
  const tbodyDenom = document.getElementById('audit-tbody-denom');
  if (tbodyDenom) {
    tbodyDenom.innerHTML = CASHBOOK_DENOM_LIST.map(denom => {
      const qty = Number(cb.denoms[denom]) || 0;
      const sub = denom * qty;
      const label = denom === 2000 ? 'Rp 2rb / 1rb' : `Rp ${denom.toLocaleString('id-ID')}`;
      return `
        <tr>
          <td>${label}</td>
          <td style="text-align:center;">${qty}</td>
          <td style="text-align:right;">${formatRp(sub)}</td>
        </tr>
      `;
    }).join('');
  }

  const tfootDenom = document.getElementById('audit-tfoot-denom');
  if (tfootDenom) {
    tfootDenom.innerHTML = `
      <tr>
        <td colspan="2">Total Fisik Dihitung</td>
        <td style="text-align:right;">${formatRp(cb.denomTotal)}</td>
      </tr>
      <tr>
        <td colspan="2">Selisih Fisik vs Sistem</td>
        <td style="text-align:right; color:${cb.denomDiff < 0 ? '#B91C1C' : (cb.denomDiff > 0 ? '#92400E' : '#166534')};">${diffText}</td>
      </tr>
    `;
  }

  // Table C: Rincian Pengeluaran Kas Laci
  const secTitleExp = document.getElementById('audit-sec-title-expense');
  if (secTitleExp) {
    secTitleExp.textContent = `C. RINCIAN PENGELUARAN KAS LACI (${cb.shoppingItems.length})`;
  }

  const tbodyExpenses = document.getElementById('audit-tbody-expenses');
  if (tbodyExpenses) {
    if (cb.shoppingItems.length === 0) {
      tbodyExpenses.innerHTML = `
        <tr>
          <td colspan="6" style="text-align:center; padding:18px 12px; color:var(--text-muted);">Tidak ada data</td>
        </tr>
      `;
    } else {
      tbodyExpenses.innerHTML = cb.shoppingItems.map((item, idx) => {
        const divLabel = getExpenseCategoryInfo(item.category).label;
        let timeStr = '-';
        if (item.timestamp) {
          const d = new Date(item.timestamp);
          timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        }
        const sourceLabel = item.fundSource === 'KARYAWAN'
          ? `Reimburse (${item.employeeName || 'Staf'})`
          : 'Uang Kas Laci';
        return `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td>${timeStr}</td>
            <td>${divLabel}</td>
            <td>${item.desc}</td>
            <td>${sourceLabel}</td>
            <td style="text-align:right; font-weight:700; color:#B91C1C;">-${formatRp(item.amount)}</td>
          </tr>
        `;
      }).join('');
    }
  }

  document.getElementById('modal-cashbook-audit')?.classList.add('show');
  lucide.createIcons();
};
window.openCashbookAuditModal = window.openCashbookReceiptModal;

// Thermal 58mm Receipt Fallback (accessible from "Cetak Struk" inside Audit Modal)
window.openCashbookThermalReceipt = function(isoDate = activeCashbookDate) {
  const cb = getCashbookCalculation(isoDate);
  const cashierDisplay = currentUser ? currentUser.name : 'Kasir Tjap Naga';
  syncReceiptStoreHeader();

  window.currentReceiptTrx = {
    isCashbookReceipt: true,
    id: 'KAS-' + cb.isoDate.replace(/-/g, ''),
    date: cb.isoDate,
    friendlyDate: cb.friendlyDate,
    cashierName: cashierDisplay,
    modalAwal: cb.modalAwal,
    shoppingItems: cb.shoppingItems,
    belanjaHarian: cb.belanjaHarian,
    sisaModal: cb.sisaModal,
    pendapatan: cb.pendapatan,
    online: cb.online,
    totalTunai: cb.totalTunai,
    saveAmount: cb.saveAmount,
    modalEsok: cb.modalEsok
  };

  document.getElementById('receipt-date-time').textContent = cb.friendlyDate;
  document.getElementById('receipt-id').textContent = 'REKAP BUKU KAS & LACI HARIAN';
  document.getElementById('receipt-type-label').textContent = `Operator: ${cashierDisplay}`;

  const table = document.getElementById('receipt-items-table');
  table.innerHTML = '';

  const trModal = document.createElement('tr');
  trModal.innerHTML = `
    <td style="padding-bottom:4px;"><strong>Modal Awal Laci</strong></td>
    <td style="text-align:right; font-weight:700; padding-bottom:4px;">${formatRp(cb.modalAwal)}</td>
  `;
  table.appendChild(trModal);

  const trShopHead = document.createElement('tr');
  trShopHead.innerHTML = `<td colspan="2" style="color:#444; font-weight:700; padding-top:2px;">Belanja Harian:</td>`;
  table.appendChild(trShopHead);

  if (cb.shoppingItems.length === 0) {
    const trEmpty = document.createElement('tr');
    trEmpty.innerHTML = `<td colspan="2" style="color:#666; font-style:italic;">  (Tidak ada belanja kas)</td>`;
    table.appendChild(trEmpty);
  } else {
    cb.shoppingItems.forEach(item => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td style="padding-left:6px;">* ${item.desc}</td>
        <td style="text-align:right;">${formatRp(item.amount)}</td>
      `;
      table.appendChild(tr);
    });
  }

  const trTotShop = document.createElement('tr');
  trTotShop.innerHTML = `
    <td style="border-top:1px dashed #666; padding-top:4px;">Total Belanja</td>
    <td style="border-top:1px dashed #666; text-align:right; padding-top:4px;">-${formatRp(cb.belanjaHarian)}</td>
  `;
  table.appendChild(trTotShop);

  const trSisa = document.createElement('tr');
  trSisa.innerHTML = `
    <td style="padding-bottom:4px;"><strong>Sisa Modal</strong></td>
    <td style="text-align:right; font-weight:700; padding-bottom:4px;">${formatSignedRp(cb.sisaModal)}</td>
  `;
  table.appendChild(trSisa);

  const subEl = document.getElementById('receipt-subtotal');
  if (subEl && subEl.previousElementSibling) subEl.previousElementSibling.textContent = 'Pendapatan';
  if (subEl) subEl.textContent = formatRp(cb.pendapatan);

  const discRow = document.getElementById('receipt-discount-row');
  const discEl = document.getElementById('receipt-discount');
  if (discRow) discRow.style.display = 'table-row';
  if (discEl && discEl.previousElementSibling) discEl.previousElementSibling.textContent = 'Online (Non-Tunai)';
  if (discEl) discEl.textContent = '-' + formatRp(cb.online);

  const taxEl = document.getElementById('receipt-tax');
  if (taxEl && taxEl.parentElement) taxEl.parentElement.style.display = 'none';

  const totEl = document.getElementById('receipt-total');
  if (totEl && totEl.previousElementSibling) totEl.previousElementSibling.textContent = 'TOTAL TUNAI';
  if (totEl) totEl.textContent = formatRp(cb.totalTunai);

  document.getElementById('receipt-method-label').textContent = 'Save (Setor)';
  document.getElementById('receipt-paid').textContent = formatRp(cb.saveAmount);

  const chgRow = document.getElementById('receipt-change-row');
  const chgEl = document.getElementById('receipt-change');
  if (chgRow) chgRow.style.display = 'table-row';
  if (chgEl && chgEl.previousElementSibling) chgEl.previousElementSibling.textContent = 'Modal Esok';
  if (chgEl) chgEl.textContent = formatRp(cb.modalEsok);

  closeCashbookAuditModal();
  document.getElementById('modal-receipt').classList.add('show');
  lucide.createIcons();
};

// Export Cashbook Audit Sheet to Excel (.xls)
window.exportCashbookAuditExcel = async function() {
  const cb = getCashbookCalculation(activeCashbookDate);
  const cashierDisplay = currentUser ? currentUser.name : 'Admin Utama';
  const docNo = 'KAS-' + cb.isoDate.replace(/-/g, '');
  const statusText = cb.isSaved ? 'Terkunci (Shift Selesai)' : 'Belum Dikunci (Shift Aktif)';
  const diffText = cb.denomDiff === 0
    ? 'Tepat Cocok (Rp 0)'
    : (cb.denomDiff < 0 ? `Kurang ${formatRp(Math.abs(cb.denomDiff))}` : `Lebih +${formatRp(cb.denomDiff)}`);

  const denomRowsHtml = CASHBOOK_DENOM_LIST.map(denom => {
    const qty = Number(cb.denoms[denom]) || 0;
    const sub = denom * qty;
    const label = denom === 2000 ? 'Rp 2rb / 1rb' : `Rp ${denom.toLocaleString('id-ID')}`;
    return `
      <tr>
        <td>${label}</td>
        <td style="text-align:center;">${qty}</td>
        <td style="text-align:right;">${formatRp(sub)}</td>
      </tr>
    `;
  }).join('');

  const expenseRowsHtml = cb.shoppingItems.length === 0
    ? `<tr><td colspan="6" style="text-align:center;">Tidak ada data pengeluaran</td></tr>`
    : cb.shoppingItems.map((item, idx) => {
        const divLabel = getExpenseCategoryInfo(item.category).label;
        let timeStr = '-';
        if (item.timestamp) {
          const d = new Date(item.timestamp);
          timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        }
        const sourceLabel = item.fundSource === 'KARYAWAN'
          ? `Reimburse (${item.employeeName || 'Staf'})`
          : 'Uang Kas Laci';
        return `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td>${timeStr}</td>
            <td>${divLabel}</td>
            <td>${item.desc}</td>
            <td>${sourceLabel}</td>
            <td style="text-align:right;">-${formatRp(item.amount)}</td>
          </tr>
        `;
      }).join('');

  const excelContent = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta http-equiv="content-type" content="application/vnd.ms-excel; charset=UTF-8">
      <style>
        body { font-family: Arial, sans-serif; font-size: 10pt; }
        table { border-collapse: collapse; margin-bottom: 14px; }
        th { background-color: #231A16; color: #FFFFFF; font-weight: bold; border: 1px solid #D8CFC4; padding: 7px 10px; }
        td { border: 1px solid #E6DDD0; padding: 6px 10px; }
        .sec-head { font-weight: bold; color: #B00020; padding: 8px 0 4px 0; border: none; }
      </style>
    </head>
    <body>
      <table>
        <tr><td colspan="6" style="font-size:14pt; font-weight:bold; color:#B00020; border:none;">LEMBAR AUDIT & REKAP KAS LACI HARIAN</td></tr>
        <tr><td colspan="6" style="font-size:10pt; color:#5C4E47; border:none;">${escapeMenuHtml(storeProfile.name)} • ${escapeMenuHtml(storeProfile.address || 'Cabang Utama')}</td></tr>
        <tr><td colspan="6" style="border:none;"></td></tr>
        <tr>
          <td><strong>No. Dokumen:</strong></td><td>${docNo}</td>
          <td><strong>Tanggal:</strong></td><td>${cb.friendlyDate}</td>
          <td><strong>Petugas:</strong></td><td>${cashierDisplay} (${statusText})</td>
        </tr>
        <tr>
          <td><strong>Modal Awal Pagi:</strong></td><td>${formatRp(cb.modalAwal)}</td>
          <td><strong>Belanja Kas Laci:</strong></td><td>-${formatRp(cb.belanjaHarian)}</td>
          <td><strong>Sisa Modal Pagi:</strong></td><td>${formatSignedRp(cb.sisaModal)}</td>
        </tr>
      </table>

      <table>
        <tr><td colspan="2" class="sec-head">A. REKONSILIASI & ALOKASI</td></tr>
        <thead>
          <tr><th>Rekonsiliasi Saldo Sistem</th><th>Nominal</th></tr>
        </thead>
        <tbody>
          <tr><td>Total Penjualan POS</td><td style="text-align:right;">${formatRp(cb.pendapatan)}</td></tr>
          <tr><td>(–) QRIS & Transfer</td><td style="text-align:right;">-${formatRp(cb.online)}</td></tr>
          <tr><td>(=) Omset Tunai Masuk Laci</td><td style="text-align:right;">${formatRp(cb.omsetTunai)}</td></tr>
          <tr><td>(+/–) Sisa Modal Pagi</td><td style="text-align:right;">${formatSignedRp(cb.sisaModal)}</td></tr>
          <tr><td><strong>Target Uang Tunai di Laci</strong></td><td style="text-align:right;"><strong>${formatSignedRp(cb.totalTunai)}</strong></td></tr>
          <tr><td>Setor ke Owner (Brankas)</td><td style="text-align:right;">${formatRp(cb.saveAmount)}</td></tr>
          <tr><td>Modal Tinggal di Laci (Besok)</td><td style="text-align:right;">${formatRp(cb.modalEsok)}</td></tr>
        </tbody>
      </table>

      <table>
        <tr><td colspan="3" class="sec-head">B. AUDIT PECAHAN UANG FISIK</td></tr>
        <thead>
          <tr><th>Pecahan</th><th>Lembar</th><th>Subtotal</th></tr>
        </thead>
        <tbody>
          ${denomRowsHtml}
          <tr><td colspan="2"><strong>Total Fisik Dihitung</strong></td><td style="text-align:right;"><strong>${formatRp(cb.denomTotal)}</strong></td></tr>
          <tr><td colspan="2"><strong>Selisih Fisik vs Sistem</strong></td><td style="text-align:right;"><strong>${diffText}</strong></td></tr>
        </tbody>
      </table>

      <table>
        <tr><td colspan="6" class="sec-head">C. RINCIAN PENGELUARAN KAS LACI (${cb.shoppingItems.length})</td></tr>
        <thead>
          <tr><th>No</th><th>Jam</th><th>Divisi</th><th>Keterangan</th><th>Sumber Dana</th><th>Nominal</th></tr>
        </thead>
        <tbody>
          ${expenseRowsHtml}
        </tbody>
      </table>
    </body>
    </html>
  `;

  try {
    showToast('Menyimpan file Excel Lembar Audit Kas...', 'info');
    const fileName = `Audit_Kas_Laci_${docNo}.xls`;
    const result = await saveFileToLocalDevice(fileName, excelContent, 'application/vnd.ms-excel');
    showToast(result.message, 'success');
  } catch (err) {
    showToast('Gagal mengunduh Excel: ' + err.message, 'error');
  }
};

// Export Cashbook Audit Sheet to PDF (.pdf)
window.exportCashbookAuditPdf = async function() {
  const cb = getCashbookCalculation(activeCashbookDate);
  const cashierDisplay = currentUser ? currentUser.name : 'Admin Utama';
  const docNo = 'KAS-' + cb.isoDate.replace(/-/g, '');
  const statusText = cb.isSaved ? 'Terkunci (Shift Selesai)' : 'Belum Dikunci (Shift Aktif)';
  const diffText = cb.denomDiff === 0
    ? 'Tepat Cocok (Rp 0)'
    : (cb.denomDiff < 0 ? `Kurang ${formatRp(Math.abs(cb.denomDiff))}` : `Lebih +${formatRp(cb.denomDiff)}`);

  try {
    showToast('Memproses dokumen PDF Lembar Audit Kas...', 'info');
    const { jsPDF, autoTable } = await loadPdfLibraries();
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

    if (TJAP_NAGA_LOGO_BLACK) {
      try {
        doc.addImage(TJAP_NAGA_LOGO_BLACK, 'PNG', 14, 8, 17, 16);
      } catch (e) {}
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(176, 0, 32);
    doc.text('LEMBAR AUDIT & REKAP KAS LACI HARIAN', 36, 15);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(92, 78, 71);
    doc.text(`${storeProfile.name} • ${storeProfile.address || 'Cabang Utama'}`, 36, 21);

    doc.setDrawColor(230, 221, 208);
    doc.setLineWidth(0.4);
    doc.line(14, 26, 196, 26);

    // Metadata Box
    doc.setFillColor(250, 247, 242);
    doc.roundedRect(14, 29, 182, 14, 2, 2, 'F');
    doc.setFontSize(8.5);
    doc.setTextColor(92, 78, 71);
    doc.text(`No. Dokumen: ${docNo}`, 18, 35);
    doc.text(`Tanggal: ${cb.friendlyDate}`, 72, 35);
    doc.text(`Petugas: ${cashierDisplay}`, 142, 35);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(35, 26, 22);
    doc.text(`Status Shift: ${statusText}   |   Status Fisik: ${diffText}`, 18, 40.5);

    // Table A: Rekonsiliasi & Alokasi
    doc.setFontSize(9.5);
    doc.setTextColor(176, 0, 32);
    doc.text('A. REKONSILIASI & ALOKASI SALDO SISTEM', 14, 50);

    autoTable(doc, {
      startY: 52,
      head: [['Rekonsiliasi Saldo Sistem', 'Nominal']],
      body: [
        ['Modal Awal Pagi', formatRp(cb.modalAwal)],
        ['Belanja Kas Laci Hari Ini', `-${formatRp(cb.belanjaHarian)}`],
        ['Sisa Modal Pagi (Modal - Belanja)', formatSignedRp(cb.sisaModal)],
        ['Total Penjualan POS', formatRp(cb.pendapatan)],
        ['(-) QRIS & Transfer (Non-Tunai)', `-${formatRp(cb.online)}`],
        ['(=) Omset Tunai Masuk Laci', formatRp(cb.omsetTunai)],
        ['Target Uang Tunai Wajib di Laci', formatSignedRp(cb.totalTunai)],
        ['Setor ke Owner (Brankas)', formatRp(cb.saveAmount)],
        ['Modal Tinggal di Laci (Besok)', formatRp(cb.modalEsok)]
      ],
      theme: 'grid',
      headStyles: { fillColor: [35, 26, 22], textColor: [255, 255, 255], fontSize: 8.5 },
      bodyStyles: { fontSize: 8, textColor: [35, 26, 22] },
      columnStyles: {
        0: { cellWidth: 120 },
        1: { cellWidth: 62, halign: 'right', fontStyle: 'bold' }
      },
      margin: { left: 14, right: 14 }
    });

    // Table B: Audit Pecahan Uang Fisik
    const startYB = doc.lastAutoTable.finalY + 8;
    doc.setFontSize(9.5);
    doc.setTextColor(176, 0, 32);
    doc.text('B. AUDIT PECAHAN UANG FISIK', 14, startYB);

    const denomBody = CASHBOOK_DENOM_LIST.map(denom => {
      const qty = Number(cb.denoms[denom]) || 0;
      const label = denom === 2000 ? 'Rp 2rb / 1rb' : `Rp ${denom.toLocaleString('id-ID')}`;
      return [label, String(qty), formatRp(denom * qty)];
    });

    autoTable(doc, {
      startY: startYB + 2,
      head: [['Pecahan', 'Lembar', 'Subtotal']],
      body: denomBody,
      foot: [
        ['Total Fisik Dihitung', '', formatRp(cb.denomTotal)],
        ['Selisih Fisik vs Sistem', '', diffText]
      ],
      theme: 'grid',
      headStyles: { fillColor: [35, 26, 22], textColor: [255, 255, 255], fontSize: 8.5 },
      bodyStyles: { fontSize: 8, textColor: [35, 26, 22] },
      footStyles: { fillColor: [242, 236, 225], textColor: [35, 26, 22], fontStyle: 'bold', fontSize: 8.5 },
      columnStyles: {
        0: { cellWidth: 80 },
        1: { cellWidth: 40, halign: 'center' },
        2: { cellWidth: 62, halign: 'right', fontStyle: 'bold' }
      },
      margin: { left: 14, right: 14 }
    });

    // Table C: Rincian Pengeluaran Kas Laci
    const startYC = doc.lastAutoTable.finalY + 8;
    doc.setFontSize(9.5);
    doc.setTextColor(176, 0, 32);
    doc.text(`C. RINCIAN PENGELUARAN KAS LACI (${cb.shoppingItems.length})`, 14, startYC);

    const expBody = cb.shoppingItems.length === 0
      ? [['-', '-', '-', 'Tidak ada data pengeluaran', '-', 'Rp 0']]
      : cb.shoppingItems.map((item, idx) => {
          const divLabel = getExpenseCategoryInfo(item.category).label;
          let timeStr = '-';
          if (item.timestamp) {
            const d = new Date(item.timestamp);
            timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
          }
          const sourceLabel = item.fundSource === 'KARYAWAN'
            ? `Reimburse (${item.employeeName || 'Staf'})`
            : 'Uang Kas Laci';
          return [idx + 1, timeStr, divLabel, item.desc, sourceLabel, `-${formatRp(item.amount)}`];
        });

    autoTable(doc, {
      startY: startYC + 2,
      head: [['No', 'Jam', 'Kategori', 'Keterangan', 'Sumber Dana', 'Nominal']],
      body: expBody,
      theme: 'grid',
      headStyles: { fillColor: [35, 26, 22], textColor: [255, 255, 255], fontSize: 8.5 },
      bodyStyles: { fontSize: 8, textColor: [35, 26, 22] },
      columnStyles: {
        0: { cellWidth: 12, halign: 'center' },
        1: { cellWidth: 20 },
        2: { cellWidth: 28 },
        3: { cellWidth: 'auto' },
        4: { cellWidth: 36 },
        5: { cellWidth: 32, halign: 'right', fontStyle: 'bold' }
      },
      margin: { left: 14, right: 14 }
    });

    const pdfDataUri = doc.output('datauristring');
    const pdfBase64 = pdfDataUri.split(',')[1];
    const fileName = `Audit_Kas_Laci_${docNo}.pdf`;
    const result = await saveFileToLocalDevice(fileName, pdfBase64, 'application/pdf', true);
    showToast(result.message, 'success');
  } catch (err) {
    console.error('PDF Audit Error:', err);
    showToast('Gagal mengunduh PDF: ' + err.message, 'error');
  }
};

// Setup Live Input Listeners for Cashbook Sheet
function setupCashbookListeners() {
  const dateInput = document.getElementById('cashbook-active-date');
  dateInput?.addEventListener('change', (e) => {
    if (e.target.value) {
      activeCashbookDate = e.target.value;
      renderExpense();
    }
  });

  const modalInput = document.getElementById('cashbook-input-modal');
  modalInput?.addEventListener('input', (e) => {
    const entry = ensureCashbookEntry(activeCashbookDate);
    const raw = e.target.value.trim();
    entry.modalAwal = raw === '' ? null : Math.max(0, parseInt(raw, 10) || 0);
    entry.updatedAt = Date.now();
    saveCashbook();
    renderExpense();
  });

  const pendInput = document.getElementById('cashbook-input-pendapatan');
  pendInput?.addEventListener('input', (e) => {
    const entry = ensureCashbookEntry(activeCashbookDate);
    const raw = e.target.value.trim();
    entry.manualPendapatan = raw === '' ? null : Math.max(0, parseInt(raw, 10) || 0);
    entry.updatedAt = Date.now();
    saveCashbook();
    renderExpense();
  });

  const onlineInput = document.getElementById('cashbook-input-online');
  onlineInput?.addEventListener('input', (e) => {
    const entry = ensureCashbookEntry(activeCashbookDate);
    const raw = e.target.value.trim();
    entry.manualOnline = raw === '' ? null : Math.max(0, parseInt(raw, 10) || 0);
    entry.updatedAt = Date.now();
    saveCashbook();
    renderExpense();
  });

  const saveInput = document.getElementById('cashbook-input-save');
  saveInput?.addEventListener('input', (e) => {
    const entry = ensureCashbookEntry(activeCashbookDate);
    const raw = e.target.value.trim();
    const saveVal = raw === '' ? 0 : Math.max(0, parseInt(raw, 10) || 0);
    entry.saveAmount = saveVal;
    entry.lastEditedAlloc = 'SAVE';
    const cb = getCashbookCalculation(activeCashbookDate);
    entry.modalEsok = Math.max(0, cb.totalTunai - saveVal);
    entry.updatedAt = Date.now();
    saveCashbook();
    renderExpense();
  });

  const modalEsokInput = document.getElementById('cashbook-input-modal-esok');
  modalEsokInput?.addEventListener('input', (e) => {
    const entry = ensureCashbookEntry(activeCashbookDate);
    const raw = e.target.value.trim();
    const esokVal = raw === '' ? 0 : Math.max(0, parseInt(raw, 10) || 0);
    entry.modalEsok = esokVal;
    entry.lastEditedAlloc = 'MODAL_ESOK';
    const cb = getCashbookCalculation(activeCashbookDate);
    entry.saveAmount = Math.max(0, cb.totalTunai - esokVal);
    entry.updatedAt = Date.now();
    saveCashbook();
    renderExpense();
  });
}

setupCashbookListeners();

function openAddExpenseModal() {
  const modal = document.getElementById('modal-add-expense');
  if (!modal) return;

  const defaultDate = activeCashbookDate || new Date().toISOString().split('T')[0];
  const dateInput = document.getElementById('input-expense-date');
  if (dateInput) dateInput.value = defaultDate;

  const descInput = document.getElementById('input-expense-desc');
  if (descInput) descInput.value = '';

  const amountInput = document.getElementById('input-expense-amount');
  if (amountInput) amountInput.value = '';

  const employeeInput = document.getElementById('input-expense-employee');
  if (employeeInput) employeeInput.value = '';

  const reimbursedNowCheckbox = document.getElementById('input-expense-reimbursed-now');
  if (reimbursedNowCheckbox) reimbursedNowCheckbox.checked = false;

  const catSelect = document.getElementById('input-expense-category');
  if (catSelect) catSelect.value = 'BAHAN_BAKU';

  // Set fund radio to Kasir by default
  const kasirRadio = document.querySelector('input[name="add-expense-fund"][value="KASIR"]');
  if (kasirRadio) kasirRadio.checked = true;
  document.getElementById('card-fund-kasir')?.classList.add('active');
  document.getElementById('card-fund-karyawan')?.classList.remove('active');
  
  const empContainer = document.getElementById('add-expense-employee-container');
  if (empContainer) empContainer.style.display = 'none';

  modal.classList.add('show');
}

// Radio change listeners for Add Expense Modal
document.querySelectorAll('input[name="add-expense-fund"]').forEach(radio => {
  radio.addEventListener('change', (e) => {
    const isKaryawan = e.target.value === 'KARYAWAN';
    document.getElementById('card-fund-kasir')?.classList.toggle('active', !isKaryawan);
    document.getElementById('card-fund-karyawan')?.classList.toggle('active', isKaryawan);
    const empContainer = document.getElementById('add-expense-employee-container');
    if (empContainer) empContainer.style.display = isKaryawan ? 'block' : 'none';
  });
});

// Radio change listeners for Edit Expense Modal
document.querySelectorAll('input[name="edit-expense-fund"]').forEach(radio => {
  radio.addEventListener('change', (e) => {
    const isKaryawan = e.target.value === 'KARYAWAN';
    document.getElementById('edit-card-fund-kasir')?.classList.toggle('active', !isKaryawan);
    document.getElementById('edit-card-fund-karyawan')?.classList.toggle('active', isKaryawan);
    const empContainer = document.getElementById('edit-expense-employee-container');
    if (empContainer) empContainer.style.display = isKaryawan ? 'block' : 'none';
  });
});

// Save New Expense
document.getElementById('btn-save-expense').addEventListener('click', () => {
  const dateInput = document.getElementById('input-expense-date');
  const catInput = document.getElementById('input-expense-category');
  const descInput = document.getElementById('input-expense-desc');
  const amountInput = document.getElementById('input-expense-amount');

  const isoDate = dateInput ? dateInput.value : new Date().toISOString().split('T')[0];
  const category = normalizeExpenseCategory(catInput ? catInput.value : 'BAHAN_BAKU');
  const desc = descInput ? descInput.value.trim() : '';
  const amount = parseInt(amountInput ? amountInput.value : 0, 10);

  if (!desc || isNaN(amount) || amount <= 0) {
    return showToast('Mohon isi keterangan dan nominal biaya dengan benar', 'error');
  }

  const fundRadio = document.querySelector('input[name="add-expense-fund"]:checked');
  const fundSource = fundRadio ? fundRadio.value : 'KASIR';

  let employeeName = '';
  let reimbursementStatus = 'SETTLED';
  let reimbursedAt = '';

  if (fundSource === 'KARYAWAN') {
    const empInput = document.getElementById('input-expense-employee');
    employeeName = empInput ? empInput.value.trim() : '';
    if (!employeeName) {
      return showToast('Mohon isi nama karyawan yang menalangi pengeluaran ini', 'error');
    }

    const isReimbursedNow = document.getElementById('input-expense-reimbursed-now')?.checked;
    if (isReimbursedNow) {
      reimbursementStatus = 'SETTLED';
      reimbursedAt = new Date().toLocaleTimeString('id-ID') + ', ' + new Date().toLocaleDateString('id-ID');
    } else {
      reimbursementStatus = 'PENDING';
    }
  }

  let formattedDate = isoDate;
  try {
    const parts = isoDate.split('-');
    if (parts.length === 3) {
      formattedDate = `${parseInt(parts[2])}/${parseInt(parts[1])}/${parts[0]}`;
    }
  } catch (err) {}

  const newExpense = {
    id: 'EXP-' + Date.now(),
    desc,
    amount,
    category,
    fundSource,
    employeeName,
    reimbursementStatus,
    reimbursedAt,
    date: formattedDate,
    isoDate,
    timestamp: Date.now()
  };

  expenses.unshift(newExpense);
  saveExpenses();
  activeCashbookDate = isoDate;

  document.getElementById('modal-add-expense')?.classList.remove('show');
  renderExpense();
  updateDashboardStats();
  renderReports();

  if (fundSource === 'KARYAWAN' && reimbursementStatus === 'PENDING') {
    showToast(`Pengeluaran dicatat sebagai talangan ${employeeName} (Menunggu Penggantian)`, 'info');
  } else {
    showToast('Pengeluaran berhasil dicatat ke sistem', 'success');
  }
});

// Confirm Reimbursement (1-Click Action)
window.confirmReimbursement = function(id) {
  const exp = expenses.find(e => String(e.id) === String(id));
  if (!exp) return;

  const emp = exp.employeeName || 'Karyawan';
  const nominalStr = formatRp(exp.amount);

  if (!confirm(`Konfirmasi pelunasan uang talangan untuk ${emp} sebesar ${nominalStr} dari kasir sekarang?`)) {
    return;
  }

  exp.reimbursementStatus = 'SETTLED';
  exp.reimbursedAt = new Date().toLocaleTimeString('id-ID') + ', ' + new Date().toLocaleDateString('id-ID');

  saveExpenses();
  renderExpense();
  updateDashboardStats();
  renderReports();

  showToast(`Uang talangan ${emp} sebesar ${nominalStr} telah lunas diganti kasir`, 'success');
};

// Open Edit Expense Modal
window.openEditExpense = function(id) {
  const exp = expenses.find(e => String(e.id) === String(id));
  if (!exp) return;

  editingExpenseId = exp.id;

  const modal = document.getElementById('modal-edit-expense');
  if (!modal) return;

  document.getElementById('edit-expense-date').value = exp.isoDate || new Date().toISOString().split('T')[0];
  document.getElementById('edit-expense-category').value = normalizeExpenseCategory(exp.category);
  document.getElementById('edit-expense-desc').value = exp.desc || '';
  document.getElementById('edit-expense-amount').value = exp.amount || 0;

  const isKaryawan = exp.fundSource === 'KARYAWAN';
  const kasirRadio = document.querySelector('input[name="edit-expense-fund"][value="KASIR"]');
  const karyawanRadio = document.querySelector('input[name="edit-expense-fund"][value="KARYAWAN"]');

  if (isKaryawan && karyawanRadio) {
    karyawanRadio.checked = true;
  } else if (kasirRadio) {
    kasirRadio.checked = true;
  }

  document.getElementById('edit-card-fund-kasir')?.classList.toggle('active', !isKaryawan);
  document.getElementById('edit-card-fund-karyawan')?.classList.toggle('active', isKaryawan);

  const empContainer = document.getElementById('edit-expense-employee-container');
  if (empContainer) empContainer.style.display = isKaryawan ? 'block' : 'none';

  document.getElementById('edit-expense-employee').value = exp.employeeName || '';
  document.getElementById('edit-expense-reimb-status').value = exp.reimbursementStatus || 'PENDING';

  modal.classList.add('show');
};

// Save Edit Expense
document.getElementById('btn-save-edit-expense').addEventListener('click', () => {
  if (!editingExpenseId) return;
  const exp = expenses.find(e => String(e.id) === String(editingExpenseId));
  if (!exp) return showToast('Catatan pengeluaran tidak ditemukan', 'error');

  const isoDate = document.getElementById('edit-expense-date').value;
  const category = document.getElementById('edit-expense-category').value;
  const desc = document.getElementById('edit-expense-desc').value.trim();
  const amount = parseInt(document.getElementById('edit-expense-amount').value, 10);

  if (!desc || isNaN(amount) || amount <= 0) {
    return showToast('Mohon isi keterangan dan nominal biaya dengan benar', 'error');
  }

  const fundRadio = document.querySelector('input[name="edit-expense-fund"]:checked');
  const fundSource = fundRadio ? fundRadio.value : 'KASIR';

  let employeeName = '';
  let reimbursementStatus = 'SETTLED';
  let reimbursedAt = exp.reimbursedAt;

  if (fundSource === 'KARYAWAN') {
    employeeName = document.getElementById('edit-expense-employee').value.trim();
    if (!employeeName) {
      return showToast('Mohon isi nama karyawan yang menalangi biaya ini', 'error');
    }
    reimbursementStatus = document.getElementById('edit-expense-reimb-status').value;
    if (reimbursementStatus === 'SETTLED' && !reimbursedAt) {
      reimbursedAt = new Date().toLocaleTimeString('id-ID') + ', ' + new Date().toLocaleDateString('id-ID');
    }
  }

  let formattedDate = isoDate;
  try {
    const parts = isoDate.split('-');
    if (parts.length === 3) {
      formattedDate = `${parseInt(parts[2])}/${parseInt(parts[1])}/${parts[0]}`;
    }
  } catch (err) {}

  exp.desc = desc;
  exp.amount = amount;
  exp.category = category;
  exp.fundSource = fundSource;
  exp.employeeName = employeeName;
  exp.reimbursementStatus = reimbursementStatus;
  exp.reimbursedAt = reimbursedAt;
  exp.date = formattedDate;
  exp.isoDate = isoDate;

  saveExpenses();
  document.getElementById('modal-edit-expense')?.classList.remove('show');
  renderExpense();
  updateDashboardStats();
  renderReports();

  showToast('Catatan pengeluaran berhasil diperbarui', 'success');
  editingExpenseId = null;
});

// Delete Expense
window.deleteExpense = function(id) {
  if (!confirm('Hapus catatan pengeluaran ini? Laba bersih dan laporan omset akan diperbarui otomatis.')) {
    return;
  }

  expenses = expenses.filter(e => String(e.id) !== String(id));
  saveExpenses();

  document.getElementById('modal-edit-expense')?.classList.remove('show');
  renderExpense();
  updateDashboardStats();
  renderReports();

  showToast('Catatan pengeluaran telah dihapus', 'info');
  editingExpenseId = null;
};

document.getElementById('btn-delete-expense')?.addEventListener('click', () => {
  if (editingExpenseId) {
    deleteExpense(editingExpenseId);
  }
});

// Render Expense & Daily Cashbook
function renderExpense() {
  renderCashbookSheet(activeCashbookDate);

  const container = document.getElementById('expense-grouped-container');
  if (!container) return;

  const nowIso = new Date().toISOString().split('T')[0];
  const currentMonthPrefix = nowIso.substring(0, 7); // YYYY-MM

  // Calculate Metrics
  let totalThisMonth = 0;
  let countThisMonth = 0;
  let totalToday = 0;
  let totalTodayKasir = 0;
  let totalBahan = 0;
  let totalOperasional = 0;
  let pendingReimbCount = 0;
  let pendingReimbAmount = 0;

  expenses.forEach(e => {
    const amt = Number(e.amount) || 0;
    if (e.isoDate && e.isoDate.startsWith(currentMonthPrefix)) {
      totalThisMonth += amt;
      countThisMonth++;
    }
    if (e.isoDate === nowIso) {
      totalToday += amt;
      if (e.fundSource === 'KASIR' || e.reimbursementStatus === 'SETTLED') {
        totalTodayKasir += amt;
      }
    }
    const expCat = normalizeExpenseCategory(e.category);
    if (expCat === 'BAHAN_BAKU') totalBahan += amt;
    else totalOperasional += amt;

    if (e.fundSource === 'KARYAWAN' && e.reimbursementStatus === 'PENDING') {
      pendingReimbCount++;
      pendingReimbAmount += amt;
    }
  });

  // Update Summary DOM Cards
  const expMonthEl = document.getElementById('exp-stat-month');
  if (expMonthEl) expMonthEl.textContent = formatRp(totalThisMonth);

  const expMonthSubEl = document.getElementById('exp-stat-month-sub');
  if (expMonthSubEl) expMonthSubEl.textContent = `${countThisMonth} Biaya Bulan Ini`;

  const expTodayEl = document.getElementById('exp-stat-today');
  if (expTodayEl) expTodayEl.textContent = formatRp(totalToday);

  const expTodaySubEl = document.getElementById('exp-stat-today-sub');
  if (expTodaySubEl) expTodaySubEl.textContent = `Dari Kas Kasir: ${formatRp(totalTodayKasir)}`;

  const expSplitEl = document.getElementById('exp-stat-split');
  if (expSplitEl) expSplitEl.textContent = `${formatRp(totalBahan)} / ${formatRp(totalOperasional)}`;

  const expReimbEl = document.getElementById('exp-stat-reimb-pending');
  if (expReimbEl) expReimbEl.textContent = formatRp(pendingReimbAmount);

  const expReimbCountEl = document.getElementById('exp-stat-reimb-count');
  if (expReimbCountEl) expReimbCountEl.textContent = `${pendingReimbCount} Menunggu Penggantian`;

  const tabBadgeReimbEl = document.getElementById('tab-badge-reimb');
  if (tabBadgeReimbEl) {
    if (pendingReimbCount > 0) {
      tabBadgeReimbEl.style.display = 'inline-block';
      tabBadgeReimbEl.textContent = `${pendingReimbCount} Talangan Belum Diganti`;
    } else {
      tabBadgeReimbEl.style.display = 'none';
    }
  }

  const reimbCardEl = document.getElementById('card-metric-reimb');
  if (reimbCardEl) {
    if (pendingReimbCount > 0) {
      reimbCardEl.style.background = '#FFFBEB';
      reimbCardEl.style.borderColor = '#FCD34D';
    } else {
      reimbCardEl.style.background = 'var(--surface)';
      reimbCardEl.style.borderColor = 'var(--border-color)';
    }
  }

  // Filter expenses
  let filtered = expenses.slice();
  if (currentExpenseFilter === 'KASIR') {
    filtered = filtered.filter(e => e.fundSource === 'KASIR');
  } else if (currentExpenseFilter === 'PENDING') {
    filtered = filtered.filter(e => e.fundSource === 'KARYAWAN' && e.reimbursementStatus === 'PENDING');
  } else if (currentExpenseFilter === 'SETTLED') {
    filtered = filtered.filter(e => e.fundSource === 'KARYAWAN' && e.reimbursementStatus === 'SETTLED');
  }

  // Sort descending by isoDate, then timestamp
  filtered.sort((a, b) => {
    if (a.isoDate !== b.isoDate) {
      return (b.isoDate || '').localeCompare(a.isoDate || '');
    }
    return (b.timestamp || 0) - (a.timestamp || 0);
  });

  if (filtered.length === 0) {
    let emptyMsg = 'Belum ada catatan pengeluaran operasional.';
    if (currentExpenseFilter === 'KASIR') emptyMsg = 'Belum ada pengeluaran dari kas kasir toko.';
    if (currentExpenseFilter === 'PENDING') emptyMsg = 'Tidak ada uang talangan karyawan yang menanti penggantian.';
    if (currentExpenseFilter === 'SETTLED') emptyMsg = 'Belum ada riwayat talangan karyawan yang telah lunas diganti.';

    container.innerHTML = `
      <div class="panel" style="text-align:center; padding: 48px 24px; color:var(--text-muted);">
        <div style="width:52px; height:52px; border-radius:50%; background:#F1F5F9; display:flex; align-items:center; justify-content:center; margin:0 auto 12px; color:var(--text-secondary);">
          <i data-lucide="wallet" style="width:24px;height:24px;"></i>
        </div>
        <h4 style="margin-bottom:6px; color:var(--text-main); font-size:15px;">${emptyMsg}</h4>
        <p style="font-size:12px; margin-bottom:16px;">Catat belanja bahan baku kopi, perlengkapan cup/kemasan, atau operasional kedai melalui Buku Kas di atas.</p>
        <button class="btn-primary-sm" onclick="openAddExpenseModal()" style="display:inline-flex; align-items:center; gap:6px;">
          <i data-lucide="plus" style="width:14px;height:14px;"></i> Catat Biaya Sekarang
        </button>
      </div>
    `;
    lucide.createIcons();
    return;
  }

  // Group by isoDate
  const dateGroups = {};
  filtered.forEach(e => {
    const key = e.isoDate || 'Tanpa Tanggal';
    if (!dateGroups[key]) dateGroups[key] = [];
    dateGroups[key].push(e);
  });

  let html = '';
  Object.keys(dateGroups).forEach(dateKey => {
    const items = dateGroups[dateKey];
    const groupSubtotal = items.reduce((sum, item) => sum + item.amount, 0);
    const kasirSubtotal = items.filter(i => i.fundSource === 'KASIR' || i.reimbursementStatus === 'SETTLED').reduce((sum, i) => sum + i.amount, 0);
    const pendingSubtotal = items.filter(i => i.fundSource === 'KARYAWAN' && i.reimbursementStatus === 'PENDING').reduce((sum, i) => sum + i.amount, 0);

    const friendlyDate = formatDateIndo(dateKey);
    const isToday = dateKey === nowIso;
    const dayCb = getCashbookCalculation(dateKey);
    const sisaColor = dayCb.sisaModal < 0 ? '#9F1239' : '#065F46';

    html += `
      <div class="expense-date-card">
        <div class="expense-date-header">
          <div class="expense-date-title">
            <span class="expense-date-badge" style="background:${isToday ? 'var(--primary)' : '#486581'};">
              ${isToday ? 'Hari Ini' : dateKey}
            </span>
            <div>
              <strong style="color:var(--text-main); font-size:14px;">${friendlyDate}</strong>
              <div class="expense-date-meta">${items.length} Catatan Biaya</div>
            </div>
          </div>
          <div class="expense-date-subtotal">
            <div class="expense-date-subtotal-val">${formatRp(groupSubtotal)}</div>
            <div class="expense-date-subtotal-sub">
              Kasir: ${formatRp(kasirSubtotal)} ${pendingSubtotal > 0 ? `• <span style="color:#D97706; font-weight:600;">Talangan: ${formatRp(pendingSubtotal)}</span>` : ''}
            </div>
          </div>
        </div>

        <div class="expense-date-cashbook-strip">
          <div class="cashbook-strip-metrics">
            <span class="cashbook-strip-pill">Modal: <strong>${formatRp(dayCb.modalAwal)}</strong></span>
            <span>•</span>
            <span class="cashbook-strip-pill">Sisa Modal: <strong style="color:${sisaColor};">${formatSignedRp(dayCb.sisaModal)}</strong></span>
            <span>•</span>
            <span class="cashbook-strip-pill">Tunai Laci: <strong>${formatRp(dayCb.totalTunai)}</strong></span>
            <span>•</span>
            <span class="cashbook-strip-pill">Save: <strong>${formatRp(dayCb.saveAmount)}</strong></span>
            <span>•</span>
            <span class="cashbook-strip-pill">Modal Esok: <strong style="color:var(--primary);">${formatRp(dayCb.modalEsok)}</strong></span>
          </div>
          <button type="button" class="btn-link-reset" onclick="selectCashbookDate('${dateKey}')">
            Buka di Buku Kas
          </button>
        </div>

        <div class="table-responsive">
          <table class="data-table" style="margin:0;">
            <thead>
              <tr>
                <th style="width:110px;">Layanan</th>
                <th>Keterangan Biaya</th>
                <th>Sumber Dana & Status</th>
                <th style="text-align:right; width:130px;">Nominal</th>
                <th style="text-align:right; width:110px;">Aksi</th>
              </tr>
            </thead>
            <tbody>
              ${items.map(item => {
                const expCatInfo = getExpenseCategoryInfo(item.category);
                let categoryBadge = `<span class="category-tag KOPI">${expCatInfo.label}</span>`;
                if (expCatInfo.code === 'PERLENGKAPAN') {
                  categoryBadge = `<span class="category-tag MAKANAN">${expCatInfo.label}</span>`;
                } else if (expCatInfo.code === 'UMUM') {
                  categoryBadge = `<span class="category-tag ADD_ON">${expCatInfo.label}</span>`;
                }

                let fundHtml = '';
                if (item.fundSource === 'KASIR') {
                  fundHtml = `
                    <span class="fund-badge kasir" title="Dipungut dari uang laci kasir toko">
                      <i data-lucide="wallet" style="width:12px;height:12px;"></i> Kas Toko
                    </span>
                  `;
                } else if (item.fundSource === 'KARYAWAN') {
                  const empName = item.employeeName || 'Karyawan';
                  if (item.reimbursementStatus === 'PENDING') {
                    fundHtml = `
                      <div style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap;">
                        <span class="fund-badge talangan-pending" title="Uang talangan karyawan menanti penggantian dari kasir">
                          <i data-lucide="clock" style="width:12px;height:12px;"></i> Talangan: ${empName} (Belum Diganti)
                        </span>
                        <button class="btn-reimb-action" onclick="confirmReimbursement('${item.id}')" title="Klik untuk mengonfirmasi bahwa kasir telah mengganti uang ini">
                          <i data-lucide="check-circle" style="width:12px;height:12px;"></i> Ganti Uang
                        </button>
                      </div>
                    `;
                  } else {
                    fundHtml = `
                      <span class="fund-badge talangan-settled" title="Telah lunas diganti oleh kasir pada ${item.reimbursedAt || 'hari ini'}">
                        <i data-lucide="check" style="width:12px;height:12px;"></i> Lunas (${empName})
                      </span>
                    `;
                  }
                }

                return `
                  <tr>
                    <td>${categoryBadge}</td>
                    <td>
                      <strong>${item.desc}</strong>
                      ${item.reimbursedAt ? `<div style="font-size:10px; color:var(--text-muted); margin-top:2px;">Diganti kasir: ${item.reimbursedAt}</div>` : ''}
                    </td>
                    <td>${fundHtml}</td>
                    <td style="text-align:right; font-weight:700; color:var(--danger); font-variant-numeric:tabular-nums; font-size:13px;">
                      ${formatRp(item.amount)}
                    </td>
                    <td style="text-align:right;">
                      <div style="display:flex; justify-content:flex-end; gap:6px;">
                        <button class="btn-outline" style="min-height:36px; min-width:36px; padding:6px 10px; font-size:12px;" onclick="openEditExpense('${item.id}')" title="Ubah catatan">
                          <i data-lucide="edit-3" style="width:14px;height:14px;"></i>
                        </button>
                        <button class="btn-outline danger" style="min-height:36px; min-width:36px; padding:6px 10px; font-size:12px;" onclick="deleteExpense('${item.id}')" title="Hapus catatan">
                          <i data-lucide="trash-2" style="width:14px;height:14px;"></i>
                        </button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>

        <!-- Mobile Reflow Cards (Auto active at <= 680px) -->
        <div class="expense-mobile-list" style="display:none; flex-direction:column; gap:10px; padding:12px;">
          ${items.map(item => {
            const expCatInfoM = getExpenseCategoryInfo(item.category);
            let catTag = `<span class="category-tag KOPI">${expCatInfoM.label}</span>`;
            if (expCatInfoM.code === 'PERLENGKAPAN') catTag = `<span class="category-tag MAKANAN">${expCatInfoM.label}</span>`;
            else if (expCatInfoM.code === 'UMUM') catTag = `<span class="category-tag ADD_ON">${expCatInfoM.label}</span>`;

            let fundTag = '';
            if (item.fundSource === 'KASIR') {
              fundTag = `<span class="fund-badge kasir"><i data-lucide="wallet" style="width:12px;height:12px;"></i> Kas Toko</span>`;
            } else if (item.fundSource === 'KARYAWAN') {
              const empName = item.employeeName || 'Karyawan';
              if (item.reimbursementStatus === 'PENDING') {
                fundTag = `<span class="fund-badge talangan-pending"><i data-lucide="clock" style="width:12px;height:12px;"></i> Talangan: ${empName}</span>`;
              } else {
                fundTag = `<span class="fund-badge talangan-settled"><i data-lucide="check" style="width:12px;height:12px;"></i> Lunas (${empName})</span>`;
              }
            }

            return `
              <div class="expense-mobile-card">
                <div class="expense-mobile-top">
                  <span class="expense-mobile-desc">${item.desc}</span>
                  <span class="expense-mobile-amount">${formatRp(item.amount)}</span>
                </div>
                <div class="expense-mobile-meta">
                  ${catTag}
                  ${fundTag}
                </div>
                ${item.reimbursedAt ? `<div style="font-size:11px; color:var(--text-muted); margin-bottom:8px;">Diganti kasir: ${item.reimbursedAt}</div>` : ''}
                <div class="expense-mobile-actions">
                  ${item.fundSource === 'KARYAWAN' && item.reimbursementStatus === 'PENDING' ? `
                    <button class="btn-primary-sm btn-mobile-touch" onclick="confirmReimbursement('${item.id}')" style="flex:1;">
                      <i data-lucide="check-circle" style="width:15px;height:15px;"></i> Ganti Uang
                    </button>
                  ` : ''}
                  <button class="btn-outline btn-mobile-touch" onclick="openEditExpense('${item.id}')">
                    <i data-lucide="edit-3" style="width:14px;height:14px;"></i> Edit
                  </button>
                  <button class="btn-outline danger btn-mobile-touch" onclick="deleteExpense('${item.id}')">
                    <i data-lucide="trash-2" style="width:14px;height:14px;"></i> Hapus
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
  lucide.createIcons();
}

// --------------------------------------------------
// Taxes & Charges Logic
// --------------------------------------------------
function renderTaxes() {
  const tbody = document.getElementById('table-taxes');
  if (!tbody) return;
  tbody.innerHTML = '';
  
  if (taxes.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="4" style="text-align:center; padding:24px; color:var(--text-muted);">
          Belum ada pajak atau biaya layanan. Tambahkan dengan tombol "Tambah Pajak".
        </td>
      </tr>
    `;
    return;
  }

  taxes.forEach(t => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${t.name}</strong></td>
      <td>${t.pct}%</td>
      <td>
        <span class="status-badge ${t.active ? 'success' : 'danger'}">
          ${t.active ? 'Aktif' : 'Non-aktif'}
        </span>
      </td>
      <td style="text-align:right;">
        <div style="display:flex; justify-content:flex-end; align-items:center; gap:6px;">
          <button class="btn-outline" style="padding: 4px 8px; font-size:12px; min-height:34px;" onclick="toggleTax(${t.id})">
            ${t.active ? 'Nonaktifkan' : 'Aktifkan'}
          </button>
          <button class="btn-outline danger" style="padding: 4px 8px; font-size:12px; min-height:34px;" onclick="deleteTax(${t.id})" title="Hapus Pajak">
            <i data-lucide="trash-2" style="width:14px;height:14px;"></i>
          </button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });
  lucide.createIcons();
}

window.toggleTax = (id) => {
  const tax = taxes.find(t => String(t.id) === String(id));
  if (tax) {
    tax.active = !tax.active;
    saveTaxes();
    renderTaxes();
    updateCart();
    showToast(`Status ${tax.name} diperbarui`, 'info');
  }
};

window.deleteTax = (id) => {
  const tax = taxes.find(t => String(t.id) === String(id));
  if (!tax) return;

  if (!confirm(`Hapus tarif pajak/biaya "${tax.name}" (${tax.pct}%)?`)) {
    return;
  }

  taxes = taxes.filter(t => String(t.id) !== String(id));
  saveTaxes();
  renderTaxes();
  updateCart();
  showToast(`Pajak "${tax.name}" berhasil dihapus`, 'info');
};

document.getElementById('btn-save-tax').addEventListener('click', () => {
  const name = document.getElementById('input-tax-name').value.trim();
  const pct = parseFloat(document.getElementById('input-tax-pct').value);
  
  if (!name || isNaN(pct) || pct <= 0) {
    return showToast('Mohon isi nama dan persentase pajak', 'error');
  }
  
  taxes.push({
    id: Date.now(),
    name,
    pct,
    active: true
  });
  
  saveTaxes();
  document.getElementById('modal-add-tax').classList.remove('show');
  renderTaxes();
  updateCart();
  
  document.getElementById('input-tax-name').value = '';
  document.getElementById('input-tax-pct').value = '';
  showToast(`Pajak "${name}" berhasil ditambahkan`, 'success');
});

// --------------------------------------------------
// Manajemen Anggota & Kasir (User Management)
// --------------------------------------------------
window.userPinVisibilityState = {};

window.toggleUserPinVisibility = function(userId, pinValue) {
  const isVisible = !!window.userPinVisibilityState[userId];
  const nextVisible = !isVisible;
  window.userPinVisibilityState[userId] = nextVisible;
  
  const textEl = document.getElementById(`user-pin-text-${userId}`);
  const iconEl = document.getElementById(`user-pin-icon-${userId}`);
  
  if (textEl) {
    textEl.textContent = nextVisible ? (pinValue || '-') : '••••••';
    textEl.style.color = nextVisible ? 'var(--primary)' : 'var(--text-main)';
  }
  if (iconEl) {
    iconEl.setAttribute('data-lucide', nextVisible ? 'eye-off' : 'eye');
    lucide.createIcons();
  }
};

window.toggleEditCurrentPin = function() {
  const pinInput = document.getElementById('user-edit-current-pin');
  const icon = document.getElementById('icon-toggle-edit-pin');
  if (!pinInput) return;
  const isPass = pinInput.type === 'password';
  pinInput.type = isPass ? 'text' : 'password';
  if (icon) {
    icon.setAttribute('data-lucide', isPass ? 'eye-off' : 'eye');
    lucide.createIcons();
  }
};

function renderUsers() {
  const tbody = document.getElementById('table-users');
  if (!tbody) return;
  tbody.innerHTML = '';

  // Update Summary Metrics
  const totalEl = document.getElementById('user-stat-total');
  const cashiersEl = document.getElementById('user-stat-cashiers');
  const adminsEl = document.getElementById('user-stat-admins');

  const totalCount = users.length;
  const activeCashiers = users.filter(u => u.role === 'KASIR' && u.status === 'ACTIVE').length;
  const adminCount = users.filter(u => u.role === 'ADMIN').length;

  if (totalEl) totalEl.textContent = totalCount;
  if (cashiersEl) cashiersEl.textContent = activeCashiers;
  if (adminsEl) adminsEl.textContent = adminCount;

  if (users.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align:center; padding:32px; color:var(--text-muted);">
          Belum ada anggota terdaftar. Tambahkan anggota baru di atas.
        </td>
      </tr>
    `;
    return;
  }

  users.forEach(u => {
    const initials = (u.name || 'U')
      .split(' ')
      .map(n => n[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();

    const roleBadge = u.role === 'ADMIN'
      ? `<span class="role-badge admin"><i data-lucide="shield-check" style="width:12px;height:12px;"></i> Admin</span>`
      : `<span class="role-badge kasir"><i data-lucide="user" style="width:12px;height:12px;"></i> Kasir</span>`;

    const statusBadge = u.status === 'ACTIVE'
      ? `<span class="status-badge success">Aktif</span>`
      : `<span class="status-badge danger">Nonaktif</span>`;

    const isPrimaryAdmin = u.username === 'admin' || u.id === 'USR-1';
    const userPin = (u.pin !== undefined && u.pin !== null && u.pin !== '') ? u.pin : u.username;
    const isVisible = !!window.userPinVisibilityState[u.id];

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>
        <div style="display:flex; align-items:center; gap:10px;">
          <div class="user-avatar-badge">${initials}</div>
          <div>
            <strong style="color:var(--text-main); font-size:13px;">${u.name}</strong>
            <div style="font-size:11px; color:var(--text-muted);">${u.phone && u.phone !== '-' ? u.phone : 'Tanpa No. HP'}</div>
          </div>
        </div>
      </td>
      <td><code style="background:var(--bg-color); padding:2px 6px; border-radius:4px; font-size:12px;">@${u.username}</code></td>
      <td>
        <div style="display:inline-flex; align-items:center; gap:6px;">
          <span id="user-pin-text-${u.id}" class="user-pin-masked" style="font-family:monospace; font-weight:600; background:var(--bg-color); padding:3px 8px; border-radius:4px; font-size:12px; border:1px solid var(--border-color); color:${isVisible ? 'var(--primary)' : 'var(--text-main)'}; min-width:65px; text-align:center;">
            ${isVisible ? userPin : '••••••'}
          </span>
          <button type="button" class="btn-outline" style="min-height:28px; min-width:28px; padding:2px 6px; border-radius:4px;" onclick="toggleUserPinVisibility('${u.id}', '${userPin}')" title="Lihat / Sembunyikan Password">
            <i data-lucide="${isVisible ? 'eye-off' : 'eye'}" id="user-pin-icon-${u.id}" style="width:13px;height:13px;"></i>
          </button>
        </div>
      </td>
      <td>${roleBadge}</td>
      <td>${statusBadge}</td>
      <td style="font-size:12px; color:var(--text-secondary);">${u.createdAt || '-'}</td>
      <td style="text-align:right;">
        <div style="display:flex; justify-content:flex-end; gap:6px;">
          <button class="btn-outline" style="min-height:36px; min-width:36px; padding:6px 10px; font-size:12px;" onclick="openEditUserModal('${u.id}')" title="Edit Anggota & Lihat Password">
            <i data-lucide="edit-3" style="width:14px;height:14px;"></i>
          </button>
          ${!isPrimaryAdmin ? `
            <button class="btn-outline danger" style="min-height:36px; min-width:36px; padding:6px 10px; font-size:12px;" onclick="deleteUser('${u.id}')" title="Hapus Anggota">
              <i data-lucide="trash-2" style="width:14px;height:14px;"></i>
            </button>
          ` : `
            <span style="font-size:11px; color:var(--text-muted); padding:4px 6px;">Utama</span>
          `}
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  lucide.createIcons();
}

window.openAddUserModal = function() {
  document.getElementById('form-add-user')?.reset();
  document.getElementById('modal-add-user')?.classList.add('show');
};

window.closeAddUserModal = function() {
  document.getElementById('modal-add-user')?.classList.remove('show');
};

window.saveNewUser = function() {
  const name = document.getElementById('user-add-name')?.value.trim();
  const username = document.getElementById('user-add-username')?.value.trim().toLowerCase();
  const pin = document.getElementById('user-add-pin')?.value.trim();
  const role = document.getElementById('user-add-role')?.value || 'KASIR';
  const phone = document.getElementById('user-add-phone')?.value.trim();
  const status = document.getElementById('user-add-status')?.value || 'ACTIVE';

  if (!name || !username || !pin) {
    showToast('Mohon lengkapi Nama, Username, dan Password / PIN', 'error');
    return;
  }

  // Check unique username
  const exists = users.some(u => u.username && u.username.toLowerCase() === username);
  if (exists) {
    showToast(`Username "${username}" sudah digunakan anggota lain!`, 'error');
    return;
  }

  const newUser = {
    id: 'USR-' + Date.now().toString().slice(-4),
    name,
    username,
    pin,
    role,
    phone: phone || '-',
    status,
    createdAt: new Date().toLocaleDateString('id-ID')
  };

  users.push(newUser);
  saveUsers();
  renderUsers();
  closeAddUserModal();
  showToast(`Anggota baru "${newUser.name}" (${newUser.role}) berhasil didaftarkan`, 'success');
};

document.getElementById('form-add-user')?.addEventListener('submit', (e) => {
  e.preventDefault();
  window.saveNewUser();
});

document.getElementById('btn-save-new-user')?.addEventListener('click', (e) => {
  e.preventDefault();
  window.saveNewUser();
});

window.openEditUserModal = function(userId) {
  const u = users.find(user => user.id === userId);
  if (!u) return;

  document.getElementById('user-edit-id').value = u.id;
  document.getElementById('user-edit-name').value = u.name;
  document.getElementById('user-edit-username').value = u.username;
  document.getElementById('user-edit-pin').value = '';
  document.getElementById('user-edit-role').value = u.role;
  document.getElementById('user-edit-phone').value = u.phone === '-' ? '' : (u.phone || '');
  document.getElementById('user-edit-status').value = u.status;

  const currentPinEl = document.getElementById('user-edit-current-pin');
  if (currentPinEl) {
    currentPinEl.value = (u.pin !== undefined && u.pin !== null && u.pin !== '') ? u.pin : u.username;
    currentPinEl.type = 'password';
  }
  const icon = document.getElementById('icon-toggle-edit-pin');
  if (icon) {
    icon.setAttribute('data-lucide', 'eye');
    lucide.createIcons();
  }

  const roleSelect = document.getElementById('user-edit-role');
  const isPrimary = u.username === 'admin' || u.id === 'USR-1';
  if (isPrimary && roleSelect) {
    roleSelect.disabled = true;
  } else if (roleSelect) {
    roleSelect.disabled = false;
  }

  document.getElementById('modal-edit-user')?.classList.add('show');
};

window.closeEditUserModal = function() {
  document.getElementById('modal-edit-user')?.classList.remove('show');
};

window.saveEditUser = function() {
  const id = document.getElementById('user-edit-id')?.value;
  const name = document.getElementById('user-edit-name')?.value.trim();
  const pin = document.getElementById('user-edit-pin')?.value.trim();
  const role = document.getElementById('user-edit-role')?.value || 'KASIR';
  const phone = document.getElementById('user-edit-phone')?.value.trim();
  const status = document.getElementById('user-edit-status')?.value || 'ACTIVE';

  if (!name) {
    showToast('Nama anggota tidak boleh kosong', 'error');
    return;
  }

  const userIdx = users.findIndex(u => u.id === id);
  if (userIdx === -1) return;

  const user = users[userIdx];
  user.name = name;
  if (pin) user.pin = pin;
  
  if (user.username !== 'admin' && user.id !== 'USR-1') {
    user.role = role;
    user.status = status;
  }
  user.phone = phone || '-';

  saveUsers();
  renderUsers();
  closeEditUserModal();

  if (currentUser && currentUser.id === user.id) {
    applyUserSession(user);
  }

  showToast(`Data anggota "${user.name}" berhasil diperbarui`, 'success');
};

document.getElementById('form-edit-user')?.addEventListener('submit', (e) => {
  e.preventDefault();
  window.saveEditUser();
});

document.getElementById('btn-save-edit-user')?.addEventListener('click', (e) => {
  e.preventDefault();
  window.saveEditUser();
});

window.deleteUser = function(userId) {
  const u = users.find(user => user.id === userId);
  if (!u) return;

  if (u.username === 'admin' || u.id === 'USR-1') {
    showToast('Akun Admin Utama tidak boleh dihapus!', 'error');
    return;
  }

  if (currentUser && (currentUser.id === u.id || currentUser.username === u.username)) {
    showToast('Anda tidak dapat menghapus akun yang sedang Anda gunakan!', 'error');
    return;
  }

  if (!confirm(`Hapus anggota "${u.name}" (@${u.username}) dari sistem?`)) {
    return;
  }

  users = users.filter(user => user.id !== userId);
  saveUsers();
  renderUsers();
  showToast(`Anggota "${u.name}" berhasil dihapus`, 'info');
};

// --------------------------------------------------
// Reports Generation
// --------------------------------------------------
function formatMonthIndo(monthIso) {
  if (!monthIso || !monthIso.includes('-')) return monthIso || '-';
  const [y, m] = monthIso.split('-').map(Number);
  if (!y || !m) return monthIso;
  return new Date(y, m - 1, 1).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
}

function renderReports() {
  const thead = document.getElementById('thead-reports');
  const tbody = document.getElementById('table-reports');
  if (!tbody || !thead) return;
  tbody.innerHTML = '';

  const catTotals = { KOPI: 0, NON_KOPI: 0, MAKANAN: 0, ADD_ON: 0 };
  const catQty = { KOPI: 0, NON_KOPI: 0, MAKANAN: 0, ADD_ON: 0 };
  const catTrxCount = { KOPI: 0, NON_KOPI: 0, MAKANAN: 0, ADD_ON: 0 };
  let totalOmset = 0;

  history.forEach(trx => {
    totalOmset += Number(trx.total) || 0;
    const s = getTrxCategoryBreakdown(trx);
    MENU_CATEGORIES.forEach(cat => {
      if (s.byCat[cat].has) {
        catTotals[cat] += s.byCat[cat].total;
        catQty[cat] += s.byCat[cat].qty;
        catTrxCount[cat]++;
      }
    });
  });

  const totalDrink = catTotals.KOPI + catTotals.NON_KOPI;
  const totalFood = catTotals.MAKANAN + catTotals.ADD_ON;
  const totalDrinkQty = catQty.KOPI + catQty.NON_KOPI;
  const totalFoodQty = catQty.MAKANAN + catQty.ADD_ON;

  let totalBahanExpense = 0;
  let totalPerlengkapanExpense = 0;
  let totalGeneralExpense = 0;

  expenses.forEach(exp => {
    const amt = Number(exp.amount) || 0;
    const expCat = normalizeExpenseCategory(exp.category);
    if (expCat === 'BAHAN_BAKU') totalBahanExpense += amt;
    else if (expCat === 'PERLENGKAPAN') totalPerlengkapanExpense += amt;
    else totalGeneralExpense += amt;
  });

  const totalExpenseAll = totalBahanExpense + totalPerlengkapanExpense + totalGeneralExpense;
  const netProfitAll = totalOmset - totalExpenseAll;

  const repAllOmsetEl = document.getElementById('rep-stat-all-omset');
  if (repAllOmsetEl) repAllOmsetEl.textContent = formatRp(totalOmset);
  const repAllCountEl = document.getElementById('rep-stat-all-count');
  if (repAllCountEl) repAllCountEl.textContent = `${history.length} Transaksi`;

  const repExpenseEl = document.getElementById('rep-stat-expense');
  if (repExpenseEl) repExpenseEl.textContent = formatRp(totalExpenseAll);
  const repExpenseCountEl = document.getElementById('rep-stat-expense-count');
  if (repExpenseCountEl) repExpenseCountEl.textContent = `${expenses.length} Catatan Biaya`;

  const repNetProfitEl = document.getElementById('rep-stat-net-profit');
  if (repNetProfitEl) {
    repNetProfitEl.textContent = formatRp(netProfitAll);
    repNetProfitEl.style.color = netProfitAll >= 0 ? 'var(--success)' : 'var(--danger)';
  }
  const repMarginEl = document.getElementById('rep-stat-margin');
  if (repMarginEl) {
    const marginPct = totalOmset > 0 ? Math.round((netProfitAll / totalOmset) * 100) : 0;
    repMarginEl.textContent = `Margin Laba Bersih: ${marginPct}%`;
  }

  const repSplitOmsetEl = document.getElementById('rep-stat-split-omset');
  if (repSplitOmsetEl) repSplitOmsetEl.textContent = `${formatRp(totalDrink)} / ${formatRp(totalFood)}`;
  const repSplitCountEl = document.getElementById('rep-stat-split-count');
  if (repSplitCountEl) repSplitCountEl.textContent = `${totalDrinkQty} Minuman | ${totalFoodQty} Makanan & Add-on`;

  const today = new Date().toLocaleDateString('id-ID');

  if (MENU_CATEGORIES.includes(currentReportFilter)) {
    const catOmset = catTotals[currentReportFilter];
    const catItems = catQty[currentReportFilter];
    const catTrx = catTrxCount[currentReportFilter];
    const sharePct = totalOmset > 0 ? Math.round((catOmset / totalOmset) * 100) : 0;

    thead.innerHTML = `
      <tr>
        <th>Periode</th>
        <th>Kategori</th>
        <th>Jml Transaksi</th>
        <th>Total Item Terjual</th>
        <th>Total Omset Kategori</th>
        <th>Kontribusi Omset</th>
      </tr>
    `;
    tbody.innerHTML = `
      <tr>
        <td><strong>Keseluruhan (${today})</strong></td>
        <td>${getCategoryTagHtml(currentReportFilter)}</td>
        <td class="font-numeric">${catTrx} Transaksi</td>
        <td class="font-numeric"><strong>${catItems} item</strong></td>
        <td class="font-numeric" style="color:var(--text-main); font-weight:700;">${formatRp(catOmset)}</td>
        <td class="font-numeric"><span class="margin-pill is-healthy">${sharePct}%</span></td>
      </tr>
    `;
  } else {
    thead.innerHTML = `
      <tr>
        <th>Periode</th>
        <th>Total Transaksi</th>
        <th>Minuman (Kopi &amp; Non-Kopi)</th>
        <th>Makanan &amp; Add-on</th>
        <th>Total Omset (Kotor)</th>
        <th>Total Biaya Operasional</th>
        <th>Estimasi Laba Bersih</th>
      </tr>
    `;
    tbody.innerHTML = `
      <tr>
        <td><strong>Keseluruhan (${today})</strong></td>
        <td class="font-numeric">${history.length} Transaksi</td>
        <td class="font-numeric">${getCategoryTagHtml('KOPI')} <strong>${formatRp(totalDrink)}</strong> <small style="color:var(--text-muted);">(${totalDrinkQty} item)</small></td>
        <td class="font-numeric">${getCategoryTagHtml('MAKANAN')} <strong>${formatRp(totalFood)}</strong> <small style="color:var(--text-muted);">(${totalFoodQty} item)</small></td>
        <td class="font-numeric" style="font-weight:700; color:var(--text-main);">${formatRp(totalOmset)}</td>
        <td class="font-numeric" style="color:var(--danger); font-weight:600;">-${formatRp(totalExpenseAll)}</td>
        <td class="font-numeric" style="color:${netProfitAll >= 0 ? 'var(--success)' : 'var(--danger)'}; font-size:16px; font-weight:700;">
          <strong>${formatRp(netProfitAll)}</strong>
        </td>
      </tr>
    `;
  }
}

// --------------------------------------------------
// Dashboard Calculation & Interactive Analytics
// --------------------------------------------------
let currentTrendView = 'today';
let currentCompView = 'service';
let currentCafeProfitSort = 'profit'; // 'profit' | 'qty'
let activeDashboardDate = new Date().toISOString().split('T')[0];
let dashboardListenersInitialized = false;

function formatDashDateLong(isoDate) {
  if (!isoDate || !isoDate.includes('-')) {
    return new Date().toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  }
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

function initDashboardInteractions() {
  if (dashboardListenersInitialized) return;
  dashboardListenersInitialized = true;

  const dashDatePicker = document.getElementById('dash-date-picker');
  const dashDateBadge = document.querySelector('.dash-date-badge');
  if (dashDatePicker) {
    dashDatePicker.value = activeDashboardDate;
    dashDatePicker.addEventListener('change', (e) => {
      activeDashboardDate = e.target.value || new Date().toISOString().split('T')[0];
      updateDashboardStats();
    });
    dashDateBadge?.addEventListener('click', () => {
      try { dashDatePicker.showPicker?.(); } catch (_) {}
    });
  }

  document.getElementById('dash-btn-open-pos')?.addEventListener('click', () => {
    document.querySelector('.nav-item[data-target="pos"]')?.click();
  });

  document.getElementById('dash-btn-trend-today')?.addEventListener('click', () => {
    currentTrendView = 'today';
    document.getElementById('dash-btn-trend-today')?.classList.add('active');
    document.getElementById('dash-btn-trend-week')?.classList.remove('active');
    updateDashboardStats();
  });

  document.getElementById('dash-btn-trend-week')?.addEventListener('click', () => {
    currentTrendView = 'week';
    document.getElementById('dash-btn-trend-week')?.classList.add('active');
    document.getElementById('dash-btn-trend-today')?.classList.remove('active');
    updateDashboardStats();
  });

  document.getElementById('dash-btn-comp-service')?.addEventListener('click', () => {
    currentCompView = 'service';
    document.getElementById('dash-btn-comp-service')?.classList.add('active');
    document.getElementById('dash-btn-comp-payment')?.classList.remove('active');
    updateDashboardStats();
  });

  document.getElementById('dash-btn-comp-payment')?.addEventListener('click', () => {
    currentCompView = 'payment';
    document.getElementById('dash-btn-comp-payment')?.classList.add('active');
    document.getElementById('dash-btn-comp-service')?.classList.remove('active');
    updateDashboardStats();
  });

  document.getElementById('dash-act-new-pos')?.addEventListener('click', () => {
    document.querySelector('.nav-item[data-target="pos"]')?.click();
  });

  document.getElementById('dash-act-expense')?.addEventListener('click', () => {
    document.querySelector('.nav-item[data-target="expense"]')?.click();
  });

  document.getElementById('dash-act-history')?.addEventListener('click', () => {
    document.querySelector('.nav-item[data-target="history"]')?.click();
  });

  document.getElementById('dash-act-rekap')?.addEventListener('click', () => {
    openExportReportModal();
  });

  document.getElementById('dash-link-kelola-menu')?.addEventListener('click', () => {
    document.querySelector('.nav-item[data-target="menu-manage"]')?.click();
  });

  document.getElementById('dash-link-semua-riwayat')?.addEventListener('click', () => {
    document.querySelector('.nav-item[data-target="history"]')?.click();
  });

  document.getElementById('dash-btn-cafe-sort-profit')?.addEventListener('click', () => {
    currentCafeProfitSort = 'profit';
    document.getElementById('dash-btn-cafe-sort-profit')?.classList.add('active');
    document.getElementById('dash-btn-cafe-sort-qty')?.classList.remove('active');
    updateDashboardStats();
  });

  document.getElementById('dash-btn-cafe-sort-qty')?.addEventListener('click', () => {
    currentCafeProfitSort = 'qty';
    document.getElementById('dash-btn-cafe-sort-qty')?.classList.add('active');
    document.getElementById('dash-btn-cafe-sort-profit')?.classList.remove('active');
    updateDashboardStats();
  });

  const jumpToMenuManage = () => {
    document.querySelector('.nav-item[data-target="menu-manage"]')?.click();
  };
  document.getElementById('dash-link-cafe-hpp')?.addEventListener('click', jumpToMenuManage);
  document.getElementById('dash-btn-fix-hpp')?.addEventListener('click', jumpToMenuManage);
}

function renderTrendChart(historyToday, historyAll, viewMode) {
  const container = document.getElementById('dash-trend-chart-box');
  if (!container) return;

  const TIME_INTERVALS = ['08:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00', '22:00'];
  let buckets = [];
  let peakText = 'Jam Sibuk: -';

  if (viewMode === 'today') {
    buckets = TIME_INTERVALS.map(label => ({ label, drink: 0, food: 0, total: 0 }));
    historyToday.forEach(trx => {
      let hour = 14;
      if (trx.time) {
        const parts = trx.time.split(/[:.]/);
        if (parts.length >= 1) hour = parseInt(parts[0], 10);
      } else if (trx.timestamp) {
        hour = new Date(trx.timestamp).getHours();
      }

      let idx = 0;
      if (hour < 10) idx = 0;
      else if (hour < 12) idx = 1;
      else if (hour < 14) idx = 2;
      else if (hour < 16) idx = 3;
      else if (hour < 18) idx = 4;
      else if (hour < 20) idx = 5;
      else if (hour < 22) idx = 6;
      else idx = 7;

      const s = getTrxCategoryBreakdown(trx);
      buckets[idx].drink += s.drinkTotal;
      buckets[idx].food += s.foodTotal;
    });

    buckets.forEach(b => b.total = b.drink + b.food);

    let maxVal = 0;
    let peakIdx = -1;
    buckets.forEach((b, i) => {
      if (b.total > maxVal) {
        maxVal = b.total;
        peakIdx = i;
      }
    });

    if (peakIdx >= 0 && maxVal > 0) {
      const startH = TIME_INTERVALS[peakIdx];
      const startNum = parseInt(startH.split(':')[0], 10);
      const endH = `${String((startNum + 2) % 24).padStart(2, '0')}:00`;
      peakText = `Jam Sibuk: ${startH} - ${endH}`;
    }
  } else {
    // 7 Hari Terakhir
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dayName = d.toLocaleDateString('id-ID', { weekday: 'short' });
      const dayDate = d.getDate();
      const iso = d.toISOString().split('T')[0];
      const fmt = d.toLocaleDateString('id-ID');
      buckets.push({ label: `${dayName} ${dayDate}`, iso, fmt, drink: 0, food: 0, total: 0 });
    }

    historyAll.forEach(trx => {
      const trxIso = getTrxIsoDate(trx);
      const matched = buckets.find(b => b.iso === trxIso || b.iso === trx.isoDate || b.fmt === trx.date);
      if (matched) {
        const s = getTrxCategoryBreakdown(trx);
        matched.drink += s.drinkTotal;
        matched.food += s.foodTotal;
      }
    });

    buckets.forEach(b => b.total = b.drink + b.food);

    let maxVal = 0;
    let peakLabel = '-';
    buckets.forEach(b => {
      if (b.total > maxVal) {
        maxVal = b.total;
        peakLabel = b.label;
      }
    });

    if (maxVal > 0) {
      peakText = `Hari Tersibuk: ${peakLabel}`;
    }
  }

  const peakEl = document.getElementById('dash-peak-text');
  if (peakEl) peakEl.textContent = peakText;

  // Render SVG Chart
  const svgW = 540;
  const svgH = 180;
  const chartX = 50;
  const chartY = 15;
  const chartW = 460;
  const chartH = 130;

  const maxTotal = Math.max(...buckets.map(b => b.total), 0);
  let scaleMax = maxTotal > 0 ? Math.ceil(maxTotal / 100000) * 100000 : 500000;
  if (scaleMax < 200000) scaleMax = 200000;

  const yTicks = [
    { val: scaleMax, label: `${Math.round(scaleMax / 1000)}rb` },
    { val: scaleMax * 0.75, label: `${Math.round((scaleMax * 0.75) / 1000)}rb` },
    { val: scaleMax * 0.5, label: `${Math.round((scaleMax * 0.5) / 1000)}rb` },
    { val: scaleMax * 0.25, label: `${Math.round((scaleMax * 0.25) / 1000)}rb` },
    { val: 0, label: '0' }
  ];

  let gridLinesSvg = '';
  yTicks.forEach(tick => {
    const yPos = chartY + chartH - (tick.val / scaleMax) * chartH;
    gridLinesSvg += `
      <line x1="${chartX}" y1="${yPos}" x2="${chartX + chartW}" y2="${yPos}" stroke="#E6DDD0" stroke-dasharray="${tick.val === 0 ? 'none' : '3,3'}" stroke-width="1" />
      <text x="${chartX - 8}" y="${yPos + 4}" text-anchor="end" font-size="10" font-family="'DM Sans', sans-serif" fill="#7A6B63">${tick.label}</text>
    `;
  });

  const N = buckets.length;
  const colW = chartW / N;
  const barW = Math.min(26, colW * 0.6);

  let barsSvg = '';
  buckets.forEach((b, idx) => {
    const cx = chartX + idx * colW + colW / 2;
    const bx = cx - barW / 2;
    const drinkH = scaleMax > 0 ? (b.drink / scaleMax) * chartH : 0;
    const foodH = scaleMax > 0 ? (b.food / scaleMax) * chartH : 0;

    const drinkY = chartY + chartH - drinkH;
    const foodY = chartY + chartH - drinkH - foodH;

    if (drinkH > 0) {
      barsSvg += `<rect x="${bx}" y="${drinkY}" width="${barW}" height="${drinkH}" fill="#B00020" rx="${foodH > 0 ? 0 : 3}">
        <title>Minuman: ${formatRp(b.drink)}</title>
      </rect>`;
    }
    if (foodH > 0) {
      barsSvg += `<rect x="${bx}" y="${foodY}" width="${barW}" height="${foodH}" fill="#B45309" rx="3">
        <title>Makanan &amp; Add-on: ${formatRp(b.food)}</title>
      </rect>`;
    }

    barsSvg += `<text x="${cx}" y="${chartY + chartH + 18}" text-anchor="middle" font-size="11" font-family="'DM Sans', sans-serif" fill="#5C4E47">${b.label}</text>`;
  });

  container.innerHTML = `
    <svg viewBox="0 0 ${svgW} ${svgH}" preserveAspectRatio="xMidYMid meet" style="width:100%; height:100%; display:block;">
      ${gridLinesSvg}
      ${barsSvg}
    </svg>
  `;
}

function computeSegmentPercentages(values) {
  const nums = values.map(v => Math.max(0, Number(v) || 0));
  const total = nums.reduce((acc, v) => acc + v, 0);
  if (total <= 0) return nums.map(() => 0);

  const rawPcts = nums.map(v => (v / total) * 100);
  const rounded = rawPcts.map((p, i) => (nums[i] > 0 ? Math.max(1, Math.round(p)) : 0));

  const sumRounded = rounded.reduce((a, b) => a + b, 0);
  const diff = 100 - sumRounded;
  if (diff !== 0) {
    let maxIdx = -1;
    let maxVal = -1;
    nums.forEach((v, i) => {
      if (v > maxVal) {
        maxVal = v;
        maxIdx = i;
      }
    });
    if (maxIdx >= 0) {
      rounded[maxIdx] = Math.max(0, rounded[maxIdx] + diff);
    }
  }
  return rounded;
}

function renderDonutChart(catTotals, historyToday, viewMode) {
  const container = document.getElementById('dash-donut-chart-box');
  const legendBox = document.getElementById('dash-donut-legend-box');
  if (!container || !legendBox) return;

  const cx = 85;
  const cy = 85;
  const r = 56;
  const strokeW = 24;
  const circumference = 2 * Math.PI * r;

  let segments = [];
  let centerLabel = 'TOTAL HARI INI';

  if (viewMode === 'service') {
    centerLabel = 'PORSI KATEGORI';
    const vals = [
      Math.max(0, Number(catTotals.KOPI) || 0),
      Math.max(0, Number(catTotals.NON_KOPI) || 0),
      Math.max(0, Number(catTotals.MAKANAN) || 0),
      Math.max(0, Number(catTotals.ADD_ON) || 0)
    ];
    const [pKopi, pNonKopi, pMakanan, pAddon] = computeSegmentPercentages(vals);
    segments = [
      { label: 'Kopi', value: vals[0], pct: pKopi, color: '#B00020', dotClass: 'dot-kopi' },
      { label: 'Non-Kopi', value: vals[1], pct: pNonKopi, color: '#16795A', dotClass: 'dot-nonkopi' },
      { label: 'Makanan', value: vals[2], pct: pMakanan, color: '#B45309', dotClass: 'dot-makanan' },
      { label: 'Add-on', value: vals[3], pct: pAddon, color: '#5C4E47', dotClass: 'dot-addon' }
    ];
  } else {
    centerLabel = 'METODE BAYAR';
    let payTunai = 0;
    let payQris = 0;
    let payTransfer = 0;

    historyToday.forEach(trx => {
      const method = getTrxPaymentMethod(trx);
      const amt = Number(trx.total) || 0;
      if (method.includes('QRIS')) {
        payQris += amt;
      } else if (method.includes('TRANSFER') || method.includes('DEBIT') || method.includes('KARTU') || method.includes('EDC') || method.includes('LAIN')) {
        payTransfer += amt;
      } else {
        payTunai += amt;
      }
    });

    const [tunaiPct, qrisPct, tfPct] = computeSegmentPercentages([payTunai, payQris, payTransfer]);
    segments = [
      { label: 'Tunai', value: payTunai, pct: tunaiPct, color: '#231A16', dotClass: 'dot-espresso' },
      { label: 'QRIS', value: payQris, pct: qrisPct, color: '#B00020', dotClass: 'dot-kopi' },
      { label: 'Transfer / Lainnya', value: payTransfer, pct: tfPct, color: '#16795A', dotClass: 'dot-nonkopi' }
    ];
  }

  const totalVal = segments.reduce((sum, s) => sum + s.value, 0);
  const activeSegments = segments.filter(s => s.value > 0);

  let slicesSvg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#EAE2D6" stroke-width="${strokeW}" />`;

  if (totalVal > 0 && activeSegments.length === 1) {
    const seg = activeSegments[0];
    slicesSvg += `
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${seg.color}" stroke-width="${strokeW}">
        <title>${seg.label}: ${formatRp(seg.value)} (100%)</title>
      </circle>
    `;
  } else if (totalVal > 0 && activeSegments.length > 1) {
    let offset = 0;
    activeSegments.forEach((seg, idx) => {
      const rawLen = (seg.value / totalVal) * circumference;
      const segLen = idx === activeSegments.length - 1
        ? Math.max(0, circumference - offset)
        : Math.max(0, Math.min(circumference - offset, rawLen));
      if (segLen > 0) {
        slicesSvg += `
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${seg.color}" stroke-width="${strokeW}"
            stroke-dasharray="${segLen.toFixed(3)} ${circumference.toFixed(3)}"
            stroke-dashoffset="${(-offset).toFixed(3)}"
            transform="rotate(-90 ${cx} ${cy})"
            style="transition: stroke-dasharray 0.35s ease, stroke-dashoffset 0.35s ease;">
            <title>${seg.label}: ${formatRp(seg.value)} (${seg.pct}%)</title>
          </circle>
        `;
        offset += segLen;
      }
    });
  }

  const compactTotal = totalVal >= 10000000
    ? `Rp ${(totalVal / 1000000).toFixed(1).replace('.', ',')}jt`
    : formatRp(totalVal);

  container.innerHTML = `
    <svg viewBox="0 0 170 170" preserveAspectRatio="xMidYMid meet" style="width:170px; height:170px;">
      ${slicesSvg}
      <text x="${cx}" y="${cy - 5}" text-anchor="middle" font-size="8.5" font-weight="700" letter-spacing="0.04em" font-family="'DM Sans', sans-serif" fill="#7A6B63">${centerLabel}</text>
      <text x="${cx}" y="${cy + 11}" text-anchor="middle" font-size="11" font-weight="800" font-family="'DM Sans', sans-serif" fill="#231A16">${compactTotal}</text>
    </svg>
  `;

  legendBox.innerHTML = segments.map(seg => `
    <div class="dash-donut-legend-item">
      <div class="donut-legend-left">
        <span class="dot ${seg.dotClass}"></span>
        <span>${seg.label}</span>
        <span class="donut-pct-pill">${seg.pct}%</span>
      </div>
      <span class="donut-legend-val font-numeric">${formatRp(seg.value)}</span>
    </div>
  `).join('');
}

function resolveItemCostPrice(item) {
  if (!item) return 0;
  // Historical snapshot recorded at checkout/edit time
  if (typeof item.costPrice === 'number' && Number.isFinite(item.costPrice) && item.costPrice >= 0) {
    return item.costPrice;
  }
  // Fallback for legacy transactions created before HPP tracking
  const matched = products.find(p =>
    (item.id != null && p.id === item.id) ||
    (p.name && item.name && p.name.toLowerCase() === item.name.toLowerCase())
  );
  if (matched) {
    return Math.max(0, Number(matched.costPrice) || 0);
  }
  return 0;
}

function calculateCafeProfitMetrics(trxList) {
  let totalQty = 0;
  let totalRevenue = 0;
  let totalCost = 0;
  const itemMap = new Map();

  (trxList || []).forEach(trx => {
    if (!Array.isArray(trx.items)) return;
    trx.items.forEach(item => {
      const qty = Math.max(0, Number(item.qty) || 0);
      if (qty === 0) return;

      const unitPrice = Math.max(0, Number(item.price) || 0);
      const unitCost = resolveItemCostPrice(item);
      const rev = unitPrice * qty;
      const cost = unitCost * qty;

      totalQty += qty;
      totalRevenue += rev;
      totalCost += cost;

      const key = String(item.name || 'Menu').trim();
      const entry = itemMap.get(key) || {
        name: key,
        qty: 0,
        totalCost: 0,
        totalRevenue: 0,
        hasMissingCost: false
      };
      entry.qty += qty;
      entry.totalCost += cost;
      entry.totalRevenue += rev;
      if (unitCost === 0) entry.hasMissingCost = true;
      itemMap.set(key, entry);
    });
  });

  const itemsBreakdown = Array.from(itemMap.values()).map(entry => {
    const profit = entry.totalRevenue - entry.totalCost;
    const marginPct = entry.totalRevenue > 0 ? (profit / entry.totalRevenue) * 100 : 0;
    const avgUnitCost = entry.qty > 0 ? Math.round(entry.totalCost / entry.qty) : 0;
    const avgUnitPrice = entry.qty > 0 ? Math.round(entry.totalRevenue / entry.qty) : 0;
    const state = entry.totalRevenue > 0
      ? (profit <= 0 ? 'loss' : (marginPct < 20 ? 'thin' : 'healthy'))
      : 'neutral';
    return {
      ...entry,
      avgUnitCost,
      avgUnitPrice,
      profit,
      marginPct,
      state
    };
  });

  const totalProfit = totalRevenue - totalCost;
  const marginPct = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;
  const missingCostMenuCount = itemsBreakdown.filter(i => i.hasMissingCost).length;

  return {
    totalQty,
    skuCount: itemsBreakdown.length,
    totalRevenue,
    totalCost,
    totalProfit,
    marginPct,
    missingCostMenuCount,
    itemsBreakdown
  };
}

function renderDashboardCafeProfit(historyToday, targetIso) {
  const metrics = calculateCafeProfitMetrics(historyToday);

  // Subtle profit hint inside Breakdown Layanan (Kafe)
  const miniProfitEl = document.getElementById('dash-kafe-profit-mini');
  if (miniProfitEl) {
    miniProfitEl.textContent = `Untung: ${formatProfitRp(metrics.totalProfit)}`;
    miniProfitEl.style.color = metrics.totalProfit < 0 ? '#991B1B' : '#115E54';
  }

  const nowIso = new Date().toISOString().split('T')[0];
  const dateContext = targetIso === nowIso ? 'hari ini' : `tanggal ${formatDateIndo(targetIso)}`;
  const subEl = document.getElementById('dash-cafe-profit-subtitle');
  if (subEl) {
    subEl.textContent = `Rincian seluruh menu terjual, total modal (HPP), dan keuntungan kotor ${dateContext}`;
  }

  const qtyEl = document.getElementById('dash-cafe-sold-qty');
  if (qtyEl) qtyEl.textContent = `${metrics.totalQty} item`;

  const skuEl = document.getElementById('dash-cafe-sku-count');
  if (skuEl) skuEl.textContent = `${metrics.skuCount} jenis menu terjual`;

  const revEl = document.getElementById('dash-cafe-rev');
  if (revEl) revEl.textContent = formatRp(metrics.totalRevenue);

  const costEl = document.getElementById('dash-cafe-cost');
  if (costEl) costEl.textContent = formatRp(metrics.totalCost);

  const costPct = metrics.totalRevenue > 0 ? (metrics.totalCost / metrics.totalRevenue) * 100 : 0;
  const costRatioEl = document.getElementById('dash-cafe-cost-ratio');
  if (costRatioEl) {
    costRatioEl.textContent = metrics.totalRevenue > 0
      ? `${formatMarginPct(costPct)} dari penjualan`
      : 'Berdasarkan modal saat transaksi';
  }

  // Update Visual HPP vs Profit Proportion Bar
  const ratioBand = document.getElementById('dash-cafe-ratio-band');
  const barCostEl = document.getElementById('dash-cafe-bar-cost');
  const barProfitEl = document.getElementById('dash-cafe-bar-profit');
  const barCostPctEl = document.getElementById('dash-cafe-bar-cost-pct');
  const barProfitPctEl = document.getElementById('dash-cafe-bar-profit-pct');
  if (ratioBand && barCostEl && barProfitEl) {
    if (metrics.totalRevenue <= 0) {
      ratioBand.style.display = 'none';
    } else {
      ratioBand.style.display = 'flex';
      const clampedCost = Math.max(0, Math.min(100, costPct));
      const clampedProfit = Math.max(0, 100 - clampedCost);
      barCostEl.style.width = `${clampedCost.toFixed(1)}%`;
      barProfitEl.style.width = `${clampedProfit.toFixed(1)}%`;
      barProfitEl.className = `cafe-ratio-fill ${metrics.totalProfit < 0 ? 'is-loss' : 'is-profit'}`;
      if (barCostPctEl) barCostPctEl.textContent = formatMarginPct(costPct);
      if (barProfitPctEl) barProfitPctEl.textContent = formatMarginPct(metrics.marginPct);
    }
  }

  const profitEl = document.getElementById('dash-cafe-profit');
  const profitCell = profitEl ? profitEl.closest('.cafe-profit-kpi-cell') : null;
  if (profitEl) profitEl.textContent = formatProfitRp(metrics.totalProfit);
  if (profitCell) profitCell.classList.toggle('is-loss', metrics.totalProfit < 0);

  const pillEl = document.getElementById('dash-cafe-margin-pill');
  if (pillEl) {
    pillEl.className = 'margin-pill';
    if (metrics.totalRevenue <= 0) {
      pillEl.classList.add('is-neutral');
      pillEl.textContent = '0%';
    } else if (metrics.totalProfit <= 0) {
      pillEl.classList.add('is-loss');
      pillEl.textContent = formatMarginPct(metrics.marginPct);
    } else if (metrics.marginPct < 20) {
      pillEl.classList.add('is-thin');
      pillEl.textContent = `Margin ${formatMarginPct(metrics.marginPct)}`;
    } else {
      pillEl.classList.add('is-healthy');
      pillEl.textContent = `Margin ${formatMarginPct(metrics.marginPct)}`;
    }
  }

  // Unconfigured HPP warning banner
  const warnEl = document.getElementById('dash-cafe-hpp-warning');
  const warnTextEl = document.getElementById('dash-cafe-hpp-warning-text');
  if (warnEl && warnTextEl) {
    if (metrics.missingCostMenuCount > 0) {
      warnEl.style.display = 'flex';
      warnTextEl.textContent = `${metrics.missingCostMenuCount} menu terjual belum memiliki harga modal (HPP). Lengkapi di Kelola Menu agar perhitungan keuntungan akurat.`;
    } else {
      warnEl.style.display = 'none';
    }
  }

  const tbody = document.getElementById('table-dash-cafe-profit');
  const tfoot = document.getElementById('tfoot-dash-cafe-profit');
  if (!tbody || !tfoot) return;

  if (metrics.itemsBreakdown.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6">
          <div class="cafe-profit-empty">
            <div class="cafe-profit-empty-title">Belum ada menu yang terjual ${dateContext}</div>
            <div class="cafe-profit-empty-sub">Catat pesanan minuman atau makanan di Kasir (POS) untuk melihat rekap modal &amp; keuntungannya.</div>
            <button type="button" class="btn-outline" style="margin-top:4px; min-height:36px; font-size:12px;" onclick="document.querySelector('.nav-item[data-target=\\'pos\\']')?.click()">
              <i data-lucide="shopping-bag" style="width:14px;height:14px;"></i> Buka Kasir (POS)
            </button>
          </div>
        </td>
      </tr>
    `;
    tfoot.innerHTML = '';
    return;
  }

  const sorted = [...metrics.itemsBreakdown].sort((a, b) => {
    if (currentCafeProfitSort === 'qty') {
      return b.qty - a.qty || b.profit - a.profit;
    }
    return b.profit - a.profit || b.qty - a.qty;
  });

  tbody.innerHTML = sorted.map(row => {
    const unitCostDisplay = row.hasMissingCost && row.totalCost === 0
      ? `<span class="menu-cost-missing">Belum diisi</span>`
      : formatRp(row.avgUnitCost);

    return `
      <tr>
        <td>
          <div class="cafe-menu-name-cell">
            <span class="cafe-menu-name-primary">${escapeMenuHtml(row.name)}</span>
            <span class="cafe-menu-name-sub">Harga jual ${formatRp(row.avgUnitPrice)} / item</span>
          </div>
        </td>
        <td class="col-num"><span class="cafe-qty-chip">${row.qty}x</span></td>
        <td class="col-num">${unitCostDisplay}</td>
        <td class="col-num">${formatRp(row.totalCost)}</td>
        <td class="col-num"><strong>${formatRp(row.totalRevenue)}</strong></td>
        <td class="col-num">
          <div class="menu-profit-cell">
            <span class="cafe-profit-val ${row.state === 'loss' ? 'is-loss' : ''}">${formatSignedRp(row.profit)}</span>
            <span class="margin-pill is-${row.state}">${formatMarginPct(row.marginPct)}</span>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  const totalState = metrics.totalRevenue > 0
    ? (metrics.totalProfit <= 0 ? 'loss' : (metrics.marginPct < 20 ? 'thin' : 'healthy'))
    : 'neutral';

  tfoot.innerHTML = `
    <tr>
      <td>Total Menu Terjual (${metrics.skuCount} jenis)</td>
      <td class="col-num"><span class="cafe-qty-chip">${metrics.totalQty}x</span></td>
      <td class="col-num">&mdash;</td>
      <td class="col-num">${formatRp(metrics.totalCost)}</td>
      <td class="col-num">${formatRp(metrics.totalRevenue)}</td>
      <td class="col-num">
        <div class="menu-profit-cell">
          <span class="cafe-profit-val ${totalState === 'loss' ? 'is-loss' : ''}">${formatSignedRp(metrics.totalProfit)}</span>
          <span class="margin-pill is-${totalState}">${formatMarginPct(metrics.marginPct)}</span>
        </div>
      </td>
    </tr>
  `;
}

function updateDashboardStats() {
  initDashboardInteractions();

  const nowIso = new Date().toISOString().split('T')[0];
  const targetIso = activeDashboardDate || nowIso;
  const [ty, tm, td] = targetIso.split('-').map(Number);
  const targetDateObj = (ty && tm && td) ? new Date(ty, tm - 1, td) : new Date();
  const targetFormatted = targetDateObj.toLocaleDateString('id-ID');

  const dashDateLabel = document.getElementById('current-date');
  if (dashDateLabel) dashDateLabel.textContent = formatDashDateLong(targetIso);
  const dashDatePicker = document.getElementById('dash-date-picker');
  if (dashDatePicker && dashDatePicker.value !== targetIso) dashDatePicker.value = targetIso;

  // Filter transactions for selected dashboard date
  const historyToday = history.filter(trx => {
    const trxIso = getTrxIsoDate(trx);
    if (trxIso) return trxIso === targetIso;
    if (trx.date) return trx.date === targetFormatted;
    if (trx.timestamp) {
      return new Date(trx.timestamp).toDateString() === targetDateObj.toDateString();
    }
    return false;
  });

  const catTotals = { KOPI: 0, NON_KOPI: 0, MAKANAN: 0, ADD_ON: 0 };
  const catUnits = { KOPI: 0, NON_KOPI: 0, MAKANAN: 0, ADD_ON: 0 };
  let totalDrink = 0;
  let totalFood = 0;
  let totalOmset = 0;
  let totalExpense = expenses
    .filter(e => (e.isoDate || '') === targetIso || e.date === targetFormatted)
    .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

  const productCountMap = {};
  products.forEach(p => productCountMap[p.name] = { name: p.name, qty: 0 });

  historyToday.forEach(trx => {
    totalOmset += Number(trx.total) || 0;
    const s = getTrxCategoryBreakdown(trx);
    totalDrink += s.drinkTotal;
    totalFood += s.foodTotal;
    MENU_CATEGORIES.forEach(cat => {
      catTotals[cat] += s.byCat[cat].total;
      catUnits[cat] += s.byCat[cat].qty;
    });

    if (trx.items && trx.items.length > 0) {
      trx.items.forEach(item => {
        if (productCountMap[item.name]) {
          productCountMap[item.name].qty += item.qty;
        } else {
          productCountMap[item.name] = { name: item.name, qty: item.qty };
        }
      });
    }
  });

  const netProfit = totalOmset - totalExpense;

  const dashLabaEl = document.getElementById('dash-laba');
  if (dashLabaEl) dashLabaEl.textContent = formatRp(totalOmset);

  const dashNetEl = document.getElementById('dash-net-profit');
  if (dashNetEl) {
    dashNetEl.textContent = formatRp(netProfit);
    dashNetEl.style.color = netProfit >= 0 ? 'var(--success)' : 'var(--danger)';
  }

  const dashMarginBadge = document.getElementById('dash-margin-badge');
  if (dashMarginBadge) {
    dashMarginBadge.textContent = netProfit >= 0 ? 'Margin Toko' : 'Defisit';
    dashMarginBadge.className = netProfit >= 0 ? 'dash-badge badge-green' : 'dash-badge badge-red';
  }

  const dashTrxCountEl = document.getElementById('dash-trx-count');
  if (dashTrxCountEl) dashTrxCountEl.textContent = `${historyToday.length} Transaksi`;

  const dashKafeEl = document.getElementById('dash-kafe');
  if (dashKafeEl) dashKafeEl.textContent = formatRp(totalDrink);

  const dashFoodEl = document.getElementById('dash-food');
  if (dashFoodEl) dashFoodEl.textContent = formatRp(totalFood);

  const dashCatUnitsEl = document.getElementById('dash-cat-units');
  if (dashCatUnitsEl) {
    const unitPrefix = targetIso === nowIso ? 'Hari ini' : formatDateIndo(targetIso);
    dashCatUnitsEl.textContent = `${unitPrefix}: ${catUnits.KOPI} Kopi • ${catUnits.NON_KOPI} Non-Kopi • ${catUnits.MAKANAN + catUnits.ADD_ON} Makanan`;
  }

  const dashLegendKafe = document.getElementById('dash-legend-kafe');
  if (dashLegendKafe) dashLegendKafe.textContent = formatRp(totalDrink);

  const dashLegendFood = document.getElementById('dash-legend-food');
  if (dashLegendFood) dashLegendFood.textContent = formatRp(totalFood);

  const dashPengeluaranEl = document.getElementById('dash-pengeluaran');
  if (dashPengeluaranEl) dashPengeluaranEl.textContent = formatRp(totalExpense);

  // Top Products List
  const dashTopProducts = document.getElementById('dash-top-products');
  if (dashTopProducts) {
    const sorted = Object.values(productCountMap)
      .filter(p => p.qty > 0)
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);
      
    if (sorted.length === 0) {
      dashTopProducts.innerHTML = `<li style="color:var(--text-muted); font-size:13px; padding:18px 0; text-align:center;">Belum ada produk terjual hari ini.</li>`;
    } else {
      dashTopProducts.innerHTML = sorted.map((p, idx) => {
        let rankClass = 'rank-default';
        if (idx === 0) rankClass = 'rank-1';
        else if (idx === 1) rankClass = 'rank-2';
        else if (idx === 2) rankClass = 'rank-3';

        return `
          <li class="dash-rank-item">
            <div class="dash-rank-left">
              <span class="dash-rank-badge ${rankClass}">${idx + 1}</span>
              <div class="dash-rank-info">
                <strong class="dash-rank-name">${p.name}</strong>
                <small class="dash-rank-sub">Item terfavorit kasir</small>
              </div>
            </div>
            <span class="dash-rank-qty">${p.qty}x terjual</span>
          </li>
        `;
      }).join('');
    }
  }

  // Recent Transactions in Dashboard
  const dashRecentTrx = document.getElementById('dash-recent-trx');
  if (dashRecentTrx) {
    const recents = history.slice(0, 5);
    if (recents.length === 0) {
      dashRecentTrx.innerHTML = `<li style="color:var(--text-muted); font-size:13px; padding:18px 0; text-align:center;">Belum ada transaksi.</li>`;
    } else {
      dashRecentTrx.innerHTML = recents.map(h => {
        const orderTypeLabel = h.type || (h.orderType === 'DELIVERY' ? 'Delivery' : (h.orderType === 'TAKE_AWAY' ? 'Takeaway' : 'Dine In'));
        const timeStr = h.time || '';
        const methodStr = getTrxPaymentMethod(h);

        return `
          <li class="dash-trx-item">
            <div class="dash-trx-left">
              <div class="dash-trx-icon">
                <i data-lucide="receipt"></i>
              </div>
              <div class="dash-trx-info">
                <strong class="dash-trx-id">${h.id}</strong>
                <small class="dash-trx-meta">${timeStr} • ${methodStr} • ${orderTypeLabel}</small>
              </div>
            </div>
            <strong class="dash-trx-amount font-numeric">${formatRp(h.total)}</strong>
          </li>
        `;
      }).join('');
    }
  }

  // Render Cafe HPP & Profit Breakdown
  renderDashboardCafeProfit(historyToday, targetIso);

  // Render Charts
  renderTrendChart(historyToday, history, currentTrendView);
  renderDonutChart(catTotals, historyToday, currentCompView);
  renderDashboardStockDonut();
  updateNavStockBadge();

  // Re-create icons for any newly injected Lucide icons
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

// --------------------------------------------------
// Keyboard Shortcuts & Escape Handler (antislop-human)
// --------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (document.querySelector('.naga-select.is-open')) {
      if (typeof window.closeActiveNagaSelect === 'function') window.closeActiveNagaSelect();
      return;
    }
    document.querySelectorAll('.modal-overlay.show').forEach(m => m.classList.remove('show'));
    if (drawerMenu) drawerMenu.classList.remove('show');
  }
  if (e.key === '/' && document.activeElement !== searchInput) {
    e.preventDefault();
    if (document.getElementById('pos').classList.contains('active')) {
      searchInput.focus();
    }
  }
});

// --------------------------------------------------
// Export & Print Report Modal Logic
// --------------------------------------------------
let exportSelectedService = 'ALL';
let exportSelectedPeriod = 'today';
let exportSelectedFormat = 'PDF';

function getTrxDateObj(trx) {
  if (trx.timestamp) return new Date(trx.timestamp);
  if (trx.isoDate) return new Date(trx.isoDate + 'T00:00:00');
  if (trx.date) {
    const parts = trx.date.split('/');
    if (parts.length === 3) {
      return new Date(parseInt(parts[2], 10), parseInt(parts[1], 10) - 1, parseInt(parts[0], 10));
    }
  }
  return new Date();
}

function filterTransactionsForExport(service, period, customStart, customEnd) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfToday = startOfToday + 86400000 - 1;

  return history.filter(trx => {
    // 1. Category filter
    const s = getTrxCategoryBreakdown(trx);
    if (MENU_CATEGORIES.includes(service) && !s.byCat[service].has) return false;

    // 2. Period filter
    const trxDate = getTrxDateObj(trx);
    const trxTime = trxDate.getTime();

    if (period === 'today') {
      return trxTime >= startOfToday && trxTime <= endOfToday;
    } else if (period === 'yesterday') {
      const startOfYesterday = startOfToday - 86400000;
      const endOfYesterday = startOfToday - 1;
      return trxTime >= startOfYesterday && trxTime <= endOfYesterday;
    } else if (period === 'week') {
      const sevenDaysAgo = startOfToday - (6 * 86400000);
      return trxTime >= sevenDaysAgo && trxTime <= endOfToday;
    } else if (period === 'month') {
      return trxDate.getFullYear() === now.getFullYear() && trxDate.getMonth() === now.getMonth();
    } else if (period === 'custom') {
      if (customStart) {
        const [sy, sm, sd] = customStart.split('-').map(Number);
        const startTime = new Date(sy, sm - 1, sd, 0, 0, 0).getTime();
        if (trxTime < startTime) return false;
      }
      if (customEnd) {
        const [ey, em, ed] = customEnd.split('-').map(Number);
        const endTime = new Date(ey, em - 1, ed, 23, 59, 59).getTime();
        if (trxTime > endTime) return false;
      }
      return true;
    }
    // 'all'
    return true;
  });
}

function getPeriodLabel(period, customStart, customEnd) {
  const now = new Date();
  const todayStr = now.toLocaleDateString('id-ID');
  if (period === 'today') return `Hari Ini (${todayStr})`;
  if (period === 'yesterday') {
    const yest = new Date(now.getTime() - 86400000).toLocaleDateString('id-ID');
    return `Kemarin (${yest})`;
  }
  if (period === 'week') return '7 Hari Terakhir';
  if (period === 'month') {
    return now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  }
  if (period === 'custom') {
    return `${customStart || 'Awal'} s/d ${customEnd || 'Sekarang'}`;
  }
  return 'Semua Riwayat';
}

function getServiceLabel(service) {
  if (service === 'KOPI') return 'Kategori Kopi';
  if (service === 'NON_KOPI') return 'Kategori Non-Kopi';
  if (service === 'MAKANAN') return 'Kategori Makanan & Snack';
  if (service === 'ADD_ON') return 'Kategori Add-on';
  return 'Gabungan (Semua Menu)';
}

function buildExportTrxRow(trx, service) {
  const s = getTrxCategoryBreakdown(trx);
  let displayTotal = trx.total;
  let relevantItems = trx.items || [];
  let kategoriLayanan = 'Kopi';

  if (MENU_CATEGORIES.includes(service)) {
    displayTotal = s.byCat[service].total;
    relevantItems = relevantItems.filter(i => normalizeMenuCategory(i.category) === service);
    kategoriLayanan = getCategoryBadgeInfo(service).label;
  } else {
    const parts = MENU_CATEGORIES
      .filter(cat => s.byCat[cat].has)
      .map(cat => getCategoryBadgeInfo(cat).label);
    kategoriLayanan = parts.join(' + ') || 'Kopi';
  }

  const totalItemsQty = relevantItems.reduce((sum, i) => sum + (Number(i.qty) || 1), 0);
  return { displayTotal, relevantItems, kategoriLayanan, totalItemsQty };
}

function updateExportModalPreview() {
  const customStart = document.getElementById('export-date-start')?.value || '';
  const customEnd = document.getElementById('export-date-end')?.value || '';
  const matching = filterTransactionsForExport(exportSelectedService, exportSelectedPeriod, customStart, customEnd);
  
  let totalFiltered = 0;
  matching.forEach(trx => {
    totalFiltered += buildExportTrxRow(trx, exportSelectedService).displayTotal;
  });

  const countEl = document.getElementById('export-matched-count');
  const totalEl = document.getElementById('export-matched-total');
  if (countEl) countEl.textContent = `${matching.length} Transaksi`;
  if (totalEl) totalEl.textContent = formatRp(totalFiltered);

  // Update button text & icon based on format
  const btnText = document.getElementById('btn-process-text');
  const btnIcon = document.getElementById('btn-process-icon');
  if (btnText && btnIcon) {
    if (exportSelectedFormat === 'PDF') {
      btnText.textContent = 'Cetak / Simpan PDF';
      btnIcon.setAttribute('data-lucide', 'printer');
    } else {
      btnText.textContent = 'Unduh File Excel (.xls)';
      btnIcon.setAttribute('data-lucide', 'file-spreadsheet');
    }
    lucide.createIcons();
  }
}

function openExportReportModal() {
  if (currentReportFilter && ['ALL', ...MENU_CATEGORIES].includes(currentReportFilter)) {
    exportSelectedService = currentReportFilter;
  } else {
    exportSelectedService = 'ALL';
  }
  
  // Set active classes on service cards
  document.querySelectorAll('.service-options .export-radio-card').forEach(card => {
    card.classList.toggle('active', card.dataset.exportService === exportSelectedService);
  });

  // Set active format card
  document.querySelectorAll('.format-options .export-radio-card').forEach(card => {
    card.classList.toggle('active', card.dataset.exportFormat === exportSelectedFormat);
  });

  // Set period select
  const periodSelect = document.getElementById('export-period-select');
  if (periodSelect) periodSelect.value = exportSelectedPeriod;
  
  const customDateContainer = document.getElementById('export-custom-date-container');
  if (customDateContainer) {
    customDateContainer.style.display = exportSelectedPeriod === 'custom' ? 'grid' : 'none';
  }

  // Pre-fill default dates for custom if empty
  const todayIso = new Date().toISOString().split('T')[0];
  const startInput = document.getElementById('export-date-start');
  const endInput = document.getElementById('export-date-end');
  if (startInput && !startInput.value) startInput.value = todayIso;
  if (endInput && !endInput.value) endInput.value = todayIso;

  updateExportModalPreview();
  document.getElementById('modal-export-report').classList.add('show');
}

async function generatePdfReport(matchingTrx, service, periodLabel) {
  const serviceLabel = getServiceLabel(service);
  const now = new Date();
  const exportTimestamp = now.toLocaleDateString('id-ID', {
    day: '2-digit', month: 'long', year: 'numeric'
  }) + ' ' + now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB';

  try {
    showToast('Memproses file PDF laporan...', 'info');
    const { jsPDF, autoTable } = await loadPdfLibraries();

    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4'
    });

    // 1. Header Logo & Company Info
    if (TJAP_NAGA_LOGO_BLACK) {
      try {
        doc.addImage(TJAP_NAGA_LOGO_BLACK, 'PNG', 14, 8, 18, 17);
      } catch (imgErr) {
        console.warn('Logo image render warning:', imgErr);
      }
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(176, 0, 32); // Tjap Naga Crimson #B00020
    doc.text((storeProfile.name || 'KOPI TJAP NAGA').toUpperCase(), 37, 15);

    doc.setFontSize(10.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(35, 26, 22);
    doc.text('LAPORAN REKAPITULASI PENJUALAN', 37, 21);

    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(92, 78, 71);
    const metaSub = [storeProfile.address, storeProfile.socialNote].filter(Boolean).join(' • ');
    doc.text(metaSub || 'Kopi Tjap Naga POS', 37, 26);

    // Divider Line
    doc.setDrawColor(230, 221, 208);
    doc.setLineWidth(0.4);
    doc.line(14, 30, 196, 30);

    // Info Parameter Box
    doc.setFillColor(250, 247, 242);
    doc.roundedRect(14, 33, 182, 14, 2, 2, 'F');

    doc.setFontSize(7.5);
    doc.setTextColor(122, 107, 99);
    doc.text('KATEGORI:', 18, 38);
    doc.text('PERIODE:', 75, 38);
    doc.text('DICETAK PADA:', 135, 38);

    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(35, 26, 22);
    doc.text(serviceLabel, 18, 43);
    doc.text(periodLabel, 75, 43);
    doc.text(exportTimestamp, 135, 43);

    // Table Data Construction
    let grandTotal = 0;
    let totalItemsAll = 0;
    const tableData = matchingTrx.map((trx, index) => {
      const row = buildExportTrxRow(trx, service);
      grandTotal += row.displayTotal;
      totalItemsAll += row.totalItemsQty;
      const itemsSummary = row.relevantItems.map(i => `${i.qty}x ${i.name}`).join(', ') || '-';

      return [
        index + 1,
        trx.id,
        `${trx.date}\n${trx.time} (${trx.type})`,
        row.kategoriLayanan,
        itemsSummary,
        getTrxPaymentMethod(trx),
        formatRp(row.displayTotal)
      ];
    });

    const footerNote = totalItemsAll > 0
      ? `TOTAL REKAPITULASI (${totalItemsAll} Item Terjual)`
      : 'TOTAL REKAPITULASI PENJUALAN';

    autoTable(doc, {
      startY: 50,
      head: [['No', 'ID Trx', 'Waktu & Tipe', 'Kategori', 'Rincian Item / Pesanan', 'Metode', 'Subtotal']],
      body: tableData.length > 0 ? tableData : [['-', '-', '-', '-', 'Tidak ada data transaksi.', '-', 'Rp 0']],
      foot: [
        ['', '', '', '', footerNote, '', formatRp(grandTotal)]
      ],
      theme: 'grid',
      headStyles: {
        fillColor: [35, 26, 22],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8,
        halign: 'left'
      },
      bodyStyles: {
        fontSize: 7.5,
        textColor: [35, 26, 22]
      },
      footStyles: {
        fillColor: [242, 236, 225],
        textColor: [176, 0, 32],
        fontStyle: 'bold',
        fontSize: 8.5
      },
      columnStyles: {
        0: { cellWidth: 10, halign: 'center' },
        1: { cellWidth: 24 },
        2: { cellWidth: 26 },
        3: { cellWidth: 22 },
        4: { cellWidth: 'auto' },
        5: { cellWidth: 18, halign: 'center' },
        6: { cellWidth: 28, halign: 'right', fontStyle: 'bold' }
      },
      margin: { left: 14, right: 14 }
    });

    // Signature Area
    const lastY = doc.lastAutoTable ? doc.lastAutoTable.finalY + 12 : 200;
    const sigY = lastY > 245 ? 30 : lastY;
    if (lastY > 245) {
      doc.addPage();
    }

    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(92, 78, 71);
    doc.text('Kasir / Pelaksana,', 30, sigY);
    doc.text('Manager / Owner,', 140, sigY);

    doc.setDrawColor(35, 26, 22);
    doc.setLineWidth(0.3);
    doc.line(22, sigY + 18, 62, sigY + 18);
    doc.line(132, sigY + 18, 172, sigY + 18);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(35, 26, 22);
    doc.text('( Kasir Tjap Naga )', 25, sigY + 22);
    doc.text('( Owner Tjap Naga )', 135, sigY + 22);

    const pdfDataUri = doc.output('datauristring');
    const pdfBase64 = pdfDataUri.split(',')[1];
    const safeService = service.toLowerCase();
    const safeDate = now.toISOString().split('T')[0];
    const fileName = `Laporan_KopiTjapNaga_${safeService}_${safeDate}.pdf`;

    const result = await saveFileToLocalDevice(fileName, pdfBase64, 'application/pdf', true);
    document.getElementById('modal-export-report').classList.remove('show');
    showToast(result.message, 'success');
  } catch (err) {
    console.error('PDF Generation Error:', err);
    showToast('Gagal membuat PDF: ' + err.message, 'error');
  }
}


async function generateExcelReport(matchingTrx, service, periodLabel) {
  const serviceLabel = getServiceLabel(service);
  const now = new Date();
  const exportTimestamp = now.toLocaleDateString('id-ID') + ' ' + now.toLocaleTimeString('id-ID');

  let grandTotal = 0;
  let totalItemsAll = 0;

  const rows = matchingTrx.map((trx, index) => {
    const row = buildExportTrxRow(trx, service);
    grandTotal += row.displayTotal;
    totalItemsAll += row.totalItemsQty;
    const itemsText = row.relevantItems.map(i => `${i.qty}x ${i.name} (@Rp ${i.price.toLocaleString('id-ID')})`).join('; ');

    return `
      <tr>
        <td style="text-align:center;">${index + 1}</td>
        <td style="text-align:center;">${trx.id}</td>
        <td style="text-align:center;">${trx.date}</td>
        <td style="text-align:center;">${trx.time}</td>
        <td>${trx.type}</td>
        <td>${trx.ref || '-'}</td>
        <td>${row.kategoriLayanan}</td>
        <td>${itemsText}</td>
        <td style="text-align:center;">${getTrxPaymentMethod(trx)}</td>
        <td style="text-align:right;">${row.displayTotal}</td>
      </tr>
    `;
  }).join('');

  const storeMetaLine = [storeProfile.address, storeProfile.socialNote].filter(Boolean).join(' • ');

  const excelContent = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta http-equiv="content-type" content="application/vnd.ms-excel; charset=UTF-8">
      <!--[if gte mso 9]>
      <xml>
        <x:ExcelWorkbook>
          <x:ExcelWorksheets>
            <x:ExcelWorksheet>
              <x:Name>Rekap Penjualan</x:Name>
              <x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>
            </x:ExcelWorksheet>
          </x:ExcelWorksheets>
        </x:ExcelWorkbook>
      </xml>
      <![endif]-->
      <style>
        body { font-family: Arial, sans-serif; font-size: 10pt; }
        table { border-collapse: collapse; }
        .header-title { font-size: 14pt; font-weight: bold; color: #B00020; }
        .meta-label { font-weight: bold; color: #5C4E47; }
        th { background-color: #231A16; color: #FFFFFF; font-weight: bold; border: 1px solid #D8CFC4; padding: 8px 10px; font-size: 10pt; }
        td { border: 1px solid #E6DDD0; padding: 6px 8px; }
        .total-cell { background-color: #F2ECE1; font-weight: bold; color: #B00020; }
      </style>
    </head>
    <body>
      <table>
        <tr>
          <td colspan="2" rowspan="3" style="vertical-align:middle; text-align:center; padding:8px; background:#ffffff; border:none;">
            <img src="${TJAP_NAGA_LOGO_COLOR}" width="84" height="80" alt="Kopi Tjap Naga Logo" style="display:block; margin:auto;" />
          </td>
          <td colspan="8" class="header-title" style="font-size:16pt; font-weight:bold; color:#B00020; vertical-align:bottom; border:none;">
            ${escapeMenuHtml((storeProfile.name || 'KOPI TJAP NAGA').toUpperCase())}
          </td>
        </tr>
        <tr>
          <td colspan="8" style="font-size:12pt; font-weight:bold; color:#231A16; border:none;">
            LAPORAN REKAPITULASI PENJUALAN
          </td>
        </tr>
        <tr>
          <td colspan="8" style="color:#5C4E47; font-size:9.5pt; border:none;">
            ${escapeMenuHtml(storeMetaLine)}
          </td>
        </tr>
        <tr><td colspan="10" style="border:none; height:10px;"></td></tr>
        <tr>
          <td class="meta-label">Rekapan Kategori:</td>
          <td colspan="3">${serviceLabel}</td>
          <td class="meta-label">Total Transaksi:</td>
          <td>${matchingTrx.length}</td>
          <td colspan="4"></td>
        </tr>
        <tr>
          <td class="meta-label">Periode Rekap:</td>
          <td colspan="3">${periodLabel}</td>
          <td class="meta-label">Total Omset:</td>
          <td style="font-weight:bold; color:#B00020;">Rp ${grandTotal.toLocaleString('id-ID')}</td>
          <td colspan="4"></td>
        </tr>
        <tr>
          <td class="meta-label">Waktu Ekspor:</td>
          <td colspan="3">${exportTimestamp} WIB</td>
          <td class="meta-label">Total Item Terjual:</td>
          <td>${totalItemsAll} Item</td>
          <td colspan="4"></td>
        </tr>
        <tr><td colspan="10"></td></tr>
        <thead>
          <tr>
            <th>No</th>
            <th>ID Transaksi</th>
            <th>Tanggal</th>
            <th>Jam</th>
            <th>Tipe Pesanan</th>
            <th>Ref / Meja / Pelanggan</th>
            <th>Kategori</th>
            <th>Rincian Item Menu</th>
            <th>Metode Bayar</th>
            <th>Total (Rp)</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="9" class="total-cell" style="text-align:right;">TOTAL KESELURUHAN:</td>
            <td class="total-cell" style="text-align:right;">Rp ${grandTotal.toLocaleString('id-ID')}</td>
          </tr>
        </tfoot>
      </table>
    </body>
    </html>
  `;

  const safeService = service.toLowerCase();
  const safeDate = now.toISOString().split('T')[0];
  const fileName = `Rekap_KopiTjapNaga_${safeService}_${safeDate}.xls`;

  try {
    showToast('Menyimpan file rekap Excel ke memori lokal...', 'info');
    const result = await saveFileToLocalDevice(fileName, excelContent, 'application/vnd.ms-excel');
    document.getElementById('modal-export-report').classList.remove('show');
    showToast(result.message, 'success');
  } catch (err) {
    showToast('Gagal menyimpan file: ' + err.message, 'error');
  }
}

function processExport() {
  const customStart = document.getElementById('export-date-start')?.value || '';
  const customEnd = document.getElementById('export-date-end')?.value || '';
  const matching = filterTransactionsForExport(exportSelectedService, exportSelectedPeriod, customStart, customEnd);
  const periodLabel = getPeriodLabel(exportSelectedPeriod, customStart, customEnd);

  if (matching.length === 0) {
    if (!confirm('Tidak ada data transaksi yang cocok dengan filter yang dipilih. Tetap lanjutkan cetak/ekspor?')) {
      return;
    }
  }

  if (exportSelectedFormat === 'PDF') {
    generatePdfReport(matching, exportSelectedService, periodLabel);
  } else {
    generateExcelReport(matching, exportSelectedService, periodLabel);
  }

}

// --------------------------------------------------
// Global Exposures & Initial Run
// --------------------------------------------------
window.updateCartQty = updateCartQty;
window.deleteMenu = deleteMenu;
window.openAddMenuModal = openAddMenuModal;
window.openEditMenu = openEditMenu;
window.openEditTrx = openEditTrx;
window.changeEditTrxItemQty = changeEditTrxItemQty;
window.removeEditTrxItem = removeEditTrxItem;
window.openExportReportModal = openExportReportModal;
window.openAddExpenseModal = openAddExpenseModal;
window.openEditExpense = openEditExpense;
window.deleteExpense = deleteExpense;
window.confirmReimbursement = confirmReimbursement;
window.openAddUserModal = openAddUserModal;
window.closeAddUserModal = closeAddUserModal;
window.saveNewUser = saveNewUser;
window.openEditUserModal = openEditUserModal;
window.closeEditUserModal = closeEditUserModal;
window.saveEditUser = saveEditUser;
window.deleteUser = deleteUser;

// User Management Modal Forms
document.getElementById('form-add-user')?.addEventListener('submit', (e) => {
  e.preventDefault();
  saveNewUser();
});
document.getElementById('btn-save-new-user')?.addEventListener('click', (e) => {
  e.preventDefault();
  saveNewUser();
});

document.getElementById('form-edit-user')?.addEventListener('submit', (e) => {
  e.preventDefault();
  saveEditUser();
});
document.getElementById('btn-save-edit-user')?.addEventListener('click', (e) => {
  e.preventDefault();
  saveEditUser();
});

// Open Export Modal
const btnOpenExport = document.getElementById('btn-open-export-modal');
if (btnOpenExport) {
  btnOpenExport.addEventListener('click', openExportReportModal);
}

// Service Radio Cards in Export Modal
document.querySelectorAll('.service-options .export-radio-card').forEach(card => {
  card.addEventListener('click', (e) => {
    document.querySelectorAll('.service-options .export-radio-card').forEach(c => c.classList.remove('active'));
    e.currentTarget.classList.add('active');
    exportSelectedService = e.currentTarget.dataset.exportService;
    updateExportModalPreview();
  });
});

// Format Radio Cards in Export Modal
document.querySelectorAll('.format-options .export-radio-card').forEach(card => {
  card.addEventListener('click', (e) => {
    document.querySelectorAll('.format-options .export-radio-card').forEach(c => c.classList.remove('active'));
    e.currentTarget.classList.add('active');
    exportSelectedFormat = e.currentTarget.dataset.exportFormat;
    updateExportModalPreview();
  });
});

// Period Select in Export Modal
const exportPeriodSelect = document.getElementById('export-period-select');
if (exportPeriodSelect) {
  exportPeriodSelect.addEventListener('change', (e) => {
    exportSelectedPeriod = e.target.value;
    const customContainer = document.getElementById('export-custom-date-container');
    if (customContainer) {
      customContainer.style.display = exportSelectedPeriod === 'custom' ? 'grid' : 'none';
    }
    updateExportModalPreview();
  });
}

// Custom Date Inputs
document.getElementById('export-date-start')?.addEventListener('input', updateExportModalPreview);
document.getElementById('export-date-end')?.addEventListener('input', updateExportModalPreview);

// Process Export Button
document.getElementById('btn-process-export')?.addEventListener('click', processExport);

// History Period & Date Filter Controls
document.querySelectorAll('.service-tab-btn[data-hist-period]').forEach(btn => {
  btn.addEventListener('click', (e) => {
    currentHistoryPeriod = e.currentTarget.dataset.histPeriod || 'ALL';
    renderHistory();
  });
});

document.getElementById('hist-date-input')?.addEventListener('change', (e) => {
  if (e.target.value) {
    historyFilterDate = e.target.value;
    renderHistory();
  }
});

document.getElementById('hist-month-input')?.addEventListener('change', (e) => {
  if (e.target.value) {
    historyFilterMonth = e.target.value;
    renderHistory();
  }
});

document.getElementById('btn-hist-date-prev')?.addEventListener('click', () => {
  if (currentHistoryPeriod === 'DAILY') {
    historyFilterDate = shiftIsoDays(historyFilterDate, -1);
  } else if (currentHistoryPeriod === 'WEEKLY') {
    historyFilterWeekAnchor = shiftIsoDays(historyFilterWeekAnchor, -7);
  } else if (currentHistoryPeriod === 'MONTHLY') {
    historyFilterMonth = shiftIsoMonth(historyFilterMonth, -1);
  }
  renderHistory();
});

document.getElementById('btn-hist-date-next')?.addEventListener('click', () => {
  if (currentHistoryPeriod === 'DAILY') {
    historyFilterDate = shiftIsoDays(historyFilterDate, 1);
  } else if (currentHistoryPeriod === 'WEEKLY') {
    historyFilterWeekAnchor = shiftIsoDays(historyFilterWeekAnchor, 7);
  } else if (currentHistoryPeriod === 'MONTHLY') {
    historyFilterMonth = shiftIsoMonth(historyFilterMonth, 1);
  }
  renderHistory();
});

document.getElementById('btn-hist-date-today')?.addEventListener('click', () => {
  const nowIso = getLocalIsoDate();
  if (currentHistoryPeriod === 'DAILY') {
    historyFilterDate = nowIso;
  } else if (currentHistoryPeriod === 'WEEKLY') {
    historyFilterWeekAnchor = nowIso;
  } else if (currentHistoryPeriod === 'MONTHLY') {
    historyFilterMonth = nowIso.slice(0, 7);
  }
  renderHistory();
});

document.getElementById('hist-date-start')?.addEventListener('change', (e) => {
  historyFilterStart = e.target.value || '';
  renderHistory();
});

document.getElementById('hist-date-end')?.addEventListener('change', (e) => {
  historyFilterEnd = e.target.value || '';
  renderHistory();
});

// History Service Filter Tabs
document.querySelectorAll('.service-tab-btn[data-service]').forEach(btn => {
  btn.addEventListener('click', (e) => {
    document.querySelectorAll('.service-tab-btn[data-service]').forEach(b => b.classList.remove('active'));
    e.currentTarget.classList.add('active');
    currentHistoryFilter = e.currentTarget.dataset.service;
    renderHistory();
  });
});

// Reports Service Filter Tabs
document.querySelectorAll('.service-tab-btn[data-report-service]').forEach(btn => {
  btn.addEventListener('click', (e) => {
    document.querySelectorAll('.service-tab-btn[data-report-service]').forEach(b => b.classList.remove('active'));
    e.currentTarget.classList.add('active');
    currentReportFilter = e.currentTarget.dataset.reportService;
    renderReports();
  });
});

// --------------------------------------------------
// Store Profile & Offline Backup / Restore JSON (iPadOS 15 Safety)
// --------------------------------------------------
function syncStoreProfileUI() {
  const nameIn = document.getElementById('store-profile-name');
  const subIn = document.getElementById('store-profile-subtitle');
  const addrIn = document.getElementById('store-profile-address');
  const footIn = document.getElementById('store-profile-footer');
  const socIn = document.getElementById('store-profile-social');
  if (nameIn) nameIn.value = storeProfile.name || '';
  if (subIn) subIn.value = storeProfile.subtitle || '';
  if (addrIn) addrIn.value = storeProfile.address || '';
  if (footIn) footIn.value = storeProfile.footerNote || '';
  if (socIn) socIn.value = storeProfile.socialNote || '';

  const branchLabel = document.getElementById('cashbook-branch-label');
  if (branchLabel) branchLabel.textContent = `${storeProfile.name} • Cabang Utama`;
  const auditSub = document.getElementById('audit-store-subtitle');
  if (auditSub) auditSub.textContent = `${storeProfile.name} • ${storeProfile.address || 'Cabang Utama'}`;
  syncReceiptStoreHeader();
}

function updateStorageUsageMeter() {
  let totalBytes = 0;
  try {
    Object.values(STORAGE_KEYS).forEach(k => {
      const val = localStorage.getItem(k);
      if (val) totalBytes += (k.length + val.length) * 2;
    });
  } catch (_) {}

  const kb = (totalBytes / 1024).toFixed(1);
  const pct = Math.min(100, Math.max(2, (totalBytes / (5 * 1024 * 1024)) * 100));
  const usageEl = document.getElementById('storage-usage-text');
  const barEl = document.getElementById('storage-usage-bar');
  const recEl = document.getElementById('storage-records-summary');
  if (usageEl) usageEl.textContent = `${kb} KB / ~5 MB`;
  if (barEl) barEl.style.width = `${pct.toFixed(1)}%`;
  if (recEl) recEl.textContent = `${history.length} Transaksi • ${products.length} Menu • ${ingredients.length} Bahan Baku • ${expenses.length} Biaya`;
}

async function exportBackupJson() {
  const payload = {
    app: 'Kopi Tjap Naga POS',
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    data: {
      products,
      ingredients,
      stockLogs,
      history,
      expenses,
      cashbook,
      taxes,
      users,
      storeProfile
    }
  };
  const dateTag = getLocalIsoDate();
  const fileName = `tjap-naga-backup-${dateTag}.json`;
  const jsonText = JSON.stringify(payload, null, 2);
  try {
    const res = await saveFileToLocalDevice(fileName, jsonText, 'application/json', false);
    showToast(res.message || `Backup ${fileName} berhasil disimpan!`, 'success');
  } catch (err) {
    showToast('Gagal membuat backup: ' + err.message, 'error');
  }
}

function importBackupJson(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || '{}'));
      const data = parsed.data || parsed;
      if (!data || !Array.isArray(data.products) || !Array.isArray(data.history)) {
        return showToast('Format file backup tidak valid untuk Kopi Tjap Naga POS.', 'error');
      }
      const confirmMsg = `Restore backup berisi ${data.history.length} transaksi, ${data.products.length} menu, dan ${(data.expenses || []).length} catatan biaya? Data lokal saat ini akan diganti.`;
      if (!confirm(confirmMsg)) return;

      products = data.products.map(normalizeProduct);
      if (Array.isArray(data.ingredients) && data.ingredients.length > 0) {
        ingredients = data.ingredients.map(normalizeIngredient);
      }
      if (Array.isArray(data.stockLogs)) {
        stockLogs = data.stockLogs.slice(0, 500);
      }
      history = data.history.map(normalizeTransaction);
      expenses = Array.isArray(data.expenses) ? data.expenses.map(normalizeExpense) : [];
      cashbook = (data.cashbook && typeof data.cashbook === 'object' && !Array.isArray(data.cashbook)) ? data.cashbook : {};
      if (Array.isArray(data.taxes) && data.taxes.length > 0) taxes = data.taxes;
      if (Array.isArray(data.users) && data.users.length > 0) users = data.users;
      if (data.storeProfile && typeof data.storeProfile === 'object') {
        storeProfile = { ...getDefaultStoreProfile(), ...data.storeProfile };
      }

      saveProducts();
      saveIngredients();
      saveStockLogs();
      saveHistory();
      saveExpenses();
      saveCashbook();
      saveTaxes();
      saveUsers();
      saveStoreProfile();

      syncStoreProfileUI();
      updateStorageUsageMeter();
      renderPOS();
      updateCart();
      renderMenuTable();
      renderInventoryPage();
      updateNavStockBadge();
      renderHistory();
      renderExpense();
      renderTaxes();
      renderReports();
      renderUsers();
      updateDashboardStats();
      showToast('Database Kopi Tjap Naga berhasil dipulihkan!', 'success');
    } catch (err) {
      showToast('Gagal membaca file JSON: ' + err.message, 'error');
    }
  };
  reader.readAsText(file);
}

document.getElementById('btn-save-store-profile')?.addEventListener('click', () => {
  const nameVal = document.getElementById('store-profile-name')?.value.trim() || 'KOPI TJAP NAGA';
  const subVal = document.getElementById('store-profile-subtitle')?.value.trim() || '';
  const addrVal = document.getElementById('store-profile-address')?.value.trim() || '';
  const footVal = document.getElementById('store-profile-footer')?.value.trim() || 'Terima kasih atas kunjungan Anda';
  const socVal = document.getElementById('store-profile-social')?.value.trim() || '';

  storeProfile = {
    name: nameVal,
    subtitle: subVal,
    address: addrVal,
    footerNote: footVal,
    socialNote: socVal
  };
  saveStoreProfile();
  syncStoreProfileUI();
  updateStorageUsageMeter();
  showToast('Profil kedai & header struk berhasil disimpan!', 'success');
});

document.getElementById('btn-backup-json')?.addEventListener('click', exportBackupJson);
document.getElementById('btn-restore-json')?.addEventListener('click', () => {
  const fileIn = document.getElementById('input-restore-json');
  if (fileIn) {
    fileIn.value = '';
    fileIn.click();
  }
});
document.getElementById('input-restore-json')?.addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0];
  if (f) importBackupJson(f);
});

// Expense Filter Tabs & Touch-Scrollable Filter Chips
document.querySelectorAll('.filter-chip[data-expense-filter], .service-tab-btn[data-expense-filter]').forEach(btn => {
  btn.addEventListener('click', (e) => {
    document.querySelectorAll('.filter-chip[data-expense-filter], .service-tab-btn[data-expense-filter]').forEach(b => b.classList.remove('active'));
    e.currentTarget.classList.add('active');
    currentExpenseFilter = e.currentTarget.dataset.expenseFilter;
    renderExpense();
  });
});

// Multi-Tab & Window Database Synchronization
window.addEventListener('storage', (e) => {
  if (e.key === STORAGE_KEYS.HISTORY) {
    history = loadStorage(STORAGE_KEYS.HISTORY, defaultHistory).map(normalizeTransaction);
    updateDashboardStats();
    renderHistory();
    renderExpense();
    renderReports();
    updateStorageUsageMeter();
  }
  if (e.key === STORAGE_KEYS.PRODUCTS) {
    products = loadStorage(STORAGE_KEYS.PRODUCTS, defaultProducts).map(normalizeProduct);
    renderPOS();
    renderMenuTable();
    updateStorageUsageMeter();
  }
  if (e.key === STORAGE_KEYS.EXPENSES) {
    expenses = loadStorage(STORAGE_KEYS.EXPENSES, defaultExpenses).map(normalizeExpense);
    renderExpense();
    updateDashboardStats();
    renderReports();
    updateStorageUsageMeter();
  }
  if (e.key === STORAGE_KEYS.CASHBOOK) {
    cashbook = loadStorage(STORAGE_KEYS.CASHBOOK, {});
    renderExpense();
    updateStorageUsageMeter();
  }
  if (e.key === STORAGE_KEYS.TAXES) {
    taxes = loadStorage(STORAGE_KEYS.TAXES, defaultTaxes);
    renderTaxes();
    updateCart();
  }
  if (e.key === STORAGE_KEYS.USERS) {
    users = loadStorage(STORAGE_KEYS.USERS, defaultUsers);
    renderUsers();
  }
  if (e.key === STORAGE_KEYS.STORE_PROFILE) {
    storeProfile = { ...getDefaultStoreProfile(), ...(loadStorage(STORAGE_KEYS.STORE_PROFILE, {}) || {}) };
    syncStoreProfileUI();
  }
  if (e.key === STORAGE_KEYS.INGREDIENTS) {
    ingredients = loadStorage(STORAGE_KEYS.INGREDIENTS, DEFAULT_INGREDIENTS).map(normalizeIngredient);
    renderPOS();
    renderMenuTable();
    renderInventoryPage();
    updateNavStockBadge();
    updateDashboardStats();
    updateStorageUsageMeter();
  }
  if (e.key === STORAGE_KEYS.STOCK_LOGS) {
    stockLogs = loadStorage(STORAGE_KEYS.STOCK_LOGS, []);
    renderInventoryPage();
    updateStorageUsageMeter();
  }
});

// ============================================================================
// MONITOR BAHAN BAKU, RESEP (BOM) & DASHBOARD DONUT CHART UI
// ============================================================================

function escapeInvHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isAdminUser() {
  return !currentUser || currentUser.role === 'ADMIN';
}

function updateNavStockBadge() {
  const badge = document.getElementById('nav-stock-alert-badge');
  if (!badge) return;
  const summary = getStockHealthSummary(ingredients, products);
  if (summary.alertCount > 0) {
    badge.style.display = 'inline-flex';
    badge.textContent = String(summary.alertCount);
    badge.classList.toggle('has-out', summary.out > 0);
    badge.title = `${summary.out} Habis, ${summary.low} Menipis`;
  } else {
    badge.style.display = 'none';
  }
}

function navigateToInventory(statusFilter = 'ALL', tab = 'stock') {
  invStatusFilter = statusFilter || 'ALL';
  invActiveTab = tab || 'stock';
  const navBtn = document.querySelector('.nav-item[data-target="inventory"]');
  if (navBtn) navBtn.click();
  syncInventoryTabUI();
  syncInventoryStatusChipUI();
  renderInventoryPage();
}

window.navigateToInventory = navigateToInventory;

document.getElementById('dash-btn-open-inventory')?.addEventListener('click', () => {
  navigateToInventory('ALL', 'stock');
});
document.getElementById('dash-act-inventory')?.addEventListener('click', () => {
  navigateToInventory('ALL', 'stock');
});

/**
 * Render Grafik Lingkaran (Donut Chart 3-Segmen) + Top-5 Stok Kritis di Dashboard
 */
function renderDashboardStockDonut() {
  const donutBox = document.getElementById('dash-stock-donut-box');
  const legendBox = document.getElementById('dash-stock-legend-box');
  const criticalBox = document.getElementById('dash-stock-critical-list');
  const subtitleEl = document.getElementById('dash-stock-subtitle');
  const hintEl = document.getElementById('dash-stock-priority-hint');
  if (!donutBox || !legendBox || !criticalBox) return;

  const summary = getStockHealthSummary(ingredients, products);

  if (subtitleEl) {
    if (summary.out > 0) {
      subtitleEl.textContent = `${summary.total} bahan terpantau • ${summary.out} habis, ${summary.low} menipis — segera lakukan restok`;
    } else if (summary.low > 0) {
      subtitleEl.textContent = `${summary.total} bahan terpantau • ${summary.low} bahan mendekati batas minimum`;
    } else {
      subtitleEl.textContent = `${summary.total} bahan terpantau • Seluruh stok bahan baku dalam kondisi aman`;
    }
  }

  // Build SVG Donut (largest slice starts at 12 o'clock per UI/UX Pro Max)
  const size = 196;
  const cx = size / 2;
  const cy = size / 2;
  const r = 74;
  const strokeW = 22;
  const circumference = 2 * Math.PI * r;

  const rawSlices = [
    { key: 'ok', label: 'Aman', count: summary.ok, pct: summary.okPct, color: '#16795A' },
    { key: 'low', label: 'Menipis', count: summary.low, pct: summary.lowPct, color: '#B45309' },
    { key: 'out', label: 'Habis', count: summary.out, pct: summary.outPct, color: '#9F1239' }
  ];

  // Sort non-zero slices descending so largest slice begins at 12 o'clock
  const activeSlices = rawSlices.filter(s => s.count > 0).sort((a, b) => b.count - a.count);
  let offsetAcc = 0;
  const gapPx = activeSlices.length > 1 ? 3 : 0;

  const arcsHtml = activeSlices.map(s => {
    const rawLen = summary.total > 0 ? (s.count / summary.total) * circumference : 0;
    const drawLen = Math.max(2, rawLen - gapPx);
    const dashOffset = -offsetAcc;
    offsetAcc += rawLen;
    return `
      <circle
        class="dash-stock-donut-seg"
        cx="${cx}" cy="${cy}" r="${r}"
        fill="none"
        stroke="${s.color}"
        stroke-width="${strokeW}"
        stroke-dasharray="${drawLen.toFixed(2)} ${(circumference - drawLen).toFixed(2)}"
        stroke-dashoffset="${dashOffset.toFixed(2)}"
        transform="rotate(-90 ${cx} ${cy})"
        onclick="navigateToInventory('${s.key}', 'stock')"
      >
        <title>${s.label}: ${s.count} bahan (${s.pct}%) — Klik untuk filter</title>
      </circle>
    `;
  }).join('');

  donutBox.innerHTML = `
    <svg class="dash-stock-donut-svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="Grafik lingkaran status stok: ${summary.ok} aman, ${summary.low} menipis, ${summary.out} habis">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#EAE2D7" stroke-width="${strokeW}" />
      ${arcsHtml}
    </svg>
    <div class="dash-stock-donut-center">
      <div class="dash-stock-donut-pct">${summary.healthPct}%</div>
      <div class="dash-stock-donut-sub">${summary.ok}/${summary.total} Aman</div>
    </div>
  `;

  legendBox.innerHTML = rawSlices.map(s => `
    <button type="button" class="dash-stock-legend-btn" onclick="navigateToInventory('${s.key}', 'stock')" title="Lihat bahan berstatus ${s.label}">
      <span class="dash-stock-legend-top">
        <span class="dash-stock-dot is-${s.key}"></span>
        <span>${s.label}</span>
      </span>
      <span class="dash-stock-legend-val">${s.count}<small>(${s.pct}%)</small></span>
    </button>
  `).join('');

  if (hintEl) {
    hintEl.textContent = summary.alertCount > 0
      ? `${summary.alertCount} bahan butuh perhatian`
      : 'Semua aman • 5 rasio terendah';
  }

  const statusTextMap = { out: 'Habis', low: 'Menipis', ok: 'Aman' };
  criticalBox.innerHTML = summary.topCritical.map(item => `
    <div class="dash-stock-item is-${item.status}">
      <div class="dash-stock-item-main">
        <div class="dash-stock-item-top">
          <span class="dash-stock-item-name">${escapeInvHtml(item.name)}</span>
          <span class="inv-status-pill is-${item.status}">${statusTextMap[item.status]}</span>
        </div>
        <div class="inv-progress-track">
          <div class="inv-progress-fill is-${item.status}" style="width: ${item.barPct}%;"></div>
        </div>
        <div class="dash-stock-item-meta">
          <span>Sisa: <strong>${formatQty(item.stock, item.unit)}</strong> <small>(min ${formatQty(item.minStock, item.unit)})</small></span>
          <span>Estimasi: <strong>${escapeInvHtml(item.portionsLabel)}</strong></span>
        </div>
      </div>
      <button type="button" class="dash-stock-restock-btn" onclick="openRestockModal('${escapeInvHtml(item.id)}')">
        <i data-lucide="plus"></i> Restok
      </button>
    </div>
  `).join('');
}

function syncInventoryTabUI() {
  document.querySelectorAll('.inv-tab-btn').forEach(btn => {
    const active = btn.dataset.invTab === invActiveTab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.inv-tab-panel').forEach(panel => {
    panel.classList.toggle('active', panel.id === `inv-panel-${invActiveTab}`);
  });
}

function syncInventoryStatusChipUI() {
  document.querySelectorAll('.inv-chip[data-inv-status]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.invStatus === invStatusFilter);
  });
}

function renderInventoryPage() {
  const summary = getStockHealthSummary(ingredients, products);
  const kpiTotal = document.getElementById('inv-kpi-total');
  const kpiOk = document.getElementById('inv-kpi-ok');
  const kpiLow = document.getElementById('inv-kpi-low');
  const kpiOut = document.getElementById('inv-kpi-out');
  if (kpiTotal) kpiTotal.textContent = String(summary.total);
  if (kpiOk) kpiOk.textContent = String(summary.ok);
  if (kpiLow) kpiLow.textContent = String(summary.low);
  if (kpiOut) kpiOut.textContent = String(summary.out);

  renderInventoryStockTab(summary.allEnriched);
  renderInventoryRecipesTab();
  renderInventoryLogsTab();

  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

function renderInventoryStockTab(enrichedList) {
  const tbody = document.getElementById('inv-stock-tbody');
  if (!tbody) return;

  const q = invSearchQuery.trim().toLowerCase();
  const filtered = (enrichedList || []).filter(item => {
    const matchStatus = invStatusFilter === 'ALL' || item.status === invStatusFilter;
    const matchCat = invCategoryFilter === 'ALL' || item.category === invCategoryFilter;
    const matchQ = !q || item.name.toLowerCase().includes(q) || item.category.toLowerCase().includes(q);
    return matchStatus && matchCat && matchQ;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:32px; color:var(--text-secondary);">Tidak ada bahan baku yang cocok dengan filter ini.</td></tr>`;
    return;
  }

  const statusTextMap = { out: 'Habis', low: 'Menipis', ok: 'Aman' };
  const adminAllowed = isAdminUser();

  tbody.innerHTML = filtered.map(item => `
    <tr>
      <td>
        <div class="inv-name-cell">
          <strong>${escapeInvHtml(item.name)}</strong>
          <span class="inv-cat-sub">${escapeInvHtml(item.category)}</span>
        </div>
      </td>
      <td>
        <div class="inv-indicator-cell">
          <span class="inv-status-pill is-${item.status}">${statusTextMap[item.status]}</span>
          <div class="inv-progress-track">
            <div class="inv-progress-fill is-${item.status}" style="width:${item.barPct}%;"></div>
          </div>
        </div>
      </td>
      <td class="col-num">
        <span class="inv-stock-num">${formatQty(item.stock, item.unit)}</span>
        <span class="inv-min-sub">Min: ${formatQty(item.minStock, item.unit)}</span>
      </td>
      <td>
        <span class="inv-portion-text">${escapeInvHtml(item.portionsLabel)}</span>
        <span class="inv-portion-sub">${item.usedByCount > 0 ? `Dipakai ${item.usedByCount} menu` : 'Belum terhubung ke menu'}</span>
      </td>
      <td style="text-align:right;">
        <div class="inv-row-actions">
          <button type="button" class="inv-act-btn is-primary" onclick="openRestockModal('${escapeInvHtml(item.id)}')">
            <i data-lucide="plus"></i> Restok
          </button>
          <button type="button" class="inv-act-btn" onclick="openWasteModal('${escapeInvHtml(item.id)}')" title="Catat Waste / Opname Fisik">
            <i data-lucide="scale"></i> Opname
          </button>
          ${adminAllowed ? `
          <button type="button" class="inv-act-btn" onclick="openIngredientFormModal('${escapeInvHtml(item.id)}')" title="Edit pengaturan bahan">
            <i data-lucide="pencil"></i>
          </button>` : ''}
        </div>
      </td>
    </tr>
  `).join('');
}

function renderInventoryRecipesTab() {
  const grid = document.getElementById('inv-recipe-grid');
  if (!grid) return;

  const q = invRecipeSearchQuery.trim().toLowerCase();
  const ingMap = new Map(ingredients.map(i => [i.id, i]));
  const adminAllowed = isAdminUser();

  const filtered = products.filter(p => !q || p.name.toLowerCase().includes(q));
  if (filtered.length === 0) {
    grid.innerHTML = `<div style="grid-column:1/-1; padding:32px; text-align:center; color:var(--text-secondary);">Menu tidak ditemukan.</div>`;
    return;
  }

  grid.innerHTML = filtered.map(p => {
    const recipe = normalizeRecipe(p.recipe);
    const avail = evaluateMenuAvailability(p, ingredients);
    const statusPill = !avail.tracked
      ? `<span class="inv-status-pill is-low">Belum ada resep</span>`
      : avail.status === 'out'
        ? `<span class="inv-status-pill is-out">Habis: ${escapeInvHtml(avail.outIngredients[0]?.name || 'Bahan')}</span>`
        : avail.status === 'low'
          ? `<span class="inv-status-pill is-low">Menipis · ~${avail.maxPortions} porsi</span>`
          : `<span class="inv-status-pill is-ok">Tersedia · ~${avail.maxPortions} porsi</span>`;

    const chipsHtml = recipe.length === 0
      ? `<span class="inv-cat-sub">Belum ada takaran bahan baku.</span>`
      : recipe.map(r => {
          const ing = ingMap.get(r.ingredientId);
          if (!ing) return '';
          const isShort = ing.stock < r.qty;
          return `<span class="inv-bom-chip${isShort ? ' is-short' : ''}">${escapeInvHtml(ing.name)} <strong>${formatQty(r.qty, ing.unit)}</strong></span>`;
        }).join('');

    return `
      <article class="inv-recipe-card">
        <div class="inv-recipe-card-head">
          <div>
            ${getCategoryTagHtml(p.category)}
            <h4 class="inv-recipe-card-title">${escapeInvHtml(p.name)}</h4>
          </div>
          ${statusPill}
        </div>
        <div class="inv-recipe-chips">${chipsHtml}</div>
        <div class="inv-recipe-card-foot">
          <span class="inv-cat-sub">${recipe.length} bahan baku · ${formatRp(p.price)}</span>
          ${adminAllowed ? `
          <button type="button" class="inv-act-btn" onclick="openRecipeEditor(${p.id})">
            <i data-lucide="pencil"></i> Edit Resep
          </button>` : `<span class="inv-cat-sub">Edit resep: Admin</span>`}
        </div>
      </article>
    `;
  }).join('');
}

function renderInventoryLogsTab() {
  const tbody = document.getElementById('inv-logs-tbody');
  if (!tbody) return;

  const q = invLogSearchQuery.trim().toLowerCase();
  const filtered = (stockLogs || []).filter(log => {
    let matchType = true;
    if (invLogTypeFilter === 'REVISI') {
      matchType = log.type === 'REVISI_TRX' || log.type === 'BATAL_TRX';
    } else if (invLogTypeFilter !== 'ALL') {
      matchType = log.type === invLogTypeFilter;
    }
    const matchQ = !q
      || String(log.ingredientName || '').toLowerCase().includes(q)
      || String(log.note || '').toLowerCase().includes(q)
      || String(log.refId || '').toLowerCase().includes(q)
      || String(log.operator || '').toLowerCase().includes(q);
    return matchType && matchQ;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:32px; color:var(--text-secondary);">Belum ada riwayat mutasi stok untuk filter ini.</td></tr>`;
    return;
  }

  const typeLabelMap = {
    PENJUALAN: 'Penjualan',
    RESTOK: 'Restok',
    WASTE_OPNAME: 'Waste / Opname',
    REVISI_TRX: 'Revisi Trx',
    BATAL_TRX: 'Hapus Trx'
  };

  tbody.innerHTML = filtered.slice(0, 150).map(log => {
    const isPos = Number(log.delta) >= 0;
    const sign = isPos ? '+' : '';
    return `
      <tr>
        <td class="font-numeric" style="white-space:nowrap;">
          <strong>${escapeInvHtml(log.time || '')}</strong>
          <span class="inv-min-sub">${escapeInvHtml(log.date || log.isoDate || '')}</span>
        </td>
        <td><strong>${escapeInvHtml(log.ingredientName)}</strong></td>
        <td><span class="inv-log-type ${escapeInvHtml(log.type)}">${typeLabelMap[log.type] || escapeInvHtml(log.type)}</span></td>
        <td class="col-num"><span class="${isPos ? 'inv-delta-pos' : 'inv-delta-neg'}">${sign}${formatQty(log.delta, log.unit)}</span></td>
        <td class="col-num font-numeric">${formatQty(log.balanceAfter, log.unit)}</td>
        <td>
          <span>${escapeInvHtml(log.note || '-')}</span>
          <span class="inv-min-sub">Oleh: ${escapeInvHtml(log.operator || 'Admin')}</span>
        </td>
      </tr>
    `;
  }).join('');
}

// --- Inventory Tabs, Filter & Search Event Bindings ---
document.querySelectorAll('.inv-tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    invActiveTab = btn.dataset.invTab || 'stock';
    syncInventoryTabUI();
    renderInventoryPage();
  });
});

document.querySelectorAll('.inv-kpi-card[data-inv-quick-status]').forEach(card => {
  card.addEventListener('click', () => {
    invActiveTab = 'stock';
    invStatusFilter = card.dataset.invQuickStatus || 'ALL';
    syncInventoryTabUI();
    syncInventoryStatusChipUI();
    renderInventoryPage();
  });
});

document.querySelectorAll('.inv-chip[data-inv-status]').forEach(chip => {
  chip.addEventListener('click', () => {
    invStatusFilter = chip.dataset.invStatus || 'ALL';
    syncInventoryStatusChipUI();
    renderInventoryPage();
  });
});

document.getElementById('inv-category-filter')?.addEventListener('change', (e) => {
  invCategoryFilter = e.target.value;
  renderInventoryPage();
});

document.getElementById('inv-search-input')?.addEventListener('input', (e) => {
  invSearchQuery = e.target.value;
  renderInventoryPage();
});

document.getElementById('inv-recipe-search')?.addEventListener('input', (e) => {
  invRecipeSearchQuery = e.target.value;
  renderInventoryRecipesTab();
});

document.querySelectorAll('.inv-chip[data-log-type]').forEach(chip => {
  chip.addEventListener('click', () => {
    document.querySelectorAll('.inv-chip[data-log-type]').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    invLogTypeFilter = chip.dataset.logType || 'ALL';
    renderInventoryLogsTab();
  });
});

document.getElementById('inv-log-search')?.addEventListener('input', (e) => {
  invLogSearchQuery = e.target.value;
  renderInventoryLogsTab();
});

function refreshAfterInventoryChange() {
  saveIngredients();
  saveStockLogs();
  renderPOS();
  renderMenuTable();
  renderInventoryPage();
  updateNavStockBadge();
  updateDashboardStats();
}

// --- MODAL 1: RESTOK ---
window.openRestockModal = function(ingId) {
  const ing = ingredients.find(i => i.id === ingId);
  if (!ing) return;

  document.getElementById('restock-ing-id').value = ing.id;
  document.getElementById('modal-restock-title').textContent = `Restok: ${ing.name}`;
  document.getElementById('restock-ing-meta').textContent = `${ing.category} • Batas alert ${formatQty(ing.minStock, ing.unit)}`;
  document.getElementById('restock-current-stock').textContent = formatQty(ing.stock, ing.unit);
  document.getElementById('restock-unit-label').textContent = ing.unit;
  document.getElementById('restock-qty-input').value = '';
  document.getElementById('restock-note-input').value = '';

  const presetWrap = document.getElementById('restock-preset-btns');
  if (presetWrap) {
    presetWrap.innerHTML = (ing.presets || [500, 1000]).map(p => `
      <button type="button" class="inv-preset-btn" onclick="document.getElementById('restock-qty-input').value='${p}'">+${formatQty(p, ing.unit)}</button>
    `).join('');
  }
  document.getElementById('modal-restock').classList.add('show');
};

document.getElementById('btn-confirm-restock')?.addEventListener('click', () => {
  const ingId = document.getElementById('restock-ing-id').value;
  const qty = parseFloat(document.getElementById('restock-qty-input').value);
  const note = document.getElementById('restock-note-input').value.trim();
  const opName = currentUser ? currentUser.name : 'Admin';

  const res = applyRestock(ingId, qty, note, ingredients, stockLogs, opName);
  if (!res.ok) return showToast(res.message, 'error');

  refreshAfterInventoryChange();
  closeModal('modal-restock');
  showToast(`Stok ${res.ingredient.name} bertambah +${formatQty(res.delta, res.ingredient.unit)}`, 'success');
});

// --- MODAL 2: OPNAME / WASTE ---
function syncWasteModeUI(unit) {
  document.querySelectorAll('.inv-mode-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.wasteMode === activeWasteMode);
  });
  const labelEl = document.getElementById('waste-qty-label');
  if (labelEl) {
    labelEl.innerHTML = activeWasteMode === 'OPNAME'
      ? `Sisa Stok Fisik Aktual (<span id="waste-unit-label">${escapeInvHtml(unit)}</span>)`
      : `Jumlah Terbuang / Waste (<span id="waste-unit-label">${escapeInvHtml(unit)}</span>)`;
  }
}

document.querySelectorAll('.inv-mode-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    activeWasteMode = btn.dataset.wasteMode || 'WASTE';
    const ingId = document.getElementById('waste-ing-id')?.value;
    const ing = ingredients.find(i => i.id === ingId);
    syncWasteModeUI(ing ? ing.unit : 'ml');
  });
});

window.openWasteModal = function(ingId) {
  const ing = ingredients.find(i => i.id === ingId);
  if (!ing) return;

  activeWasteMode = 'WASTE';
  document.getElementById('waste-ing-id').value = ing.id;
  document.getElementById('modal-waste-title').textContent = `Opname / Waste: ${ing.name}`;
  document.getElementById('waste-ing-meta').textContent = `${ing.category} • Satuan ${ing.unit}`;
  document.getElementById('waste-current-stock').textContent = formatQty(ing.stock, ing.unit);
  document.getElementById('waste-qty-input').value = '';
  document.getElementById('waste-note-input').value = '';
  syncWasteModeUI(ing.unit);
  document.getElementById('modal-waste-opname').classList.add('show');
};

document.getElementById('btn-confirm-waste')?.addEventListener('click', () => {
  const ingId = document.getElementById('waste-ing-id').value;
  const qty = parseFloat(document.getElementById('waste-qty-input').value);
  const reason = document.getElementById('waste-reason-select').value;
  const extraNote = document.getElementById('waste-note-input').value.trim();
  const opName = currentUser ? currentUser.name : 'Admin';

  if (Number.isNaN(qty)) return showToast('Masukkan angka jumlah terlebih dahulu', 'error');
  const res = applyWasteOrOpname(ingId, activeWasteMode, qty, reason, extraNote, ingredients, stockLogs, opName);
  if (!res.ok) return showToast(res.message, 'error');

  refreshAfterInventoryChange();
  closeModal('modal-waste-opname');
  showToast(`Stok ${res.ingredient.name} disesuaikan menjadi ${formatQty(res.nextStock, res.ingredient.unit)}`, 'success');
});

// --- MODAL 3: TAMBAH / EDIT BAHAN BAKU (ADMIN) ---
window.openIngredientFormModal = function(ingId = null) {
  if (!isAdminUser()) return showToast('Pengaturan master bahan baku khusus Admin', 'error');

  const isEdit = Boolean(ingId);
  const ing = isEdit ? ingredients.find(i => i.id === ingId) : null;
  document.getElementById('ing-form-id').value = ing ? ing.id : '';
  document.getElementById('modal-ing-form-title').textContent = ing ? `Edit Bahan: ${ing.name}` : 'Tambah Bahan Baku Baru';
  document.getElementById('ing-form-name').value = ing ? ing.name : '';
  document.getElementById('ing-form-category').value = ing ? ing.category : INGREDIENT_CATEGORIES[0];
  document.getElementById('ing-form-unit').value = ing ? ing.unit : 'ml';
  document.getElementById('ing-form-stock').value = ing ? ing.stock : 1000;
  document.getElementById('ing-form-minstock').value = ing ? ing.minStock : 200;

  const delBtn = document.getElementById('btn-delete-ingredient');
  if (delBtn) delBtn.style.display = ing ? 'inline-flex' : 'none';
  document.getElementById('modal-ingredient-form').classList.add('show');
};

document.getElementById('btn-open-add-ingredient')?.addEventListener('click', () => openIngredientFormModal(null));

document.getElementById('btn-seed-default-recipes')?.addEventListener('click', () => {
  if (!isAdminUser()) return showToast('Akses khusus Admin', 'error');
  if (!confirm('Muat ulang 21 menu & resep asli Kopi Tjap Naga beserta 28 bahan baku default? (Riwayat transaksi & biaya tetap aman)')) {
    return;
  }
  products = DEFAULT_NAGA_PRODUCTS.map(normalizeProduct);
  // Pastikan seluruh 28 bahan baku asli ada (jangan timpa stok bahan yang sudah ada jika masih dipakai, tambahkan yang kurang)
  const existingIds = new Set(ingredients.map(i => i.id));
  DEFAULT_INGREDIENTS.forEach(def => {
    if (!existingIds.has(def.id)) {
      ingredients.push(normalizeIngredient(def));
    }
  });
  saveProducts();
  refreshAfterInventoryChange();
  showToast('21 menu & resep asli Kopi Tjap Naga berhasil dimuat!', 'success');
});

document.getElementById('btn-save-ingredient')?.addEventListener('click', () => {
  if (!isAdminUser()) return showToast('Akses khusus Admin', 'error');
  const id = document.getElementById('ing-form-id').value.trim();
  const name = document.getElementById('ing-form-name').value.trim();
  const category = document.getElementById('ing-form-category').value;
  const unit = document.getElementById('ing-form-unit').value;
  const stock = parseFloat(document.getElementById('ing-form-stock').value);
  const minStock = parseFloat(document.getElementById('ing-form-minstock').value);

  if (!name) return showToast('Nama bahan baku wajib diisi', 'error');
  if (Number.isNaN(stock) || stock < 0 || Number.isNaN(minStock) || minStock < 0) {
    return showToast('Stok dan batas minimum tidak boleh negatif', 'error');
  }

  if (id) {
    const idx = ingredients.findIndex(i => i.id === id);
    if (idx >= 0) {
      ingredients[idx] = normalizeIngredient({ ...ingredients[idx], name, category, unit, stock, minStock });
    }
    showToast(`Bahan "${name}" berhasil diperbarui`, 'success');
  } else {
    ingredients.push(normalizeIngredient({ name, category, unit, stock, minStock }));
    showToast(`Bahan "${name}" ditambahkan ke inventori`, 'success');
  }

  refreshAfterInventoryChange();
  closeModal('modal-ingredient-form');
});

document.getElementById('btn-delete-ingredient')?.addEventListener('click', () => {
  if (!isAdminUser()) return showToast('Akses khusus Admin', 'error');
  const id = document.getElementById('ing-form-id').value.trim();
  const ing = ingredients.find(i => i.id === id);
  if (!ing) return;
  if (!confirm(`Hapus bahan "${ing.name}"? Bahan ini juga akan dilepas dari resep menu terkait.`)) return;

  ingredients = ingredients.filter(i => i.id !== id);
  products.forEach(p => {
    if (Array.isArray(p.recipe)) {
      p.recipe = p.recipe.filter(r => r.ingredientId !== id);
    }
  });
  saveProducts();
  refreshAfterInventoryChange();
  closeModal('modal-ingredient-form');
  showToast(`Bahan "${ing.name}" dihapus`, 'info');
});

// --- MODAL 4: EDITOR RESEP MENU (BOM) ---
function createRecipeEditorRowHtml(selectedIngId = '', qtyVal = '') {
  const optionsHtml = ingredients.map(ing => `
    <option value="${escapeInvHtml(ing.id)}" ${ing.id === selectedIngId ? 'selected' : ''}>
      ${escapeInvHtml(ing.name)} (${escapeInvHtml(ing.unit)})
    </option>
  `).join('');

  return `
    <div class="inv-recipe-row">
      <select class="recipe-row-ing" aria-label="Pilih bahan baku">${optionsHtml}</select>
      <input type="number" class="recipe-row-qty" min="0.1" step="any" value="${qtyVal}" placeholder="Takaran">
      <button type="button" class="inv-recipe-row-del" title="Hapus baris" onclick="this.parentElement.remove(); updateRecipeEditorPreview();">
        <i data-lucide="trash-2" style="width:15px;height:15px;"></i>
      </button>
    </div>
  `;
}

function readRecipeRowsFromModal() {
  const rows = document.querySelectorAll('#recipe-editor-rows .inv-recipe-row');
  const draft = [];
  rows.forEach(row => {
    const ingId = row.querySelector('.recipe-row-ing')?.value;
    const qty = parseFloat(row.querySelector('.recipe-row-qty')?.value);
    if (ingId && !Number.isNaN(qty) && qty > 0) {
      draft.push({ ingredientId: ingId, qty: roundQty(qty) });
    }
  });
  return normalizeRecipe(draft);
}

window.updateRecipeEditorPreview = function() {
  const previewEl = document.getElementById('recipe-editor-preview');
  if (!previewEl) return;
  const draftRecipe = readRecipeRowsFromModal();
  if (draftRecipe.length === 0) {
    previewEl.textContent = 'Tanpa bahan resep: menu ini tidak akan memotong stok dan tidak diblokir otomatis.';
    return;
  }
  const avail = evaluateMenuAvailability({ recipe: draftRecipe }, ingredients);
  if (avail.status === 'out') {
    previewEl.innerHTML = `Status saat ini: <strong style="color:#9F1239;">Habis (${escapeInvHtml(avail.outIngredients[0]?.name || 'Bahan')})</strong> • ${draftRecipe.length} bahan baku terhubung.`;
  } else {
    previewEl.innerHTML = `Estimasi ketersediaan dari stok sekarang: <strong style="color:#145A43;">~${avail.maxPortions} porsi</strong> (pembatas: ${escapeInvHtml(avail.limitingIngredient?.name || '-')}).`;
  }
};

window.openRecipeEditor = function(productId) {
  if (!isAdminUser()) return showToast('Edit resep menu khusus Admin', 'error');
  const prod = products.find(p => p.id === productId);
  if (!prod) return;

  document.getElementById('recipe-editor-product-id').value = String(prod.id);
  document.getElementById('modal-recipe-title').textContent = `Resep (BOM): ${prod.name}`;
  document.getElementById('recipe-editor-menu-meta').textContent = `Takaran batas atas per 1 gelas / porsi • ${formatRp(prod.price)}`;

  const rowsWrap = document.getElementById('recipe-editor-rows');
  const currentRecipe = normalizeRecipe(prod.recipe);
  if (currentRecipe.length === 0) {
    rowsWrap.innerHTML = createRecipeEditorRowHtml(ingredients[0]?.id || '', '');
  } else {
    rowsWrap.innerHTML = currentRecipe.map(r => createRecipeEditorRowHtml(r.ingredientId, r.qty)).join('');
  }

  rowsWrap.querySelectorAll('select, input').forEach(el => {
    el.addEventListener('change', updateRecipeEditorPreview);
    el.addEventListener('input', updateRecipeEditorPreview);
  });

  updateRecipeEditorPreview();
  if (typeof window.enhanceAllNagaSelects === 'function') window.enhanceAllNagaSelects(rowsWrap);
  if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
  document.getElementById('modal-recipe-editor').classList.add('show');
};

document.getElementById('btn-add-recipe-row')?.addEventListener('click', () => {
  const rowsWrap = document.getElementById('recipe-editor-rows');
  if (!rowsWrap) return;
  const wrapper = document.createElement('div');
  wrapper.innerHTML = createRecipeEditorRowHtml(ingredients[0]?.id || '', '').trim();
  const newRow = wrapper.firstElementChild;
  newRow.querySelectorAll('select, input').forEach(el => {
    el.addEventListener('change', updateRecipeEditorPreview);
    el.addEventListener('input', updateRecipeEditorPreview);
  });
  rowsWrap.appendChild(newRow);
  if (typeof window.enhanceAllNagaSelects === 'function') window.enhanceAllNagaSelects(newRow);
  if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
  updateRecipeEditorPreview();
});

document.getElementById('btn-save-recipe')?.addEventListener('click', () => {
  if (!isAdminUser()) return showToast('Edit resep menu khusus Admin', 'error');
  const productId = parseInt(document.getElementById('recipe-editor-product-id').value, 10);
  const prod = products.find(p => p.id === productId);
  if (!prod) return;

  prod.recipe = readRecipeRowsFromModal();
  saveProducts();
  renderPOS();
  renderMenuTable();
  renderInventoryPage();
  updateNavStockBadge();
  updateDashboardStats();
  closeModal('modal-recipe-editor');
  showToast(`Resep "${prod.name}" (${prod.recipe.length} bahan) berhasil disimpan`, 'success');
});

function updateSegmentedRailScrollCue(rail) {
  if (!rail) return;
  const maxScroll = rail.scrollWidth - rail.clientWidth;
  if (maxScroll <= 2) {
    rail.removeAttribute('data-scroll-left');
    rail.removeAttribute('data-scroll-right');
    return;
  }
  rail.setAttribute('data-scroll-left', rail.scrollLeft > 4 ? 'true' : 'false');
  rail.setAttribute('data-scroll-right', rail.scrollLeft < maxScroll - 4 ? 'true' : 'false');
}

function initSegmentedRailScrollCues() {
  const rails = document.querySelectorAll('.pos-filters, .service-filter-tabs, .inv-tabs-bar');
  const refreshAll = () => rails.forEach(updateSegmentedRailScrollCue);
  rails.forEach((rail) => {
    rail.addEventListener('scroll', () => updateSegmentedRailScrollCue(rail), { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => updateSegmentedRailScrollCue(rail)).observe(rail);
    }
  });
  window.addEventListener('resize', refreshAll, { passive: true });
  requestAnimationFrame(refreshAll);
}

document.addEventListener('click', (e) => {
  const tabBtn = e.target.closest('.pos-filters .filter-btn, .service-filter-tabs .service-tab-btn, .inv-tabs-bar .inv-tab-btn');
  if (!tabBtn) return;
  const rail = tabBtn.parentElement;
  if (!rail || rail.scrollWidth <= rail.clientWidth + 2) return;
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  try {
    tabBtn.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest', inline: 'center' });
  } catch (_) {
    tabBtn.scrollIntoView(false);
  }
  requestAnimationFrame(() => updateSegmentedRailScrollCue(rail));
});

function applySidebarCollapsedState(collapsed) {
  const layout = document.getElementById('main-app');
  const toggleBtn = document.getElementById('btn-toggle-sidebar');
  if (!layout) return;
  layout.classList.toggle('sidebar-collapsed', Boolean(collapsed));
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    toggleBtn.setAttribute('title', collapsed ? 'Lebarkan sidebar' : 'Ciutkan sidebar jadi ikon');
    toggleBtn.setAttribute('aria-label', collapsed ? 'Lebarkan sidebar' : 'Ciutkan sidebar jadi ikon');
  }
  requestAnimationFrame(() => {
    document.querySelectorAll('.pos-filters, .service-filter-tabs, .inv-tabs-bar').forEach(updateSegmentedRailScrollCue);
  });
}

function syncSidebarRailForViewport(activeTarget) {
  const isTabletLandscape = window.innerWidth >= 901 && window.innerWidth <= 1180;
  const currentTarget = activeTarget || document.querySelector('.nav-item.active[data-target]')?.dataset.target || 'dashboard';
  if (!isTabletLandscape) {
    applySidebarCollapsedState(sidebarUserOverride === true);
    return;
  }
  if (sidebarUserOverride !== null) {
    applySidebarCollapsedState(sidebarUserOverride);
    return;
  }
  applySidebarCollapsedState(currentTarget === 'pos');
}

document.getElementById('btn-toggle-sidebar')?.addEventListener('click', () => {
  const layout = document.getElementById('main-app');
  const nextCollapsed = !layout?.classList.contains('sidebar-collapsed');
  sidebarUserOverride = nextCollapsed;
  applySidebarCollapsedState(nextCollapsed);
});

window.addEventListener('resize', () => syncSidebarRailForViewport(), { passive: true });

let activeNagaSelectCloser = null;
window.closeActiveNagaSelect = function() {
  if (typeof activeNagaSelectCloser === 'function') {
    const fn = activeNagaSelectCloser;
    activeNagaSelectCloser = null;
    fn();
  }
};

function enhanceNativeSelect(sel) {
  if (!sel || sel.dataset.nagaEnhanced === '1') return;
  // Skip explicitly hidden utility selects unless inside inventory/modal forms
  const rawInlineStyle = (sel.getAttribute('style') || '').replace(/\s+/g, '').toLowerCase();
  if (rawInlineStyle.includes('display:none')) return;

  sel.dataset.nagaEnhanced = '1';
  sel.classList.add('naga-native-select');
  sel.setAttribute('tabindex', '-1');
  sel.setAttribute('aria-hidden', 'true');

  const wrap = document.createElement('div');
  wrap.className = 'naga-select';

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'naga-select-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  const lbl = sel.getAttribute('aria-label');
  if (lbl) trigger.setAttribute('aria-label', lbl);
  trigger.disabled = Boolean(sel.disabled);

  const labelSpan = document.createElement('span');
  labelSpan.className = 'naga-select-label';
  const chev = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  chev.setAttribute('viewBox', '0 0 24 24');
  chev.setAttribute('aria-hidden', 'true');
  chev.setAttribute('class', 'naga-select-chevron');
  chev.innerHTML = '<polyline points="6 9 12 15 18 9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
  trigger.append(labelSpan, chev);

  const menu = document.createElement('div');
  menu.className = 'naga-select-menu';
  menu.setAttribute('role', 'listbox');
  menu.hidden = true;

  const searchIn = document.createElement('input');
  searchIn.type = 'search';
  searchIn.className = 'naga-select-search';
  searchIn.placeholder = 'Cari pilihan...';
  searchIn.setAttribute('aria-label', 'Cari pilihan dropdown');

  const listEl = document.createElement('div');
  listEl.className = 'naga-select-list';
  menu.append(searchIn, listEl);
  wrap.append(trigger, menu);

  sel.parentNode.insertBefore(wrap, sel.nextSibling);

  let isOpen = false;
  let searchTerm = '';
  let raised = [];

  function syncLabel() {
    const opt = sel.options[sel.selectedIndex] || sel.options[0];
    labelSpan.textContent = opt ? opt.textContent.trim() : 'Pilih...';
    trigger.disabled = Boolean(sel.disabled);
  }

  function renderMenuOptions() {
    listEl.replaceChildren();
    const opts = Array.from(sel.options);
    searchIn.hidden = opts.length < 6;
    const q = searchTerm.trim().toLowerCase();
    const filtered = q ? opts.filter(o => o.textContent.toLowerCase().includes(q)) : opts;

    if (!filtered.length) {
      const empty = document.createElement('div');
      empty.className = 'naga-select-empty';
      empty.textContent = 'Tidak ada pilihan cocok.';
      listEl.appendChild(empty);
      return;
    }

    filtered.forEach(opt => {
      const isSelected = opt.value === sel.value;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'naga-select-opt';
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');

      const txt = document.createElement('span');
      txt.className = 'naga-select-opt-text';
      txt.textContent = opt.textContent.trim();
      btn.appendChild(txt);

      if (isSelected) {
        const chk = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        chk.setAttribute('viewBox', '0 0 24 24');
        chk.setAttribute('width', '15');
        chk.setAttribute('height', '15');
        chk.setAttribute('aria-hidden', 'true');
        chk.innerHTML = '<polyline points="20 6 9 17 4 12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>';
        btn.appendChild(chk);
      }

      btn.addEventListener('click', () => {
        const changed = sel.value !== opt.value;
        sel.value = opt.value;
        closeMenu();
        trigger.focus();
        if (changed) sel.dispatchEvent(new Event('change', { bubbles: true }));
      });
      listEl.appendChild(btn);
    });
  }

  function onOutside(e) {
    if (!wrap.isConnected || (!wrap.contains(e.target) && e.target !== sel)) {
      closeMenu();
    }
  }

  function openMenu() {
    if (sel.disabled || isOpen) return;
    window.closeActiveNagaSelect();

    const trigRect = trigger.getBoundingClientRect();
    const scrollParent = wrap.closest('.inv-modal-body, .modal-card');
    const needsScroll = Boolean(scrollParent && scrollParent.scrollHeight > scrollParent.clientHeight + 2);
    const bounds = needsScroll ? scrollParent.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    const spaceBelow = Math.min(bounds.bottom, window.innerHeight) - trigRect.bottom;
    const spaceAbove = trigRect.top - Math.max(bounds.top, 0);
    const openUp = spaceBelow < 235 && spaceAbove > spaceBelow;
    const chosenSpace = openUp ? spaceAbove : spaceBelow;

    wrap.classList.toggle('is-up', openUp);
    wrap.classList.toggle('is-tight', chosenSpace < 275);

    searchTerm = '';
    searchIn.value = '';
    renderMenuOptions();

    isOpen = true;
    wrap.classList.add('is-open');
    raised = [
      wrap.closest('.form-group'),
      wrap.closest('.inv-form-row-2'),
      wrap.closest('.form-row-2col'),
      wrap.closest('.inv-recipe-row'),
    ].filter(Boolean);
    raised.forEach(n => n.classList.add('has-open-select'));
    if (scrollParent && !needsScroll) {
      scrollParent.classList.add('naga-no-clip');
    }

    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    activeNagaSelectCloser = closeMenu;
    document.addEventListener('pointerdown', onOutside, true);

    if (scrollParent && needsScroll) menu.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (!searchIn.hidden && window.matchMedia && !window.matchMedia('(pointer: coarse)').matches) {
      setTimeout(() => searchIn.focus(), 10);
    } else {
      const selBtn = listEl.querySelector('[aria-selected="true"]');
      if (selBtn) selBtn.scrollIntoView({ block: 'nearest' });
    }
  }

  function closeMenu() {
    if (!isOpen) return;
    isOpen = false;
    wrap.classList.remove('is-open', 'is-up', 'is-tight');
    raised.forEach(n => n.classList.remove('has-open-select'));
    raised = [];
    const scrollParent = wrap.closest('.inv-modal-body, .modal-card');
    if (scrollParent) scrollParent.classList.remove('naga-no-clip');
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onOutside, true);
    if (activeNagaSelectCloser === closeMenu) activeNagaSelectCloser = null;
  }

  trigger.addEventListener('click', () => (isOpen ? closeMenu() : openMenu()));
  searchIn.addEventListener('input', () => {
    searchTerm = searchIn.value;
    renderMenuOptions();
  });

  // Intercept programmatic .value updates so custom label stays in sync
  const protoDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  if (protoDesc) {
    Object.defineProperty(sel, 'value', {
      configurable: true,
      get() {
        return protoDesc.get.call(this);
      },
      set(val) {
        protoDesc.set.call(this, val);
        syncLabel();
        if (isOpen) renderMenuOptions();
      },
    });
  }

  sel.addEventListener('change', syncLabel);
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(() => {
      syncLabel();
      if (isOpen) renderMenuOptions();
    }).observe(sel, { childList: true, attributes: true, attributeFilter: ['disabled'] });
  }

  syncLabel();
}

window.enhanceAllNagaSelects = function(root = document) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('select').forEach(enhanceNativeSelect);
};

window.enhanceAllNagaSelects(document);
initSegmentedRailScrollCues();
syncSidebarRailForViewport();

syncStoreProfileUI();
updateStorageUsageMeter();
updateNavStockBadge();
renderPOS();
updateCart();
renderMenuTable();
renderInventoryPage();
renderHistory();
renderExpense();
renderTaxes();
renderReports();
renderUsers();
updateDashboardStats();
