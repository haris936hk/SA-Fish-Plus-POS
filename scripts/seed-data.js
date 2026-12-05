// seed-data.js - Seeds SAFISH PLUS POS with extensive, realistic mock data
const Database = require('better-sqlite3');
const path = require('path');

const dbPath = path.join(__dirname, '../database/fish.db');
const db = new Database(dbPath);

console.log('Seeding database at:', dbPath);

// Enable WAL and foreign keys
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// 1. Wipe existing data
db.transaction(() => {
  db.exec(`
    DELETE FROM activity_log;
    DELETE FROM sales;
    DELETE FROM invoices;
    DELETE FROM restock_history;
    DELETE FROM suppliers;
    DELETE FROM fish_inventory;
    DELETE FROM sqlite_sequence WHERE name IN ('activity_log', 'sales', 'invoices', 'restock_history', 'suppliers', 'fish_inventory');
  `);
})();

console.log('Cleared existing tables.');

// 2. Insert Suppliers
const suppliers = [
  {
    name: 'Haji Muhammad Aslam & Sons',
    mobile: '0300-5123456',
    shop_name: 'Aslam Fish Commission Agent',
    address: 'Gunj Mandi, Fish Market, Rawalpindi'
  },
  {
    name: 'Malik Tariq Fish Wholesale',
    mobile: '0321-5544332',
    shop_name: 'Tariq Brothers Fish Store',
    address: 'Chashma Barrage Road, Mianwali'
  },
  {
    name: 'Karachi Marine Seafood Suppliers',
    mobile: '0333-2198765',
    shop_name: 'Karachi Fish Harbour Gate #3',
    address: 'West Wharf, Karachi'
  },
  {
    name: 'Chaudhry Riaz Farm Fish',
    mobile: '0301-7894561',
    shop_name: 'Riaz Fish Hatchery & Supply',
    address: 'Head Qadirabad, Gujranwala'
  },
  {
    name: 'Al-Madina Fish Traders',
    mobile: '0345-6677889',
    shop_name: 'Al-Madina Wholesale Depot',
    address: 'Sabzi Mandi Road, Sukkur'
  },
  {
    name: 'Bismillah Fresh Fish Co.',
    mobile: '0312-9876543',
    shop_name: 'Bismillah Marine Supply',
    address: 'Korangi Creek Fish Point, Karachi'
  },
  {
    name: 'Khan & Brothers Fish Center',
    mobile: '0302-3344556',
    shop_name: 'Khan Fish Agency',
    address: 'Muzaffargarh Road, Alipur'
  }
];

const insertSupplier = db.prepare(`
  INSERT INTO suppliers (name, mobile, shop_name, address, created_at)
  VALUES (@name, @mobile, @shop_name, @address, @created_at)
`);

db.transaction(() => {
  suppliers.forEach((s, idx) => {
    // Stagger supplier creation dates between Aug and Sep 2026
    const day = 10 + idx * 3;
    insertSupplier.run({
      ...s,
      created_at: `2026-08-${String(day).padStart(2, '0')} 09:00:00`
    });
  });
})();

console.log(`Inserted ${suppliers.length} suppliers.`);

// 3. Insert Fish Inventory
// 20 realistic fish species for Pakistani fish market
const fishData = [
  { name: 'Rohu (روہو)', purchase_price: 550, stock: 65.0, supplier_id: 1 },
  { name: 'Thela (تھیلا)', purchase_price: 500, stock: 55.0, supplier_id: 4 },
  { name: 'Gulfam (گلفام)', purchase_price: 480, stock: 42.0, supplier_id: 2 },
  { name: 'Mori (موری)', purchase_price: 460, stock: 38.0, supplier_id: 4 },
  { name: 'Singhara (سنگھارا)', purchase_price: 950, stock: 28.5, supplier_id: 7 },
  { name: 'Sole (سول)', purchase_price: 1400, stock: 18.0, supplier_id: 5 },
  { name: 'Surmai (سرمئی)', purchase_price: 1600, stock: 15.0, supplier_id: 3 },
  { name: 'Mushka (مشکا)', purchase_price: 850, stock: 22.0, supplier_id: 6 },
  { name: 'Pomfret (پاپلیٹ)', purchase_price: 2100, stock: 8.5, supplier_id: 3 }, // Low stock (<= 10)
  { name: 'Heera / Red Snapper (ہیرا)', purchase_price: 1250, stock: 7.0, supplier_id: 6 }, // Low stock (<= 10)
  { name: 'Dangri / Barramundi (ڈنگری)', purchase_price: 1450, stock: 4.0, supplier_id: 3 }, // Critical (<= 5)
  { name: 'Tilapia / Chira (چڑا)', purchase_price: 380, stock: 80.0, supplier_id: 4 },
  { name: 'Grass Carp (گراس کارپ)', purchase_price: 520, stock: 45.0, supplier_id: 1 },
  { name: 'Silver Carp (سلور کارپ)', purchase_price: 440, stock: 50.0, supplier_id: 2 },
  { name: 'Khagga (کھگا)', purchase_price: 520, stock: 25.0, supplier_id: 7 },
  { name: 'Bhangra / Mackerel (بھانگڑا)', purchase_price: 580, stock: 35.0, supplier_id: 6 },
  { name: 'Jhinga / Prawns (جھینگا)', purchase_price: 2200, stock: 12.0, supplier_id: 3 },
  { name: 'Mahseer (مہاشیر)', purchase_price: 1150, stock: 3.5, supplier_id: 2 }, // Critical (<= 5)
  { name: 'Palla (پلا)', purchase_price: 1800, stock: 0.0, supplier_id: 5 }, // Out of stock (= 0)
  { name: 'Salmon / Rawas (سامن)', purchase_price: 2400, stock: 6.5, supplier_id: 3 } // Low stock (<= 10)
];

const insertFish = db.prepare(`
  INSERT INTO fish_inventory (name, purchase_price, quantity, unit_type, created_at, updated_at)
  VALUES (@name, @purchase_price, @stock, 'kg', @created_at, @updated_at)
`);

db.transaction(() => {
  fishData.forEach((f) => {
    insertFish.run({
      name: f.name,
      purchase_price: f.purchase_price,
      stock: f.stock,
      created_at: '2026-08-15 08:00:00',
      updated_at: '2026-10-23 09:00:00'
    });
  });
})();

console.log(`Inserted ${fishData.length} fish species.`);

// 4. Insert Restock History
// For each fish:
// - Historical batches (already sold, remaining_quantity = 0)
// - Active batches (sum of remaining_quantity = fish.stock)
const insertRestock = db.prepare(`
  INSERT INTO restock_history (supplier_id, fish_id, fish_name, quantity, remaining_quantity, purchase_price, total_amount, restock_date)
  VALUES (@supplier_id, @fish_id, @fish_name, @quantity, @remaining_quantity, @purchase_price, @total_amount, @restock_date)
`);

db.transaction(() => {
  fishData.forEach((f, idx) => {
    const fishId = idx + 1;

    // Historical Batch 1 (August 2026) - fully sold out
    const histQty1 = 80 + (idx % 5) * 15;
    insertRestock.run({
      supplier_id: f.supplier_id,
      fish_id: fishId,
      fish_name: f.name,
      quantity: histQty1,
      remaining_quantity: 0,
      purchase_price: Math.round(f.purchase_price * 0.94),
      total_amount: Math.round(histQty1 * f.purchase_price * 0.94),
      restock_date: `2026-08-${String(18 + (idx % 8)).padStart(2, '0')} 06:30:00`
    });

    // Historical Batch 2 (September 2026) - fully sold out
    const histQty2 = 70 + (idx % 6) * 12;
    insertRestock.run({
      supplier_id: ((f.supplier_id + 1) % 7) + 1,
      fish_id: fishId,
      fish_name: f.name,
      quantity: histQty2,
      remaining_quantity: 0,
      purchase_price: Math.round(f.purchase_price * 0.97),
      total_amount: Math.round(histQty2 * f.purchase_price * 0.97),
      restock_date: `2026-09-${String(10 + (idx % 12)).padStart(2, '0')} 07:15:00`
    });

    // Historical Batch 3 (Early October 2026) - fully sold out
    const histQty3 = 60 + (idx % 4) * 10;
    insertRestock.run({
      supplier_id: f.supplier_id,
      fish_id: fishId,
      fish_name: f.name,
      quantity: histQty3,
      remaining_quantity: 0,
      purchase_price: f.purchase_price,
      total_amount: Math.round(histQty3 * f.purchase_price),
      restock_date: `2026-10-04 06:45:00`
    });

    // Active Batches for Current Stock
    if (f.stock > 0) {
      if (f.stock > 30) {
        // Split across two active batches
        const batch1Remaining = Math.round(f.stock * 0.4 * 10) / 10;
        const batch2Remaining = Math.round((f.stock - batch1Remaining) * 10) / 10;

        insertRestock.run({
          supplier_id: ((f.supplier_id + 2) % 7) + 1,
          fish_id: fishId,
          fish_name: f.name,
          quantity: batch1Remaining + 20, // some was sold
          remaining_quantity: batch1Remaining,
          purchase_price: f.purchase_price,
          total_amount: Math.round((batch1Remaining + 20) * f.purchase_price),
          restock_date: `2026-10-16 07:00:00`
        });

        insertRestock.run({
          supplier_id: f.supplier_id,
          fish_id: fishId,
          fish_name: f.name,
          quantity: batch2Remaining + 10,
          remaining_quantity: batch2Remaining,
          purchase_price: f.purchase_price,
          total_amount: Math.round((batch2Remaining + 10) * f.purchase_price),
          restock_date: `2026-10-21 06:30:00`
        });
      } else {
        // Single active batch
        insertRestock.run({
          supplier_id: f.supplier_id,
          fish_id: fishId,
          fish_name: f.name,
          quantity: f.stock + 15,
          remaining_quantity: f.stock,
          purchase_price: f.purchase_price,
          total_amount: Math.round((f.stock + 15) * f.purchase_price),
          restock_date: `2026-10-20 07:45:00`
        });
      }
    }
  });
})();

console.log('Inserted restock batches (historical + active FIFO batches).');

// 5. Generate Sales & Invoices
// 60-day sales history from Aug 25, 2026 to Oct 23, 2026
const insertInvoice = db.prepare(`
  INSERT INTO invoices (invoice_number, total_amount, total_profit, created_at, is_online_payment, discount)
  VALUES (@invoice_number, @total_amount, @total_profit, @created_at, @is_online_payment, @discount)
`);

const insertSale = db.prepare(`
  INSERT INTO sales (invoice_id, fish_id, fish_name, quantity, unit_price, purchase_price, total_amount, profit)
  VALUES (@invoice_id, @fish_id, @fish_name, @quantity, @unit_price, @purchase_price, @total_amount, @profit)
`);

// Markup margins by fish category (approx 30% to 45% margin)
function getSellingPrice(purchasePrice) {
  const marginMultiplier = 1.35 + ((purchasePrice * 17) % 15) / 100; // 1.35 - 1.49
  const rawPrice = purchasePrice * marginMultiplier;
  return Math.round(rawPrice / 10) * 10; // Round to nearest 10 Rs
}

let totalInvoicesCreated = 0;
let totalSaleItemsCreated = 0;

db.transaction(() => {
  // Generate historical daily invoices
  const startDate = new Date('2026-08-25T00:00:00Z');
  const endDate = new Date('2026-10-22T00:00:00Z');

  let curDate = new Date(startDate);
  while (curDate <= endDate) {
    const yyyy = curDate.getUTCFullYear();
    const mm = String(curDate.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(curDate.getUTCDate()).padStart(2, '0');
    const dateStr = `${yyyy}-${mm}-${dd}`;
    const datePrefix = `${yyyy}${mm}${dd}`;

    // 4 to 6 invoices per historical day
    const dayOfWeek = curDate.getUTCDay();
    const invoicesCount = dayOfWeek === 0 || dayOfWeek === 6 || dayOfWeek === 5 ? 6 : 4; // Weekends/Fridays busier

    for (let inv = 1; inv <= invoicesCount; inv++) {
      const invNum = `INV-${datePrefix}-${String(inv).padStart(4, '0')}`;
      const hour = 9 + Math.floor((inv * 8) / invoicesCount);
      const minute = (inv * 23) % 60;
      const second = (inv * 37) % 60;
      const createdAt = `${dateStr} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;

      // Pick 1 to 3 items
      const itemCount = (inv % 3) + 1;
      const saleItems = [];
      let totalAmount = 0;
      let totalProfit = 0;

      for (let it = 0; it < itemCount; it++) {
        const fishIndex = (inv * 7 + it * 5 + dd) % fishData.length;
        const fish = fishData[fishIndex];
        const fishId = fishIndex + 1;
        const unitPrice = getSellingPrice(fish.purchase_price);
        const qty = Math.round((1.2 + ((inv * 3 + it * 7) % 40) / 10) * 10) / 10; // 1.2 to 5.1 kg
        const itemTotal = Math.round(qty * unitPrice);
        const itemProfit = Math.round(itemTotal - qty * fish.purchase_price);

        saleItems.push({
          fish_id: fishId,
          fish_name: fish.name,
          quantity: qty,
          unit_price: unitPrice,
          purchase_price: fish.purchase_price,
          total_amount: itemTotal,
          profit: itemProfit
        });

        totalAmount += itemTotal;
        totalProfit += itemProfit;
      }

      const hasDiscount = inv % 6 === 0;
      const discount = hasDiscount ? (totalAmount > 3000 ? 100 : 50) : 0;
      const isOnline = inv % 4 === 0 ? 1 : 0;

      const invResult = insertInvoice.run({
        invoice_number: invNum,
        total_amount: totalAmount - discount,
        total_profit: totalProfit - discount,
        created_at: createdAt,
        is_online_payment: isOnline,
        discount: discount
      });

      const invoiceId = invResult.lastInsertRowid;
      totalInvoicesCreated++;

      for (const item of saleItems) {
        insertSale.run({
          invoice_id: invoiceId,
          ...item
        });
        totalSaleItemsCreated++;
      }
    }

    curDate.setUTCDate(curDate.getUTCDate() + 1);
  }

  // Generate TODAY's invoices (2026-10-23)
  // 16 transactions with realistic timestamps from 09:15 to 17:50 PKT (04:15 to 12:50 UTC)
  const todayDateStr = '2026-10-23';
  const todayDatePrefix = '20261023';

  const todayTransactions = [
    {
      time: '04:15:22',
      items: [
        { idx: 0, qty: 3.5 },
        { idx: 1, qty: 2.0 }
      ],
      online: 0,
      disc: 50
    }, // Rohu, Thela
    { time: '04:45:10', items: [{ idx: 4, qty: 2.2 }], online: 1, disc: 0 }, // Singhara
    {
      time: '05:20:45',
      items: [
        { idx: 11, qty: 4.0 },
        { idx: 0, qty: 2.5 }
      ],
      online: 0,
      disc: 0
    }, // Tilapia, Rohu
    { time: '05:55:30', items: [{ idx: 6, qty: 3.0 }], online: 0, disc: 100 }, // Surmai
    {
      time: '06:30:15',
      items: [
        { idx: 2, qty: 3.2 },
        { idx: 3, qty: 2.8 }
      ],
      online: 0,
      disc: 0
    }, // Gulfam, Mori
    {
      time: '07:10:00',
      items: [
        { idx: 8, qty: 2.0 },
        { idx: 16, qty: 1.5 }
      ],
      online: 1,
      disc: 100
    }, // Pomfret, Jhinga
    { time: '07:45:50', items: [{ idx: 5, qty: 2.5 }], online: 0, disc: 0 }, // Sole
    {
      time: '08:20:12',
      items: [
        { idx: 0, qty: 4.0 },
        { idx: 12, qty: 3.0 }
      ],
      online: 0,
      disc: 50
    }, // Rohu, Grass Carp
    { time: '09:05:40', items: [{ idx: 7, qty: 2.5 }], online: 1, disc: 0 }, // Mushka
    {
      time: '09:40:25',
      items: [
        { idx: 1, qty: 3.0 },
        { idx: 13, qty: 3.5 }
      ],
      online: 0,
      disc: 0
    }, // Thela, Silver Carp
    { time: '10:15:33', items: [{ idx: 9, qty: 2.2 }], online: 0, disc: 50 }, // Heera
    {
      time: '10:55:18',
      items: [
        { idx: 4, qty: 3.0 },
        { idx: 0, qty: 2.0 }
      ],
      online: 0,
      disc: 100
    }, // Singhara, Rohu
    { time: '11:30:45', items: [{ idx: 15, qty: 4.0 }], online: 1, disc: 0 }, // Bhangra
    {
      time: '12:05:20',
      items: [
        { idx: 14, qty: 3.0 },
        { idx: 11, qty: 2.5 }
      ],
      online: 0,
      disc: 0
    }, // Khagga, Tilapia
    {
      time: '12:35:10',
      items: [
        { idx: 6, qty: 2.5 },
        { idx: 8, qty: 1.5 }
      ],
      online: 0,
      disc: 150
    }, // Surmai, Pomfret
    { time: '12:50:00', items: [{ idx: 0, qty: 5.0 }], online: 0, disc: 0 } // Rohu (latest)
  ];

  todayTransactions.forEach((txn, i) => {
    const invNum = `INV-${todayDatePrefix}-${String(i + 1).padStart(4, '0')}`;
    const createdAt = `${todayDateStr} ${txn.time}`;

    let totalAmount = 0;
    let totalProfit = 0;
    const saleItems = [];

    txn.items.forEach(({ idx, qty }) => {
      const fish = fishData[idx];
      const fishId = idx + 1;
      const unitPrice = getSellingPrice(fish.purchase_price);
      const itemTotal = Math.round(qty * unitPrice);
      const itemProfit = Math.round(itemTotal - qty * fish.purchase_price);

      saleItems.push({
        fish_id: fishId,
        fish_name: fish.name,
        quantity: qty,
        unit_price: unitPrice,
        purchase_price: fish.purchase_price,
        total_amount: itemTotal,
        profit: itemProfit
      });

      totalAmount += itemTotal;
      totalProfit += itemProfit;
    });

    const invResult = insertInvoice.run({
      invoice_number: invNum,
      total_amount: totalAmount - txn.disc,
      total_profit: totalProfit - txn.disc,
      created_at: createdAt,
      is_online_payment: txn.online,
      discount: txn.disc
    });

    const invoiceId = invResult.lastInsertRowid;
    totalInvoicesCreated++;

    for (const item of saleItems) {
      insertSale.run({
        invoice_id: invoiceId,
        ...item
      });
      totalSaleItemsCreated++;
    }
  });
})();

console.log(
  `Created ${totalInvoicesCreated} invoices with ${totalSaleItemsCreated} individual sales items.`
);

// 6. Insert Activity Log Feed
const insertActivity = db.prepare(`
  INSERT INTO activity_log (action, description, entity_type, entity_id, created_at)
  VALUES (@action, @description, @entity_type, @entity_id, @created_at)
`);

const activities = [
  // Today's activities
  {
    action: 'SALE',
    description: JSON.stringify({
      key: 'activity.saleInvoice',
      params: { num: 'INV-20261023-0016', count: 1 }
    }),
    entity_type: 'invoice',
    entity_id: 16,
    created_at: '2026-10-23 12:50:00'
  },
  {
    action: 'SALE',
    description: JSON.stringify({
      key: 'activity.saleInvoice',
      params: { num: 'INV-20261023-0015', count: 2 }
    }),
    entity_type: 'invoice',
    entity_id: 15,
    created_at: '2026-10-23 12:35:10'
  },
  {
    action: 'RESTOCK',
    description: JSON.stringify({
      key: 'activity.restockLog',
      params: { quantity: 50, name: 'Thela (تھیلا)', price: 500 }
    }),
    entity_type: 'fish',
    entity_id: 2,
    created_at: '2026-10-23 06:15:00'
  },
  {
    action: 'SALE',
    description: JSON.stringify({
      key: 'activity.saleInvoice',
      params: { num: 'INV-20261023-0011', count: 1 }
    }),
    entity_type: 'invoice',
    entity_id: 11,
    created_at: '2026-10-23 10:15:33'
  },
  {
    action: 'SALE',
    description: JSON.stringify({
      key: 'activity.saleInvoice',
      params: { num: 'INV-20261023-0008', count: 2 }
    }),
    entity_type: 'invoice',
    entity_id: 8,
    created_at: '2026-10-23 08:20:12'
  },
  // Yesterday and recent days
  {
    action: 'RESTOCK',
    description: JSON.stringify({
      key: 'activity.restockLog',
      params: { quantity: 65, name: 'Rohu (روہو)', price: 550 }
    }),
    entity_type: 'fish',
    entity_id: 1,
    created_at: '2026-10-22 07:30:00'
  },
  {
    action: 'UPDATE_FISH',
    description: JSON.stringify({
      key: 'activity.updateFish',
      params: { name: 'Pomfret (پاپلیٹ)' }
    }),
    entity_type: 'fish',
    entity_id: 9,
    created_at: '2026-10-22 14:10:00'
  },
  {
    action: 'RESTOCK',
    description: JSON.stringify({
      key: 'activity.restockLog',
      params: { quantity: 40, name: 'Gulfam (گلفام)', price: 480 }
    }),
    entity_type: 'fish',
    entity_id: 3,
    created_at: '2026-10-21 08:00:00'
  },
  {
    action: 'ADD_SUPPLIER',
    description: JSON.stringify({
      key: 'activity.addSupplier',
      params: { name: 'Khan & Brothers Fish Center' }
    }),
    entity_type: 'supplier',
    entity_id: 7,
    created_at: '2026-10-20 11:20:00'
  },
  {
    action: 'RESTOCK',
    description: JSON.stringify({
      key: 'activity.restockLog',
      params: { quantity: 20, name: 'Surmai (سرمئی)', price: 1600 }
    }),
    entity_type: 'fish',
    entity_id: 7,
    created_at: '2026-10-19 09:15:00'
  },
  {
    action: 'EXPORT',
    description: JSON.stringify({
      key: 'activity.exportReport',
      params: { type: 'Sales', fileName: 'sales-report-oct.csv' }
    }),
    entity_type: 'report',
    entity_id: 0,
    created_at: '2026-10-18 17:00:00'
  },
  {
    action: 'ADD_FISH',
    description: JSON.stringify({
      key: 'activity.addFish',
      params: { name: 'Salmon / Rawas (سامن)' }
    }),
    entity_type: 'fish',
    entity_id: 20,
    created_at: '2026-10-15 10:00:00'
  }
];

db.transaction(() => {
  activities.forEach((act) => {
    insertActivity.run(act);
  });
})();

console.log(`Inserted ${activities.length} activity feed entries.`);

// 7. Verify FIFO consistency
const mismatches = db
  .prepare(
    `
  SELECT 
    f.id, 
    f.name, 
    f.quantity as fish_qty, 
    COALESCE(SUM(rh.remaining_quantity), 0) as batch_qty
  FROM fish_inventory f
  LEFT JOIN restock_history rh ON f.id = rh.fish_id
  GROUP BY f.id
  HAVING ABS(fish_qty - batch_qty) > 0.001
`
  )
  .all();

if (mismatches.length > 0) {
  console.error('FIFO Mismatch detected:', mismatches);
  process.exit(1);
} else {
  console.log(
    'FIFO Invariant Verified: All active batch quantities match fish inventory quantities exactly!'
  );
}

// 8. Output summary statistics
const invStats = db
  .prepare(
    `
  SELECT 
    (SELECT COUNT(*) FROM fish_inventory) as total_fish,
    (SELECT ROUND(SUM(quantity), 1) FROM fish_inventory) as total_stock_kg,
    (SELECT COUNT(*) FROM suppliers) as total_suppliers,
    (SELECT COUNT(*) FROM restock_history) as total_batches,
    (SELECT COUNT(*) FROM invoices) as total_invoices,
    (SELECT COUNT(*) FROM sales) as total_sales_items,
    (SELECT ROUND(SUM(total_amount), 0) FROM invoices) as lifetime_revenue,
    (SELECT ROUND(SUM(total_profit), 0) FROM invoices) as lifetime_profit,
    (SELECT ROUND(SUM(total_amount), 0) FROM invoices WHERE date(created_at) = '2026-10-23') as today_revenue,
    (SELECT COUNT(*) FROM invoices WHERE date(created_at) = '2026-10-23') as today_txns
`
  )
  .get();

console.log('\n--- Seeding Summary ---');
console.log('Total Fish Species:', invStats.total_fish);
console.log('Total Stock (kg):', invStats.total_stock_kg);
console.log('Total Suppliers:', invStats.total_suppliers);
console.log('Total Restock Batches:', invStats.total_batches);
console.log('Total Invoices:', invStats.total_invoices);
console.log('Total Sale Items:', invStats.total_sales_items);
console.log('Lifetime Revenue (PKR):', Number(invStats.lifetime_revenue).toLocaleString('en-PK'));
console.log('Lifetime Profit (PKR):', Number(invStats.lifetime_profit).toLocaleString('en-PK'));
console.log('Today Revenue (PKR):', Number(invStats.today_revenue).toLocaleString('en-PK'));
console.log('Today Transactions:', invStats.today_txns);
