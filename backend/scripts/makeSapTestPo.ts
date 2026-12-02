/**
 * Three clean purchase orders for testing the SAP connection end to end.
 *
 * Unlike makeSamplePo.ts, whose layouts are full of traps for the extractor, these are
 * deliberately plain: every value is one the SAP team's own files have used, so a
 * failure points at the connection or SAP, never at the document.
 *
 * - Materials, units and plant from the SAP team's SAP_PO_test3.csv: FG111_A (LM),
 *   FG228 (ST), SF-FL-CWEIGHT (ST), plant 1710.
 * - INR, whole quantities under 1,000 and prices with two decimals, so no number can
 *   be read two ways.
 * - Dates with a day above 12 (30/11/2026, 20/12/2026), so no date can be read two ways.
 * - The PO total is the goods total and equals the sum of the lines; no tax rows.
 *
 *   npx tsx scripts/makeSapTestPo.ts [outputDir]
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildTextPdf, makeSheet, textWidth } from './lib/pdfSheet.js';

interface Line {
  material: string;
  description: string;
  qty: number;
  uom: string;
  price: number;
}

interface TestPo {
  file: string;
  poNumber: string;
  lines: Line[];
  /** Print a Plant column and the customer code, so nothing has to be filled in on review. */
  withPlantAndCustomer?: boolean;
}

const PO_DATE = '30/11/2026';
const DELIVERY_DATE = '20/12/2026';

const TEST_POS: TestPo[] = [
  {
    file: 'sap-test-1-single-line.pdf',
    poNumber: '6100000201',
    lines: [{ material: 'FG111_A', description: 'Finished good FG111_A', qty: 100, uom: 'LM', price: 500 }],
  },
  {
    file: 'sap-test-2-two-lines.pdf',
    poNumber: '6100000202',
    lines: [
      { material: 'FG228', description: 'Finished good FG228', qty: 50, uom: 'ST', price: 200 },
      { material: 'SF-FL-CWEIGHT', description: 'Semi-finished counterweight', qty: 20, uom: 'ST', price: 110 },
    ],
  },
  {
    file: 'sap-test-4-email.pdf',
    poNumber: '6100000204',
    withPlantAndCustomer: true,
    lines: [
      { material: 'FG111_A', description: 'Finished good FG111_A', qty: 30, uom: 'LM', price: 500 },
      { material: 'FG228', description: 'Finished good FG228', qty: 15, uom: 'ST', price: 200 },
    ],
  },
  {
    file: 'sap-test-3-three-lines.pdf',
    poNumber: '6100000203',
    lines: [
      { material: 'FG111_A', description: 'Finished good FG111_A', qty: 40, uom: 'LM', price: 500 },
      { material: 'FG228', description: 'Finished good FG228', qty: 25, uom: 'ST', price: 200 },
      { material: 'SF-FL-CWEIGHT', description: 'Semi-finished counterweight', qty: 10, uom: 'ST', price: 110 },
    ],
  },
];

/** 12,345.00 — comma thousands, point decimals, always two decimals. */
const money = (n: number) => n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

function buildPo(po: TestPo): Buffer {
  const { rows, add, drop, at } = makeSheet();
  /** Right-aligns text so its right edge sits at x = edge, on the current line, without advancing. */
  const right = (text: string, edge: number, opts: { bold?: boolean } = {}) =>
    add(text, { x: edge - textWidth(text, 9, opts), y: at(), bold: opts.bold ?? false });
  const at_ = (text: string, x: number, opts: { bold?: boolean } = {}) =>
    add(text, { x, y: at(), bold: opts.bold ?? false });

  add('PURCHASE ORDER', { size: 18, bold: true });
  drop(6);
  add('Shree Demo Industries Pvt Ltd', { size: 11, bold: true });
  add('Plot 14, MIDC Industrial Area, Bhosari, Pune 411026, Maharashtra, India');
  add('GSTIN: 27AABCS1234D1Z5  ·  purchase@shreedemo.example');
  drop(10);

  add(`PO Number: ${po.poNumber}`, { bold: true });
  if (po.withPlantAndCustomer) add('Customer Code: 17100001');
  add(`PO Date: ${PO_DATE}`);
  add(`Requested Delivery Date: ${DELIVERY_DATE}`);
  add('Currency: INR');
  drop(8);

  add('Supplier:', { bold: true });
  add('Millennium Semiconductors India Pvt Ltd');
  add('Pune, Maharashtra, India');
  drop(8);
  add('Ship to: Shree Demo Industries Pvt Ltd, Plant 1710, Pune');
  drop(14);

  // Columns: Item | Material | Description | Qty | Unit | Unit Price | Amount
  const c = po.withPlantAndCustomer
    ? { item: 50, mat: 80, desc: 165, plant: 330, qtyR: 395, uom: 405, priceR: 490, amtR: 560 }
    : { item: 50, mat: 85, desc: 190, plant: 0, qtyR: 395, uom: 405, priceR: 490, amtR: 560 };
  at_('Item', c.item, { bold: true });
  at_('Material', c.mat, { bold: true });
  at_('Description', c.desc, { bold: true });
  if (po.withPlantAndCustomer) at_('Plant', c.plant, { bold: true });
  right('Qty', c.qtyR, { bold: true });
  at_('Unit', c.uom, { bold: true });
  right('Unit Price', c.priceR, { bold: true });
  right('Amount (INR)', c.amtR, { bold: true });
  drop(16);

  let total = 0;
  po.lines.forEach((l, i) => {
    const amount = l.qty * l.price;
    total += amount;
    at_(String(i + 1), c.item);
    at_(l.material, c.mat);
    at_(l.description, c.desc);
    if (po.withPlantAndCustomer) at_('1710', c.plant);
    right(String(l.qty), c.qtyR);
    at_(l.uom, c.uom);
    right(money(l.price), c.priceR);
    right(money(amount), c.amtR);
    drop(16);
  });

  drop(6);
  right('Total (INR, excluding tax):', c.priceR, { bold: true });
  right(money(total), c.amtR, { bold: true });
  drop(30);

  add('Prices are in Indian Rupees and exclude GST.');
  add(`Please deliver to Plant 1710 by ${DELIVERY_DATE} and quote PO ${po.poNumber} on all documents.`);
  add('This is a test purchase order for SAP integration testing.');
  drop(24);
  add('Authorised signatory: R. Kulkarni, Purchase Manager');

  return buildTextPdf(rows);
}

const outDir = path.resolve(process.argv[2] ?? '../samples/sap-test');
fs.mkdirSync(outDir, { recursive: true });
for (const po of TEST_POS) {
  const out = path.join(outDir, po.file);
  fs.writeFileSync(out, buildPo(po));
  const total = po.lines.reduce((s, l) => s + l.qty * l.price, 0);
  console.log(`${po.file}  PO ${po.poNumber}  ${po.lines.length} line(s)  total INR ${money(total)}`);
}
