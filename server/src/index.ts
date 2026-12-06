import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { Prisma, PrismaClient } from '@prisma/client';
import { z, ZodError } from 'zod';
import { randomUUID } from 'node:crypto';

const prisma = new PrismaClient({ log: process.env.NODE_ENV === 'production' ? ['error'] : ['warn', 'error'] });
const app = express();
const port = Number(process.env.PORT || 4000);
const jwtSecret = process.env.JWT_SECRET || '';
if (jwtSecret.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters. Copy server/.env.example to server/.env and set a strong secret.');
app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',').map(s => s.trim()), credentials: false }));
app.use(express.json({ limit: '2mb' }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false }));

type AuthRequest = Request & { user?: { id: number; username: string } };
const asyncHandler = (fn: (req: AuthRequest, res: Response, next: NextFunction) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => Promise.resolve(fn(req as AuthRequest, res, next)).catch(next);
const auth = (req: AuthRequest, res: Response, next: NextFunction) => {
  const token = req.header('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'Authentication required.' });
  try { req.user = jwt.verify(token, jwtSecret) as { id: number; username: string }; next(); }
  catch { return res.status(401).json({ error: 'Session expired. Please sign in again.' }); }
};
const positiveId = z.coerce.number().int().positive();
const money = z.coerce.number().finite().min(0).max(9999999999);
const qtySchema = z.coerce.number().finite().positive().max(999999999);
const productSchema = z.object({ name: z.string().trim().min(1).max(180), category: z.string().trim().max(100).default('General'), retailPrice: money, wholesalePrice: money, purchasePrice: money.default(0), stock: z.coerce.number().finite().min(0).max(999999999).default(0), unit: z.enum(['pcs','kg','g','ltr','ml','box','pack','custom']).default('pcs') });
const customerSchema = z.object({ name: z.string().trim().min(1).max(180), phone: z.string().trim().max(40).default(''), address: z.string().trim().max(500).default('') });
const toNum = (v: Prisma.Decimal | number | string | null | undefined) => Number(v ?? 0);
const jsonProduct = (p: any) => ({ ...p, retailPrice: toNum(p.retailPrice), wholesalePrice: toNum(p.wholesalePrice), purchasePrice: toNum(p.purchasePrice), stock: toNum(p.stock) });
const jsonCustomer = (c: any) => ({ ...c, total: toNum(c.total), due: toNum(c.due) });
const jsonOrder = (o: any) => ({ ...o, subtotal: toNum(o.subtotal), discount: toNum(o.discount), total: toNum(o.total), paid: toNum(o.paid), due: toNum(o.due), items: o.items?.map((i: any) => ({ ...i, qty: toNum(i.qty), price: toNum(i.price), total: toNum(i.total) })) });

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'Arvix-api' }));
app.post('/api/auth/login', asyncHandler(async (req, res) => {
  const input = z.object({ username: z.string().trim().min(1).max(80), password: z.string().min(1).max(200) }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { username: input.username } });
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) return res.status(401).json({ error: 'Invalid username or password.' });
  const token = jwt.sign({ id: user.id, username: user.username }, jwtSecret, { expiresIn: (process.env.JWT_EXPIRES_IN || '8h') as jwt.SignOptions['expiresIn'] });
  res.json({ token, user: { id: user.id, username: user.username } });
}));
app.use('/api', auth);
app.get('/api/auth/me', (req: AuthRequest, res) => res.json({ user: req.user }));
app.post('/api/auth/change-password', asyncHandler(async (req: AuthRequest, res) => {
  const input = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(10).max(200) }).parse(req.body);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (!(await bcrypt.compare(input.currentPassword, user.passwordHash))) return res.status(400).json({ error: 'Current password is incorrect.' });
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(input.newPassword, 12) } });
  res.json({ ok: true });
}));

app.get('/api/dashboard', asyncHandler(async (_req, res) => {
  const start = new Date(); start.setHours(0,0,0,0); const end = new Date(start); end.setDate(end.getDate()+1);
  const [products, customers, today, recent, dueCustomers, lowStock, monthOrders] = await Promise.all([
    prisma.product.count(), prisma.customer.count(), prisma.order.aggregate({ where: { date: { gte: start, lt: end } }, _sum: { total: true } }),
    prisma.order.findMany({ take: 6, orderBy: { date: 'desc' }, include: { items: true } }),
    prisma.customer.aggregate({ _sum: { due: true } }), prisma.product.findMany({ where: { stock: { lte: 5 } }, take: 6, orderBy: { stock: 'asc' } }),
    prisma.order.findMany({ where: { date: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) } }, select: { date: true, total: true } })
  ]);
  res.json({ totalProducts: products, totalCustomers: customers, todaySales: toNum(today._sum.total), outstandingDue: toNum(dueCustomers._sum.due), recentOrders: recent.map(jsonOrder), lowStock: lowStock.map(jsonProduct), monthlySales: monthOrders.reduce((s,o)=>s+toNum(o.total),0) });
}));

app.get('/api/products', asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim();
  const products = await prisma.product.findMany({ where: q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { category: { contains: q, mode: 'insensitive' } }] } : undefined, orderBy: { name: 'asc' } });
  res.json(products.map(jsonProduct));
}));
app.post('/api/products', asyncHandler(async (req, res) => { const input = productSchema.parse(req.body); const p = await prisma.product.create({ data: { ...input, retailPrice: new Prisma.Decimal(input.retailPrice), wholesalePrice: new Prisma.Decimal(input.wholesalePrice), purchasePrice: new Prisma.Decimal(input.purchasePrice), stock: new Prisma.Decimal(input.stock) } }); res.status(201).json(jsonProduct(p)); }));
app.put('/api/products/:id', asyncHandler(async (req, res) => { const id = positiveId.parse(req.params.id); const input = productSchema.parse(req.body); const p = await prisma.product.update({ where: { id }, data: { ...input, retailPrice: new Prisma.Decimal(input.retailPrice), wholesalePrice: new Prisma.Decimal(input.wholesalePrice), purchasePrice: new Prisma.Decimal(input.purchasePrice), stock: new Prisma.Decimal(input.stock) } }); res.json(jsonProduct(p)); }));
app.delete('/api/products/:id', asyncHandler(async (req, res) => { const id = positiveId.parse(req.params.id); const used = await prisma.orderItem.count({ where: { productId: id } }); if (used) return res.status(409).json({ error: 'This product exists in invoice history. Edit it or set its stock to zero instead of deleting it.' }); await prisma.product.delete({ where: { id } }); res.status(204).end(); }));

app.get('/api/customers', asyncHandler(async (req, res) => { const q = String(req.query.q || '').trim(); const data = await prisma.customer.findMany({ where: q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { phone: { contains: q } }] } : undefined, orderBy: { name: 'asc' } }); res.json(data.map(jsonCustomer)); }));
app.post('/api/customers', asyncHandler(async (req, res) => { const input = customerSchema.parse(req.body); res.status(201).json(jsonCustomer(await prisma.customer.create({ data: input }))); }));
app.put('/api/customers/:id', asyncHandler(async (req, res) => { const id = positiveId.parse(req.params.id); const input = customerSchema.parse(req.body); res.json(jsonCustomer(await prisma.customer.update({ where: { id }, data: input }))); }));
app.delete('/api/customers/:id', asyncHandler(async (req, res) => { const id = positiveId.parse(req.params.id); const customer = await prisma.customer.findUniqueOrThrow({ where: { id }, include: { orders: { take: 1 }, payments: { take: 1 } } }); if (customer.orders.length || customer.payments.length) return res.status(409).json({ error: 'Customer has account history and cannot be deleted. Keep the ledger intact.' }); await prisma.customer.delete({ where: { id } }); res.status(204).end(); }));
app.get('/api/customers/:id/ledger', asyncHandler(async (req, res) => { const id = positiveId.parse(req.params.id); const [customer, orders, payments] = await Promise.all([prisma.customer.findUniqueOrThrow({ where: { id } }), prisma.order.findMany({ where: { customerId: id }, include: { items: true }, orderBy: { date: 'desc' } }), prisma.payment.findMany({ where: { customerId: id }, orderBy: { date: 'desc' } })]); res.json({ customer: jsonCustomer(customer), orders: orders.map(jsonOrder), payments: payments.map(p=>({...p, amount:toNum(p.amount)})) }); }));
app.post('/api/customers/:id/payments', asyncHandler(async (req, res) => {
  const id = positiveId.parse(req.params.id); const input = z.object({ amount: money.refine(v=>v>0,'Amount must be greater than zero'), note: z.string().trim().max(300).default('Account payment') }).parse(req.body);
  const payment = await prisma.$transaction(async tx => { const customer = await tx.customer.findUniqueOrThrow({ where: { id } }); if (input.amount > toNum(customer.due)) throw Object.assign(new Error('Payment cannot exceed the customer outstanding due.'), { status: 400 }); const p = await tx.payment.create({ data: { customerId: id, amount: new Prisma.Decimal(input.amount), note: input.note } }); await tx.customer.update({ where: { id }, data: { due: { decrement: new Prisma.Decimal(input.amount) } } }); return p; });
  res.status(201).json({ ...payment, amount: toNum(payment.amount) });
}));

const checkoutSchema = z.object({ customerId: z.number().int().positive().nullable().optional(), customerName: z.string().trim().min(1).max(180).default('Walk-in'), type: z.enum(['retail','wholesale']).default('retail'), discount: money.default(0), paid: money, items: z.array(z.object({ productId: z.number().int().positive().nullable().optional(), name: z.string().trim().min(1).max(180), unit: z.string().trim().max(20).default('pcs'), qty: qtySchema, price: money })).min(1).max(200) });
app.post('/api/orders', asyncHandler(async (req, res) => {
  const input = checkoutSchema.parse(req.body);
  const result = await prisma.$transaction(async tx => {
    let subtotal = 0;
    const lineItems: { productId: number | null; name: string; unit: string; qty: number; price: number; total: number }[] = [];
    for (const item of input.items) {
      let productId = item.productId ?? null; let name = item.name; let unit = item.unit; let price = item.price;
      if (productId !== null) {
        const product = await tx.product.findUnique({ where: { id: productId } });
        if (!product) throw Object.assign(new Error(`Product ${productId} no longer exists.`), { status: 400 });
        if (toNum(product.stock) < item.qty) throw Object.assign(new Error(`Insufficient stock for ${product.name}. Available: ${toNum(product.stock)} ${product.unit}.`), { status: 409 });
        name = product.name; unit = product.unit; price = input.type === 'retail' ? toNum(product.retailPrice) : toNum(product.wholesalePrice);
        await tx.product.update({ where: { id: productId }, data: { stock: { decrement: new Prisma.Decimal(item.qty) } } });
      }
      const total = Math.round(item.qty * price * 100) / 100; subtotal += total; lineItems.push({ productId, name, unit, qty: item.qty, price, total });
    }
    subtotal = Math.round(subtotal * 100) / 100;
    if (input.discount > subtotal) throw Object.assign(new Error('Discount cannot exceed subtotal.'), { status: 400 });
    const total = Math.round((subtotal - input.discount) * 100) / 100;
    if (input.paid > total) throw Object.assign(new Error('Paid amount cannot exceed invoice total.'), { status: 400 });
    const due = Math.round((total - input.paid) * 100) / 100;
    let customerId = input.customerId ?? null; let customerName = input.customerName;
    if (customerId) { const c = await tx.customer.findUnique({ where: { id: customerId } }); if (!c) throw Object.assign(new Error('Selected customer no longer exists.'), { status: 400 }); customerName = c.name; await tx.customer.update({ where: { id: customerId }, data: { total: { increment: new Prisma.Decimal(total) }, due: { increment: new Prisma.Decimal(due) } } }); }
    const invoiceNo = `TX-${new Date().toISOString().slice(0,10).replaceAll('-','')}-${randomUUID().slice(0,8).toUpperCase()}`;
    const order = await tx.order.create({ data: { invoiceNo, customerId, customerName, type: input.type, subtotal: new Prisma.Decimal(subtotal), discount: new Prisma.Decimal(input.discount), total: new Prisma.Decimal(total), paid: new Prisma.Decimal(input.paid), due: new Prisma.Decimal(due), items: { create: lineItems.map(i=>({ ...i, qty: new Prisma.Decimal(i.qty), price: new Prisma.Decimal(i.price), total: new Prisma.Decimal(i.total) })) } }, include: { items: true } });
    if (customerId && input.paid > 0) await tx.payment.create({ data: { customerId, amount: new Prisma.Decimal(input.paid), note: `Payment for ${invoiceNo}` } });
    return order;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 });
  res.status(201).json(jsonOrder(result));
}));
app.get('/api/orders', asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim(); const take = Math.min(250, Math.max(1, Number(req.query.limit || 100)));
  const orders = await prisma.order.findMany({ where: q ? { OR: [{ invoiceNo: { contains: q, mode: 'insensitive' } }, { customerName: { contains: q, mode: 'insensitive' } }] } : undefined, include: { items: true }, orderBy: { date: 'desc' }, take }); res.json(orders.map(jsonOrder));
}));
app.get('/api/orders/:id', asyncHandler(async (req, res) => { const id = positiveId.parse(req.params.id); const order = await prisma.order.findUniqueOrThrow({ where: { id }, include: { items: true } }); res.json(jsonOrder(order)); }));

// ARVIX inventory workflows: suppliers, variants, shrink, vendor credits and reusable order journals.
const supplierInput = z.object({ name: z.string().trim().min(1).max(180), email: z.string().trim().email().max(254).or(z.literal('')).default(''), ccEmail: z.string().trim().email().max(254).or(z.literal('')).default(''), phone: z.string().trim().max(40).default(''), address: z.string().trim().max(500).default(''), notes: z.string().trim().max(1000).default('') });
const variantInput = z.object({ productId: positiveId, name: z.string().trim().min(1).max(120), sku: z.string().trim().max(80).default(''), stock: z.coerce.number().finite().min(0).max(999999999).default(0), retailPrice: money.default(0), wholesalePrice: money.default(0) });
app.get('/api/arvix/overview', asyncHandler(async (_req, res) => {
  const [suppliers, variants, shrinkToday, openCredits, draftJournals] = await Promise.all([
    prisma.supplier.count(), prisma.productVariant.count(), prisma.shrinkRecord.aggregate({ where: { recordedAt: { gte: new Date(new Date().setHours(0,0,0,0)) } }, _sum: { quantity: true } }),
    prisma.vendorCredit.count({ where: { status: { in: ['requested','submitted'] } } }), prisma.orderJournal.count({ where: { status: 'draft' } })
  ]);
  res.json({ suppliers, variants, shrinkToday: toNum(shrinkToday._sum.quantity), openCredits, draftJournals });
}));
app.get('/api/arvix/suppliers', asyncHandler(async (_req, res) => res.json(await prisma.supplier.findMany({ orderBy: { name: 'asc' } }))));
app.post('/api/arvix/suppliers', asyncHandler(async (req, res) => { const input = supplierInput.parse(req.body); res.status(201).json(await prisma.supplier.create({ data: input })); }));
app.put('/api/arvix/suppliers/:id', asyncHandler(async (req, res) => { const id = positiveId.parse(req.params.id); const input = supplierInput.parse(req.body); res.json(await prisma.supplier.update({ where: { id }, data: input })); }));
app.get('/api/arvix/variants', asyncHandler(async (_req, res) => res.json(await prisma.productVariant.findMany({ include: { product: { select: { id: true, name: true, unit: true } } }, orderBy: [{ product: { name: 'asc' } }, { name: 'asc' }] }))));
app.post('/api/arvix/variants', asyncHandler(async (req, res) => { const i = variantInput.parse(req.body); const v = await prisma.productVariant.create({ data: { ...i, stock: new Prisma.Decimal(i.stock), retailPrice: new Prisma.Decimal(i.retailPrice), wholesalePrice: new Prisma.Decimal(i.wholesalePrice) }, include: { product: true } }); res.status(201).json(v); }));
app.put('/api/arvix/variants/:id', asyncHandler(async (req, res) => { const id = positiveId.parse(req.params.id); const i = variantInput.parse(req.body); const v = await prisma.productVariant.update({ where: { id }, data: { ...i, stock: new Prisma.Decimal(i.stock), retailPrice: new Prisma.Decimal(i.retailPrice), wholesalePrice: new Prisma.Decimal(i.wholesalePrice) }, include: { product: true } }); res.json(v); }));
app.get('/api/arvix/shrink', asyncHandler(async (req, res) => { const take = Math.min(500, Math.max(1, Number(req.query.limit || 100))); const rows = await prisma.shrinkRecord.findMany({ take, include: { product: true, variant: true }, orderBy: { recordedAt: 'desc' } }); res.json(rows.map(r => ({ ...r, quantity: toNum(r.quantity) }))); }));
app.post('/api/arvix/shrink', asyncHandler(async (req, res) => {
  const i = z.object({ productId: positiveId, variantId: positiveId.nullable().optional(), quantity: qtySchema, reason: z.enum(['damaged','expired','spoilage','lost','other']), notes: z.string().trim().max(500).default('') }).parse(req.body);
  const row = await prisma.$transaction(async tx => {
    const product = await tx.product.findUniqueOrThrow({ where: { id: i.productId } });
    if (i.variantId) { const variant = await tx.productVariant.findUniqueOrThrow({ where: { id: i.variantId } }); if (variant.productId !== product.id) throw Object.assign(new Error('Selected variant does not belong to this product.'), { status: 400 }); if (toNum(variant.stock) < i.quantity) throw Object.assign(new Error('Shrink quantity exceeds variant stock.'), { status: 409 }); await tx.productVariant.update({ where: { id: i.variantId }, data: { stock: { decrement: new Prisma.Decimal(i.quantity) } } }); }
    else { if (toNum(product.stock) < i.quantity) throw Object.assign(new Error('Shrink quantity exceeds product stock.'), { status: 409 }); await tx.product.update({ where: { id: i.productId }, data: { stock: { decrement: new Prisma.Decimal(i.quantity) } } }); }
    return tx.shrinkRecord.create({ data: { productId: i.productId, variantId: i.variantId ?? null, quantity: new Prisma.Decimal(i.quantity), reason: i.reason, notes: i.notes, createdBy: req.user!.username }, include: { product: true, variant: true } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }); res.status(201).json({ ...row, quantity: toNum(row.quantity) });
}));
app.get('/api/arvix/credits', asyncHandler(async (_req, res) => { const rows = await prisma.vendorCredit.findMany({ include: { supplier: true, product: true, variant: true }, orderBy: { createdAt: 'desc' } }); res.json(rows.map(r => ({ ...r, quantity: toNum(r.quantity), amount: toNum(r.amount) }))); }));
app.post('/api/arvix/credits', asyncHandler(async (req, res) => { const i = z.object({ supplierId: positiveId, productId: positiveId, variantId: positiveId.nullable().optional(), quantity: qtySchema, reason: z.enum(['wrong_item','damaged','short_delivery','expired','other']), description: z.string().trim().max(500).default(''), amount: money.default(0), reference: z.string().trim().max(100).default('') }).parse(req.body); if (i.variantId) { const v = await prisma.productVariant.findUniqueOrThrow({ where: { id: i.variantId } }); if (v.productId !== i.productId) throw Object.assign(new Error('Selected variant does not belong to this product.'), { status: 400 }); } const row = await prisma.vendorCredit.create({ data: { ...i, variantId: i.variantId ?? null, quantity: new Prisma.Decimal(i.quantity), amount: new Prisma.Decimal(i.amount) }, include: { supplier: true, product: true, variant: true } }); res.status(201).json({ ...row, quantity: toNum(row.quantity), amount: toNum(row.amount) }); }));
app.patch('/api/arvix/credits/:id/status', asyncHandler(async (req, res) => { const id = positiveId.parse(req.params.id); const { status } = z.object({ status: z.enum(['requested','submitted','approved','rejected','credited']) }).parse(req.body); res.json(await prisma.vendorCredit.update({ where: { id }, data: { status } })); }));
app.get('/api/arvix/templates/:supplierId', asyncHandler(async (req, res) => { const supplierId = positiveId.parse(req.params.supplierId); const rows = await prisma.orderTemplateLine.findMany({ where: { supplierId }, include: { product: true, variant: true }, orderBy: { product: { name: 'asc' } } }); res.json(rows.map(r => ({ ...r, defaultQty: toNum(r.defaultQty), unitCost: toNum(r.unitCost) }))); }));
app.post('/api/arvix/templates', asyncHandler(async (req, res) => { const i = z.object({ supplierId: positiveId, lines: z.array(z.object({ productId: positiveId, variantId: positiveId.nullable().optional(), defaultQty: qtySchema, unitCost: money })).min(1).max(500) }).parse(req.body); await prisma.$transaction(async tx => { for (const line of i.lines) { if (line.variantId) { const variant = await tx.productVariant.findUniqueOrThrow({ where: { id: line.variantId } }); if (variant.productId !== line.productId) throw Object.assign(new Error('Selected variant does not belong to this product.'), { status: 400 }); } const existing = await tx.orderTemplateLine.findFirst({ where: { supplierId: i.supplierId, productId: line.productId, variantId: line.variantId ?? null } }); if (existing) await tx.orderTemplateLine.update({ where: { id: existing.id }, data: { defaultQty: new Prisma.Decimal(line.defaultQty), unitCost: new Prisma.Decimal(line.unitCost) } }); else await tx.orderTemplateLine.create({ data: { supplierId: i.supplierId, productId: line.productId, variantId: line.variantId ?? null, defaultQty: new Prisma.Decimal(line.defaultQty), unitCost: new Prisma.Decimal(line.unitCost) } }); } }); res.json({ ok: true, saved: i.lines.length }); }));
app.get('/api/arvix/suggestions', asyncHandler(async (_req, res) => {
  const sixMonthsAgo = new Date(); sixMonthsAgo.setDate(1); sixMonthsAgo.setMonth(sixMonthsAgo.getMonth()-5);
  const [products, variants, shrink, items, monthItems] = await Promise.all([prisma.product.findMany({ orderBy: { name: 'asc' } }), prisma.productVariant.findMany({ include: { product: true }, orderBy: { name: 'asc' } }), prisma.shrinkRecord.findMany({ where: { recordedAt: { gte: new Date(Date.now() - 30*86400000) } } }), prisma.orderItem.findMany({ where: { order: { date: { gte: new Date(Date.now() - 30*86400000) } } }, select: { productId: true, name: true, qty: true } }), prisma.orderItem.findMany({ where: { order: { date: { gte: sixMonthsAgo } } , productId: { not: null } }, select: { productId: true, qty: true, order: { select: { date: true } } } })]);
  const sales = new Map<number, number>(); for (const i of items) if (i.productId) sales.set(i.productId, (sales.get(i.productId)||0)+toNum(i.qty));
  const lost = new Map<number, number>(); for (const r of shrink) lost.set(r.productId, (lost.get(r.productId)||0)+toNum(r.quantity));
  const monthKeys = Array.from({length:6}, (_,idx) => { const d=new Date(); d.setDate(1); d.setMonth(d.getMonth()-(5-idx)); return { key:`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`, label:d.toLocaleDateString('en',{month:'short'}) }; });
  const monthly = new Map<number, Map<string, number>>(); for (const item of monthItems) if (item.productId) { const d=new Date(item.order.date); const key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; if (!monthly.has(item.productId)) monthly.set(item.productId,new Map()); const m=monthly.get(item.productId)!; m.set(key,(m.get(key)||0)+toNum(item.qty)); }
  const monthData = (productId:number) => monthKeys.map(m=>({month:m.label,quantity:Math.round((monthly.get(productId)?.get(m.key)||0)*1000)/1000}));
  type InventorySuggestion = {
    productId: number;
    productName: string;
    variantId: number | null;
    variantName: string;
    unit: string;
    stock: number;
    sold30d: number;
    shrink30d: number;
    monthlySales: { month: string; quantity: number }[];
    averageDailySales: number;
    suggestedQty: number;
  };

  const suggestions: InventorySuggestion[] = [
    ...products.map(p => {
      const daily = (sales.get(p.id) || 0) / 30;
      const shrinkDaily = (lost.get(p.id) || 0) / 30;
      const available = toNum(p.stock);
      const suggestedQty = Math.max(
        0,
        Math.ceil((daily + shrinkDaily) * 14 - available)
      );

      return {
        productId: p.id,
        productName: p.name,
        variantId: null,
        variantName: '',
        unit: p.unit,
        stock: available,
        sold30d: sales.get(p.id) || 0,
        shrink30d: lost.get(p.id) || 0,
        monthlySales: monthData(p.id),
        averageDailySales: Math.round(daily * 100) / 100,
        suggestedQty
      };
    }),

    ...variants.map(v => {
      const daily = (sales.get(v.productId) || 0) / 30;
      const available = toNum(v.stock);

      return {
        productId: v.productId,
        productName: v.product.name,
        variantId: v.id,
        variantName: v.name,
        unit: v.product.unit,
        stock: available,
        sold30d: sales.get(v.productId) || 0,
        shrink30d: 0,
        monthlySales: monthData(v.productId),
        averageDailySales: Math.round(daily * 100) / 100,
        suggestedQty: Math.max(0, Math.ceil(daily * 14 - available))
      };
    })
  ];

  res.json(suggestions);
}));
app.get('/api/arvix/journals', asyncHandler(async (_req, res) => { const rows = await prisma.orderJournal.findMany({ include: { supplier: true, lines: { include: { product: true, variant: true } } }, orderBy: { createdAt: 'desc' }, take: 200 }); res.json(rows.map(j => ({ ...j, lines: j.lines.map(l => ({ ...l, quantity: toNum(l.quantity), unitCost: toNum(l.unitCost), suggestedQty: toNum(l.suggestedQty) })) }))); }));
app.post('/api/arvix/journals', asyncHandler(async (req, res) => { const i = z.object({ supplierId: positiveId, notes: z.string().trim().max(1000).default(''), saveTemplate: z.boolean().default(true), lines: z.array(z.object({ productId: positiveId, variantId: positiveId.nullable().optional(), quantity: qtySchema, unitCost: money, suggestedQty: z.coerce.number().finite().min(0).default(0) })).min(1).max(500) }).parse(req.body); const orderNumber = `ARV-${new Date().toISOString().slice(0,10).replaceAll('-','')}-${randomUUID().slice(0,6).toUpperCase()}`; const journal = await prisma.$transaction(async tx => { if (i.saveTemplate) for (const l of i.lines) { if (l.variantId) { const variant = await tx.productVariant.findUniqueOrThrow({ where: { id: l.variantId } }); if (variant.productId !== l.productId) throw Object.assign(new Error('Selected variant does not belong to this product.'), { status: 400 }); } const existing = await tx.orderTemplateLine.findFirst({ where: { supplierId: i.supplierId, productId: l.productId, variantId: l.variantId ?? null } }); if (existing) await tx.orderTemplateLine.update({ where: { id: existing.id }, data: { defaultQty: new Prisma.Decimal(l.quantity), unitCost: new Prisma.Decimal(l.unitCost) } }); else await tx.orderTemplateLine.create({ data: { supplierId: i.supplierId, productId: l.productId, variantId: l.variantId ?? null, defaultQty: new Prisma.Decimal(l.quantity), unitCost: new Prisma.Decimal(l.unitCost) } }); } for (const l of i.lines) if (l.variantId) { const variant = await tx.productVariant.findUniqueOrThrow({ where: { id: l.variantId } }); if (variant.productId !== l.productId) throw Object.assign(new Error('Selected variant does not belong to this product.'), { status: 400 }); } return tx.orderJournal.create({ data: { supplierId: i.supplierId, orderNumber, notes: i.notes, lines: { create: i.lines.map(l => ({ productId: l.productId, variantId: l.variantId ?? null, quantity: new Prisma.Decimal(l.quantity), unitCost: new Prisma.Decimal(l.unitCost), suggestedQty: new Prisma.Decimal(l.suggestedQty) })) } }, include: { supplier: true, lines: { include: { product: true, variant: true } } } }); }); res.status(201).json(journal); }));
app.patch('/api/arvix/journals/:id/status', asyncHandler(async (req, res) => { const id = positiveId.parse(req.params.id); const { status } = z.object({ status: z.enum(['draft','sent','cancelled']) }).parse(req.body); const journal = await prisma.orderJournal.update({ where: { id }, data: { status, ...(status === 'sent' ? { sentAt: new Date() } : {}) }, include: { supplier: true, lines: { include: { product: true, variant: true } } } }); res.json(journal); }));


// Portable JSON backup for data export. Restore replaces business data in one transaction.
app.get('/api/backup', asyncHandler(async (_req, res) => {
  const [products, customers, orders, orderItems, payments, suppliers, variants, shrinkRecords, vendorCredits, journals, journalLines, templates] = await Promise.all([
    prisma.product.findMany(), prisma.customer.findMany(), prisma.order.findMany(), prisma.orderItem.findMany(), prisma.payment.findMany(),
    prisma.supplier.findMany(), prisma.productVariant.findMany(), prisma.shrinkRecord.findMany(), prisma.vendorCredit.findMany(),
    prisma.orderJournal.findMany(), prisma.orderJournalLine.findMany(), prisma.orderTemplateLine.findMany()
  ]);
  res.setHeader('Content-Disposition', `attachment; filename="arvix-backup-${new Date().toISOString().slice(0,10)}.json"`);
  res.json({ format: 'Arvix-backup-v1', createdAt: new Date().toISOString(), products, customers, orders, orderItems, payments, suppliers, variants, shrinkRecords, vendorCredits, journals, journalLines, templates });
}));
app.post('/api/backup/restore', asyncHandler(async (req, res) => {
  const body = z.object({ format: z.literal('Arvix-backup-v1'), products: z.array(z.any()), customers: z.array(z.any()), orders: z.array(z.any()), orderItems: z.array(z.any()), payments: z.array(z.any()), suppliers: z.array(z.any()).default([]), variants: z.array(z.any()).default([]), shrinkRecords: z.array(z.any()).default([]), vendorCredits: z.array(z.any()).default([]), journals: z.array(z.any()).default([]), journalLines: z.array(z.any()).default([]), templates: z.array(z.any()).default([]) }).parse(req.body);
  await prisma.$transaction(async tx => {
    await tx.orderJournalLine.deleteMany(); await tx.orderJournal.deleteMany(); await tx.orderTemplateLine.deleteMany(); await tx.vendorCredit.deleteMany(); await tx.shrinkRecord.deleteMany(); await tx.productVariant.deleteMany();
    await tx.payment.deleteMany(); await tx.orderItem.deleteMany(); await tx.order.deleteMany(); await tx.product.deleteMany(); await tx.customer.deleteMany(); await tx.supplier.deleteMany();
    for (const c of body.customers) await tx.customer.create({ data: { id: Number(c.id), name: String(c.name), phone: String(c.phone ?? ''), address: String(c.address ?? ''), total: new Prisma.Decimal(c.total ?? 0), due: new Prisma.Decimal(c.due ?? 0), ...(c.createdAt ? { createdAt: new Date(c.createdAt) } : {}) } });
    for (const p of body.products) await tx.product.create({ data: { id: Number(p.id), name: String(p.name), category: String(p.category ?? 'General'), retailPrice: new Prisma.Decimal(p.retailPrice), wholesalePrice: new Prisma.Decimal(p.wholesalePrice), purchasePrice: new Prisma.Decimal(p.purchasePrice ?? 0), stock: new Prisma.Decimal(p.stock ?? 0), unit: String(p.unit ?? 'pcs') } });
    for (const s of body.suppliers) await tx.supplier.create({ data: { id: Number(s.id), name: String(s.name), email: String(s.email ?? ''), ccEmail: String(s.ccEmail ?? ''), phone: String(s.phone ?? ''), address: String(s.address ?? ''), notes: String(s.notes ?? ''), ...(s.createdAt ? { createdAt: new Date(s.createdAt) } : {}) } });
    for (const v of body.variants) await tx.productVariant.create({ data: { id: Number(v.id), productId: Number(v.productId), name: String(v.name), sku: String(v.sku ?? ''), stock: new Prisma.Decimal(v.stock ?? 0), retailPrice: new Prisma.Decimal(v.retailPrice ?? 0), wholesalePrice: new Prisma.Decimal(v.wholesalePrice ?? 0) } });
    for (const o of body.orders) await tx.order.create({ data: { id: Number(o.id), invoiceNo: String(o.invoiceNo), customerId: o.customerId ? Number(o.customerId) : null, customerName: String(o.customerName), type: String(o.type ?? 'retail'), subtotal: new Prisma.Decimal(o.subtotal ?? o.total), discount: new Prisma.Decimal(o.discount ?? 0), total: new Prisma.Decimal(o.total), paid: new Prisma.Decimal(o.paid), due: new Prisma.Decimal(o.due), date: new Date(o.date) } });
    for (const i of body.orderItems) await tx.orderItem.create({ data: { id: Number(i.id), orderId: Number(i.orderId), productId: i.productId ? Number(i.productId) : null, name: String(i.name), unit: String(i.unit ?? 'pcs'), qty: new Prisma.Decimal(i.qty), price: new Prisma.Decimal(i.price), total: new Prisma.Decimal(i.total) } });
    for (const p of body.payments) if (p.customerId) await tx.payment.create({ data: { id: Number(p.id), customerId: Number(p.customerId), amount: new Prisma.Decimal(p.amount), date: new Date(p.date), note: String(p.note ?? 'Restored payment') } });
    for (const r of body.shrinkRecords) await tx.shrinkRecord.create({ data: { id: Number(r.id), productId: Number(r.productId), variantId: r.variantId ? Number(r.variantId) : null, quantity: new Prisma.Decimal(r.quantity), reason: String(r.reason), notes: String(r.notes ?? ''), recordedAt: new Date(r.recordedAt), createdBy: String(r.createdBy ?? 'admin') } });
    for (const c of body.vendorCredits) await tx.vendorCredit.create({ data: { id: Number(c.id), supplierId: Number(c.supplierId), productId: Number(c.productId), variantId: c.variantId ? Number(c.variantId) : null, quantity: new Prisma.Decimal(c.quantity), reason: String(c.reason), description: String(c.description ?? ''), amount: new Prisma.Decimal(c.amount ?? 0), status: String(c.status ?? 'requested'), reference: String(c.reference ?? ''), createdAt: new Date(c.createdAt), ...(c.updatedAt ? { updatedAt: new Date(c.updatedAt) } : {}) } });
    for (const j of body.journals) await tx.orderJournal.create({ data: { id: Number(j.id), supplierId: Number(j.supplierId), orderNumber: String(j.orderNumber), status: String(j.status ?? 'draft'), notes: String(j.notes ?? ''), createdAt: new Date(j.createdAt), sentAt: j.sentAt ? new Date(j.sentAt) : null } });
    for (const l of body.journalLines) await tx.orderJournalLine.create({ data: { id: Number(l.id), journalId: Number(l.journalId), productId: Number(l.productId), variantId: l.variantId ? Number(l.variantId) : null, quantity: new Prisma.Decimal(l.quantity), unitCost: new Prisma.Decimal(l.unitCost), suggestedQty: new Prisma.Decimal(l.suggestedQty ?? 0) } });
    for (const t of body.templates) await tx.orderTemplateLine.create({ data: { id: Number(t.id), supplierId: Number(t.supplierId), productId: Number(t.productId), variantId: t.variantId ? Number(t.variantId) : null, defaultQty: new Prisma.Decimal(t.defaultQty ?? 1), unitCost: new Prisma.Decimal(t.unitCost ?? 0), ...(t.createdAt ? { createdAt: new Date(t.createdAt) } : {}) } });
    for (const table of ['Product', 'Customer', 'Order', 'OrderItem', 'Payment', 'Supplier', 'ProductVariant', 'ShrinkRecord', 'VendorCredit', 'OrderJournal', 'OrderJournalLine', 'OrderTemplateLine']) {
      await tx.$queryRawUnsafe(`SELECT setval(pg_get_serial_sequence('"${table}"', 'id'), COALESCE((SELECT MAX(id) FROM "${table}"), 1), EXISTS (SELECT 1 FROM "${table}"))`);
    }
  }, { timeout: 60000 }); res.json({ ok: true, message: 'Backup restored.' });
}));

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ZodError) return res.status(400).json({ error: 'Validation failed.', details: err.issues.map(i => ({ field: i.path.join('.'), message: i.message })) });
  const e = err as any;
  if (e?.status && Number.isInteger(e.status)) return res.status(e.status).json({ error: e.message });
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === 'P2002') return res.status(409).json({ error: 'A record with these unique values already exists.' });
    if (e.code === 'P2025') return res.status(404).json({ error: 'Record not found.' });
    if (e.code === 'P2003') return res.status(409).json({ error: 'This record is referenced by existing business history.' });
    if (e.code === 'P2034') return res.status(409).json({ error: 'Concurrent update conflict. Please retry the operation.' });
  }
  console.error('Unhandled API error:', e);
  res.status(500).json({ error: 'Unexpected server error.' });
});
const server = app.listen(port, () => console.log(`Arvix API listening on http://localhost:${port}`));
const shutdown = async () => { server.close(); await prisma.$disconnect(); process.exit(0); };
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
