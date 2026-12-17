// ============================================================================
// Kopi Tjap Naga POS — Inventory, Recipe (BOM), & Stock Guard Engine
// 100% Offline Pure ES Module (Zero external dependencies, Safari 15 safe)
// ============================================================================

export const STOCK_LOG_MAX = 500;

export const INGREDIENT_CATEGORIES = [
  'Biji Kopi',
  'Susu & Krim',
  'Bubuk & Pemanis',
  'Sirup, Puree & Jus',
  'Herbal & Garnish'
];

export const WASTE_REASONS = [
  'Dial-in Espresso / Kalibrasi',
  'Tumpah / Salah Buat',
  'Basi / Kedaluwarsa',
  'Selisih Opname Fisik',
  'Konsumsi Internal / Tester'
];

// 28 Bahan Baku Asli Kopi Tjap Naga (termasuk 2 merek Whip Cream terpisah)
export const DEFAULT_INGREDIENTS = [
  // Biji Kopi (3)
  { id: 'ing_kopi_harimau', name: 'Kopi Harimau', category: 'Biji Kopi', unit: 'g', stock: 1000, minStock: 200, presets: [250, 500, 1000] },
  { id: 'ing_kopi_shaka', name: 'Kopi Shaka', category: 'Biji Kopi', unit: 'g', stock: 1000, minStock: 200, presets: [250, 500, 1000] },
  { id: 'ing_kopi_reyhan', name: 'Kopi Reyhan', category: 'Biji Kopi', unit: 'g', stock: 1000, minStock: 200, presets: [250, 500, 1000] },

  // Susu & Krim (7)
  { id: 'ing_uht', name: 'Susu UHT', category: 'Susu & Krim', unit: 'ml', stock: 4000, minStock: 1000, presets: [1000, 2000, 4000] },
  { id: 'ing_susu_destilasi', name: 'Susu Destilasi', category: 'Susu & Krim', unit: 'ml', stock: 1000, minStock: 300, presets: [500, 1000] },
  { id: 'ing_krimer', name: 'Krimer', category: 'Susu & Krim', unit: 'g', stock: 1000, minStock: 200, presets: [500, 1000] },
  { id: 'ing_dancow', name: 'Dancow', category: 'Susu & Krim', unit: 'g', stock: 500, minStock: 100, presets: [200, 500] },
  { id: 'ing_skm', name: 'SKM (Susu Kental Manis)', category: 'Susu & Krim', unit: 'ml', stock: 1000, minStock: 200, presets: [370, 1000] },
  { id: 'ing_wp_cair', name: 'Whip Cream Cair (Dirty & Montblack)', category: 'Susu & Krim', unit: 'ml', stock: 1000, minStock: 200, presets: [500, 1000] },
  { id: 'ing_wp_bubuk', name: 'Whip Cream Bubuk (Caramel & Butter)', category: 'Susu & Krim', unit: 'g', stock: 500, minStock: 100, presets: [250, 500] },

  // Bubuk & Pemanis (4)
  { id: 'ing_matcha', name: 'Bubuk Matcha', category: 'Bubuk & Pemanis', unit: 'g', stock: 500, minStock: 100, presets: [250, 500] },
  { id: 'ing_coklat', name: 'Bubuk Coklat', category: 'Bubuk & Pemanis', unit: 'g', stock: 500, minStock: 100, presets: [250, 500] },
  { id: 'ing_gula_aren', name: 'Gula Aren Cair', category: 'Bubuk & Pemanis', unit: 'ml', stock: 1000, minStock: 200, presets: [500, 1000] },
  { id: 'ing_gula_cair', name: 'Gula Cair', category: 'Bubuk & Pemanis', unit: 'ml', stock: 1000, minStock: 250, presets: [500, 1000] },

  // Sirup, Puree & Jus (9)
  { id: 'ing_strawberry', name: 'Strawberry Puree', category: 'Sirup, Puree & Jus', unit: 'ml', stock: 1000, minStock: 200, presets: [500, 1000] },
  { id: 'ing_mint', name: 'Sirup Mint', category: 'Sirup, Puree & Jus', unit: 'ml', stock: 750, minStock: 150, presets: [500, 750] },
  { id: 'ing_chi_peach', name: 'Chi Peach', category: 'Sirup, Puree & Jus', unit: 'ml', stock: 1000, minStock: 300, presets: [500, 1000] },
  { id: 'ing_butterscotch', name: 'Sirup Butterscotch', category: 'Sirup, Puree & Jus', unit: 'ml', stock: 750, minStock: 150, presets: [500, 750] },
  { id: 'ing_caramel', name: 'Sirup Caramel', category: 'Sirup, Puree & Jus', unit: 'ml', stock: 750, minStock: 150, presets: [500, 750] },
  { id: 'ing_lecy', name: 'Sirup Lecy', category: 'Sirup, Puree & Jus', unit: 'ml', stock: 750, minStock: 150, presets: [500, 750] },
  { id: 'ing_cranberry', name: 'Jus Cranberry', category: 'Sirup, Puree & Jus', unit: 'ml', stock: 1000, minStock: 250, presets: [500, 1000] },
  { id: 'ing_orange_jus', name: 'Orange Jus', category: 'Sirup, Puree & Jus', unit: 'ml', stock: 1000, minStock: 280, presets: [500, 1000] },
  { id: 'ing_lemon_cair', name: 'Lemon Cair', category: 'Sirup, Puree & Jus', unit: 'ml', stock: 500, minStock: 100, presets: [250, 500] },

  // Herbal & Garnish (5)
  { id: 'ing_telang', name: 'Ekstrak Telang', category: 'Herbal & Garnish', unit: 'ml', stock: 1000, minStock: 200, presets: [500, 1000] },
  { id: 'ing_kunyit_asam', name: 'Kunyit Asam', category: 'Herbal & Garnish', unit: 'ml', stock: 1500, minStock: 480, presets: [1000, 1500] },
  { id: 'ing_lemon_sereh', name: 'Lemon Sereh', category: 'Herbal & Garnish', unit: 'ml', stock: 1500, minStock: 420, presets: [1000, 1500] },
  { id: 'ing_rosella', name: 'Rosella', category: 'Herbal & Garnish', unit: 'ml', stock: 1000, minStock: 200, presets: [500, 1000] },
  { id: 'ing_dry_lemon', name: 'Dry Lemon', category: 'Herbal & Garnish', unit: 'pcs', stock: 50, minStock: 10, presets: [10, 25, 50] }
];

// 21 Menu Asli Kopi Tjap Naga dengan Takaran Batas Atas (Upper-Bound)
export const DEFAULT_NAGA_PRODUCTS = [
  {
    id: 1, name: 'Naga', price: 20000, costPrice: 8000, category: 'KOPI',
    recipe: [
      { ingredientId: 'ing_kopi_shaka', qty: 8 },
      { ingredientId: 'ing_krimer', qty: 15 },
      { ingredientId: 'ing_uht', qty: 70 },
      { ingredientId: 'ing_gula_aren', qty: 13 }
    ]
  },
  {
    id: 2, name: 'Kanan', price: 20000, costPrice: 8000, category: 'KOPI',
    recipe: [
      { ingredientId: 'ing_kopi_reyhan', qty: 8 },
      { ingredientId: 'ing_krimer', qty: 15 },
      { ingredientId: 'ing_uht', qty: 70 },
      { ingredientId: 'ing_gula_aren', qty: 13 }
    ]
  },
  {
    id: 3, name: 'Kiri', price: 22000, costPrice: 9000, category: 'KOPI',
    recipe: [
      { ingredientId: 'ing_kopi_reyhan', qty: 8 },
      { ingredientId: 'ing_krimer', qty: 15 },
      { ingredientId: 'ing_dancow', qty: 5 },
      { ingredientId: 'ing_uht', qty: 70 },
      { ingredientId: 'ing_gula_aren', qty: 13 }
    ]
  },
  {
    id: 4, name: 'Butterscotch', price: 24000, costPrice: 10500, category: 'KOPI',
    recipe: [
      { ingredientId: 'ing_kopi_reyhan', qty: 8 },
      { ingredientId: 'ing_krimer', qty: 15 },
      { ingredientId: 'ing_butterscotch', qty: 15 },
      { ingredientId: 'ing_gula_cair', qty: 10 },
      { ingredientId: 'ing_uht', qty: 60 },
      { ingredientId: 'ing_wp_bubuk', qty: 10 }
    ]
  },
  {
    id: 5, name: 'Caramel', price: 24000, costPrice: 10500, category: 'KOPI',
    recipe: [
      { ingredientId: 'ing_kopi_reyhan', qty: 8 },
      { ingredientId: 'ing_krimer', qty: 15 },
      { ingredientId: 'ing_caramel', qty: 15 },
      { ingredientId: 'ing_gula_cair', qty: 10 },
      { ingredientId: 'ing_uht', qty: 60 },
      { ingredientId: 'ing_wp_bubuk', qty: 10 }
    ]
  },
  {
    id: 6, name: 'Dirty Latte', price: 26000, costPrice: 11500, category: 'KOPI',
    recipe: [
      { ingredientId: 'ing_susu_destilasi', qty: 100 },
      { ingredientId: 'ing_wp_cair', qty: 20 },
      { ingredientId: 'ing_kopi_harimau', qty: 17 }
    ]
  },
  {
    id: 7, name: 'Magic', price: 25000, costPrice: 10500, category: 'KOPI',
    recipe: [
      { ingredientId: 'ing_kopi_harimau', qty: 17 },
      { ingredientId: 'ing_uht', qty: 140 }
    ]
  },
  {
    id: 8, name: 'Latte', price: 23000, costPrice: 9500, category: 'KOPI',
    recipe: [
      { ingredientId: 'ing_kopi_harimau', qty: 9 },
      { ingredientId: 'ing_uht', qty: 140 }
    ]
  },
  {
    id: 9, name: 'Americano Harimau (Macan Tumbang)', price: 20000, costPrice: 7000, category: 'KOPI',
    recipe: [
      { ingredientId: 'ing_kopi_harimau', qty: 17 }
    ]
  },
  {
    id: 10, name: 'Americano Robusta', price: 18000, costPrice: 5500, category: 'KOPI',
    recipe: [
      { ingredientId: 'ing_kopi_reyhan', qty: 8 }
    ]
  },
  {
    id: 11, name: 'Berry Cano (Berry Drift)', price: 25000, costPrice: 10000, category: 'KOPI',
    recipe: [
      { ingredientId: 'ing_kopi_reyhan', qty: 8 },
      { ingredientId: 'ing_cranberry', qty: 50 },
      { ingredientId: 'ing_strawberry', qty: 15 }
    ]
  },
  {
    id: 12, name: 'Lecy Americano', price: 24000, costPrice: 9500, category: 'KOPI',
    recipe: [
      { ingredientId: 'ing_kopi_shaka', qty: 9 },
      { ingredientId: 'ing_lecy', qty: 15 },
      { ingredientId: 'ing_butterscotch', qty: 10 },
      { ingredientId: 'ing_lemon_cair', qty: 5 }
    ]
  },
  {
    id: 13, name: 'Montblack', price: 27000, costPrice: 11500, category: 'KOPI',
    recipe: [
      { ingredientId: 'ing_kopi_shaka', qty: 9 },
      { ingredientId: 'ing_orange_jus', qty: 70 },
      { ingredientId: 'ing_wp_cair', qty: 20 },
      { ingredientId: 'ing_caramel', qty: 10 }
    ]
  },
  {
    id: 14, name: 'Matcha', price: 24000, costPrice: 10000, category: 'NON_KOPI',
    recipe: [
      { ingredientId: 'ing_matcha', qty: 15 },
      { ingredientId: 'ing_skm', qty: 10 },
      { ingredientId: 'ing_uht', qty: 70 }
    ]
  },
  {
    id: 15, name: 'Matcha Berry', price: 26000, costPrice: 11500, category: 'NON_KOPI',
    recipe: [
      { ingredientId: 'ing_matcha', qty: 15 },
      { ingredientId: 'ing_skm', qty: 10 },
      { ingredientId: 'ing_uht', qty: 70 },
      { ingredientId: 'ing_strawberry', qty: 15 }
    ]
  },
  {
    id: 16, name: 'Coklat', price: 22000, costPrice: 9000, category: 'NON_KOPI',
    recipe: [
      { ingredientId: 'ing_coklat', qty: 15 },
      { ingredientId: 'ing_skm', qty: 10 },
      { ingredientId: 'ing_uht', qty: 70 }
    ]
  },
  {
    id: 17, name: 'Coklat Caramel', price: 25000, costPrice: 11000, category: 'NON_KOPI',
    recipe: [
      { ingredientId: 'ing_coklat', qty: 13 },
      { ingredientId: 'ing_caramel', qty: 15 },
      { ingredientId: 'ing_skm', qty: 10 },
      { ingredientId: 'ing_wp_bubuk', qty: 10 },
      { ingredientId: 'ing_uht', qty: 70 }
    ]
  },
  {
    id: 18, name: 'Telang Berry', price: 24000, costPrice: 9500, category: 'NON_KOPI',
    recipe: [
      { ingredientId: 'ing_strawberry', qty: 15 },
      { ingredientId: 'ing_mint', qty: 10 },
      { ingredientId: 'ing_chi_peach', qty: 100 },
      { ingredientId: 'ing_telang', qty: 50 },
      { ingredientId: 'ing_dry_lemon', qty: 1 }
    ]
  },
  {
    id: 19, name: 'Kunyit Asam', price: 20000, costPrice: 7500, category: 'NON_KOPI',
    recipe: [
      { ingredientId: 'ing_kunyit_asam', qty: 160 },
      { ingredientId: 'ing_gula_cair', qty: 30 },
      { ingredientId: 'ing_dry_lemon', qty: 1 }
    ]
  },
  {
    id: 20, name: 'Lemon Sereh', price: 20000, costPrice: 7500, category: 'NON_KOPI',
    recipe: [
      { ingredientId: 'ing_lemon_sereh', qty: 140 },
      { ingredientId: 'ing_gula_cair', qty: 30 },
      { ingredientId: 'ing_dry_lemon', qty: 1 },
      { ingredientId: 'ing_rosella', qty: 30 }
    ]
  },
  {
    id: 21, name: 'Caramel Hot Latte', price: 26000, costPrice: 11500, category: 'KOPI',
    recipe: [
      { ingredientId: 'ing_kopi_harimau', qty: 9 },
      { ingredientId: 'ing_uht', qty: 140 },
      { ingredientId: 'ing_caramel', qty: 15 },
      { ingredientId: 'ing_wp_bubuk', qty: 10 }
    ]
  }
];

export function roundQty(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function formatQty(val, unit = '') {
  const rounded = roundQty(val);
  const formatted = Number.isInteger(rounded)
    ? rounded.toLocaleString('id-ID')
    : rounded.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  return unit ? `${formatted} ${unit}` : formatted;
}

export function normalizeIngredient(ing) {
  const unit = ['g', 'ml', 'pcs'].includes(String(ing?.unit || '').toLowerCase())
    ? String(ing.unit).toLowerCase()
    : 'ml';
  const defaultPresets = unit === 'pcs' ? [10, 25, 50] : (unit === 'g' ? [250, 500, 1000] : [500, 1000]);
  return {
    id: String(ing?.id || `ing_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
    name: String(ing?.name || 'Bahan Tanpa Nama').trim(),
    category: INGREDIENT_CATEGORIES.includes(ing?.category) ? ing.category : 'Sirup, Puree & Jus',
    unit,
    stock: Math.max(0, roundQty(ing?.stock ?? 0)),
    minStock: Math.max(0, roundQty(ing?.minStock ?? 0)),
    presets: Array.isArray(ing?.presets) && ing.presets.length > 0 ? ing.presets : defaultPresets
  };
}

export function normalizeRecipe(recipe) {
  if (!Array.isArray(recipe)) return [];
  const merged = new Map();
  recipe.forEach(item => {
    if (!item || !item.ingredientId) return;
    const qty = roundQty(item.qty);
    if (qty <= 0) return;
    const prev = merged.get(item.ingredientId) || 0;
    merged.set(item.ingredientId, roundQty(prev + qty));
  });
  return Array.from(merged.entries()).map(([ingredientId, qty]) => ({ ingredientId, qty }));
}

export function getIngredientStatus(ing) {
  const stock = roundQty(ing?.stock ?? 0);
  const minStock = roundQty(ing?.minStock ?? 0);
  if (stock <= 0) return 'out';
  if (stock <= minStock) return 'low';
  return 'ok';
}

export function buildIngredientMap(ingredients) {
  const map = new Map();
  (ingredients || []).forEach(ing => map.set(ing.id, ing));
  return map;
}

/**
 * Hitung total kebutuhan bahan baku dari daftar item pesanan/keranjang.
 * Menggunakan resep produk terkini (atau fallback ke snapshot recipe pada item).
 */
export function calculateItemsIngredientUsage(items, products) {
  const usage = new Map();
  const productById = new Map((products || []).map(p => [p.id, p]));
  const productByName = new Map((products || []).map(p => [String(p.name || '').toLowerCase(), p]));

  (items || []).forEach(item => {
    const qty = Math.max(0, Number(item?.qty) || 0);
    if (qty <= 0) return;
    const prod = productById.get(item.id) || productByName.get(String(item.name || '').toLowerCase());
    const recipe = normalizeRecipe(prod?.recipe || item?.recipe || []);
    recipe.forEach(r => {
      const prev = usage.get(r.ingredientId) || 0;
      usage.set(r.ingredientId, roundQty(prev + r.qty * qty));
    });
  });

  return usage;
}

/**
 * Evaluasi ketersediaan 1 menu di POS (2-Level Stock Guard).
 * Jika activeCart diisi, memperhitungkan bahan yang sudah terpakai oleh item lain di keranjang aktif.
 */
export function evaluateMenuAvailability(product, ingredients, activeCart = [], products = []) {
  const recipe = normalizeRecipe(product?.recipe);
  if (recipe.length === 0) {
    return {
      tracked: false,
      status: 'ok',
      maxPortions: null,
      limitingIngredient: null,
      outIngredients: [],
      lowIngredients: []
    };
  }

  const ingMap = buildIngredientMap(ingredients);
  const cartUsage = activeCart.length > 0 ? calculateItemsIngredientUsage(activeCart, products) : new Map();

  let maxPortions = Infinity;
  let limitingIngredient = null;
  const outIngredients = [];
  const lowIngredients = [];

  recipe.forEach(r => {
    const ing = ingMap.get(r.ingredientId);
    if (!ing) return;
    const usedInCart = cartUsage.get(r.ingredientId) || 0;
    const available = Math.max(0, roundQty(ing.stock - usedInCart));
    const portions = r.qty > 0 ? Math.floor((available + 0.0001) / r.qty) : 9999;

    if (portions < maxPortions) {
      maxPortions = portions;
      limitingIngredient = ing;
    }

    if (portions < 1) {
      outIngredients.push({
        id: ing.id,
        name: ing.name,
        available,
        required: r.qty,
        unit: ing.unit
      });
    } else if (ing.stock <= ing.minStock || available <= ing.minStock || portions <= 3) {
      lowIngredients.push({
        id: ing.id,
        name: ing.name,
        available,
        portions,
        unit: ing.unit
      });
    }
  });

  if (maxPortions === Infinity) maxPortions = null;

  let status = 'ok';
  if (outIngredients.length > 0) status = 'out';
  else if (lowIngredients.length > 0) status = 'low';

  return {
    tracked: true,
    status,
    maxPortions,
    limitingIngredient,
    outIngredients,
    lowIngredients
  };
}

/**
 * Validasi lintas-keranjang sebelum menambah item atau mengubah qty di POS Cart.
 */
export function validateCartChange(cart, targetProductId, desiredQty, products, ingredients) {
  const targetProd = (products || []).find(p => p.id === targetProductId);
  if (!targetProd) return { ok: true };
  if (desiredQty <= 0) return { ok: true };

  // Simulasikan keranjang baru
  const simulated = [];
  let found = false;
  (cart || []).forEach(c => {
    if (c.id === targetProductId) {
      simulated.push({ ...c, qty: desiredQty });
      found = true;
    } else {
      simulated.push({ ...c });
    }
  });
  if (!found) {
    simulated.push({ ...targetProd, qty: desiredQty });
  }

  const totalUsage = calculateItemsIngredientUsage(simulated, products);
  const ingMap = buildIngredientMap(ingredients);

  for (const [ingId, reqQty] of totalUsage.entries()) {
    const ing = ingMap.get(ingId);
    if (!ing) continue;
    if (reqQty > ing.stock + 0.0001) {
      return {
        ok: false,
        ingredient: ing,
        required: reqQty,
        available: ing.stock,
        message: `Stok ${ing.name} tidak cukup (tersisa ${formatQty(ing.stock, ing.unit)}, butuh ${formatQty(reqQty, ing.unit)} di keranjang)`
      };
    }
  }

  return { ok: true };
}

/**
 * Validasi seluruh keranjang tepat sebelum checkout disimpan.
 */
export function validateEntireCart(cart, products, ingredients) {
  const totalUsage = calculateItemsIngredientUsage(cart, products);
  const ingMap = buildIngredientMap(ingredients);

  for (const [ingId, reqQty] of totalUsage.entries()) {
    const ing = ingMap.get(ingId);
    if (!ing) continue;
    if (reqQty > ing.stock + 0.0001) {
      return {
        ok: false,
        ingredient: ing,
        required: reqQty,
        available: ing.stock,
        message: `Checkout dibatalkan: stok ${ing.name} kurang (${formatQty(ing.stock, ing.unit)} tersedia, butuh ${formatQty(reqQty, ing.unit)})`
      };
    }
  }
  return { ok: true };
}

/**
 * Hitung estimasi sisa porsi untuk satu bahan baku berdasarkan semua resep yang memakainya.
 */
export function estimateIngredientPortions(ing, products) {
  const dosages = [];
  (products || []).forEach(p => {
    const recipe = normalizeRecipe(p.recipe);
    const match = recipe.find(r => r.ingredientId === ing.id);
    if (match && match.qty > 0) {
      dosages.push({ menuName: p.name, qty: match.qty });
    }
  });

  if (dosages.length === 0) {
    return {
      usedByCount: 0,
      minPortions: null,
      maxPortions: null,
      label: 'Belum dipakai resep'
    };
  }

  const stock = Math.max(0, roundQty(ing.stock));
  const qtys = dosages.map(d => d.qty);
  const maxDose = Math.max(...qtys);
  const minDose = Math.min(...qtys);
  const minPortions = Math.floor((stock + 0.0001) / maxDose);
  const maxPortions = Math.floor((stock + 0.0001) / minDose);

  let label;
  if (maxPortions <= 0) {
    label = '0 porsi (Habis)';
  } else if (minPortions === maxPortions) {
    label = `~${minPortions} porsi`;
  } else {
    label = `~${minPortions}–${maxPortions} porsi`;
  }

  return {
    usedByCount: dosages.length,
    minPortions,
    maxPortions,
    label
  };
}

/**
 * Agregasi data untuk Kartu Dashboard Donut Monitor Stok.
 */
export function getStockHealthSummary(ingredients, products) {
  const list = (ingredients || []).map(ing => {
    const status = getIngredientStatus(ing);
    const est = estimateIngredientPortions(ing, products);
    const ratio = ing.minStock > 0 ? (ing.stock / ing.minStock) : (ing.stock > 0 ? 2 : 0);
    // Progress visual: 100% jika stok >= 2x minStock (atau >= 100 bila minStock=0)
    const visualMax = ing.minStock > 0 ? ing.minStock * 2 : Math.max(100, ing.stock || 100);
    const barPct = Math.min(100, Math.max(0, Math.round((ing.stock / visualMax) * 100)));
    return {
      ...ing,
      status,
      ratio,
      barPct,
      portionsLabel: est.label,
      minPortions: est.minPortions,
      usedByCount: est.usedByCount
    };
  });

  const total = list.length;
  const ok = list.filter(x => x.status === 'ok').length;
  const low = list.filter(x => x.status === 'low').length;
  const out = list.filter(x => x.status === 'out').length;
  const alertCount = low + out;
  const healthPct = total > 0 ? Math.round((ok / total) * 100) : 100;

  const priorityRank = { out: 0, low: 1, ok: 2 };
  const sorted = [...list].sort((a, b) => {
    if (priorityRank[a.status] !== priorityRank[b.status]) {
      return priorityRank[a.status] - priorityRank[b.status];
    }
    if (a.ratio !== b.ratio) return a.ratio - b.ratio;
    return a.name.localeCompare(b.name, 'id');
  });

  return {
    total,
    ok,
    low,
    out,
    alertCount,
    healthPct,
    okPct: total > 0 ? Math.round((ok / total) * 100) : 0,
    lowPct: total > 0 ? Math.round((low / total) * 100) : 0,
    outPct: total > 0 ? Math.round((out / total) * 100) : 0,
    topCritical: sorted.slice(0, 5),
    allEnriched: sorted
  };
}

function createLogEntry({ ingredient, type, delta, balanceAfter, note, refId = '', operator = 'Admin' }) {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return {
    id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now.getTime(),
    isoDate: `${y}-${m}-${d}`,
    time: now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
    date: now.toLocaleDateString('id-ID'),
    ingredientId: ingredient.id,
    ingredientName: ingredient.name,
    unit: ingredient.unit,
    type, // PENJUALAN | RESTOK | WASTE_OPNAME | REVISI_TRX | BATAL_TRX
    delta: roundQty(delta),
    balanceAfter: roundQty(balanceAfter),
    note: String(note || '').trim(),
    refId: String(refId || ''),
    operator: String(operator || 'Admin')
  };
}

function trimLogs(logs) {
  if (logs.length > STOCK_LOG_MAX) {
    logs.length = STOCK_LOG_MAX;
  }
}

/**
 * Potong stok otomatis saat transaksi checkout berhasil.
 */
export function deductStockForTransaction(trx, products, ingredients, logs, operator = 'Kasir') {
  const usage = calculateItemsIngredientUsage(trx?.items || [], products);
  const ingMap = buildIngredientMap(ingredients);
  const changed = [];

  usage.forEach((reqQty, ingId) => {
    const ing = ingMap.get(ingId);
    if (!ing || reqQty <= 0) return;
    ing.stock = Math.max(0, roundQty(ing.stock - reqQty));
    logs.unshift(createLogEntry({
      ingredient: ing,
      type: 'PENJUALAN',
      delta: -reqQty,
      balanceAfter: ing.stock,
      note: `Penjualan ${trx.id}`,
      refId: trx.id,
      operator
    }));
    changed.push({ ingredient: ing, deducted: reqQty });
  });

  trimLogs(logs);
  return changed;
}

/**
 * Rekonsiliasi delta stok saat transaksi diedit di Riwayat Transaksi.
 */
export function reconcileStockForEditedTransaction(oldItems, newItems, trxId, products, ingredients, logs, operator = 'Admin') {
  const oldUsage = calculateItemsIngredientUsage(oldItems || [], products);
  const newUsage = calculateItemsIngredientUsage(newItems || [], products);
  const allIds = new Set([...oldUsage.keys(), ...newUsage.keys()]);
  const ingMap = buildIngredientMap(ingredients);
  const changed = [];

  allIds.forEach(ingId => {
    const ing = ingMap.get(ingId);
    if (!ing) return;
    const oldReq = oldUsage.get(ingId) || 0;
    const newReq = newUsage.get(ingId) || 0;
    const delta = roundQty(oldReq - newReq); // positif = stok dikembalikan, negatif = potongan tambahan
    if (Math.abs(delta) < 0.001) return;

    ing.stock = Math.max(0, roundQty(ing.stock + delta));
    logs.unshift(createLogEntry({
      ingredient: ing,
      type: 'REVISI_TRX',
      delta,
      balanceAfter: ing.stock,
      note: delta > 0 ? `Revisi ${trxId} (stok kembali)` : `Revisi ${trxId} (potong tambahan)`,
      refId: trxId,
      operator
    }));
    changed.push({ ingredient: ing, delta });
  });

  trimLogs(logs);
  return changed;
}

/**
 * Kembalikan seluruh stok bahan baku saat transaksi dihapus dari Riwayat.
 */
export function restoreStockForDeletedTransaction(trx, products, ingredients, logs, operator = 'Admin') {
  const usage = calculateItemsIngredientUsage(trx?.items || [], products);
  const ingMap = buildIngredientMap(ingredients);
  const restored = [];

  usage.forEach((reqQty, ingId) => {
    const ing = ingMap.get(ingId);
    if (!ing || reqQty <= 0) return;
    ing.stock = roundQty(ing.stock + reqQty);
    logs.unshift(createLogEntry({
      ingredient: ing,
      type: 'BATAL_TRX',
      delta: reqQty,
      balanceAfter: ing.stock,
      note: `Hapus transaksi ${trx.id}`,
      refId: trx.id,
      operator
    }));
    restored.push({ ingredient: ing, restored: reqQty });
  });

  trimLogs(logs);
  return restored;
}

/**
 * Tambah stok masuk (Restok).
 */
export function applyRestock(ingredientId, addQty, note, ingredients, logs, operator = 'Admin') {
  const qty = roundQty(addQty);
  if (qty <= 0) return { ok: false, message: 'Jumlah restok harus lebih dari 0' };
  const ing = (ingredients || []).find(i => i.id === ingredientId);
  if (!ing) return { ok: false, message: 'Bahan baku tidak ditemukan' };

  ing.stock = roundQty(ing.stock + qty);
  logs.unshift(createLogEntry({
    ingredient: ing,
    type: 'RESTOK',
    delta: qty,
    balanceAfter: ing.stock,
    note: note || 'Restok bahan masuk',
    operator
  }));
  trimLogs(logs);
  return { ok: true, ingredient: ing, delta: qty };
}

/**
 * Catat Waste (kurangi stok) atau Opname Fisik (set angka fisik terbaru & hitung selisih).
 * mode: 'WASTE' | 'OPNAME'
 */
export function applyWasteOrOpname(ingredientId, mode, inputValue, reason, extraNote, ingredients, logs, operator = 'Admin') {
  const val = roundQty(inputValue);
  if (val < 0) return { ok: false, message: 'Nilai stok tidak boleh negatif' };
  const ing = (ingredients || []).find(i => i.id === ingredientId);
  if (!ing) return { ok: false, message: 'Bahan baku tidak ditemukan' };

  let delta = 0;
  let nextStock = ing.stock;

  if (mode === 'OPNAME') {
    nextStock = Math.max(0, val);
    delta = roundQty(nextStock - ing.stock);
    if (Math.abs(delta) < 0.001) {
      return { ok: false, message: 'Stok fisik sama dengan catatan sistem (tidak ada selisih)' };
    }
  } else {
    if (val <= 0) return { ok: false, message: 'Jumlah waste harus lebih dari 0' };
    nextStock = Math.max(0, roundQty(ing.stock - val));
    delta = roundQty(nextStock - ing.stock);
  }

  ing.stock = nextStock;
  const noteParts = [mode === 'OPNAME' ? 'Opname Fisik' : 'Waste', reason, extraNote].filter(Boolean);
  logs.unshift(createLogEntry({
    ingredient: ing,
    type: 'WASTE_OPNAME',
    delta,
    balanceAfter: ing.stock,
    note: noteParts.join(' • '),
    operator
  }));
  trimLogs(logs);
  return { ok: true, ingredient: ing, delta, nextStock };
}
