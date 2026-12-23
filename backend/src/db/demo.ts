/** Fills an empty development database with orders at different stages, using the real API. */
import request from 'supertest';
import { createApp } from '../app.js';
import { env } from '../config/env.js';
import { closeDb, db, runMigrations } from './client.js';
import { crownStl } from './samples.js';
import { orders } from './schema.js';
import { DEMO_ACCOUNTS, seedBaseData } from './seedData.js';

if (env.isProduction) throw new Error('Demo data is for development only');

await runMigrations();
await seedBaseData();

if ((await db.select({ id: orders.id }).from(orders).limit(1)).length) {
  console.log('Orders already exist; demo data skipped.');
  await closeDb();
  process.exit(0);
}

const agent = request(createApp());

async function call(method: 'get' | 'post' | 'patch', url: string, token: string | null, body?: object) {
  const test = agent[method](`/api/v1${url}`);
  if (token) test.set('Authorization', `Bearer ${token}`);
  const res = await (body ? test.send(body) : test);
  if (res.status >= 300) throw new Error(`${method} ${url}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}
const login = async (identifier: string) =>
  call('post', '/auth/login', null, { identifier, password: env.SEED_PASSWORD });

const dentist = (await login(DEMO_ACCOUNTS.dentist)).accessToken;
const labSession = await login(DEMO_ACCOUNTS.labManager);
const lab: string = labSession.accessToken;
const labId: number = labSession.laboratory.laboratoryId;
const lab2: string = (await login(DEMO_ACCOUNTS.secondLabManager)).accessToken;
const tech = await login(DEMO_ACCOUNTS.technician);
const tech2 = await login(DEMO_ACCOUNTS.secondTechnician);
const types = await call('get', '/prosthesis-types', null);
const typeId = (name: string) => types.find((t: { name: string }) => t.name === name).prosthesisTypeId;
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

const MATERIALS: Record<string, string> = { 'E-Max Veneer': 'Lithium Disilicate', 'PFM Crown': 'Porcelain fused to metal', 'Implant Crown': 'Zirconia on titanium base' };

async function newOrder(patientCode: string, type: string, teeth: number[], laboratoryId?: number) {
  const order = await call('post', '/orders', dentist, {
    patientCode,
    requestedDeliveryDate: inDays(12),
    generalInstructions: 'يرجى مراعاة خط الابتسامة وتطابق اللون مع الأسنان المجاورة.',
    laboratoryId,
    items: [{
      prosthesisTypeId: typeId(type), fdiToothNumbers: teeth, material: MATERIALS[type] ?? 'Monolithic Zirconia', color: 'A2',
      measurements: 'سماكة إطباقية 1.2 مم', technicalSpecifications: 'حواف chamfer، تلامس إطباقي خفيف',
    }],
  });
  const res = await agent
    .post(`/api/v1/orders/${order.orderId}/attachments`)
    .set('Authorization', `Bearer ${dentist}`)
    .field('purpose', 'INITIAL_SPEC')
    .attach('files', crownStl(), `scan_${patientCode}.stl`);
  if (res.status !== 201) throw new Error('attachment failed');
  return order.orderId as number;
}

async function agree(orderId: number, price: number) {
  const offer = await call('post', `/orders/${orderId}/offers`, lab, {
    proposedPrice: price, estimatedDeliveryDate: inDays(8), notes: 'يشمل تعديلاً مجانياً واحداً',
  });
  await call('post', `/offers/${offer.offerId}/accept`, dentist, {});
}

async function produce(orderId: number, session: typeof tech, stages: string[], finish: boolean) {
  const task = await call('post', `/orders/${orderId}/tasks`, lab, {
    title: 'تصميم وتصنيع التعويض', technicianId: session.technician.technicianId, dueDate: inDays(5), priority: 'HIGH',
  });
  await call('post', `/technician/tasks/${task.taskId}/start`, session.accessToken, {});
  for (const newStage of stages) {
    await call('post', `/technician/tasks/${task.taskId}/progress`, session.accessToken, { newStage });
  }
  if (finish) await call('post', `/technician/tasks/${task.taskId}/complete`, session.accessToken, {});
}

async function ready(orderId: number, session: typeof tech) {
  await produce(orderId, session, ['DIGITAL_DESIGN', 'MANUFACTURING', 'FINISHING', 'INTERNAL_QC_READY'], true);
  await call('patch', `/orders/${orderId}/stage`, lab, { status: 'QUALITY_CHECK' });
  await call('patch', `/orders/${orderId}/stage`, lab, { status: 'READY_FOR_DELIVERY' });
}

// Completed, paid and rated.
const done = await newOrder('PT-2026-001', 'Zirconia Crown', [11], labId);
await agree(done, 180);
await ready(done, tech);
const invoice = await call('post', `/orders/${done}/invoice`, lab, {});
const delivery = await call('post', `/orders/${done}/deliveries`, lab, {});
await call('post', `/orders/${done}/inspections/accept`, dentist, { deliveryId: delivery.deliveryId });
const session = await call('post', `/invoices/${invoice.invoiceId}/pay`, dentist, {});
const paid = await agent.post(`/mock-stripe/checkout/${session.stripeSessionId}`).type('form').send({
  action: 'pay', success: `${env.FRONTEND_URL}/?payment=success`, cancel: env.FRONTEND_URL,
});
if (env.stripeMock && paid.status !== 303) throw new Error('mock payment failed');
await call('post', `/orders/${done}/rating`, dentist, {
  qualityRating: 5, deliveryRating: 4, communicationRating: 5, comment: 'دقة ممتازة في الحواف وتطابق اللون.',
});

// Delivered, awaiting the dentist's inspection.
const delivered = await newOrder('PT-2026-002', 'E-Max Veneer', [12, 11, 21, 22], labId);
await agree(delivered, 520);
await ready(delivered, tech2);
await call('post', `/orders/${delivered}/invoice`, lab, {});
await call('post', `/orders/${delivered}/deliveries`, lab, { deliveryNotes: 'تم التسليم مع نموذج التجربة.' });

// In production.
const producing = await newOrder('PT-2026-003', 'Zirconia Bridge', [34, 35, 36], labId);
await agree(producing, 430);
await produce(producing, tech, ['DIGITAL_DESIGN', 'MANUFACTURING'], false);

// Waiting for the dentist to answer an offer, and waiting for the lab.
const offered = await newOrder('PT-2026-004', 'PFM Crown', [46], labId);
await call('post', `/orders/${offered}/offers`, lab, { proposedPrice: 120, estimatedDeliveryDate: inDays(6) });
await newOrder('PT-2026-005', 'Implant Crown', [26], labId);

// Open in the marketplace with two competing offers.
const open = await newOrder('PT-2026-006', 'Zirconia Crown', [16, 17]);
const post = await call('post', '/marketplace/posts', dentist, { orderId: open });
await call('post', `/marketplace/posts/${post.postId}/offers`, lab, { proposedPrice: 310, estimatedDeliveryDate: inDays(7) });
await call('post', `/marketplace/posts/${post.postId}/offers`, lab2, { proposedPrice: 285, estimatedDeliveryDate: inDays(9), notes: 'خامة ألمانية' });

await newOrder('PT-2026-007', 'Zirconia Crown', [24]);

console.log('Demo data created.');
await closeDb();
